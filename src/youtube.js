import { addLog, broadcastAdmin, broadcastChat, broadcastLikes, broadcastWidgetState, shouldShowInChatWidget, getStatusSnapshot } from './utils.js';
import { state } from './state.js';
import { getOrCreateUser, saveDb } from './storage.js';
import { checkCooldown, handleGiveawayTrigger } from './chat-processor.js';
import { playSoundInOBS } from './obs.js';

let chatInstances = [];

export function setYoutubeConfig(cfg) {
  state.config = cfg;
}

/**
 * Инициализация YouTube чатов для всех каналов
 */
export async function initYouTube(cfg) {
  const config = cfg || state.config;
  
  // Очищаем старые подключения
  chatInstances = [];
  
  // Если мультиканал включён — подключаем все каналы
  if (config.MULTI_CHANNEL_ENABLED && config.CHANNELS && config.CHANNELS.length > 0) {
    const youtubeChannels = config.CHANNELS.filter(ch => ch.platform === 'youtube' && ch.enabled);
    
    for (const channel of youtubeChannels) {
      try {
        await initSingleYouTubeChannel(channel);
      } catch (err) {
        addLog(`Ошибка инициализации YouTube канала "${channel.name}": ${err.message}`, 'error');
      }
    }
    
    state.ytConnected = chatInstances.length > 0;
    broadcastAdmin('status', getStatusSnapshot());
    return;
  }
  
  // Режим одного канала (старая логика)
  try {
    await initSingleYouTubeChannel(null, config);
  } catch (err) {
    addLog(`Ошибка инициализации YouTube: ${err.message}`, 'error');
  }
}

/**
 * Инициализация одного YouTube канала
 */
