var gui = require('nw.gui');
var win = gui.Window.get();

// Создаём NW.js API
var nwApi = {
  Window: gui.Window,
  App: gui.App,
  Shell: gui.Shell,
  Clipboard: gui.Clipboard,
  minimize: function() {
    try {
      gui.Window.get().minimize();
      console.log('[bg-script] Window minimized');
    } catch(e) {
      console.error('[bg-script] minimize error:', e.message);
    }
  },
  close: function() {
    try {
      gui.Window.get().close(true);
      console.log('[bg-script] Window closed');
    } catch(e) {
      console.error('[bg-script] close error:', e.message);
    }
  }
};

// Отправляем API в iframe через postMessage
// win.window — это window объекта iframe
win.window.postMessage({ type: 'NW_API', data: nwApi }, '*');

console.log('[bg-script] NW.js API отправлен через postMessage');
console.log('[bg-script] win:', !!win);
