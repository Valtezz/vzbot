#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

async function build() {
  console.log('🚀 Building VzBot application...');
  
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
  
  // Копируем NW.js SDK
  console.log('📦 Copying NW.js SDK...');
  copyDir(nwSdkDir, buildDir);
  
  // Создаем архив .nw с помощью PowerShell Compress-Archive
  console.log('📦 Creating .nw archive...');
  const nwArchivePath = path.join(buildDir, 'app.nw');
  await createNwArchivePowerShell(srcAppDir, nwArchivePath);
  
  // Создаем единый EXE (переименовываем nw.exe)
  console.log('🔨 Creating single executable...');
  const nwExePath = path.join(buildDir, 'nw.exe');
  const outputExePath = path.join(buildDir, 'VzBot.exe');
  
  if (fs.existsSync(nwExePath)) {
    fs.copyFileSync(nwExePath, outputExePath);
    console.log(`✅ Created single executable: VzBot.exe`);
    
    // Опционально: удаляем исходный nw.exe
    try { fs.unlinkSync(nwExePath); } catch (e) {}
  } else {
    console.warn('⚠️ nw.exe not found, skipping single EXE creation');
  }
  
  // Копируем иконку
  const iconPath = path.join(srcAppDir, 'icon.ico');
  const destIconPath = path.join(buildDir, 'icon.ico');
  if (fs.existsSync(iconPath)) {
    fs.copyFileSync(iconPath, destIconPath);
  }
  
  // Копируем README
  console.log('📄 Creating README...');
  const readmePath = path.join(buildDir, 'README.txt');
  fs.writeFileSync(readmePath, `
VzBot - Streaming Bot
=====================

Version: 2.2.0

Application files:
- VzBot.exe - Main executable
- app.nw - Application package
- *.dll - Required libraries

Data directory: %APPDATA%\\VzBot\\
- src/db.json - Configuration and encrypted tokens
- encryption.key - Encryption key
- sounds/ - User uploaded sounds

To run: Double-click VzBot.exe

GitHub: https://github.com/Valtezz/vzbot

Troubleshooting:
1. If VzBot.exe doesn't start, make sure you have Visual C++ Redistributable installed
2. The first start may take 10-30 seconds as it initializes the backend
3. Check %APPDATA%\\VzBot\\ for logs and configuration
`);
  
  // Создаем простой bat файл для отладки
  const debugBatPath = path.join(buildDir, 'debug.bat');
  fs.writeFileSync(debugBatPath, `@echo off
echo Starting VzBot in debug mode...
echo App directory: %~dp0
echo.
VzBot.exe
pause
`);
  
  console.log('✅ Build completed successfully!');
  console.log(`📁 Output: ${buildDir}`);
  console.log(`📁 Single EXE: ${path.join(buildDir, 'VzBot.exe')}`);
  console.log('\n📦 Next steps:');
  console.log('1. Test the application by running VzBot.exe');
  console.log('2. Use Inno Setup or NSIS to create an installer');
  console.log('3. Distribute the entire "VzBot" folder');
}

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
      if (entry.name !== 'node_modules' && entry.name !== '.git' && entry.name !== 'locales') {
        copyDir(srcPath, destPath);
      }
    } else {
      // Пропускаем ненужные файлы
      if (!entry.name.includes('.log') && entry.name !== 'nwjc.exe') {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }
}

