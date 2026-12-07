import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { getCurrentCommit, checkForUpdates } from '../src/git-updater.js';

describe('Git Updater Module', () => {
  it('getCurrentCommit() должен вернуть SHA текущего коммита', () => {
    const commit = getCurrentCommit();
    assert.ok(commit, 'getCurrentCommit должен вернуть значение');
    assert.strictEqual(typeof commit, 'string');
    assert.strictEqual(commit.length, 40, 'SHA должен быть 40 символов');
    assert.match(commit, /^[a-f0-9]+$/, 'SHA должен содержать только hex символы');
  });
  
  it('checkForUpdates() должен вернуть объект с hasUpdate', () => {
    const result = checkForUpdates();
    assert.ok(result, 'checkForUpdates должен вернуть объект');
    assert.ok('hasUpdate' in result, 'Результат должен иметь поле hasUpdate');
    assert.ok('localCommit' in result, 'Результат должен иметь поле localCommit');
    assert.ok('remoteCommit' in result, 'Результат должен иметь поле remoteCommit');
    assert.ok('message' in result, 'Результат должен иметь поле message');
  });
  
  it('checkForUpdates() должен определить, есть ли обновления', () => {
    const result = checkForUpdates();
    // Если локальный и удалённый коммиты совпадают — hasUpdate = false
    if (result.localCommit === result.remoteCommit) {
      assert.strictEqual(result.hasUpdate, false);
    }
  });
});
