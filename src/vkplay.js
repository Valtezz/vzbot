const { addLog, broadcastChat, broadcastAdmin, shouldShowInChatWidget, getStatusSnapshot } = require('./utils.js');
const { state } = require('./state.js');
const { getOrCreateUser, saveDb, updateConfig } = require('./storage.js');
const { checkCooldown, handleGiveawayTrigger } = require('./chat-processor.js');
const { playSoundInOBS } = require('./obs.js');
const { VkplayApi } = require('./vkplay-api.js');
const { initCentrifugo, stopCentrifugo } = require('./centrifugo.js');

let vkplayApi = null;
let vkplayConnected = false;
let vkStreamId = null;
let vkStreamIdAt = 0;
let vkSelfUserId = null;
let vkOnlineState = null;
let recentBotMessages = [];

function setVkplayConfig(cfg) {
  state.config = cfg;
}

function rememberBotMessage(text) {
  const now = Date.now();
  recentBotMessages = recentBotMessages.filter(m => now - m.ts < 30000);
  recentBotMessages.push({ text, ts: now });
}

function isRecentBotMessage(userId, text) {
  if (!vkSelfUserId || String(userId) !== String(vkSelfUserId)) return false;
  const now = Date.now();
  recentBotMessages = recentBotMessages.filter(m => now - m.ts < 30000);
  return recentBotMessages.some(m => m.text === text);
}

/**
 * Инициализация VK Video Live (чат + API).
 * Раньше здесь открывался устаревший wss://chat-api.vkplay.live;
 * теперь используется DevAPI + Centrifugo V4 (см. initVkplayApi/centrifugo.js).
 */
async function initVkplay(cfg) {
  if (cfg) state.config = cfg;
  await initVkplayApi(cfg);
}

/**
 * Инициализация VK Video Live API и WebSocket-каналов (Centrifugo V4)
 */
async function initVkplayApi(cfg) {
  const config = cfg || state.config || {};
  const accessToken = config.VKPLAY_ACCESS_TOKEN;
  const refreshToken = config.VKPLAY_REFRESH_TOKEN;
  const clientId = config.VKPLAY_CLIENT_ID;
  const clientSecret = config.VKPLAY_CLIENT_SECRET;
  const channelSlug = config.VKPLAY_CHANNEL_SLUG || '';

  if (!accessToken) {
    addLog('VK Play Live отключён — нет VKPLAY_ACCESS_TOKEN', 'warn');
    return;
  }

  try {
    addLog('Инициализация VK Play Live API...', 'info');

    stopCentrifugo(true);
    vkplayApi = new VkplayApi(config);
    vkplayApi.setCredentials(
      clientId,
      clientSecret,
      accessToken,
      refreshToken,
      config.VKPLAY_EXPIRES_AT,
      config.VKPLAY_REDIRECT_URI
    );
    vkplayApi.setChannelSlug(channelSlug);

    // Сохраняем обновлённые токены в конфиг/БД
    vkplayApi.onTokensUpdated = (tokens) => {
      const updates = {};
      if (tokens.access_token) updates.VKPLAY_ACCESS_TOKEN = tokens.access_token;
      if (tokens.refresh_token) updates.VKPLAY_REFRESH_TOKEN = tokens.refresh_token;
      if (tokens.expires_at) updates.VKPLAY_EXPIRES_AT = tokens.expires_at;
      if (Object.keys(updates).length) updateConfig(updates);
    };

    // Определяем актуальный slug канала и id авторизованного пользователя
    let resolvedSlug = channelSlug;
    try {
      const currentUser = await vkplayApi.getCurrentUser();
      if (currentUser?.user?.id != null) vkSelfUserId = String(currentUser.user.id);
      if (currentUser?.channel?.url) resolvedSlug = currentUser.channel.url;
    } catch (err) {
      addLog(`VK Play Live: не удалось получить текущего пользователя: ${err.message}`, 'warn');
    }

    if (resolvedSlug && resolvedSlug !== channelSlug) {
      vkplayApi.setChannelSlug(resolvedSlug);
      if (state.config) state.config.VKPLAY_CHANNEL_SLUG = resolvedSlug;
      updateConfig({ VKPLAY_CHANNEL_SLUG: resolvedSlug });
    }
    if (!resolvedSlug) {
      throw new Error('Не удалось определить канал VK Play Live (VKPLAY_CHANNEL_SLUG)');
    }

    // Получаем WebSocket-каналы для подписки
    const wsChannels = await vkplayApi.getWebSocketChannels();
    addLog(`VK Play Live API подключён (канал: ${resolvedSlug}), WebSocket-каналы: ${Object.keys(wsChannels).join(', ')}`, 'success');

    // Запускаем Centrifugo WebSocket-подключение
    await initCentrifugo(wsChannels, vkplayApi, {
      onEvent: (payload, channel) => handleVkplayEvent(payload, channel),
      onConnected: () => {
        vkplayConnected = true;
        state.vkplayConnected = true;
        addLog('VK Play Live чат подключён', 'success');
        broadcastAdmin('status', getStatusSnapshot());
      },
      onDisconnected: () => {
        vkplayConnected = false;
        state.vkplayConnected = false;
        broadcastAdmin('status', getStatusSnapshot());
      },
    });
  } catch (err) {
    vkplayConnected = false;
    state.vkplayConnected = false;
    addLog(`Ошибка инициализации VK Play Live API: ${err.message}`, 'error');
    broadcastAdmin('status', getStatusSnapshot());
  }
}

