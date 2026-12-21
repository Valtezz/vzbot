#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('🚀 Building VzBot (final version)...');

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

// 1. Копируем NW.js SDK (упрощённая версия - только нужные файлы)
console.log('📦 Copying NW.js SDK (essential files only)...');

const essentialFiles = [
  'nw.exe',
  'nw.dll',
  'nw_elf.dll',
  'node.dll',
  'libEGL.dll',
  'libGLESv2.dll',
  'ffmpeg.dll',
  'd3dcompiler_47.dll',
  'dxcompiler.dll',
  'dxil.dll',
  'vulkan-1.dll',
  'vk_swiftshader.dll',
  'vk_swiftshader_icd.json',
  'icudtl.dat',
  'nw_100_percent.pak',
  'nw_200_percent.pak',
  'resources.pak',
  'v8_context_snapshot.bin'
];

for (const file of essentialFiles) {
  const srcPath = path.join(nwSdkDir, file);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(buildDir, file));
    console.log(`   Copied: ${file}`);
  } else {
    console.log(`   Skipped (not found): ${file}`);
  }
}

// 2. Копируем папки локалей и swiftshader из NW.js SDK
console.log('📂 Copying locales and swiftshader directories...');
const sdkDirs = ['locales', 'swiftshader'];
for (const dir of sdkDirs) {
  const srcDir = path.join(nwSdkDir, dir);
  const destDir = path.join(buildDir, dir);
  if (fs.existsSync(srcDir)) {
    copyDir(srcDir, destDir);
    console.log(`   Copied: ${dir}/`);
  } else {
    console.log(`   Skipped (not found): ${dir}/`);
  }
}

// 3. Копируем приложение в корень (не в подпапку)
console.log('📦 Copying application to root...');
copyDir(srcAppDir, buildDir);

// 4. Копируем серверные файлы из src/
console.log('📦 Copying server files from src/...');
const srcDir = path.join(__dirname, 'src');
const srcFilesToCopy = [
  'centrifugo.js',
  'chat-processor.js',
  'commands.js',
  'crypto.js',
  'db.json',
  'git-updater.js',
  'holidayIcon.js',
  'obs.js',
  'paths.js',
  'routes.js',
  'server.js',
  'state.js',
  'storage.js',
  'twitch.js',
  'utils.js',
  'vkplay-api.js',
  'vkplay.js',
  'youtube.js'
];

for (const file of srcFilesToCopy) {
  const srcPath = path.join(srcDir, file);
  const destPath = path.join(buildDir, file);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, destPath);
    console.log(`   Copied: ${file}`);
  } else {
    console.log(`   Skipped (not found): ${file}`);
  }
}

// 5. Копируем папку sounds
console.log('📦 Copying sounds directory...');
const soundsSrcDir = path.join(srcDir, 'sounds');
const soundsDestDir = path.join(buildDir, 'sounds');
if (fs.existsSync(soundsSrcDir)) {
  copyDir(soundsSrcDir, soundsDestDir);
  console.log('   Copied: sounds/');
} else {
  console.log('   Skipped (not found): sounds/');
}

// 6. Убедимся, что package.json указывает на правильный файл
const packageJsonPath = path.join(buildDir, 'package.json');
if (fs.existsSync(packageJsonPath)) {
  try {
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    // Проверяем, что main указывает на существующий файл
    if (!packageJson.main) {
      packageJson.main = 'dashboard.html';
    }
    
    // Удаляем зависимости для уменьшения размера
    delete packageJson.dependencies;
    delete packageJson.devDependencies;
    
    fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));
    console.log('✅ package.json configured');
  } catch (e) {
    console.warn('⚠️ Could not parse package.json:', e.message);
  }
}

