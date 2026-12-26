const { addLog, broadcastChat, broadcastAdmin, broadcastLikes, broadcastWidgetState, getVisibleLikes, shouldShowInChatWidget, getStatusSnapshot } = require('./utils.js');
const { state } = require('./state.js');
const { enqueueSound, playSoundInOBS } = require('./obs.js');
const { getOrCreateUser, saveDb, DEFAULTS } = require('./storage.js');
const { checkCooldown, handleGiveawayTrigger } = require('./chat-processor.js');
const { sendChatMessage: ytSendChatMessage } = require('./youtube.js');

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function applyMessageVars(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
  ));
}

function startTimers(cfg) {
  state.config = cfg;
  
  // Инициализируем lastChatActivity если не установлено
  if (!state.lastChatActivity) {
    state.lastChatActivity = Date.now();
  }

  // Проверка лайков (только в боевом режиме, нужен токен YouTube)
  const likeCheckInterval = setInterval(() => {
    refreshLiveLikes().catch(() => {});
  }, state.config.LIKE_CHECK_INTERVAL_MS);
  // Сразу обновляем лайки при запуске в боевом режиме
  refreshLiveLikes().catch(() => {});

  // Проверка неактивности
  const inactivityCheck = setInterval(() => {
    if (state.config.INACTIVITY_LIMIT_MS <= 0) return;
    const lastActivity = state.lastActivity || Date.now();
    if (Date.now() - lastActivity > state.config.INACTIVITY_LIMIT_MS) {
      addLog('Превышен лимит неактивности', 'warn');
    }
  }, 60000);

  // Автопостинг текста (только в боевом режиме)
  let postPaused = false;
  let postingActive = false;
  const postInterval = setInterval(async () => {
    if (state.config.TEST_MODE) return;
    if (!state.config.LINKS || state.config.LINKS.length === 0) return;
    
    // Проверяем неактивность чата (последнее сообщение от пользователя, не от бота)
    const lastActivity = state.lastChatActivity || Date.now();
    const timeSinceActivity = Date.now() - lastActivity;
    
    if (state.config.INACTIVITY_LIMIT_MS > 0 && timeSinceActivity > state.config.INACTIVITY_LIMIT_MS) {
      if (!postPaused) {
        addLog('Автопостинг приостановлен — чат неактивен', 'warn');
        postPaused = true;
      }
      return;
    }
    
    // Чат активен — возобновляем постинг если был приостановлен
    if (postPaused) {
      addLog('Автопостинг возобновлён — чат активен', 'info');
      postPaused = false;
    }
    
    // Если уже идет отправка фрагментов, пропускаем этот интервал
    if (postingActive) {
      return;
    }
    postingActive = true;
    
    // Разделяем текст на фрагменты по запятой или точке с запятой
    const text = state.config.LINKS.join(','); // LINKS — массив строк, объединяем
    const fragments = text.split(/[,;]/).map(f => f.trim()).filter(f => f.length > 0);
    const gapMs = state.config.POST_GAP_MS || 10000;
    
    // Отправляем каждый фрагмент с задержкой
    for (let i = 0; i < fragments.length; i++) {
      await ytSendChatMessage(fragments[i]);
      if (i < fragments.length - 1) {
        await delay(gapMs);
      }
    }
    
    postingActive = false;
  }, state.config.POST_INTERVAL_MS);

  addLog(`Таймеры запущены (лайки: ${state.config.LIKE_CHECK_INTERVAL_MS / 1000}с, посты: ${state.config.POST_INTERVAL_MS / 60000}м, неактивность: ${state.config.INACTIVITY_LIMIT_MS / 1000}с)`, 'info');
}

async function initYouTube(cfg) {
  const config = cfg || state.config;
  if (!config.MANUAL_VIDEO_ID || config.TEST_MODE) return;

  try {
    const { initYouTube: initChat } = require('./youtube.js');
    await initChat(config);
    state.ytConnected = true;
    addLog('YouTube чат подключён', 'success');
  } catch (e) {
    addLog(`Ошибка подключения YouTube: ${e.message}`, 'error');
  }
}

