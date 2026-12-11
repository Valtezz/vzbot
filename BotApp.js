import { loadDb } from './src/storage.js';
import { addLog } from './src/utils.js';
import { connectObs, setObsConfig } from './src/obs.js';
import { initYouTube, stopYouTube, setYoutubeConfig } from './src/youtube.js';
import { initTwitch, stopTwitch, setTwitchConfig } from './src/twitch.js';
import { initVkplay, stopVkplay, setVkplayConfig } from './src/vkplay.js';
import { startTimers } from './src/commands.js';
import { startServer } from './src/routes.js';
import { spawn } from 'child_process';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { state } from './src/state.js';
import { initCrypto } from './src/crypto.js';

/**
 * Определить праздничную иконку по текущей дате
 * @returns {{ icon: string, label: string }}
 */
function getHolidayIcon() {
  const now = new Date();
  const month = now.getMonth() + 1; // 1-12
  const day = now.getDate(); // 1-31
  
  // 31 декабря — 2 января: Новый год
  if ((month === 12 && day >= 30) || (month === 1 && day <= 2)) {
    return { icon: 'new_year_ico', label: '🎄 Новый год' };
  }
  // 7 января: Рождество
  if (month === 1 && day === 7) {
    return { icon: 'christmas_ico', label: '🎄 Рождество' };
  }
  // 8 марта: Международный женский день
  if (month === 3 && day === 8) {
    return { icon: '8march_ico', label: '🌸 8 марта' };
  }
  // 1 мая: Праздник Весны и Труда
  if (month === 5 && day === 1) {
    return { icon: '1may_ico', label: '🎉 1 мая' };
  }
  // 9 мая: День Победы
  if (month === 5 && day === 9) {
    return { icon: '9may_ico', label: '🎖 9 мая' };
  }
  // По умолчанию
  return { icon: 'default_ico', label: '🤖 Стандартная' };
}

/**
 * Скопировать иконку в нужные места
 */
function setupHolidayIcon(iconName) {
  const iconsDir = path.join(process.cwd(), 'src', 'app.nw', 'icons');
  const appNwDir = path.join(process.cwd(), 'src', 'app.nw');
  const nwTempDir = path.join(process.cwd(), 'src', 'nw-temp');
  
  const iconSrc = path.join(iconsDir, iconName + '.ico');
  
  if (!fs.existsSync(iconSrc)) {
    addLog(`⚠ Иконка не найдена: ${iconSrc}`, 'warn');
    return;
  }
  
  // Копируем в src/app.nw/favicon.ico (для favicon вкладки браузера)
  const faviconDest = path.join(appNwDir, 'favicon.ico');
  fs.copyFileSync(iconSrc, faviconDest);
  addLog(`✅ Favicon обновлён: ${iconName}`, 'success');
  
  // Копируем в src/app.nw/icons/ с правильным именем (для header иконки на сервере)
  const headerIconDest = path.join(iconsDir, iconName + '.ico');
  fs.copyFileSync(iconSrc, headerIconDest);
  addLog(`✅ Header иконка обновлена: ${iconName}`, 'success');
  
  // Копируем в src/nw-temp/icon.ico (для иконки NW.js окна)
  if (!fs.existsSync(nwTempDir)) {
    fs.mkdirSync(nwTempDir, { recursive: true });
  }
  const nwIconDest = path.join(nwTempDir, 'icon.ico');
  fs.copyFileSync(iconSrc, nwIconDest);
  addLog(`✅ NW.js иконка обновлена: ${iconName}`, 'success');
}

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
  
  // Определяем праздничную иконку по дате
  const holiday = getHolidayIcon();
  addLog(`📅 Праздничная иконка: ${holiday.label}`, 'info');
  
  // Копируем иконку в нужные места
  setupHolidayIcon(holiday.icon);
  
  addLog(`Запуск десктопного окна: ${adminUrl}`, 'info');
  
  try {
    const nwPath = path.join(process.cwd(), 'nwjs-sdk-v0.121.0-win-x64', 'nw.exe');
    
    if (fs.existsSync(nwPath)) {
      const nwTempDir = path.join(process.cwd(), 'src', 'nw-temp');
      if (!fs.existsSync(nwTempDir)) {
        fs.mkdirSync(nwTempDir, { recursive: true });
      }
      
      const packageJson = {
        name: 'ytbot-admin',
        main: adminUrl,
        icon: 'icon.ico',
        window: {
          title: 'YtBot Admin',
          icon: 'icon.ico',
          width: 1000,
          height: 900,
          show_in_taskbar: true,
          kiosk: false,
          resizable: true,
          fullscreenable: true,
          minimizable: true,
          maximizable: true
        }
      };
      
      fs.writeFileSync(
        path.join(nwTempDir, 'package.json'),
        JSON.stringify(packageJson, null, 2)
      );
      
      // Создаём .vbs файл для запуска NW.js через WScript.Shell
      const vbsPath = path.join(nwTempDir, 'start-nw.vbs');
      const vbsContent = 'Set objShell = CreateObject("WScript.Shell")\r\nobjShell.Run "' + nwPath.replace(/"/g, '\\"') + ' ' + nwTempDir.replace(/"/g, '\\"') + '", 1, False';
      fs.writeFileSync(vbsPath, vbsContent);
      
      const child = spawn('wscript', [vbsPath], {
        detached: true,
        stdio: 'ignore'
      });

      child.on('error', (err) => {
        addLog(`Ошибка процесса NW.js: ${err.message}`, 'error');
      });

      child.unref();
      
      addLog(`🎨 Десктопное окно NW.js открыто (иконка: ${holiday.icon})`, 'success');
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
