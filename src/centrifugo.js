const { addLog } = require('./utils.js');

// Centrifugo V4 (pubsub-dev.live.vkvideo.ru) — актуальный транспорт событий VK Video Live
const CENTRIFUGO_URL = 'wss://pubsub-dev.live.vkvideo.ru/connection/websocket?format=json&cf_protocol_version=v2';
const RECONNECT_BASE_MS = 5000;
const RECONNECT_MAX_MS = 60000;

let centrifugoWs = null;
let centrifugoConnected = false;
let reconnectTimer = null;
let pingTimer = null;
let manualStop = false;
let connectGeneration = 0;
let reconnectDelay = RECONNECT_BASE_MS;

let currentApi = null;
let currentHandlers = {};
let currentChannels = [];
let currentChannelTokens = {};
let currentChannelLabels = {};

/**
 * Каналы, на которые нужно подписаться.
 * Публичные (chat, channel_points, info) доступны без подписочного токена.
 * limited_* и private_* требуют подписочный токен из /v1/websocket/subscription_token;
 * если токен не выдан — подписка на такой канал не выполняется.
 */
function buildChannels(wsChannels) {
  const result = [];
  if (!wsChannels || typeof wsChannels !== 'object') return result;

  const add = (label, channel, needsToken) => {
    if (!channel) return;
    result.push({ label, channel, needsToken: !!needsToken });
  };

  add('chat', wsChannels.chat, false);
  add('channel_points', wsChannels.channel_points, false);
  add('info', wsChannels.info, false);

  add('limited_chat', wsChannels.limited_chat, true);
  add('limited_private_chat', wsChannels.limited_private_chat, true);
  add('private_chat', wsChannels.private_chat, true);
  add('private_info', wsChannels.private_info, true);
  add('private_channel_points', wsChannels.private_channel_points, true);

  // Убираем дубликаты имён каналов
  const seen = new Set();
  return result.filter(c => {
    if (seen.has(c.channel)) return false;
    seen.add(c.channel);
    return true;
  });
}

async function resolveSubscriptionTokens(api, channels) {
  const needTokens = channels.filter(c => c.needsToken).map(c => c.channel);
  if (!needTokens.length || !api || typeof api.getSubscriptionTokens !== 'function') {
    return {};
  }
  try {
    const tokens = await api.getSubscriptionTokens(needTokens);
    return tokens && typeof tokens === 'object' ? tokens : {};
  } catch (err) {
    addLog(`Centrifugo: не удалось получить токены подписки: ${err.message}`, 'warn');
    return {};
  }
}

function clearTimers() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

function scheduleReconnect(reason) {
  if (manualStop) return;
  clearTimers();
  const delay = reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
  addLog(`Centrifugo: переподключение через ${Math.round(delay / 1000)} с${reason ? ` (${reason})` : ''}...`, 'info');
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectCentrifugo();
  }, delay);
}

