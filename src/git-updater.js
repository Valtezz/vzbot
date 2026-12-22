const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { addLog } = require('./utils.js');
const { isPortableMode } = require('./paths.js');

// __dirname already available in CommonJS

const REPO_URL = 'https://github.com/Valtezz/vzbot.git';
const BRANCH = 'master';
const GITHUB_API = 'https://api.github.com/repos/Valtezz/vzbot';
const GITHUB_ZIP_URL = 'https://github.com/Valtezz/vzbot/archive/refs/heads/master.zip';

// Получаем корень проекта (родительская директория src/)
const PROJECT_ROOT = path.resolve(__dirname, '..');

// Проверяем, доступен ли Git и есть ли репозиторий
function hasGit() {
  try {
    execSync('git --version', { cwd: PROJECT_ROOT, encoding: 'utf8', stdio: 'pipe' });
    const gitDir = path.join(PROJECT_ROOT, '.git');
    return fs.existsSync(gitDir);
  } catch (e) {
    return false;
  }
}

// Скачать файл по HTTPS
function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (response) => {
      if (response.statusCode !== 200) {
        reject(new Error(`Ошибка загрузки: ${response.statusCode}`));
        return;
      }
      response.pipe(file);
      file.on('finish', () => {
        file.close();
        resolve();
      });
    }).on('error', (err) => {
      fs.unlink(dest, () => {}); // удаляем частично загруженный файл
      reject(err);
    });
  });
}

// Распаковать ZIP архив
async function extractZip(zipPath, extractDir) {
  // Динамический импорт, чтобы не ломать сборку если модуль отсутствует
  try {
    const extract = require('extract-zip');
    await extract(zipPath, { dir: extractDir });
  } catch (e) {
    // Fallback: используем системную утилиту на Windows
    if (process.platform === 'win32') {
      const { execSync } = require('child_process');
      execSync(`powershell -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${extractDir}' -Force"`, { stdio: 'pipe' });
    } else {
      // Linux/Mac
      const { execSync } = require('child_process');
      execSync(`unzip -o "${zipPath}" -d "${extractDir}"`, { stdio: 'pipe' });
    }
  }
}

