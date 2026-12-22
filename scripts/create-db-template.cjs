#!/usr/bin/env node
/**
 * Генератор чистого шаблона БД (db.default.json) для сборки.
 *
 * В шаблон попадают только:
 *  - настройки по умолчанию из DEFAULTS (src/storage.js);
 *  - API-ключи из whitelist (src/db-template.js), расшифрованные из живого src/db.json.
 *
 * Пользовательские данные (users, likes, obsSources, команды, токены, пароли,
 * пользовательские настройки) в шаблон не копируются.
 *
 * Использование:
 *   node scripts/create-db-template.cjs [outPath]
 */
const fs = require('fs');
const path = require('path');
const { buildDbTemplate, API_KEY_FIELDS } = require('../src/db-template.js');

const REPO_ROOT = path.resolve(__dirname, '..');

function loadRuntime() {
  const { DEFAULTS } = require('../src/storage.js');
  const { decryptSecretFields, isEncrypted } = require('../src/crypto.js');
  return { DEFAULTS, decryptSecretFields, isEncrypted };
}

/**
 * Проверить, что в шаблоне не осталось зашифрованных API-секретов.
 */
function assertNoEncryptedSecrets(template) {
  const { isEncrypted } = require('../src/crypto.js');
  for (const field of API_KEY_FIELDS) {
    if (typeof template[field] === 'string' && isEncrypted(template[field])) {
      throw new Error(
        `Секрет ${field} остался зашифрованным: не удалось расшифровать его ключом из encryption.key`
      );
    }
  }
}

/**
 * Создать шаблон БД из живого db.json.
 * @param {object} options
 * @param {string} [options.dbPath] - путь к живому db.json (по умолчанию src/db.json)
 * @param {string} [options.outPath] - куда записать шаблон; если не задан, только вернуть объект
 * @param {object} [options.defaults] - DEFAULTS
 * @param {Function} [options.decryptFn] - функция расшифровки секретных полей (для тестов)
 * @returns {{ template: object, sourceFound: boolean }}
 */
function createDbTemplateFile(options = {}) {
  const {
    dbPath = path.join(REPO_ROOT, 'src', 'db.json'),
    outPath = null,
    defaults = null,
    decryptFn = null
  } = options;

  const runtime = loadRuntime();
  const actualDefaults = defaults || runtime.DEFAULTS;
  const decrypt = decryptFn || runtime.decryptSecretFields;

  let sourceFound = false;
  let decrypted = {};

  if (fs.existsSync(dbPath)) {
    sourceFound = true;
    const raw = fs.readFileSync(dbPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!decryptFn) {
      // Для живого db.json ключ всегда лежит в корне репозитория (рядом с src/)
      const prevDataDir = process.env.YTBOT_DATA_DIR;
      process.env.YTBOT_DATA_DIR = REPO_ROOT;
      try {
        decrypted = decrypt(parsed);
      } finally {
        if (prevDataDir === undefined) delete process.env.YTBOT_DATA_DIR;
        else process.env.YTBOT_DATA_DIR = prevDataDir;
      }
    } else {
      decrypted = decrypt(parsed);
    }
  }

  const template = buildDbTemplate(actualDefaults, decrypted);

  // Проверка безопасности: ключи должны быть расшифрованы (plaintext)
  if (sourceFound) {
    const { isEncrypted } = runtime;
    for (const field of API_KEY_FIELDS) {
      if (typeof template[field] === 'string' && isEncrypted(template[field])) {
        throw new Error(
          `Секрет ${field} остался зашифрованным. Проверьте encryption.key для src/db.json.`
        );
      }
    }
  }

  if (outPath) {
    const dir = path.dirname(outPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(template, null, 2), 'utf8');
  }

  return { template, sourceFound };
}

if (require.main === module) {
  const outPath = process.argv[2] || path.join(REPO_ROOT, 'dist', 'db.default.json');
  const { template, sourceFound } = createDbTemplateFile({ outPath });
  console.log(`✅ Шаблон БД создан: ${outPath}`);
  console.log(`   Источник: ${sourceFound ? 'src/db.json (API-ключи расшифрованы)' : 'только DEFAULTS (src/db.json не найден)'}`);
  console.log(`   API-ключи: ${API_KEY_FIELDS.filter(f => template[f]).join(', ') || 'нет'}`);
}

module.exports = { createDbTemplateFile, assertNoEncryptedSecrets };