async function stopYouTube() {
  try {
    const { stopYouTube: stopChat } = require('./youtube.js');
    await stopChat();
    state.ytConnected = false;
    addLog('YouTube чат отключён', 'info');
  } catch (e) {
    addLog(`Ошибка отключения YouTube: ${e.message}`, 'error');
  }
}

// === Обработка команд из чата ===
async function handleIncomingMessage(chatItem) {
  const config = state.config;
  const userId = chatItem.userId || chatItem.externalChannelId;
  const author = chatItem.author || 'Unknown';
  const text = chatItem.text || '';
  // Роли передаются в параметрах сообщения. Если параметр не указан —
  // сохраняем ранее определённую роль пользователя.
  const roles = {};
  if (chatItem.isOwner !== undefined) roles.isOwner = !!chatItem.isOwner;
  if (chatItem.isMod !== undefined) roles.isMod = !!chatItem.isMod;
  if (chatItem.isVip !== undefined) roles.isVip = !!chatItem.isVip;

  const user = getOrCreateUser(userId, author, roles);
  if (String(userId).startsWith('sim_')) user.isTestUser = true;
  const isOwner = !!user.isOwner;
  const isMod = !!user.isMod;
  const isVip = !!user.isVip;
  user.messages += 1;
  user.coins += Number(config.COINS_PER_MESSAGE || 0);
  saveDb();
  
  // Отправляем обновлённых пользователей в админ-панель
  broadcastAdmin('users', state.db.users);
  
  // Обновляем время активности чата
  state.lastChatActivity = Date.now();

  // Вывод в прозрачный виджет чата OBS (исключая команды и триггер раздачи)
  if (shouldShowInChatWidget(text, user.name)) {
    broadcastChat('message', {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author: user.name,
      text,
      isOwner: user.isOwner,
      isMod: user.isMod,
      isVip: user.isVip,
      hideMs: Number(config.CHAT_MESSAGE_HIDE_MS ?? 15000)
    });
    // Отправляем в админ-панель
    broadcastAdmin('chat', {
      author: user.name,
      text,
      isOwner: user.isOwner,
      isMod: user.isMod
    });
  }

  const trimmed = text.trim();

  // Участие в раздаче (только если раздача активна)
  if (await handleGiveawayTrigger(userId, user, trimmed)) return;

  if (!trimmed.startsWith('!')) return;

  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  // Встроенные команды
  if (cmd === '!баланс' || cmd === '!коины') {
    await ytSendChatMessage(`${user.name}, твой баланс: ${user.coins} ${config.CURRENCY_NAME}`);
    return;
  }

  if (cmd === '!команды' || cmd === '!звуки') {
    const sounds = Object.keys(config.SOUND_COMMANDS || {}).join(', ');
    const texts = Object.keys(config.TEXT_COMMANDS || {}).join(', ');
    await ytSendChatMessage(`Звуки (${config.SOUND_PRICE} ${config.CURRENCY_NAME}): ${sounds || 'нет'} | Инфо: ${texts || 'нет'}`);
    return;
  }

  // Текстовые команды
  if (config.TEXT_COMMANDS && config.TEXT_COMMANDS[cmd]) {
    if (await checkCooldown(userId, cmd, user)) return;
    await ytSendChatMessage(config.TEXT_COMMANDS[cmd]);
    return;
  }

  // Обычные звуковые команды (за коины)
  const soundCmd = config.SOUND_COMMANDS[cmd];
  if (soundCmd) {
    if (await checkCooldown(userId, cmd, user)) return;
    if (user.coins >= config.SOUND_PRICE) {
      user.coins -= config.SOUND_PRICE;
      saveDb();
      broadcastAdmin('users', state.db.users);
      playSound(soundCmd);
      await ytSendChatMessage(`🔊 ${user.name} активировал "${cmd}" (-${config.SOUND_PRICE} ${config.CURRENCY_NAME})`);
    } else {
      await ytSendChatMessage(`@${user.name}, нужно ${config.SOUND_PRICE} ${config.CURRENCY_NAME} для "${cmd}". У вас: ${user.coins}`);
    }
    return;
  }

  // VIP звуковые команды (за коины, только для VIP)
  const vipSoundCmd = config.VIP_SOUND_COMMANDS ? config.VIP_SOUND_COMMANDS[cmd] : null;
  if (vipSoundCmd && isVip) {
    if (await checkCooldown(userId, cmd, user)) return;
    const vipPrice = config.VIP_SOUND_PRICE || 20;
    if (user.coins >= vipPrice) {
      user.coins -= vipPrice;
      saveDb();
      broadcastAdmin('users', state.db.users);
      playSound(vipSoundCmd);
      await ytSendChatMessage(`⭐ ${user.name} активировал VIP-команду "${cmd}" (-${vipPrice} ${config.CURRENCY_NAME})`);
    } else {
      await ytSendChatMessage(`@${user.name}, нужно ${vipPrice} ${config.CURRENCY_NAME} для VIP-команды "${cmd}". У вас: ${user.coins}`);
    }
    return;
  }

  // Модераторские звуковые команды (бесплатно, только для модеров)
  const modCmd = config.MOD_SOUND_COMMANDS ? config.MOD_SOUND_COMMANDS[cmd] : null;
  if (modCmd && (isOwner || isMod)) {
    playSound(modCmd);
    await ytSendChatMessage(`🛡️ ${user.name} активировал мод-команду "${cmd}"`);
    return;
  }
}

