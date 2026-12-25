const { addLog, broadcastAdmin, broadcastSoundQueue, getStatusSnapshot } = require('./utils.js');
const { state } = require('./state.js');
const { saveDb } = require('./storage.js');
const { getSoundPath, normalizeFilePath } = require('./paths.js');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

let obs = null;
let obsConnectAttempts = 0;
let obsMaxAttempts = 3;
let obsConnectStopped = false;

/** Получить экземпляр OBS WebSocket */
function getObsInstance() {
  return obs;
}

/** Сбросить счётчик попыток подключения к OBS */
function resetObsConnectAttempts() {
  obsConnectAttempts = 0;
  obsConnectStopped = false;
  addLog('[OBS] Счётчик попыток сброшен, готовы к переподключению', 'info');
}

/** Получить текущий статус подключения */
function getObsConnectStatus() {
  return {
    attempts: obsConnectAttempts,
    maxAttempts: obsMaxAttempts,
    stopped: obsConnectStopped,
    connected: state.obsConnected
  };
}

function setObsConfig(cfg) {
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

  addLog(`[playOneSound] Starting: filePath="${filePath}", label="${label}"`, 'info');
  addLog(`[playOneSound] OBS connected: ${state.obsConnected}, obs instance: ${!!obs}`, 'info');

  try {
    const normalizedPath = normalizeFilePath(filePath) || '';
    const cleanPath = normalizedPath.replace(/^sounds[\\/]/i, '');
    const existsFile = (p) => {
      try { return fs.existsSync(p) && fs.statSync(p).isFile(); } catch (e) { return false; }
    };

    // Пробуем несколько возможных путей к файлу
    let fullPath = null;
    let defaultPath = '';
    let projectPath = '';
    let cwdPath = '';

    if (path.isAbsolute(normalizedPath)) {
      // Абсолютный путь — звук лежит в любой папке компьютера
      addLog(`[playOneSound] Absolute path: ${normalizedPath}`, 'info');
      if (existsFile(normalizedPath)) {
        fullPath = normalizedPath;
        addLog(`[playOneSound] Using absolute path`, 'info');
      } else {
        addLog(`❌ Файл не найден по пути: ${normalizedPath}`, 'error');
        return;
      }
    } else {
      // 1. Путь из getSoundPath() (стандартный путь)
      defaultPath = getSoundPath(cleanPath);
      addLog(`[playOneSound] Default path: ${defaultPath}`, 'info');

      // 2. Путь в папке проекта (звуки рядом с obs.js)
      projectPath = path.join(__dirname, 'sounds', cleanPath);
      addLog(`[playOneSound] Project path: ${projectPath}`, 'info');

      // 3. Путь относительно текущей рабочей директории
      cwdPath = path.join(process.cwd(), 'src', 'sounds', cleanPath);
      addLog(`[playOneSound] CWD path: ${cwdPath}`, 'info');

      // Проверяем существование файла в порядке приоритета
      if (existsFile(projectPath)) {
        fullPath = projectPath;
        addLog(`[playOneSound] Using project path`, 'info');
      } else if (existsFile(cwdPath)) {
        fullPath = cwdPath;
        addLog(`[playOneSound] Using CWD path`, 'info');
      } else if (existsFile(defaultPath)) {
        fullPath = defaultPath;
        addLog(`[playOneSound] Using default path`, 'info');
      } else {
        addLog(`❌ Файл не найден ни по одному пути:`, 'error');
        addLog(`❌  1. ${defaultPath}`, 'error');
        addLog(`❌  2. ${projectPath}`, 'error');
        addLog(`❌  3. ${cwdPath}`, 'error');
        addLog(`❌ Проверьте наличие файла ${cleanPath} в папке sounds/`, 'error');
        return;
      }
    }

    addLog(`▶ Звук в OBS: ${label || filePath} → ${fullPath}`, 'info');
    addLog(`[playOneSound] File exists: ${fs.existsSync(fullPath)}, size: ${fs.statSync(fullPath).size} bytes`, 'info');

    // Broadcasting: обновляем очередь с текущим играющим звуком
    broadcastSoundQueue({ playing: { filePath, label, nick }, queue: [...soundQueue] });

    // 1. Устанавливаем новый файл в ffmpeg_source
    addLog(`[playOneSound] SetInputSettings для BotSound...`, 'info');
    try {
      await obs.call('SetInputSettings', {
        inputName: 'BotSound',
        inputSettings: { local_file: fullPath }
      });
      addLog(`[playOneSound] SetInputSettings OK`, 'info');
    } catch (setErr) {
      addLog(`❌ Ошибка SetInputSettings: ${setErr.message}`, 'error');
      addLog(`❌ Проверьте источник BotSound в OBS`, 'error');
      throw setErr;
    }

    // 2. Перезапускаем воспроизведение через MediaInputAction
    addLog(`[playOneSound] TriggerMediaInputAction...`, 'info');
    try {
      await obs.call('TriggerMediaInputAction', {
        inputName: 'BotSound',
        mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'
      });
      addLog(`[playOneSound] TriggerMediaInputAction OK`, 'info');
    } catch (triggerErr) {
      addLog(`❌ Ошибка TriggerMediaInputAction: ${triggerErr.message}`, 'error');
      addLog(`❌ Проверьте, что BotSound является медиа-источником`, 'error');
      throw triggerErr;
    }

    // 3. Ждём окончания звука по событию (с fallback таймаутом 10.5 сек)
    await waitForSoundEnd(10500);

    // 4. Пауза 1 секунда между звуками
    await delay(1000);
    
    addLog(`[playOneSound] Sound playback completed successfully`, 'success');
  } catch (err) {
    addLog(`❌ Ошибка звука "${label || filePath}": ${err.message}`, 'error');
    addLog(`[playOneSound] Stack: ${err.stack}`, 'error');
  }
}

