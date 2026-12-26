const { loadDb, updateConfig } = require('./storage.js');
const { addLog } = require('./utils.js');
const { connectObs, setObsConfig } = require('./obs.js');
const { initYouTube, stopYouTube, setYoutubeConfig } = require('./youtube.js');
const { initTwitch, stopTwitch, setTwitchConfig } = require('./twitch.js');
const { initVkplay, stopVkplay, setVkplayConfig } = require('./vkplay.js');
const { startTimers } = require('./commands.js');
const { startServer } = require('./routes.js');
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { state } = require('./state.js');
const { initCrypto } = require('./crypto.js');
const { setupHolidayIcon } = require('./holidayIcon.js');
const { ensureDataDirs, seedBuiltinSounds, getDataDir } = require('./paths.js');

/**
 * Запуск NW.js десктопного окна (только в standalone режиме)
 */
async function launchNwWindow(CONFIG) {
  const adminUrl = `http://localhost:${CONFIG.WEB_PORT || 3456}/admin`;
  addLog(`Запуск десктопного окна: ${adminUrl}`, 'info');
  
  try {
    const nwPath = path.join(process.cwd(), 'nwjs-sdk-v0.121.0-win-x64', 'nw.exe');
    const appNwDir = path.join(process.cwd(), 'src', 'app.nw');
    
    if (fs.existsSync(nwPath)) {
      // package.json и иконка уже в src/app.nw — ничего не создаём отдельно
      const packageJson = {
        name: 'ytbot-admin',
        main: adminUrl,
        'node-remote': '<all_urls>',
        nodejs: true,
        type: 'module',
        window: {
          title: 'YtBot Admin',
          icon: 'icon.png',
          width: 1000,
          height: 900,
          show_in_taskbar: true,
          frame: false,
          position: 'center',
          kiosk: false,
          resizable: false,
          fullscreenable: false,
          minimizable: true,
          maximizable: false
        }
      };
      
      fs.writeFileSync(
        path.join(appNwDir, 'package.json'),
        JSON.stringify(packageJson, null, 2)
      );
      
      // Создаём .vbs файл для запуска NW.js через WScript.Shell
      const vbsPath = path.join(appNwDir, 'start-nw.vbs');
      const vbsContent = 'Set objShell = CreateObject("WScript.Shell")\r\nobjShell.Run "' + nwPath.replace(/"/g, '\\"') + ' ' + appNwDir.replace(/"/g, '\\"') + '", 1, False';
      fs.writeFileSync(vbsPath, vbsContent);
      
      const child = spawn('wscript', [vbsPath], {
        detached: true,
        stdio: 'ignore'
      });

      child.on('error', (err) => {
        addLog(`Ошибка процесса NW.js: ${err.message}`, 'error');
      });

      child.unref();
      
      addLog('Десктопное окно NW.js открыто', 'success');
    } else {
      addLog(`NW.js не найден: ${nwPath}`, 'warn');
      addLog(`Откройте вручную: ${adminUrl}`, 'info');
    }
  } catch (err) {
    addLog(`Не удалось открыть десктопное окно: ${err.message}`, 'error');
    addLog(`Откройте вручную: ${adminUrl}`, 'info');
  }
}

/**
 * Запуск бэкенда бота (Express-сервер + интеграции)
 * @param {object} options - Опции запуска
 * @param {string} options.dataDir - Директория для данных (db.json, encryption.key, sounds/)
 * @param {boolean} options.autoOpenUi - Автоматически открывать UI (только в standalone режиме)
 */
async function startBot(options = {}) {
  const { dataDir, autoOpenUi = true } = options;
  
  // Явно переданный dataDir (например, из standalone-режима) имеет приоритет,
  // но portable-сборка без него использует постоянный пользовательский каталог.
  if (dataDir && !process.env.YTBOT_DATA_DIR) {
    process.env.YTBOT_DATA_DIR = dataDir;
  }
  
  // Создаём каталоги данных/логов/звуков в пользовательской папке
  ensureDataDirs();
  seedBuiltinSounds();
  addLog(`Каталог данных: ${getDataDir()}`, 'info');
  
  // Инициализируем модуль шифрования
  initCrypto();
  
  // Определяем и копируем праздничную иконку (до запуска сервера)
  setupHolidayIcon();
  
  const CONFIG = loadDb();
  state.config = CONFIG;
  state.botStartTime = Date.now(); // время старта бота для отсечки звуков при запуске
  setObsConfig(CONFIG);
  setYoutubeConfig(CONFIG);
  setTwitchConfig(CONFIG);
  setVkplayConfig(CONFIG);
  addLog('Запуск бота...', 'info');

  await startServer(CONFIG);
  addLog('Сервер запущен', 'success');
  
  // Подождать пока сервер начнёт отвечать
  await new Promise((resolve) => {
    const timeout = setTimeout(() => {
      clearTimeout(timeout);
      resolve();
    }, 3000);
    
    const options = { hostname: 'localhost', port: CONFIG.WEB_PORT || 3456, path: '/admin' };
    const req = http.get(options, (res) => {
      clearTimeout(timeout);
      resolve();
      req.destroy();
    }).on('error', () => {});
  });
  
  addLog('Сервер готов к приёму соединений', 'success');

  await connectObs(CONFIG);
  addLog('OBS подключён', 'success');

  // Автоопределение STREAMER_CHANNEL_ID при старте
  addLog(`[Старт] STREAMER_REFRESH_TOKEN: ${CONFIG.STREAMER_REFRESH_TOKEN ? 'есть' : 'нет'}`, 'info');
  addLog(`[Старт] STREAMER_CHANNEL_ID: ${CONFIG.STREAMER_CHANNEL_ID || 'пусто'}`, 'info');
  
  if (CONFIG.STREAMER_REFRESH_TOKEN && !CONFIG.STREAMER_CHANNEL_ID) {
    try {
      addLog('[Старт] Получение STREAMER_CHANNEL_ID через YouTube API...', 'info');
      const { google } = require('googleapis');
      const oauth2 = new google.auth.OAuth2(
        CONFIG.CLIENT_ID,
        CONFIG.CLIENT_SECRET,
        CONFIG.REDIRECT_URI
      );
      oauth2.setCredentials({ refresh_token: CONFIG.STREAMER_REFRESH_TOKEN });
      const youtube = google.youtube({ version: 'v3', auth: oauth2 });
      const { data } = await youtube.channels.list({
        part: ['snippet'],
        mine: true
      });
      if (data.items && data.items.length > 0) {
        const streamerChannelId = data.items[0].id;
        CONFIG.STREAMER_CHANNEL_ID = streamerChannelId;
        state.config.STREAMER_CHANNEL_ID = streamerChannelId;
        updateConfig({ STREAMER_CHANNEL_ID: streamerChannelId });
        addLog(`STREAMER_CHANNEL_ID автоопределён при старте: ${streamerChannelId}`, 'success');
      } else {
        addLog('[Старт] Канал не найден через channels.list', 'warn');
      }
    } catch (err) {
      addLog(`Ошибка автоопределения STREAMER_CHANNEL_ID при старте: ${err.message}`, 'error');
    }
  }

  // YouTube чат подключается, если есть MANUAL_VIDEO_ID или STREAMER_REFRESH_TOKEN для автоопределения
  if (CONFIG.MANUAL_VIDEO_ID || CONFIG.STREAMER_REFRESH_TOKEN) {
    await initYouTube(CONFIG);
    if (state.ytConnected) {
      addLog('YouTube чат подключён', 'success');
    } else {
      addLog('YouTube чат не подключён — проверьте MANUAL_VIDEO_ID или токены', 'warn');
    }
  } else {
    addLog('YouTube чат отключён — нет MANUAL_VIDEO_ID и STREAMER_REFRESH_TOKEN', 'info');
  }

  // Twitch чат подключается, если есть TWITCH_CHANNEL и TWITCH_OAUTH
  if (CONFIG.TWITCH_CHANNEL && CONFIG.TWITCH_OAUTH) {
    await initTwitch(CONFIG);
    state.twitchConnected = true;
    addLog('Twitch чат подключён', 'success');
  } else {
    addLog('Twitch чат отключён — нет TWITCH_CHANNEL или TWITCH_OAUTH', 'info');
  }

  // VK Play Live подключается, если есть OAuth токен (DevAPI + Centrifugo V4)
  if (CONFIG.VKPLAY_ACCESS_TOKEN) {
    await initVkplay(CONFIG);
  } else {
    addLog('VK Play Live отключён — нет VKPLAY_ACCESS_TOKEN', 'info');
  }

  startTimers(CONFIG);
  addLog('Таймеры запущены', 'success');

  // Если запущено внутри NW.js, не открываем отдельное окно
  // (UI уже открыто как основное окно NW.js)
  if (autoOpenUi && process.env.NWJS_PARENT !== '1' && typeof nw === 'undefined') {
    // Только в standalone режиме можно открывать окно
    await launchNwWindow(CONFIG);
  }
  
  return { config: CONFIG, serverStarted: true };
}

// Экспорт для тестов
module.exports = { startBot, stopYouTube, stopTwitch, stopVkplay };