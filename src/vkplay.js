import { addLog, broadcastChat, broadcastAdmin, broadcastWidgetState, shouldShowInChatWidget, getStatusSnapshot } from './utils.js';
import { state } from './state.js';
import { getOrCreateUser, saveDb } from './storage.js';
import { checkCooldown, handleGiveawayTrigger } from './chat-processor.js';
import { playSoundInOBS } from './obs.js';

let vkplayWs = null;
let vkplayConnected = false;

export function setVkplayConfig(cfg) {
  state.config = cfg;
}

/**
 * Инициализация VK Play Live чата
 * VK Play Live использует WebSocket API
 */
export async function initVkplay(cfg) {
  const config = cfg || state.config;
  
  // Нужно: VKPLAY_STREAM_KEY (ключ стрима) и VKPLAY_TOKEN (OAuth токен)
  const streamKey = config.VKPLAY_STREAM_KEY || '';
  const token = config.VKPLAY_TOKEN || '';
  
  if (!streamKey || !token) {
    addLog('VK Play Live чат отключён — нет VKPLAY_STREAM_KEY или VKPLAY_TOKEN', 'warn');
    return;
  }
  
  try {
    addLog('Подключение к VK Play Live WebSocket...', 'info');
    
    // VK Play Live использует WebSocket для чата
    const wsUrl = `wss://chat-api.vkplay.live/ws?streamKey=${streamKey}&token=${token}`;
    
    vkplayWs = new WebSocket(wsUrl);
    
    vkplayWs.onopen = () => {
      vkplayConnected = true;
      addLog('VK Play Live чат подключён', 'success');
      state.vkplayConnected = true;
      broadcastAdmin('status', getStatusSnapshot());
      
      // Отправляем heartbeat
      const heartbeat = setInterval(() => {
        if (vkplayWs && vkplayWs.readyState === WebSocket.OPEN) {
          vkplayWs.send(JSON.stringify({ type: 'ping' }));
        }
      }, 30000);
      
      // Очищаем heartbeat при закрытии
      const origClose = vkplayWs.onclose;
      vkplayWs.onclose = (e) => {
        clearInterval(heartbeat);
        if (origClose) origClose(e);
      };
    };
    
    vkplayWs.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        handleVkplayMessage(data);
      } catch (e) {
        addLog(`Ошибка парсинга VK Play Live сообщения: ${e.message}`, 'warn');
      }
    };
    
    vkplayWs.onerror = (err) => {
      addLog(`VK Play Live ошибка: ${err.message || 'unknown'}`, 'error');
      state.vkplayConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
    };
    
    vkplayWs.onclose = (e) => {
      vkplayConnected = false;
      state.vkplayConnected = false;
      addLog(`VK Play Live отключён (код: ${e.code})`, 'warn');
      broadcastAdmin('status', getStatusSnapshot());
      
      // Переподключение через 10 секунд
      if (config.VKPLAY_STREAM_KEY && config.VKPLAY_TOKEN) {
        setTimeout(() => {
          addLog('Попытка переподключения к VK Play Live...', 'info');
          initVkplay(config).catch(() => {});
        }, 10000);
      }
    };
    
  } catch (err) {
    addLog(`Ошибка инициализации VK Play Live: ${err.message}`, 'error');
    state.vkplayConnected = false;
    broadcastAdmin('status', getStatusSnapshot());
  }
}

/**
 * Обработка сообщения из VK Play Live
 */
function handleVkplayMessage(data) {
  // Поддерживаем разные форматы сообщений VK Play Live
  const userId = data.userId || data.user?.id || data.senderId || 'unknown';
  const author = data.userName || data.user?.name || data.senderName || data.displayName || 'Unknown';
  const message = data.message || data.text || data.content || '';
  const isMod = data.isModerator || data.role === 'moderator';
  const isOwner = data.isOwner || data.role === 'owner';
  const isVip = data.isVip || data.role === 'vip';
  
  if (!message) return;
  
  addLog(`[VK Play] ${author}: ${message}`, 'info');
  
  processVkplayCommand(userId, author, message, isOwner, isMod, isVip);
}

/**
 * Обработка команд из VK Play Live чата
 */
