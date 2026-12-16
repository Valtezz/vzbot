import { addLog, broadcastChat, broadcastAdmin, broadcastWidgetState, shouldShowInChatWidget, getStatusSnapshot } from './utils.js';
import { state } from './state.js';
import { getOrCreateUser, saveDb } from './storage.js';
import { checkCooldown, handleGiveawayTrigger } from './chat-processor.js';
import { playSoundInOBS } from './obs.js';
import { VkplayApi } from './vkplay-api.js';

let vkplayWs = null;
let vkplayConnected = false;
let vkplayApi = null;

export function setVkplayConfig(cfg) {
  state.config = cfg;
}

/**
 * Инициализация VK Play Live чата
 * VK Play Live использует WebSocket API
 */
export async function initVkplay(cfg) {
  const config = cfg || state.config;
  
  // Нужно: VKPLAY_STREAM_KEY (ключ стрима) и VKPLAY_ACCESS_TOKEN (OAuth токен)
  const streamKey = config.VKPLAY_STREAM_KEY || '';
  const token = config.VKPLAY_ACCESS_TOKEN || '';
  
  if (!streamKey || !token) {
    addLog('VK Play Live чат отключён — нет VKPLAY_STREAM_KEY или VKPLAY_ACCESS_TOKEN', 'warn');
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
        handleVkplayMessage(data).catch(err => {
          addLog(`Ошибка обработки VK Play Live сообщения: ${err.message}`, 'error');
        });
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
      if (config.VKPLAY_STREAM_KEY && config.VKPLAY_ACCESS_TOKEN) {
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
 * Инициализация VK Play Live API и WebSocket-каналов
 */
export async function initVkplayApi() {
  const config = state.config;
  
  const accessToken = config.VKPLAY_ACCESS_TOKEN;
  const refreshToken = config.VKPLAY_REFRESH_TOKEN;
  const clientId = config.VKPLAY_CLIENT_ID;
  const channelSlug = config.VKPLAY_CHANNEL_SLUG;
  
  if (!accessToken || !clientId || !channelSlug) {
    addLog('VK Play Live API отключён — нет VKPLAY_ACCESS_TOKEN, VKPLAY_CLIENT_ID или VKPLAY_CHANNEL_SLUG', 'warn');
    return;
  }
  
  try {
    addLog('Инициализация VK Play Live API...', 'info');
    
    vkplayApi = new VkplayApi(config);
    vkplayApi.setCredentials(
      clientId,
      config.VKPLAY_CLIENT_SECRET,
      accessToken,
      refreshToken,
      config.VKPLAY_EXPIRES_AT
    );
    vkplayApi.setChannelSlug(channelSlug);
    
    // Получаем WebSocket-каналы для подписки
    const wsChannels = await vkplayApi.getWebSocketChannels();
    addLog(`VK Play Live API подключён, WebSocket-каналы: ${Object.keys(wsChannels).join(', ')}`, 'success');
    
    // Запускаем Centrifugo WebSocket-подключение
    await initCentrifugo(wsChannels, accessToken);
    
  } catch (err) {
    addLog(`Ошибка инициализации VK Play Live API: ${err.message}`, 'error');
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
  sendWelcomeMessage(userId, user.name, `vkplay:${config.VKPLAY_STREAM_KEY}`);
  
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
  const args = trimmed.slice(cmd.length).trim();
  
  // Модераторские команды (должны быть перед обычными)
  const isModOrOwner = isOwner || isMod;
  
  // === Команды управления стримом (только модераторы/владелец) ===
  
  // !название — изменение названия стрима
  if (cmd === '!название' && isModOrOwner) {
    if (!args) {
      sendVkplayMessage('Использование: !название <новый название стрима>');
      return;
    }
    if (!vkplayApi) {
      sendVkplayMessage('VK Play Live API не инициализирован. Настройте VKPLAY_ACCESS_TOKEN и VKPLAY_CHANNEL_SLUG.');
      return;
    }
    try {
      const res = await vkplayApi.setStreamTitle(args);
      const newTitle = res?.stream?.title || args;
      sendVkplayMessage(`✅ Название стрима обновлено: ${newTitle}`);
      addLog(`[VK Play] Название стрима изменено на: ${newTitle}`, 'success');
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
      sendVkplayMessage('VK Play Live API не инициализирован. Настройте VKPLAY_ACCESS_TOKEN и VKPLAY_CHANNEL_SLUG.');
      return;
    }
    try {
      // Ищем категорию по названию
      const searchRes = await vkplayApi.searchCategory(args, 5);
      const categories = searchRes?.categories || searchRes?.items || [];
      if (!categories.length) {
        sendVkplayMessage(`❌ Категория "${args}" не найдена`);
        return;
      }
      const cat = categories[0];
      const catId = cat.category_id || cat.id;
      const catName = cat.name || cat.title;
      
      // Устанавливаем категорию
      const res = await vkplayApi.setStreamCategory(catId);
      const newCategory = res?.stream?.category?.name || res?.category?.name || catName;
      sendVkplayMessage(`✅ Категория стрима изменена: ${newCategory}`);
      addLog(`[VK Play] Категория стрима изменена на: ${newCategory}`, 'success');
    } catch (err) {
      sendVkplayMessage(`❌ Ошибка смены категории: ${err.message}`);
      addLog(`[VK Play] Ошибка смены категории: ${err.message}`, 'error');
    }
    return;
  }
  
  // !награды — управление наградами канала
  if (cmd === '!награды' && isModOrOwner) {
    if (!vkplayApi) {
      sendVkplayMessage('VK Play Live API не инициализирован. Настройте VKPLAY_ACCESS_TOKEN и VKPLAY_CHANNEL_SLUG.');
      return;
    }
    
    // !награды список — показать список наград
    if (args === 'список' || args === 'list' || !args) {
      try {
        const rewards = await vkplayApi.getRewards();
        const items = rewards?.rewards || [];
        if (!items.length) {
          sendVkplayMessage('Награды не найдены');
          return;
        }
        const rewardList = items.map(r => 
          `• ${r.title} (${r.cost} ${config.CURRENCY_NAME}) — ${r.is_enabled ? '✅' : '❌'}${r.is_paused ? '⏸️' : ''}`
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
        const rewards = await vkplayApi.getRewards();
        const items = rewards?.rewards || [];
        const reward = items.find(r => r.title.toLowerCase().includes(rewardName.toLowerCase()));
        if (!reward) {
          sendVkplayMessage(`❌ Награда "${rewardName}" не найдена`);
          return;
        }
        const res = await vkplayApi.updateReward(reward.id, { is_enabled: true, is_paused: false });
        sendVkplayMessage(`✅ Награда "${reward.title}" включена`);
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка включения награды: ${err.message}`);
      }
      return;
    }
    
    // !награды выкл <название> — выключить награду
    if (args.startsWith('выкл ') || args.startsWith('off ') || args.startsWith('disable ')) {
      const rewardName = args.replace(/^(выкл|off|disable)\s+/i, '').trim();
      try {
        const rewards = await vkplayApi.getRewards();
        const items = rewards?.rewards || [];
        const reward = items.find(r => r.title.toLowerCase().includes(rewardName.toLowerCase()));
        if (!reward) {
          sendVkplayMessage(`❌ Награда "${rewardName}" не найдена`);
          return;
        }
        const res = await vkplayApi.updateReward(reward.id, { is_enabled: false });
        sendVkplayMessage(`✅ Награда "${reward.title}" выключена`);
      } catch (err) {
        sendVkplayMessage(`❌ Ошибка выключения награды: ${err.message}`);
      }
      return;
    }
    
    // !награды пауза <название> — поставить на паузу
    if (args.startsWith('пауза ') || args.startsWith('pause ')) {
      const rewardName = args.replace(/^(пауза|pause)\s+/i, '').trim();
      try {
        const rewards = await vkplayApi.getRewards();
        const items = rewards?.rewards || [];
        const reward = items.find(r => r.title.toLowerCase().includes(rewardName.toLowerCase()));
        if (!reward) {
          sendVkplayMessage(`❌ Награда "${rewardName}" не найдена`);
          return;
        }
        const res = await vkplayApi.updateReward(reward.id, { is_paused: true });
        sendVkplayMessage(`✅ Награда "${reward.title}" поставлена на паузу`);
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
        const items = redemptions?.redemptions || [];
        if (!items.length) {
          sendVkplayMessage('Нет ожидающих активаций');
          return;
        }
        const list = items.map(r => 
          `• #${r.id}: ${r.user?.display_name || 'Unknown'} — ${r.reward?.title || '???'}${r.user_input ? ` (${r.user_input})` : ''}`
        ).join('\n');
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
    sendVkplayMessage(`@${user.name}, у вас ${user.coins} ${config.CURRENCY_NAME}.`);
    return;
  }
  
  if (cmd === '!команды' || cmd === '!звуки') {
    const sounds = Object.keys(config.SOUND_COMMANDS || {}).join(', ');
    const texts = Object.keys(config.TEXT_COMMANDS || {}).join(', ');
    sendVkplayMessage(`Звуки (${config.SOUND_PRICE} ${config.CURRENCY_NAME}): ${sounds || 'нет'} | Инфо: ${texts || 'нет'}`);
    return;
  }
  
  // В тестовом режиме не обрабатываем команды
  if (config.TEST_MODE) return;
  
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
