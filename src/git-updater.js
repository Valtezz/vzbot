const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { addLog } = require('./utils.js');
const { isPortableMode, getResourceDir } = require('./paths.js');
const { BUILTIN_SOUND_FILES } = require('./builtin-sounds.js');

// __dirname already available in CommonJS

const REPO_URL = 'https://github.com/Valtezz/vzbot.git';
const BRANCH = 'master';
const GITHUB_API = 'https://api.github.com/repos/Valtezz/vzbot';
const GITHUB_ZIP_URL = 'https://codeload.github.com/Valtezz/vzbot/zip/refs/heads/master';

// Получаем корень проекта (родительская директория src/)
const PROJECT_ROOT = path.resolve(__dirname, '..');

// Корень приложения: в dev это корень репозитория, в flat/portable сборке — папка с server.js
function getAppRoot() {
  return isPortableMode() ? getResourceDir() : PROJECT_ROOT;
}

function getLastUpdateFilePath() {
  return path.join(getAppRoot(), '.last_update');
}

// Необязательный токен для приватного репозитория/повышения лимита GitHub API
function getGitHubAuthHeaders() {
  const token = process.env.YTBOT_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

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

// Скачать файл по HTTPS (с поддержкой редиректов)
function downloadFile(url, dest, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      try { fs.rmSync(dest, { force: true }); } catch (e) {}
    };
    const file = fs.createWriteStream(dest);
    let request;

    const handleError = (err) => {
      try { file.destroy(); } catch (e) {}
      cleanup();
      reject(err);
    };

    try {
      request = https.get(
        url,
        {
          headers: {
            'User-Agent': 'VzBot-Updater',
            ...getGitHubAuthHeaders()
          }
        },
        (response) => {
          const status = response.statusCode || 0;

          if (status >= 300 && status < 400 && response.headers.location) {
            response.resume();
            try { file.close(); } catch (e) {}
            cleanup();
            if (redirectsLeft <= 0) {
              reject(new Error('Слишком много редиректов при загрузке'));
              return;
            }
            const nextUrl = new URL(response.headers.location, url).toString();
            downloadFile(nextUrl, dest, redirectsLeft - 1).then(resolve, reject);
            return;
          }

          if (status !== 200) {
            response.resume();
            try { file.close(); } catch (e) {}
            cleanup();
            reject(new Error(`Ошибка загрузки: ${status}`));
            return;
          }

          response.pipe(file);
          file.on('finish', () => {
            file.close(() => resolve());
          });
          file.on('error', handleError);
        }
      );
    } catch (e) {
      handleError(e);
      return;
    }

    request.on('error', handleError);
    request.setTimeout(60000, () => {
      request.destroy(new Error('Таймаут загрузки'));
    });
  });
}

