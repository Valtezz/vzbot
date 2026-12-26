const fs = require('fs');
const os = require('os');
const path = require('path');

const { state } = require('./state.js');
const { encryptSecretFields, decryptSecretFields, isEncrypted } = require('./crypto.js');
const { getDbPath, getTemplateDbPath, normalizeFilePath } = require('./paths.js');

// __filename and __dirname are available in CommonJS

// Изоляция тестов: `node --test` выставляет NODE_TEST_CONTEXT в дочерних процессах.
// Дополнительно путь можно переопределить через YTBOT_DB_PATH (например, для тестового сервера).
const TEST_DB_PATH = path.join(os.tmpdir(), `ytbot-test-db-${process.pid}.json`);

if (process.env.NODE_TEST_CONTEXT) {
  process.once('exit', () => {
    try { fs.unlinkSync(TEST_DB_PATH); } catch (e) { /* ignore */ }
  });
}

function resolveDbPath() {
  return process.env.YTBOT_DB_PATH || (process.env.NODE_TEST_CONTEXT ? TEST_DB_PATH : getDbPath());
}

// === Значения по умолчанию ===
const DEFAULTS = {
  TEST_MODE: true,
  AUTO_OPEN_ADMIN: true,
  WEB_PORT: 3456,
  OBS_URL: 'ws://localhost:4455',
  OBS_PASSWORD: '',
  MANUAL_VIDEO_ID: '',
  STREAMER_CHANNEL_ID: '',
  STREAMER_NAME: '',
  STREAMER_AVATAR: '',
  BOT_CHANNEL_ID: '',
  BOT_NAME: '',
  BOT_AVATAR: '',
  TWITCH_CHANNEL: '',
  TWITCH_CHANNEL_AVATAR: '',
  TWITCH_OAUTH: '',
  TWITCH_CLIENT_ID: '',
  TWITCH_CLIENT_SECRET: '',
  TWITCH_REDIRECT_URI: 'http://localhost:3456/api/twitch/callback',
  VKPLAY_STREAM_KEY: '',
  VKPLAY_CLIENT_ID: '',
  VKPLAY_CLIENT_SECRET: '',
  VKPLAY_REDIRECT_URI: 'http://localhost:3456/api/vkplay/callback',
  VKPLAY_ACCESS_TOKEN: '',
  VKPLAY_REFRESH_TOKEN: '',
  VKPLAY_EXPIRES_AT: 0,
  VKPLAY_CHANNEL_SLUG: '',
  VKPLAY_CHANNEL_AVATAR: '',
  CHAT_MESSAGE_HIDE_MS: 15000,
  CLIENT_ID: '',
  CLIENT_SECRET: '',
  REDIRECT_URI: 'http://localhost:3456/api/youtube/callback',
  STREAMER_REFRESH_TOKEN: '',
  BOT_REFRESH_TOKEN: '',
  CURRENCY_NAME: 'коины',
  COINS_PER_MESSAGE: 1,
  SOUND_PRICE: 10,
  VIP_SOUND_PRICE: 20,
  MOD_SOUND_PRICE: 15,
  SOUND_COMMANDS: {},
  MOD_SOUND_COMMANDS: {},
  VIP_SOUND_COMMANDS: {},
  LIKE_SOUND_STEP: 10,
  LIKE_SOUND_FILE: '',
  LIKE_MILESTONE_STEP: 100,
  GIVEAWAY_TRIGGER: '+',
  GIVEAWAY_TRIGGERS: '+',
  GIVEAWAY_START_MESSAGE: '🎉 РАЗДАЧА на {prize} {currency}! Пишите "{trigger}" в чат ({seconds} сек)!',
  GIVEAWAY_END_MESSAGE: '🏁 Раздача завершена! Победитель определён.',
  GIVEAWAY_SOUND_FILE: '',
  GIVEAWAY_END_SOUND_FILE: '',
  LIKE_MULTIPLIER: 1,
  GIVEAWAY_DURATION_MS: 60000,
  GIVEAWAY_DURATION_MANUAL_MS: 60000,
  GIVEAWAY_DURATION_AUTO_MS: 300000,
  GIVEAWAY_AUTO_THRESHOLDS: '',
  GIVEAWAY_PRIZE_MANUAL: 100,
  GIVEAWAY_PRIZE_AUTO: 50,
  LIKE_CHECK_INTERVAL_MS: 15000,
  POST_INTERVAL_MS: 180000,
  POST_GAP_MS: 10000,
  INACTIVITY_LIMIT_MS: 240000,
  COMMAND_COOLDOWN_MS: 5000,
  TEXT_COMMANDS: {},
  LINKS: [],
  OBS_SOURCES: {},
  OBS_AUTO_ADD_SOURCES: true,
  OBS_SCENES: [],
  // Приветствия новых зрителей
  WELCOME_ENABLED: false,
  WELCOME_MESSAGE: 'Добро пожаловать, {name}! Рады тебя видеть! 🎉'
};

