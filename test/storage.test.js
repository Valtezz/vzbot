import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadDb, saveDb, saveDbSync, updateConfig, getOrCreateUser, _resetSaveDbTimer } from '../src/storage.js';
import { state } from '../src/state.js';
import { encrypt } from '../src/crypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isEncrypted(text) {
  if (!text || typeof text !== 'string') return false;
  const parts = text.split(':');
  return parts.length === 3 && parts[0].length === 32;
}

function getDefaultDb() {
  return {
    users: {},
    likes: 0,
    lastSoundLikeMilestone: 0,
    lastGiveawayLikeMilestone: 0,
    widgetStyle: '',
    obsSources: {},
    TEST_MODE: true,
    WEB_PORT: 3456,
    OBS_URL: 'ws://localhost:4455',
    OBS_PASSWORD: '',
    MANUAL_VIDEO_ID: '',
    STREAMER_CHANNEL_ID: '',
    TWITCH_CHANNEL: '',
    TWITCH_OAUTH: '',
    VKPLAY_STREAM_KEY: '',
    VKPLAY_TOKEN: '',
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
    OBS_SCENES: []
  };
}

describe('Storage Module', () => {
  let testDbPath;

  before(() => {
    testDbPath = path.join(__dirname, 'test-db.json');
  });

  beforeEach(() => {
    _resetSaveDbTimer();
    // Очищаем testDbPath перед каждым тестом
    try {
      if (fs.existsSync(testDbPath)) {
        fs.unlinkSync(testDbPath);
      }
    } catch (e) {
      // Игнорируем ошибки удаления
    }
  });

  after(() => {
    // Очищаем debounce таймер
    _resetSaveDbTimer();
    try {
      if (fs.existsSync(testDbPath)) {
        fs.unlinkSync(testDbPath);
      }
    } catch (e) {
      // Игнорируем ошибки удаления
    }
  });

  describe('loadDb', () => {
    it('должен создать db.json если файл не существует', () => {
      if (fs.existsSync(testDbPath)) {
        fs.unlinkSync(testDbPath);
      }
      loadDb({ DB_PATH: testDbPath });
      // loadDb вызывает saveDbSync синхронно
      assert.ok(fs.existsSync(testDbPath));
      const config = loadDb({ DB_PATH: testDbPath });
      assert.ok(config.TEST_MODE !== undefined);
      assert.ok(config.WEB_PORT !== undefined);
    });

    it('должен загрузить значения по умолчанию', () => {
      const config = loadDb({ DB_PATH: testDbPath });
      assert.strictEqual(config.TEST_MODE, true);
      assert.strictEqual(config.WEB_PORT, 3456);
      assert.strictEqual(config.OBS_URL, 'ws://localhost:4455');
      assert.strictEqual(config.CURRENCY_NAME, 'коины');
      assert.strictEqual(config.COINS_PER_MESSAGE, 1);
    });

    it('должен загрузить пользовательские значения из db.json', () => {
      const customData = {
        TEST_MODE: false,
        WEB_PORT: 8080,
        CURRENCY_NAME: 'монеты',
        COINS_PER_MESSAGE: 5,
        users: { user1: { id: 'user1', name: 'TestUser', coins: 100 } }
      };
      fs.writeFileSync(testDbPath, JSON.stringify(customData, null, 2));
      
      const config = loadDb({ DB_PATH: testDbPath });
      assert.strictEqual(config.TEST_MODE, false);
      assert.strictEqual(config.WEB_PORT, 8080);
      assert.strictEqual(config.CURRENCY_NAME, 'монеты');
      assert.strictEqual(config.COINS_PER_MESSAGE, 5);
    });

    it('должен расшифровывать секретные поля при загрузке', () => {
      const secretPassword = encrypt('secret_obs_pass');
      const data = {
        OBS_PASSWORD: secretPassword,
        users: {}
      };
      fs.writeFileSync(testDbPath, JSON.stringify(data, null, 2));
      
      const config = loadDb({ DB_PATH: testDbPath });
      assert.strictEqual(config.OBS_PASSWORD, 'secret_obs_pass');
    });

    it('должен обрабатывать повреждённый db.json', () => {
      fs.writeFileSync(testDbPath, 'не валидный json {{{');
      const config = loadDb({ DB_PATH: testDbPath });
      assert.ok(config);
      assert.ok(config.TEST_MODE !== undefined);
    });
  });

  describe('saveDb', () => {
    it('должен сохранять данные в db.json', () => {
      _resetSaveDbTimer();
      state.db = getDefaultDb();
      state.db.users = { user1: { id: 'user1', name: 'Test', coins: 50, messages: 10 } };
      state.db.likes = 100;
      state.db.widgetStyle = 'dark';
      state.config = { TEST_MODE: true };

      saveDbSync(testDbPath);
      
      assert.ok(fs.existsSync(testDbPath));
      const content = fs.readFileSync(testDbPath, 'utf8');
      const parsed = JSON.parse(content);
      assert.strictEqual(parsed.likes, 100);
      assert.ok(parsed.users);
      assert.strictEqual(parsed.users.user1.name, 'Test');
    });

    it('должен шифровать секретные поля при сохранении', () => {
      _resetSaveDbTimer();
      state.db = getDefaultDb();
      state.db.OBS_PASSWORD = 'my_secret_password';
      state.db.CLIENT_SECRET = 'my_client_secret';
      state.config = { TEST_MODE: true };

      saveDbSync(testDbPath);
      
      const content = fs.readFileSync(testDbPath, 'utf8');
      const parsed = JSON.parse(content);
      assert.notStrictEqual(parsed.OBS_PASSWORD, 'my_secret_password');
      assert.ok(isEncrypted(parsed.OBS_PASSWORD));
    });
  });

  describe('updateConfig', () => {
    it('должен обновлять state.db и state.config', () => {
      state.db = getDefaultDb();
      state.config = { TEST_MODE: true };

      updateConfig({ CURRENCY_NAME: 'звёзды', COINS_PER_MESSAGE: 3 });
      assert.strictEqual(state.db.CURRENCY_NAME, 'звёзды');
      assert.strictEqual(state.db.COINS_PER_MESSAGE, 3);
      assert.strictEqual(state.config.CURRENCY_NAME, 'звёзды');
      assert.strictEqual(state.config.COINS_PER_MESSAGE, 3);
    });

    it('не должен перезаписывать OBS_PASSWORD пустым значением', () => {
      state.db = getDefaultDb();
      state.db.OBS_PASSWORD = 'real_password';
      state.config = { TEST_MODE: true };

      updateConfig({ OBS_PASSWORD: '' });
      assert.strictEqual(state.db.OBS_PASSWORD, 'real_password');
    });

    it('не должен перезаписывать SOUND_COMMANDS пустым объектом', () => {
      state.db = getDefaultDb();
      state.db.SOUND_COMMANDS = { '!пчелка': 'sound.mp3' };
      state.config = { TEST_MODE: true, SOUND_COMMANDS: { '!пчелка': 'sound.mp3' } };

      updateConfig({ SOUND_COMMANDS: {} });
      assert.ok(state.db.SOUND_COMMANDS['!пчелка']);
    });
  });

  describe('getOrCreateUser', () => {
    it('должен создавать нового пользователя', () => {
      state.db = { users: {}, likes: 0, lastSoundLikeMilestone: 0, lastGiveawayLikeMilestone: 0, widgetStyle: '', obsSources: {} };
      
      const user = getOrCreateUser('user123', 'TestUser', { isMod: false, isOwner: false, isVip: false });
      assert.strictEqual(user.id, 'user123');
      assert.strictEqual(user.name, 'TestUser');
      assert.strictEqual(user.coins, 0);
      assert.strictEqual(user.messages, 0);
      assert.strictEqual(user.isMod, false);
    });

    it('должен устанавливать роли пользователя', () => {
      state.db = { users: {}, likes: 0, lastSoundLikeMilestone: 0, lastGiveawayLikeMilestone: 0, widgetStyle: '', obsSources: {} };
      
      const user = getOrCreateUser('user456', 'ModUser', { isMod: true, isOwner: false, isVip: true });
      assert.strictEqual(user.isMod, true);
      assert.strictEqual(user.isVip, true);
    });

    it('не должен перезаписывать имя существующего пользователя', () => {
      state.db = { users: {}, likes: 0, lastSoundLikeMilestone: 0, lastGiveawayLikeMilestone: 0, widgetStyle: '', obsSources: {} };
      
      getOrCreateUser('user789', 'OriginalName', {});
      const user = getOrCreateUser('user789', 'NewName', {});
      assert.strictEqual(user.name, 'OriginalName');
    });

    it('должен обновлять роли существующего пользователя', () => {
      state.db = { users: {}, likes: 0, lastSoundLikeMilestone: 0, lastGiveawayLikeMilestone: 0, widgetStyle: '', obsSources: {} };
      
      getOrCreateUser('user101', 'TestUser', { isMod: false });
      const user = getOrCreateUser('user101', 'TestUser', { isMod: true });
      assert.strictEqual(user.isMod, true);
    });
  });
});
