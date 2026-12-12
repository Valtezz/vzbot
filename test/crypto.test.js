import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encrypt, decrypt, isEncrypted, encryptSecretFields, decryptSecretFields } from '../src/crypto.js';

describe('Crypto Module', () => {
  describe('isEncrypted', () => {
    it('должен возвращать false для null', () => {
      assert.strictEqual(isEncrypted(null), false);
    });

    it('должен возвращать false для undefined', () => {
      assert.strictEqual(isEncrypted(undefined), false);
    });

    it('должен возвращать false для пустой строки', () => {
      assert.strictEqual(isEncrypted(''), false);
    });

    it('должен возвращать false для короткой строки', () => {
      assert.strictEqual(isEncrypted('hello'), false);
    });

    it('должен возвращать false для обычного текста', () => {
      assert.strictEqual(isEncrypted('просто текст'), false);
    });

    it('должен возвращать true для зашифрованной строки', () => {
      const encrypted = encrypt('длинный секретный текст для тестирования');
      assert.strictEqual(isEncrypted(encrypted), true);
    });
  });

  describe('encrypt/decrypt', () => {
    it('должен шифровать и расшифровывать строку', () => {
      const original = 'секретный_пароль_123';
      const encrypted = encrypt(original);
      const decrypted = decrypt(encrypted);
      assert.strictEqual(decrypted, original);
    });

    it('должен возвращать тот же текст если он короткий (< 10 символов)', () => {
      const short = 'короткий';
      const result = encrypt(short);
      assert.strictEqual(result, short);
    });

    it('должен возвращать тот же текст если он уже зашифрован', () => {
      const original = 'секретный_пароль_123';
      const encrypted = encrypt(original);
      const result = encrypt(encrypted);
      assert.strictEqual(result, encrypted);
    });

    it('должен возвращать исходное значение для null', () => {
      assert.strictEqual(encrypt(null), null);
      assert.strictEqual(decrypt(null), null);
    });

    it('должен возвращать исходное значение для undefined', () => {
      assert.strictEqual(encrypt(undefined), undefined);
      assert.strictEqual(decrypt(undefined), undefined);
    });

    it('должен генерировать разные шифротексты для одного и того же текста', () => {
      const original = 'секретный_пароль_123';
      const encrypted1 = encrypt(original);
      const encrypted2 = encrypt(original);
      assert.notStrictEqual(encrypted1, encrypted2);
    });

    it('должен корректно расшифровывать разные шифротексты одного текста', () => {
      const original = 'секретный_пароль_123';
      const encrypted1 = encrypt(original);
      const encrypted2 = encrypt(original);
      assert.strictEqual(decrypt(encrypted1), original);
      assert.strictEqual(decrypt(encrypted2), original);
    });
  });

  describe('encryptSecretFields', () => {
    it('должен шифровать OBS_PASSWORD', () => {
      const obj = { OBS_PASSWORD: 'my_password_123', name: 'test' };
      const result = encryptSecretFields(obj);
      assert.notStrictEqual(result.OBS_PASSWORD, 'my_password_123');
      assert.strictEqual(isEncrypted(result.OBS_PASSWORD), true);
      assert.strictEqual(result.name, 'test');
    });

    it('должен шифровать STREAMER_REFRESH_TOKEN', () => {
      const obj = { STREAMER_REFRESH_TOKEN: 'token_abc123' };
      const result = encryptSecretFields(obj);
      assert.strictEqual(isEncrypted(result.STREAMER_REFRESH_TOKEN), true);
    });

    it('должен шифровать CLIENT_SECRET', () => {
      const obj = { CLIENT_SECRET: 'secret_xyz789' };
      const result = encryptSecretFields(obj);
      assert.strictEqual(isEncrypted(result.CLIENT_SECRET), true);
    });

    it('должен шифровать TWITCH_OAUTH', () => {
      const obj = { TWITCH_OAUTH: 'oauth_token_123' };
      const result = encryptSecretFields(obj);
      assert.strictEqual(isEncrypted(result.TWITCH_OAUTH), true);
    });

    it('должен шифровать VKPLAY_ACCESS_TOKEN', () => {
      const obj = { VKPLAY_ACCESS_TOKEN: 'vkplay_token_456' };
      const result = encryptSecretFields(obj);
      assert.strictEqual(isEncrypted(result.VKPLAY_ACCESS_TOKEN), true);
    });

    it('должен шифровать BOT_REFRESH_TOKEN', () => {
      const obj = { BOT_REFRESH_TOKEN: 'bot_token_789' };
      const result = encryptSecretFields(obj);
      assert.strictEqual(isEncrypted(result.BOT_REFRESH_TOKEN), true);
    });

    it('должен не трогать несекретные поля', () => {
      const obj = { MANUAL_VIDEO_ID: 'abc123', CURRENCY_NAME: 'коины' };
      const result = encryptSecretFields(obj);
      assert.strictEqual(result.MANUAL_VIDEO_ID, 'abc123');
      assert.strictEqual(result.CURRENCY_NAME, 'коины');
    });

    it('должен возвращать null если вход null', () => {
      assert.strictEqual(encryptSecretFields(null), null);
    });

    it('должен возвращать пустой объект', () => {
      const result = encryptSecretFields({});
      assert.deepStrictEqual(result, {});
    });
  });

  describe('decryptSecretFields', () => {
    it('должен расшифровывать OBS_PASSWORD', () => {
      const encrypted = encrypt('my_password_123');
      const obj = { OBS_PASSWORD: encrypted, name: 'test' };
      const result = decryptSecretFields(obj);
      assert.strictEqual(result.OBS_PASSWORD, 'my_password_123');
    });

    it('должен не трогать незашифрованные поля', () => {
      const obj = { OBS_PASSWORD: 'plain_text', MANUAL_VIDEO_ID: 'abc' };
      const result = decryptSecretFields(obj);
      assert.strictEqual(result.OBS_PASSWORD, 'plain_text');
    });

    it('должен возвращать null если вход null', () => {
      assert.strictEqual(decryptSecretFields(null), null);
    });
  });
});