/** Обработать очередь звуков */
async function processSoundQueue() {
  addLog(`[processSoundQueue] Entry: processing=${processing} queue.length=${soundQueue.length}`, 'info');
  if (processing) {
    addLog(`[processSoundQueue] Already processing, skipping`, 'debug');
    return;
  }
  if (soundQueue.length === 0) {
    addLog(`[processSoundQueue] Queue empty, skipping`, 'debug');
    return;
  }
  
  processing = true;
  addLog(`[processSoundQueue] Starting processing, queue size: ${soundQueue.length}`, 'info');

  try {
    while (soundQueue.length > 0) {
      const { filePath, label, nick } = soundQueue.shift();
      addLog(`[processSoundQueue] Playing: ${label}, remaining in queue: ${soundQueue.length}`, 'info');
      await playOneSound(filePath, label, nick);
    }

    addLog(`[processSoundQueue] All sounds processed successfully`, 'success');
  } catch (err) {
    addLog(`[processSoundQueue] Error during sound processing: ${err.message}`, 'error');
  } finally {
    processing = false;
    interruptResolve = null;
    soundEndResolve = null;
    clearTimeout(currentSoundTimeout);
    currentSoundTimeout = null;
    
    // Broadcasting: очередь пуста
    broadcastSoundQueue({ playing: null, queue: [] });
    addLog(`[processSoundQueue] Done, processing=${processing}`, 'info');
  }
}

/**
 * Добавить звук в очередь
 * @param {string} filePath - путь к звуку
 * @param {string} label - метка для логов
 * @param {boolean} isPriority - если true, прерывает текущее воспроизведение
 * @param {string} nick - никнейм пользователя (для отображения в UI)
 */
