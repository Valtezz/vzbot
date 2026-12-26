const { addLog, broadcastChat, broadcastAdmin, broadcastWidgetState, shouldShowInChatWidget, getStatusSnapshot } = require('./utils.js');
const { state } = require('./state.js');
const { getOrCreateUser, saveDb } = require('./storage.js');
const { checkCooldown, handleGiveawayTrigger } = require('./chat-processor.js');
const { playSoundInOBS } = require('./obs.js');
const tmi = require('tmi.js');

let twitchClient = null;
let twitchConnected = false;

function setTwitchConfig(cfg) {
  state.config = cfg;
}

/**
 * Инициализация Twitch чата
 */
async function initTwitch(cfg) {
  const config = cfg || state.config;
  
  // Нужно: TWITCH_CHANNEL (никнейм канала) и TWITCH_OAUTH (oauth токен)
  const channel = config.TWITCH_CHANNEL || '';
  const oauth = config.TWITCH_OAUTH || '';
  
  if (!channel || !oauth) {
    addLog('Twitch чат отключён — нет TWITCH_CHANNEL или TWITCH_OAUTH', 'warn');
    state.twitchConnected = false;
    return;
  }
  
  try {
    // Создаём клиент tmi.js
    twitchClient = new tmi.Client({
      channels: [channel.toLowerCase()],
      connection: {
        reconnect: true,
        secure: true,
        reconnectDelay: 5000,
        maxReconnectAttempts: 10
      },
      identity: {
        username: 'vzbot_twitch',
        password: oauth
      },
      options: {
        debug: false,
        messageLimit: 50
      }
    });
    
    // Подключаемся
    await twitchClient.connect();
    twitchConnected = true;
    addLog(`Twitch чат подключён к каналу #${channel}`, 'success');
    state.twitchConnected = true;
    broadcastAdmin('status', getStatusSnapshot());
    
    // Слушаем сообщения
    twitchClient.on('message', (channel, tags, message, self) => {
      if (self) return; // Пропускаем свои сообщения
      
      const userId = tags['user-id'] || 'unknown';
      const author = tags['display-name'] || tags['username'] || 'Unknown';
      // Роли определяем автоматически из параметров сообщения Twitch.
      // Владелец канала — broadcaster (или совпадение user-id с room-id),
      // модератор и VIP — по флагам/бейджам сообщения.
      const badges = tags['badges'] || {};
      const badgesRaw = String(tags['badges-raw'] || '');
      const hasBadge = (name) =>
        badges[name] === '1' || badges[name] === 'true' ||
        new RegExp(`(^|,)${name}/1(,|$)`).test(badgesRaw);
      const isOwner = String(tags['room-id'] || '') === String(tags['user-id'] || '') ||
        hasBadge('broadcaster');
      const isMod = tags['mod'] === '1' || hasBadge('moderator');
      const isVip = tags['vip'] === '1' || hasBadge('vip');
      
      if (!message) return;
      
      addLog(`[Twitch] ${author}: ${message}`, 'info');
      
      processTwitchCommand(userId, author, message, isOwner, isMod, isVip);
    });
    
    twitchClient.on('connected', (addr, port) => {
      addLog(`Twitch подключён (${addr}:${port})`, 'success');
      state.twitchConnected = true;
      broadcastAdmin('status', getStatusSnapshot());
    });
    
    twitchClient.on('disconnected', (reason) => {
      addLog(`Twitch отключён: ${reason}`, 'warn');
      state.twitchConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
    });
    
    twitchClient.on('error', (err) => {
      addLog(`Twitch ошибка: ${err.message}`, 'error');
      state.twitchConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
    });
    
  } catch (err) {
    const msg = err?.message || err || 'Неизвестная ошибка';
    addLog(`Ошибка инициализации Twitch: ${msg}`, 'error');
    state.twitchConnected = false;
    broadcastAdmin('status', getStatusSnapshot());
  }
}

/**
 * Остановить Twitch чат
 */
async function stopTwitch() {
  if (twitchClient) {
    try {
      await twitchClient.disconnect();
      twitchClient = null;
      twitchConnected = false;
      state.twitchConnected = false;
      addLog('Twitch чат остановлен', 'info');
      broadcastAdmin('status', getStatusSnapshot());
    } catch (e) {
      addLog(`Ошибка остановки Twitch: ${e.message}`, 'error');
    }
  }
}

/**
 * Отправить сообщение в Twitch чат
 */
function sendTwitchMessage(text) {
  if (twitchClient && twitchConnected) {
    const config = state.config;
    const channel = config.TWITCH_CHANNEL || '';
    try {
      twitchClient.say(channel.toLowerCase(), text);
    } catch (e) {
      addLog(`Ошибка отправки в Twitch: ${e.message}`, 'error');
    }
  } else {
    addLog(`[Twitch Симуляция] ${text}`, 'info');
  }
}

/**
 * Обработка команд из Twitch чата
 */