function playSound(path) {
  try {
    playSoundInOBS(path);
  } catch (e) {
    addLog(`Ошибка звука: ${e.message}`, 'warn');
  }
}

// === Раздачи ===
async function startGiveaway(prize, durationMs) {
  const config = state.config;
  // Очищаем предыдущий таймер
  if (state.giveaway.timer) {
    clearTimeout(state.giveaway.timer);
    state.giveaway.timer = null;
  }
  state.giveaway.active = true;
  state.giveaway.prize = prize;
  state.giveaway.duration = durationMs || 60000;
  state.giveaway.participants = new Map();
  state.giveaway.startTime = Date.now();
  state.giveaway.endTime = Date.now() + durationMs;

  const triggerLabel = config.GIVEAWAY_TRIGGERS || config.GIVEAWAY_TRIGGER || '+';
  const durationSeconds = Math.round((durationMs || 60000) / 1000);
  const startMessageTemplate = (typeof config.GIVEAWAY_START_MESSAGE === 'string' && config.GIVEAWAY_START_MESSAGE.trim())
    ? config.GIVEAWAY_START_MESSAGE
    : DEFAULTS.GIVEAWAY_START_MESSAGE;
  const startMessage = applyMessageVars(startMessageTemplate, {
    prize,
    currency: config.CURRENCY_NAME,
    trigger: triggerLabel,
    seconds: durationSeconds,
    claimedCount: 0
  }).trim();
  addLog(`🎉 Раздача на ${prize} ${config.CURRENCY_NAME}! Триггер: "${triggerLabel}" (${durationSeconds} сек)`, 'success');
  addLog(`[startGiveaway] GIVEAWAY_SOUND_FILE: "${config.GIVEAWAY_SOUND_FILE}"`, 'info');
  addLog(`[startGiveaway] GIVEAWAY_SOUND_FILE length: ${config.GIVEAWAY_SOUND_FILE?.length}`, 'info');
  addLog(`[startGiveaway] state.obsConnected: ${state.obsConnected}`, 'info');
  enqueueSound(config.GIVEAWAY_SOUND_FILE, 'Старт раздачи', true);
  if (startMessage) {
    await ytSendChatMessage(startMessage);
  }
  broadcastAdmin('status', getStatusSnapshot());
  broadcastWidgetState();

  // Устанавливаем таймер автоматического завершения
  state.giveaway.timer = setTimeout(() => {
    addLog('Таймер раздачи истёк, завершаем автоматически', 'info');
    finishGiveaway();
  }, durationMs);
}