function enqueueSound(filePath, label, isPriority = false, nick = 'Бот') {
  addLog(`[enqueueSound] ENTRY: filePath="${filePath}" label="${label}" priority=${isPriority}`, 'info');
  addLog(`[enqueueSound] State: obsConnected=${state.obsConnected}, obs=${!!obs}, processing=${processing}, queue.length=${soundQueue.length}`, 'info');
  addLog(`[enqueueSound] Stack: ${new Error().stack}`, 'debug');
  
  if (!filePath || !filePath.trim()) {
    addLog(`Звук не добавлен: пустой файл "${label}"`, 'warn');
    return;
  }
  
  // Проверка существования файла
  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    addLog(`⚠ Звуковой файл не найден: "${filePath}" (resolved: "${resolvedPath}")`, 'warn');
    // Продолжаем, возможно OBS сможет воспроизвести по относительному пути
  }

  if (!state.obsConnected || !obs) {
    addLog(`⚠ OBS не подключён — звук "${label}" сохранён в очередь`, 'warn');
    soundQueue.push({ filePath, label, nick, priority: isPriority });
    addLog(`[enqueueSound] Sound added to queue (OBS not connected). New queue.length=${soundQueue.length}`, 'info');
    return;
  }

  if (isPriority) {
    // Приоритетные звуки — прерывают текущее воспроизведение и вставляются в начало очереди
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
    // Принудительно завершаем текущую обработку, чтобы приоритетный звук начал воспроизводиться сразу
    processing = false;
    clearTimeout(currentSoundTimeout);
    currentSoundTimeout = null;
    
    // Вставляем приоритетный звук в начало очереди (будет воспроизведён первым)
    soundQueue.unshift({ filePath, label, nick, priority: true });
    addLog(`[enqueueSound] Priority sound inserted at queue start. New queue.length=${soundQueue.length}`, 'info');
    // Broadcasting: показываем приоритетный звук как следующий для воспроизведения
    broadcastSoundQueue({ playing: { filePath, label, priority: true, nick }, queue: soundQueue.slice(1) });
    // Запускаем обработку очереди немедленно
    addLog(`[enqueueSound] Calling processSoundQueue for priority sound`, 'info');
    try {
      processSoundQueue();
    } catch (err) {
      addLog(`❌ Ошибка при вызове processSoundQueue (priority): ${err.message}`, 'error');
      addLog(`❌ Stack: ${err.stack}`, 'error');
    }
  } else {
    // Обычные звуки — в очередь
    soundQueue.push({ filePath, label, nick });
    addLog(`[enqueueSound] Sound added to queue. New queue.length=${soundQueue.length}`, 'info');
    // Broadcasting: обновляем очередь
    try {
      broadcastSoundQueue({ playing: null, queue: [...soundQueue] });
    } catch (broadcastErr) {
      addLog(`❌ Ошибка broadcastSoundQueue: ${broadcastErr.message}`, 'error');
    }
    // Запускаем обработку (если не идёт — запустит, если идёт — продолжит цикл)
    addLog(`[enqueueSound] Calling processSoundQueue for normal sound`, 'info');
    try {
      processSoundQueue();
    } catch (err) {
      addLog(`❌ Ошибка при вызове processSoundQueue (normal): ${err.message}`, 'error');
      addLog(`❌ Stack: ${err.stack}`, 'error');
    }
  }
}

async function playSoundInOBS(filePath, nick = 'Бот') {
  addLog(`[playSoundInOBS] Called with filePath="${filePath}", nick="${nick}"`, 'info');
  addLog(`[playSoundInOBS] Stack: ${new Error().stack}`, 'debug');
  enqueueSound(filePath, filePath, false, nick);
}

