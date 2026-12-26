const { addLog, broadcastAdmin, broadcastChat, broadcastLikes, broadcastWidgetState, shouldShowInChatWidget, getStatusSnapshot } = require('./utils.js');
const { state } = require('./state.js');
const { getOrCreateUser, saveDb } = require('./storage.js');
const { checkCooldown, handleGiveawayTrigger } = require('./chat-processor.js');
const { playSoundInOBS } = require('./obs.js');

let chatInstances = [];
// ID уже обработанных сообщений YouTube (защита от повторной обработки при переподключении)
const processedMessageIds = new Set();
// ID сообщений, отправленных самим ботом через API (эхо из чата не считается активностью)
const sentMessageIds = new Set();

function rememberSentMessageId(id) {
  if (!id) return;
  sentMessageIds.add(String(id));
  if (sentMessageIds.size > 1000) {
    const oldest = sentMessageIds.values().next().value;
    sentMessageIds.delete(oldest);
  }
}

function isAutopostText(text, config) {
  if (!config || !Array.isArray(config.LINKS)) return false;
  const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const normalizedText = normalize(text);
  if (!normalizedText) return false;
  const fragments = config.LINKS.join(',').split(/[,;]/).map(normalize).filter(Boolean);
  return fragments.includes(normalizedText);
}

function setYoutubeConfig(cfg) {
  state.config = cfg;
}

/**
 * Инициализация YouTube чата
 */
async function initYouTube(cfg) {
  const config = cfg || state.config;
  
  // Очищаем старые подключения
  chatInstances = [];
  
  try {
    await initSingleYouTubeChannel(config);
  } catch (err) {
    addLog(`Ошибка инициализации YouTube: ${err.message}`, 'error');
  }
}

/**
 * Инициализация YouTube канала
 */
