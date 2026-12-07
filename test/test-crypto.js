import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Тестовый ключ для изоляции
const TEST_KEY_DIR = path.join(__dirname, '..', 'test-encryption');
const TEST_KEY_FILE = path.join(TEST_KEY_DIR, 'test.encryption.key');

// Временно перезаписываем путь к ключу для тестов
let originalKeyFile = null;

function setupTestKey() {
  // Создаём тестовую директорию
  if (!fs.existsSync(TEST_KEY_DIR)) {
    fs.mkdirSync(TEST_KEY_DIR, { recursive: true });
  }
  
  // Удаляем старый тестовый ключ
  if (fs.existsSync(TEST_KEY_FILE)) {
    fs.unlinkSync(TEST_KEY_FILE);
  }
}

function cleanupTestKey() {
  // Удаляем тестовую директорию
  if (fs.existsSync(TEST_KEY_DIR)) {
    fs.rmSync(TEST_KEY_DIR, { recursive: true, force: true });
  }
}

describe('Crypto Module - AES-256-GCM Encryption', () => {
  let crypto;
  
  before(async () => {
    setupTestKey();
    // Перезагружаем модуль с тестовым путём
    crypto = await import('../src/crypto.js');
  });
  
  after(() => {
    cleanupTestKey();
  });
  
  it('encrypt() и decrypt() должны работать в паре', () => {
    const original = 'my_secret_token_12345';
    const encrypted = crypto.encrypt(original);
    
    // Зашифрованное значение должно отличаться от оригинала
    assert.notStrictEqual(encrypted, original);
    
    // Должно быть в формате IV:CIPHER:TAG
    const parts = encrypted.split(':');
    assert.strictEqual(parts.length, 3, 'Зашифрованное значение должно иметь 3 части');
    
    // Расшифровка должна вернуть оригинал
    const decrypted = crypto.decrypt(encrypted);
    assert.strictEqual(decrypted, original);
  });
  
  it('encrypt() должен возвращать оригинал для коротких строк', () => {
    const short = 'abc';
    const encrypted = crypto.encrypt(short);
    assert.strictEqual(encrypted, short);
  });
  
  it('encrypt() должен возвращать оригинал для не-строк', () => {
    assert.strictEqual(crypto.encrypt(null), null);
    assert.strictEqual(crypto.encrypt(undefined), undefined);
    assert.strictEqual(crypto.encrypt(123), 123);
    assert.deepStrictEqual(crypto.encrypt({}), {});
  });
  
  it('decrypt() должен возвращать оригинал для не-зашифрованных строк', () => {
    const plain = 'not_encrypted_at_all';
    const result = crypto.decrypt(plain);
    assert.strictEqual(result, plain);
  });
  
  it('decrypt() должен возвращать оригинал при ошибке дешифрования', () => {
    const corrupted = 'aaaa:bbbb:cccc';
    const result = crypto.decrypt(corrupted);
    assert.strictEqual(result, corrupted);
  });
  
  it('isEncrypted() должен определять зашифрованные значения', () => {
    const original = 'secret_value_here';
    const encrypted = crypto.encrypt(original);
    
    assert.strictEqual(crypto.isEncrypted(original), false);
    assert.strictEqual(crypto.isEncrypted(encrypted), true);
    assert.strictEqual(crypto.isEncrypted(null), false);
    assert.strictEqual(crypto.isEncrypted(''), false);
  });
  
  it('encryptSecretFields() должен шифровать только секретные поля', () => {
    const obj = {
      OBS_PASSWORD: 'my_obs_password_123',
      STREAMER_REFRESH_TOKEN: 'ya29.secret_token_here',
      BOT_REFRESH_TOKEN: 'ya29.bot_token_here',
      CLIENT_SECRET: 'GOCSPX-secret_key_123',
      MANUAL_VIDEO_ID: 'dQw4w9WgXcQ',
      OBS_URL: 'ws://localhost:4455',
      SOUND_PRICE: 10
    };
    
    const encrypted = crypto.encryptSecretFields(obj);
    
    // Секретные поля должны быть зашифрованы
    assert.notStrictEqual(encrypted.OBS_PASSWORD, obj.OBS_PASSWORD);
    assert.strictEqual(crypto.isEncrypted(encrypted.OBS_PASSWORD), true);
    
    assert.notStrictEqual(encrypted.STREAMER_REFRESH_TOKEN, obj.STREAMER_REFRESH_TOKEN);
    assert.strictEqual(crypto.isEncrypted(encrypted.STREAMER_REFRESH_TOKEN), true);
    
    assert.notStrictEqual(encrypted.BOT_REFRESH_TOKEN, obj.BOT_REFRESH_TOKEN);
    assert.strictEqual(crypto.isEncrypted(encrypted.BOT_REFRESH_TOKEN), true);
    
    assert.notStrictEqual(encrypted.CLIENT_SECRET, obj.CLIENT_SECRET);
    assert.strictEqual(crypto.isEncrypted(encrypted.CLIENT_SECRET), true);
    
    // Несеcretные поля должны остаться без изменений
    assert.strictEqual(encrypted.MANUAL_VIDEO_ID, obj.MANUAL_VIDEO_ID);
    assert.strictEqual(encrypted.OBS_URL, obj.OBS_URL);
    assert.strictEqual(encrypted.SOUND_PRICE, obj.SOUND_PRICE);
  });
  
  it('decryptSecretFields() должен расшифровывать только секретные поля', () => {
    const obj = {
      OBS_PASSWORD: 'my_obs_password_123',
      STREAMER_REFRESH_TOKEN: 'ya29.secret_token_here',
      BOT_REFRESH_TOKEN: 'ya29.bot_token_here',
      CLIENT_SECRET: 'GOCSPX-secret_key_123',
      MANUAL_VIDEO_ID: 'dQw4w9WgXcQ',
      OBS_URL: 'ws://localhost:4455'
    };
    
    // Сначала шифруем
    const encrypted = crypto.encryptSecretFields(obj);
    
    // Затем расшифровываем
    const decrypted = crypto.decryptSecretFields(encrypted);
    
    // Секретные поля должны совпадать
    assert.strictEqual(decrypted.OBS_PASSWORD, obj.OBS_PASSWORD);
    assert.strictEqual(decrypted.STREAMER_REFRESH_TOKEN, obj.STREAMER_REFRESH_TOKEN);
    assert.strictEqual(decrypted.BOT_REFRESH_TOKEN, obj.BOT_REFRESH_TOKEN);
    assert.strictEqual(decrypted.CLIENT_SECRET, obj.CLIENT_SECRET);
    
    // Несеcretные поля должны остаться без изменений
    assert.strictEqual(decrypted.MANUAL_VIDEO_ID, obj.MANUAL_VIDEO_ID);
    assert.strictEqual(decrypted.OBS_URL, obj.OBS_URL);
  });
  
  it('encryptSecretFields() не должен дважды шифровать', () => {
    const obj = { OBS_PASSWORD: 'test_password' };
    
    const firstEncrypt = crypto.encryptSecretFields(obj);
    const secondEncrypt = crypto.encryptSecretFields(firstEncrypt);
    
    // Второе шифрование должно оставить значение без изменений (оно уже зашифровано)
    assert.strictEqual(secondEncrypt.OBS_PASSWORD, firstEncrypt.OBS_PASSWORD);
  });
  
  it('decryptSecretFields() должен корректно обрабатывать пустой объект', () => {
    const result = crypto.decryptSecretFields({});
    assert.deepStrictEqual(result, {});
  });
  
  it('decryptSecretFields() должен корректно обрабатывать null/undefined', () => {
    assert.strictEqual(crypto.decryptSecretFields(null), null);
    assert.strictEqual(crypto.decryptSecretFields(undefined), undefined);
  });
  
  it('Полный цикл: шифрование → сохранение → загрузка → расшифровка', () => {
    const testData = {
      OBS_PASSWORD: 'super_secret_obs_pass',
      STREAMER_REFRESH_TOKEN: 'ya29.streamer_token_abc123',
      BOT_REFRESH_TOKEN: 'ya29.bot_token_xyz789',
      CLIENT_SECRET: 'GOCSPX-client_secret_value',
      MANUAL_VIDEO_ID: 'test_video_123',
      SOUND_PRICE: 10,
      CURRENCY_NAME: 'коины'
    };
    
    // Шифруем
    const encrypted = crypto.encryptSecretFields(testData);
    
    // Сохраняем в JSON (симуляция)
    const jsonStr = JSON.stringify(encrypted);
    
    // Загружаем из JSON (симуляция)
    const loaded = JSON.parse(jsonStr);
    
    // Расшифровываем
    const decrypted = crypto.decryptSecretFields(loaded);
    
    // Проверяем
    assert.strictEqual(decrypted.OBS_PASSWORD, testData.OBS_PASSWORD);
    assert.strictEqual(decrypted.STREAMER_REFRESH_TOKEN, testData.STREAMER_REFRESH_TOKEN);
    assert.strictEqual(decrypted.BOT_REFRESH_TOKEN, testData.BOT_REFRESH_TOKEN);
    assert.strictEqual(decrypted.CLIENT_SECRET, testData.CLIENT_SECRET);
    assert.strictEqual(decrypted.MANUAL_VIDEO_ID, testData.MANUAL_VIDEO_ID);
    assert.strictEqual(decrypted.SOUND_PRICE, testData.SOUND_PRICE);
    assert.strictEqual(decrypted.CURRENCY_NAME, testData.CURRENCY_NAME);
  });
});