async function connectObs(cfg) {
  // Если подключение уже остановлено (исчерпаны попытки) — выходим
  if (obsConnectStopped) {
    addLog('[OBS] Подключение остановлено. Нажмите на плашку OBS в header для повторной попытки.', 'warn');
    return;
  }

  const config = cfg || state.config;
  obsConnectAttempts++;

  try {
    const { default: OBSWebSocket } = require('obs-websocket-js');
    obs = new OBSWebSocket();
    await obs.connect(config.OBS_URL, config.OBS_PASSWORD || undefined);
    obsConnectAttempts = 0; // Сбрасываем счётчик при успешном подключении
    obsConnectStopped = false;
    state.obsConnected = true;
    addLog(`Подключено к OBS WebSocket (${config.OBS_URL})`, 'success');
    broadcastAdmin('status', getStatusSnapshot());
    // Автоматически добавляем BotSound на все сцены
    setTimeout(() => autoAddBotSound(config), 2000);
    // Воспроизводим накопленную очередь звуков
    // setTimeout(() => processSoundQueue(), 3000); // отключено чтобы избежать звука при перезапуске
  } catch (err) {
    state.obsConnected = false;
    broadcastAdmin('status', getStatusSnapshot());

    if (obsConnectAttempts >= obsMaxAttempts) {
      obsConnectStopped = true;
      addLog(`OBS недоступен (${err.message}). Исчерпаны все ${obsMaxAttempts} попытки подключения.`, 'error');
      addLog('[OBS] Нажмите на плашку "OBS" в header для повторной попытки подключения.', 'warn');
    } else {
      const remaining = obsMaxAttempts - obsConnectAttempts;
      addLog(`OBS недоступен (${err.message}). Попытка ${obsConnectAttempts}/${obsMaxAttempts}. Осталось попыток: ${remaining}`, 'warn');
      setTimeout(() => connectObs(config), 2000); // Ждём 2 сек между быстрыми попытками
    }
  }
}

async function getScenes() {
  if (!state.obsConnected || !obs) return [];
  try {
    const sceneList = await obs.call('GetSceneList');
    return (sceneList['scenes'] || []).map(s => s['sceneName']);
  } catch (err) {
    addLog(`Ошибка получения списка сцен: ${err.message}`, 'warn');
    return [];
  }
}

async function getSceneSources(sceneName) {
  if (!state.obsConnected || !obs) return [];
  try {
    const sceneInfo = await obs.call('GetSceneItemList', { sceneName });
    return (sceneInfo['sceneItems'] || []).map(item => ({
      id: item['sceneItemId'],
      name: item['sourceName'],
      type: item['inputKind'] || item['sceneItemType']
    }));
  } catch (err) {
    // Проверяем, связана ли ошибка с несуществующей сценой
    const isSceneNotFound = err.message && (
      err.message.toLowerCase().includes('no scene') ||
      err.message.toLowerCase().includes('scene not found') ||
      err.message.toLowerCase().includes('invalid')
    );
    if (isSceneNotFound) {
      addLog(`Сцена "${sceneName}" не найдена в OBS`, 'warn');
      return [];
    }
    addLog(`Ошибка получения источников сцены "${sceneName}": ${err.message}`, 'warn');
    return [];
  }
}

