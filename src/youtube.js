import { addLog, broadcastAdmin, broadcastChat, broadcastLikes, broadcastWidgetState, shouldShowInChatWidget, getStatusSnapshot } from './utils.js';
import { state } from './state.js';
import { getOrCreateUser, saveDb } from './storage.js';
import { checkCooldown, handleGiveawayTrigger } from './chat-processor.js';
import { playSoundInOBS } from './obs.js';

let chatInstance = null;

export function setYoutubeConfig(cfg) {
  state.config = cfg;
}

export async function initYouTube(cfg) {
  const config = cfg || state.config;
  
  // Если MANUAL_VIDEO_ID пустой — пробуем получить автоматически
  let videoId = config.MANUAL_VIDEO_ID;
  if (!videoId && config.STREAMER_REFRESH_TOKEN) {
    try {
      const { google } = await import('googleapis');
      const oauth2 = new google.auth.OAuth2(
        config.CLIENT_ID,
        config.CLIENT_SECRET,
        config.REDIRECT_URI
      );
      oauth2.setCredentials({ refresh_token: config.STREAMER_REFRESH_TOKEN });
      const yt = google.youtube({ version: 'v3', auth: oauth2 });

      const { data } = await yt.liveStreams.list({
        part: ['snippet'],
        mine: true,
        statusFilter: ['active']
      });

      if (data.items && data.items.length > 0) {
        videoId = data.items[0].id;
        addLog(`Автоопределён ID стрима: ${videoId}`, 'success');
        // Сохраняем в базу
        config.MANUAL_VIDEO_ID = videoId;
        state.db.MANUAL_VIDEO_ID = videoId;
        import('./storage.js').then(m => m.saveDb());
      } else {
        addLog('Нет активного стрима для автоопределения ID', 'warn');
        return;
      }
    } catch (err) {
      addLog(`Ошибка автоопределения ID стрима: ${err.message}`, 'error');
      return;
    }
  }

  if (!videoId) return;

  try {
    // Получаем channelId и liveChatId через YouTube API
    let liveChatId = null;
    let channelId = null;
    try {
      addLog(`[YouTube] Получение данных для видео: ${videoId}`, 'info');
      const { google } = await import('googleapis');
      const oauth2 = new google.auth.OAuth2(
        config.CLIENT_ID,
        config.CLIENT_SECRET,
        config.REDIRECT_URI
      );
      oauth2.setCredentials({ refresh_token: config.BOT_REFRESH_TOKEN });
      const yt = google.youtube({ version: 'v3', auth: oauth2 });

      const { data } = await yt.videos.list({
        part: ['liveStreamingDetails', 'snippet'],
        id: [videoId]
      });

      if (data.items && data.items.length > 0) {
        channelId = data.items[0].snippet?.channelId;
        if (data.items[0].liveStreamingDetails?.activeLiveChatId) {
          liveChatId = data.items[0].liveStreamingDetails.activeLiveChatId;
          addLog(`[YouTube] liveChatId: ${liveChatId}`, 'success');
        } else {
          addLog('[YouTube] liveChatId не найден — чат отключён на стриме', 'warn');
        }
        addLog(`[YouTube] channelId: ${channelId}`, 'info');
      } else {
        addLog('[YouTube] Видео не найдено', 'warn');
        return;
      }
    } catch (err) {
      addLog(`[YouTube] Ошибка получения данных: ${err.message}`, 'error');
      return;
    }

    // Подключаемся через youtube-chat (новый API: LiveChat.start())
    const { LiveChat } = await import('youtube-chat');
    addLog(`[YouTube] Подключение к чату (channelId: ${channelId})`, 'info');
    
    chatInstance = new LiveChat({ channelId });

    // Слушаем события
    chatInstance.on('connected', () => {
      addLog('YouTube чат подключён к чату', 'success');
      state.ytConnected = true;
      broadcastAdmin('status', getStatusSnapshot());
    });

    chatInstance.on('chat', (chatItem) => {
      const author = chatItem.authorName || chatItem.author?.name || chatItem.author?.displayName || chatItem.author?.nickname || chatItem.author?.channelId || 'Unknown';
      const userId = chatItem.author?.channelId || chatItem.channelId;
      const text = (chatItem.message || []).map(m => m.text || '').join(' ').trim();

      if (!text) return;

      // Debug: логирование raw полей авторства
      if (!chatItem.authorName && !chatItem.author?.name) {
        addLog(`[Chat] Raw author fields: ${JSON.stringify({ authorId: chatItem.authorId, authorName: chatItem.authorName, authorKeys: Object.keys(chatItem.author || {}) }).substring(0, 200)}`, 'warn');
      }

      const isOwner = chatItem.authorBadges?.some(b => b.name === 'Owner') || false;
      const isMod = chatItem.authorBadges?.some(b => b.name === 'Moderator') || false;
      const isVip = state.db.users[userId]?.isVip || false;

      addLog(`Чат: ${author}: ${text}`, 'info');

      // Обработка команд
      processCommand(userId, author, text, isOwner, isMod, isVip);
    });

    chatInstance.on('error', (err) => {
      addLog(`Ошибка youtube-chat: ${err?.message || err}`, 'error');
      state.ytConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
    });

    chatInstance.on('end', () => {
      addLog('YouTube чат завершён', 'warn');
      state.ytConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
      // Переподключение через 30 сек
      setTimeout(() => {
        if (config.MANUAL_VIDEO_ID) {
          initYouTube(config).catch(() => {});
        }
      }, 30000);
    });

    // Запускаем чат (новый API)
    await chatInstance.start();

    addLog('YouTube чат запущен', 'success');
    state.ytConnected = true;
    broadcastAdmin('status', getStatusSnapshot());
  } catch (err) {
    addLog(`Ошибка инициализации youtube-chat: ${err.message}`, 'error');
    state.ytConnected = false;
    broadcastAdmin('status', getStatusSnapshot());
  }
}