// Копировать директорию с исключением определённых шаблонов
function copyDirRecursive(src, dest, excludePatterns = []) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  
  const items = fs.readdirSync(src);
  for (const item of items) {
    const srcPath = path.join(src, item);
    const destPath = path.join(dest, item);
    
    // Проверяем исключения
    const shouldExclude = excludePatterns.some(pattern => {
      if (typeof pattern === 'string') {
        return item === pattern || srcPath.includes(pattern);
      }
      if (pattern instanceof RegExp) {
        return pattern.test(item) || pattern.test(srcPath);
      }
      return false;
    });
    
    if (shouldExclude) {
      continue;
    }
    
    const stat = fs.statSync(srcPath);
    if (stat.isDirectory()) {
      copyDirRecursive(srcPath, destPath, excludePatterns);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Получить текущий коммит (SHA)
 */
function getCurrentCommit() {
  try {
    return execSync('git rev-parse HEAD', { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
  } catch (e) {
    addLog('Не удалось получить текущий коммит', 'warn');
    return null;
  }
}

/**
 * Проверить обновления через Git (если доступен)
 */
function checkForUpdatesGit() {
  try {
    // Проверяем доступность git
    execSync('git --version', { cwd: PROJECT_ROOT, encoding: 'utf8', stdio: 'pipe' });
    // Проверяем наличие remote origin, если нет — добавляем
    try {
      execSync('git remote get-url origin', { cwd: PROJECT_ROOT, encoding: 'utf8', stdio: 'pipe' });
    } catch (e) {
      addLog('Remote origin не настроен, добавляем...', 'info');
      execSync(`git remote add origin ${REPO_URL}`, { cwd: PROJECT_ROOT, encoding: 'utf8', stdio: 'pipe' });
    }
    // Fetch обновлений без merge
    execSync('git fetch origin', { cwd: PROJECT_ROOT, encoding: 'utf8', stdio: 'pipe' });
    
    // Получаем SHA удалённой ветки
    const remoteCommit = execSync(`git rev-parse origin/${BRANCH}`, { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
    const localCommit = execSync('git rev-parse HEAD', { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
    
    if (localCommit === remoteCommit) {
      return { hasUpdate: false, localCommit, remoteCommit, message: 'Обновлений нет' };
    }

    // Получаем сообщение последнего коммита
    const commitMessage = execSync(`git log -1 --format=%s origin/${BRANCH}`, { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
    
    return {
      hasUpdate: true,
      localCommit,
      remoteCommit,
      message: commitMessage,
      remoteDate: execSync(`git log -1 --format=%ci origin/${BRANCH}`, { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim()
    };
  } catch (e) {
    addLog(`Ошибка проверки обновлений через Git: ${e.message}`, 'error');
    return { hasUpdate: false, error: e.message };
  }
}

/**
 * Проверить обновления через GitHub API (без Git)
 */
function checkForUpdatesGitHub() {
  return new Promise((resolve) => {
    const options = {
      hostname: 'api.github.com',
      path: '/repos/Valtezz/vzbot/commits/master',
      method: 'GET',
      headers: {
        'User-Agent': 'VzBot-Updater',
        'Accept': 'application/vnd.github.v3+json'
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) {
            addLog(`GitHub API ответил с кодом ${res.statusCode}: ${data}`, 'error');
            return resolve({ hasUpdate: false, error: `HTTP ${res.statusCode}` });
          }
          
          const commitInfo = JSON.parse(data);
          const remoteCommit = commitInfo.sha;
          const commitMessage = commitInfo.commit?.message || '';
          const commitDate = commitInfo.commit?.committer?.date || '';
          
          // Пытаемся получить локальный коммит из файла .last_update или версии
          let localCommit = null;
          const lastUpdateFile = path.join(PROJECT_ROOT, '.last_update');
          if (fs.existsSync(lastUpdateFile)) {
            localCommit = fs.readFileSync(lastUpdateFile, 'utf8').trim();
          } else {
            // Если файла нет, считаем что нужно обновление
            localCommit = '';
          }
          
          if (localCommit === remoteCommit) {
            resolve({ hasUpdate: false, localCommit, remoteCommit, message: 'Обновлений нет' });
          } else {
            resolve({
              hasUpdate: true,
              localCommit,
              remoteCommit,
              message: commitMessage,
              remoteDate: commitDate
            });
          }
        } catch (e) {
          addLog(`Ошибка парсинга GitHub API: ${e.message}`, 'error');
          resolve({ hasUpdate: false, error: e.message });
        }
      });
    });
    
    req.on('error', (e) => {
      addLog(`Ошибка запроса к GitHub: ${e.message}`, 'error');
      resolve({ hasUpdate: false, error: e.message });
    });
    
    req.end();
  });
}

/**
 * Проверить наличие обновлений на удалённом репозитории
 * @returns {Promise<object>} { hasUpdate: boolean, localCommit, remoteCommit, message }
 */
function checkForUpdates() {
  if (isPortableMode()) {
    const message = 'Портативная версия: автообновление отключено. Скачайте новый VzBot-Portable.exe с GitHub.';
    addLog(message, 'info');
    return Promise.resolve({
      hasUpdate: false,
      portable: true,
      disabled: true,
      message
    });
  }

  if (hasGit()) {
    addLog('Проверка обновлений через Git...', 'info');
    // Оборачиваем синхронный результат в промис для единообразия
    return Promise.resolve(checkForUpdatesGit());
  } else {
    addLog('Проверка обновлений через GitHub API...', 'info');
    return checkForUpdatesGitHub();
  }
}

/**
 * Применить обновления через Git (если доступен)
 * @returns {object} { success: boolean, message }
 */
function applyUpdatesGit() {
  try {
    const repoDir = PROJECT_ROOT;
    
    // 1. Сохраняем db.json (не должен быть в Git)
    addLog('💾 Сохранение db.json перед обновлением...', 'info');
    const dbPath = path.join(repoDir, 'src', 'db.json');
    let dbBackup = null;
    if (fs.existsSync(dbPath)) {
      dbBackup = fs.readFileSync(dbPath, 'utf8');
    }
    
    // 2. Сохраняем sounds/ (пользовательские звуки)
    addLog('💾 Сохранение пользовательских звуков...', 'info');
    const soundsDir = path.join(repoDir, 'src', 'sounds');
    let soundsBackup = null;
    if (fs.existsSync(soundsDir)) {
      soundsBackup = {};
      const files = fs.readdirSync(soundsDir);
      for (const file of files) {
        const filePath = path.join(soundsDir, file);
        if (fs.statSync(filePath).isFile()) {
          soundsBackup[file] = fs.readFileSync(filePath);
        }
      }
    }
    
    // 3. Сохраняем encryption.key
    addLog('💾 Сохранение ключа шифрования...', 'info');
    const keyPath = path.join(repoDir, 'encryption.key');
    let keyBackup = null;
    if (fs.existsSync(keyPath)) {
      keyBackup = fs.readFileSync(keyPath, 'utf8');
    }
    
    // 4. Выполняем git pull
    addLog('⬇️ Загрузка обновлений из Git...', 'info');
    execSync(`git pull origin ${BRANCH}`, { cwd: repoDir, encoding: 'utf8', stdio: 'pipe' });
    
    // 5. Восстанавливаем db.json
    if (dbBackup) {
      fs.writeFileSync(dbPath, dbBackup, 'utf8');
      addLog('✓ db.json восстановлен', 'success');
    }
    
    // 6. Восстанавливаем sounds/
    if (soundsBackup) {
      if (!fs.existsSync(soundsDir)) {
        fs.mkdirSync(soundsDir, { recursive: true });
      }
      for (const [file, content] of Object.entries(soundsBackup)) {
        fs.writeFileSync(path.join(soundsDir, file), content);
      }
      addLog('✓ Пользовательские звуки восстановлены', 'success');
    }
    
    // 7. Восстанавливаем encryption.key
    if (keyBackup) {
      fs.writeFileSync(keyPath, keyBackup, 'utf8');
      addLog('✓ Ключ шифрования восстановлен', 'success');
    }
    
    addLog('✅ Обновления применены успешно!', 'success');
    
    return {
      success: true,
      message: 'Обновление выполнено. Перезапустите сервер.',
      requiresRestart: true
    };
  } catch (e) {
    addLog(`Ошибка обновления: ${e.message}`, 'error');
    return { success: false, message: `Ошибка: ${e.message}` };
  }
}

/**
 * Применить обновления через GitHub (скачивание архива)
 * @returns {Promise<object>} { success: boolean, message }
 */
async function applyUpdatesGitHub() {
  try {
    const repoDir = PROJECT_ROOT;
    
    // 1. Сохраняем db.json, sounds/, encryption.key (как в Git версии)
    addLog('💾 Сохранение db.json перед обновлением...', 'info');
    const dbPath = path.join(repoDir, 'src', 'db.json');
    let dbBackup = null;
    if (fs.existsSync(dbPath)) {
      dbBackup = fs.readFileSync(dbPath, 'utf8');
    }
    
    addLog('💾 Сохранение пользовательских звуков...', 'info');
    const soundsDir = path.join(repoDir, 'src', 'sounds');
    let soundsBackup = null;
    if (fs.existsSync(soundsDir)) {
      soundsBackup = {};
      const files = fs.readdirSync(soundsDir);
      for (const file of files) {
        const filePath = path.join(soundsDir, file);
        if (fs.statSync(filePath).isFile()) {
          soundsBackup[file] = fs.readFileSync(filePath);
        }
      }
    }
    
    addLog('💾 Сохранение ключа шифрования...', 'info');
    const keyPath = path.join(repoDir, 'encryption.key');
    let keyBackup = null;
    if (fs.existsSync(keyPath)) {
      keyBackup = fs.readFileSync(keyPath, 'utf8');
    }
    
    // 2. Создаём временную директорию
    const tempDir = path.join(repoDir, '.update_temp');
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    fs.mkdirSync(tempDir, { recursive: true });
    
    const zipPath = path.join(tempDir, 'master.zip');
    const extractDir = path.join(tempDir, 'extracted');
    
    // 3. Скачиваем архив с GitHub
    addLog('⬇️ Скачивание архива с GitHub...', 'info');
    await downloadFile(GITHUB_ZIP_URL, zipPath);
    
    // 4. Распаковываем
    addLog('📂 Распаковка архива...', 'info');
    await extractZip(zipPath, extractDir);
    
    // 5. Определяем распакованную папку (обычно vzbot-master)
    const extractedFolders = fs.readdirSync(extractDir);
    const sourceDir = path.join(extractDir, extractedFolders[0]);
    if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
      throw new Error('Не удалось найти распакованную директорию');
    }
    
    // 6. Копируем файлы, исключая лишнее
    addLog('📄 Копирование обновлённых файлов...', 'info');
    const excludePatterns = [
      '.git',
      '.github',
      'node_modules',
      'dist',
      'test',
      'test_simple_app',
      'nwjs-sdk-v0.121.0-win-x64',
      'bg-script-old.js',
      'bg-script-old.log',
      '.update_temp',
      'db.json',
      'encryption.key',
      'sounds', // папку sounds не копируем, оставляем пользовательскую
      'package.json',
      'package-lock.json',
      'Launch.bat',
      'README.md',
      'version.json',
      'VzBot.exe'
    ];
    
    copyDirRecursive(sourceDir, repoDir, excludePatterns);
    
    // 7. Восстанавливаем пользовательские данные
    if (dbBackup) {
      fs.writeFileSync(dbPath, dbBackup, 'utf8');
      addLog('✓ db.json восстановлен', 'success');
    }
    
    if (soundsBackup) {
      if (!fs.existsSync(soundsDir)) {
        fs.mkdirSync(soundsDir, { recursive: true });
      }
      for (const [file, content] of Object.entries(soundsBackup)) {
        fs.writeFileSync(path.join(soundsDir, file), content);
      }
      addLog('✓ Пользовательские звуки восстановлены', 'success');
    }
    
    if (keyBackup) {
      fs.writeFileSync(keyPath, keyBackup, 'utf8');
      addLog('✓ Ключ шифрования восстановлен', 'success');
    }
    
    // 8. Сохраняем хеш последнего обновления (получаем из GitHub API)
    addLog('📝 Сохранение информации о версии...', 'info');
    const lastUpdateFile = path.join(repoDir, '.last_update');
    try {
      const updateInfo = await checkForUpdatesGitHub();
      if (updateInfo.remoteCommit) {
        fs.writeFileSync(lastUpdateFile, updateInfo.remoteCommit, 'utf8');
      }
    } catch (e) {
      // не критично
    }
    
    // 9. Очищаем временную директорию
    fs.rmSync(tempDir, { recursive: true, force: true });
    
    addLog('✅ Обновления применены успешно (через GitHub)!', 'success');
    
    return {
      success: true,
      message: 'Обновление выполнено. Перезапустите сервер.',
      requiresRestart: true
    };
  } catch (e) {
    addLog(`Ошибка обновления через GitHub: ${e.message}`, 'error');
    return { success: false, message: `Ошибка: ${e.message}` };
  }
}

/**
 * Применить обновления (автоматически выбирает метод)
 * @returns {Promise<object>} { success: boolean, message }
 */
async function applyUpdates() {
  if (isPortableMode()) {
    const message = 'Автообновление недоступно в портативной версии. Скачайте новый VzBot-Portable.exe с GitHub.';
    addLog(message, 'warn');
    return {
      success: false,
      portable: true,
      disabled: true,
      message
    };
  }

  if (hasGit()) {
    addLog('Применение обновлений через Git...', 'info');
    return applyUpdatesGit();
  } else {
    addLog('Применение обновлений через GitHub...', 'info');
    return await applyUpdatesGitHub();
  }
}

module.exports = { getCurrentCommit, checkForUpdates, applyUpdates };
