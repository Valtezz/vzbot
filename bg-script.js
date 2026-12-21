// Фоновый скрипт NW.js — запускает сервер напрямую в том же процессе и открывает окно админки
var fs = require('fs');
var path = require('path');

var logFile = path.join(__dirname, 'bg-script.log');
function log(msg) {
  var timestamp = new Date().toISOString();
  fs.appendFileSync(logFile, '[' + timestamp + '] ' + msg + '\n');
  console.log(msg);
}

log('NW.js BG: Старт фонового скрипта (интегрированный режим)...');
log('NW.js BG: __dirname = ' + __dirname);
log('NW.js BG: process.cwd() = ' + process.cwd());
log('NW.js BG: process.execPath = ' + process.execPath);

var nw = require('nw.gui');

// Устанавливаем переменную окружения, чтобы сервер знал, что запущен внутри NW.js
process.env.NWJS_PARENT = '1';

var WEB_PORT = 3456;
var adminUrl = 'http://localhost:' + WEB_PORT + '/admin';

async function startIntegratedServer() {
  try {
    log('NW.js BG: Импорт серверного модуля...');
    
    // Импортируем сервер напрямую
    var serverModule = require('./src/server.js');
    var startBot = serverModule.startBot;
    
    log('NW.js BG: Запуск сервера напрямую...');
    
    // Запускаем сервер в том же процессе
    // autoOpenUi: false - не открывать окно автоматически (мы откроем сами)
    var result = await startBot({
      dataDir: __dirname,
      autoOpenUi: false
    });
    
    log('NW.js BG: Сервер успешно запущен на порту ' + WEB_PORT);
    
    // Открываем окно админки сразу, так как сервер уже запущен
    openAdminWindow();
    
    // Обработка завершения приложения
    process.on('SIGINT', function() {
      log('NW.js BG: Получен SIGINT, завершение...');
      nw.App.exit(0);
    });
    
    process.on('SIGTERM', function() {
      log('NW.js BG: Получен SIGTERM, завершение...');
      nw.App.exit(0);
    });
    
    // Обработка закрытия окна
    nw.App.on('close', function() {
      log('NW.js BG: Приложение закрывается...');
      process.exit(0);
    });
    
  } catch (error) {
    log('NW.js BG: КРИТИЧЕСКАЯ ОШИБКА запуска сервера: ' + error.message);
    log('NW.js BG: Stack trace: ' + error.stack);
    
    // Показать сообщение об ошибке пользователю
    try {
      nw.Window.open('data:text/html,<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;padding:40px;text-align:center;"><h2>❌ Ошибка запуска сервера</h2><p>' + 
        encodeURIComponent(error.message) + '</p><p>Проверьте лог файл: ' + encodeURIComponent(logFile) + '</p></body></html>', {
        width: 600,
        height: 400,
        frame: true,
        show_in_taskbar: true,
        position: 'center'
      });
    } catch (e) {
      // Не удалось открыть окно с ошибкой
    }
    
    // Завершаем процесс через 5 секунд
    setTimeout(function() {
      nw.App.exit(1);
    }, 5000);
  }
}

function openAdminWindow() {
  log('NW.js BG: Открываем админку: ' + adminUrl);
  
  try {
    // Открываем новое окно с admin интерфейсом
    nw.Window.open(adminUrl, {
      width: 1000,
      height: 850,
      frame: false,
      show_in_taskbar: true,
      resizable: false,
      position: 'center'
    }, function(win) {
      log('NW.js BG: Окно админки открыто');
      
      // Закрыть приложение при закрытии окна
      win.on('closed', function() {
        log('NW.js BG: Основное окно закрыто, завершение приложения...');
        nw.App.exit(0);
      });
    });
  } catch(e) {
    log('NW.js BG: ERROR - Не удалось открыть окно админки: ' + e.message);
  }
}

// Запускаем интегрированный сервер
startIntegratedServer();