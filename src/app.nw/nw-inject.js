// Этот скрипт выполняется в контексте страницы после загрузки DOM
// Он устанавливает window.nw с NW.js API и запускает сервер

var gui = require('nw.gui');
var fs = require('fs');
var path = require('path');
var spawn = require('child_process').spawn;

console.log('[nw-inject] Старт node-main скрипта...');
console.log('[nw-inject] __dirname =', __dirname);
console.log('[nw-inject] process.cwd() =', process.cwd());

// Устанавливаем window.nw с NW.js API
window.nw = {
  Window: gui.Window,
  App: gui.App,
  Shell: gui.Shell,
  Clipboard: gui.Clipboard,
  minimize: function() {
    try {
      gui.Window.get().minimize();
      console.log('[nw] Window minimized');
    } catch(e) {
      console.error('[nw] minimize error:', e.message);
    }
  },
  close: function() {
    try {
      gui.Window.get().close(true);
      console.log('[nw] Window closed');
    } catch(e) {
      console.error('[nw] close error:', e.message);
    }
  }
};

console.log('[nw-inject] window.nw установлен:', typeof window.nw);

// Запускаем BotApp.js если ещё не запущен
if (process.env.NWJS_PARENT !== '1') {
  console.log('[nw-inject] Запуск BotApp.js...');
  
  var botDir = __dirname;
  var botAppPath = path.join(botDir, 'BotApp.js');
  var nodePath = process.execPath;
  var nodeModulesPath = path.join(botDir, 'node_modules');
  
  // Проверяем существование файлов
  if (fs.existsSync(botAppPath) && fs.existsSync(nodeModulesPath)) {
    var botProcess = spawn(nodePath, ['BotApp.js'], {
      cwd: botDir,
      env: Object.assign({}, process.env, { NWJS_PARENT: '1', NODE_PATH: nodeModulesPath }),
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: false
    });
    
    botProcess.stdout.on('data', function(data) {
      console.log('[BotApp] ' + data.toString().trim());
    });
    
    botProcess.stderr.on('data', function(data) {
      console.error('[BotApp ERROR] ' + data.toString().trim());
    });
    
    botProcess.on('close', function(code) {
      console.log('[nw-inject] BotApp.js завершился с кодом ' + code);
      gui.App.exit();
    });
    
    botProcess.on('error', function(err) {
      console.error('[nw-inject] Ошибка запуска BotApp.js:', err.message);
    });
    
    console.log('[nw-inject] BotApp.js запущен');
  } else {
    console.error('[nw-inject] ERROR - Файлы не найдены');
  }
} else {
  console.log('[nw-inject] Запуск из NW.js — сервер уже запущен');
}
