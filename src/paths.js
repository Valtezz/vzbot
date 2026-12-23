const path = require('path');
const fs = require('fs');
const os = require('os');

/**
 * Определяет, запущен ли код из dev-дерева (<root>/src/*.js).
 * В плоской сборке (dist/VzBot или распакованный portable exe) файлы лежат рядом в корне приложения.
 */
function isDevLayout() {
  return path.basename(__dirname).toLowerCase() === 'src'
    && fs.existsSync(path.join(__dirname, 'server.js'));
}

/**
 * Портативный режим: приложение распаковано из одного exe и не является dev-деревом.
 * YTBOT_PORTABLE=0/1 позволяет принудительно переопределить режим (используется в тестах).
 */
function isPortableMode() {
  if (process.env.YTBOT_PORTABLE === '1') return true;
  if (process.env.YTBOT_PORTABLE === '0') return false;
  return !isDevLayout();
}

/** Каталог с ресурсами приложения (там, где лежат server.js, paths.js, sounds/ и т.д.) */
function getResourceDir() {
  return __dirname;
}

/** Каталог файлов интерфейса: src/app.nw в dev или корень плоской сборки */
function getUiDir() {
  const nested = path.join(__dirname, 'app.nw');
  return fs.existsSync(nested) ? nested : __dirname;
}

/** Постоянный пользовательский каталог данных для portable-режима */
function getDefaultUserDataDir() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'VzBot');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'VzBot');
  }
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'VzBot');
}

/**
 * Определяет директорию для данных приложения.
 * В порядке приоритета:
 * 1. YTBOT_DATA_DIR (переменная окружения)
 * 2. Тестовый режим
 * 3. Portable/dist-режим — постоянный пользовательский каталог (%APPDATA%\\VzBot)
 * 4. Dev-режим — корень репозитория (рядом с src/)
 */
function getDataDir() {
  // Переменная окружения (самый высокий приоритет)
  if (process.env.YTBOT_DATA_DIR) {
    return process.env.YTBOT_DATA_DIR;
  }

  // Для тестов
  if (process.env.NODE_TEST_CONTEXT) {
    return process.env.NWJS_TEST_DIR || process.cwd();
  }

  // Портативная сборка — данные только в постоянном пользовательском каталоге
  if (isPortableMode()) {
    return getDefaultUserDataDir();
  }

  // Dev-режим: paths.js лежит в <root>/src
  if (isDevLayout()) {
    return path.dirname(__dirname);
  }

  return getDefaultUserDataDir();
}

/**
 * Возвращает путь к db.json.
 * В dev — <dataDir>/src/db.json, в portable — <dataDir>/db.json.
 */
function getDbPath() {
  const dataDir = getDataDir();
  if (isDevLayout() && !isPortableMode()) {
    return path.join(dataDir, 'src', 'db.json');
  }
  return path.join(dataDir, 'db.json');
}

/**
 * Возвращает путь к encryption.key
 */
function getKeyPath() {
  return path.join(getDataDir(), 'encryption.key');
}

/**
 * Возвращает путь к директории логов
 */
function getLogsDir() {
  const logsDir = path.join(getDataDir(), 'logs');
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }
  return logsDir;
}

/**
 * Возвращает путь к директории sounds/ с пользовательскими и встроенными звуками.
 * В dev — <dataDir>/src/sounds (совпадает с ресурсной папкой),
 * в portable — <dataDir>/sounds (копии встроенных звуков сидируются при запуске).
 */
function getSoundsDir() {
  const dataDir = getDataDir();
  const soundsDir = (isDevLayout() && !isPortableMode())
    ? path.join(dataDir, 'src', 'sounds')
    : path.join(dataDir, 'sounds');
  if (!fs.existsSync(soundsDir)) {
    fs.mkdirSync(soundsDir, { recursive: true });
  }
  return soundsDir;
}

/** Директория встроенных звуков в ресурсах приложения */
function getBuiltinSoundsDir() {
  return path.join(getResourceDir(), 'sounds');
}

/**
 * Возвращает путь к звуковому файлу
 */
function getSoundPath(filename) {
  return path.join(getSoundsDir(), filename);
}

/**
 * Нормализует путь к файлу (убирает лишние слеши, кавычки), сохраняя UNC-префикс.
 * Нужен для путей звуков, которые могут лежать в любой папке компьютера.
 */
function normalizeFilePath(input) {
  if (input == null) return input;
  let value = String(input).trim();
  if (!value) return value;
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  if (!value) return value;
  const isUnc = /^[\\/]{2}/.test(value);
  let rest = isUnc ? value.slice(2) : value;
  rest = rest.replace(/[\\/]+/g, path.sep);
  const normalized = path.normalize((isUnc ? (path.sep === '\\' ? '\\\\' : '//') : '') + rest);
  return normalized;
}

/**
 * Путь к шаблону чистой БД (db.default.json), поставляемому в сборке
 */
function getTemplateDbPath() {
  if (process.env.YTBOT_DB_TEMPLATE) {
    return process.env.YTBOT_DB_TEMPLATE;
  }
  return path.join(getResourceDir(), 'db.default.json');
}

/**
 * Копирует встроенные звуки из ресурсов в пользовательскую папку sounds/.
 * Существующие файлы пользователя не перезаписываются.
 */
function seedBuiltinSounds() {
  const builtinDir = getBuiltinSoundsDir();
  if (!fs.existsSync(builtinDir)) return 0;

  const targetDir = getSoundsDir();
  const normalize = (p) => {
    const resolved = path.resolve(p);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };

  if (normalize(builtinDir) === normalize(targetDir)) return 0;

  let copied = 0;
  for (const entry of fs.readdirSync(builtinDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const src = path.join(builtinDir, entry.name);
    const dest = path.join(targetDir, entry.name);
    if (!fs.existsSync(dest)) {
      try {
        fs.copyFileSync(src, dest);
        copied++;
      } catch (e) {
        console.warn(`Не удалось скопировать звук ${entry.name}: ${e.message}`);
      }
    }
  }
  return copied;
}

/**
 * Создаёт все необходимые директории данных
 */
function ensureDataDirs() {
  const dataDir = getDataDir();
  const dirs = [dataDir, getSoundsDir(), getLogsDir()];
  if (isDevLayout() && !isPortableMode()) {
    // В dev базовый каталог src уже существует; новые подпапки создаются по необходимости
  }

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

module.exports = {
  isDevLayout,
  isPortableMode,
  getResourceDir,
  getUiDir,
  getDefaultUserDataDir,
  getDataDir,
  getDbPath,
  getKeyPath,
  getLogsDir,
  getSoundsDir,
  getBuiltinSoundsDir,
  getSoundPath,
  normalizeFilePath,
  getTemplateDbPath,
  seedBuiltinSounds,
  ensureDataDirs
};
