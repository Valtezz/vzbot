#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('🚀 Building VzBot (final version with dependencies)...');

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

// ========== 1. Копируем NW.js SDK (упрощённая версия) ==========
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

// ========== 2. Копируем папки локалей и swiftshader ==========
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

// ========== 3. Копируем основное приложение ==========
console.log('📦 Copying application to root...');
copyDir(srcAppDir, buildDir);

// ========== 4. Копируем серверные файлы из src/ ==========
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

// ========== 5. Копируем bg-script.js ==========
console.log('📦 Copying bg-script.js...');
const bgScriptPath = path.join(__dirname, 'bg-script.js');
const bgScriptDest = path.join(buildDir, 'bg-script.js');
if (fs.existsSync(bgScriptPath)) {
  fs.copyFileSync(bgScriptPath, bgScriptDest);
  console.log('   Copied: bg-script.js');
} else {
  console.error('❌ bg-script.js not found!');
}

// ========== 6. Копируем необходимые node_modules ==========
console.log('📦 Copying required node_modules...');
const requiredModules = [
  'express',
  'googleapis', 
  'obs-websocket-js',
  'open',
  'play-sound',
  'tmi.js',
  'youtube-chat',
  'ws',
  'tslib',
  'extract-zip'
];

const nodeModulesSrc = path.join(__dirname, 'node_modules');
const nodeModulesDest = path.join(buildDir, 'node_modules');

if (fs.existsSync(nodeModulesSrc)) {
  fs.mkdirSync(nodeModulesDest, { recursive: true });
  
  let copiedCount = 0;
  let skippedCount = 0;
  
  for (const module of requiredModules) {
    const srcPath = path.join(nodeModulesSrc, module);
    const destPath = path.join(nodeModulesDest, module);
    
    if (fs.existsSync(srcPath)) {
      // Для модулей с нативными зависимостями нужно быть осторожным
      if (module === 'play-sound') {
        // play-sound требует дополнительной проверки
        copyDir(srcPath, destPath);
        
        // Убедимся, что есть аудиоплеер
        const playerPath = path.join(destPath, 'vendor');
        if (!fs.existsSync(playerPath)) {
          fs.mkdirSync(playerPath, { recursive: true });
          console.log(`   Note: ${module} vendor folder created`);
        }
      } else {
        copyDir(srcPath, destPath);
      }
      console.log(`   Copied: ${module}`);
      copiedCount++;
    } else {
      console.warn(`   Warning: ${module} not found in node_modules`);
      skippedCount++;
    }
  }
  
  console.log(`   Result: ${copiedCount} modules copied, ${skippedCount} not found`);
  
  // Копируем package-lock.json если есть
  const packageLockSrc = path.join(__dirname, 'package-lock.json');
  const packageLockDest = path.join(nodeModulesDest, '..', 'package-lock.json');
  if (fs.existsSync(packageLockSrc)) {
    fs.copyFileSync(packageLockSrc, packageLockDest);
  }
} else {
  console.error('❌ node_modules directory not found! Run npm install first.');
}

// ========== 7. Копируем папку sounds ==========
console.log('📦 Copying sounds directory...');
const soundsSrcDir = path.join(srcDir, 'sounds');
const soundsDestDir = path.join(buildDir, 'sounds');
if (fs.existsSync(soundsSrcDir)) {
  copyDir(soundsSrcDir, soundsDestDir);
  console.log('   Copied: sounds/');
} else {
  console.log('   Skipped (not found): sounds/');
}

// ========== 8. Настраиваем package.json ==========
console.log('⚙️  Configuring package.json...');
const packageJsonPath = path.join(buildDir, 'package.json');
if (fs.existsSync(packageJsonPath)) {
  try {
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    
    // Важные настройки для NW.js
    packageJson.bgScript = "bg-script.js";
    packageJson.main = "dashboard.html";
    packageJson.nodejs = true;
    packageJson["node-remote"] = "<all_urls>";
    
    // Обновляем type для CommonJS
    packageJson.type = "commonjs";
    
    // Удаляем только devDependencies, оставляем dependencies
    delete packageJson.devDependencies;
    // Убедимся, что dependencies включает ws
    if (!packageJson.dependencies) {
      packageJson.dependencies = {};
    }
    if (!packageJson.dependencies.ws) {
      packageJson.dependencies.ws = "^8.13.0";
    }
    
    // Также добавляем bg-script в scripts для удобства
    if (!packageJson.scripts) {
      packageJson.scripts = {};
    }
    packageJson.scripts.start = "node bg-script.js";
    
    fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));
    console.log('✅ package.json configured for integrated server');
  } catch (e) {
    console.warn('⚠️ Could not parse package.json:', e.message);
  }
}

// ========== 9. Создаём VzBot.exe ==========
console.log('🔨 Creating VzBot.exe...');
const nwExePath = path.join(buildDir, 'nw.exe');
const vzbotExePath = path.join(buildDir, 'VzBot.exe');

if (fs.existsSync(nwExePath)) {
  // Копируем и переименовываем
  fs.copyFileSync(nwExePath, vzbotExePath);
  const sizeMB = (fs.statSync(vzbotExePath).size / (1024 * 1024)).toFixed(2);
  console.log(`✅ Created VzBot.exe (${sizeMB} MB)`);
  
  // Удаляем исходный nw.exe
  try { fs.unlinkSync(nwExePath); } catch (e) {}
} else if (fs.existsSync(vzbotExePath)) {
  console.log('✅ VzBot.exe already exists');
} else {
  console.error('❌ Cannot create VzBot.exe - nw.exe not found!');
}

