import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { overlayPortableUpdate } from '../src/git-updater.js';

const tempDirs = [];

function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeFile(root, relativePath, content) {
  const fullPath = path.join(root, ...relativePath.split('/'));
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}

after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('Portable GitHub overlay update', () => {
  it('переносит исходники в плоскую сборку, не трогая манифест и пользовательские данные', () => {
    const sourceDir = makeTempDir('vzbot-update-src-');
    const appRoot = makeTempDir('vzbot-update-app-');

    // Исходники из GitHub-архива
    writeFile(sourceDir, 'package.json', JSON.stringify({ dependencies: { express: '^4.19.2', ws: '^8.23.4' } }));
    writeFile(sourceDir, 'bg-script.js', 'new bg-script');
    writeFile(sourceDir, 'src/server.js', 'new server');
    writeFile(sourceDir, 'src/db-template.js', 'should not be copied');
    writeFile(sourceDir, 'src/db.json', '{"secret":true}');
    writeFile(sourceDir, 'src/app.nw/dashboard.js', 'new dashboard');
    writeFile(sourceDir, 'src/app.nw/dashboard.html', 'new html');
    writeFile(sourceDir, 'src/app.nw/package.json', JSON.stringify({ name: 'dev-manifest' }));
    writeFile(sourceDir, 'src/app.nw/bg-script.log', 'log');
    writeFile(sourceDir, 'src/app.nw/icons/fresh.ico', 'fresh-ico');
    writeFile(sourceDir, 'src/icons/fresh.png', 'fresh-png');
    writeFile(
      sourceDir,
      'src/builtin-sounds.js',
      "const BUILTIN_SOUND_FILES = ['builtin-new.mp3'];\nmodule.exports = { BUILTIN_SOUND_FILES };\n"
    );
    writeFile(sourceDir, 'src/sounds/builtin-new.mp3', 'new-sound');
    writeFile(sourceDir, 'src/sounds/custom-user.mp3', 'user-sound-must-not-copy');

    // Существующая плоская сборка
    writeFile(appRoot, 'package.json', JSON.stringify({ main: 'splash.html', dependencies: { express: '^4.19.2', ws: '^8.23.4' } }));
    writeFile(appRoot, 'bg-script.js', 'old bg-script');
    writeFile(appRoot, 'server.js', 'old server');
    writeFile(appRoot, 'dashboard.js', 'old dashboard');
    writeFile(appRoot, 'db.json', '{"keep":"user-data"}');
    writeFile(appRoot, 'encryption.key', 'keep-key');
    writeFile(appRoot, 'sounds/builtin-old.mp3', 'stale-builtin');
    writeFile(appRoot, 'sounds/builtin-new.mp3', 'old-builtin');

    const result = overlayPortableUpdate(sourceDir, appRoot);
    assert.ok(result.copied > 0);

    // Обновлённые файлы в плоской раскладке
    assert.equal(fs.readFileSync(path.join(appRoot, 'bg-script.js'), 'utf8'), 'new bg-script');
    assert.equal(fs.readFileSync(path.join(appRoot, 'server.js'), 'utf8'), 'new server');
    assert.equal(fs.readFileSync(path.join(appRoot, 'dashboard.js'), 'utf8'), 'new dashboard');
    assert.equal(fs.readFileSync(path.join(appRoot, 'dashboard.html'), 'utf8'), 'new html');
    assert.equal(fs.readFileSync(path.join(appRoot, 'icons', 'fresh.ico'), 'utf8'), 'fresh-ico');
    assert.equal(fs.readFileSync(path.join(appRoot, 'icons', 'fresh.png'), 'utf8'), 'fresh-png');
    assert.equal(fs.readFileSync(path.join(appRoot, 'sounds', 'builtin-new.mp3'), 'utf8'), 'new-sound');

    // Манифест NW.js не перезаписывается dev-манифестом из src/app.nw
    const manifest = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
    assert.equal(manifest.main, 'splash.html');
    assert.equal(manifest.name, undefined);

    // Исключённые/пользовательские файлы
    assert.equal(fs.existsSync(path.join(appRoot, 'db-template.js')), false);
    assert.equal(fs.existsSync(path.join(appRoot, 'bg-script.log')), false);
    assert.equal(fs.existsSync(path.join(appRoot, 'sounds', 'custom-user.mp3')), false);
    assert.equal(fs.existsSync(path.join(appRoot, 'sounds', 'builtin-old.mp3')), false);
    assert.equal(fs.readFileSync(path.join(appRoot, 'db.json'), 'utf8'), '{"keep":"user-data"}');
    assert.equal(fs.readFileSync(path.join(appRoot, 'encryption.key'), 'utf8'), 'keep-key');
  });

  it('отказывается обновлять без пересборки, если изменился набор зависимостей', () => {
    const sourceDir = makeTempDir('vzbot-update-deps-src-');
    const appRoot = makeTempDir('vzbot-update-deps-app-');

    writeFile(sourceDir, 'package.json', JSON.stringify({ dependencies: { express: '^4.19.2', 'new-dep': '^1.0.0' } }));
    writeFile(sourceDir, 'bg-script.js', 'new bg-script');
    writeFile(appRoot, 'package.json', JSON.stringify({ dependencies: { express: '^4.19.2' } }));
    writeFile(appRoot, 'bg-script.js', 'old bg-script');

    assert.throws(
      () => overlayPortableUpdate(sourceDir, appRoot),
      /Обновление требует новых зависимостей/
    );
    assert.equal(fs.readFileSync(path.join(appRoot, 'bg-script.js'), 'utf8'), 'old bg-script');
  });
});