async function connectCentrifugo() {
  if (manualStop) return;
  if (!currentApi) {
    addLog('Centrifugo: нет API-клиента для подключения', 'warn');
    return;
  }
  if (typeof WebSocket === 'undefined') {
    addLog('Centrifugo: WebSocket недоступен в этой среде', 'error');
    return;
  }

  clearTimers();
  const generation = ++connectGeneration;

  // Закрываем старое соединение, если осталось
  if (centrifugoWs) {
    try {
      centrifugoWs.onopen = null;
      centrifugoWs.onmessage = null;
      centrifugoWs.onerror = null;
      centrifugoWs.onclose = null;
      centrifugoWs.close();
    } catch (e) { /* ignore */ }
    centrifugoWs = null;
  }
  centrifugoConnected = false;

  let wsToken;
  try {
    wsToken = await currentApi.getWebSocketToken();
  } catch (err) {
    addLog(`Centrifugo: ошибка получения токена подключения: ${err.message}`, 'error');
    scheduleReconnect('нет токена подключения');
    return;
  }
  if (generation !== connectGeneration || manualStop) return;
  if (!wsToken) {
    addLog('Centrifugo: пустой токен подключения (проверьте права VKPLAY_ACCESS_TOKEN)', 'warn');
    scheduleReconnect('пустой токен');
    return;
  }

  // Токены подписки для ограниченных каналов
  currentChannelTokens = await resolveSubscriptionTokens(currentApi, currentChannels);
  if (generation !== connectGeneration || manualStop) return;

  const url = CENTRIFUGO_URL;
  let ws;
  try {
    ws = new WebSocket(url);
  } catch (err) {
    addLog(`Centrifugo: ошибка создания WebSocket: ${err.message}`, 'error');
    scheduleReconnect('ошибка создания');
    return;
  }
  centrifugoWs = ws;

  let methodId = 0;
  let connectRequestId = null;
  const pendingSubscribes = new Map();

  const sendJson = (obj) => {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(obj));
        return true;
      } catch (e) {
        addLog(`Centrifugo: ошибка отправки: ${e.message}`, 'warn');
      }
    }
    return false;
  };

  const subscribeToChannels = () => {
    for (const ch of currentChannels) {
      if (ch.needsToken && !currentChannelTokens[ch.channel]) {
        addLog(`Centrifugo: канал ${ch.label} пропущен (нет токена подписки)`, 'info');
        continue;
      }
      const id = ++methodId;
      const sub = { channel: ch.channel };
      if (currentChannelTokens[ch.channel]) sub.token = currentChannelTokens[ch.channel];
      pendingSubscribes.set(id, ch.label);
      sendJson({ id, subscribe: sub });
    }
  };

  ws.onopen = () => {
    if (generation !== connectGeneration) return;
    methodId = 0;
    connectRequestId = ++methodId;
    addLog('Centrifugo: соединение открыто, авторизация...', 'info');
    sendJson({
      id: connectRequestId,
      connect: { token: wsToken, name: 'ytbot' },
    });
  };

  ws.onmessage = (event) => {
    if (generation !== connectGeneration) return;
    const raw = typeof event.data === 'string' ? event.data : String(event.data);

    // Heartbeat Centrifugo V4: на пустой объект отвечаем пустым объектом
    if (raw === '{}') {
      if (ws.readyState === WebSocket.OPEN) {
        try { ws.send('{}'); } catch (e) { /* ignore */ }
      }
      return;
    }

    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (e) {
      addLog(`Centrifugo: ошибка парсинга сообщения: ${e.message}`, 'warn');
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    // Ответы на методы (connect / subscribe / unsubscribe)
    if (msg.id !== undefined) {
      if (msg.id === connectRequestId) {
        if (msg.error) {
          const errText = `${msg.error.code || ''} ${msg.error.message || ''}`.trim();
          addLog(`Centrifugo: ошибка подключения: ${errText || JSON.stringify(msg.error)}`, 'error');
          scheduleReconnect('ошибка подключения');
          return;
        }
        centrifugoConnected = true;
        reconnectDelay = RECONNECT_BASE_MS;
        addLog('Centrifugo: подключён', 'success');
        if (typeof currentHandlers.onConnected === 'function') {
          try { currentHandlers.onConnected(); } catch (e) { /* ignore */ }
        }
        subscribeToChannels();
        // Fallback-пинг: сервер обычно сам присылает {} каждые ~25 с
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try { ws.send('{}'); } catch (e) { /* ignore */ }
          }
        }, 25000);
        return;
      }

      const label = pendingSubscribes.get(msg.id);
      if (label !== undefined) {
        pendingSubscribes.delete(msg.id);
        if (msg.error) {
          const errText = `${msg.error.code || ''} ${msg.error.message || ''}`.trim();
          addLog(`Centrifugo: не удалось подписаться на ${label}: ${errText || JSON.stringify(msg.error)}`, 'warn');
        } else {
          addLog(`Centrifugo: подписка на ${label} активна`, 'info');
        }
        return;
      }
      return;
    }

    // Disconnect от сервера
    if (msg.disconnect) {
      const reason = msg.disconnect.reason || `код ${msg.disconnect.code}`;
      addLog(`Centrifugo: сервер закрыл соединение (${reason})`, 'warn');
      return;
    }

    // Публикации: { push: { channel, pub: { data: { type, data } } } }
    if (msg.push) {
      const channel = msg.push.channel || '';
      const pub = msg.push.pub || {};
      const payload = pub.data;
      if (typeof currentHandlers.onEvent === 'function' && payload !== undefined) {
        try {
          currentHandlers.onEvent(payload, channel, msg.push);
        } catch (e) {
          addLog(`Centrifugo: ошибка обработки события: ${e.message}`, 'error');
        }
      }
    }
  };

  ws.onerror = () => {
    if (generation !== connectGeneration) return;
    addLog('Centrifugo: ошибка WebSocket-соединения', 'error');
  };

  ws.onclose = (event) => {
    if (generation !== connectGeneration) return;
    const wasConnected = centrifugoConnected;
    centrifugoConnected = false;
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    addLog(`Centrifugo: соединение закрыто (код: ${event?.code ?? '?'})`, wasConnected ? 'warn' : 'info');
    if (typeof currentHandlers.onDisconnected === 'function') {
      try { currentHandlers.onDisconnected(); } catch (e) { /* ignore */ }
    }
    scheduleReconnect('соединение закрыто');
  };
}

