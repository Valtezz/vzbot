/**
 * Boot script for NW.js - запускается в контексте рендерера
 * Проверяет доступность сервера и логирует информацию
 * Сервер запускается через bg-script.js в основном процессе
 */

// Глобальный флаг, чтобы скрипт выполнялся только один раз
if (!window.__VZBOT_BACKEND_CHECKED) {
  window.__VZBOT_BACKEND_CHECKED = true;
  
  console.log('🚀 VzBot NW.js boot script starting...');
  console.log('Node.js version:', process.version);
  console.log('Platform:', process.platform, process.arch);
  console.log('Current directory:', process.cwd());
  if (process.versions['node-webkit']) {
    console.log('NW.js version:', process.versions['node-webkit']);
  }
  
  // Записываем лог в файл для отладки
  try {
    const fs = require('fs');
    const path = require('path');
    const os = require('os');
    const logDir = path.join(os.tmpdir(), 'vzbot_logs');
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
    const logFile = path.join(logDir, 'boot_' + Date.now() + '.log');
    const logStream = fs.createWriteStream(logFile, { flags: 'a' });
    
    const log = (message) => {
      const timestamp = new Date().toISOString();
      const line = `[${timestamp}] ${message}`;
      console.log(line);
      logStream.write(line + '\n');
    };
    
    log('=== VzBot Boot Start ===');
    
    // Проверяем, запущен ли сервер
    const WEB_PORT = 3456;
    const adminUrl = `http://localhost:${WEB_PORT}/admin`;
    
    log(`Проверка сервера на порту ${WEB_PORT}...`);
    
    // Если мы в NW.js (bg-script.js запускает сервер)
    // просто проверяем доступность и логируем
    if (process.env.NWJS_PARENT === '1') {
      log('Запущено внутри NW.js - сервер должен быть запущен через bg-script.js');
      
      // Проверяем доступность сервера
      const http = require('http');
      const options = {
        hostname: 'localhost',
        port: WEB_PORT,
        path: '/admin',
        timeout: 3000
      };
      
      const req = http.get(options, (res) => {
        if (res.statusCode === 200) {
          log(`✅ Сервер доступен на порту ${WEB_PORT}`);
          log(`🌐 Админка: ${adminUrl}`);
        } else {
          log(`⚠ Сервер отвечает с кодом ${res.statusCode}`);
        }
        req.destroy();
      }).on('error', (err) => {
        log(`❌ Сервер не доступен: ${err.message}`);
        log('Проверьте, что bg-script.js запустил сервер');
      });
    } else {
      log('Не в NW.js окружении (standalone режим или браузер)');
    }
    
    // Закрываем лог файл через 5 секунд
    setTimeout(() => {
      logStream.end();
      log('=== VzBot Boot End ===');
    }, 5000);
    
  } catch (logErr) {
    console.error('Failed to setup logging:', logErr);
  }
} else {
  console.log('ℹ️ VzBot boot script already ran');
}

// Экспортируем для тестов (если нужно)
module.exports = {};