async function finishGiveaway() {
  const config = state.config;
  const wasActive = !!state.giveaway.active;
  const claimedCount = state.giveaway.participants?.size || 0;
  const finalPrize = Number(state.giveaway.prize) || 0;
  const durationSeconds = Math.round((Number(state.giveaway.duration) || 0) / 1000);
  const triggerLabel = config.GIVEAWAY_TRIGGERS || config.GIVEAWAY_TRIGGER || '+';
  const endMessageTemplate = (typeof config.GIVEAWAY_END_MESSAGE === 'string' && config.GIVEAWAY_END_MESSAGE.trim())
    ? config.GIVEAWAY_END_MESSAGE
    : DEFAULTS.GIVEAWAY_END_MESSAGE;
  const endMessage = applyMessageVars(endMessageTemplate, {
    prize: finalPrize,
    currency: config.CURRENCY_NAME,
    trigger: triggerLabel,
    seconds: durationSeconds,
    claimedCount
  }).trim();
  // Очищаем таймер
  if (state.giveaway.timer) {
    clearTimeout(state.giveaway.timer);
    state.giveaway.timer = null;
  }
  state.giveaway.active = false;
  state.giveaway.participants.clear();
  state.giveaway.prize = 0;
  state.giveaway.endTime = 0;
  // Очищаем обработанные пороги автораздачи
  state.giveaway.processedThresholds = undefined;
  addLog(`[finishGiveaway] GIVEAWAY_END_SOUND_FILE: "${config.GIVEAWAY_END_SOUND_FILE}"`, 'info');
  addLog(`[finishGiveaway] GIVEAWAY_END_SOUND_FILE length: ${config.GIVEAWAY_END_SOUND_FILE?.length}`, 'info');
  addLog(`[finishGiveaway] state.obsConnected: ${state.obsConnected}`, 'info');
  enqueueSound(config.GIVEAWAY_END_SOUND_FILE, 'Конец раздачи', true);
  if (endMessage) {
    await ytSendChatMessage(endMessage);
  }
  broadcastAdmin('status', getStatusSnapshot());
  broadcastWidgetState(wasActive ? {
    event: 'giveaway_end',
    claimedCount,
    giveawayReward: finalPrize,
    currencyName: config.CURRENCY_NAME,
    giveawayTrigger: triggerLabel
  } : {});
}

// === Обновление лайков ===
async function fetchYouTubeLikesCount() {
  const config = state.config || {};
  const videoId = config.MANUAL_VIDEO_ID || state.currentVideoId;
  const token = config.BOT_REFRESH_TOKEN || config.STREAMER_REFRESH_TOKEN;
  if (!videoId || !token) return null;

  try {
    const { google } = require('googleapis');
    const oauth2 = new google.auth.OAuth2(
      config.CLIENT_ID,
      config.CLIENT_SECRET,
      config.REDIRECT_URI
    );
    oauth2.setCredentials({ refresh_token: token });
    const yt = google.youtube({ version: 'v3', auth: oauth2 });
    const vidRes = await yt.videos.list({ part: ['statistics'], id: [videoId] });
    const stats = vidRes.data?.items?.[0]?.statistics;
    if (!stats || stats.likeCount == null) return null;
    const count = Number(stats.likeCount);
    return Number.isFinite(count) ? count : null;
  } catch (e) {
    addLog(`Ошибка получения лайков YouTube: ${e.message}`, 'warn');
    return null;
  }
}