function processVkplayCommand(userId, author, text, isOwner, isMod, isVip) {
  const config = state.config;
  const user = getOrCreateUser(userId, author, { isOwner, isMod, isVip });
  user.messages += 1;
  const coinsPerMessage = Number(config.COINS_PER_MESSAGE ?? 0);
  if (coinsPerMessage > 0) {
    user.coins += coinsPerMessage;
  }
  saveDb();
  broadcastAdmin('users', state.db.users);
  state.lastChatActivity = Date.now();
  
  // Вывод в прозрачный виджет чата OBS
  if (shouldShowInChatWidget(text)) {
    broadcastChat('message', {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author: user.name,
      text,
      isOwner: user.isOwner,
      isMod: user.isMod,
      isVip: user.isVip,
      hideMs: Number(config.CHAT_MESSAGE_HIDE_MS ?? 15000),
      platform: 'vkplay'
    });
    broadcastAdmin('chat', {
      author: user.name,
      text,
      isOwner: user.isOwner,
      isMod: user.isMod,
      platform: 'vkplay'
    });
  }
  
  // В тестовом режиме не обрабатываем команды
  if (config.TEST_MODE) return;
  
  const trimmed = text.trim();
  
  // Участие в раздаче
  if (handleGiveawayTrigger(userId, user, trimmed)) return;
  
  if (!trimmed.startsWith('!')) return;
  
  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  
  // Встроенные команды
  if (cmd === '!баланс' || cmd === '!коины') {
    sendVkplayMessage(`@${user.name}, у вас ${user.coins} ${config.CURRENCY_NAME}.`);
    return;
  }
  
  if (cmd === '!команды' || cmd === '!звуки') {
    const sounds = Object.keys(config.SOUND_COMMANDS || {}).join(', ');
    const texts = Object.keys(config.TEXT_COMMANDS || {}).join(', ');
    sendVkplayMessage(`Звуки (${config.SOUND_PRICE} ${config.CURRENCY_NAME}): ${sounds || 'нет'} | Инфо: ${texts || 'нет'}`);
    return;
  }
  
  // Текстовые команды
  if (config.TEXT_COMMANDS && config.TEXT_COMMANDS[cmd]) {
    if (checkCooldown(userId, cmd, user)) return;
    sendVkplayMessage(config.TEXT_COMMANDS[cmd]);
    return;
  }
  
  // Обычные звуковые команды
  const soundCmd = config.SOUND_COMMANDS[cmd];
  if (soundCmd) {
    if (checkCooldown(userId, cmd, user)) return;
    if (user.coins >= config.SOUND_PRICE) {
      user.coins -= config.SOUND_PRICE;
      saveDb();
      broadcastAdmin('users', state.db.users);
      playSoundInOBS(soundCmd, user.name);
      sendVkplayMessage(`🔊 ${user.name} активировал "${cmd}" (-${config.SOUND_PRICE} ${config.CURRENCY_NAME})`);
    } else {
      sendVkplayMessage(`@${user.name}, нужно ${config.SOUND_PRICE} ${config.CURRENCY_NAME} для "${cmd}". У вас: ${user.coins}`);
    }
    return;
  }
  
  // VIP звуковые команды
  const vipSoundCmd = config.VIP_SOUND_COMMANDS?.[cmd];
  if (vipSoundCmd && isVip) {
    if (checkCooldown(userId, cmd, user)) return;
    const vipPrice = config.VIP_SOUND_PRICE || 20;
    if (user.coins >= vipPrice) {
      user.coins -= vipPrice;
      saveDb();
      broadcastAdmin('users', state.db.users);
      playSoundInOBS(vipSoundCmd, user.name);
      sendVkplayMessage(`⭐ ${user.name} активировал VIP-команду "${cmd}" (-${vipPrice} ${config.CURRENCY_NAME})`);
    } else {
      sendVkplayMessage(`@${user.name}, нужно ${vipPrice} ${config.CURRENCY_NAME} для VIP-команды "${cmd}". У вас: ${user.coins}`);
    }
    return;
  }
  
  // Модераторские команды
  const modCmd = config.MOD_SOUND_COMMANDS?.[cmd];
  if (modCmd && (isOwner || isMod)) {
    playSoundInOBS(modCmd, user.name);
    sendVkplayMessage(`🛡️ ${user.name} активировал мод-команду "${cmd}"`);
    return;
  }
}

/**
 * Отправить сообщение в VK Play Live чат
 */
export function sendVkplayMessage(text) {
  if (vkplayWs && vkplayWs.readyState === WebSocket.OPEN) {
    try {
      vkplayWs.send(JSON.stringify({
        type: 'message',
        content: text
      }));
    } catch (e) {
      addLog(`Ошибка отправки в VK Play Live: ${e.message}`, 'error');
    }
  } else {
    addLog(`[VK Play Симуляция] ${text}`, 'info');
  }
}

/**
 * Остановить VK Play Live чат
 */
export async function stopVkplay() {
  if (vkplayWs) {
    try {
      vkplayWs.close();
      vkplayWs = null;
      vkplayConnected = false;
      state.vkplayConnected = false;
      addLog('VK Play Live чат остановлен', 'info');
      broadcastAdmin('status', getStatusSnapshot());
    } catch (e) {
      addLog(`Ошибка остановки VK Play Live: ${e.message}`, 'error');
    }
  }
}
