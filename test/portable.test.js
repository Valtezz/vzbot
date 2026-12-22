import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { DEFAULTS } from '../src/storage.js';
import { buildDbTemplate, API_KEY_FIELDS } from '../src/db-template.js';
import { createDbTemplateFile } from '../scripts/create-db-template.cjs';
import { isEncrypted } from '../src/crypto.js';
import { BUILTIN_SOUND_FILES } from '../src/builtin-sounds.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const tempDirs = [];

function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function childEnv(extra) {
  const env = { ...process.env };
  for (const key of [
    'NODE_TEST_CONTEXT',
    'YTBOT_DATA_DIR',
    'YTBOT_DB_PATH',
    'YTBOT_DB_TEMPLATE',
    'YTBOT_PORTABLE',
    'NWJS_TEST_DIR'
  ]) {
    delete env[key];
  }
  return { ...env, ...extra };
}

function runChild(script, env) {
  const res = spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT_DIR,
    env,
    encoding: 'utf8'
  });
  if (res.status !== 0) {
    throw new Error(`Child process failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  }
  const lines = res.stdout.trim().split(/\r?\n/).filter(Boolean);
  const markerLine = lines.reverse().find((line) => line.startsWith('RESULT:'));
  if (!markerLine) throw new Error(`No RESULT line in child output:\n${res.stdout}`);
  return JSON.parse(markerLine.slice('RESULT:'.length));
}

after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

describe('Portable DB template', () => {
  it('buildDbTemplate берёт только DEFAULTS и whitelist API-ключей', () => {
    const template = buildDbTemplate(DEFAULTS, {
      CLIENT_ID: 'yt-client-id',
      CLIENT_SECRET: 'yt-client-secret',
      VKPLAY_CLIENT_ID: 'vk-client-id',
      VKPLAY_CLIENT_SECRET: 'vk-client-secret',
      OBS_PASSWORD: 'obs-secret',
      STREAMER_REFRESH_TOKEN: 'streamer-token',
      BOT_REFRESH_TOKEN: 'bot-token',
      TWITCH_OAUTH: 'twitch-oauth',
      VKPLAY_ACCESS_TOKEN: 'vk-access',
      VKPLAY_REFRESH_TOKEN: 'vk-refresh',
      STREAMER_CHANNEL_ID: 'UC123',
      STREAMER_NAME: 'StreamerName',
      LIKE_SOUND_FILE: 'like.mp3',
      SOUND_COMMANDS: { '!custom': 'custom.mp3' },
      TEXT_COMMANDS: { '!cmd': 'text' },
      OBS_SOURCES: { source: { name: 'test' } },
      users: { u1: { coins: 100 } },
      likes: 999,
      obsSources: { src: {} }
    });

    assert.equal(template.CLIENT_ID, 'yt-client-id');
    assert.equal(template.CLIENT_SECRET, 'yt-client-secret');
    assert.equal(template.VKPLAY_CLIENT_ID, 'vk-client-id');
    assert.equal(template.VKPLAY_CLIENT_SECRET, 'vk-client-secret');
    assert.equal(template.TWITCH_CLIENT_ID, '');
    assert.equal(template.TWITCH_CLIENT_SECRET, '');

    // Настройки бота по умолчанию
    assert.equal(template.TEST_MODE, DEFAULTS.TEST_MODE);
    assert.equal(template.WEB_PORT, DEFAULTS.WEB_PORT);
    assert.equal(template.CURRENCY_NAME, DEFAULTS.CURRENCY_NAME);
    assert.equal(template.SOUND_PRICE, DEFAULTS.SOUND_PRICE);
    assert.equal(template.OBS_URL, DEFAULTS.OBS_URL);

    // Никаких пользовательских данных/секретов
    assert.equal(template.OBS_PASSWORD, '');
    assert.equal(template.STREAMER_REFRESH_TOKEN, '');
    assert.equal(template.BOT_REFRESH_TOKEN, '');
    assert.equal(template.TWITCH_OAUTH, '');
    assert.equal(template.VKPLAY_ACCESS_TOKEN, '');
    assert.equal(template.VKPLAY_REFRESH_TOKEN, '');
    assert.equal(template.STREAMER_CHANNEL_ID, '');
    assert.equal(template.STREAMER_NAME, '');
    assert.equal(template.LIKE_SOUND_FILE, '');
    assert.deepEqual(template.SOUND_COMMANDS, {});
    assert.deepEqual(template.TEXT_COMMANDS, {});
    assert.deepEqual(template.OBS_SOURCES, {});
    assert.equal(template.users, undefined);
    assert.equal(template.likes, undefined);
    assert.equal(template.obsSources, undefined);
    for (const key of Object.keys(template)) {
      assert.ok(key in DEFAULTS || API_KEY_FIELDS.includes(key), `Лишний ключ в шаблоне: ${key}`);
    }
  });

  it('createDbTemplateFile расшифровывает API-ключи из живого db.json', (t) => {
    const dbPath = path.join(ROOT_DIR, 'src', 'db.json');
    const keyPath = path.join(ROOT_DIR, 'encryption.key');
    if (!fs.existsSync(dbPath) || !fs.existsSync(keyPath)) {
      t.skip('Живой src/db.json или encryption.key отсутствует');
      return;
    }

    const outDir = makeTempDir('vzbot-template-');
    const outPath = path.join(outDir, 'db.default.json');
    const { template, sourceFound } = createDbTemplateFile({ outPath });
    assert.equal(sourceFound, true);
    assert.ok(fs.existsSync(outPath));
    const written = JSON.parse(fs.readFileSync(outPath, 'utf8'));

    assert.ok(written.CLIENT_ID && written.CLIENT_ID.length > 5);
    assert.ok(written.CLIENT_SECRET && !isEncrypted(written.CLIENT_SECRET));
    assert.ok(written.VKPLAY_CLIENT_ID && written.VKPLAY_CLIENT_ID.length > 3);
    assert.ok(written.VKPLAY_CLIENT_SECRET && !isEncrypted(written.VKPLAY_CLIENT_SECRET));
    assert.equal(template.CLIENT_SECRET, written.CLIENT_SECRET);

    assert.equal(written.OBS_PASSWORD, '');
    assert.equal(written.STREAMER_REFRESH_TOKEN, '');
    assert.equal(written.BOT_REFRESH_TOKEN, '');
    assert.equal(written.VKPLAY_ACCESS_TOKEN, '');
    assert.equal(written.VKPLAY_REFRESH_TOKEN, '');
    assert.equal(written.TWITCH_OAUTH, '');
    assert.equal(written.users, undefined);
    assert.equal(written.likes, undefined);
    assert.deepEqual(written.SOUND_COMMANDS, {});
  });
});

describe('Portable first run', () => {
  it('создаёт чистую БД в %APPDATA%\\VzBot, шифрует секреты и сохраняет данные между запусками', () => {
    const tempAppData = makeTempDir('vzbot-appdata-');
    const tempTemplateDir = makeTempDir('vzbot-template-src-');

    const fakeTemplate = buildDbTemplate(DEFAULTS, {
      CLIENT_ID: 'fake-youtube-client-id',
      CLIENT_SECRET: 'fake-youtube-client-secret-12345',
      VKPLAY_CLIENT_ID: 'fake-vk-client-id',
      VKPLAY_CLIENT_SECRET: 'fake-vk-client-secret-67890'
    });
    const templatePath = path.join(tempTemplateDir, 'db.default.json');
    fs.writeFileSync(templatePath, JSON.stringify(fakeTemplate, null, 2), 'utf8');

    const env = childEnv({
      YTBOT_PORTABLE: '1',
      YTBOT_DB_TEMPLATE: templatePath,
      APPDATA: tempAppData
    });

    const expectedDataDir = path.join(tempAppData, 'VzBot');
    const expectedDbPath = path.join(expectedDataDir, 'db.json');
    const expectedKeyPath = path.join(expectedDataDir, 'encryption.key');

    const firstScript = `
      const fs = require('fs');
      const path = require('path');
      const root = process.cwd();
      const { loadDb, saveDbSync } = require(path.join(root, 'src', 'storage.js'));
      const { state } = require(path.join(root, 'src', 'state.js'));
      const { isEncrypted } = require(path.join(root, 'src', 'crypto.js'));
      const paths = require(path.join(root, 'src', 'paths.js'));

      const config = loadDb();
      const rawBefore = JSON.parse(fs.readFileSync(paths.getDbPath(), 'utf8'));
      const seeded = paths.seedBuiltinSounds();
      const clone = (value) => JSON.parse(JSON.stringify(value));
      const result = {
        paths: {
          dataDir: paths.getDataDir(),
          dbPath: paths.getDbPath(),
          keyPath: paths.getKeyPath(),
          soundsDir: paths.getSoundsDir(),
          logsDir: paths.getLogsDir()
        },
        keyExists: fs.existsSync(paths.getKeyPath()),
        seeded,
        soundFiles: fs.readdirSync(paths.getSoundsDir()).sort(),
        config: {
          CLIENT_ID: config.CLIENT_ID,
          CLIENT_SECRET: config.CLIENT_SECRET,
          VKPLAY_CLIENT_ID: config.VKPLAY_CLIENT_ID,
          VKPLAY_CLIENT_SECRET: config.VKPLAY_CLIENT_SECRET,
          TEST_MODE: config.TEST_MODE,
          CURRENCY_NAME: config.CURRENCY_NAME,
          OBS_PASSWORD: config.OBS_PASSWORD,
          STREAMER_REFRESH_TOKEN: config.STREAMER_REFRESH_TOKEN,
          BOT_REFRESH_TOKEN: config.BOT_REFRESH_TOKEN,
          STREAMER_NAME: config.STREAMER_NAME,
          OBS_SOURCES: clone(config.OBS_SOURCES),
          SOUND_COMMANDS: clone(config.SOUND_COMMANDS)
        },
        raw: {
          clientSecretEncrypted: isEncrypted(rawBefore.CLIENT_SECRET),
          clientSecret: rawBefore.CLIENT_SECRET,
          vkSecretEncrypted: isEncrypted(rawBefore.VKPLAY_CLIENT_SECRET),
          obsPassword: rawBefore.OBS_PASSWORD,
          streamerRefreshToken: rawBefore.STREAMER_REFRESH_TOKEN,
          users: rawBefore.users,
          likes: rawBefore.likes,
          soundCommands: rawBefore.SOUND_COMMANDS
        },
        stateBefore: {
          users: clone(state.db.users),
          likes: state.db.likes,
          soundCommands: clone(state.db.SOUND_COMMANDS)
        }
      };

      state.db.users.u1 = { id: 'u1', name: 'TestUser', coins: 7 };
      state.db.likes = 42;
      state.db.SOUND_COMMANDS['!test'] = 'custom.mp3';
      saveDbSync();

      console.log('RESULT:' + JSON.stringify(result));
    `;

    const first = runChild(firstScript, env);

    assert.equal(first.paths.dataDir, expectedDataDir);
    assert.equal(first.paths.dbPath, expectedDbPath);
    assert.equal(first.paths.keyPath, expectedKeyPath);
    assert.equal(first.paths.soundsDir, path.join(expectedDataDir, 'sounds'));
    assert.equal(first.paths.logsDir, path.join(expectedDataDir, 'logs'));
    assert.equal(first.keyExists, true);
    assert.ok(fs.existsSync(expectedDbPath));
    assert.ok(fs.existsSync(expectedKeyPath));

    // Встроенные звуки скопированы в пользовательскую папку
    assert.equal(first.seeded, BUILTIN_SOUND_FILES.length);
    assert.deepEqual(first.soundFiles, [...BUILTIN_SOUND_FILES].sort());

    // В памяти API-ключи расшифрованы, пользовательские данные чистые
    assert.equal(first.config.CLIENT_ID, 'fake-youtube-client-id');
    assert.equal(first.config.CLIENT_SECRET, 'fake-youtube-client-secret-12345');
    assert.equal(first.config.VKPLAY_CLIENT_ID, 'fake-vk-client-id');
    assert.equal(first.config.VKPLAY_CLIENT_SECRET, 'fake-vk-client-secret-67890');
    assert.equal(first.config.TEST_MODE, DEFAULTS.TEST_MODE);
    assert.equal(first.config.CURRENCY_NAME, DEFAULTS.CURRENCY_NAME);
    assert.equal(first.config.OBS_PASSWORD, '');
    assert.equal(first.config.STREAMER_REFRESH_TOKEN, '');
    assert.equal(first.config.BOT_REFRESH_TOKEN, '');
    assert.equal(first.config.STREAMER_NAME, '');
    assert.deepEqual(first.config.OBS_SOURCES, {});
    assert.deepEqual(first.config.SOUND_COMMANDS, {});
    assert.deepEqual(first.stateBefore.users, {});
    assert.equal(first.stateBefore.likes, 0);
    assert.deepEqual(first.stateBefore.soundCommands, {});

    // В db.json секреты зашифрованы новым локальным ключом
    assert.equal(first.raw.clientSecretEncrypted, true);
    assert.notEqual(first.raw.clientSecret, 'fake-youtube-client-secret-12345');
    assert.equal(first.raw.vkSecretEncrypted, true);
    assert.equal(first.raw.obsPassword, '');
    assert.equal(first.raw.streamerRefreshToken, '');
    assert.deepEqual(first.raw.users, {});
    assert.equal(first.raw.likes, 0);
    assert.deepEqual(first.raw.soundCommands, {});

    // Второй запуск: ключ и данные сохранились
    const secondScript = `
      const path = require('path');
      const root = process.cwd();
      const { loadDb } = require(path.join(root, 'src', 'storage.js'));
      const { state } = require(path.join(root, 'src', 'state.js'));
      const paths = require(path.join(root, 'src', 'paths.js'));
      const config = loadDb();
      const seededAgain = paths.seedBuiltinSounds();
      console.log('RESULT:' + JSON.stringify({
        seededAgain,
        config: {
          CLIENT_SECRET: config.CLIENT_SECRET,
          VKPLAY_CLIENT_SECRET: config.VKPLAY_CLIENT_SECRET
        },
        users: state.db.users,
        likes: state.db.likes,
        soundCommands: state.db.SOUND_COMMANDS
      }));
    `;
    const second = runChild(secondScript, env);
    assert.equal(second.seededAgain, 0);
    assert.equal(second.config.CLIENT_SECRET, 'fake-youtube-client-secret-12345');
    assert.equal(second.config.VKPLAY_CLIENT_SECRET, 'fake-vk-client-secret-67890');
    assert.deepEqual(second.users, { u1: { id: 'u1', name: 'TestUser', coins: 7 } });
    assert.equal(second.likes, 42);
    assert.deepEqual(second.soundCommands, { '!test': 'custom.mp3' });
  });
});
