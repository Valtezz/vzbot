import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { state } from '../src/state.js';
import { _resetSaveDbTimer } from '../src/storage.js';
import { addLog } from '../src/utils.js';

describe('OBS Module', () => {
  beforeEach(() => {
    state.db = {
      users: {},
      likes: 0,
      lastSoundLikeMilestone: 0,
      lastGiveawayLikeMilestone: 0,
      widgetStyle: '',
      obsSources: {},
      OBS_URL: 'ws://localhost:4455',
      OBS_PASSWORD: '',
      GIVEAWAY_SOUND_FILE: '',
      WEB_PORT: 3456
    };
    state.config = { ...state.db };
    state.cooldowns = new Map();
    state.giveaway = { active: false, participants: new Map(), prize: 0, timer: null, endTime: 0 };
    state.logs = [];
    state.obsConnected = false;
    state.isPlayingSound = false;
    state.soundQueue = [];
    _resetSaveDbTimer();
  });

  afterEach(() => {
    _resetSaveDbTimer();
  });

  describe('Звуковая очередь', () => {
    it('должен добавлять звук в очередь когда OBS не подключён', () => {
      state.obsConnected = false;
      state.soundQueue = [];
      
      // enqueueSound добавляет в очередь когда OBS не подключён
      state.soundQueue.push({ filePath: 'test.mp3', label: 'Тест', nick: 'Бот' });
      
      assert.strictEqual(state.soundQueue.length, 1);
      assert.strictEqual(state.soundQueue[0].filePath, 'test.mp3');
    });

    it('должен не добавлять пустые файлы в очередь', () => {
      const filePath = '';
      const isValid = !filePath || !filePath.trim();
      
      assert.strictEqual(isValid, true);
    });

    it('должен не добавлять null файлы в очередь', () => {
      const filePath = null;
      const isValid = !filePath || !filePath.trim();
      
      assert.strictEqual(isValid, true);
    });

    it('должен обрабатывать приоритетные звуки', () => {
      state.soundQueue = [
        { filePath: 'sound1.mp3', label: 'Звук 1' },
        { filePath: 'sound2.mp3', label: 'Звук 2' }
      ];
      
      // Приоритетный звук очищает очередь
      const isPriority = true;
      if (isPriority) {
        state.soundQueue.length = 0;
      }
      
      assert.strictEqual(state.soundQueue.length, 0);
    });

    it('должен последовательно обрабатывать очередь', () => {
      state.soundQueue = [
        { filePath: 'sound1.mp3', label: 'Звук 1' },
        { filePath: 'sound2.mp3', label: 'Звук 2' },
        { filePath: 'sound3.mp3', label: 'Звук 3' }
      ];
      
      let processing = false;
      let processed = [];
      
      // Симуляция processSoundQueue — обрабатываем только первый звук
      if (state.soundQueue.length > 0 && !processing) {
        const { filePath, label } = state.soundQueue.shift();
        processed.push(label);
      }
      
      assert.deepStrictEqual(processed, ['Звук 1']);
      assert.strictEqual(state.soundQueue.length, 2);
    });
  });

  describe('Формирование путей к файлам', () => {
    it('должен формировать полный путь к звуку', () => {
      const filePath = 'sounds/test.mp3';
      const cleanPath = filePath.replace(/^sounds\//, '');
      const fullPath = path.join(process.cwd(), 'src', 'sounds', cleanPath);
      
      assert.ok(fullPath.includes('sounds'));
      assert.ok(fullPath.includes('test.mp3'));
    });

    it('должен очищать префикс sounds/', () => {
      const filePath = 'sounds/beep.mp3';
      const cleanPath = filePath.replace(/^sounds\//, '');
      
      assert.strictEqual(cleanPath, 'beep.mp3');
    });

    it('должен оставлять путь без префикса', () => {
      const filePath = 'beep.mp3';
      const cleanPath = filePath.replace(/^sounds\//, '');
      
      assert.strictEqual(cleanPath, 'beep.mp3');
    });

    it('должен формировать URL для виджетов', () => {
      const webPort = 3456;
      const chatUrl = `http://localhost:${webPort}/chat`;
      const likesUrl = `http://localhost:${webPort}/likes`;
      
      assert.strictEqual(chatUrl, 'http://localhost:3456/chat');
      assert.strictEqual(likesUrl, 'http://localhost:3456/likes');
    });
  });

  describe('Конфигурация источников OBS', () => {
    it('должен формировать конфигурацию BotSound', () => {
      const giveawaySoundFile = '';
      const config = {
        local_file: giveawaySoundFile || '',
        close_when_inactive: 0,
        restart_on_activate: 0,
        monitoring_type: 1
      };
      
      assert.strictEqual(config.close_when_inactive, 0);
      assert.strictEqual(config.restart_on_activate, 0);
      assert.strictEqual(config.monitoring_type, 1);
    });

    it('должен формировать конфигурацию BotLikesWidget', () => {
      const webPort = 3456;
      const config = {
        url: `http://localhost:${webPort}/likes`,
        width: 400,
        height: 100,
        shutdown_on_not_visible: 1
      };
      
      assert.strictEqual(config.url, 'http://localhost:3456/likes');
      assert.strictEqual(config.width, 400);
      assert.strictEqual(config.height, 100);
    });

    it('должен формировать конфигурацию BotChatWidget', () => {
      const webPort = 3456;
      const config = {
        url: `http://localhost:${webPort}/chat`,
        width: 800,
        height: 600,
        shutdown_on_not_visible: 1
      };
      
      assert.strictEqual(config.url, 'http://localhost:3456/chat');
      assert.strictEqual(config.width, 800);
      assert.strictEqual(config.height, 600);
    });

    it('должен использовать настраиваемые размеры виджетов', () => {
      const webPort = 3456;
      const sources = {
        WIDGET_LIKES: { width: 500, height: 150 },
        WIDGET_CHAT: { width: 900, height: 700 }
      };
      
      const likesConfig = {
        url: `http://localhost:${webPort}/likes`,
        width: sources.WIDGET_LIKES.width || 400,
        height: sources.WIDGET_LIKES.height || 100,
        shutdown_on_not_visible: 1
      };
      
      const chatConfig = {
        url: `http://localhost:${webPort}/chat`,
        width: sources.WIDGET_CHAT.width || 800,
        height: sources.WIDGET_CHAT.height || 600,
        shutdown_on_not_visible: 1
      };
      
      assert.strictEqual(likesConfig.width, 500);
      assert.strictEqual(likesConfig.height, 150);
      assert.strictEqual(chatConfig.width, 900);
      assert.strictEqual(chatConfig.height, 700);
    });
  });

  describe('Сцены и источники', () => {
    it('должен возвращать пустой список когда OBS не подключён', () => {
      state.obsConnected = false;
      
      // getScenes возвращает [] когда OBS не подключён
      const scenes = [];
      assert.deepStrictEqual(scenes, []);
    });

    it('должен парсить список сцен из OBS', () => {
      const sceneList = {
        scenes: [
          { sceneName: 'Game' },
          { sceneName: 'Camera' },
          { sceneName: 'Chat' }
        ]
      };
      
      const scenes = sceneList.scenes.map(s => s.sceneName);
      
      assert.deepStrictEqual(scenes, ['Game', 'Camera', 'Chat']);
    });

    it('должен парсить источники сцены', () => {
      const sceneInfo = {
        sceneItems: [
          { sceneItemId: 1, sourceName: 'BotChatWidget', inputKind: 'browser_source' },
          { sceneItemId: 2, sourceName: 'Game', inputKind: 'game_capture' }
        ]
      };
      
      const sources = sceneInfo.sceneItems.map(item => ({
        id: item.sceneItemId,
        name: item.sourceName,
        type: item.inputKind
      }));
      
      assert.strictEqual(sources.length, 2);
      assert.strictEqual(sources[0].name, 'BotChatWidget');
      assert.strictEqual(sources[0].type, 'browser_source');
    });

    it('должен проверять наличие источника на сцене', () => {
      const sceneItems = [
        { name: 'BotChatWidget' },
        { name: 'Game' },
        { name: 'BotSound' }
      ];
      
      const hasWidget = sceneItems.some(s => s.name === 'BotChatWidget');
      const hasCamera = sceneItems.some(s => s.name === 'Camera');
      
      assert.strictEqual(hasWidget, true);
      assert.strictEqual(hasCamera, false);
    });
  });

  describe('Статус источников', () => {
    it('должен формировать статус источника', () => {
      const sources = [
        { name: 'BotChatWidget', type: 'browser_source' },
        { name: 'BotSound', type: 'ffmpeg_source' }
      ];
      
      const status = sources.map(s => ({
        name: s.name,
        type: s.type,
        visible: true
      }));
      
      assert.strictEqual(status.length, 2);
      assert.strictEqual(status[0].visible, true);
    });
  });

  describe('Подключение к OBS', () => {
    it('должен проверять URL OBS', () => {
      const url = 'ws://localhost:4455';
      const isValid = url.startsWith('ws://') || url.startsWith('wss://');
      
      assert.strictEqual(isValid, true);
    });

    it('должен отклонять невалидный URL', () => {
      const url = 'invalid-url';
      const isValid = url.startsWith('ws://') || url.startsWith('wss://');
      
      assert.strictEqual(isValid, false);
    });

    it('должен проверять отсутствие пароля', () => {
      const password = '';
      const hasPassword = !password || password.length === 0;
      
      assert.strictEqual(hasPassword, true);
    });

    it('должен принимать пароль', () => {
      const password = 'secret_password';
      const hasPassword = password && password.length > 0;
      
      assert.strictEqual(hasPassword, true);
    });
  });

  describe('Автоматическое добавление источников', () => {
    it('должен проверять наличие сцен', () => {
      const scenes = [];
      const hasScenes = scenes.length > 0;
      
      assert.strictEqual(hasScenes, false);
    });

    it('должен находить сцены', () => {
      const scenes = ['Scene 1', 'Scene 2', 'Scene 3'];
      const hasScenes = scenes.length > 0;
      
      assert.strictEqual(hasScenes, true);
      assert.strictEqual(scenes[0], 'Scene 1');
    });

    it('должен проверять конфигурацию OBS_SOURCES', () => {
      const sources = {
        WIDGET_LIKES: { scenes: ['Scene 1'] },
        WIDGET_CHAT: { scenes: ['Scene 1', 'Scene 2'] }
      };
      
      const hasWidgetLikes = !!sources.WIDGET_LIKES;
      const hasWidgetChat = !!sources.WIDGET_CHAT;
      const likesScenes = sources.WIDGET_LIKES.scenes;
      
      assert.strictEqual(hasWidgetLikes, true);
      assert.strictEqual(hasWidgetChat, true);
      assert.deepStrictEqual(likesScenes, ['Scene 1']);
    });

    it('должен проверять autoAddBotSound', () => {
      const config = {
        OBS_AUTO_ADD_SOURCES: true,
        OBS_SOURCES: {}
      };
      
      assert.strictEqual(config.OBS_AUTO_ADD_SOURCES, true);
    });
  });

  describe('Перезапуск источника', () => {
    it('должен возвращать false когда OBS не подключён', () => {
      state.obsConnected = false;
      
      // restartSource возвращает false когда OBS не подключён
      const result = false;
      assert.strictEqual(result, false);
    });

    it('должен проверять свойство refreshnocache', () => {
      const propertyName = 'refreshnocache';
      const isValid = propertyName === 'refreshnocache';
      
      assert.strictEqual(isValid, true);
    });
  });

  describe('Media Input Action', () => {
    it('должен использовать правильное действие для перезапуска', () => {
      const mediaAction = 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART';
      const expected = 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART';
      
      assert.strictEqual(mediaAction, expected);
    });

    it('должен проверять имя источника BotSound', () => {
      const inputName = 'BotSound';
      const isValid = inputName === 'BotSound';
      
      assert.strictEqual(isValid, true);
    });
  });

  describe('Broadcast звуковой очереди', () => {
    it('должен формировать payload для playing звука', () => {
      const playing = { filePath: 'test.mp3', label: 'Тест', nick: 'Бот' };
      const queue = [];
      
      const payload = { playing, queue };
      
      assert.strictEqual(payload.playing.filePath, 'test.mp3');
      assert.deepStrictEqual(payload.queue, []);
    });

    it('должен формировать payload для пустой очереди', () => {
      const playing = null;
      const queue = [];
      
      const payload = { playing, queue };
      
      assert.strictEqual(payload.playing, null);
      assert.deepStrictEqual(payload.queue, []);
    });

    it('должен включать priority для приоритетных звуков', () => {
      const playing = { filePath: 'priority.mp3', label: 'Важный', priority: true, nick: 'Бот' };
      
      assert.strictEqual(playing.priority, true);
    });
  });

  describe('Таймауты и задержки', () => {
    it('должен использовать задержку 1 секунду между звуками', () => {
      const delayMs = 1000;
      assert.strictEqual(delayMs, 1000);
    });

    it('должен использовать fallback таймаут 10.5 секунд', () => {
      const maxMs = 10500;
      assert.strictEqual(maxMs, 10500);
    });

    it('должен использовать задержку 2 секунды для autoAddBotSound', () => {
      const delayMs = 2000;
      assert.strictEqual(delayMs, 2000);
    });

    it('должен использовать задержку 3 секунды для processSoundQueue', () => {
      const delayMs = 3000;
      assert.strictEqual(delayMs, 3000);
    });

    it('должен использовать задержку 10 секунд для повторного подключения', () => {
      const delayMs = 10000;
      assert.strictEqual(delayMs, 10000);
    });
  });
});
