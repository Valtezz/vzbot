var gui = require('nw.gui');

// Этот скрипт выполняется в контексте страницы после загрузки DOM
// Он устанавливает window.nw с NW.js API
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
