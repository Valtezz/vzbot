#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

console.log('🚀 Building VzBot application (simple method)...');

const distDir = path.join(__dirname, 'dist');
const buildDir = path.join(distDir, 'VzBot');
const nwSdkDir = path.join(__dirname, 'nwjs-sdk-v0.121.0-win-x64');
const srcAppDir = path.join(__dirname, 'src/app.nw');

// Очистка и создание директорий
console.log('📁 Preparing directories...');
if (fs.existsSync(distDir)) {
  fs.rmSync(distDir, { recursive: true, force: true });
}
fs.mkdirSync(buildDir, { recursive: true });

// Проверка наличия NW.js SDK
if (!fs.existsSync(nwSdkDir)) {
  console.error('❌ NW.js SDK not found. Please download it to nwjs-sdk-v0.121.0-win-x64/');
  console.log('📥 Download from: https://dl.nwjs.io/v0.121.0/nwjs-sdk-v0.121.0-win-x64.zip');
  process.exit(1);
}

// 1. Копируем NW.js SDK
console.log('📦 Copying NW.js SDK...');
copyDir(nwSdkDir, buildDir);

// 2. Копируем приложение в отдельную папку
console.log('📦 Copying application...');
const appDir = path.join(buildDir, 'app');
copyDir(srcAppDir, appDir);

// 3. Очищаем package.json от зависимостей
const packageJsonPath = path.join(appDir, 'package.json');
try {
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  // Удаляем dependencies для уменьшения размера
  const { dependencies, devDependencies, ...cleanPackage } = packageJson;
  fs.writeFileSync(packageJsonPath, JSON.stringify(cleanPackage, null, 2));
  console.log('   Cleaned package.json');
} catch (e) {
  console.warn('   Could not clean package.json:', e.message);
}

// 4. Переименовываем nw.exe в VzBot.exe
const nwExePath = path.join(buildDir, 'nw.exe');
const outputExePath = path.join(buildDir, 'VzBot.exe');
if (fs.existsSync(nwExePath)) {
  fs.copyFileSync(nwExePath, outputExePath);
  console.log('✅ Created VzBot.exe');
  
  // Удаляем исходный nw.exe
  try { fs.unlinkSync(nwExePath); } catch (e) {}
}

// 5. Создаем конфигурационный файл для запуска
const configPath = path.join(buildDir, 'config.json');
fs.writeFileSync(configPath, JSON.stringify({
  appPath: './app',
  dataDir: '%APPDATA%/VzBot',
  version: '2.2.0'
}, null, 2));

// 6. Создаем README
const readmePath = path.join(buildDir, 'README.txt');
fs.writeFileSync(readmePath, `
VzBot - Streaming Bot
=====================

Version: 2.2.0

HOW TO RUN:
1. Double-click VzBot.exe
2. First start may take 10-30 seconds
3. Application will create data in %APPDATA%\\VzBot\\

Files:
- VzBot.exe - Main application
- app/ - Application files
- *.dll - Required libraries
- config.json - Configuration

Source: https://github.com/Valtezz/vzbot
`);

// 7. Создаем простой bat файл для отладки
const debugBatPath = path.join(buildDir, 'debug.bat');
fs.writeFileSync(debugBatPath, `@echo off
echo VzBot Debug Launcher
echo ====================
echo.
echo App directory: %~dp0
echo.
echo Starting VzBot...
echo.
VzBot.exe
echo.
echo VzBot has exited.
pause
`);

console.log('\n✅ Build completed successfully!');
console.log(`📁 Output directory: ${buildDir}`);
console.log(`📁 Application: ${outputExePath}`);
console.log(`📁 App folder: ${appDir}`);

console.log('\n📦 Next steps:');
console.log('1. Test the application: cd dist/VzBot && VzBot.exe');
console.log('2. Create installer with Inno Setup or NSIS');
console.log('3. Distribute the entire "VzBot" folder');

// Вспомогательные функции
function copyDir(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  
  const entries = fs.readdirSync(src, { withFileTypes: true });
  
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    
    if (entry.isDirectory()) {
      // Пропускаем ненужные директории
      if (entry.name !== 'node_modules' && entry.name !== '.git' && 
          entry.name !== 'locales' && entry.name !== '__pycache__') {
        copyDir(srcPath, destPath);
      }
    } else {
      // Пропускаем ненужные файлы
      if (!entry.name.includes('.log') && 
          entry.name !== 'nwjc.exe' &&
          entry.name !== 'credits.html' &&
          entry.name !== 'start-nw.vbs') {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }
}