async function stopChat() {
  if (chatInstance) {
    try {
      if (typeof chatInstance.stop === 'function') {
        await chatInstance.stop();
      }
      chatInstance = null;
      addLog('YouTube чат остановлен', 'info');
    } catch (e) {
      addLog(`Ошибка остановки youtube-chat: ${e.message}`, 'error');
    }
  }
}

function processCommand(userId, author, text, isOwner, isMod, isVip) {
  const user = getOrCreateUser(userId, author, { isOwner, isMod, isVip });
  user.messages += 1;
  // coinsPerMessage может быть в state.config или state.db
  const coinsPerMessage = Number(state.config.COINS_PER_MESSAGE ?? state.db.COINS_PER_MESSAGE ?? 0);
  if (coinsPerMessage > 0) {
    user.coins += coinsPerMessage;
  }
  saveDb();

  // Отправка приветствия новому пользователю
  sendWelcomeMessage(userId, user.name);

  // Вывод в прозрачный виджет чата OBS (исключая команды и триггер раздачи)
  if (shouldShowInChatWidget(text)) {
    // Используем displayName как fallback если user.name пустой
    const displayName = user.name || author || userId;
    broadcastChat('message', {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author: displayName,
      text,
      isOwner: user.isOwner,
      isMod: user.isMod,
      isVip: user.isVip,
      hideMs: Number(state.config.CHAT_MESSAGE_HIDE_MS ?? 15000),
      platform: 'youtube'
    });
  }

  // В тестовом режиме не обрабатываем команды — только читаем чат
  if (state.config.TEST_MODE) return;

  const trimmed = text.trim();

  // Участие в раздаче (только если раздача активна)
  if (handleGiveawayTrigger(userId, user, trimmed)) return;

  if (!trimmed.startsWith('!')) return;

  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  // Встроенные команды
  if (cmd === '!баланс' || cmd === '!коины') {
    sendChatMessage(`@${user.name}, у вас ${user.coins} ${state.config.CURRENCY_NAME}.`);
    return;
  }

  if (cmd === '!команды' || cmd === '!звуки') {
    const sounds = Object.keys(state.config.SOUND_COMMANDS || {}).join(', ');
    const texts = Object.keys(state.config.TEXT_COMMANDS || {}).join(', ');
    sendChatMessage(`Звуки (${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME}): ${sounds || 'нет'} | Инфо: ${texts || 'нет'}`);
    return;
  }

  // Текстовые команды
  if (state.config.TEXT_COMMANDS && state.config.TEXT_COMMANDS[cmd]) {
    if (checkCooldown(userId, cmd, user)) return;
    sendChatMessage(state.config.TEXT_COMMANDS[cmd]);
    return;
  }

  // Персональные VIP-звуки (бесплатно)
  const vipSounds = state.config.VIP_SOUND_COMMANDS?.[userId] || state.config.VIP_SOUND_COMMANDS?.[user.name];
  if (vipSounds && isVip) {
    const vipCmd = Object.keys(state.config.VIP_SOUND_COMMANDS).find(k => k === userId || state.config.VIP_SOUND_COMMANDS[k] === vipSounds);
    if (cmd === `!${vipCmd}`) {
      playSoundInOBS(vipSounds, user.name);
      sendChatMessage(`🔊 ${user.name}, ваш персональный звук!`);
      return;
    }
  }

  // Обычные звуковые команды (за коины)
  const soundCmd = state.config.SOUND_COMMANDS[cmd];
  if (soundCmd) {
    if (checkCooldown(userId, cmd, user)) return;
    if (user.coins >= state.config.SOUND_PRICE) {
      user.coins -= state.config.SOUND_PRICE;
      saveDb();
      playSoundInOBS(soundCmd, user.name);
      sendChatMessage(`🔊 ${user.name} активировал "${cmd}" (-${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME})`);
    } else {
      sendChatMessage(`@${user.name}, нужно ${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME} для "${cmd}". У вас: ${user.coins}`);
    }
    return;
  }

  // Модераторские команды
  const modCmd = state.config.MOD_SOUND_COMMANDS?.[cmd];
  if (modCmd && (isOwner || isMod)) {
    playSoundInOBS(modCmd, user.name);
    sendChatMessage(`🔊 ${user.name} активировал "${cmd}" (модератор)`);
    return;
  }
}

