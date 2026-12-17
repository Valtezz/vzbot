// Фоновый скрипт NW.js — запускает сервер и открывает окно админки
var fs = require('fs');
var path = require('path');

var logFile = path.join(__dirname, 'bg-script.log');
function log(msg) {
  var timestamp = new Date().toISOString();
  fs.appendFileSync(logFile, '[' + timestamp + '] ' + msg + '\n');
  console.log(msg);
}

log('NW.js BG: Старт фонового скрипта...');
log('NW.js BG: __dirname = ' + __dirname);
log('NW.js BG: process.cwd() = ' + process.cwd());
log('NW.js BG: process.execPath = ' + process.execPath);

var nw = require('nw.gui');
var spawn = require('child_process').spawn;

// Определяем путь к боту (относительно исполняемого файла)
var botDir = __dirname;
var botAppPath = path.join(botDir, 'BotApp.js');
var nodePath = 'node'; // Используем node.exe из PATH
var nodeModulesPath = path.join(botDir, 'node_modules');

log('NW.js BG: Директория бота: ' + botDir);
log('NW.js BG: Путь к BotApp.js: ' + botAppPath);
log('NW.js BG: Путь к Node.js: ' + nodePath);

// Проверяем существование файлов
if (!fs.existsSync(botAppPath)) {
  log('NW.js BG: ERROR - BotApp.js не найден: ' + botAppPath);
  process.exit(1);
}

if (!fs.existsSync(nodeModulesPath)) {
  log('NW.js BG: ERROR - node_modules не найден: ' + nodeModulesPath);
  process.exit(1);
}

log('NW.js BG: Все файлы найдены. Запуск BotApp.js...');

// Запускаем BotApp.js как дочерний процесс
var botProcess = spawn(nodePath, ['BotApp.js'], {
  cwd: botDir,
  env: Object.assign({}, process.env, { NWJS_PARENT: '1', NODE_PATH: nodeModulesPath }),
  stdio: ['pipe', 'pipe', 'pipe'],
  detached: false
});

botProcess.stdout.on('data', function(data) {
  var msg = '[BotApp] ' + data.toString().trim();
  log(msg);
});

botProcess.stderr.on('data', function(data) {
  var msg = '[BotApp ERROR] ' + data.toString().trim();
  log(msg);
});

botProcess.on('close', function(code) {
  log('NW.js BG: BotApp.js завершился с кодом ' + code);
  nw.App.exit();
});

botProcess.on('error', function(err) {
  log('NW.js BG: ERROR - Ошибка запуска BotApp.js: ' + err.message);
});

// Ждем пока сервер запустится
var WEB_PORT = 3456;
var adminUrl = 'http://localhost:' + WEB_PORT + '/admin';
var http = require('http');

log('NW.js BG: Ожидание сервера на порту ' + WEB_PORT + '...');

var attempts = 0;
var maxRetries = 30;

function checkServer() {
  attempts++;
  log('NW.js BG: Проверка сервера (попытка ' + attempts + '/' + maxRetries + ')...');
  
  var options = {
    hostname: 'localhost',
    port: WEB_PORT,
    path: '/admin',
    timeout: 2000
  };
  
  var req = http.get(options, function(res) {
    if (res.statusCode === 200) {
      log('NW.js BG: Сервер готов на порту ' + WEB_PORT);
      openAdminWindow();
    } else {
      retry();
    }
    req.destroy();
  }).on('error', function(err) {
    log('NW.js BG: Сервер еще не готов: ' + err.message);
    if (attempts >= maxRetries) {
      log('NW.js BG: ERROR - Сервер не запустился за 60 секунд');
    } else {
      retry();
    }
  });
}

function retry() {
  if (attempts < maxRetries) {
    setTimeout(checkServer, 2000);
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
    });
  } catch (err) {
    log('NW.js BG: ERROR - Ошибка открытия окна: ' + err.message);
  }
}

// Запускаем ожидание сервера
checkServer();

// Обработчик закрытия приложения
nw.App.on('exit', function() {
  log('NW.js BG: Закрытие приложения...');
  botProcess.kill('SIGTERM');
});