async function initSingleYouTubeChannel(channel, fallbackConfig) {
  const config = channel ? { ...fallbackConfig, ...channel } : fallbackConfig || state.config;
  const channelLabel = channel?.name || 'YouTube';
  
  addLog(`[${channelLabel}] Инициализация YouTube чата...`, 'info');
  addLog(`[${channelLabel}] MANUAL_VIDEO_ID: ${config.MANUAL_VIDEO_ID || 'ПУСТОЙ!'}`, 'info');
  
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

      let channelId = null;

      // Определяем channelId: из настроек или из токена
      if (config.STREAMER_CHANNEL_ID) {
        channelId = config.STREAMER_CHANNEL_ID;
        addLog(`[${channel?.name || 'YouTube'}] Используем STREAMER_CHANNEL_ID: ${channelId}`, 'info');
      } else {
        const channelData = await yt.channels.list({
          part: ['snippet', 'contentDetails'],
          mine: true
        });
        if (channelData.items && channelData.items.length > 0) {
          channelId = channelData.items[0].id;
          addLog(`[${channel?.name || 'YouTube'}] Получен channelId аккаунта токена: ${channelId}`, 'info');
        }
      }

      // === Метод 1: search.list с eventType: live ===
      // search.list с eventType:live ищет ВСЕ live-видео канала (не только broadcast объекты)
      // Это основной метод — работает для стримов из YouTube Studio и OBS
      addLog(`[${channel?.name || 'YouTube'}] Метод 1: search.list(eventType:live, channelId:${channelId})`, 'info');
      try {
        const searchData = await yt.search.list({
          part: ['snippet'],
          type: ['video'],
          eventType: 'live',
          channelId: channelId,
          order: 'relevance',
          maxResults: 5
        });

        addLog(`[${channel?.name || 'YouTube'}] Метод 1: totalResults=${searchData.data?.pageInfo?.totalResults}, items=${searchData.data?.items?.length}`, 'info');
        if (searchData.data?.items?.length > 0) {
          searchData.data.items.forEach((item, i) => {
            addLog(`[${channel?.name || 'YouTube'}]   [${i}] videoId=${item.id?.videoId}, title=${item.snippet?.title}`, 'info');
          });
        }

        if (searchData.items && searchData.items.length > 0) {
          videoId = searchData.items[0].id.videoId;
          addLog(`[${channel?.name || 'YouTube'}] Метод 1 найден: live видео: ${videoId}`, 'success');
        } else {
          addLog(`[${channel?.name || 'YouTube'}] Метод 1: live видео не найдено`, 'warn');
        }
      } catch (searchErr) {
        addLog(`[${channel?.name || 'YouTube'}] Метод 1 ошибка: ${searchErr.message}`, 'warn');
      }

      // === Метод 2: liveBroadcasts.list(broadcastStatus: active) ===
      // liveBroadcasts.list НЕ принимает channelId — только mine/broadcastStatus/id[]
      // broadcastStatus и mine нельзя использовать вместе
      if (channelId) {
        addLog(`[${channel?.name || 'YouTube'}] Метод 2: liveBroadcasts.list(broadcastStatus:active, фильтр по channelId)`, 'info');
        try {
          const broadcastData = await yt.liveBroadcasts.list({
            part: ['snippet', 'contentDetails'],
            broadcastStatus: 'active',
            maxResults: 50
          });

          addLog(`[${channel?.name || 'YouTube'}] Метод 2: totalResults=${broadcastData.data?.pageInfo?.totalResults}, items=${broadcastData.data?.items?.length}`, 'info');
          if (broadcastData.data?.items?.length > 0) {
            broadcastData.data.items.forEach((item, i) => {
              addLog(`[${channel?.name || 'YouTube'}]   [${i}] broadcastId=${item.id}, channelId=${item.snippet?.channelId}`, 'info');
            });
          }

          if (broadcastData.items && broadcastData.items.length > 0) {
            const matched = broadcastData.items.find(b => b.snippet?.channelId === channelId);
            if (matched) {
              if (matched.contentDetails?.associatedStreamId) {
                videoId = matched.contentDetails.associatedStreamId;
              } else {
                videoId = matched.id;
              }
              addLog(`[${channel?.name || 'YouTube'}] Метод 2 найден: active broadcast видео: ${videoId}`, 'success');
            } else {
              addLog(`[${channel?.name || 'YouTube'}] Метод 2: active broadcast для channelId=${channelId} не найден`, 'warn');
            }
          } else {
            addLog(`[${channel?.name || 'YouTube'}] Метод 2: active broadcast не найден`, 'warn');
          }
        } catch (bcErr) {
          addLog(`[${channel?.name || 'YouTube'}] Метод 2 ошибка: ${bcErr.message}`, 'warn');
        }
      } else if (config.STREAMER_REFRESH_TOKEN) {
        // STREAMER_CHANNEL_ID НЕ установлен, но есть токен — используем mine: true
        addLog(`[${channel?.name || 'YouTube'}] Метод 2: liveBroadcasts.list(mine:true)`, 'info');
        try {
          const broadcastData = await yt.liveBroadcasts.list({
            part: ['snippet', 'contentDetails'],
            mine: true,
            maxResults: 50
          });

          addLog(`[${channel?.name || 'YouTube'}] Метод 2 (mine): totalResults=${broadcastData.data?.pageInfo?.totalResults}, items=${broadcastData.data?.items?.length}`, 'info');
          if (broadcastData.data?.items?.length > 0) {
            broadcastData.data.items.forEach((item, i) => {
              addLog(`[${channel?.name || 'YouTube'}]   [${i}] broadcastId=${item.id}, channelId=${item.snippet?.channelId}`, 'info');
            });
          }

          if (broadcastData.items && broadcastData.items.length > 0) {
            const matched = broadcastData.items.find(b => b.contentDetails?.associatedStreamId);
            if (matched) {
              videoId = matched.contentDetails.associatedStreamId || matched.id;
              addLog(`[${channel?.name || 'YouTube'}] Метод 2 найден (mine): active broadcast видео: ${videoId}`, 'success');
            }
          }
          addLog(`[${channel?.name || 'YouTube'}] Метод 2 (mine): active broadcast не найден`, 'warn');
        } catch (bcErr) {
          addLog(`[${channel?.name || 'YouTube'}] Метод 2 (mine) ошибка: ${bcErr.message}`, 'warn');
        }
      }

      // === Метод 3: liveBroadcasts.list(broadcastStatus: upcoming) ===
      if (!videoId) {
        addLog(`[${channel?.name || 'YouTube'}] Метод 3: liveBroadcasts.list(broadcastStatus:upcoming)`, 'info');
        try {
          const broadcastData = await yt.liveBroadcasts.list({
            part: ['snippet', 'contentDetails'],
            broadcastStatus: 'upcoming'
          });

          if (broadcastData.items && broadcastData.items.length > 0) {
            const matched = broadcastData.items.find(b => b.snippet?.channelId === channelId);
            if (matched) {
              if (matched.contentDetails?.associatedStreamId) {
                videoId = matched.contentDetails.associatedStreamId;
              } else {
                videoId = matched.id;
              }
              addLog(`[${channel?.name || 'YouTube'}] Метод 3 найден: upcoming broadcast видео: ${videoId}`, 'success');
            } else {
              addLog(`[${channel?.name || 'YouTube'}] Метод 3: upcoming broadcast для channelId не найден`, 'warn');
            }
          } else {
            addLog(`[${channel?.name || 'YouTube'}] Метод 3: upcoming broadcast не найден`, 'warn');
          }
        } catch (bcErr) {
          addLog(`[${channel?.name || 'YouTube'}] Метод 3 ошибка: ${bcErr.message}`, 'warn');
        }
      }

      if (!videoId) {
        addLog(`[${channel?.name || 'YouTube'}] Не удалось найти live стрим ни одним методом`, 'error');
        return;
      }
    } catch (err) {
      addLog(`[${channel?.name || 'YouTube'}] Ошибка автоопределения ID стрима: ${err.message}`, 'error');
      return;
    }
  }

  if (!videoId) return;

  try {
    // Получаем channelId и liveChatId через YouTube API
    let liveChatId = null;
    let channelId = null;
    try {
      addLog(`[${channel?.name || 'YouTube'}] Получение данных для видео: ${videoId}`, 'info');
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
          addLog(`[${channel?.name || 'YouTube'}] liveChatId: ${liveChatId}`, 'success');
        } else {
          addLog(`[${channel?.name || 'YouTube'}] liveChatId не найден — чат отключён на стриме`, 'warn');
        }
        addLog(`[${channel?.name || 'YouTube'}] channelId: ${channelId}`, 'info');
      } else {
        addLog(`[${channel?.name || 'YouTube'}] Видео не найдено`, 'warn');
        return;
      }
    } catch (err) {
      addLog(`[${channel?.name || 'YouTube'}] Ошибка получения данных: ${err.message}`, 'error');
      return;
    }

    // Подключаемся через youtube-chat (новый API: LiveChat.start())
    const { LiveChat } = await import('youtube-chat');
    addLog(`[${channel?.name || 'YouTube'}] Подключение к чату (channelId: ${channelId})`, 'info');
    
    const chatInstance = new LiveChat({ channelId });

    // Слушаем события
    chatInstance.on('connected', () => {
      addLog(`[${channel?.name || 'YouTube'}] YouTube чат подключён к чату`, 'success');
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
        addLog(`[${channel?.name || 'YouTube'}] Raw author fields: ${JSON.stringify({ authorId: chatItem.authorId, authorName: chatItem.authorName, authorKeys: Object.keys(chatItem.author || {}) }).substring(0, 200)}`, 'warn');
      }

      const isOwner = chatItem.authorBadges?.some(b => b.name === 'Owner') || false;
      const isMod = chatItem.authorBadges?.some(b => b.name === 'Moderator') || false;
      const isVip = state.db.users[userId]?.isVip || false;

      addLog(`[${channel?.name || 'YouTube'}] Чат: ${author}: ${text}`, 'info');

      processCommand(userId, author, text, isOwner, isMod, isVip, `youtube:${config.MANUAL_VIDEO_ID || state.currentStreamId}`);
    });

    chatInstance.on('error', (err) => {
      addLog(`[${channel?.name || 'YouTube'}] Ошибка youtube-chat: ${err?.message || err}`, 'error');
      state.ytConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
    });

    chatInstance.on('end', () => {
      addLog(`[${channel?.name || 'YouTube'}] YouTube чат завершён`, 'warn');
      state.ytConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
      // Переподключение через 30 сек
      setTimeout(() => {
        if (config.MANUAL_VIDEO_ID) {
          initSingleYouTubeChannel(channel, fallbackConfig).catch(() => {});
        }
      }, 30000);
    });

    // Запускаем чат (новый API)
    await chatInstance.start();

    addLog(`[${channel?.name || 'YouTube'}] YouTube чат запущен`, 'success');
    state.ytConnected = true;
    broadcastAdmin('status', getStatusSnapshot());
    
    // Сохраняем instance
    chatInstances.push(chatInstance);
  } catch (err) {
    addLog(`[${channel?.name || 'YouTube'}] Ошибка инициализации youtube-chat: ${err.message}`, 'error');
    state.ytConnected = false;
    broadcastAdmin('status', getStatusSnapshot());
  }
}