// ========== 10. Создаём вспомогательные файлы ==========
console.log('📄 Creating support files...');

// Launch script for debugging
const launchBat = `@echo off
echo VzBot Launcher
echo ================
echo.
echo Starting VzBot Integrated Edition...
echo Using: %~nx0
echo Directory: %~dp0
echo.
echo This version runs the server and UI in the same process.
echo.
echo Press any key to start...
pause >nul

REM Set data directory to application folder
set YTBOT_DATA_DIR=%~dp0
set NWJS_PARENT=1

REM Launch the application
"%~dp0VzBot.exe"
echo.
echo VzBot has exited.
pause
`;

fs.writeFileSync(path.join(buildDir, 'Launch.bat'), launchBat);

// README для пользователей
const readme = `# VzBot - Streaming Bot Application (Integrated Edition)

## What's New
This version integrates the server directly into the NW.js process for better performance and reliability.

## Quick Start
1. Run "Launch.bat" (recommended for first time)
2. Or double-click "VzBot.exe"

## Data Location
- Configuration: %APPDATA%\\VzBot\\db.json
- Application data: Same folder as VzBot.exe (portable mode)

## Features
- Integrated server runs in same process as UI
- YouTube, Twitch, VK Play Live chat integration
- OBS Studio control and widgets
- Custom sound commands system
- Giveaway and loyalty system

## Troubleshooting
1. First startup may take 30 seconds
2. Press F12 to open developer tools
3. Check logs in %TEMP%\\vzbot_logs\\
4. Ensure Visual C++ Redistributable is installed

## Portable Mode
All data is stored in the application folder by default.
To reset settings, delete "db.json" in the app folder.

GitHub: https://github.com/Valtezz/vzbot
`;

fs.writeFileSync(path.join(buildDir, 'README.md'), readme);

// Version info file
const versionInfo = {
  version: "2.2.0",
  buildDate: new Date().toISOString(),
  architecture: "Integrated (Server + UI in one process)",
  features: ["YouTube Chat", "Twitch Chat", "VK Play Live", "OBS Control", "Portable Mode"]
};

fs.writeFileSync(
  path.join(buildDir, 'version.json'), 
  JSON.stringify(versionInfo, null, 2)
);

console.log('\n✅ Build completed successfully!');
console.log(`📁 Output: ${buildDir}`);
console.log(`📁 Executable: ${path.join(buildDir, 'VzBot.exe')}`);
console.log(`🗂️ Total size: ${getFolderSize(buildDir)}`);

console.log('\n📦 Application structure:');
printDirTree(buildDir, '', 2);

console.log('\n🚀 Next steps:');
console.log('1. Run "Launch.bat" to test the application');
console.log('2. Application runs in portable mode by default');
console.log('3. Press F12 to open developer console');

// ========== Вспомогательные функции ==========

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
          entry.name !== '__pycache__' && entry.name !== '.github' &&
          entry.name !== 'test' && entry.name !== 'tests') {
        copyDir(srcPath, destPath);
      }
    } else {
      // Пропускаем ненужные файлы
      if (!entry.name.includes('.log') && 
          entry.name !== 'start-nw.vbs' &&
          entry.name !== 'package.temp.json' &&
          !entry.name.startsWith('.') &&
          !entry.name.endsWith('.test.js') &&
          !entry.name.endsWith('.spec.js')) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }
}

function getFolderSize(dir) {
  let size = 0;
  
  function traverse(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      
      if (entry.isDirectory()) {
        traverse(fullPath);
      } else {
        try {
          const stat = fs.statSync(fullPath);
          size += stat.size;
        } catch (e) {
          // ignore
        }
      }
    }
  }
  
  try {
    traverse(dir);
  } catch (e) {
    // fallback
  }
  
  const sizeMB = size / (1024 * 1024);
  return `${sizeMB.toFixed(2)} MB`;
}

function printDirTree(dir, prefix = '', maxDepth = 3) {
  if (maxDepth <= 0) return;
  
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files = entries.filter(e => !e.isDirectory()).map(e => e.name);
    const dirs = entries.filter(e => e.isDirectory()).map(e => e.name);
    
    // Фильтруем скрытые и системные файлы/папки
    const visibleFiles = files.filter(f => !f.startsWith('.') && !f.endsWith('.log'));
    const visibleDirs = dirs.filter(d => !d.startsWith('.') && d !== 'node_modules');
    
    // Выводим файлы
    visibleFiles.forEach((file, index) => {
      const isLast = index === visibleFiles.length - 1 && visibleDirs.length === 0;
      const connector = isLast ? '└── ' : '├── ';
      const filePath = path.join(dir, file);
      
      try {
        const stat = fs.statSync(filePath);
        const sizeKB = Math.round(stat.size / 1024);
        console.log(`${prefix}${connector}${file} (${sizeKB} KB)`);
      } catch (e) {
        console.log(`${prefix}${connector}${file}`);
      }
    });
    
    // Выводим директории
    visibleDirs.forEach((dirName, index) => {
      const isLast = index === visibleDirs.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      const newPrefix = prefix + (isLast ? '    ' : '│   ');
      
      console.log(`${prefix}${connector}${dirName}/`);
      printDirTree(path.join(dir, dirName), newPrefix, maxDepth - 1);
    });
  } catch (e) {
    // ignore
  }
}