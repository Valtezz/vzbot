// Фоновый скрипт NW.js — запускает сервер напрямую в том же процессе и открывает окно админки
var fs = require('fs');
var path = require('path');

// Ищем paths.js: в dev — ./src/paths.js, в собранном dist — ./paths.js
var pathsModule = null;
var pathsCandidates = [
  path.join(__dirname, 'src', 'paths.js'),
  path.join(__dirname, 'paths.js')
];
for (var pi = 0; pi < pathsCandidates.length; pi++) {
  if (fs.existsSync(pathsCandidates[pi])) {
    pathsModule = require(pathsCandidates[pi]);
    break;
  }
}

// Лог пишем в пользовательский каталог данных (в portable — %APPDATA%\VzBot\logs),
// а не рядом с read-only/распакованными ресурсами.
var logDir;
try {
  if (pathsModule && typeof pathsModule.getLogsDir === 'function') {
    logDir = pathsModule.getLogsDir();
  } else {
    var os = require('os');
    logDir = path.join(os.tmpdir(), 'VzBot', 'logs');
  }
} catch (e) {
  logDir = path.join(require('os').tmpdir(), 'VzBot', 'logs');
}
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}
var logFile = path.join(logDir, 'bg-script.log');

function log(msg) {
  var timestamp = new Date().toISOString();
  try {
    fs.appendFileSync(logFile, '[' + timestamp + '] ' + msg + '\n');
  } catch (e) { /* логирование не должно ломать запуск */ }
  console.log(msg);
}

log('NW.js BG: Старт фонового скрипта (интегрированный режим)...');
log('NW.js BG: __dirname = ' + __dirname);
log('NW.js BG: process.cwd() = ' + process.cwd());
log('NW.js BG: process.execPath = ' + process.execPath);

var nw = require('nw.gui');

// Устанавливаем переменную окружения, чтобы сервер знал, что запущен внутри NW.js
process.env.NWJS_PARENT = '1';

// Не задаём YTBOT_DATA_DIR: пути сами выберут dev-корень или portable %APPDATA%\VzBot.
// Также экспортируем путь к логам для renderer-скриптов (boot.js).
process.env.YTBOT_LOGS_DIR = logDir;

var WEB_PORT = 3456;
var adminUrl = 'http://localhost:' + WEB_PORT + '/admin';

async function startIntegratedServer() {
  try {
    log('NW.js BG: Импорт серверного модуля...');
    
    // Ищем server.js: в dev — ./src/server.js, в собранном dist — ./server.js
    var serverCandidates = [
      path.join(__dirname, 'src', 'server.js'),
      path.join(__dirname, 'server.js')
    ];
    var serverModule = null;
    for (var i = 0; i < serverCandidates.length; i++) {
      if (fs.existsSync(serverCandidates[i])) {
        log('NW.js BG: server.js найден: ' + serverCandidates[i]);
        serverModule = require(serverCandidates[i]);
        break;
      }
    }
    if (!serverModule) {
      throw new Error('server.js не найден (искали: ' + serverCandidates.join(', ') + ')');
    }
    var startBot = serverModule.startBot;
    
    log('NW.js BG: Запуск сервера напрямую...');
    
    // Запускаем сервер в том же процессе
    // autoOpenUi: false - не открывать окно автоматически
    // dataDir не передаём: portable-режим сам использует %APPDATA%\VzBot
    var result = await startBot({
      autoOpenUi: false
    });
    
    log('NW.js BG: Сервер успешно запущен на порту ' + WEB_PORT);
    
    // Главное окно (splash.html) само перейдёт на http://localhost:PORT/admin,
    // когда сервер начнёт отвечать, поэтому второе окно не открываем.
    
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