// ==========================================
// РАЗБОР СОБЫТИЙ CENTRIFUGO / DEVAPI
// ==========================================

function parseJsonText(value) {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      return value;
    }
  }
  return value;
}

function contentToString(content) {
  if (content == null) return '';
  const parsed = parseJsonText(content);
  if (Array.isArray(parsed)) return String(parsed[0] ?? '');
  if (typeof parsed === 'object') return String(parsed.content ?? parsed.text ?? parsed.url ?? '');
  return String(parsed);
}

/** Текстовые блоки старого формата: [{type:'text'|'mention'|'link'|'smile', ...}] */
function extractBlocks(blocks) {
  if (!Array.isArray(blocks)) return '';
  let out = '';
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    const type = block.type || '';
    if (type === 'text') {
      out += contentToString(block.content);
    } else if (type === 'mention') {
      const nick = block.displayName || block.name || block.nick || (block.id ? String(block.id) : '');
      if (nick) out += (out && !out.endsWith(' ') ? ' ' : '') + '@' + nick;
    } else if (type === 'link') {
      out += contentToString(block.content) || block.url || '';
    } else if (type === 'smile') {
      out += block.name || '';
    }
  }
  return out;
}

/** Части сообщения DevAPI: [{text:{content}} | {link:{url,content}} | {mention:{id,nick}} | {smile:{name}}] */
function extractParts(parts) {
  if (!Array.isArray(parts)) return '';
  let out = '';
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    if (part.text) {
      out += contentToString(part.text.content);
    } else if (part.link) {
      out += contentToString(part.link.content) || part.link.url || '';
    } else if (part.mention) {
      const nick = part.mention.nick || (part.mention.id != null ? String(part.mention.id) : '');
      if (nick) out += (out && !out.endsWith(' ') ? ' ' : '') + '@' + nick;
    } else if (part.smile) {
      out += part.smile.name || '';
    } else if (part.type) {
      out += extractBlocks([part]);
    }
  }
  return out;
}

function extractMessageText(source) {
  if (!source) return '';
  if (typeof source === 'string') return source;
  if (typeof source.message === 'string') return source.message;
  if (Array.isArray(source.parts)) return extractParts(source.parts);
  if (Array.isArray(source.data)) return extractBlocks(source.data);
  if (Array.isArray(source.message_parts)) return extractParts(source.message_parts);
  if (Array.isArray(source.activationMessage)) return extractBlocks(source.activationMessage);
  if (Array.isArray(source.activation_message)) return extractParts(source.activation_message);
  if (typeof source.text === 'string') return source.text;
  if (typeof source.content === 'string') return source.content;
  return '';
}