export function sendChatMessage(text) {
  if (state.ytConnected && chatInstance) {
    try {
      chatInstance.sendMessage(text);
    } catch (e) {
      addLog(`Ошибка отправки сообщения: ${e.message}`, 'error');
    }
  } else {
    addLog(`[Симуляция] ${text}`, 'info');
  }
}

/**
 * Отправить приветствие новому пользователю
 * Приветствие отправляется только один раз за кулдаун
 */
function sendWelcomeMessage(userId, userName) {
  const config = state.config;
  
  // Проверка включены ли приветствия
  if (!config.WELCOME_ENABLED) return;
  
  const welcomeMessage = config.WELCOME_MESSAGE || 'Добро пожаловать, {name}! Рады тебя видеть! 🎉';
  const cooldownMs = config.WELCOME_COOLDOWN_MS || 300000; // 5 минут по умолчанию
  
  // Проверяем кулдаун
  const lastWelcome = state._lastWelcome || {};
  const lastWelcomeTime = lastWelcome[userId] || 0;
  
  if (Date.now() - lastWelcomeTime < cooldownMs) return;
  
  // Заменяем {name} на имя пользователя
  const welcomeText = welcomeMessage.replace(/\{name\}/g, userName);
  
  // Отправляем приветствие
  sendChatMessage(welcomeText);
  
  // Сохраняем время последнего приветствия
  if (!state._lastWelcome) state._lastWelcome = {};
  state._lastWelcome[userId] = Date.now();
  
  addLog(`Приветствие для ${userName}`, 'success');
}

export async function stopYouTube() {
  await stopChat();
}
