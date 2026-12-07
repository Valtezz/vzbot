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

  // === Открываем панель управления в Neutralinojs десктоп-окне ===
  const adminUrl = `http://localhost:${CONFIG.WEB_PORT || 3456}/admin`;
  addLog(`Запуск панели управления: ${adminUrl}`, 'info');
  
  try {
    const neutralinoPath = path.join(process.cwd(), 'neutralinojs-sdk-v6.11.0', 'neutralino.exe');
    const configPath = path.join(process.cwd(), 'neutralino.config.json');
    
    if (fs.existsSync(neutralinoPath)) {
      const nlProcess = spawn(neutralinoPath, [configPath], {
        detached: true,
        stdio: ['ignore', 'ignore', 'ignore'],
        windowsHide: true
      });
      
      nlProcess.on('error', (err) => {
        addLog(`Ошибка запуска Neutralinojs: ${err.message}`, 'warn');
        addLog(`Откройте вручную: ${adminUrl}`, 'info');
      });
      
      // Даем Neutralinojs время на запуск
      setTimeout(() => {
        addLog('Панель управления открыта в десктоп-окне', 'success');
      }, 2000);
    } else {
      // Fallback: открываем в браузере
      const open = (await import('open')).default;
      await open(adminUrl);
      addLog('Панель управления открыта в браузере', 'success');
    }
  } catch (err) {
    addLog(`Не удалось открыть Neutralinojs: ${err.message}`, 'warn');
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