/**
 * Инициализация Centrifugo WebSocket для VK Video Live
 * @param {object} wsChannels — объект web_socket_channels из /v1/channel
 * @param {object} api — экземпляр VkplayApi (нужен для токенов подключения/подписки)
 * @param {object} handlers — { onEvent(payload, channel, push), onConnected(), onDisconnected() }
 */
async function initCentrifugo(wsChannels, api, handlers = {}) {
  if (!wsChannels || typeof wsChannels !== 'object' || !Object.keys(wsChannels).length) {
    addLog('Centrifugo: нет WebSocket-каналов для подключения', 'warn');
    return;
  }
  if (!api) {
    addLog('Centrifugo: не передан API-клиент', 'warn');
    return;
  }

  stopCentrifugo(true);

  manualStop = false;
  reconnectDelay = RECONNECT_BASE_MS;
  currentApi = api;
  currentHandlers = handlers || {};
  currentChannels = buildChannels(wsChannels);

  if (!currentChannels.length) {
    addLog('Centrifugo: нет каналов для подписки', 'warn');
    return;
  }

  addLog(`Centrifugo: подключение к каналам: ${currentChannels.map(c => c.label).join(', ')}`, 'info');
  await connectCentrifugo();
}

/**
 * Остановить Centrifugo WebSocket
 */
function stopCentrifugo(silent = false) {
  manualStop = true;
  connectGeneration++;
  clearTimers();

  if (centrifugoWs) {
    try {
      centrifugoWs.onopen = null;
      centrifugoWs.onmessage = null;
      centrifugoWs.onerror = null;
      centrifugoWs.onclose = null;
      centrifugoWs.close();
    } catch (e) {
      if (!silent) addLog(`Centrifugo: ошибка остановки: ${e.message}`, 'warn');
    }
    centrifugoWs = null;
  }

  const wasConnected = centrifugoConnected;
  centrifugoConnected = false;
  currentApi = null;
  currentHandlers = {};
  currentChannels = [];
  currentChannelTokens = {};

  if (wasConnected) {
    addLog('Centrifugo: остановлен', 'info');
  }
}

function isCentrifugoConnected() {
  return centrifugoConnected;
}

module.exports = { initCentrifugo, stopCentrifugo, isCentrifugoConnected };
