import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addLog, getStatusSnapshot, shouldShowInChatWidget } from '../src/utils.js';
import { state } from '../src/state.js';

describe('Utils Module', () => {
  describe('addLog', () => {
    it('должен добавлять лог в state.logs', () => {
      const initialLength = state.logs.length;
      addLog('Тестовое сообщение', 'info');
      assert.strictEqual(state.logs.length, initialLength + 1);
      
      const lastLog = state.logs[state.logs.length - 1];
      assert.strictEqual(lastLog.text, 'Тестовое сообщение');
      assert.strictEqual(lastLog.type, 'info');
      assert.ok(lastLog.time);
    });

    it('должен поддерживать разные типы логов', () => {
      addLog('Сообщение успеха', 'success');
      addLog('Сообщение предупреждения', 'warn');
      addLog('Сообщение ошибки', 'error');
      
      const lastSuccess = state.logs[state.logs.length - 3];
      const lastWarn = state.logs[state.logs.length - 2];
      const lastError = state.logs[state.logs.length - 1];
      
      assert.strictEqual(lastSuccess.type, 'success');
      assert.strictEqual(lastWarn.type, 'warn');
      assert.strictEqual(lastError.type, 'error');
    });

    it('должен ограничивать размер лога 200 записями', () => {
      // Добавляем много логов
      for (let i = 0; i < 205; i++) {
        addLog(`Лог ${i}`, 'info');
      }
      assert.ok(state.logs.length <= 200, `Ожидалось <= 200, получено ${state.logs.length}`);
    });
  });

  describe('getStatusSnapshot', () => {
    it('должен возвращать снимок состояния', () => {
      state.db = { likes: 150 };
      state.ytConnected = true;
      state.twitchConnected = false;
      state.vkplayConnected = false;
      state.obsConnected = true;
      state.config = { TEST_MODE: true };
      state.giveaway = { active: false };

      const snapshot = getStatusSnapshot();
      
      assert.strictEqual(snapshot.likes, 150);
      assert.strictEqual(snapshot.ytConnected, true);
      assert.strictEqual(snapshot.twitchConnected, false);
      assert.strictEqual(snapshot.vkplayConnected, false);
      assert.strictEqual(snapshot.obsConnected, true);
      assert.strictEqual(snapshot.testMode, true);
      assert.strictEqual(snapshot.giveawayActive, false);
    });
  });

  describe('shouldShowInChatWidget', () => {
    it('должен возвращать true для обычного текста', () => {
      assert.strictEqual(shouldShowInChatWidget('Привет всем!'), true);
    });

    it('должен возвращать false для команд', () => {
      assert.strictEqual(shouldShowInChatWidget('!баланс'), false);
      assert.strictEqual(shouldShowInChatWidget('!команды'), false);
    });

    it('должен возвращать false для триггера раздачи', () => {
      state.config = { GIVEAWAY_TRIGGER: '+' };
      assert.strictEqual(shouldShowInChatWidget('+'), false);
    });

    it('должен возвращать false для пустого текста', () => {
      assert.strictEqual(shouldShowInChatWidget(''), false);
      assert.strictEqual(shouldShowInChatWidget(null), false);
    });
  });
});
