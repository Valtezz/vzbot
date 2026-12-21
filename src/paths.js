const path = require('path');
const fs = require('fs');

/**
 * Определяет директорию для данных приложения.
 * В порядке приоритета:
 * 1. YTBOT_DATA_DIR (переменная окружения)
 * 2. nw.App.dataPath (если запущено в NW.js)
 * 3. process.cwd() (текущая рабочая директория)
 */
function getDataDir() {
  // Переменная окружения (самый высокий приоритет)
  if (process.env.YTBOT_DATA_DIR) {
    return process.env.YTBOT_DATA_DIR;
  }
  
  // NW.js окружение
  if (typeof nw !== 'undefined' && nw.App && nw.App.dataPath) {
    return nw.App.dataPath;
  }
  
  // Для тестов
  if (process.env.NODE_TEST_CONTEXT) {
    return process.env.NWJS_TEST_DIR || process.cwd();
  }
  
  // По умолчанию - директория проекта (рядом с src/)
  return process.cwd();
}

/**
 * Возвращает путь к db.json
 */
function getDbPath() {
  return path.join(getDataDir(), 'src', 'db.json');
}

/**
 * Возвращает путь к encryption.key
 */
function getKeyPath() {
  return path.join(getDataDir(), 'encryption.key');
}

/**
 * Возвращает путь к директории sounds/
 */
function getSoundsDir() {
  const soundsDir = path.join(getDataDir(), 'sounds');
  // Создаём директорию, если не существует
  if (!fs.existsSync(soundsDir)) {
    fs.mkdirSync(soundsDir, { recursive: true });
  }
  return soundsDir;
}

/**
 * Возвращает путь к звуковому файлу
 */
function getSoundPath(filename) {
  return path.join(getSoundsDir(), filename);
}

/**
 * Создаёт все необходимые директории данных
 */
function ensureDataDirs() {
  const dataDir = getDataDir();
  const dirs = [
    path.join(dataDir, 'src'),
    path.join(dataDir, 'sounds')
  ];
  
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

module.exports = { getDataDir, getDbPath, getSoundsDir, getSoundPath, ensureDataDirs };