import { addLog } from './utils.js';
import { state } from './state.js';

let centrifugoWs = null;
let centrifugoConnected = false;
let reconnectTimer = null;
let pingTimer = null;
let token = null;
let channelSlug = null;

/**
 * Инициализация Centrifugo WebSocket для VK Play Live
 * Подключается к WebSocket-каналам платформы для получения событий в реальном времени
 */
export function initCentrifugo(wsChannels, accessToken) {
  if (!wsChannels || !accessToken) {
    addLog('Centrifugo: нет wsChannels или accessToken', 'warn');
    return;
  }
  
  token = accessToken;
  channelSlug = state.config.VKPLAY_CHANNEL_SLUG || '';
  
  addLog('Centrifugo: подключение к WebSocket-каналам...', 'info');
  
  // Подключаемся к каждому каналу
  const channels = wsChannels.chat || [];
  if (!channels.length) {
    addLog('Centrifugo: нет каналов для подключения', 'warn');
    return;
  }
  
  // Centrifugo WebSocket endpoint
  const centrifugoUrl = 'wss://apidev.live.vkvideo.ru/transport/websocket';
  
  connectCentrifugo(centrifugoUrl, channels);
}

function connectCentrifugo(url, channels) {
  try {
    if (centrifugoWs) {
      centrifugoWs.close();
    }
    
    centrifugoWs = new WebSocket(url);
    
    centrifugoWs.onopen = () => {
      centrifugoConnected = true;
      addLog('Centrifugo: подключён', 'success');
      
      // Отправляем авторизацию
      centrifugoWs.send(JSON.stringify({
        token: token,
        method: 'subscribe',
        params: {
          channels: channels.map(ch => ({ name: ch }))
        }
      }));
      
      // Отправляем ping каждые 30 секунд
      pingTimer = setInterval(() => {
        if (centrifugoWs && centrifugoWs.readyState === WebSocket.OPEN) {
          centrifugoWs.send(JSON.stringify({ method: 'ping' }));
        }
      }, 30000);
    };
    
    centrifugoWs.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        handleCentrifugoMessage(data);
      } catch (e) {
        addLog(`Centrifugo: ошибка парсинга сообщения: ${e.message}`, 'warn');
      }
    };
    
    centrifugoWs.onerror = (err) => {
      addLog(`Centrifugo: ошибка подключения`, 'error');
      centrifugoConnected = false;
    };
    
    centrifugoWs.onclose = (e) => {
      centrifugoConnected = false;
      addLog(`Centrifugo: отключён (код: ${e.code})`, 'warn');
      
      // Переподключение через 10 секунд
      if (token && channels.length) {
        reconnectTimer = setTimeout(() => {
          addLog('Centrifugo: попытка переподключения...', 'info');
          connectCentrifugo(url, channels);
        }, 10000);
      }
    };
    
  } catch (err) {
    addLog(`Centrifugo: ошибка инициализации: ${err.message}`, 'error');
    centrifugoConnected = false;
  }
}

function handleCentrifugoMessage(data) {
  // Обработка ответов Centrifugo
  if (data.type === 'pong') {
    return; // Простой ответ на ping
  }
  
  if (data.type === 'publication') {
    // Получаем сообщение из канала
    const channel = data.params?.channel || '';
    const payload = data.params?.payload;
    
    if (channel.includes('chat')) {
      // Сообщение из чата
      try {
        const chatMessage = JSON.parse(payload);
        addLog(`[Centrifugo Chat] ${JSON.stringify(chatMessage).substring(0, 200)}`, 'info');
        // Можно обработать дополнительно
      } catch (e) {
        addLog(`Centrifugo: ошибка парсинга chat payload: ${e.message}`, 'warn');
      }
    }
    
    if (channel.includes('channel_points')) {
      // Событие баллов канала (активация награды и т.д.)
      try {
        const pointsEvent = JSON.parse(payload);
        addLog(`[Centrifugo Channel Points] ${JSON.stringify(pointsEvent).substring(0, 200)}`, 'info');
        
        // Если это активация награды
        if (pointsEvent.type === 'reward_redemption_created') {
          handleRewardRedemption(pointsEvent.data);
        }
      } catch (e) {
        addLog(`Centrifugo: ошибка парсинга channel_points payload: ${e.message}`, 'warn');
      }
    }
  }
}

/**
 * Обработка активации награды
 */
function handleRewardRedemption(data) {
  addLog(`[Centrifugo] Активация награды: ${data.reward?.title || '???'} от ${data.user?.display_name || 'Unknown'}`, 'info');
  
  // Можно автоматически одобрять/отклонять награды
  // Или отправлять уведомление в чат
}

/**
 * Остановить Centrifugo WebSocket
 */
export function stopCentrifugo() {
  if (centrifugoWs) {
    try {
      centrifugoWs.close();
      centrifugoWs = null;
      centrifugoConnected = false;
    } catch (e) {
      addLog(`Centrifugo: ошибка остановки: ${e.message}`, 'error');
    }
  }
  
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  
  addLog('Centrifugo: остановлен', 'info');
}
