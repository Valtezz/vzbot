/**
 * API-ключи приложения, которые допустимо поставлять в шаблоне db.default.json.
 * Пользовательские токены, пароли, команды и данные в шаблон не попадают.
 */
const API_KEY_FIELDS = [
  'CLIENT_ID',
  'CLIENT_SECRET',
  'VKPLAY_CLIENT_ID',
  'VKPLAY_CLIENT_SECRET',
  'TWITCH_CLIENT_ID',
  'TWITCH_CLIENT_SECRET'
];

function cloneValue(value) {
  if (value === null || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

/**
 * Собрать чистый шаблон БД: настройки из DEFAULTS + whitelist API-ключей из sourceDb.
 * @param {object} defaults - значения по умолчанию
 * @param {object} sourceDb - живая БД (должна быть уже расшифрована)
 * @returns {object}
 */
function buildDbTemplate(defaults, sourceDb) {
  const template = {};
  for (const key of Object.keys(defaults || {})) {
    template[key] = cloneValue(defaults[key]);
  }

  for (const field of API_KEY_FIELDS) {
    const value = sourceDb && sourceDb[field];
    if (typeof value === 'string' && value.trim() !== '') {
      template[field] = value;
    } else if (value !== undefined && value !== null && value !== '') {
      template[field] = cloneValue(value);
    } else if (!(field in template)) {
      template[field] = '';
    }
  }

  return template;
}

module.exports = { API_KEY_FIELDS, buildDbTemplate };