/**
 * Остановить все YouTube чаты
 */
async function stopChat() {
  for (const chatInstance of chatInstances) {
    try {
      if (typeof chatInstance.stop === 'function') {
        await chatInstance.stop();
      }
    } catch (e) {
      addLog(`Ошибка остановки youtube-chat: ${e.message}`, 'error');
    }
  }
  chatInstances = [];
  addLog('Все YouTube чаты остановлены', 'info');
}

async function processCommand(userId, author, text, isOwner, isMod, isVip, streamId) {
  const user = getOrCreateUser(userId, author, { isOwner, isMod, isVip });
  user.messages += 1;
  // coinsPerMessage может быть в state.config или state.db
  const coinsPerMessage = Number(state.config.COINS_PER_MESSAGE ?? state.db.COINS_PER_MESSAGE ?? 0);
  if (coinsPerMessage > 0) {
    user.coins += coinsPerMessage;
  }
  saveDb();

  // Отправка приветствия новому пользователю
  sendWelcomeMessage(userId, user.name, streamId);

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
    await sendChatMessage(`@${user.name}, у вас ${user.coins} ${state.config.CURRENCY_NAME}.`, channelName);
    return;
  }

  if (cmd === '!команды' || cmd === '!звуки') {
    const sounds = Object.keys(state.config.SOUND_COMMANDS || {}).join(', ');
    const texts = Object.keys(state.config.TEXT_COMMANDS || {}).join(', ');
    await sendChatMessage(`Звуки (${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME}): ${sounds || 'нет'} | Инфо: ${texts || 'нет'}`, channelName);
    return;
  }

  // Текстовые команды
  if (state.config.TEXT_COMMANDS && state.config.TEXT_COMMANDS[cmd]) {
    if (await checkCooldown(userId, cmd, user)) return;
    await sendChatMessage(state.config.TEXT_COMMANDS[cmd], channelName);
    return;
  }

  // Персональные VIP-звуки (бесплатно)
  const vipSounds = state.config.VIP_SOUND_COMMANDS?.[userId] || state.config.VIP_SOUND_COMMANDS?.[user.name];
  if (vipSounds && isVip) {
    const vipCmd = Object.keys(state.config.VIP_SOUND_COMMANDS).find(k => k === userId || state.config.VIP_SOUND_COMMANDS[k] === vipSounds);
    if (cmd === `!${vipCmd}`) {
      playSoundInOBS(vipSounds, user.name);
      await sendChatMessage(`🔊 ${user.name}, ваш персональный звук!`, channelName);
      return;
    }
  }

  // Обычные звуковые команды (за коины)
  const soundCmd = state.config.SOUND_COMMANDS[cmd];
  if (soundCmd) {
    if (await checkCooldown(userId, cmd, user)) return;
    if (user.coins >= state.config.SOUND_PRICE) {
      user.coins -= state.config.SOUND_PRICE;
      saveDb();
      playSoundInOBS(soundCmd, user.name);
      await sendChatMessage(`🔊 ${user.name} активировал "${cmd}" (-${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME})`, channelName);
    } else {
      await sendChatMessage(`@${user.name}, нужно ${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME} для "${cmd}". У вас: ${user.coins}`, channelName);
    }
    return;
  }

  // Модераторские команды
  const modCmd = state.config.MOD_SOUND_COMMANDS?.[cmd];
  if (modCmd && (isOwner || isMod)) {
    playSoundInOBS(modCmd, user.name);
    await sendChatMessage(`🔊 ${user.name} активировал "${cmd}" (модератор)`, channelName);
    return;
  }
}

