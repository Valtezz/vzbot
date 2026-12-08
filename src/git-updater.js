import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { addLog } from './utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const REPO_URL = 'git@github.com:Valtezz/vzbot.git';
const BRANCH = 'master';

// Получаем корень проекта (родительская директория src/)
const PROJECT_ROOT = path.resolve(__dirname, '..');

/**
 * Получить текущий коммит (SHA)
 */
export function getCurrentCommit() {
  try {
    return execSync('git rev-parse HEAD', { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
  } catch (e) {
    addLog('Не удалось получить текущий коммит', 'warn');
    return null;
  }
}

/**
 * Проверить наличие обновлений на удалённом репозитории
 * @returns {object} { hasUpdate: boolean, localCommit, remoteCommit, message }
 */
export function checkForUpdates() {
  try {
    // Fetch обновлений без merge
    execSync('git fetch origin', { cwd: PROJECT_ROOT, encoding: 'utf8', stdio: 'pipe' });
    
    // Получаем SHA удалённой ветки
    const remoteCommit = execSync(`git rev-parse origin/${BRANCH}`, { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
    const localCommit = execSync('git rev-parse HEAD', { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
    
    if (localCommit === remoteCommit) {
      return { hasUpdate: false, localCommit, remoteCommit, message: 'Обновлений нет' };
    }
    
    // Получаем сообщение последнего коммита
    const commitMessage = execSync(`git log -1 --format=%s origin/${BRANCH}`, { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
    
    return {
      hasUpdate: true,
      localCommit,
      remoteCommit,
      message: commitMessage,
      remoteDate: execSync(`git log -1 --format=%ci origin/${BRANCH}`, { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim()
    };
  } catch (e) {
    addLog(`Ошибка проверки обновлений: ${e.message}`, 'error');
    return { hasUpdate: false, error: e.message };
  }
}

/**
 * Применить обновления из Git
 * @returns {object} { success: boolean, message }
 */
export function applyUpdates() {
  try {
    const repoDir = PROJECT_ROOT;
    
    // 1. Сохраняем db.json (не должен быть в Git)
    addLog('💾 Сохранение db.json перед обновлением...', 'info');
    const dbPath = path.join(repoDir, 'src', 'db.json');
    let dbBackup = null;
    if (fs.existsSync(dbPath)) {
      dbBackup = fs.readFileSync(dbPath, 'utf8');
    }
    
    // 2. Сохраняем sounds/ (пользовательские звуки)
    addLog('💾 Сохранение пользовательских звуков...', 'info');
    const soundsDir = path.join(repoDir, 'src', 'sounds');
    let soundsBackup = null;
    if (fs.existsSync(soundsDir)) {
      soundsBackup = {};
      const files = fs.readdirSync(soundsDir);
      for (const file of files) {
        const filePath = path.join(soundsDir, file);
        if (fs.statSync(filePath).isFile()) {
          soundsBackup[file] = fs.readFileSync(filePath);
        }
      }
    }
    
    // 3. Сохраняем encryption.key
    addLog('💾 Сохранение ключа шифрования...', 'info');
    const keyPath = path.join(repoDir, 'encryption.key');
    let keyBackup = null;
    if (fs.existsSync(keyPath)) {
      keyBackup = fs.readFileSync(keyPath, 'utf8');
    }
    
    // 4. Выполняем git pull
    addLog('⬇️ Загрузка обновлений из Git...', 'info');
    execSync(`git pull origin ${BRANCH}`, { cwd: repoDir, encoding: 'utf8', stdio: 'pipe' });
    
    // 5. Восстанавливаем db.json
    if (dbBackup) {
      fs.writeFileSync(dbPath, dbBackup, 'utf8');
      addLog('✓ db.json восстановлен', 'success');
    }
    
    // 6. Восстанавливаем sounds/
    if (soundsBackup) {
      if (!fs.existsSync(soundsDir)) {
        fs.mkdirSync(soundsDir, { recursive: true });
      }
      for (const [file, content] of Object.entries(soundsBackup)) {
        fs.writeFileSync(path.join(soundsDir, file), content);
      }
      addLog('✓ Пользовательские звуки восстановлены', 'success');
    }
    
    // 7. Восстанавливаем encryption.key
    if (keyBackup) {
      fs.writeFileSync(keyPath, keyBackup, 'utf8');
      addLog('✓ Ключ шифрования восстановлен', 'success');
    }
    
    addLog('✅ Обновления применены успешно!', 'success');
    
    return {
      success: true,
      message: 'Обновление выполнено. Перезапустите сервер.',
      requiresRestart: true
    };
  } catch (e) {
    addLog(`Ошибка обновления: ${e.message}`, 'error');
    return { success: false, message: `Ошибка: ${e.message}` };
  }
}
