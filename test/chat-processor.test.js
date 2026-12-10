import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCooldown, handleGiveawayTrigger } from '../src/chat-processor.js';
import { state } from '../src/state.js';
import { saveDb } from '../src/storage.js';

// Моки для зависимостей
let mockSendChatMessage = null;
let mockAddLog = null;
let mockBroadcastAdmin = null;
let mockBroadcastWidgetState = null;

describe('Chat Processor Module', () => {
  beforeEach(() => {
    // Сброс состояния
    state.cooldowns = new Map();
    state.giveaway = { active: false, participants: new Map(), prize: 0, timer: null, endTime: 0 };
    state.config = { COMMAND_COOLDOWN_MS: 5000, GIVEAWAY_TRIGGER: '+' };
    state.db = { users: {} };
    
    mockSendChatMessage = null;
    mockAddLog = null;
    mockBroadcastAdmin = null;
    mockBroadcastWidgetState = null;
  });

  describe('checkCooldown', () => {
    it('должен возвращать false если кулдаун истёк', () => {
      const result = checkCooldown('user1', '!тест');
      assert.strictEqual(result, false);
    });

    it('должен возвращать true если кулдаун не истёк', () => {
      // Первое вызов — кулдаун устанавливается
      checkCooldown('user1', '!тест');
      
      // Второй вызов сразу — должен вернуть true
      const result = checkCooldown('user1', '!тест');
      assert.strictEqual(result, true);
    });

    it('должен иметь разные кулдауны для разных пользователей', () => {
      checkCooldown('user1', '!тест');
      
      const result1 = checkCooldown('user1', '!тест');
      const result2 = checkCooldown('user2', '!тест');
      
      assert.strictEqual(result1, true);
      assert.strictEqual(result2, false);
    });

    it('должен иметь разные кулдауны для разных команд', () => {
      checkCooldown('user1', '!команда1');
      
      const result1 = checkCooldown('user1', '!команда1');
      const result2 = checkCooldown('user1', '!команда2');
      
      assert.strictEqual(result1, true);
      assert.strictEqual(result2, false);
    });

    it('должен сбрасывать кулдаун после истечения', async () => {
      checkCooldown('user1', '!тест');
      
      // Ждём 5.1 секунды
      await new Promise(resolve => setTimeout(resolve, 5100));
      
      const result = checkCooldown('user1', '!тест');
      assert.strictEqual(result, false);
    });
  });

  describe('handleGiveawayTrigger', () => {
    it('должен возвращать false если раздача не активна', () => {
      state.giveaway.active = false;
      const user = { name: 'TestUser' };
      const result = handleGiveawayTrigger('user1', user, '+');
      assert.strictEqual(result, false);
    });

    it('должен возвращать false если текст не триггер', () => {
      state.giveaway.active = true;
      const user = { name: 'TestUser' };
      const result = handleGiveawayTrigger('user1', user, 'привет');
      assert.strictEqual(result, false);
    });

    it('должен добавлять участника при активном триггере', () => {
      state.giveaway.active = true;
      const user = { name: 'TestUser', coins: 0 };
      
      const result = handleGiveawayTrigger('user1', user, '+');
      assert.strictEqual(result, true);
      assert.ok(state.giveaway.participants.has('user1'));
    });

    it('должен предотвращать повторное участие', () => {
      state.giveaway.active = true;
      const user = { name: 'TestUser', coins: 0 };
      
      // Первое участие
      handleGiveawayTrigger('user1', user, '+');
      
      // Повторное участие
      const result = handleGiveawayTrigger('user1', user, '+');
      assert.strictEqual(result, true);
      // Участник должен быть только один
      assert.strictEqual(state.giveaway.participants.size, 1);
    });

    it('должен允许ать разных участников', () => {
      state.giveaway.active = true;
      const user1 = { name: 'User1', coins: 0 };
      const user2 = { name: 'User2', coins: 0 };
      
      handleGiveawayTrigger('user1', user1, '+');
      handleGiveawayTrigger('user2', user2, '+');
      
      assert.strictEqual(state.giveaway.participants.size, 2);
      assert.ok(state.giveaway.participants.has('user1'));
      assert.ok(state.giveaway.participants.has('user2'));
    });
  });
});