async function initSingleYouTubeChannel(fallbackConfig) {
  const config = fallbackConfig || state.config;
  const channelLabel = 'YouTube';
  
  addLog(`[${channelLabel}] Инициализация YouTube чата...`, 'info');
  addLog(`[${channelLabel}] MANUAL_VIDEO_ID: ${config.MANUAL_VIDEO_ID || 'ПУСТОЙ!'}`, 'info');
  
  // Если MANUAL_VIDEO_ID пустой — пробуем получить автоматически
  let videoId = config.MANUAL_VIDEO_ID;
  if (!videoId && config.STREAMER_REFRESH_TOKEN) {
    try {
      const { google } = require('googleapis');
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
        addLog(`[YouTube] Используем STREAMER_CHANNEL_ID: ${channelId}`, 'info');
      } else {
        const channelData = await yt.channels.list({
          part: ['snippet', 'contentDetails'],
          mine: true
        });
        if (channelData.items && channelData.items.length > 0) {
          channelId = channelData.items[0].id;
          addLog(`[YouTube] Получен channelId аккаунта токена: ${channelId}`, 'info');
        }
      }

      // === Метод 1: search.list с eventType: live ===
      // search.list с eventType:live ищет ВСЕ live-видео канала (не только broadcast объекты)
      // Это основной метод — работает для стримов из YouTube Studio и OBS
      addLog(`[YouTube] Метод 1: search.list(eventType:live, channelId:${channelId})`, 'info');
      try {
        const searchData = await yt.search.list({
          part: ['snippet'],
          type: ['video'],
          eventType: 'live',
          channelId: channelId,
          order: 'relevance',
          maxResults: 5
        });

        addLog(`[YouTube] Метод 1: totalResults=${searchData.data?.pageInfo?.totalResults}, items=${searchData.data?.items?.length}`, 'info');
        if (searchData.data?.items?.length > 0) {
          searchData.data.items.forEach((item, i) => {
            addLog(`[YouTube]   [${i}] videoId=${item.id?.videoId}, title=${item.snippet?.title}`, 'info');
          });
        }

        if (searchData.data?.items?.length > 0) {
          videoId = searchData.data.items[0].id.videoId;
          addLog(`[YouTube] Метод 1 найден: live видео: ${videoId}`, 'success');
        } else {
          addLog(`[YouTube] Метод 1: live видео не найдено`, 'warn');
        }
      } catch (searchErr) {
        addLog(`[YouTube] Метод 1 ошибка: ${searchErr.message}`, 'warn');
      }

      // === Метод 2: liveBroadcasts.list(broadcastStatus: active) ===
      // liveBroadcasts.list НЕ принимает channelId — только mine/broadcastStatus/id[]
      // broadcastStatus и mine нельзя использовать вместе
      if (channelId) {
        addLog(`[YouTube] Метод 2: liveBroadcasts.list(broadcastStatus:active, фильтр по channelId)`, 'info');
        try {
          const broadcastData = await yt.liveBroadcasts.list({
            part: ['snippet', 'contentDetails'],
            broadcastStatus: 'active',
            maxResults: 50
          });

          addLog(`[YouTube] Метод 2: totalResults=${broadcastData.data?.pageInfo?.totalResults}, items=${broadcastData.data?.items?.length}`, 'info');
          if (broadcastData.data?.items?.length > 0) {
            broadcastData.data.items.forEach((item, i) => {
              addLog(`[YouTube]   [${i}] broadcastId=${item.id}, channelId=${item.snippet?.channelId}`, 'info');
            });
          }

          if (broadcastData.data?.items?.length > 0) {
            const matched = broadcastData.data.items.find(b => b.snippet?.channelId === channelId);
            if (matched) {
              if (matched.contentDetails?.associatedStreamId) {
                videoId = matched.contentDetails.associatedStreamId;
              } else {
                videoId = matched.id;
              }
              addLog(`[YouTube] Метод 2 найден: active broadcast видео: ${videoId}`, 'success');
            } else {
              addLog(`[YouTube] Метод 2: active broadcast для channelId=${channelId} не найден`, 'warn');
            }
          } else {
            addLog(`[YouTube] Метод 2: active broadcast не найден`, 'warn');
          }
        } catch (bcErr) {
          addLog(`[YouTube] Метод 2 ошибка: ${bcErr.message}`, 'warn');
        }
      } else if (config.STREAMER_REFRESH_TOKEN) {
        // STREAMER_CHANNEL_ID НЕ установлен, но есть токен — используем mine: true
        addLog(`[YouTube] Метод 2: liveBroadcasts.list(mine:true)`, 'info');
        try {
          const broadcastData = await yt.liveBroadcasts.list({
            part: ['snippet', 'contentDetails'],
            mine: true,
            maxResults: 50
          });

          addLog(`[YouTube] Метод 2 (mine): totalResults=${broadcastData.data?.pageInfo?.totalResults}, items=${broadcastData.data?.items?.length}`, 'info');
          if (broadcastData.data?.items?.length > 0) {
            broadcastData.data.items.forEach((item, i) => {
              addLog(`[YouTube]   [${i}] broadcastId=${item.id}, channelId=${item.snippet?.channelId}`, 'info');
            });
          }

          if (broadcastData.data?.items?.length > 0) {
            const matched = broadcastData.data.items.find(b => b.contentDetails?.associatedStreamId);
            if (matched) {
              videoId = matched.contentDetails.associatedStreamId || matched.id;
              addLog(`[YouTube] Метод 2 найден (mine): active broadcast видео: ${videoId}`, 'success');
            }
          }
          addLog(`[YouTube] Метод 2 (mine): active broadcast не найден`, 'warn');
        } catch (bcErr) {
          addLog(`[YouTube] Метод 2 (mine) ошибка: ${bcErr.message}`, 'warn');
        }
      }

      // === Метод 3: liveBroadcasts.list(broadcastStatus: upcoming) ===
      if (!videoId) {
        addLog(`[YouTube] Метод 3: liveBroadcasts.list(broadcastStatus:upcoming)`, 'info');
        try {
          const broadcastData = await yt.liveBroadcasts.list({
            part: ['snippet', 'contentDetails'],
            broadcastStatus: 'upcoming'
          });

          if (broadcastData.data?.items?.length > 0) {
            const matched = broadcastData.data.items.find(b => b.snippet?.channelId === channelId);
            if (matched) {
              if (matched.contentDetails?.associatedStreamId) {
                videoId = matched.contentDetails.associatedStreamId;
              } else {
                videoId = matched.id;
              }
              addLog(`[YouTube] Метод 3 найден: upcoming broadcast видео: ${videoId}`, 'success');
            } else {
              addLog(`[YouTube] Метод 3: upcoming broadcast для channelId не найден`, 'warn');
            }
          } else {
            addLog(`[YouTube] Метод 3: upcoming broadcast не найден`, 'warn');
          }
        } catch (bcErr) {
          addLog(`[YouTube] Метод 3 ошибка: ${bcErr.message}`, 'warn');
        }
      }

      if (!videoId) {
        addLog(`[YouTube] Не удалось найти live стрим ни одним методом`, 'error');
        return;
      }
    } catch (err) {
      addLog(`[YouTube] Ошибка автоопределения ID стрима: ${err.message}`, 'error');
      return;
    }
  }

  if (!videoId) return;

  // Запоминаем ID видео, чтобы обновлять лайки даже при автоопределении стрима
  state.currentVideoId = videoId;
  state.currentStreamId = `youtube:${videoId}`;

  // Сверяем ID трансляции с памятью приветствий (сброс при смене трансляции)
  syncWelcomeMemory(state.currentStreamId);

  // Получаем channelId и liveChatId через YouTube API
  let liveChatId = null;
  let channelId = null;
  
  addLog(`[YouTube] Поиск активной трансляции для videoId: ${videoId}`, 'info');
  
  // Пробуем получить liveChatId и channelId, используя доступные токены
  const tokens = [];
  if (config.BOT_REFRESH_TOKEN) tokens.push({ type: 'BOT', token: config.BOT_REFRESH_TOKEN });
  if (config.STREAMER_REFRESH_TOKEN) tokens.push({ type: 'STREAMER', token: config.STREAMER_REFRESH_TOKEN });
  
  addLog(`[YouTube] Доступные токены: ${tokens.map(t => t.type).join(', ') || 'нет'}`, 'info');
  
  for (const { type, token } of tokens) {
    try {
      addLog(`[YouTube] Получение данных для видео ${videoId} с токеном ${type}...`, 'info');
      const { google } = require('googleapis');
      const oauth2 = new google.auth.OAuth2(
        config.CLIENT_ID,
        config.CLIENT_SECRET,
        config.REDIRECT_URI
      );
      oauth2.setCredentials({ refresh_token: token });
      const yt = google.youtube({ version: 'v3', auth: oauth2 });

      const { data } = await yt.videos.list({
        part: ['liveStreamingDetails', 'snippet', 'status'],
        id: [videoId]
      });

      if (data.items && data.items.length > 0) {
        const video = data.items[0];
        const videoStatus = video.status?.uploadStatus || video.snippet?.liveBroadcastContent || 'unknown';
        addLog(`[YouTube] Статус видео ${videoId}: ${videoStatus}`, 'info');
        
        channelId = video.snippet?.channelId;
        if (video.liveStreamingDetails?.activeLiveChatId) {
          liveChatId = video.liveStreamingDetails.activeLiveChatId;
          addLog(`[YouTube] liveChatId: ${liveChatId} (получен через ${type})`, 'success');
          break; // Успешно получили liveChatId
        } else {
          addLog(`[YouTube] liveChatId не найден — чат отключён или видео не live (статус: ${videoStatus})`, 'warn');
        }
        addLog(`[YouTube] channelId: ${channelId}`, 'info');
        // Если liveChatId не найден, но channelId получен, продолжаем
        break;
      } else {
        addLog(`[YouTube] Видео ${videoId} не найдено через токен ${type}`, 'warn');
      }
    } catch (err) {
      const errorMsg = err.message || 'Неизвестная ошибка';
      if (errorMsg.includes('auth') || errorMsg.includes('token') || errorMsg.includes('permission')) {
        addLog(`[YouTube] Токен ${type} не имеет доступа к видео ${videoId}: ${errorMsg}`, 'warn');
      } else {
        addLog(`[YouTube] Ошибка получения данных через токен ${type}: ${errorMsg}`, 'warn');
      }
      // Пробуем следующий токен
    }
  }
  
  // Если channelId не получен через API, попробуем использовать STREAMER_CHANNEL_ID из конфига
  if (!channelId && config.STREAMER_CHANNEL_ID) {
    channelId = config.STREAMER_CHANNEL_ID;
    addLog(`[YouTube] Используем STREAMER_CHANNEL_ID из конфига: ${channelId}`, 'info');
  }
  
  if (!channelId) {
    addLog(`[YouTube] Не удалось получить channelId. Проверьте токены и STREAMER_CHANNEL_ID.`, 'error');
    addLog(`[YouTube] Убедитесь, что для videoId ${videoId} есть активная трансляция с включённым чатом`, 'error');
    return;
  }
  
  // Сохраняем liveChatId в state для отправки сообщений
  if (liveChatId) {
    state.liveChatId = liveChatId;
    addLog(`[YouTube] liveChatId сохранён в state для отправки сообщений`, 'success');
  } else {
    addLog(`[YouTube] liveChatId не найден — возможно, чат отключён на трансляции или видео не live`, 'warn');
    addLog(`[YouTube] Подключение через channelId ${channelId} (отправка сообщений будет недоступна)`, 'info');
  }

  try {

    // Подключаемся через youtube-chat (новый API: LiveChat.start())
    const { LiveChat } = require('youtube-chat');
    addLog(`[YouTube] Подключение к чату (liveId: ${videoId})`, 'info');
    
    // Время подключения — сообщения старше этого момента считаем историей чата
    const chatStartedAt = Date.now();
    const skipCommandsUntil = chatStartedAt + 10000; // 10 секунд игнорируем команды из истории чата
    
    const chatInstance = new LiveChat({ liveId: videoId });

    // Слушаем события
    chatInstance.on('connected', () => {
      addLog(`[YouTube] YouTube чат подключён к чату`, 'success');
      state.ytConnected = true;
      syncWelcomeMemory(state.currentStreamId);
      broadcastAdmin('status', getStatusSnapshot());
    });

    chatInstance.on('chat', (chatItem) => {
      const messageId = Date.now();
      addLog(`[YouTube] chat event #${messageId} received`, 'debug');
      
      const author = chatItem.authorName || chatItem.author?.name || chatItem.author?.displayName || chatItem.author?.nickname || chatItem.author?.channelId || 'Unknown';
      const userId = chatItem.author?.channelId || chatItem.channelId;
      const rawMessages = chatItem.message || [];
      const text = rawMessages.map(m => m.text || '').join(' ').trim();

      if (!text) {
        addLog(`[YouTube] Пустое сообщение от ${author}, пропускаем (#${messageId})`, 'debug');
        return;
      }

      // Пропускаем старые сообщения из истории чата, которые YouTube отдаёт при первом подключении (backlog)
      const msgTimestamp = chatItem.timestamp ? new Date(chatItem.timestamp).getTime() : 0;
      if (msgTimestamp && msgTimestamp < chatStartedAt - 2000) {
        addLog(`[YouTube] Пропущено старое сообщение из истории чата от ${author}: "${text.substring(0, 50)}" (${new Date(msgTimestamp).toISOString()})`, 'debug');
        return;
      }

      // Защита от повторной обработки одного и того же сообщения
      if (chatItem.id) {
        if (processedMessageIds.has(chatItem.id)) {
          addLog(`[YouTube] Пропущено уже обработанное сообщение ${chatItem.id}`, 'debug');
          return;
        }
        processedMessageIds.add(chatItem.id);
        if (processedMessageIds.size > 1000) {
          const oldest = processedMessageIds.values().next().value;
          processedMessageIds.delete(oldest);
        }
      }

      addLog(`[YouTube] Получено сообщение от ${author} (${userId}): ${text.substring(0, 100)} (#${messageId})`, 'info');
      
      // Отладочная информация
      if (rawMessages.length > 0) {
        addLog(`[YouTube] Частей сообщения: ${rawMessages.length}`, 'debug');
        rawMessages.forEach((m, i) => {
          addLog(`[YouTube]   Часть ${i}: text="${m.text}", type=${m.type || 'unknown'}`, 'debug');
        });
      }

      // youtube-chat отдаёт флаги владельца/модератора в isOwner/isModerator,
      // плюс владельца определяем по каналу стримера, если бейдж не пришёл
      const streamerChannelId = state.config?.STREAMER_CHANNEL_ID || config?.STREAMER_CHANNEL_ID || '';
      const isOwner = chatItem.isOwner === true ||
        (streamerChannelId && String(userId) === String(streamerChannelId)) ||
        chatItem.authorBadges?.some(b => b.name === 'Owner') || false;
      const isMod = chatItem.isModerator === true ||
        chatItem.authorBadges?.some(b => b.name === 'Moderator') || false;
      const isVip = state.db.users[userId]?.isVip || false;
      if (isMod) {
        addLog(`[YouTube] Модератор определён: ${author} (${userId})`, 'debug');
      }
      if (isOwner) {
        addLog(`[YouTube] Автор канала определён: ${author} (${userId})`, 'debug');
      }

      // Обрабатываем команду, но игнорируем команды из истории чата (первые 10 секунд после подключения)
      const isHistory = Date.now() < skipCommandsUntil;
      const isOwnEcho = chatItem.id != null && sentMessageIds.has(String(chatItem.id));
      const streamId = state.currentStreamId || (config.MANUAL_VIDEO_ID ? `youtube:${config.MANUAL_VIDEO_ID}` : 'youtube:unknown');
      processCommand(userId, author, text, isOwner, isMod, isVip, streamId, isHistory, isOwnEcho);
    });

    chatInstance.on('error', (err) => {
      addLog(`[YouTube] Ошибка youtube-chat: ${err?.message || err}`, 'error');
      state.ytConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
    });

    chatInstance.on('end', () => {
      addLog(`[YouTube] YouTube чат завершён`, 'warn');
      state.ytConnected = false;
      broadcastAdmin('status', getStatusSnapshot());
      // Переподключение через 30 сек
      setTimeout(() => {
        if (config.MANUAL_VIDEO_ID) {
          initSingleYouTubeChannel(config).catch(() => {});
        }
      }, 30000);
    });

    // Запускаем чат (новый API)
    await chatInstance.start();

    addLog(`[YouTube] YouTube чат запущен`, 'success');
    state.ytConnected = true;
    broadcastAdmin('status', getStatusSnapshot());
    
    // Сохраняем instance
    chatInstances.push(chatInstance);
  } catch (err) {
    addLog(`[YouTube] Ошибка инициализации youtube-chat: ${err.message}`, 'error');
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

async function processCommand(userId, author, text, isOwner, isMod, isVip, streamId, isHistory = false, isOwnEcho = false) {
  addLog(`[YouTube] processCommand ENTRY: userId=${userId}, author=${author}, text="${text.substring(0, 100)}", isHistory=${isHistory}`, 'debug');
  
  // Если это сообщение из истории чата (первые 10 секунд после подключения), пропускаем обработку команд
  if (isHistory) {
    addLog(`[YouTube] Пропускаем команду из истории чата от ${author}: "${text.substring(0, 50)}"`, 'debug');
    // Только показываем в виджете чата (если нужно)
    const shouldShow = shouldShowInChatWidget(text, author);
    if (shouldShow) {
      const displayName = author || userId;
      const messageId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      broadcastChat('message', {
        id: messageId,
        author: displayName,
        text,
        isOwner,
        isMod,
        isVip,
        hideMs: Number(state.config.CHAT_MESSAGE_HIDE_MS ?? 15000),
        platform: 'youtube'
      });
    }
    return;
  }

  // Обновляем время активности чата для автопостинга.
  // Эхо собственных сообщений бота (включая автопост) не считаем активностью,
  // иначе автопост сам себя «оживлял» бы и никогда не останавливался.
  const isBotAutopostEcho = isAutopostText(text, state.config) &&
    (userId === state.config?.BOT_CHANNEL_ID || author === state.config?.BOT_NAME);
  if (!isOwnEcho && !isBotAutopostEcho) {
    state.lastChatActivity = Date.now();
  }
  
  const user = getOrCreateUser(userId, author, { isOwner, isMod, isVip });
  user.messages += 1;
  // coinsPerMessage может быть в state.config или state.db
  const coinsPerMessage = Number(state.config.COINS_PER_MESSAGE ?? state.db.COINS_PER_MESSAGE ?? 0);
  if (coinsPerMessage > 0) {
    user.coins += coinsPerMessage;
  }
  saveDb();
  broadcastAdmin('users', state.db.users);

  addLog(`[YouTube] Обработка команды от ${user.name} (${userId}): ${text.substring(0, 50)}`, 'info');

  // Отправка приветствия новому пользователю
  sendWelcomeMessage(userId, user.name, streamId)
    .catch(err => addLog(`[YouTube Welcome] Ошибка приветствия для ${user.name}: ${err.message}`, 'error'));

  // Проверяем, должно ли сообщение отображаться в виджете чата
  const shouldShow = shouldShowInChatWidget(text, author);
  addLog(`[YouTube] shouldShowInChatWidget("${text.substring(0, 30)}...") = ${shouldShow}`, 'debug');
  
  // Вывод в прозрачный виджет чата OBS (исключая команды и триггер раздачи)
  if (shouldShow) {
    // Используем displayName как fallback если user.name пустой
    const displayName = user.name || author || userId;
    const messageId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    
    addLog(`[YouTube] Отправка в OBS виджет чата: ${displayName}: ${text.substring(0, 40)}...`, 'info');
    
    broadcastChat('message', {
      id: messageId,
      author: displayName,
      text,
      isOwner: user.isOwner,
      isMod: user.isMod,
      isVip: user.isVip,
      hideMs: Number(state.config.CHAT_MESSAGE_HIDE_MS ?? 15000),
      platform: 'youtube'
    });
  } else {
    addLog(`[YouTube] Сообщение не будет показано в OBS виджете (команда/триггер)`, 'debug');
  }

  const trimmed = text.trim();
  addLog(`[YouTube] trimmed text="${trimmed}" (#${Date.now()})`, 'debug');

  // Участие в раздаче (только если раздача активна)
  const giveawayResult = await handleGiveawayTrigger(userId, user, trimmed);
  if (giveawayResult) {
    addLog(`[YouTube] handleGiveawayTrigger вернул true, возвращаемся (#${Date.now()})`, 'debug');
    return;
  }

  if (!trimmed.startsWith('!')) {
  addLog(`[YouTube] Сообщение не начинается с "!", возвращаемся. trimmed="${trimmed}" (#${Date.now()})`, 'debug');
  return;
}

  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  // Встроенные команды (работают даже в тестовом режиме)
  if (cmd === '!баланс' || cmd === '!коины') {
    addLog(`[YouTube] Отправка баланса для ${user.name}: ${user.coins} ${state.config.CURRENCY_NAME}`, 'info');
    await sendChatMessage(`${user.name}, твой баланс: ${user.coins} ${state.config.CURRENCY_NAME}`);
    return;
  }

  if (cmd === '!команды' || cmd === '!звуки') {
    const sounds = Object.keys(state.config.SOUND_COMMANDS || {}).join(', ');
    const texts = Object.keys(state.config.TEXT_COMMANDS || {}).join(', ');
    addLog(`[YouTube] Отправка списка команд: звуки=${sounds}, тексты=${texts}`, 'info');
    await sendChatMessage(`Звуки (${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME}): ${sounds || 'нет'} | Инфо: ${texts || 'нет'}`);
    return;
  }

  // В тестовом режиме не обрабатываем остальные команды
  if (state.config.TEST_MODE) return;

  // Текстовые команды
  if (state.config.TEXT_COMMANDS && state.config.TEXT_COMMANDS[cmd]) {
    if (await checkCooldown(userId, cmd, user)) return;
    await sendChatMessage(state.config.TEXT_COMMANDS[cmd]);
    return;
  }

  // Персональные VIP-звуки (бесплатно)
  const vipSounds = state.config.VIP_SOUND_COMMANDS?.[userId] || state.config.VIP_SOUND_COMMANDS?.[user.name];
  if (vipSounds && isVip) {
    const vipCmd = Object.keys(state.config.VIP_SOUND_COMMANDS).find(k => k === userId || state.config.VIP_SOUND_COMMANDS[k] === vipSounds);
    if (cmd === `!${vipCmd}`) {
      playSoundInOBS(vipSounds, user.name);
      await sendChatMessage(`🔊 ${user.name}, ваш персональный звук!`);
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
      await sendChatMessage(`🔊 ${user.name} активировал "${cmd}" (-${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME})`);
    } else {
      await sendChatMessage(`@${user.name}, нужно ${state.config.SOUND_PRICE} ${state.config.CURRENCY_NAME} для "${cmd}". У вас: ${user.coins}`);
    }
    return;
  }

  // Модераторские команды
  const modCmd = state.config.MOD_SOUND_COMMANDS?.[cmd];
  if (modCmd && (isOwner || isMod)) {
    playSoundInOBS(modCmd, user.name);
    await sendChatMessage(`🔊 ${user.name} активировал "${cmd}" (модератор)`);
    return;
  }
}

/**
 * Отправить сообщение в YouTube чат (поддержка мультиканала)
 * Использует googleapis с BOT_REFRESH_TOKEN для отправки сообщений
 */
async function sendChatMessage(text, channelName) {
  addLog(`[YouTube] sendChatMessage вызвана с текстом: "${text.substring(0, 100)}"`, 'info');
  // Получаем liveChatId из state
  const liveChatId = state.liveChatId;
  addLog(`[YouTube] Текущий liveChatId: ${liveChatId ? liveChatId : 'NULL'}`, 'info');
  if (!liveChatId) {
    addLog('[YouTube] liveChatId не найден — сообщение не отправлено', 'warn');
    addLog('[YouTube] Проверьте, что трансляция активна и чат включён', 'warn');
    return false;
  }

  // Пробуем отправить сообщение, используя доступные токены
  const tokens = [];
  if (state.config.BOT_REFRESH_TOKEN) tokens.push({ type: 'BOT', token: state.config.BOT_REFRESH_TOKEN });
  if (state.config.STREAMER_REFRESH_TOKEN) tokens.push({ type: 'STREAMER', token: state.config.STREAMER_REFRESH_TOKEN });
  
  if (tokens.length === 0) {
    addLog('[YouTube] Нет доступных токенов для отправки сообщений', 'error');
    return false;
  }
  
  addLog(`[YouTube] Попытка отправить сообщение (${text.substring(0, 50)}${text.length > 50 ? '...' : ''}) в liveChatId: ${liveChatId}`, 'info');
  
  for (const { type, token } of tokens) {
    try {
      addLog(`[YouTube] Используем токен ${type} для отправки`, 'info');
      const { google } = require('googleapis');
      const oauth2 = new google.auth.OAuth2(
        state.config.CLIENT_ID,
        state.config.CLIENT_SECRET,
        state.config.REDIRECT_URI
      );
      oauth2.setCredentials({ refresh_token: token });
      const yt = google.youtube({ version: 'v3', auth: oauth2 });

      // Отправляем через liveChatMessages.insert
      const result = await yt.liveChatMessages.insert({
        part: ['snippet'],
        liveChatId: liveChatId,
        requestBody: {
          snippet: {
            liveChatId: liveChatId,
            type: 'textMessageEvent',
            textMessageDetails: {
              messageText: text
            }
          }
        }
      });

      addLog(`[YouTube] Сообщение успешно отправлено через ${type}`, 'success');
      addLog(`[YouTube] ID сообщения: ${result.data.id}`, 'info');
      rememberSentMessageId(result.data?.id);
      return true; // Успешно отправлено
    } catch (err) {
      const errorMsg = err.message || 'Неизвестная ошибка';
      addLog(`[YouTube] Ошибка отправки через ${type}: ${errorMsg}`, 'error');
      
      // Логируем дополнительные детали ошибки
      if (err.response?.data?.error) {
        const errorDetails = JSON.stringify(err.response.data.error);
        addLog(`[YouTube] Детали ошибки ${type}: ${errorDetails.substring(0, 200)}`, 'error');
      }
      
      // Если ошибка авторизации или доступа (400/403), пробуем следующий токен
      const isAuthError = err.code === 400 || err.code === 403 || 
          errorMsg.includes('auth') || errorMsg.includes('token') || errorMsg.includes('permission') || 
          errorMsg.includes('access') || errorMsg.includes('forbidden') || errorMsg.includes('invalid') ||
          errorMsg.includes('MISSING_REQUIRED_FIELD');
      if (isAuthError) {
        addLog(`[YouTube] Токен ${type} не имеет доступа к чату (код: ${err.code}), пробуем следующий...`, 'warn');
        continue;
      }
      
      // Другие ошибки (нет сети, чат недоступен) — прерываем попытки
      addLog(`[YouTube] Прерываем отправку через ${type} из-за ошибки: ${errorMsg}`, 'error');
      return false;
    }
  }
  
  addLog(`[YouTube] Не удалось отправить сообщение ни через один токен. Проверьте права доступа токенов к чату трансляции.`, 'error');
  addLog(`[YouTube] Убедитесь, что аккаунт, соответствующий токену, имеет доступ к чату трансляции ${liveChatId}`, 'error');
  return false;
}

/**
 * Память приветствий:
 * храним ID трансляции и список уже поприветствованных пользователей.
 * При подключении к чату:
 *  - если ID трансляции совпадает с сохранённым — память сохраняется;
 *  - если ID другой — память обнуляется (начинаем здороваться со всеми заново).
 */
function syncWelcomeMemory(streamId) {
  if (!state.db || !streamId) return;
  const storedStreamId = state.db.welcomeStreamId;
  if (storedStreamId === streamId) {
    if (!state.db.welcomedUsers || typeof state.db.welcomedUsers !== 'object' || Array.isArray(state.db.welcomedUsers)) {
      state.db.welcomedUsers = {};
    }
    return;
  }

  // Миграция со старого формата { [streamId]: { [userId]: ts } }
  const oldMemory = state.db.welcomedUsers;
  if (!storedStreamId && oldMemory && typeof oldMemory === 'object' &&
      oldMemory[streamId] && typeof oldMemory[streamId] === 'object') {
    state.db.welcomeStreamId = streamId;
    state.db.welcomedUsers = oldMemory[streamId];
    saveDb();
    addLog(`[YouTube Welcome] Память приветствий загружена для трансляции ${streamId} (уже поприветствовано: ${Object.keys(state.db.welcomedUsers).length})`, 'info');
    return;
  }

  const hadOldStream = !!storedStreamId && storedStreamId !== streamId;
  state.db.welcomeStreamId = streamId;
  state.db.welcomedUsers = {};
  saveDb();
  addLog(
    hadOldStream
      ? `[YouTube Welcome] Новая трансляция ${streamId} (была ${storedStreamId}) — память приветствий обнулена`
      : `[YouTube Welcome] Сохранена трансляция ${streamId} — память приветствий пуста`,
    'info'
  );
}

/**
 * Отправить приветствие зрителю (один раз за трансляцию)
 */
async function sendWelcomeMessage(userId, userName, streamId) {
  const config = state.config;

  // Проверка включены ли приветствия
  if (!config.WELCOME_ENABLED) {
    addLog(`[YouTube Welcome] Приветствие отключено в настройках (WELCOME_ENABLED=false)`, 'debug');
    return;
  }

  syncWelcomeMemory(streamId);

  if (!state.db.welcomedUsers || typeof state.db.welcomedUsers !== 'object') {
    state.db.welcomedUsers = {};
  }
  // Уже здоровались с этим пользователем в этой трансляции — пропускаем
  if (state.db.welcomedUsers[userId]) return;

  const welcomeMessage = config.WELCOME_MESSAGE || 'Добро пожаловать, {name}! Рады тебя видеть! 🎉';
  const welcomeText = welcomeMessage.replace(/\{name\}/g, userName);

  addLog(`[YouTube Welcome] Отправка приветствия для ${userName} (${userId}), stream: ${streamId}`, 'info');
  const sent = await sendChatMessage(welcomeText);

  if (!sent) {
    addLog(`[YouTube Welcome] Не удалось отправить приветствие для ${userName}`, 'warn');
    return;
  }

  // Запоминаем пользователя, с которым уже поздоровались в этой трансляции
  state.db.welcomedUsers[userId] = Date.now();
  saveDb();

  addLog(`[YouTube] Приветствие отправлено для ${userName} (stream: ${streamId})`, 'success');
}

async function stopYouTube() {
  await stopChat();
}

module.exports = { setYoutubeConfig, initYouTube, stopYouTube, sendChatMessage };