/**
 * Отправить сообщение в YouTube чат (поддержка мультиканала)
 * Использует googleapis с BOT_REFRESH_TOKEN для отправки сообщений
 */
export async function sendChatMessage(text, channelName) {
  try {
    const { google } = await import('googleapis');
    const oauth2 = new google.auth.OAuth2(
      state.config.CLIENT_ID,
      state.config.CLIENT_SECRET,
      state.config.REDIRECT_URI
    );
    oauth2.setCredentials({ refresh_token: state.config.BOT_REFRESH_TOKEN });
    const yt = google.youtube({ version: 'v3', auth: oauth2 });

    // Получаем liveChatId из state
    const liveChatId = state.liveChatId;
    if (!liveChatId) {
      addLog('[YouTube] liveChatId не найден — сообщение не отправлено', 'warn');
      return;
    }

    // Отправляем через liveChatMessages.insert
    await yt.liveChatMessages.insert({
      part: ['snippet'],
      liveChatId: liveChatId,
      requestBody: {
        snippet: {
          type: 'textMessageEvent',
          textMessageDetails: {
            messageText: text
          }
        }
      }
    });

    addLog(`[YouTube] Сообщение отправлено: ${text}`, 'success');
  } catch (err) {
    addLog(`[YouTube] Ошибка отправки сообщения: ${err.message}`, 'error');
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
  chatInstances.forEach(chat => {
    if (chat.sendMessage) {
      chat.sendMessage(welcomeText).catch(() => {});
    }
  });
  
  // Сохраняем что приветствовали
  if (!state._lastWelcome) state._lastWelcome = {};
  state._lastWelcome[welcomeKey] = Date.now();
  
  addLog(`[YouTube] Приветствие для ${userName} (stream: ${streamId})`, 'success');
}

export async function stopYouTube() {
  await stopChat();
}
