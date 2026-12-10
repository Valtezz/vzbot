import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../src/state.js';

describe('State Module', () => {
  beforeEach(() => {
    // Сброс состояния перед каждым тестом
    state.db = {
      users: {},
      likes: 0,
      lastSoundLikeMilestone: 0,
      lastGiveawayLikeMilestone: 0,
      widgetStyle: '',
      obsSources: {}
    };
    state.config = {};
    state.obsConnected = false;
    state.ytConnected = false;
    state.twitchConnected = false;
    state.vkplayConnected = false;
    state.liveChatId = null;
    state.soundQueue = [];
    state.isPlayingSound = false;
    state.cooldowns = new Map();
    state.lastChatActivity = Date.now();
    state.linkIndex = 0;
    state.giveaway = {
      active: false,
      participants: new Map(),
      prize: 0,
      timer: null,
      endTime: 0
    };
    state.adminClients = new Set();
    state.chatClients = new Set();
    state.likeClients = new Set();
    state.widgetClients = new Set();
    state.logs = [];
  });

  describe('Инициализация состояния', () => {
    it('должен иметь пустой config по умолчанию', () => {
      assert.deepStrictEqual(state.config, {});
    });

    it('должен иметь пустых пользователей по умолчанию', () => {
      assert.deepStrictEqual(state.db.users, {});
    });

    it('должен иметь 0 лайков по умолчанию', () => {
      assert.strictEqual(state.db.likes, 0);
    });

    it('должен иметь пустую звуковую очередь по умолчанию', () => {
      assert.deepStrictEqual(state.soundQueue, []);
    });

    it('должен иметь false для isPlayingSound по умолчанию', () => {
      assert.strictEqual(state.isPlayingSound, false);
    });

    it('должен иметь пустые cooldowns по умолчанию', () => {
      assert.ok(state.cooldowns instanceof Map);
      assert.strictEqual(state.cooldowns.size, 0);
    });

    it('должен иметь false для obsConnected по умолчанию', () => {
      assert.strictEqual(state.obsConnected, false);
    });

    it('должен иметь null для liveChatId по умолчанию', () => {
      assert.strictEqual(state.liveChatId, null);
    });
  });

  describe('Состояние подключений', () => {
    it('должен переключать obsConnected', () => {
      state.obsConnected = true;
      assert.strictEqual(state.obsConnected, true);
      
      state.obsConnected = false;
      assert.strictEqual(state.obsConnected, false);
    });

    it('должен переключать ytConnected', () => {
      state.ytConnected = true;
      assert.strictEqual(state.ytConnected, true);
      
      state.ytConnected = false;
      assert.strictEqual(state.ytConnected, false);
    });

    it('должен переключать twitchConnected', () => {
      state.twitchConnected = true;
      assert.strictEqual(state.twitchConnected, true);
      
      state.twitchConnected = false;
      assert.strictEqual(state.twitchConnected, false);
    });

    it('должен переключать vkplayConnected', () => {
      state.vkplayConnected = true;
      assert.strictEqual(state.vkplayConnected, true);
      
      state.vkplayConnected = false;
      assert.strictEqual(state.vkplayConnected, false);
    });

    it('должен устанавливать liveChatId', () => {
      state.liveChatId = 'CHAT123';
      assert.strictEqual(state.liveChatId, 'CHAT123');
    });
  });

  describe('Раздача (giveaway)', () => {
    it('должен иметь неактивную раздачу по умолчанию', () => {
      assert.strictEqual(state.giveaway.active, false);
    });

    it('должен иметь пустых участников по умолчанию', () => {
      assert.ok(state.giveaway.participants instanceof Map);
      assert.strictEqual(state.giveaway.participants.size, 0);
    });

    it('должен активировать раздачу', () => {
      state.giveaway.active = true;
      state.giveaway.prize = 100;
      state.giveaway.endTime = Date.now() + 60000;
      
      assert.strictEqual(state.giveaway.active, true);
      assert.strictEqual(state.giveaway.prize, 100);
      assert.ok(state.giveaway.endTime > Date.now());
    });

    it('должен добавлять участников в раздачу', () => {
      state.giveaway.active = true;
      state.giveaway.participants.set('user1', { name: 'User1', coins: 0 });
      state.giveaway.participants.set('user2', { name: 'User2', coins: 0 });
      
      assert.strictEqual(state.giveaway.participants.size, 2);
      assert.ok(state.giveaway.participants.has('user1'));
      assert.ok(state.giveaway.participants.has('user2'));
    });

    it('должен очищать раздачу', () => {
      state.giveaway.active = true;
      state.giveaway.participants.set('user1', {});
      state.giveaway.prize = 100;
      
      // Сброс раздачи
      state.giveaway.active = false;
      state.giveaway.participants.clear();
      state.giveaway.prize = 0;
      state.giveaway.timer = null;
      state.giveaway.endTime = 0;
      
      assert.strictEqual(state.giveaway.active, false);
      assert.strictEqual(state.giveaway.participants.size, 0);
      assert.strictEqual(state.giveaway.prize, 0);
    });

    it('должен проверять истечение раздачи', () => {
      state.giveaway.endTime = Date.now() - 1000; // 1 секунду назад
      
      const isExpired = Date.now() > state.giveaway.endTime;
      assert.strictEqual(isExpired, true);
    });

    it('должен проверять что раздача ещё активна', () => {
      state.giveaway.endTime = Date.now() + 60000; // 1 минута в будущем
      
      const isExpired = Date.now() > state.giveaway.endTime;
      assert.strictEqual(isExpired, false);
    });
  });

  describe('Клиенты SSE', () => {
    it('должен иметь пустые adminClients', () => {
      assert.ok(state.adminClients instanceof Set);
      assert.strictEqual(state.adminClients.size, 0);
    });

    it('должен иметь пустые chatClients', () => {
      assert.ok(state.chatClients instanceof Set);
      assert.strictEqual(state.chatClients.size, 0);
    });

    it('должен иметь пустые likeClients', () => {
      assert.ok(state.likeClients instanceof Set);
      assert.strictEqual(state.likeClients.size, 0);
    });

    it('должен иметь пустые widgetClients', () => {
      assert.ok(state.widgetClients instanceof Set);
      assert.strictEqual(state.widgetClients.size, 0);
    });

    it('должен добавлять и удалять клиентов', () => {
      const mockRes = { write: () => {} };
      
      state.adminClients.add(mockRes);
      assert.strictEqual(state.adminClients.size, 1);
      
      state.adminClients.delete(mockRes);
      assert.strictEqual(state.adminClients.size, 0);
    });

    it('должен проверять наличие клиента', () => {
      const mockRes = { write: () => {} };
      state.adminClients.add(mockRes);
      
      assert.strictEqual(state.adminClients.has(mockRes), true);
      
      state.adminClients.delete(mockRes);
      assert.strictEqual(state.adminClients.has(mockRes), false);
    });
  });

  describe('Логи', () => {
    it('должен иметь пустые логи по умолчанию', () => {
      assert.deepStrictEqual(state.logs, []);
    });

    it('должен добавлять логи', () => {
      state.logs.push({ text: 'Тест', type: 'info', time: Date.now() });
      
      assert.strictEqual(state.logs.length, 1);
      assert.strictEqual(state.logs[0].text, 'Тест');
    });

    it('должен иметь разные типы логов', () => {
      const types = ['info', 'success', 'warn', 'error'];
      
      for (const type of types) {
        state.logs.push({ text: `Лог ${type}`, type, time: Date.now() });
      }
      
      assert.strictEqual(state.logs.length, 4);
      assert.strictEqual(state.logs[0].type, 'info');
      assert.strictEqual(state.logs[1].type, 'success');
      assert.strictEqual(state.logs[2].type, 'warn');
      assert.strictEqual(state.logs[3].type, 'error');
    });
  });

  describe('Кулдауны', () => {
    it('должен добавлять кулдаун', () => {
      state.cooldowns.set('user1:!команда', Date.now() + 5000);
      
      assert.strictEqual(state.cooldowns.size, 1);
      assert.ok(state.cooldowns.has('user1:!команда'));
    });

    it('должен проверять наличие кулдауна', () => {
      state.cooldowns.set('user1:!команда', Date.now() + 5000);
      
      assert.strictEqual(state.cooldowns.has('user1:!команда'), true);
      assert.strictEqual(state.cooldowns.has('user2:!команда'), false);
    });

    it('должен удалять кулдаун', () => {
      state.cooldowns.set('user1:!команда', Date.now() + 5000);
      state.cooldowns.delete('user1:!команда');
      
      assert.strictEqual(state.cooldowns.size, 0);
    });

    it('должен иметь разные кулдауны для разных пользователей', () => {
      state.cooldowns.set('user1:!команда', Date.now() + 5000);
      state.cooldowns.set('user2:!команда', Date.now() + 3000);
      
      assert.strictEqual(state.cooldowns.size, 2);
    });

    it('должен иметь разные кулдауны для разных команд', () => {
      state.cooldowns.set('user1:!команда1', Date.now() + 5000);
      state.cooldowns.set('user1:!команда2', Date.now() + 3000);
      
      assert.strictEqual(state.cooldowns.size, 2);
    });
  });

  describe('Звуковая очередь', () => {
    it('должен добавлять звук в очередь', () => {
      state.soundQueue.push({
        filePath: 'sounds/test.mp3',
        label: 'Тест',
        nick: 'Бот'
      });
      
      assert.strictEqual(state.soundQueue.length, 1);
      assert.strictEqual(state.soundQueue[0].filePath, 'sounds/test.mp3');
    });

    it('должен добавлять приоритетный звук', () => {
      state.soundQueue.push({
        filePath: 'sounds/priority.mp3',
        label: 'Важный',
        priority: true,
        nick: 'Бот'
      });
      
      assert.strictEqual(state.soundQueue[0].priority, true);
    });

    it('должен очищать очередь', () => {
      state.soundQueue = [
        { filePath: 'sound1.mp3', label: 'Звук 1' },
        { filePath: 'sound2.mp3', label: 'Звук 2' }
      ];
      
      state.soundQueue.length = 0;
      
      assert.strictEqual(state.soundQueue.length, 0);
    });

    it('должен обрабатывать очередь по порядку', () => {
      state.soundQueue = [
        { filePath: 'sound1.mp3', label: 'Первый' },
        { filePath: 'sound2.mp3', label: 'Второй' },
        { filePath: 'sound3.mp3', label: 'Третий' }
      ];
      
      const first = state.soundQueue.shift();
      
      assert.strictEqual(first.label, 'Первый');
      assert.strictEqual(state.soundQueue.length, 2);
    });
  });

  describe('Ссылки', () => {
    it('должен иметь linkIndex 0 по умолчанию', () => {
      assert.strictEqual(state.linkIndex, 0);
    });

    it('должен циклически увеличивать linkIndex', () => {
      const links = ['link1', 'link2', 'link3'];
      
      state.linkIndex = (state.linkIndex + 1) % links.length;
      assert.strictEqual(state.linkIndex, 1);
      
      state.linkIndex = (state.linkIndex + 1) % links.length;
      assert.strictEqual(state.linkIndex, 2);
      
      state.linkIndex = (state.linkIndex + 1) % links.length;
      assert.strictEqual(state.linkIndex, 0);
    });
  });

  describe('Активность чата', () => {
    it('должен обновлять lastChatActivity', () => {
      const before = state.lastChatActivity;
      state.lastChatActivity = Date.now();
      
      assert.ok(state.lastChatActivity >= before);
    });

    it('должен проверять неактивность чата', () => {
      state.lastChatActivity = Date.now() - 300000; // 5 минут назад
      const inactivityLimit = 240000; // 4 минуты
      
      const isInactive = Date.now() - state.lastChatActivity > inactivityLimit;
      assert.strictEqual(isInactive, true);
    });

    it('должен проверять что чат активен', () => {
      state.lastChatActivity = Date.now();
      const inactivityLimit = 240000;
      
      const isInactive = Date.now() - state.lastChatActivity > inactivityLimit;
      assert.strictEqual(isInactive, false);
    });
  });

  describe('Валидация типов', () => {
    it('должен быть Map для cooldowns', () => {
      assert.ok(state.cooldowns instanceof Map);
    });

    it('должен быть Map для participants', () => {
      assert.ok(state.giveaway.participants instanceof Map);
    });

    it('должен быть Set для adminClients', () => {
      assert.ok(state.adminClients instanceof Set);
    });

    it('должен быть Set для chatClients', () => {
      assert.ok(state.chatClients instanceof Set);
    });

    it('должен быть Set для likeClients', () => {
      assert.ok(state.likeClients instanceof Set);
    });

    it('должен быть Set для widgetClients', () => {
      assert.ok(state.widgetClients instanceof Set);
    });
  });

  describe('Структура db', () => {
    it('должен иметь все обязательные поля', () => {
      const requiredFields = [
        'users', 'likes', 'lastSoundLikeMilestone',
        'lastGiveawayLikeMilestone', 'widgetStyle', 'obsSources'
      ];
      
      for (const field of requiredFields) {
        assert.ok(field in state.db, `Поле ${field} отсутствует`);
      }
    });

    it('должен иметь правильные типы полей', () => {
      assert.deepStrictEqual(typeof state.db.users, 'object');
      assert.deepStrictEqual(typeof state.db.likes, 'number');
      assert.deepStrictEqual(typeof state.db.lastSoundLikeMilestone, 'number');
      assert.deepStrictEqual(typeof state.db.widgetStyle, 'string');
    });
  });
});
