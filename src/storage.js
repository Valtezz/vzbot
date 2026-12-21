const fs = require('fs');
const os = require('os');
const path = require('path');

const { state } = require('./state.js');
const { encryptSecretFields, decryptSecretFields, isEncrypted } = require('./crypto.js');
const { getDataDir, getDbPath } = require('./paths.js');

// __filename and __dirname are available in CommonJS

const DB_PATH = getDbPath();
// Изоляция тестов: `node --test` выставляет NODE_TEST_CONTEXT в дочерних процессах.
// Дополнительно путь можно переопределить через YTBOT_DB_PATH (например, для тестового сервера).
const TEST_DB_PATH = path.join(os.tmpdir(), `ytbot-test-db-${process.pid}.json`);

if (process.env.NODE_TEST_CONTEXT) {
  process.once('exit', () => {
    try { fs.unlinkSync(TEST_DB_PATH); } catch (e) { /* ignore */ }
  });
}

function resolveDbPath() {
  return process.env.YTBOT_DB_PATH || (process.env.NODE_TEST_CONTEXT ? TEST_DB_PATH : DB_PATH);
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
  TWITCH_CHANNEL: '',
  TWITCH_OAUTH: '',
  VKPLAY_STREAM_KEY: '',
  VKPLAY_CLIENT_ID: '',
  VKPLAY_CLIENT_SECRET: '',
  VKPLAY_REDIRECT_URI: 'http://localhost:3456/api/vkplay/callback',
  VKPLAY_ACCESS_TOKEN: '',
  VKPLAY_REFRESH_TOKEN: '',
  VKPLAY_EXPIRES_AT: 0,
  VKPLAY_CHANNEL_SLUG: '',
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
  GIVEAWAY_SOUND_FILE: '',
  GIVEAWAY_END_SOUND_FILE: '',
  LIKE_MULTIPLIER: 10,
  GIVEAWAY_DURATION_MS: 60000,
  LIKE_CHECK_INTERVAL_MS: 15000,
  POST_INTERVAL_MS: 180000,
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
      const config = deepMerge(DEFAULTS, decrypted);

      // Заполняем state.db из merged config (не из raw parsed)
      state.db = {
        users: decrypted.users || {},
        likes: decrypted.likes || 0,
        lastSoundLikeMilestone: decrypted.lastSoundLikeMilestone || 0,
        lastGiveawayLikeMilestone: decrypted.lastGiveawayLikeMilestone || 0,
        widgetStyle: decrypted.widgetStyle || '',
        obsSources: decrypted.obsSources || {},
        // Загружаем все ключи из merged config (дефолты + данные из файла)
        TEST_MODE: config.TEST_MODE,
        AUTO_OPEN_ADMIN: config.AUTO_OPEN_ADMIN,
        WEB_PORT: config.WEB_PORT,
        OBS_URL: config.OBS_URL,
        OBS_PASSWORD: config.OBS_PASSWORD,
        MANUAL_VIDEO_ID: config.MANUAL_VIDEO_ID,
        STREAMER_CHANNEL_ID: config.STREAMER_CHANNEL_ID,
        TWITCH_CHANNEL: config.TWITCH_CHANNEL,
        TWITCH_OAUTH: config.TWITCH_OAUTH,
        VKPLAY_STREAM_KEY: config.VKPLAY_STREAM_KEY,
        VKPLAY_CLIENT_ID: config.VKPLAY_CLIENT_ID,
        VKPLAY_CLIENT_SECRET: config.VKPLAY_CLIENT_SECRET,
        VKPLAY_REDIRECT_URI: config.VKPLAY_REDIRECT_URI,
        VKPLAY_ACCESS_TOKEN: config.VKPLAY_ACCESS_TOKEN,
        VKPLAY_REFRESH_TOKEN: config.VKPLAY_REFRESH_TOKEN,
        VKPLAY_EXPIRES_AT: config.VKPLAY_EXPIRES_AT,
        VKPLAY_CHANNEL_SLUG: config.VKPLAY_CHANNEL_SLUG,
        CHAT_MESSAGE_HIDE_MS: config.CHAT_MESSAGE_HIDE_MS,
        CLIENT_ID: config.CLIENT_ID,
        CLIENT_SECRET: config.CLIENT_SECRET,
        REDIRECT_URI: config.REDIRECT_URI,
        STREAMER_REFRESH_TOKEN: config.STREAMER_REFRESH_TOKEN,
        BOT_REFRESH_TOKEN: config.BOT_REFRESH_TOKEN,
        CURRENCY_NAME: config.CURRENCY_NAME,
        COINS_PER_MESSAGE: config.COINS_PER_MESSAGE,
        SOUND_PRICE: config.SOUND_PRICE,
        VIP_SOUND_PRICE: config.VIP_SOUND_PRICE,
        MOD_SOUND_PRICE: config.MOD_SOUND_PRICE,
        SOUND_COMMANDS: config.SOUND_COMMANDS || {},
        MOD_SOUND_COMMANDS: config.MOD_SOUND_COMMANDS || {},
        VIP_SOUND_COMMANDS: config.VIP_SOUND_COMMANDS || {},
        LIKE_SOUND_STEP: config.LIKE_SOUND_STEP,
        LIKE_SOUND_FILE: config.LIKE_SOUND_FILE,
        LIKE_MILESTONE_STEP: config.LIKE_MILESTONE_STEP,
        GIVEAWAY_TRIGGER: config.GIVEAWAY_TRIGGER,
        GIVEAWAY_SOUND_FILE: config.GIVEAWAY_SOUND_FILE,
        GIVEAWAY_END_SOUND_FILE: config.GIVEAWAY_END_SOUND_FILE,
        LIKE_MULTIPLIER: config.LIKE_MULTIPLIER,
        GIVEAWAY_DURATION_MS: config.GIVEAWAY_DURATION_MS,
        LIKE_CHECK_INTERVAL_MS: config.LIKE_CHECK_INTERVAL_MS,
        POST_INTERVAL_MS: config.POST_INTERVAL_MS,
        INACTIVITY_LIMIT_MS: config.INACTIVITY_LIMIT_MS,
        COMMAND_COOLDOWN_MS: config.COMMAND_COOLDOWN_MS,
        TEXT_COMMANDS: config.TEXT_COMMANDS || {},
        LINKS: config.LINKS || [],
        OBS_SOURCES: config.OBS_SOURCES || {},
        OBS_AUTO_ADD_SOURCES: config.OBS_AUTO_ADD_SOURCES,
        OBS_SCENES: config.OBS_SCENES || []
      };

      return config;
    } else {
      saveDbSync(dbPath);
      state.config = { ...DEFAULTS };
      state.db = {
        users: {},
        likes: 0,
        lastSoundLikeMilestone: 0,
        lastGiveawayLikeMilestone: 0,
        widgetStyle: '',
        obsSources: {},
        ...DEFAULTS
      };
      return state.config;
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
      lastSoundLikeMilestone: state.db.lastSoundLikeMilestone != null ? state.db.lastSoundLikeMilestone : (existingDb.lastSoundLikeMilestone || 0),
      lastGiveawayLikeMilestone: state.db.lastGiveawayLikeMilestone != null ? state.db.lastGiveawayLikeMilestone : (existingDb.lastGiveawayLikeMilestone || 0),
      widgetStyle: state.db.widgetStyle || existingDb.widgetStyle || '',
      obsSources: state.db.obsSources || existingDb.obsSources || {}
    };
    
    // Добавляем только те поля, которые есть в state.db
    const keys = ['TEST_MODE', 'AUTO_OPEN_ADMIN', 'WEB_PORT', 'OBS_URL', 'OBS_PASSWORD',
      'MANUAL_VIDEO_ID', 'STREAMER_CHANNEL_ID', 'TWITCH_CHANNEL', 'TWITCH_OAUTH',
      'VKPLAY_STREAM_KEY',
      'VKPLAY_CLIENT_ID', 'VKPLAY_CLIENT_SECRET', 'VKPLAY_REDIRECT_URI',
      'VKPLAY_ACCESS_TOKEN', 'VKPLAY_REFRESH_TOKEN', 'VKPLAY_EXPIRES_AT', 'VKPLAY_CHANNEL_SLUG',
      'CHAT_MESSAGE_HIDE_MS', 'CLIENT_ID', 'CLIENT_SECRET',
      'REDIRECT_URI', 'STREAMER_REFRESH_TOKEN', 'BOT_REFRESH_TOKEN', 'CURRENCY_NAME',
      'COINS_PER_MESSAGE', 'SOUND_PRICE', 'VIP_SOUND_PRICE', 'MOD_SOUND_PRICE',
      'SOUND_COMMANDS', 'MOD_SOUND_COMMANDS', 'VIP_SOUND_COMMANDS', 'LIKE_SOUND_STEP',
      'LIKE_SOUND_FILE', 'LIKE_MILESTONE_STEP', 'GIVEAWAY_TRIGGER', 'GIVEAWAY_SOUND_FILE',
      'GIVEAWAY_END_SOUND_FILE', 'LIKE_MULTIPLIER', 'GIVEAWAY_DURATION_MS',
      'LIKE_CHECK_INTERVAL_MS', 'POST_INTERVAL_MS', 'INACTIVITY_LIMIT_MS',
      'COMMAND_COOLDOWN_MS', 'TEXT_COMMANDS', 'LINKS', 'OBS_SOURCES',
      'OBS_AUTO_ADD_SOURCES', 'OBS_SCENES',
      'WELCOME_ENABLED', 'WELCOME_MESSAGE'
    ];
    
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
  // Обновляем state.db
  for (const key of Object.keys(updates)) {
    const val = updates[key];
    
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
    for (const key of Object.keys(updates)) {
      const val = updates[key];
      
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

module.exports = { loadDb, saveDb, _resetSaveDbTimer, saveDbSync, updateConfig, getOrCreateUser };
