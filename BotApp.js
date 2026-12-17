import { loadDb, saveDb, updateConfig } from './src/storage.js';
import { addLog } from './src/utils.js';
import { connectObs, setObsConfig } from './src/obs.js';
import { initYouTube, stopYouTube, setYoutubeConfig } from './src/youtube.js';
import { initTwitch, stopTwitch, setTwitchConfig } from './src/twitch.js';
import { initVkplay, stopVkplay, setVkplayConfig, initVkplayApi } from './src/vkplay.js';
import { startTimers } from './src/commands.js';
import { startServer } from './src/routes.js';
import { spawn } from 'child_process';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { state } from './src/state.js';
import { initCrypto } from './src/crypto.js';
import { setupHolidayIcon } from './src/holidayIcon.js';

async function main() {
  // Инициализируем модуль шифрования
  initCrypto();
  
  // Определяем и копируем праздничную иконку (до запуска сервера)
  setupHolidayIcon();
  
  const CONFIG = loadDb();
  state.config = CONFIG;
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
      const { google } = await import('googleapis');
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

  // VK Play Live чат подключается, если есть VKPLAY_STREAM_KEY и VKPLAY_ACCESS_TOKEN
  if (CONFIG.VKPLAY_STREAM_KEY && CONFIG.VKPLAY_ACCESS_TOKEN) {
    await initVkplay(CONFIG);
    state.vkplayConnected = true;
    addLog('VK Play Live чат подключён', 'success');
  } else {
    addLog('VK Play Live чат отключён — нет VKPLAY_STREAM_KEY или VKPLAY_ACCESS_TOKEN', 'info');
  }
  
  // VK Play Live API подключается, если есть OAuth токены
  await initVkplayApi();

  startTimers(CONFIG);
  addLog('Таймеры запущены', 'success');

  // === Автоматический запуск NW.js десктопного окна ===
  // Если запущено из NW.js (NWJS_PARENT=1), не запускаем NW.js повторно
  if (process.env.NWJS_PARENT !== '1') {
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
          window: {
            title: 'YtBot Admin',
            icon: 'icon.png',
            width: 1000,
            height: 900,
            show_in_taskbar: true,
            frame: false,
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
  } else {
    addLog('Запуск из NW.js — десктопное окно не требуется', 'info');
  }
}

// Держим процесс живым
const keepAliveTimer = setInterval(() => {}, 1000 * 60);

main().catch((err) => {
  console.error('Критическая ошибка запуска:', err);
  clearInterval(keepAliveTimer);
  process.exit(1);
});