function createNwArchivePowerShell(srcDir, destFile) {
  try {
    // Создаем временную директорию с очищенными файлами
    const tempDir = path.join(__dirname, 'temp_nw_build');
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    fs.mkdirSync(tempDir, { recursive: true });
    
    // Копируем только необходимые файлы
    const files = getAllFiles(srcDir);
    
    // Читаем и очищаем package.json
    const packageJsonPath = path.join(srcDir, 'package.json');
    let cleanPackage = {};
    try {
      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
      // Удаляем зависимости для уменьшения размера
      const { dependencies, devDependencies, ...rest } = packageJson;
      cleanPackage = rest;
    } catch (e) {
      cleanPackage = { name: 'vzbot', main: 'dashboard.html' };
    }
    
    // Копируем файлы, игнорируя ненужные
    for (const file of files) {
      const relativePath = path.relative(srcDir, file);
      
      // Пропускаем ненужные файлы и директории
      if (relativePath.includes('node_modules') || 
          relativePath.includes('.git') ||
          relativePath.includes('start-nw.vbs') ||
          relativePath.includes('.log') ||
          relativePath === 'package.temp.json') {
        continue;
      }
      
      const destPath = path.join(tempDir, relativePath);
      const destDir = path.dirname(destPath);
      
      if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
      }
      
      fs.copyFileSync(file, destPath);
    }
    
    // Записываем очищенный package.json
    const tempPackagePath = path.join(tempDir, 'package.json');
    fs.writeFileSync(tempPackagePath, JSON.stringify(cleanPackage, null, 2));
    
    // Создаем .zip файл, затем переименовываем в .nw
    const zipFile = destFile + '.zip';
    
    // Используем PowerShell для создания ZIP
    console.log('   Creating ZIP archive with PowerShell...');
    const psCommand = `Compress-Archive -Path "${tempDir}\\*" -DestinationPath "${zipFile}" -CompressionLevel Optimal -Force`;
    
    try {
      execSync(`powershell -Command "${psCommand}"`, { stdio: 'pipe' });
      
      // Переименовываем .zip в .nw
      if (fs.existsSync(zipFile)) {
        fs.renameSync(zipFile, destFile);
      }
      
    } catch (error) {
      console.warn('⚠️ PowerShell failed, trying alternative method...');
      
      // Попробуем использовать Node.js модуль 'archiver'
      try {
        const archiver = require('archiver');
        const output = fs.createWriteStream(destFile);
        const archive = archiver('zip', { zlib: { level: 9 } });
        
        output.on('close', () => {
          console.log(`   Archive created: ${archive.pointer()} bytes`);
        });
        
        archive.on('error', (err) => {
          throw err;
        });
        
        archive.pipe(output);
        
        // Добавляем все файлы из tempDir
        const tempFiles = getAllFiles(tempDir);
        for (const file of tempFiles) {
          const relativePath = path.relative(tempDir, file);
          archive.file(file, { name: relativePath });
        }
        
        archive.finalize();
        
        // Ждем завершения
        return new Promise((resolve, reject) => {
          output.on('close', () => {
            fs.rmSync(tempDir, { recursive: true, force: true });
            if (fs.existsSync(destFile)) {
              const stats = fs.statSync(destFile);
              console.log(`   Archive created: ${(stats.size / 1024 / 1024).toFixed(2)} MB`);
            }
            resolve();
          });
          archive.on('error', reject);
        });
        
      } catch (archiverError) {
        console.warn('⚠️ Archiver failed, using simple copy...');
        
        // Последний вариант: копируем папку как есть
        // NW.js может читать и из папки
        const appDir = destFile.replace('.nw', '_app');
        copyDir(tempDir, appDir);
        
        // Обновляем destFile чтобы указать на папку
        destFile = appDir;
        console.log(`   Created folder instead: ${appDir}`);
      }
    }
    
    // Очищаем временную директорию
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    
    if (fs.existsSync(destFile)) {
      const stats = fs.statSync(destFile);
      if (stats.isDirectory()) {
        console.log(`   Directory created: ${destFile}`);
      } else {
        console.log(`   Archive created: ${(stats.size / 1024 / 1024).toFixed(2)} MB`);
      }
    } else {
      console.warn('⚠️ Archive file was not created');
    }
    
    return Promise.resolve();
    
  } catch (error) {
    return Promise.reject(error);
  }
}

function createZipFallback(srcDir, destFile) {
  // Простой метод: используем внешний zip если доступен
  try {
    // Проверяем наличие 7-Zip
    execSync('7z', { stdio: 'ignore' });
    
    const cmd = `7z a -tzip "${destFile}" "${srcDir}\\*" -mx=9`;
    execSync(cmd, { stdio: 'inherit' });
    
  } catch (e) {
    // Последняя попытка: используем простой копирование без архивации
    console.warn('⚠️ No compression tool found, creating directory instead of archive');
    
    // Создаем папку вместо архива
    const appDir = destFile.replace('.nw', '');
    copyDir(srcDir, appDir);
    
    // Переименовываем destFile чтобы указать, что это папка, не архив
    fs.renameSync(destFile, destFile + '.folder');
    console.warn(`   Created folder instead: ${appDir}`);
  }
}

function getAllFiles(dir) {
  const files = [];
  
  function scan(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      
      if (entry.isDirectory()) {
        // Пропускаем node_modules и .git
        if (entry.name !== 'node_modules' && entry.name !== '.git' && 
            !entry.name.includes('__pycache__')) {
          scan(fullPath);
        }
      } else {
        // Пропускаем временные файлы
        if (!entry.name.includes('.tmp') && !entry.name.includes('.log') &&
            entry.name !== 'package.temp.json') {
          files.push(fullPath);
        }
      }
    }
  }
  
  scan(dir);
  return files;
}

// Запуск сборки
build().catch(error => {
  console.error('❌ Build failed:', error);
  process.exit(1);
});