async function refreshLiveLikes() {
  if (!state.config || state.config.TEST_MODE) return null;
  const likes = await fetchYouTubeLikesCount();
  if (likes == null) return null;
  if (likes !== (Number(state.db.likes) || 0)) {
    addLog(`Лайки YouTube обновлены: ${Number(state.db.likes) || 0} → ${likes}`, 'info');
    await handleLikeUpdate(likes);
  }
  return likes;
}

async function handleLikeUpdate(newLikes) {
  const config = state.config;
  const isTestMode = !!(config && config.TEST_MODE);
  const key = isTestMode ? 'testLikes' : 'likes';
  const milestoneKey = isTestMode ? 'lastTestSoundLikeMilestone' : 'lastSoundLikeMilestone';
  const targetLikes = Number(newLikes);
  if (!Number.isFinite(targetLikes)) return;

  const current = Number(state.db[key]) || 0;
  const delta = targetLikes - current;
  if (delta !== 0) {
    state.db[key] = targetLikes;
    saveDb();
  }

  if (delta > 0) {
    // Звук при наборе лайков (используем LIKE_SOUND_STEP если задан, иначе LIKE_MILESTONE_STEP)
    const soundStep = Number(config?.LIKE_SOUND_STEP) || Number(config?.LIKE_MILESTONE_STEP) || 100;
    const milestone = Math.floor(targetLikes / soundStep);
    if (milestone > (Number(state.db[milestoneKey]) || 0)) {
      state.db[milestoneKey] = milestone;
      saveDb();
      addLog(`[handleLikeUpdate] Playing like sound: milestone ${milestone}, step ${soundStep}, file ${config.LIKE_SOUND_FILE}`, 'info');
      // Пропускаем звук лайков в первые 10 секунд после старта бота
      const timeSinceStart = Date.now() - (state.botStartTime || Date.now());
      if (timeSinceStart > 10000) {
        playSoundInOBS(config.LIKE_SOUND_FILE);
        await ytSendChatMessage(`🔥 ${targetLikes} лайков! (+${delta})`);
      } else {
        addLog(`[handleLikeUpdate] Пропускаем звук лайков при запуске (с момента старта прошло ${timeSinceStart}мс)`, 'info');
      }
    }
    
    // Проверка порогов для автораздачи (только в боевом режиме)
    if (!isTestMode && config.GIVEAWAY_AUTO_THRESHOLDS) {
      const thresholds = config.GIVEAWAY_AUTO_THRESHOLDS.split(/[,;]/)
        .map(t => t.trim())
        .filter(t => t.length > 0)
        .map(Number)
        .filter(n => !isNaN(n) && n > 0)
        .sort((a, b) => a - b);
      const prizeAuto = (config.GIVEAWAY_PRIZE_AUTO || 50) * (Number(config.LIKE_MULTIPLIER) || 1);
      const durationAuto = config.GIVEAWAY_DURATION_AUTO_MS || 300000;
      // Ищем порог, который достигнут, но ещё не обработан
      for (const threshold of thresholds) {
        if (targetLikes >= threshold && !state.giveaway.processedThresholds?.has(threshold)) {
          // Запоминаем обработанный порог
          if (!state.giveaway.processedThresholds) state.giveaway.processedThresholds = new Set();
          state.giveaway.processedThresholds.add(threshold);
          // Запускаем автораздачу, если сейчас нет активной раздачи
          if (!state.giveaway.active) {
            addLog(`🎯 Автораздача при ${threshold} лайков! Приз: ${prizeAuto} ${config.CURRENCY_NAME}, длительность: ${durationAuto / 60000} мин`, 'success');
            startGiveaway(prizeAuto, durationAuto);
          }
          break;
        }
      }
    }
  }

  if (delta !== 0) {
    broadcastAdmin('status', getStatusSnapshot());
    broadcastWidgetState();
    broadcastLikes(getVisibleLikes());
  }
}

module.exports = { startTimers, handleIncomingMessage, handleLikeUpdate, refreshLiveLikes, startGiveaway, finishGiveaway };
