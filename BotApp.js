import { loadDb } from './src/storage.js';
import { addLog } from './src/utils.js';
import { connectObs, setObsConfig } from './src/obs.js';
import { initYouTube, stopYouTube, setYoutubeConfig } from './src/youtube.js';
import { initTwitch, stopTwitch, setTwitchConfig } from './src/twitch.js';
import { initVkplay, stopVkplay, setVkplayConfig } from './src/vkplay.js';
import { startTimers } from './src/commands.js';
import { startServer } from './src/routes.js';
import { spawn, exec } from 'child_process';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import os from 'os';
import { state } from './src/state.js';
import { initCrypto } from './src/crypto.js';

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
  addLog(`Запуск десктопного окна: ${adminUrl}`, 'info');
  
  try {
    const nwPath = path.join(process.cwd(), 'nwjs-sdk-v0.121.0-win-x64', 'nw.exe');
    
    if (fs.existsSync(nwPath)) {
      // Создаём временный manifest для NW.js с URL админ-панели
      const tmpDir = path.join(os.tmpdir(), 'vzbot-nw-' + Date.now());
      fs.mkdirSync(tmpDir, { recursive: true });
      
      const manifest = {
        name: 'vzbot-admin',
        main_url: adminUrl,
        window: {
          title: 'Vz_Bot - Панель управления',
          width: 1000,
          height: 850,
          'frame': false,
          'resizable': false,
          'show_in_taskbar': true
        }
      };
      
      fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify(manifest, null, 2));
      
      const nwProcess = spawn(nwPath, [tmpDir], {
        detached: true,
        stdio: 'ignore'
      });
      
      nwProcess.on('error', (err) => {
        addLog(`Ошибка запуска NW.js: ${err.message}`, 'error');
        addLog(`Откройте вручную: ${adminUrl}`, 'info');
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch(e) {}
      });
      
      nwProcess.on('exit', (code) => {
        addLog(`NW.js завершился с кодом ${code}`, 'warn');
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch(e) {}
      });
      
      nwProcess.unref();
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

// Держим процесс живым
const keepAliveTimer = setInterval(() => {}, 1000 * 60);

main().catch((err) => {
  console.error('Критическая ошибка запуска:', err);
  clearInterval(keepAliveTimer);
  process.exit(1);
});
