import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('Window size configuration', () => {
  it('root package.json (prebuild) задаёт окно 1000x900', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    assert.equal(pkg.window.width, 1000);
    assert.equal(pkg.window.height, 900);
    assert.equal(pkg.window.min_width, 1000);
    assert.equal(pkg.window.min_height, 900);
  });

  it('UI package.json (src/app.nw) задаёт окно 1000x900', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src', 'app.nw', 'package.json'), 'utf8'));
    assert.equal(pkg.window.width, 1000);
    assert.equal(pkg.window.height, 900);
  });

  it('build-final фиксирует размеры релизного окна 1000x900', () => {
    const buildScript = fs.readFileSync(path.join(ROOT_DIR, 'build-final.cjs'), 'utf8');
    assert.match(buildScript, /window:\s*\{[\s\S]*?width:\s*1000,[\s\S]*?height:\s*900,/);
  });
});