function normalizeText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function parseChatEvent(payload) {
  const event = payload || {};
  if (event.type !== 'message') return null;
  const inner = (event.data && typeof event.data === 'object') ? event.data : event;
  const author = inner.author || inner.user || event.author || {};
  const rawAuthorId = author.id ?? inner.userId ?? inner.user_id;
  if (rawAuthorId == null) return null;

  const text = normalizeText(extractMessageText(inner));
  if (!text) return null;

  const authorRoles = Array.isArray(author.roles) ? author.roles : [];
  const roleNames = authorRoles.map(r => String((r && (r.name || r.id)) || '')).join(' ').toLowerCase();
  const badges = Array.isArray(author.badges) ? author.badges : [];
  const badgeNames = badges.map(b => String((b && (b.name || b.id)) || '')).join(' ').toLowerCase();
  const roleBlob = `${roleNames} ${badgeNames} ${String(author.role || '').toLowerCase()}`;

  return {
    userId: String(rawAuthorId),
    author: author.nick || author.displayName || author.name || inner.userName || 'Unknown',
    text,
    isOwner: Boolean(
      (author.is_owner ?? author.isOwner ?? (author.role === 'owner')) ||
      /(^|[^a-z])(owner|broadcaster|streamer)([^a-z]|$)|владел|стример/i.test(roleBlob)
    ),
    isMod: Boolean(
      (author.is_moderator ?? author.isModerator ?? author.isMod ?? (author.role === 'moderator')) ||
      /(^|[^a-z])(moderator|mod)([^a-z]|$)|модер/i.test(roleBlob)
    ),
    isVip: Boolean(
      (author.is_vip ?? author.isVip ?? author.isVipUser) || (author.role === 'vip') ||
      /(^|[^a-z])(vip|premium)([^a-z]|$)|вип/i.test(roleBlob)
    ),
  };
}

function parseRewardEvent(payload) {
  const event = payload || {};
  let data = null;
  if (event.type === 'cp_reward_demand') {
    data = event.data || {};
  } else if (event.type === 'actions_journal_new_event' && event.data?.type === 'reward_demand') {
    data = event.data.reward_demand || {};
  } else {
    return null;
  }
  const reward = data.reward || {};
  const user = data.user || {};
  const message = normalizeText(extractMessageText(data));
  return {
    demandId: data.demandId ?? data.demand_id ?? data.id,
    status: data.status || '',
    rewardName: reward.name || reward.title || '???',
    price: reward.price ?? reward.cost,
    userId: user.id != null ? String(user.id) : 'unknown',
    userName: user.nick || user.name || user.display_name || 'Unknown',
    message,
  };
}

function handleVkplayEvent(payload, channel) {
  if (!payload) return;
  let data = payload;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch (e) { return; }
  }

  const type = data.type || data.event || '';

  if (type === 'message') {
    const parsed = parseChatEvent(data);
    if (!parsed) return;
    if (isRecentBotMessage(parsed.userId, parsed.text)) return;
    processVkplayCommand(
      parsed.userId,
      parsed.author,
      parsed.text,
      parsed.isOwner,
      parsed.isMod,
      parsed.isVip
    ).catch(err => {
      addLog(`Ошибка обработки VK Play Live сообщения: ${err.message}`, 'error');
    });
    return;
  }

  const reward = parseRewardEvent(data);
  if (reward) {
    const statusLabel = reward.status ? ` [${reward.status}]` : '';
    const withMessage = reward.message ? ` — «${reward.message}»` : '';
    addLog(`[VK Play] Награда «${reward.rewardName}» от ${reward.userName}${withMessage}${statusLabel}`, 'info');
    broadcastAdmin('vkplay-reward', reward);
    return;
  }

  if (type === 'stream_online_status') {
    const online = Boolean(data.isOnline ?? data.is_online);
    const streamId = data.streamId || data.stream_id || null;
    if (streamId) {
      vkStreamId = streamId;
      vkStreamIdAt = Date.now();
    }
    if (vkOnlineState !== online) {
      vkOnlineState = online;
      addLog(`[VK Play] Стрим ${online ? 'в эфире' : 'не в эфире'}${data.title ? `: ${data.title}` : ''}`, 'info');
    }
    return;
  }

  if (type === 'stream_start' || type === 'stream_end') {
    addLog(`[VK Play] Событие стрима: ${type}`, 'info');
    if (type === 'stream_end') {
      vkStreamId = null;
      vkStreamIdAt = 0;
    }
    return;
  }
}