// 7. Проверяем наличие boot.js
const bootJsPath = path.join(buildDir, 'boot.js');
if (!fs.existsSync(bootJsPath)) {
  console.error('❌ boot.js not found in application!');
  
  // Создаём упрощённый boot.js
  const simpleBoot = `
// Simplified boot script
console.log('VzBot starting...');
if (typeof nw !== 'undefined' && nw.App && nw.App.dataPath) {
  console.log('Data path:', nw.App.dataPath);
  require('fs').mkdirSync(nw.App.dataPath, { recursive: true });
}
console.log('Ready!');
`;
  fs.writeFileSync(bootJsPath, simpleBoot);
  console.log('✅ Created simplified boot.js');
}

// 8. Создаём правильный VzBot.exe (переименовываем nw.exe)
console.log('🔨 Creating VzBot.exe...');
const nwExePath = path.join(buildDir, 'nw.exe');
const vzbotExePath = path.join(buildDir, 'VzBot.exe');

if (fs.existsSync(nwExePath)) {
  // Более надёжный метод: копируем и переименовываем
  fs.copyFileSync(nwExePath, vzbotExePath);
  console.log(`✅ Created VzBot.exe (${fs.statSync(vzbotExePath).size} bytes)`);
  
  // Удаляем исходный nw.exe
  try { fs.unlinkSync(nwExePath); } catch (e) {}
} else if (fs.existsSync(vzbotExePath)) {
  console.log('✅ VzBot.exe already exists');
} else {
  console.error('❌ Cannot create VzBot.exe - nw.exe not found!');
}

// 9. Создаём файлы для отладки
console.log('📄 Creating support files...');

// Launch script for debugging
const launchBat = `@echo off
echo VzBot Launcher
echo ================
echo.
echo Starting VzBot...
echo Using: %~nx0
echo Directory: %~dp0
echo.
echo Press any key to start...
pause >nul

REM Set data directory
set YTBOT_DATA_DIR=%~dp0

REM Launch the application
"%~dp0VzBot.exe"
echo.
echo VzBot has exited.
pause
`;

fs.writeFileSync(path.join(buildDir, 'Launch.bat'), launchBat);

// Simple README
const readme = `# VzBot - Streaming Bot Application

## Quick Start
1. Run "Launch.bat" (recommended for first time)
2. Or double-click "VzBot.exe"

## Data Location
- Configuration: %APPDATA%\\VzBot\\db.json
- Logs: %TEMP%\\vzbot_logs\\

## Troubleshooting
1. If application doesn't start, ensure Visual C++ Redistributable is installed
2. First startup may take 20-30 seconds
3. Press F12 to open developer tools and see logs

## Features
- YouTube chat integration
- Twitch chat support  
- VK Play Live integration
- OBS Studio control
- Custom sound commands
- Giveaway system

GitHub: https://github.com/Valtezz/vzbot
`;

fs.writeFileSync(path.join(buildDir, 'README.md'), readme);

console.log('\n✅ Build completed successfully!');
console.log(`📁 Output: ${buildDir}`);
console.log(`📁 Main executable: ${path.join(buildDir, 'VzBot.exe')}`);
console.log(`🗂️ Application files in: ${buildDir}`);

console.log('\n📦 Structure:');
const files = fs.readdirSync(buildDir);
files.forEach(file => {
  const filePath = path.join(buildDir, file);
  const stat = fs.statSync(filePath);
  console.log(`  ${stat.isDirectory() ? '📁' : '📄'} ${file}${stat.isDirectory() ? '' : ` (${Math.round(stat.size/1024)} KB)`}`);
});

console.log('\n🚀 Next steps:');
console.log('1. Run "Launch.bat" to test the application');
console.log('2. Check %APPDATA%\\VzBot\\ for configuration files');
console.log('3. Press F12 in the app to see debug console');

// Helper functions
function copyDir(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  
  const entries = fs.readdirSync(src, { withFileTypes: true });
  
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.git' && entry.name !== '__pycache__') {
        copyDir(srcPath, destPath);
      }
    } else {
      if (!entry.name.includes('.log') && 
          entry.name !== 'start-nw.vbs' &&
          entry.name !== 'package.temp.json') {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }
}