// Распаковать ZIP архив
async function extractZip(zipPath, extractDir) {
  fs.mkdirSync(extractDir, { recursive: true });
  // Динамический импорт, чтобы не ломать сборку если модуль отсутствует
  try {
    const extract = require('extract-zip');
    await extract(path.resolve(zipPath), { dir: path.resolve(extractDir) });
  } catch (e) {
    // Fallback: используем системную утилиту на Windows
    if (process.platform === 'win32') {
      const { execSync } = require('child_process');
      execSync(
        `powershell -NoProfile -NonInteractive -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${extractDir}' -Force"`,
        { stdio: 'pipe' }
      );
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
        'Accept': 'application/vnd.github.v3+json',
        ...getGitHubAuthHeaders()
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) {
            const hint = res.statusCode === 404
              ? ' (репозиторий приватный или недоступен; сделайте его публичным или задайте YTBOT_GITHUB_TOKEN)'
              : '';
            addLog(`GitHub API ответил с кодом ${res.statusCode}: ${data}`, 'error');
            return resolve({ hasUpdate: false, error: `HTTP ${res.statusCode}${hint}` });
          }
          
          const commitInfo = JSON.parse(data);
          const remoteCommit = commitInfo.sha;
          const commitMessage = commitInfo.commit?.message || '';
          const commitDate = commitInfo.commit?.committer?.date || '';
          
          // Пытаемся получить локальный коммит из .last_update (или version.json)
          let localCommit = null;
          const lastUpdateFile = getLastUpdateFilePath();
          if (fs.existsSync(lastUpdateFile)) {
            localCommit = fs.readFileSync(lastUpdateFile, 'utf8').trim();
          } else {
            try {
              const versionFile = path.join(getAppRoot(), 'version.json');
              if (fs.existsSync(versionFile)) {
                const versionInfo = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
                localCommit = versionInfo.gitCommit || '';
              } else {
                localCommit = '';
              }
            } catch (e) {
              localCommit = '';
            }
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
    addLog('Проверка обновлений portable через GitHub API...', 'info');
    return checkForUpdatesGitHub();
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

function copyFileEnsureDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

/**
 * Список встроенных звуков из скачанных исходников (обновлённый whitelist).
 */
function getRemoteBuiltinSoundNames(sourceDir) {
  try {
    const builtinPath = path.join(sourceDir, 'src', 'builtin-sounds.js');
    if (fs.existsSync(builtinPath)) {
      const text = fs.readFileSync(builtinPath, 'utf8');
      const match = text.match(/BUILTIN_SOUND_FILES\s*=\s*\[([\s\S]*?)\]/);
      if (match) {
        const names = [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
        if (names.length > 0) return names;
      }
    }
  } catch (e) {
    // используем локальный список ниже
  }
  return BUILTIN_SOUND_FILES;
}

function copyDirOverlay(srcDir, destDir, shouldSkip) {
  let copied = 0;
  if (!fs.existsSync(srcDir)) return copied;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (shouldSkip && shouldSkip(entry, srcPath)) continue;
    if (entry.isDirectory()) {
      copied += copyDirOverlay(srcPath, destPath, shouldSkip);
    } else if (entry.isFile()) {
      copyFileEnsureDir(srcPath, destPath);
      copied++;
    }
  }
  return copied;
}

/**
 * Накладывает исходники из GitHub-архива на плоскую portable-сборку.
 * Возвращает { copied } — количество обновлённых файлов.
 * Пользовательские данные (db.json, encryption.key, sounds пользователя в APPDATA) не затрагиваются.
 */
function overlayPortableUpdate(sourceDir, appRoot) {
  if (!sourceDir || !fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
    throw new Error('Не удалось найти распакованную директорию обновления');
  }
  if (!appRoot || !fs.existsSync(appRoot)) {
    throw new Error('Не найдена директория приложения для обновления');
  }

  // Если в новой версии изменился набор зависимостей — без пересборки node_modules обновление сломает приложение
  const remotePkgPath = path.join(sourceDir, 'package.json');
  const appPkgPath = path.join(appRoot, 'package.json');
  if (fs.existsSync(remotePkgPath) && fs.existsSync(appPkgPath)) {
    try {
      const remotePkg = JSON.parse(fs.readFileSync(remotePkgPath, 'utf8'));
      const appPkg = JSON.parse(fs.readFileSync(appPkgPath, 'utf8'));
      const remoteDeps = Object.keys(remotePkg.dependencies || {}).sort();
      const appDeps = Object.keys(appPkg.dependencies || {}).sort();
      if (JSON.stringify(remoteDeps) !== JSON.stringify(appDeps)) {
        throw new Error(
          'Обновление требует новых зависимостей. Скачайте новую сборку VzBot-Portable.exe с GitHub.'
        );
      }
    } catch (e) {
      if (e.message.startsWith('Обновление требует')) throw e;
      // некритичная ошибка чтения package.json — продолжаем
    }
  }

  let copied = 0;

  // 1. Корневой bg-script.js
  const bgScriptSrc = path.join(sourceDir, 'bg-script.js');
  if (fs.existsSync(bgScriptSrc)) {
    copyFileEnsureDir(bgScriptSrc, path.join(appRoot, 'bg-script.js'));
    copied++;
  }

  // 2. Серверные модули src/*.js -> корень плоской сборки
  const srcJsDir = path.join(sourceDir, 'src');
  if (fs.existsSync(srcJsDir)) {
    for (const entry of fs.readdirSync(srcJsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
      if (entry.name === 'db-template.js') continue;
      copyFileEnsureDir(path.join(srcJsDir, entry.name), path.join(appRoot, entry.name));
      copied++;
    }
  }

  // 3. UI: src/app.nw/** -> корень сборки (package.json остаётся манифестом NW.js)
  const uiSrcDir = path.join(srcJsDir, 'app.nw');
  copied += copyDirOverlay(uiSrcDir, appRoot, (entry) => {
    if (entry.isFile()) {
      if (entry.name === 'package.json') return true;
      if (entry.name === 'package.temp.json') return true;
      if (entry.name === 'start-nw.vbs') return true;
      if (entry.name.endsWith('.log')) return true;
    }
    return false;
  });

  // 4. Праздничные PNG-иконки
  const iconsSrcDir = path.join(srcJsDir, 'icons');
  if (fs.existsSync(iconsSrcDir)) {
    for (const entry of fs.readdirSync(iconsSrcDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.png')) continue;
      copyFileEnsureDir(path.join(iconsSrcDir, entry.name), path.join(appRoot, 'icons', entry.name));
      copied++;
    }
  }

  // 5. Встроенные звуки по whitelist (пользовательские звуки лежат в %APPDATA%\VzBot\sounds)
  const remoteSoundNames = getRemoteBuiltinSoundNames(sourceDir);
  const soundsDestDir = path.join(appRoot, 'sounds');
  fs.mkdirSync(soundsDestDir, { recursive: true });
  for (const entry of fs.readdirSync(soundsDestDir, { withFileTypes: true })) {
    if (entry.isFile() && !remoteSoundNames.includes(entry.name)) {
      try {
        fs.rmSync(path.join(soundsDestDir, entry.name), { force: true });
      } catch (e) {
        // ignore
      }
    }
  }
  for (const soundName of remoteSoundNames) {
    const soundSrc = path.join(srcJsDir, 'sounds', soundName);
    if (!fs.existsSync(soundSrc)) continue;
    copyFileEnsureDir(soundSrc, path.join(soundsDestDir, soundName));
    copied++;
  }

  return { copied };
}

/**
 * Применить обновления для portable-сборки: скачать master.zip и наложить файлы на приложение.
 */
async function applyUpdatesPortable() {
  let tempDir = null;
  try {
    const updateInfo = await checkForUpdatesGitHub();
    if (updateInfo.error) {
      throw new Error(updateInfo.error);
    }
    if (!updateInfo.hasUpdate) {
      return {
        success: true,
        portable: true,
        message: 'Обновлений нет',
        requiresRestart: false
      };
    }

    const appRoot = getResourceDir();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vzbot-update-'));
    const zipPath = path.join(tempDir, 'master.zip');
    const extractDir = path.join(tempDir, 'extracted');

    addLog('⬇️ Скачивание архива с GitHub...', 'info');
    await downloadFile(GITHUB_ZIP_URL, zipPath);

    addLog('📂 Распаковка архива...', 'info');
    await extractZip(zipPath, extractDir);

    const extractedFolders = fs
      .readdirSync(extractDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory());
    if (extractedFolders.length === 0) {
      throw new Error('Не удалось найти распакованную директорию');
    }
    const sourceDir = path.join(extractDir, extractedFolders[0].name);

    addLog('📄 Копирование обновлённых файлов...', 'info');
    const { copied } = overlayPortableUpdate(sourceDir, appRoot);

    fs.writeFileSync(getLastUpdateFilePath(), updateInfo.remoteCommit, 'utf8');
    addLog(`✅ Portable-обновление применено (файлов: ${copied})`, 'success');

    return {
      success: true,
      portable: true,
      updatedFiles: copied,
      remoteCommit: updateInfo.remoteCommit,
      message: 'Обновление применено. Перезапустите приложение.',
      requiresRestart: true
    };
  } catch (e) {
    addLog(`Ошибка обновления portable: ${e.message}`, 'error');
    return { success: false, portable: true, message: `Ошибка: ${e.message}` };
  } finally {
    if (tempDir) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch (e) {
        // ignore
      }
    }
  }
}

/**
 * Применить обновления (автоматически выбирает метод)
 * @returns {Promise<object>} { success: boolean, message }
 */
async function applyUpdates() {
  if (isPortableMode()) {
    addLog('Применение обновлений portable через GitHub...', 'info');
    return await applyUpdatesPortable();
  }

  if (hasGit()) {
    addLog('Применение обновлений через Git...', 'info');
    return applyUpdatesGit();
  } else {
    addLog('Применение обновлений через GitHub...', 'info');
    return await applyUpdatesGitHub();
  }
}

module.exports = {
  getCurrentCommit,
  checkForUpdates,
  applyUpdates,
  overlayPortableUpdate
};
