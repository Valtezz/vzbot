// Этот скрипт выполняется в контексте страницы после загрузки DOM
// Он устанавливает window.nw с NW.js API

var gui = require('nw.gui');

console.log('[nw-inject] Старт скрипта...');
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

// Сервер запускается через bg-script.js в основном процессе
if (process.env.NWJS_PARENT === '1') {
  console.log('[nw-inject] Сервер должен быть запущен через bg-script.js');
} else {
  console.log('[nw-inject] Не в NW.js окружении (standalone режим)');
}