async function autoAddBotSound(cfg) {
  const config = cfg || state.config;
  const scenes = await getScenes();
  if (scenes.length === 0) {
    addLog('Нет сцен в OBS.', 'warn');
    return;
  }

  const webPort = config.WEB_PORT;
  // Используем OBS_SOURCES из конфига, если нет - используем obsSources из базы данных для обратной совместимости
  const sources = config.OBS_SOURCES || state.db.obsSources || {};

  // === 1. Создаём/обновляем глобальные источники (ВСЕГДА) ===
  const widgetLikes = sources.WIDGET_LIKES || {};
  const widgetChat = sources.WIDGET_CHAT || {};
  const allSourceConfigs = [
    {
      name: 'BotSound',
      kind: 'ffmpeg_source',
      // Не подставляем звук раздачи при старте — иначе OBS воспроизведёт его автоматически.
      // Реальный файл задаётся в playOneSound() перед каждым воспроизведением.
      settings: { local_file: '', close_when_inactive: 0, restart_on_activate: 0, monitoring_type: 1 }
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
  
  addLog(`[autoAddBotSound] BotSound local_file сбрасывается в пустое значение, чтобы избежать звука при старте`, 'info');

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
        addLog(`[autoAddBotSound] Обновляем "${src.name}" с settings: ${JSON.stringify(src.settings)}`, 'info');
        await obs.call('SetInputSettings', {
          inputName: src.name,
          inputSettings: src.settings,
          update: true
        });
        if (src.name === 'BotSound') {
          addLog(`✓ "${src.name}" обновлён (файл: "${src.settings.local_file}")`, 'info');
          // Останавливаем воспроизведение, чтобы избежать случайного звука при старте
          try {
            await obs.call('TriggerMediaInputAction', {
              inputName: 'BotSound',
              mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_STOP'
            });
            addLog(`[autoAddBotSound] BotSound остановлен`, 'info');
          } catch (err) {
            // Игнорируем ошибку, возможно источник не поддерживает действие
          }
        } else {
          addLog(`✓ "${src.name}" обновлён (размеры: ${src.settings.width}x${src.settings.height})`, 'info');
        }
      } catch (err) {
        addLog(`✗ "${src.name}": ${err.message}`, 'error');
      }
    } else {
      // Создаём новый
      try {
        addLog(`[autoAddBotSound] Создаём "${src.name}" (kind: ${src.kind})`, 'info');
        await obs.call('CreateInput', {
          inputName: src.name,
          inputKind: src.kind,
          sceneName: scenes[0],
          inputSettings: src.settings
        });
        addLog(`✓ Создан "${src.name}"`, 'success');
        if (src.name === 'BotSound') {
          // Останавливаем воспроизведение, чтобы избежать случайного звука при старте
          try {
            await obs.call('TriggerMediaInputAction', {
              inputName: 'BotSound',
              mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_STOP'
            });
            addLog(`[autoAddBotSound] BotSound остановлен после создания`, 'info');
          } catch (err) {
            // Игнорируем ошибку
          }
        }
      } catch (err) {
        addLog(`✗ "${src.name}": ${err.message}`, 'error');
      }
    }
    
    // Для BotSound дополнительно проверяем и добавляем на все сцены, где его нет
    if (src.name === 'BotSound') {
      for (const sceneName of scenes) {
        try {
          const sceneItems = await getSceneSources(sceneName);
          const hasSource = sceneItems.some(s => s.name === src.name);
          if (!hasSource) {
            await obs.call('CreateSceneItem', { sceneName, sourceName: src.name });
            addLog(`✓ "${src.name}" добавлен на "${sceneName}"`, 'info');
          } else {
            addLog(`✓ "${src.name}" уже есть на "${sceneName}"`, 'debug');
          }
        } catch (err) {
          addLog(`⚠ Не удалось проверить/добавить "${src.name}" на "${sceneName}": ${err.message}`, 'debug');
        }
      }
    }
  }

  // === 2. Добавляем/удаляем источники на сценах (только виджеты по галочкам) ===
  // Сначала синхронизируем БД с реальными сценами в OBS
  const obsScenesSet = new Set(scenes.map(s => s.trim()));
  for (const sourceKey of ['WIDGET_LIKES', 'WIDGET_CHAT']) {
    const cfg = sources[sourceKey];
    if (!cfg) {
      addLog(`[autoAddBotSound] Конфигурация для ${sourceKey} не найдена`, 'debug');
      continue;
    }
    const widgetName = sourceKey === 'WIDGET_LIKES' ? 'BotLikesWidget' : 'BotChatWidget';
    // Обновляем scenes в БД только реальными сценами из OBS
    if (cfg.scenes && Array.isArray(cfg.scenes)) {
      const originalLength = cfg.scenes.length;
      cfg.scenes = cfg.scenes.filter(s => obsScenesSet.has(s.trim()));
      addLog(`[autoAddBotSound] ${sourceKey}: scenes отфильтрованы ${originalLength} → ${cfg.scenes.length}`, 'debug');
    } else {
      cfg.scenes = [];
      addLog(`[autoAddBotSound] ${sourceKey}: scenes не массив, установлен пустой массив`, 'debug');
    }
    state.db.obsSources[sourceKey] = cfg;
  }
  saveDb();

  addLog(`[autoAddBotSound] Всего сцен: ${scenes.length}`, 'debug');
  
  for (const sceneName of scenes) {
    addLog(`[autoAddBotSound] Обработка сцены: "${sceneName}"`, 'debug');
    const sceneItems = await getSceneSources(sceneName);
    const existingNames = sceneItems.map(s => s.name);
    addLog(`[autoAddBotSound] На сцене "${sceneName}" источники: ${existingNames.join(', ')}`, 'debug');

    // BotSound — должен быть на всех сценах (уже добавлен выше)

    // BotLikesWidget — только на выбранных сценах
    if (sources.WIDGET_LIKES && sources.WIDGET_LIKES.scenes) {
      const wName = 'BotLikesWidget';
      const targetScenes = sources.WIDGET_LIKES.scenes;
      addLog(`[autoAddBotSound] ${wName} должен быть на сценах: ${targetScenes.join(', ')}`, 'debug');
      
      if (targetScenes.includes(sceneName)) {
        if (!existingNames.includes(wName)) {
          try {
            await obs.call('CreateSceneItem', { sceneName, sourceName: wName });
            addLog(`✓ "${wName}" добавлен на "${sceneName}"`, 'success');
          } catch (err) {
            addLog(`✗ "${wName}" не добавлен на "${sceneName}": ${err.message}`, 'error');
          }
        } else {
          addLog(`[autoAddBotSound] "${wName}" уже есть на "${sceneName}"`, 'debug');
        }
      } else {
        addLog(`[autoAddBotSound] "${wName}" не требуется на "${sceneName}" (нет в targetScenes)`, 'debug');
      }
    } else {
      addLog(`[autoAddBotSound] sources.WIDGET_LIKES или sources.WIDGET_LIKES.scenes не определены`, 'debug');
    }

    // BotChatWidget — только на выбранных сценах
    if (sources.WIDGET_CHAT && sources.WIDGET_CHAT.scenes) {
      const cName = 'BotChatWidget';
      const targetScenes = sources.WIDGET_CHAT.scenes;
      addLog(`[autoAddBotSound] ${cName} должен быть на сценах: ${targetScenes.join(', ')}`, 'debug');
      
      if (targetScenes.includes(sceneName)) {
        if (!existingNames.includes(cName)) {
          try {
            await obs.call('CreateSceneItem', { sceneName, sourceName: cName });
            addLog(`✓ "${cName}" добавлен на "${sceneName}"`, 'success');
          } catch (err) {
            addLog(`✗ "${cName}" не добавлен на "${sceneName}": ${err.message}`, 'error');
          }
        } else {
          addLog(`[autoAddBotSound] "${cName}" уже есть на "${sceneName}"`, 'debug');
        }
      } else {
        addLog(`[autoAddBotSound] "${cName}" не требуется на "${sceneName}" (нет в targetScenes)`, 'debug');
      }
    } else {
      addLog(`[autoAddBotSound] sources.WIDGET_CHAT или sources.WIDGET_CHAT.scenes не определены`, 'debug');
    }
  }

  addLog('Готово: все источники созданы', 'success');
}

async function restartSource(sceneName, sourceName) {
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

async function getSceneStatus(sceneName) {
  const sources = await getSceneSources(sceneName);
  return sources.map(s => ({ name: s.name, type: s.type, visible: true }));
}

/**
 * Повторная попытка подключения к OBS (вызывается по клику на плашку в header)
 * Сбрасывает счётчик и делает ещё 3 попытки
 */
async function retryConnectObs() {
  addLog('[OBS] Запрошена повторная попытка подключения...', 'info');
  resetObsConnectAttempts();
  await connectObs();
}

module.exports = { getObsInstance, resetObsConnectAttempts, getObsConnectStatus, setObsConfig, connectObs, retryConnectObs, getScenes, getSceneStatus, getSceneSources, restartSource, playSoundInOBS, enqueueSound };