function deepMerge(target, source) {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (source[key] !== undefined && source[key] !== null) {
      if (typeof source[key] === 'object' && !Array.isArray(source[key]) && typeof target[key] === 'object' && !Array.isArray(target[key])) {
        result[key] = deepMerge(target[key] || {}, source[key]);
      } else {
        result[key] = source[key];
      }
    }
  }
  return result;
}

function cloneValue(value) {
  if (value === null || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

function createCleanDataFields(data = {}) {
  return {
    users: data.users && typeof data.users === 'object' ? data.users : {},
    likes: 0, // Сбрасываем счетчик лайков при запуске
    testLikes: 0, // Сбрасываем счетчик тестовых лайков при запуске
    lastSoundLikeMilestone: data.lastSoundLikeMilestone || 0,
    lastTestSoundLikeMilestone: data.lastTestSoundLikeMilestone || 0,
    lastGiveawayLikeMilestone: data.lastGiveawayLikeMilestone || 0,
    widgetStyle: data.widgetStyle || '',
    chatTheme: typeof data.chatTheme === 'string' && data.chatTheme ? data.chatTheme : 'default',
    obsSources: data.obsSources && typeof data.obsSources === 'object' ? data.obsSources : {},
    // Память приветствий: ID трансляции и поприветствованные пользователи
    welcomeStreamId: typeof data.welcomeStreamId === 'string' ? data.welcomeStreamId : '',
    welcomedUsers: data.welcomedUsers && typeof data.welcomedUsers === 'object' && !Array.isArray(data.welcomedUsers)
      ? data.welcomedUsers
      : {}
  };
}

/**
 * Оставить только известные настройки из DEFAULTS (без пользовательских данных)
 */
function normalizeConfig(source) {
  const merged = deepMerge(DEFAULTS, source || {});
  const config = {};
  for (const key of Object.keys(DEFAULTS)) {
    config[key] = merged[key] !== undefined ? merged[key] : cloneValue(DEFAULTS[key]);
  }
  return config;
}

function normalizeSoundSettings(config) {
  if (!config || typeof config !== 'object') return config;
  const soundMaps = ['SOUND_COMMANDS', 'VIP_SOUND_COMMANDS', 'MOD_SOUND_COMMANDS'];
  for (const mapKey of soundMaps) {
    const map = config[mapKey];
    if (!map || typeof map !== 'object') continue;
    for (const cmd of Object.keys(map)) {
      if (typeof map[cmd] === 'string') {
        map[cmd] = normalizeFilePath(map[cmd]);
      }
    }
  }
  const soundFields = ['LIKE_SOUND_FILE', 'GIVEAWAY_SOUND_FILE', 'GIVEAWAY_END_SOUND_FILE'];
  for (const field of soundFields) {
    if (typeof config[field] === 'string') {
      config[field] = normalizeFilePath(config[field]);
    }
  }
  return config;
}

/**
 * Синхронизировать state.db со значениями config + чистыми полями данных
 */
function applyConfigToState(config, data = {}) {
  normalizeSoundSettings(config);
  const db = createCleanDataFields(data);
  for (const key of Object.keys(DEFAULTS)) {
    if (config[key] !== undefined) {
      db[key] = config[key];
    }
  }
  state.db = db;
}

/**
 * Загрузить шаблон чистой БД (db.default.json) из ресурсов приложения
 */
function loadTemplateConfig() {
  const templatePath = getTemplateDbPath();
  let template = {};
  if (templatePath && fs.existsSync(templatePath)) {
    try {
      const raw = fs.readFileSync(templatePath, 'utf8');
      const parsed = JSON.parse(raw);
      template = decryptSecretFields(parsed || {});
    } catch (e) {
      console.error('Ошибка чтения шаблона db.default.json:', e.message);
    }
  }
  return normalizeConfig(template);
}

// === Загрузка CONFIG из db.json ===
function loadDb(cfg) {
  const dbPath = cfg?.DB_PATH || resolveDbPath();
  try {
    // Создаём директорию для данных, если не существует
    const dataDir = path.dirname(dbPath);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    
    if (fs.existsSync(dbPath)) {
      const raw = fs.readFileSync(dbPath, 'utf8');
      const parsed = JSON.parse(raw);

      // Расшифровываем секретные поля из файла
      const decrypted = decryptSecretFields(parsed);

      // Собираем CONFIG: дефолты + данные из db.json (decrypted переопределяет DEFAULTS)
      const config = normalizeConfig(decrypted);

      // Заполняем state.db из merged config (не из raw parsed)
      applyConfigToState(config, decrypted);
      state.config = config;

      return config;
    } else {
      // Первый запуск: создаём чистую БД из шаблона (только API-ключи и настройки по умолчанию)
      const config = loadTemplateConfig();
      applyConfigToState(config, {});
      state.config = config;
      saveDbSync(dbPath);
      return config;
    }
  } catch (e) {
    console.error('Ошибка чтения db.json:', e.message);
    return { ...DEFAULTS };
  }
}

// === Сохранение всего в db.json ===
let saveDbTimer = null;
function saveDb() {
  // Дебаунс: не чаще раза в 1 секунду
  if (saveDbTimer) clearTimeout(saveDbTimer);
  saveDbTimer = setTimeout(function() {
    saveDbTimer = null;
    _saveDb();
  }, 1000);
}

// Сброс debounce для тестов
function _resetSaveDbTimer() {
  if (saveDbTimer) {
    clearTimeout(saveDbTimer);
    saveDbTimer = null;
  }
}

// Синхронное сохранение (без debounce)
function saveDbSync(dbPath) {
  _resetSaveDbTimer();
  _saveDbImpl(dbPath || resolveDbPath());
}

function _saveDbImpl(pathToUse) {
  try {
    // Сначала читаем существующий файл, чтобы не потерять данные
    let existingDb = {};
    try {
      if (fs.existsSync(pathToUse)) {
        const raw = fs.readFileSync(pathToUse, 'utf8');
        existingDb = JSON.parse(raw);
      }
    } catch (e) {
      // Файл не существует или повреждён — начинаем с нуля
    }
    
    const db = {
      users: state.db.users || existingDb.users || {},
      likes: state.db.likes != null ? state.db.likes : (existingDb.likes || 0),
      testLikes: state.db.testLikes != null ? state.db.testLikes : (existingDb.testLikes || 0),
      lastSoundLikeMilestone: state.db.lastSoundLikeMilestone != null ? state.db.lastSoundLikeMilestone : (existingDb.lastSoundLikeMilestone || 0),
      lastTestSoundLikeMilestone: state.db.lastTestSoundLikeMilestone != null ? state.db.lastTestSoundLikeMilestone : (existingDb.lastTestSoundLikeMilestone || 0),
      lastGiveawayLikeMilestone: state.db.lastGiveawayLikeMilestone != null ? state.db.lastGiveawayLikeMilestone : (existingDb.lastGiveawayLikeMilestone || 0),
      widgetStyle: state.db.widgetStyle || existingDb.widgetStyle || '',
      chatTheme: state.db.chatTheme || existingDb.chatTheme || 'default',
      obsSources: state.db.obsSources || existingDb.obsSources || {},
      welcomeStreamId: state.db.welcomeStreamId != null
        ? state.db.welcomeStreamId
        : (existingDb.welcomeStreamId || ''),
      welcomedUsers: state.db.welcomedUsers != null
        ? state.db.welcomedUsers
        : (existingDb.welcomedUsers || {})
    };
    
    // Добавляем все ключи настроек из DEFAULTS
    const keys = Object.keys(DEFAULTS);
    
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      // Если есть в state.db — берём оттуда, иначе из существующего файла
      if (state.db[k] !== undefined) {
        db[k] = state.db[k];
      } else if (existingDb[k] !== undefined) {
        db[k] = existingDb[k];
      }
    }

    // Шифруем секретные поля перед сохранением
    const encryptedDb = encryptSecretFields(db);

    fs.writeFileSync(pathToUse, JSON.stringify(encryptedDb, null, 2), 'utf8');
  } catch (e) {
    console.error('Ошибка сохранения db.json:', e.message);
  }
}

function _saveDb() {
  _saveDbImpl(resolveDbPath());
}

// === Обновление настроек через API ===
function updateConfig(updates) {
  // Нормализуем пути звуков (в т.ч. старые записи с удвоенными слешами)
  const normalizedUpdates = { ...(updates || {}) };
  normalizeSoundSettings(normalizedUpdates);

  // Обновляем state.db
  for (const key of Object.keys(normalizedUpdates)) {
    const val = normalizedUpdates[key];
    
    // Защита: не перезаписывать пароли и токены пустыми значениями
    const stringProtectedKeys = ['OBS_PASSWORD', 'BOT_REFRESH_TOKEN', 'STREAMER_REFRESH_TOKEN'];
    if (stringProtectedKeys.includes(key) && val === '') continue;
    
    // Защита: не перезаписывать объекты команд пустыми объектами
    const objectProtectedKeys = ['SOUND_COMMANDS', 'TEXT_COMMANDS', 'MOD_SOUND_COMMANDS', 'VIP_SOUND_COMMANDS'];
    if (objectProtectedKeys.includes(key) && typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0) {
      // Не перезаписываем существующие команды пустым объектом
      continue;
    }
    
    state.db[key] = val;
  }
  saveDb();
  
  // Также обновляем state.config (который используется в processCommand)
  if (state.config) {
    for (const key of Object.keys(normalizedUpdates)) {
      const val = normalizedUpdates[key];
      
      // Защита: не перезаписывать пароли и токены пустыми значениями
      const stringProtectedKeys = ['OBS_PASSWORD', 'BOT_REFRESH_TOKEN', 'STREAMER_REFRESH_TOKEN'];
      if (stringProtectedKeys.includes(key) && val === '') continue;
      
      // Защита: не перезаписывать объекты команд пустыми объектами
      const objectProtectedKeys = ['SOUND_COMMANDS', 'TEXT_COMMANDS', 'MOD_SOUND_COMMANDS', 'VIP_SOUND_COMMANDS'];
      if (objectProtectedKeys.includes(key) && typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0) {
        continue;
      }
      
      state.config[key] = val;
    }
  }
}

function getOrCreateUser(userId, displayName, roles = {}) {
  if (!state.db.users[userId]) {
    state.db.users[userId] = {
      id: userId,
      name: displayName,
      coins: 0,
      messages: 0,
      isMod: !!roles.isMod,
      isOwner: !!roles.isOwner,
      isVip: !!roles.isVip
    };
  } else {
    // Не перезаписываем имя — сохраняем первое значение
    if (roles.isMod !== undefined) state.db.users[userId].isMod = !!roles.isMod;
    if (roles.isOwner !== undefined) state.db.users[userId].isOwner = !!roles.isOwner;
  }
  return state.db.users[userId];
}

module.exports = { loadDb, saveDb, _resetSaveDbTimer, saveDbSync, updateConfig, getOrCreateUser, DEFAULTS };