// ==========================================
// ОТПРАВКА СООБЩЕНИЙ И КОМАНДЫ
// ==========================================

async function resolveVkStreamId(force = false) {
  if (!force && vkStreamId && Date.now() - vkStreamIdAt < 60000) return vkStreamId;
  if (!vkplayApi) return null;
  try {
    const info = await vkplayApi.getChannelInfo();
    const id = info?.stream?.id || null;
    vkStreamId = id;
    vkStreamIdAt = Date.now();
    return id;
  } catch (err) {
    addLog(`VK Play Live: не удалось получить stream_id: ${err.message}`, 'warn');
    return null;
  }
}

/**
 * Отправить сообщение в чат VK Video Live (POST /v1/chat/message/send)
 */
function sendVkplayMessage(text) {
  const msg = String(text ?? '').trim();
  if (!msg) return;

  if (!vkplayApi) {
    addLog(`[VK Play Симуляция] ${msg}`, 'info');
    return;
  }

  (async () => {
    try {
      const streamId = await resolveVkStreamId();
      if (!streamId) throw new Error('не найден stream_id текущей трансляции');
      await vkplayApi.sendChatMessage(msg, streamId);
      rememberBotMessage(msg);
    } catch (err) {
      addLog(`Ошибка отправки в VK Play Live: ${err.message}`, 'error');
      if (err.status === 401) {
        // Токен мог истечь — попробуем обновить stream_id при следующей отправке
        vkStreamIdAt = 0;
      }
    }
  })();
}

/**
 * Обработка команд из VK Play Live чата
 */
