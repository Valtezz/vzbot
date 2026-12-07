import { addLog, broadcastAdmin, broadcastSoundQueue, getStatusSnapshot } from './utils.js';
import { state } from './state.js';
import WebSocket from 'ws';
import path from 'path';

let obs = null;

/** Получить экземпляр OBS WebSocket */
export function getObsInstance() {
  return obs;
}

export function setObsConfig(cfg) {
  state.config = cfg;
}

// === Звуковая очередь ===
const soundQueue = [];
let processing = false; // Флаг блокировки параллельной обработки
let interruptResolve = null; // Функция для прерывания delay()
let soundEndResolve = null; // Функция для прерывания ожидания окончания звука
let currentSoundTimeout = null; // Таймаут для fallback

/** Создать Promise, который можно прервать */
function delay(ms) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    // Сохраняем resolve для прерывания
    interruptResolve = () => {
      clearTimeout(timer);
      resolve();
    };
  });
}

/** Создать Promise, который ждёт окончания звука по событию */
function waitForSoundEnd(maxMs = 10500) {
  return new Promise((resolve) => {
    // Fallback таймаут
    currentSoundTimeout = setTimeout(() => {
      soundEndResolve = null;
      resolve();
    }, maxMs);

    // Слушаем событие окончания звука один раз
    const onSoundEnd = (data) => {
      // Проверяем что это наш источник
      if (data.inputName === 'BotSound') {
        clearTimeout(currentSoundTimeout);
        currentSoundTimeout = null;
        obs.off('MediaInputPlaybackEnded', onSoundEnd);
        soundEndResolve = null;
        resolve();
      }
    };

    obs.on('MediaInputPlaybackEnded', onSoundEnd);
    soundEndResolve = () => {
      clearTimeout(currentSoundTimeout);
      currentSoundTimeout = null;
      obs.off('MediaInputPlaybackEnded', onSoundEnd);
      soundEndResolve = null;
      resolve();
    };
  });
}

