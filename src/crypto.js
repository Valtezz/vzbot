const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const os = require('os');
const { getKeyPath } = require('./paths.js');

// __filename and __dirname are available in CommonJS

// === Конфигурация шифрования ===
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16; // 128 bits для GCM
const AUTH_TAG_LENGTH = 16; // 128 bits для GCM
const SALT_LENGTH = 32;
const KEY_LENGTH = 32; // 256 bits

// === Секретные поля, которые нужно шифровать ===
const SECRET_FIELDS = [
  'OBS_PASSWORD',
  'STREAMER_REFRESH_TOKEN',
  'BOT_REFRESH_TOKEN',
  'CLIENT_SECRET',
  'TWITCH_OAUTH',
  'TWITCH_CLIENT_SECRET',
  'VKPLAY_ACCESS_TOKEN',
  'VKPLAY_REFRESH_TOKEN',
  'VKPLAY_CLIENT_SECRET'
];

// === Кэш ключа (с привязкой к пути, чтобы смена dataDir не использовала старый ключ) ===
let _cachedKey = null;
let _cachedKeyPath = null;

/**
 * Получить machine ID для привязки ключа к компьютеру
 */
function getMachineId() {
  try {
    const hostname = os.hostname();
    const username = os.userInfo().username;
    return crypto.createHash('sha256').update(`${hostname}:${username}`).digest('hex').slice(0, 16);
  } catch {
    return 'fallback-machine-id';
  }
}

/**
 * Загрузить или создать мастер-ключ
 */
function loadOrCreateKey(keyFilePath) {
  let keyHex = null;
  let saltHex = null;
  let machineId = null;

  try {
    if (fs.existsSync(keyFilePath)) {
      const keyData = JSON.parse(fs.readFileSync(keyFilePath, 'utf8'));
      keyHex = keyData.key;
      saltHex = keyData.salt;
      machineId = keyData.machineId;
    }
  } catch (e) {
    console.error('Ошибка чтения ключа шифрования:', e.message);
  }

  const currentMachineId = getMachineId();

  // Если ключ существует и привязан к этой машине — возвращаем его
  if (keyHex && saltHex && machineId === currentMachineId) {
    return {
      key: Buffer.from(keyHex, 'hex'),
      salt: Buffer.from(saltHex, 'hex')
    };
  }

  // Создаём новый ключ
  if (!saltHex) {
    saltHex = crypto.randomBytes(SALT_LENGTH).toString('hex');
  }
  const salt = Buffer.from(saltHex, 'hex');

  const entropy = crypto.randomBytes(KEY_LENGTH).toString('hex');
  const keyMaterial = `${entropy}:${currentMachineId}`;
  const key = crypto.scryptSync(keyMaterial, salt, KEY_LENGTH);

  // Сохраняем ключ
  try {
    const keyDir = path.dirname(keyFilePath);
    if (!fs.existsSync(keyDir)) {
      fs.mkdirSync(keyDir, { recursive: true });
    }
    fs.writeFileSync(keyFilePath, JSON.stringify({
      key: key.toString('hex'),
      salt: saltHex,
      machineId: currentMachineId,
      createdAt: new Date().toISOString()
    }, null, 2), 'utf8');
    console.log('🔐 Ключ шифрования создан и сохранён');
  } catch (e) {
    console.error('Ошибка сохранения ключа шифрования:', e.message);
  }

  return { key, salt };
}

/**
 * Получить мастер-ключ (с кэшированием)
 */
function getKey() {
  const keyFilePath = getKeyPath();
  if (!_cachedKey || _cachedKeyPath !== keyFilePath) {
    _cachedKey = loadOrCreateKey(keyFilePath);
    _cachedKeyPath = keyFilePath;
  }
  return _cachedKey;
}

/**
 * Проверить, зашифровано ли значение
 */
function isEncrypted(text) {
  if (!text || typeof text !== 'string') return false;
  const parts = text.split(':');
  return parts.length === 3 && parts[0].length === 32; // IV = 16 bytes = 32 hex chars
}

/**
 * Зашифровать строку
 * Формат: IV(hex):CIPHERTEXT(hex):AUTHTAG(hex)
 */
function encrypt(text) {
  if (text === null || text === undefined) return text;
  if (typeof text !== 'string') return text;
  if (text.length < 10) return text; // Не шифруем короткие значения

  if (isEncrypted(text)) return text; // Уже зашифровано

  const { key } = getKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${encrypted}:${authTag.toString('hex')}`;
}

/**
 * Расшифровать строку
 */
function decrypt(encryptedText) {
  if (!encryptedText || typeof encryptedText !== 'string') return encryptedText;
  if (!isEncrypted(encryptedText)) return encryptedText;

  try {
    const { key } = getKey();
    const parts = encryptedText.split(':');
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(parts[1], 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (e) {
    console.warn('Не удалось расшифровать значение:', e.message);
    return encryptedText;
  }
}

/**
 * Шифровать все секретные поля в объекте
 */
function encryptSecretFields(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const result = { ...obj };

  for (const field of SECRET_FIELDS) {
    if (result[field] && typeof result[field] === 'string' && result[field].length > 10) {
      result[field] = encrypt(result[field]);
    }
  }

  return result;
}

/**
 * Расшифровать все секретные поля в объекте
 */
function decryptSecretFields(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const result = { ...obj };

  for (const field of SECRET_FIELDS) {
    if (result[field] && typeof result[field] === 'string' && isEncrypted(result[field])) {
      result[field] = decrypt(result[field]);
    }
  }

  return result;
}

/**
 * Инициализация модуля шифрования (вызывается при запуске)
 */
function initCrypto() {
  try {
    getKey(); // Инициализируем кэш
    console.log('🔐 Модуль шифрования инициализирован');
    return true;
  } catch (e) {
    console.error('Ошибка инициализации шифрования:', e.message);
    return false;
  }
}

module.exports = {
  encrypt,
  decrypt,
  isEncrypted,
  encryptSecretFields,
  decryptSecretFields,
  initCrypto
};