async function processVkplayCommand(userId, author, text, isOwner, isMod, isVip) {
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
  const streamKeyForWelcome = vkStreamId || config.VKPLAY_CHANNEL_SLUG || config.VKPLAY_STREAM_KEY || '';
  sendWelcomeMessage(userId, user.name, `vkplay:${streamKeyForWelcome}`);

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

  const trimmed = text.trim();

  // Участие в раздаче
  if (await handleGiveawayTrigger(userId, user, trimmed)) return;

  if (!trimmed.startsWith('!')) return;

  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  
  // В тестовом режиме обрабатываем только встроенные команды
  const isBuiltinCommand = cmd === '!баланс' || cmd === '!коины' || cmd === '!команды' || cmd === '!звуки';
  if (config.TEST_MODE && !isBuiltinCommand) return;

  const args = trimmed.slice(cmd.length).trim();

  // Модераторские команды (должны быть перед обычными)
  const isModOrOwner = isOwner || isMod;

  // === Команды управления стримом (только модераторы/владелец) ===

  // !название — изменение названия стрима
  if (cmd === '!название' && isModOrOwner) {
    if (!args) {
      sendVkplayMessage('Использование: !название <новое название стрима>');
      return;
    }
    if (!vkplayApi) {
      sendVkplayMessage('VK Play Live API не инициализирован. Настройте VKPLAY_ACCESS_TOKEN.');
      return;
    }
    try {
      await vkplayApi.setStreamTitle(args);
      sendVkplayMessage(`✅ Название стрима обновлено: ${args}`);
      addLog(`[VK Play] Название стрима изменено на: ${args}`, 'success');
    } catch (err) {
      sendVkplayMessage(`❌ Ошибка обновления названия: ${err.message}`);
      addLog(`[VK Play] Ошибка смены названия: ${err.message}`, 'error');
    }
    return;
  }

  // !категория — изменение категории стрима
  if (cmd === '!категория' && isModOrOwner) {
    if (!args) {
      sendVkplayMessage('Использование: !категория <название категории>');
      return;
    }
    if (!vkplayApi) {
      sendVkplayMessage('VK Play Live API не инициализирован. Настройте VKPLAY_ACCESS_TOKEN.');
      return;
    }
    try {
      const searchRes = await vkplayApi.searchCategory(args, 5);
      const categories = searchRes?.categories || [];
      if (!categories.length) {
        sendVkplayMessage(`❌ Категория "${args}" не найдена`);
        return;
      }
      const cat = categories[0];
      const catName = cat.title || cat.name || args;

      // Устанавливаем категорию (передаём объект целиком, DevAPI требует id/title/type)
      await vkplayApi.setStreamCategory(cat);
      sendVkplayMessage(`✅ Категория стрима изменена: ${catName}`);
      addLog(`[VK Play] Категория стрима изменена на: ${catName}`, 'success');
    } catch (err) {
      sendVkplayMessage(`❌ Ошибка смены категории: ${err.message}`);
      addLog(`[VK Play] Ошибка смены категории: ${err.message}`, 'error');
    }
    return;
  }

  // !награды — управление наградами канала
  if (cmd === '!награды' && isModOrOwner) {
    if (!vkplayApi) {
      sendVkplayMessage('VK Play Live API не инициализирован. Настройте VKPLAY_ACCESS_TOKEN.');
      return;
    }

    // !награды список — показать список наград
    if (args === 'список' || args === 'list' || !args) {
      try {
        const rewards = await vkplayApi.getRewardsManage();
        const items = rewards?.rewards || [];
        if (!items.length) {
          sendVkplayMessage('Награды не найдены');
          return;
        }
        const rewardList = items.map(r =>
          `• ${r.name || r.title || '???'} (${r.price ?? r.cost ?? 0} ${config.CURRENCY_NAME}) — ${r.is_disabled ? '❌' : '✅'}`
        ).join('\n');
        sendVkplayMessage(`🏆 Награды канала:\n${rewardList}`);
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка получения наград: ${err.message}`);
      }
      return;
    }

    // !награды вкл <название> — включить награду
    if (args.startsWith('вкл ') || args.startsWith('on ') || args.startsWith('enable ')) {
      const rewardName = args.replace(/^(вкл|on|enable)\s+/i, '').trim();
      try {
        const rewards = await vkplayApi.getRewardsManage();
        const items = rewards?.rewards || [];
        const reward = items.find(r => String(r.name || r.title || '').toLowerCase().includes(rewardName.toLowerCase()));
        if (!reward) {
          sendVkplayMessage(`❌ Награда "${rewardName}" не найдена`);
          return;
        }
        await vkplayApi.updateReward(reward.id, { is_enabled: true });
        sendVkplayMessage(`✅ Награда "${reward.name || reward.title}" включена`);
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка включения награды: ${err.message}`);
      }
      return;
    }

    // !награды выкл <название> — выключить награду
    if (args.startsWith('выкл ') || args.startsWith('off ') || args.startsWith('disable ')) {
      const rewardName = args.replace(/^(выкл|off|disable)\s+/i, '').trim();
      try {
        const rewards = await vkplayApi.getRewardsManage();
        const items = rewards?.rewards || [];
        const reward = items.find(r => String(r.name || r.title || '').toLowerCase().includes(rewardName.toLowerCase()));
        if (!reward) {
          sendVkplayMessage(`❌ Награда "${rewardName}" не найдена`);
          return;
        }
        await vkplayApi.updateReward(reward.id, { is_enabled: false });
        sendVkplayMessage(`✅ Награда "${reward.name || reward.title}" выключена`);
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка выключения награды: ${err.message}`);
      }
      return;
    }

    // !награды пауза <название> — в DevAPI отдельной паузы нет, отключаем награду
    if (args.startsWith('пауза ') || args.startsWith('pause ')) {
      const rewardName = args.replace(/^(пауза|pause)\s+/i, '').trim();
      try {
        const rewards = await vkplayApi.getRewardsManage();
        const items = rewards?.rewards || [];
        const reward = items.find(r => String(r.name || r.title || '').toLowerCase().includes(rewardName.toLowerCase()));
        if (!reward) {
          sendVkplayMessage(`❌ Награда "${rewardName}" не найдена`);
          return;
        }
        await vkplayApi.updateReward(reward.id, { is_enabled: false });
        sendVkplayMessage(`✅ Награда "${reward.name || reward.title}" поставлена на паузу (отключена)`);
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка паузы награды: ${err.message}`);
      }
      return;
    }

    sendVkplayMessage('Использование: !награды [список|вкл|выкл|пауза] <название>');
    return;
  }

  // !redemptions — обработка активаций наград (только модераторы/владелец)
  if (cmd === '!redemptions' && isModOrOwner) {
    if (!vkplayApi) {
      sendVkplayMessage('VK Play Live API не инициализирован.');
      return;
    }

    // !redemptions список — показать ожидающие активации
    if (args === 'список' || args === 'list' || !args) {
      try {
        const redemptions = await vkplayApi.getRewardRedemptions('pending');
        const items = redemptions?.demands || redemptions?.redemptions || [];
        if (!items.length) {
          sendVkplayMessage('Нет ожидающих активаций');
          return;
        }
        const list = items.map(r => {
          const userName = r.user?.nick || r.user?.display_name || r.user?.name || 'Unknown';
          const rewardName = r.reward?.name || r.reward?.title || r.reward?.id || '???';
          const msg = normalizeText(extractMessageText(r));
          return `• #${r.id}: ${userName} — ${rewardName}${msg ? ` (${msg})` : ''}`;
        }).join('\n');
        sendVkplayMessage(`⏳ Ожидающие активаций:\n${list}`);
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка получения активаций: ${err.message}`);
      }
      return;
    }

    // !redemptions одобрить <id> — подтвердить активацию
    if (args.startsWith('одобрить ') || args.startsWith('approve ') || args.startsWith('confirm ')) {
      const redemptionId = args.replace(/^(одобрить|approve|confirm)\s+/i, '').trim();
      try {
        await vkplayApi.confirmRedemption(redemptionId);
        sendVkplayMessage(`✅ Активация #${redemptionId} одобрена`);
        addLog(`[VK Play] Активация #${redemptionId} одобрена`, 'success');
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка одобрения: ${err.message}`);
      }
      return;
    }

    // !redemptions отклонить <id> — отклонить активацию
    if (args.startsWith('отклонить ') || args.startsWith('reject ') || args.startsWith('decline ')) {
      const redemptionId = args.replace(/^(отклонить|reject|decline)\s+/i, '').trim();
      try {
        await vkplayApi.rejectRedemption(redemptionId);
        sendVkplayMessage(`❌ Активация #${redemptionId} отклонена`);
        addLog(`[VK Play] Активация #${redemptionId} отклонена`, 'warn');
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка отклонения: ${err.message}`);
      }
      return;
    }

    sendVkplayMessage('Использование: !redemptions [список|одобрить|отклонить] <id>');
    return;
  }

  // Встроенные команды (работают всегда)
  if (cmd === '!баланс' || cmd === '!коины') {
    sendVkplayMessage(`${user.name}, твой баланс: ${user.coins} ${config.CURRENCY_NAME}`);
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
    if (await checkCooldown(userId, cmd, user)) return;
    sendVkplayMessage(config.TEXT_COMMANDS[cmd]);
    return;
  }

  // Обычные звуковые команды
  const soundCmd = config.SOUND_COMMANDS?.[cmd];
  if (soundCmd) {
    if (await checkCooldown(userId, cmd, user)) return;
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
    if (await checkCooldown(userId, cmd, user)) return;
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
  sendVkplayMessage(welcomeText);

  // Сохраняем что приветствовали
  if (!state._lastWelcome) state._lastWelcome = {};
  state._lastWelcome[welcomeKey] = Date.now();

  addLog(`[VK Play] Приветствие для ${userName} (stream: ${streamId})`, 'success');
}

/**
 * Остановить VK Play Live чат
 */
async function stopVkplay() {
  try {
    stopCentrifugo();
  } catch (e) {
    addLog(`Ошибка остановки Centrifugo: ${e.message}`, 'warn');
  }
  vkplayConnected = false;
  state.vkplayConnected = false;
  vkplayApi = null;
  vkStreamId = null;
  vkStreamIdAt = 0;
  vkSelfUserId = null;
  vkOnlineState = null;
  recentBotMessages = [];
  addLog('VK Play Live чат остановлен', 'info');
  broadcastAdmin('status', getStatusSnapshot());
}

module.exports = { setVkplayConfig, initVkplay, stopVkplay };
