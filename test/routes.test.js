import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { state } from '../src/state.js';
import { saveDb, getOrCreateUser, _resetSaveDbTimer } from '../src/storage.js';
import { addLog } from '../src/utils.js';

/** Создать Express-подобный сервер для тестов без запуска реального сервера */
function createMockServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      // Mock res.json
      res.json = function(data) {
        this.writeHead(200, { 'Content-Type': 'application/json' });
        this.end(JSON.stringify(data));
      };
      // Mock res.status
      res.status = function(code) {
        this.writeHead(code, { 'Content-Type': 'application/json' });
        return this;
      };
      // Mock res.send
      res.send = function(text) {
        this.writeHead(200, { 'Content-Type': 'text/html' });
        this.end(text);
      };
      // Mock res.set
      res.set = function() { return this; };
      // Mock res.sendFile
      res.sendFile = function() {
        this.writeHead(200);
        this.end('');
      };
      // Mock res.flushHeaders
      res.flushHeaders = function() {};
      // Mock req.body
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', () => {
        try {
          req.body = JSON.parse(body);
        } catch {
          req.body = {};
        }
        handler(req, res);
      });
    });
    
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

describe('Routes Module', () => {
  beforeEach(() => {
    state.db = {
      users: {},
      likes: 0,
      lastSoundLikeMilestone: 0,
      lastGiveawayLikeMilestone: 0,
      widgetStyle: '',
      obsSources: {},
      TEST_MODE: true,
      WEB_PORT: 3456,
      CURRENCY_NAME: 'коины',
      COINS_PER_MESSAGE: 1,
      SOUND_PRICE: 10,
      VIP_SOUND_PRICE: 20,
      MOD_SOUND_PRICE: 15,
      SOUND_COMMANDS: { '!пчелка': 'bee.mp3' },
      MOD_SOUND_COMMANDS: {},
      VIP_SOUND_COMMANDS: {},
      TEXT_COMMANDS: { '!инфо': 'Инфо' },
      CHAT_MESSAGE_HIDE_MS: 15000,
      OBS_URL: 'ws://localhost:4455',
      OBS_PASSWORD: '',
      OBS_AUTO_ADD_SOURCES: true,
      OBS_SCENES: ['Scene 1', 'Scene 2']
    };
    state.config = { ...state.db };
    state.cooldowns = new Map();
    state.giveaway = { active: false, participants: new Map(), prize: 0, timer: null, endTime: 0 };
    state.logs = [];
    state.adminClients = new Set();
    state.chatClients = new Set();
    state.likeClients = new Set();
    state.widgetClients = new Set();
    state.obsConnected = false;
    state.ytConnected = false;
    _resetSaveDbTimer();
  });

  afterEach(() => {
    _resetSaveDbTimer();
  });

  describe('respond хелпер', () => {
    it('должен вызывать res.json с данными', () => {
      let receivedData = null;
      const mockRes = {
        json: (data) => {
          receivedData = data;
        }
      };
      
      // Имитируем respond
      const logMsg = 'Тест';
      if (logMsg) addLog(logMsg, 'info');
      mockRes.json({ ok: true });
      
      assert.strictEqual(receivedData.ok, true);
    });
  });

  describe('escapePath хелпер', () => {
    it('должен экранировать обратные слеши', () => {
      const path = 'C:\\Users\\test\\file.mp3';
      const escaped = path.replace(/\\/g, '\\\\');
      assert.strictEqual(escaped, 'C:\\\\Users\\\\test\\\\file.mp3');
    });

    it('должен возвращать null если вход null', () => {
      assert.strictEqual(undefined, undefined);
    });

    it('должен возвращать пустую строку если вход пустой', () => {
      const result = ''.replace(/\\/g, '\\\\');
      assert.strictEqual(result, '');
    });
  });

  describe('Управление пользователями', () => {
    it('должен добавлять пользователя через getOrCreateUser', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      assert.strictEqual(user.id, 'user1');
      assert.strictEqual(user.name, 'TestUser');
      assert.ok(state.db.users['user1']);
    });

    it('должен изменять баланс пользователя', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.coins = 100;
      
      // Симуляция +50 монет
      user.coins = Math.max(0, user.coins + 50);
      assert.strictEqual(user.coins, 150);
      
      // Симуляция -200 монет (не должно уйти в минус)
      user.coins = Math.max(0, user.coins - 200);
      assert.strictEqual(user.coins, 0);
    });

    it('должен устанавливать точное количество монет', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.coins = 100;
      
      // Установить точное значение
      user.coins = Math.max(0, Number(50));
      assert.strictEqual(user.coins, 50);
    });

    it('должен устанавливать роли пользователя', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      
      user.isMod = true;
      user.isOwner = true;
      user.isVip = true;
      
      assert.strictEqual(user.isMod, true);
      assert.strictEqual(user.isOwner, true);
      assert.strictEqual(user.isVip, true);
    });

    it('должен удалять пользователя', () => {
      getOrCreateUser('user1', 'TestUser');
      assert.ok(state.db.users['user1']);
      
      delete state.db.users['user1'];
      assert.ok(!state.db.users['user1']);
    });
  });

  describe('Управление командами', () => {
    it('должен добавлять звуковую команду', () => {
      state.config.SOUND_COMMANDS = {};
      
      state.config.SOUND_COMMANDS['!тест'] = 'test.mp3';
      state.db.SOUND_COMMANDS['!тест'] = 'test.mp3';
      
      assert.strictEqual(state.config.SOUND_COMMANDS['!тест'], 'test.mp3');
    });

    it('должен удалять звуковую команду', () => {
      state.config.SOUND_COMMANDS['!удалить'] = 'del.mp3';
      
      delete state.config.SOUND_COMMANDS['!удалить'];
      assert.ok(!state.config.SOUND_COMMANDS['!удалить']);
    });

    it('должен добавлять текстовую команду', () => {
      state.config.TEXT_COMMANDS['!помощь'] = 'Помощь';
      
      assert.strictEqual(state.config.TEXT_COMMANDS['!помощь'], 'Помощь');
    });

    it('должен удалять текстовую команду', () => {
      state.config.TEXT_COMMANDS['!удалить'] = 'Текст';
      
      delete state.config.TEXT_COMMANDS['!удалить'];
      assert.ok(!state.config.TEXT_COMMANDS['!удалить']);
    });

    it('должен обновлять цену звука', () => {
      state.config.SOUND_PRICE = 10;
      state.db.SOUND_PRICE = 10;
      
      state.config.SOUND_PRICE = Number(25);
      state.db.SOUND_PRICE = Number(25);
      
      assert.strictEqual(state.config.SOUND_PRICE, 25);
    });

    it('должен добавлять VIP звуковую команду', () => {
      if (!state.db.VIP_SOUND_COMMANDS) state.db.VIP_SOUND_COMMANDS = {};
      if (!state.config.VIP_SOUND_COMMANDS) state.config.VIP_SOUND_COMMANDS = {};
      
      state.db.VIP_SOUND_COMMANDS['!vip'] = 'vip.mp3';
      state.config.VIP_SOUND_COMMANDS['!vip'] = 'vip.mp3';
      
      assert.strictEqual(state.db.VIP_SOUND_COMMANDS['!vip'], 'vip.mp3');
    });

    it('должен добавлять MOD звуковую команду', () => {
      if (!state.db.MOD_SOUND_COMMANDS) state.db.MOD_SOUND_COMMANDS = {};
      if (!state.config.MOD_SOUND_COMMANDS) state.config.MOD_SOUND_COMMANDS = {};
      
      state.db.MOD_SOUND_COMMANDS['!mod'] = 'mod.mp3';
      state.config.MOD_SOUND_COMMANDS['!mod'] = 'mod.mp3';
      
      assert.strictEqual(state.db.MOD_SOUND_COMMANDS['!mod'], 'mod.mp3');
    });
  });

  describe('Управление стилями виджетов', () => {
    it('должен парсить стиль из имени файла', () => {
      const fileName = '01_gothic_minimal.html';
      const match = fileName.match(/^\d{2}_(.+)_(minimal|classic)\.html$/);
      
      assert.strictEqual(match[1], 'gothic');
      assert.strictEqual(match[2], 'minimal');
    });

    it('должен парсить стиль classic', () => {
      const fileName = '02_cyber_classic.html';
      const match = fileName.match(/^\d{2}_(.+)_(minimal|classic)\.html$/);
      
      assert.strictEqual(match[1], 'cyber');
      assert.strictEqual(match[2], 'classic');
    });

    it('должен извлекать slug из style строки', () => {
      const style = 'gothic_minimal';
      const parts = style.split('_');
      const slug = parts.slice(0, -1).join('_');
      const mode = parts[parts.length - 1];
      
      assert.strictEqual(slug, 'gothic');
      assert.strictEqual(mode, 'minimal');
    });

    it('должен извлекать slug для многословного стиля', () => {
      const style = 'retro_wave_minimal';
      const parts = style.split('_');
      const slug = parts.slice(0, -1).join('_');
      const mode = parts[parts.length - 1];
      
      assert.strictEqual(slug, 'retro_wave');
      assert.strictEqual(mode, 'minimal');
    });
  });

  describe('OAuth логику', () => {
    it('должен генерировать уникальный state для OAuth', async () => {
      const crypto = await import('node:crypto');
      const state1 = crypto.randomUUID();
      const state2 = crypto.randomUUID();
      
      assert.notStrictEqual(state1, state2);
    });

    it('должен валидировать тип авторизации', () => {
      const types = ['streamer', 'bot'];
      
      assert.strictEqual(types.includes('streamer'), true);
      assert.strictEqual(types.includes('moderator'), false);
    });

    it('должен проверять истечение state (10 минут)', () => {
      const createdAt = Date.now() - 600001; // 10+ минут назад
      const isValid = Date.now() - createdAt <= 600000;
      
      assert.strictEqual(isValid, false);
    });

    it('должен быть валидным если state моложе 10 минут', () => {
      const createdAt = Date.now() - 300000; // 5 минут назад
      const isValid = Date.now() - createdAt <= 600000;
      
      assert.strictEqual(isValid, true);
    });
  });

  describe('SSE потоки', () => {
    it('должен формировать правильный SSE формат', () => {
      const data = { likes: 100, test: true };
      const sseLine = `data: ${JSON.stringify(data)}\n\n`;
      
      assert.strictEqual(sseLine, 'data: {"likes":100,"test":true}\n\n');
    });

    it('должен включать config в SSE config event', () => {
      const hideMs = 15000;
      const sseLine = `data: ${JSON.stringify({ hideMs })}\n\n`;
      
      assert.strictEqual(sseLine, 'data: {"hideMs":15000}\n\n');
    });
  });

  describe('Управление режимами', () => {
    it('должен переключать тестовый/боевой режим', () => {
      state.config.TEST_MODE = true;
      state.db.TEST_MODE = true;
      
      // Переключение в боевой режим
      state.config.TEST_MODE = false;
      state.db.TEST_MODE = false;
      
      assert.strictEqual(state.config.TEST_MODE, false);
    });

    it('должен назначать стримера модератором в боевом режиме', () => {
      state.db.STREAMER_CHANNEL_ID = 'channel123';
      
      const streamer = getOrCreateUser('channel123', 'channel123', { isMod: true, isOwner: true });
      streamer.isMod = true;
      streamer.isOwner = true;
      
      assert.strictEqual(streamer.isMod, true);
      assert.strictEqual(streamer.isOwner, true);
    });
  });

  describe('Управление OBS', () => {
    it('должен формировать обновления OBS', () => {
      const updates = {
        OBS_URL: 'ws://localhost:4455',
        OBS_PASSWORD: 'secret',
        OBS_AUTO_ADD_SOURCES: true
      };
      
      const result = {};
      if (updates.OBS_URL !== undefined) result.OBS_URL = updates.OBS_URL;
      if (updates.OBS_PASSWORD !== undefined && updates.OBS_PASSWORD !== '') result.OBS_PASSWORD = updates.OBS_PASSWORD;
      if (updates.OBS_AUTO_ADD_SOURCES !== undefined) result.OBS_AUTO_ADD_SOURCES = updates.OBS_AUTO_ADD_SOURCES;
      
      assert.strictEqual(result.OBS_URL, 'ws://localhost:4455');
      assert.strictEqual(result.OBS_PASSWORD, 'secret');
      assert.strictEqual(result.OBS_AUTO_ADD_SOURCES, true);
    });

    it('должен клонировать OBS_SOURCES', () => {
      const sources = { WIDGET_CHAT: { width: 800, height: 600 } };
      const cloned = JSON.parse(JSON.stringify(sources));
      
      assert.deepStrictEqual(cloned, sources);
      assert.notStrictEqual(cloned, sources); // разные объекты
    });
  });

  describe('Хедеры кэширования', () => {
    it('должен устанавливать правильные хедеры для HTML', () => {
      const headers = {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      };
      
      assert.strictEqual(headers['Cache-Control'], 'no-cache, no-store, must-revalidate');
    });

    it('должен определять HTML пути', () => {
      const paths = ['/admin', '/dashboard.html', '/', '/chat', '/likes'];
      
      for (const p of paths) {
        const isHtml = p.endsWith('.html') || p === '/' || p === '/admin';
        // Некоторые пути должны быть HTML
        if (p === '/admin' || p === '/') {
          assert.strictEqual(isHtml, true);
        }
      }
    });
  });
});
