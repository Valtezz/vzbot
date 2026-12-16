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
    it('должен возвращать false если кулдаун истёк', async () => {
      const result = await checkCooldown('user1', '!тест');
      assert.strictEqual(result, false);
    });

    it('должен возвращать true если кулдаун не истёк', async () => {
      // Первое вызов — кулдаун устанавливается
      await checkCooldown('user1', '!тест');
      
      // Второй вызов сразу — должен вернуть true
      const result = await checkCooldown('user1', '!тест');
      assert.strictEqual(result, true);
    });

    it('должен иметь разные кулдауны для разных пользователей', async () => {
      await checkCooldown('user1', '!тест');
      
      const result1 = await checkCooldown('user1', '!тест');
      const result2 = await checkCooldown('user2', '!тест');
      
      assert.strictEqual(result1, true);
      assert.strictEqual(result2, false);
    });

    it('должен иметь разные кулдауны для разных команд', async () => {
      await checkCooldown('user1', '!команда1');
      
      const result1 = await checkCooldown('user1', '!команда1');
      const result2 = await checkCooldown('user1', '!команда2');
      
      assert.strictEqual(result1, true);
      assert.strictEqual(result2, false);
    });

    it('должен сбрасывать кулдаун после истечения', async () => {
      await checkCooldown('user1', '!тест');
      
      // Ждём 5.1 секунды
      await new Promise(resolve => setTimeout(resolve, 5100));
      
      const result = await checkCooldown('user1', '!тест');
      assert.strictEqual(result, false);
    });
  });

  describe('handleGiveawayTrigger', () => {
    it('должен возвращать false если раздача не активна', async () => {
      state.giveaway.active = false;
      const user = { name: 'TestUser' };
      const result = await handleGiveawayTrigger('user1', user, '+');
      assert.strictEqual(result, false);
    });

    it('должен возвращать false если текст не триггер', async () => {
      state.giveaway.active = true;
      const user = { name: 'TestUser' };
      const result = await handleGiveawayTrigger('user1', user, 'привет');
      assert.strictEqual(result, false);
    });

    it('должен добавлять участника при активном триггере', async () => {
      state.giveaway.active = true;
      const user = { name: 'TestUser', coins: 0 };
      
      const result = await handleGiveawayTrigger('user1', user, '+');
      assert.strictEqual(result, true);
      assert.ok(state.giveaway.participants.has('user1'));
    });

    it('должен предотвращать повторное участие', async () => {
      state.giveaway.active = true;
      const user = { name: 'TestUser', coins: 0 };
      
      // Первое участие
      await handleGiveawayTrigger('user1', user, '+');
      
      // Повторное участие
      const result = await handleGiveawayTrigger('user1', user, '+');
      assert.strictEqual(result, true);
      // Участник должен быть только один
      assert.strictEqual(state.giveaway.participants.size, 1);
    });

    it('долженallowать разных участников', async () => {
      state.giveaway.active = true;
      const user1 = { name: 'User1', coins: 0 };
      const user2 = { name: 'User2', coins: 0 };
      
      await handleGiveawayTrigger('user1', user1, '+');
      await handleGiveawayTrigger('user2', user2, '+');
      
      assert.strictEqual(state.giveaway.participants.size, 2);
      assert.ok(state.giveaway.participants.has('user1'));
      assert.ok(state.giveaway.participants.has('user2'));
    });
  });
});
