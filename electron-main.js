const { app, BrowserWindow } = require('electron');
const path = require('path');
const isDev = process.env.ELECTRON_DEV === '1';

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 850,
    minWidth: 1000,
    minHeight: 850,
    frame: false, // безрамочное окно
    transparent: false,
    backgroundColor: '#1a1d26',
    icon: path.join(__dirname, 'src', 'app.nw', 'icon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'electron-preload.js')
    }
  });

  // Загружаем URL с Node.js сервера
  mainWindow.loadURL('http://localhost:3456/admin');

  // В режиме разработки открываем DevTools
  if (isDev) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
