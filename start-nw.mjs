import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import http from 'http';

const WEB_PORT = 3456;
const adminUrl = `http://localhost:${WEB_PORT}/admin`;

// Создаём NW.js manifest
const nwAppDir = path.join(process.cwd(), 'nwjs-app');
const htmlPath = path.join(nwAppDir, 'index.html');
const html = `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><title>Vz_Bot</title></head>
<body>
<iframe src="${adminUrl}" style="width:100%;height:100%;border:none;"></iframe>
</body>
</html>`;
fs.writeFileSync(htmlPath, html);

// Ждём пока сервер начнёт отвечать
const waitServer = () => {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(), 5000);
    http.get({ hostname: 'localhost', port: WEB_PORT, path: '/admin' }, (res) => {
      clearTimeout(timeout);
      resolve();
      req.destroy();
    }).on('error', () => {});
  });
};

waitServer().then(() => {
  console.log('Сервер готов, запускаем NW.js...');
  
  const nwPath = path.join(process.cwd(), 'nwjs-sdk-v0.121.0-win-x64', 'nw.exe');
  
  if (!fs.existsSync(nwPath)) {
    console.error('NW.js не найден:', nwPath);
    process.exit(1);
  }
  
  // Запускаем NW.js напрямую
  const nwProcess = spawn(nwPath, [nwAppDir], {
    detached: false,
    stdio: 'inherit'
  });
  
  nwProcess.on('error', (err) => {
    console.error('Ошибка NW.js:', err.message);
  });
  
  nwProcess.on('exit', (code) => {
    console.log('NW.js завершился с кодом:', code);
    process.exit(code);
  });
});
