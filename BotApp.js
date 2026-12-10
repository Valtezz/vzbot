import { loadDb } from './src/storage.js';
import { addLog } from './src/utils.js';
import { connectObs, setObsConfig } from './src/obs.js';
import { initYouTube, stopYouTube, setYoutubeConfig } from './src/youtube.js';
import { initTwitch, stopTwitch, setTwitchConfig } from './src/twitch.js';
import { initVkplay, stopVkplay, setVkplayConfig } from './src/vkplay.js';
import { startTimers } from './src/commands.js';
import { startServer } from './src/routes.js';
import { exec } from 'child_process';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { state } from './src/state.js';
import { initCrypto } from './src/crypto.js';
import os from 'os';

async function main() {
  // Инициализируем модуль шифрования
  initCrypto();
  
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

  // YouTube чат подключается всегда, если есть MANUAL_VIDEO_ID
  if (CONFIG.MANUAL_VIDEO_ID) {
    await initYouTube(CONFIG);
    state.ytConnected = true;
    addLog('YouTube чат подключён', 'success');
  } else {
    addLog('YouTube чат отключён — нет MANUAL_VIDEO_ID', 'info');
  }

  // Twitch чат подключается, если есть TWITCH_CHANNEL и TWITCH_OAUTH
  if (CONFIG.TWITCH_CHANNEL && CONFIG.TWITCH_OAUTH) {
    await initTwitch(CONFIG);
    state.twitchConnected = true;
    addLog('Twitch чат подключён', 'success');
  } else {
    addLog('Twitch чат отключён — нет TWITCH_CHANNEL или TWITCH_OAUTH', 'info');
  }

  // VK Play Live чат подключается, если есть VKPLAY_STREAM_KEY и VKPLAY_TOKEN
  if (CONFIG.VKPLAY_STREAM_KEY && CONFIG.VKPLAY_TOKEN) {
    await initVkplay(CONFIG);
    state.vkplayConnected = true;
    addLog('VK Play Live чат подключён', 'success');
  } else {
    addLog('VK Play Live чат отключён — нет VKPLAY_STREAM_KEY или VKPLAY_TOKEN', 'info');
  }

  startTimers(CONFIG);
  addLog('Таймеры запущены', 'success');

  // === Автоматический запуск NW.js десктопного окна ===
  const adminUrl = `http://localhost:${CONFIG.WEB_PORT || 3456}/admin`;
  const serverRoot = `http://localhost:${CONFIG.WEB_PORT || 3456}/`;
  addLog(`Запуск десктопного окна: ${adminUrl}`, 'info');
  
  try {
    const nwPath = path.join(process.cwd(), 'nwjs-sdk-v0.121.0-win-x64', 'nw.exe');
    
    if (fs.existsSync(nwPath)) {
      // NW.js SDK не принимает URL напрямую — создаём временный package.json
      // с HTML-файлом, который делает редирект на adminUrl.
      const tmpDir = path.join(os.tmpdir(), 'vzbot-nw-app');
      if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
      
      // Создаём HTML-файл с редиректом и базовым URL.
      // Тег <base> указывает на КОРЕНЬ сервера (не /admin!) —
      // чтобы все относительные пути (/favicon.ico, /dashboard.css)
      // разрешались как http://localhost:3456/favicon.ico и т.д.
      const redirectHtml = `<!DOCTYPE html>
<html>
<head>
  <base href="${serverRoot}" />
  <meta http-equiv="refresh" content="0;url=${adminUrl}" />
  <script>window.location.href = '${adminUrl}';</script>
</head>
<body>
  <p>Перенаправление на <a href="${adminUrl}">${adminUrl}</a></p>
</body>
</html>`;
      fs.writeFileSync(path.join(tmpDir, 'index.html'), redirectHtml);
      
      // Создаём package.json с main: "index.html"
      const pkg = {
        name: 'vzbot-admin',
        main: 'index.html',
        window: {
          'toolbar': false,
          'resizable': true,
          'show_in_taskbar': true,
          'frame': true,
          'width': 1200,
          'height': 800
        }
      };
      fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify(pkg, null, 2));
      
      exec(`"${nwPath}" "${tmpDir}"`, { stdio: 'inherit' });
      
      addLog('Десктопное окно NW.js открыто', 'success');
    } else {
      addLog(`NW.js не найден`, 'warn');
      addLog(`Откройте вручную: ${adminUrl}`, 'info');
    }
  } catch (err) {
    addLog(`Не удалось открыть десктопное окно: ${err.message}`, 'error');
    addLog(`Откройте вручную: ${adminUrl}`, 'info');
  }
}

// Держим процесс живым
const keepAliveTimer = setInterval(() => {}, 1000 * 60);

main().catch((err) => {
  console.error('Критическая ошибка запуска:', err);
  clearInterval(keepAliveTimer);
  process.exit(1);
});
