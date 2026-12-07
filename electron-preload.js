const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Минимизация окна
  minimize: () => ipcRenderer.send('window-minimize'),
  // Закрытие окна
  close: () => ipcRenderer.send('window-close'),
  // Перемещение окна (drag)
  onWindowMove: (callback) => ipcRenderer.on('window-move', callback),
  // Получение статуса
  getStatus: () => ipcRenderer.invoke('get-status')
});