async function processTwitchCommand(userId, author, text, isOwner, isMod, isVip) {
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
  
  // Отправка приветствия новому пользователю
  sendWelcomeMessage(userId, user.name, `twitch:${config.TWITCH_CHANNEL}`);
  
  // Вывод в прозрачный виджет чата OBS
  if (shouldShowInChatWidget(text, user.name)) {
    broadcastChat('message', {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author: user.name,
      text,
      isOwner: user.isOwner,
      isMod: user.isMod,
      isVip: user.isVip,
      hideMs: Number(config.CHAT_MESSAGE_HIDE_MS ?? 15000),
      platform: 'twitch'
    });
    broadcastAdmin('chat', {
      author: user.name,
      text,
      isOwner: user.isOwner,
      isMod: user.isMod,
      platform: 'twitch'
    });
  }
  
  const trimmed = text.trim();
  
  // Участие в раздаче
  if (await handleGiveawayTrigger(userId, user, trimmed)) return;
  
  if (!trimmed.startsWith('!')) return;
  
  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  
  // Встроенные команды (работают даже в тестовом режиме)
  if (cmd === '!баланс' || cmd === '!коины') {
    sendTwitchMessage(`${user.name}, твой баланс: ${user.coins} ${config.CURRENCY_NAME}`);
    return;
  }
  
  if (cmd === '!команды' || cmd === '!звуки') {
    const sounds = Object.keys(config.SOUND_COMMANDS || {}).join(', ');
    const texts = Object.keys(config.TEXT_COMMANDS || {}).join(', ');
    sendTwitchMessage(`Звуки (${config.SOUND_PRICE} ${config.CURRENCY_NAME}): ${sounds || 'нет'} | Инфо: ${texts || 'нет'}`);
    return;
  }
  
  // В тестовом режиме не обрабатываем остальные команды
  if (config.TEST_MODE) return;
  
  // Текстовые команды
  if (config.TEXT_COMMANDS && config.TEXT_COMMANDS[cmd]) {
    if (await checkCooldown(userId, cmd, user)) return;
    sendTwitchMessage(config.TEXT_COMMANDS[cmd]);
    return;
  }
  
  // Обычные звуковые команды
  const soundCmd = config.SOUND_COMMANDS[cmd];
  if (soundCmd) {
    if (await checkCooldown(userId, cmd, user)) return;
    if (user.coins >= config.SOUND_PRICE) {
      user.coins -= config.SOUND_PRICE;
      saveDb();
      broadcastAdmin('users', state.db.users);
      playSoundInOBS(soundCmd, user.name);
      sendTwitchMessage(`🔊 ${user.name} активировал "${cmd}" (-${config.SOUND_PRICE} ${config.CURRENCY_NAME})`);
    } else {
      sendTwitchMessage(`@${user.name}, нужно ${config.SOUND_PRICE} ${config.CURRENCY_NAME} для "${cmd}". У вас: ${user.coins}`);
    }
    return;
  }
  
  // VIP звуковые команды
  const vipSoundCmd = config.VIP_SOUND_COMMANDS?.[cmd];
  if (vipSoundCmd && isVip) {
    if (await checkCooldown(userId, cmd, user)) return;
    const vipPrice = config.VIP_SOUND_PRICE || 20;
    if (user.coins >= vipPrice) {
      user.coins -= vipPrice;
      saveDb();
      broadcastAdmin('users', state.db.users);
      playSoundInOBS(vipSoundCmd, user.name);
      sendTwitchMessage(`⭐ ${user.name} активировал VIP-команду "${cmd}" (-${vipPrice} ${config.CURRENCY_NAME})`);
    } else {
      sendTwitchMessage(`@${user.name}, нужно ${vipPrice} ${config.CURRENCY_NAME} для VIP-команды "${cmd}". У вас: ${user.coins}`);
    }
    return;
  }
  
  // Модераторские команды
  const modCmd = config.MOD_SOUND_COMMANDS?.[cmd];
  if (modCmd && (isOwner || isMod)) {
    playSoundInOBS(modCmd, user.name);
    sendTwitchMessage(`🛡️ ${user.name} активировал мод-команду "${cmd}"`);
    return;
  }
}

/**
 * Отправить приветствие новому пользователю
 * Приветствие отправляется только один раз за кулдаун
 */
function sendWelcomeMessage(userId, userName, streamId) {
  const config = state.config;
  
  // Проверка включены ли приветствия
  if (!config.WELCOME_ENABLED) return;
  
  const welcomeMessage = config.WELCOME_MESSAGE || 'Добро пожаловать, {name}! Рады тебя видеть! 🎉';
  
  // Ключ приветствия: userId + ':' + streamId (привязка к трансляции)
  const welcomeKey = `${userId}:${streamId}`;
  const lastWelcome = state._lastWelcome || {};
  
  // Если в рамках ЭТОЙ трансляции уже приветствовали — пропускаем
  if (lastWelcome[welcomeKey]) return;
  
  // Заменяем {name} на имя пользователя
  const welcomeText = welcomeMessage.replace(/\{name\}/g, userName);
  
  // Отправляем приветствие
  sendTwitchMessage(welcomeText);
  
  // Сохраняем что приветствовали
  if (!state._lastWelcome) state._lastWelcome = {};
  state._lastWelcome[welcomeKey] = Date.now();
  
  addLog(`[Twitch] Приветствие для ${userName} (stream: ${streamId})`, 'success');
}

module.exports = { setTwitchConfig, initTwitch, stopTwitch };
