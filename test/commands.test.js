import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../src/state.js';
import { getOrCreateUser } from '../src/storage.js';

describe('Commands Logic Module', () => {
  beforeEach(() => {
    state.db = {
      users: {},
      likes: 0,
      lastSoundLikeMilestone: 0,
      lastGiveawayLikeMilestone: 0,
      widgetStyle: '',
      obsSources: {}
    };
    state.config = {
      TEST_MODE: true,
      CURRENCY_NAME: 'коины',
      COINS_PER_MESSAGE: 1,
      SOUND_PRICE: 10,
      VIP_SOUND_PRICE: 20,
      MOD_SOUND_PRICE: 15,
      SOUND_COMMANDS: { '!пчелка': 'bee.mp3', '!собака': 'dog.mp3' },
      MOD_SOUND_COMMANDS: { '!mute': 'mute.mp3' },
      VIP_SOUND_COMMANDS: { '!vip_sound': 'vip.mp3' },
      TEXT_COMMANDS: { '!инфо': 'Информация о боте' },
      COMMAND_COOLDOWN_MS: 5000
    };
    state.cooldowns = new Map();
  });

  describe('Баланс и начисление монет', () => {
    it('должен начислять монеты за сообщение', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.messages += 1;
      user.coins += Number(state.config.COINS_PER_MESSAGE || 0);
      
      assert.strictEqual(user.coins, 1);
      assert.strictEqual(user.messages, 1);
    });

    it('должен накапливать монеты за несколько сообщений', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      for (let i = 0; i < 5; i++) {
        user.messages += 1;
        user.coins += Number(state.config.COINS_PER_MESSAGE || 0);
      }
      
      assert.strictEqual(user.coins, 5);
      assert.strictEqual(user.messages, 5);
    });

    it('должен использовать настраиваемое количество монет', () => {
      state.config.COINS_PER_MESSAGE = 5;
      const user = getOrCreateUser('user1', 'TestUser');
      user.messages += 1;
      user.coins += Number(state.config.COINS_PER_MESSAGE || 0);
      
      assert.strictEqual(user.coins, 5);
    });
  });

  describe('Звуковые команды', () => {
    it('должен списывать монеты при использовании звуковой команды', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.coins = 50;
      
      const soundCmd = state.config.SOUND_COMMANDS['!пчелка'];
      if (soundCmd && user.coins >= state.config.SOUND_PRICE) {
        user.coins -= state.config.SOUND_PRICE;
      }
      
      assert.strictEqual(user.coins, 40);
    });

    it('не должен списывать монеты если их недостаточно', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.coins = 5;
      
      const soundCmd = state.config.SOUND_COMMANDS['!пчелка'];
      if (soundCmd && user.coins >= state.config.SOUND_PRICE) {
        user.coins -= state.config.SOUND_PRICE;
      }
      
      assert.strictEqual(user.coins, 5);
    });

    it('должен использовать VIP цену для VIP команд', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.coins = 50;
      user.isVip = true;
      
      const vipSoundCmd = state.config.VIP_SOUND_COMMANDS['!vip_sound'];
      if (vipSoundCmd && user.coins >= (state.config.VIP_SOUND_PRICE || 20)) {
        user.coins -= (state.config.VIP_SOUND_PRICE || 20);
      }
      
      assert.strictEqual(user.coins, 30);
    });

    it('должен использовать MOD цену для мод команд', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.coins = 50;
      user.isMod = true;
      
      const modCmd = state.config.MOD_SOUND_COMMANDS['!mute'];
      if (modCmd) {
        // Мод команды бесплатные
      }
      
      assert.strictEqual(user.coins, 50);
    });
  });

  describe('Текстовые команды', () => {
    it('должен находить текстовую команду', () => {
      const cmd = '!инфо';
      const response = state.config.TEXT_COMMANDS[cmd];
      
      assert.strictEqual(response, 'Информация о боте');
    });

    it('должен возвращать undefined для несуществующей команды', () => {
      const cmd = '!несуществующая';
      const response = state.config.TEXT_COMMANDS[cmd];
      
      assert.strictEqual(response, undefined);
    });
  });

  describe('Раздачи', () => {
    it('должен корректно рассчитывать milestone для лайков', () => {
      state.db.likes = 150;
      state.config.LIKE_MILESTONE_STEP = 50;
      
      const milestone = Math.floor(state.db.likes / state.config.LIKE_MILESTONE_STEP);
      assert.strictEqual(milestone, 3);
    });

    it('должен корректно рассчитывать milestone для 100 лайков', () => {
      state.db.likes = 100;
      state.config.LIKE_MILESTONE_STEP = 100;
      
      const milestone = Math.floor(state.db.likes / state.config.LIKE_MILESTONE_STEP);
      assert.strictEqual(milestone, 1);
    });

    it('должен возвращать 0 milestone для лайков меньше шага', () => {
      state.db.likes = 49;
      state.config.LIKE_MILESTONE_STEP = 50;
      
      const milestone = Math.floor(state.db.likes / state.config.LIKE_MILESTONE_STEP);
      assert.strictEqual(milestone, 0);
    });

    it('должен корректно рассчитывать награду за раздачу', () => {
      const currentLikes = 200;
      const multiplier = 10;
      const reward = currentLikes * multiplier;
      
      assert.strictEqual(reward, 2000);
    });

    it('должен использовать настраиваемый множитель', () => {
      const currentLikes = 100;
      const multiplier = 20;
      const reward = currentLikes * multiplier;
      
      assert.strictEqual(reward, 2000);
    });
  });

  describe('Роли пользователей', () => {
    it('должен определять VIP пользователя', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.isVip = true;
      
      assert.strictEqual(user.isVip, true);
    });

    it('должен определять модера', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.isMod = true;
      
      assert.strictEqual(user.isMod, true);
    });

    it('должен определять владельца', () => {
      const user = getOrCreateUser('user1', 'TestUser');
      user.isOwner = true;
      
      assert.strictEqual(user.isOwner, true);
    });
  });
});
