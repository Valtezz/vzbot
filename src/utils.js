const { state } = require('./state.js');
const fs = require('fs');
const path = require('path');

let _serverLogFile = null;
function appendLogToFile(entry) {
  if (process.env.NODE_TEST_CONTEXT) return;
  try {
    if (!_serverLogFile) {
      const { getLogsDir } = require('./paths.js');
      _serverLogFile = path.join(getLogsDir(), 'server.log');
    }
    fs.appendFileSync(
      _serverLogFile,
      `[${new Date().toISOString()}] [${entry.type}] ${entry.text}\n`,
      'utf8'
    );
  } catch (e) {
    // Ошибка записи лога не должна ломать работу бота
  }
}

function addLog(text, type = 'info') {
  const entry = { time: new Date().toLocaleTimeString('ru-RU'), text, type };
  state.logs.push(entry);
  if (state.logs.length > 200) state.logs.shift();

  // Отправляем в админ-панель
  const payload = `event: log\ndata: ${JSON.stringify(entry)}\n\n`;
  for (const res of state.adminClients) {
    try { res.write(payload); } catch (e) { /* клиент отключён */ }
  }

  // Вывод в консоль
  const icons = { info: 'ℹ', success: '✓', warn: '⚠', error: '✗' };
  console.log(`[${entry.time}] ${icons[type] || 'ℹ'} ${text}`);

  // Дублируем лог в файл в пользовательском каталоге данных
  appendLogToFile(entry);
}

function broadcastAdmin(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of state.adminClients) {
    try { res.write(payload); } catch (e) { /* клиент отключён */ }
  }
}

function broadcastChat(event, data) {
  // SSE событие 'message' зарезервировано в EventSource API, поэтому используем 'chatMsg'
  // (имена SSE событий не могут содержать дефисы)
  const eventName = event === 'message' ? 'chatMsg' : event;
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  
  // Сохраняем сообщение в историю (последние 200)
  if (event === 'message' && data && data.author && data.text) {
    if (!state.chatHistory) state.chatHistory = [];
    state.chatHistory.push({
      author: data.author,
      text: data.text,
      isOwner: data.isOwner || false,
      isMod: data.isMod || false,
      platform: data.platform || null,
      time: new Date().toISOString()
    });
    // Ограничиваем историю 200 сообщениями
    if (state.chatHistory.length > 200) {
      state.chatHistory = state.chatHistory.slice(-200);
    }
  }
  
  // Отправляем в OBS виджет чата
  for (const res of state.chatClients) {
    try { res.write(payload); } catch (e) { /* клиент отключён */ }
  }
  // Отправляем в админ-панель
  for (const res of state.adminClients) {
    try { res.write(payload); } catch (e) { /* клиент отключён */ }
  }
}

function broadcastSoundQueue(queue) {
  const payload = `event: soundQueue\ndata: ${JSON.stringify(queue)}\n\n`;
  for (const res of state.adminClients) {
    try { res.write(payload); } catch (e) { /* клиент отключён */ }
  }
}

function broadcastLikes(likes) {
  const payload = `data: ${JSON.stringify({ likes })}\n\n`;
  for (const res of state.likeClients) {
    try { res.write(payload); } catch (e) { /* клиент отключён */ }
  }
}

/**
 * Лайки, которые нужно показывать сейчас:
 * в тестовом режиме — тестовые (симуляция), в боевом — реальные с YouTube.
 */
function getVisibleLikes() {
  if (state.config && state.config.TEST_MODE) {
    return Number(state.db.testLikes) || 0;
  }
  return Number(state.db.likes) || 0;
}

// Отправка состояния виджета (лайки + раздачи) всем клиентам /events
function broadcastWidgetState(overrides = {}) {
  const gw = state.giveaway;
  const data = {
    likes: getVisibleLikes(),
    giveawayActive: gw.active,
    giveawayTrigger: state.config?.GIVEAWAY_TRIGGERS || state.config?.GIVEAWAY_TRIGGER || '+',
    giveawayReward: gw.prize,
    currencyName: state.config?.CURRENCY_NAME || 'коины',
    claimedCount: gw.participants?.size || 0,
    ...overrides
  };
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  // Импортируем widgetClients из state
  if (state.widgetClients) {
    for (const res of state.widgetClients) {
      try { res.write(payload); } catch {}
    }
  }
}

function shouldShowInChatWidget(text, author) {
  if (!text || text.startsWith('!')) return false;
  // Скрыть сообщения автопоста от бота (ссылки)
  if (author && state.config?.BOT_NAME && author === state.config.BOT_NAME) {
    // Проверяем, является ли текст ссылкой (автопостинг)
    if (text.includes('http://') || text.includes('https://') || text.includes('www.')) {
      addLog(`[shouldShowInChatWidget] Скрыто сообщение автопоста от бота: "${text.substring(0, 50)}..."`, 'debug');
      return false;
    }
  }
  const triggerStr = state.config?.GIVEAWAY_TRIGGERS || state.config?.GIVEAWAY_TRIGGER || '+';
  const triggers = triggerStr.split(/[,;]/).map(t => t.trim()).filter(t => t);
  // Если раздача активна и текст совпадает с триггером — не показываем в виджете чата
  if (state.giveaway?.active && triggers.some(trigger => text.trim() === trigger)) return false;
  // Если раздача неактивна, показываем триггер как обычное сообщение
  return true;
}

function getStatusSnapshot() {
  return {
    likes: getVisibleLikes(),
    ytConnected: state.ytConnected,
    twitchConnected: state.twitchConnected,
    vkplayConnected: state.vkplayConnected,
    obsConnected: state.obsConnected,
    testMode: state.config?.TEST_MODE || false,
    giveawayActive: state.giveaway.active
  };
}

module.exports = { addLog, broadcastAdmin, broadcastChat, broadcastLikes, broadcastSoundQueue, broadcastWidgetState, getVisibleLikes, shouldShowInChatWidget, getStatusSnapshot };