/** Воспроизвести один звук в OBS (блокирующий) */
async function playOneSound(filePath, label, nick = 'Бот') {
  if (!state.obsConnected || !obs) {
    addLog('OBS не подключён для воспроизведения звука', 'warn');
    return;
  }

  try {
    const cleanPath = filePath.replace(/^sounds\//, '');
    const fullPath = path.join(process.cwd(), 'src', 'sounds', cleanPath);

    addLog(`▶ Звук в OBS: ${label || filePath} → ${fullPath}`, 'info');

    // Broadcasting: обновляем очередь с текущим играющим звуком
    broadcastSoundQueue({ playing: { filePath, label, nick }, queue: [...soundQueue] });

    // 1. Устанавливаем новый файл в ffmpeg_source
    addLog(`[playOneSound] SetInputSettings для BotSound...`, 'info');
    await obs.call('SetInputSettings', {
      inputName: 'BotSound',
      inputSettings: { local_file: fullPath }
    });
    addLog(`[playOneSound] SetInputSettings OK`, 'info');

    // 2. Перезапускаем воспроизведение через MediaInputAction
    addLog(`[playOneSound] TriggerMediaInputAction...`, 'info');
    await obs.call('TriggerMediaInputAction', {
      inputName: 'BotSound',
      mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'
    });
    addLog(`[playOneSound] TriggerMediaInputAction OK`, 'info');

    // 3. Ждём окончания звука по событию (с fallback таймаутом 10.5 сек)
    await waitForSoundEnd(10500);

    // 4. Пауза 1 секунда между звуками
    await delay(1000);
  } catch (err) {
    addLog(`Ошибка звука "${label || filePath}": ${err.message}`, 'error');
    addLog(`[playOneSound] Stack: ${err.stack}`, 'error');
  }
}

/** Обработать очередь звуков */
async function processSoundQueue() {
  addLog(`[processSoundQueue] processing=${processing} queue.length=${soundQueue.length}`, 'info');
  if (processing || soundQueue.length === 0) return;
  processing = true;
  addLog(`[processSoundQueue] Starting processing...`, 'info');

  while (soundQueue.length > 0) {
    const { filePath, label, nick } = soundQueue.shift();
    addLog(`[processSoundQueue] Playing: ${label}`, 'info');
    await playOneSound(filePath, label, nick);
  }

  processing = false;
  interruptResolve = null;
  soundEndResolve = null;
  clearTimeout(currentSoundTimeout);
  currentSoundTimeout = null;
  
  // Broadcasting: очередь пуста
  broadcastSoundQueue({ playing: null, queue: [] });
  addLog(`[processSoundQueue] Done`, 'info');
}

/**
 * Добавить звук в очередь
 * @param {string} filePath - путь к звуку
 * @param {string} label - метка для логов
 * @param {boolean} isPriority - если true, прерывает текущее воспроизведение
 * @param {string} nick - никнейм пользователя (для отображения в UI)
 */
export function enqueueSound(filePath, label, isPriority = false, nick = 'Бот') {
  addLog(`[enqueueSound] filePath="${filePath}" label="${label}" priority=${isPriority}`, 'info');
  if (!filePath || !filePath.trim()) {
    addLog(`Звук не добавлен: пустой файл "${label}"`, 'warn');
    return;
  }

  if (!state.obsConnected || !obs) {
    addLog(`⚠ OBS не подключён — звук "${label}" сохранён в очередь`, 'warn');
    soundQueue.push({ filePath, label, nick, priority: isPriority });
    return;
  }

  if (isPriority) {
    // Приоритетные звуки — прерывают текущее воспроизведение
    addLog(`⚡ Приоритетный звук: ${label || filePath}`, 'info');
    // Прерываем текущий delay() если он запущен
    if (interruptResolve) {
      interruptResolve();
      interruptResolve = null;
    }
    // Прерываем ожидание окончания звука
    if (soundEndResolve) {
      soundEndResolve();
      soundEndResolve = null;
    }
    // Очищаем оставшуюся очередь перед приоритетным звуком
    soundQueue.length = 0;
    // Broadcasting: приоритетный звук
    broadcastSoundQueue({ playing: { filePath, label, priority: true, nick }, queue: [] });
    // Запускаем приоритетный звук
    processSoundQueue();
  } else {
    // Обычные звуки — в очередь
    soundQueue.push({ filePath, label, nick });
    // Broadcasting: обновляем очередь
    broadcastSoundQueue({ playing: null, queue: [...soundQueue] });
    // Запускаем обработку (если не идёт — запустит, если идёт — продолжит цикл)
    processSoundQueue();
  }
}

export async function playSoundInOBS(filePath, nick = 'Бот') {
  enqueueSound(filePath, filePath, false, nick);
}

export async function connectObs(cfg) {
  const config = cfg || state.config;
  try {
    const { default: OBSWebSocket } = await import('obs-websocket-js');
    obs = new OBSWebSocket();
    await obs.connect(config.OBS_URL, config.OBS_PASSWORD || undefined);
    state.obsConnected = true;
    addLog(`Подключено к OBS WebSocket (${config.OBS_URL})`, 'success');
    broadcastAdmin('status', getStatusSnapshot());
    // Автоматически добавляем BotSound на все сцены
    setTimeout(() => autoAddBotSound(config), 2000);
    // Воспроизводим накопленную очередь звуков
    setTimeout(() => processSoundQueue(), 3000);
  } catch (err) {
    state.obsConnected = false;
    addLog(`OBS недоступен (${err.message}). Повтор через 10 сек...`, 'warn');
    broadcastAdmin('status', getStatusSnapshot());
    setTimeout(() => connectObs(config), 10000);
  }
}

export async function getScenes() {
  if (!state.obsConnected || !obs) return [];
  try {
    const sceneList = await obs.call('GetSceneList');
    return (sceneList['scenes'] || []).map(s => s['sceneName']);
  } catch (err) {
    addLog(`Ошибка получения списка сцен: ${err.message}`, 'warn');
    return [];
  }
}

export async function getSceneSources(sceneName) {
  if (!state.obsConnected || !obs) return [];
  try {
    const sceneInfo = await obs.call('GetSceneItemList', { sceneName });
    return (sceneInfo['sceneItems'] || []).map(item => ({
      id: item['sceneItemId'],
      name: item['sourceName'],
      type: item['inputKind'] || item['sceneItemType']
    }));
  } catch (err) {
    addLog(`Ошибка получения источников сцены "${sceneName}": ${err.message}`, 'warn');
    return [];
  }
}

export async function autoAddBotSound(cfg) {
  const config = cfg || state.config;
  const scenes = await getScenes();
  if (scenes.length === 0) {
    addLog('Нет сцен в OBS.', 'warn');
    return;
  }

  const webPort = config.WEB_PORT;
  const sources = config.OBS_SOURCES || {};

  // === 1. Создаём/обновляем глобальные источники (ВСЕГДА) ===
  const widgetLikes = sources.WIDGET_LIKES || {};
  const widgetChat = sources.WIDGET_CHAT || {};
  const allSourceConfigs = [
    {
      name: 'BotSound',
      kind: 'ffmpeg_source',
      settings: { local_file: config.GIVEAWAY_SOUND_FILE || '', close_when_inactive: 0, restart_on_activate: 0, monitoring_type: 1 }
    },
    {
      name: 'BotLikesWidget',
      kind: 'browser_source',
      settings: { url: `http://localhost:${webPort}/likes`, width: widgetLikes.width || 400, height: widgetLikes.height || 100, shutdown_on_not_visible: 1 }
    },
    {
      name: 'BotChatWidget',
      kind: 'browser_source',
      settings: { url: `http://localhost:${webPort}/chat`, width: widgetChat.width || 800, height: widgetChat.height || 600, shutdown_on_not_visible: 1 }
    }
  ];

  // Получаем список всех существующих input'ов
  let allInputs = [];
  try {
    const list = await obs.call('GetInputList');
    allInputs = list['inputs'] || [];
    addLog(`Глобальных input'ов: ${allInputs.length}`, 'info');
  } catch (err) {
    addLog(`GetInputList: ${err.message}`, 'warn');
  }

  for (const src of allSourceConfigs) {
    const matching = allInputs.filter(i => i.inputName === src.name);

    if (matching.length > 0) {
      // Источник существует — обновляем настройки
      try {
        await obs.call('SetInputSettings', {
          inputName: src.name,
          inputSettings: src.settings,
          update: true
        });
        addLog(`✓ "${src.name}" обновлён (размеры: ${src.settings.width}x${src.settings.height})`, 'info');
      } catch (err) {
        addLog(`✗ "${src.name}": ${err.message}`, 'error');
      }
    } else {
      // Создаём новый
      try {
        await obs.call('CreateInput', {
          inputName: src.name,
          inputKind: src.kind,
          sceneName: scenes[0],
          inputSettings: src.settings
        });
        addLog(`✓ Создан "${src.name}"`, 'success');
      } catch (err) {
        addLog(`✗ "${src.name}": ${err.message}`, 'error');
      }
    }
  }

  // === 2. Добавляем/удаляем источники на сценах (только виджеты по галочкам) ===
  for (const sceneName of scenes) {
    const sceneItems = await getSceneSources(sceneName);
    const existingNames = sceneItems.map(s => s.name);

    // BotSound — добавляется автоматически при подключении (не трогаем здесь)

    // BotLikesWidget — только на выбранных сценах
    if (sources.WIDGET_LIKES && sources.WIDGET_LIKES.scenes) {
      const wName = 'BotLikesWidget';
      const targetScenes = sources.WIDGET_LIKES.scenes;
      if (targetScenes.includes(sceneName) && !existingNames.includes(wName)) {
        try {
          await obs.call('CreateSceneItem', { sceneName, sourceName: wName });
          addLog(`✓ "${wName}" добавлен на "${sceneName}"`, 'success');
        } catch (err) {
          addLog(`✗ "${wName}": ${err.message}`, 'error');
        }
      }
    }

    // BotChatWidget — только на выбранных сценах
    if (sources.WIDGET_CHAT && sources.WIDGET_CHAT.scenes) {
      const cName = 'BotChatWidget';
      const targetScenes = sources.WIDGET_CHAT.scenes;
      if (targetScenes.includes(sceneName) && !existingNames.includes(cName)) {
        try {
          await obs.call('CreateSceneItem', { sceneName, sourceName: cName });
          addLog(`✓ "${cName}" добавлен на "${sceneName}"`, 'success');
        } catch (err) {
          addLog(`✗ "${cName}": ${err.message}`, 'error');
        }
      }
    }
  }

  addLog('Готово: все источники созданы', 'success');
}

export async function restartSource(sceneName, sourceName) {
  if (!state.obsConnected || !obs) return false;
  try {
    await obs.call('PressInputPropertiesButton', {
      inputName: sourceName,
      propertyName: 'refreshnocache'
    });
    addLog(`Источник "${sourceName}" перезагружен`, 'info');
    return true;
  } catch (err) {
    addLog(`Ошибка перезапуска "${sourceName}": ${err.message}`, 'error');
    return false;
  }
}

export async function getSceneStatus(sceneName) {
  const sources = await getSceneSources(sceneName);
  return sources.map(s => ({ name: s.name, type: s.type, visible: true }));
}
