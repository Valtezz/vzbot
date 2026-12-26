const express = require('express');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const crypto = require('crypto');
const { google } = require('googleapis');
const { state } = require('./state.js');
const { saveDb, saveDbSync, getOrCreateUser, updateConfig } = require('./storage.js');
const { addLog, broadcastAdmin, broadcastChat, broadcastWidgetState, broadcastLikes, getVisibleLikes, getStatusSnapshot } = require('./utils.js');
const { enqueueSound, playSoundInOBS, getScenes, getSceneStatus, restartSource, getSceneSources, connectObs, getObsInstance, retryConnectObs, getObsConnectStatus } = require('./obs.js');
const { VkplayApi } = require('./vkplay-api.js');
const {
  handleIncomingMessage,
  handleLikeUpdate,
  refreshLiveLikes,
  startGiveaway,
  finishGiveaway
} = require('./commands.js');
const { initYouTube, stopYouTube } = require('./youtube.js');
const { checkForUpdates, applyUpdates } = require('./git-updater.js');
const { stopVkplay } = require('./vkplay.js');
const { getSoundsDir, getUiDir, getDataDir, normalizeFilePath, getLogsDir } = require('./paths.js');

// __filename and __dirname are available in CommonJS

// === Хелперы ===

/** Отправить JSON-ответ с логированием */
function respond(res, data, logMsg, logType = 'info') {
  if (logMsg) addLog(logMsg, logType);
  return res.json(data);
}

/**
 * Получить пользователя для админских действий (роли/баланс).
 * Тестовым помечается только пользователь, созданный ботом/симуляцией (id sim_*),
 * а не реальный пользователь, которому просто изменили роль или баланс.
 */
function getOrCreateAdminUser(userId, name) {
  const id = userId || `sim_${name}`;
  const u = getOrCreateUser(id, name || userId);
  u.isTestUser = String(id).startsWith('sim_');
  return u;
}

/**
 * Нормализовать и по возможности развернуть путь к звуковому файлу.
 * Абсолютные пути сохраняются как есть (звук может лежать где угодно на компьютере).
 */
function resolveSoundFilePath(file) {
  addLog(`[resolveSoundFilePath] Вход: "${file}"`, 'debug');
  const normalized = normalizeFilePath(file);
  addLog(`[resolveSoundFilePath] После normalizeFilePath: "${normalized}"`, 'debug');
  if (!normalized) return normalized;
  if (path.isAbsolute(normalized)) {
    addLog(`[resolveSoundFilePath] Абсолютный путь, возвращаем: "${normalized}"`, 'debug');
    return normalized;
  }

  const clean = normalized.replace(/^sounds[\\/]/i, '');
  addLog(`[resolveSoundFilePath] Очищенный путь: "${clean}"`, 'debug');
  const candidates = [
    path.join(getSoundsDir(), clean),
    path.join(__dirname, 'sounds', clean),
    path.join(process.cwd(), 'src', 'sounds', clean)
  ];
  addLog(`[resolveSoundFilePath] Кандидаты: ${JSON.stringify(candidates)}`, 'debug');
  
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        addLog(`[resolveSoundFilePath] Найден файл: "${candidate}"`, 'debug');
        return path.normalize(candidate);
      }
    } catch (e) { /* ignore */ }
  }
  addLog(`[resolveSoundFilePath] Файл не найден, возвращаем normalized: "${normalized}"`, 'debug');
  return normalized;
}

/**
 * Открыть URL в системном браузере без сторонних модулей.
 * В NW.js используется встроенный Shell.openExternal, в обычном Node — системная команда.
 */
function openExternalUrl(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    throw new Error('Недопустимый URL');
  }

  let command;
  let args;
  if (process.platform === 'win32') {
    // Без shell/cmd, чтобы '&' в query-параметрах не обрезал URL
    command = 'rundll32.exe';
    args = ['url.dll,FileProtocolHandler', url];
  } else if (process.platform === 'darwin') {
    command = 'open';
    args = [url];
  } else {
    command = 'xdg-open';
    args = [url];
  }

  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.on('error', () => {});
  child.unref();
}

/** Обновить CONFIG и сохранить переданные поля в db.json */
function setCachedProfile(fields) {
  const updates = {};
  for (const [key, value] of Object.entries(fields || {})) {
    if (value !== undefined && value !== null) updates[key] = value;
  }
  if (Object.keys(updates).length === 0) return;
  Object.assign(CONFIG, updates);
  updateConfig(updates);
}

/** Выбрать URL миниатюры YouTube из объекта thumbnails */
function pickYouTubeThumbnail(thumbnails) {
  if (!thumbnails) return '';
  if (thumbnails.high && thumbnails.high.url) return thumbnails.high.url;
  if (thumbnails.medium && thumbnails.medium.url) return thumbnails.medium.url;
  if (thumbnails.default && thumbnails.default.url) return thumbnails.default.url;
  return '';
}

/** Привести сохранённые URL аватарок YouTube к рабочему CDN и компактному размеру */
function normalizeStoredYouTubeAvatars() {
  for (const key of ['STREAMER_AVATAR', 'BOT_AVATAR']) {
    const current = CONFIG[key];
    if (!current) continue;
    const normalized = normalizeYouTubeAvatarUrl(current);
    if (normalized && normalized !== current) {
      setCachedProfile({ [key]: normalized });
    }
  }
}

/**
 * Привести URL аватарки YouTube к рабочему CDN и небольшому размеру.
 * Старый домен yt3.ggpht.com часто отдаёт 429/ORB в браузере, а s900 грузится слишком долго.
 */
function normalizeYouTubeAvatarUrl(url) {
  if (!url) return '';
  let u = String(url).trim();
  if (!u) return '';
  if (u.startsWith('//')) u = 'https:' + u;
  u = u.replace(/^http:\/\//i, 'https://');
  u = u.replace(/^https:\/\/yt3\.ggpht\.com\//i, 'https://yt3.googleusercontent.com/');
  if (/^https:\/\/yt3\.googleusercontent\.com\//i.test(u)) {
    if (/=s\d+[^/?#]*$/i.test(u)) {
      u = u.replace(/=s\d+[^/?#]*$/i, '=s176-c-k-c0x00ffffff-no-rj');
    }
  }
  return u;
}

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

/**
 * Получить публичные название и аватар YouTube-канала по channelId без OAuth.
 * Используется как fallback, если refresh_token истёк/отозван.
 */
async function fetchYouTubePublicProfile(channelId) {
  if (!channelId) return null;

  let displayName = '';
  let avatarUrl = '';

  try {
    const rssRes = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`);
    if (rssRes.ok) {
      const xml = await rssRes.text();
      const titleMatch = xml.match(/<title>([^<]*)<\/title>/i);
      if (titleMatch && titleMatch[1]) {
        displayName = decodeXmlEntities(titleMatch[1]).trim();
      }
    }
  } catch (e) {
    // игнорируем ошибку публичного fallback
  }

  try {
    const pageRes = await fetch(`https://www.youtube.com/channel/${encodeURIComponent(channelId)}`, {
      headers: { 'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8' }
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      if (!displayName) {
        const metaTitle = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)
          || html.match(/<title>([^<]+)<\/title>/i);
        if (metaTitle && metaTitle[1]) {
          displayName = decodeXmlEntities(metaTitle[1]).trim();
        }
      }
      const avatarMatch = html.match(/"avatar":\{"thumbnails":\[\{"url":"([^"]+)"/i)
        || html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
      if (avatarMatch && avatarMatch[1]) {
        avatarUrl = normalizeYouTubeAvatarUrl(avatarMatch[1].replace(/\\u0026/g, '&'));
      }
    }
  } catch (e) {
    // игнорируем ошибку публичного fallback
  }

  if (!displayName && !avatarUrl) return null;
  return { displayName, avatarUrl, channelId };
}

/** Сформировать ответ профиля YouTube в формате, который ожидает dashboard.js */
function buildYouTubeProfileResponse(profile) {
  const avatarUrl = normalizeYouTubeAvatarUrl(profile.avatarUrl || pickYouTubeThumbnail(profile.thumbnails));
  return {
    ok: true,
    displayName: profile.displayName || '',
    avatarUrl,
    thumbnails: avatarUrl ? { high: { url: avatarUrl } } : (profile.thumbnails || undefined),
    channelId: profile.channelId || '',
    cached: !!profile.cached,
    public: !!profile.public
  };
}

/** Глобальный конфиг роутов (заполняется в startServer) */
let CONFIG = { WEB_PORT: 3456 };

/** Директория файлов UI: в dev это src/app.nw, в собранной плоской сборке — рядом с routes.js */
const APP_NW_DIR = getUiDir();

/** Экранирование строки для использования в RegExp */
function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Найти HTML-файл виджета по id стиля (например gothic_classic или gothic_amethyst) */
function resolveWidgetStyleFile(style) {
  if (!style || typeof style !== 'string') return null;
  const safeStyle = style.trim();
  if (!/^[a-z0-9_]+$/i.test(safeStyle)) return null;

  const widgetsDir = path.join(APP_NW_DIR, 'widgets');
  try {
    const files = fs.readdirSync(widgetsDir);
    const regex = new RegExp(`^\\d{2}_${escapeRegExp(safeStyle)}\\.html$`);
    const matchingFile = files.find(f => regex.test(f));
    return matchingFile ? path.join(widgetsDir, matchingFile) : null;
  } catch (e) {
    return null;
  }
}

/** Список стилей виджета: новые 3D-стили и старые пары classic/minimal */
function getWidgetStylesList() {
  const widgetsDir = path.join(APP_NW_DIR, 'widgets');
  let files;
  try {
    files = fs.readdirSync(widgetsDir).sort();
  } catch (e) {
    return { newStyles: [], oldStyles: [], styles: [] };
  }

  const newStyles = [];
  const oldStyles = [];
  for (const file of files) {
    if (!/^\d{2}_.+\.html$/.test(file)) continue;
    if (/_(classic|minimal)\.html$/.test(file)) {
      const match = file.match(/^\d{2}_(.+)_(classic|minimal)\.html$/);
      if (match) oldStyles.push(match[1] + '_' + match[2]);
    } else {
      const match = file.match(/^\d{2}_(.+)\.html$/);
      if (match) newStyles.push(match[1]);
    }
  }
  oldStyles.sort();
  return { newStyles, oldStyles, styles: [...newStyles, ...oldStyles] };
}

/** POST-маршрут с автоматическим логированием */
function postWithLog(path, handler) {
  app.post(path, (req, res) => {
    try {
      const result = handler(req, res);
      return Promise.resolve(result);
    } catch (err) {
      addLog(`Ошибка ${path}: ${err.message}`, 'error');
      res.status(500).json({ ok: false, error: err.message });
    }
  });
}

function startServer(cfg) {
  CONFIG = cfg || { WEB_PORT: 3456 };
  // Нормализуем сохранённые аватарки YouTube при старте (до первых запросов UI)
  normalizeStoredYouTubeAvatars();
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // CORS для локального UI (нужен, если страница открыта из пакета NW.js/chrome-extension)
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // Быстрая проверка доступности сервера (используется splash-экраном)
  app.get('/api/ping', (req, res) => res.json({ ok: true }));

  // Middleware: отключаем кэширование для всех HTML
  app.use((req, res, next) => {
    if (req.path.endsWith('.html') || req.path === '/' || req.path === '/admin') {
      res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
    }
    next();
  });

  // Страница админ-панели
  app.get(['/', '/admin'], (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(APP_NW_DIR, 'dashboard.html'));
  });

  // Статический CSS дашборда
  app.get('/dashboard.css', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(APP_NW_DIR, 'dashboard.css'));
  });

  // Статический JS дашборда
  app.get('/dashboard.js', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, no-transform');
    res.set('Content-Type', 'application/javascript');
    res.sendFile(path.join(APP_NW_DIR, 'dashboard.js'));
  });

  // Boot-скрипт (подключается в dashboard.html как ES-модуль)
  app.get('/boot.js', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, no-transform');
    res.set('Content-Type', 'application/javascript');
    res.sendFile(path.join(APP_NW_DIR, 'boot.js'));
  });

  // Иконка дашборда (праздничная; приоритет — пользовательский кэш, затем ресурсы UI)
  app.get('/icon.ico', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, no-transform');
    res.set('Content-Type', 'image/x-icon');
    const cachedIcon = path.join(getDataDir(), 'icons', 'icon.ico');
    res.sendFile(fs.existsSync(cachedIcon) ? cachedIcon : path.join(APP_NW_DIR, 'icon.ico'));
  });

  // === Виджет чата OBS ===
  app.get('/chat', (req, res) => {
    // Виджет читает тему только из параметра ?theme=...
    // Если параметр не передан (OBS-источник открывает /chat), подставляем сохранённую тему
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    const themeParam = req.query.theme;
    if (!themeParam) {
      const savedTheme = state.db.chatTheme || CONFIG.CHAT_THEME || 'default';
      const qs = new URLSearchParams(req.query);
      qs.set('theme', savedTheme);
      return res.redirect(302, `/chat?${qs.toString()}`);
    }

    // Отправляем соответствующий HTML файл с поддержкой тем
    const chatWidgetPath = path.join(APP_NW_DIR, 'chat-widget-full.html');
    if (fs.existsSync(chatWidgetPath)) {
      res.sendFile(chatWidgetPath);
    } else {
      // Fallback на оригинальный виджет
      res.sendFile(path.join(APP_NW_DIR, 'chat-widget.html'));
    }
  });

  // Статические файлы виджетов
  app.get('/widget-core.js', (req, res) => {
    res.sendFile(path.join(APP_NW_DIR, 'widgets', 'widget-core.js'));
  });
  app.get('/widget-config.css', (req, res) => {
    res.sendFile(path.join(APP_NW_DIR, 'widgets', 'widget-config.css'));
  });
  app.get('/widget-style.css', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(APP_NW_DIR, 'widgets', 'widget-style.css'));
  });
  app.get('/widget-3d-core.js', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.set('Content-Type', 'application/javascript');
    res.sendFile(path.join(APP_NW_DIR, 'widgets', 'widget-3d-core.js'));
  });

  // Виджет лайков OBS
  app.get('/likes', (req, res) => {
    // Приоритет: CONFIG.WIDGET_FILE > state.db.widgetStyle > fallback
    let widgetFile = null;
    
    if (CONFIG.WIDGET_FILE && fs.existsSync(CONFIG.WIDGET_FILE)) {
      widgetFile = CONFIG.WIDGET_FILE;
    } else if (state.db.widgetStyle) {
      widgetFile = resolveWidgetStyleFile(state.db.widgetStyle);
    }
    
    if (widgetFile && fs.existsSync(widgetFile)) {
      res.sendFile(widgetFile);
    } else {
      res.send(`<html><body style="background:transparent;color:#fff;font-family:sans-serif;">Likes: <span id="c">${getVisibleLikes()}</span><script>new EventSource('/api/likes-stream').onmessage=e=>document.getElementById('c').textContent=JSON.parse(e.data).likes</script></body></html>`);
    }
  });

  // SSE поток админ-панели
  app.get('/api/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    state.adminClients.add(res);

    // При первом подключении сразу получаем актуальные лайки с YouTube (только в боевом режиме)
    let snapshot = getStatusSnapshot();
    const liveVideoId = CONFIG.MANUAL_VIDEO_ID || state.currentVideoId;
    if (!CONFIG.TEST_MODE && liveVideoId) {
      try {
        const { google } = require('googleapis');
        const token = CONFIG.BOT_REFRESH_TOKEN || CONFIG.STREAMER_REFRESH_TOKEN;
        if (token) {
          const oauth2 = new google.auth.OAuth2(
            CONFIG.CLIENT_ID,
            CONFIG.CLIENT_SECRET,
            CONFIG.REDIRECT_URI
          );
          oauth2.setCredentials({ refresh_token: token });
          const yt = google.youtube({ version: 'v3', auth: oauth2 });
          const vidRes = await yt.videos.list({ part: ['statistics'], id: [liveVideoId] });
          const stats = vidRes.data.items?.[0]?.statistics;
          if (stats && stats.likeCount != null) {
            const ytLikes = Number(stats.likeCount);
            if (Number.isFinite(ytLikes) && ytLikes !== (Number(state.db.likes) || 0)) {
              state.db.likes = ytLikes;
              saveDb();
              snapshot = getStatusSnapshot();
            }
          }
        }
      } catch (e) {
        // Не критично — отправим текущее значение
      }
    }

    // Синхронизируем CONFIG с state.db (все изменения идут в state.db)
    const syncKeys = ['TEST_MODE', 'WEB_PORT', 'OBS_URL', 'OBS_PASSWORD', 'MANUAL_VIDEO_ID', 'STREAMER_CHANNEL_ID',
      'STREAMER_NAME', 'STREAMER_AVATAR', 'BOT_CHANNEL_ID', 'BOT_NAME', 'BOT_AVATAR',
      'CHAT_MESSAGE_HIDE_MS', 'CLIENT_ID', 'CLIENT_SECRET', 'REDIRECT_URI',
      'STREAMER_REFRESH_TOKEN', 'BOT_REFRESH_TOKEN',
      'TWITCH_CHANNEL', 'TWITCH_CHANNEL_AVATAR', 'TWITCH_OAUTH',
      'TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET', 'TWITCH_REDIRECT_URI',
      'VKPLAY_CLIENT_ID', 'VKPLAY_CLIENT_SECRET', 'VKPLAY_REDIRECT_URI', 'VKPLAY_CHANNEL_SLUG',
      'VKPLAY_CHANNEL_AVATAR',
      'SOUND_COMMANDS', 'MOD_SOUND_COMMANDS', 'VIP_SOUND_COMMANDS',
      'LIKE_SOUND_STEP', 'LIKE_SOUND_FILE', 'LIKE_MILESTONE_STEP', 'GIVEAWAY_TRIGGER', 'GIVEAWAY_TRIGGERS',
      'GIVEAWAY_SOUND_FILE', 'GIVEAWAY_END_SOUND_FILE', 'LIKE_MULTIPLIER',
      'GIVEAWAY_START_MESSAGE', 'GIVEAWAY_END_MESSAGE',
      'GIVEAWAY_DURATION_MS', 'GIVEAWAY_DURATION_MANUAL_MS', 'GIVEAWAY_DURATION_AUTO_MS',
      'GIVEAWAY_AUTO_THRESHOLDS', 'GIVEAWAY_PRIZE_MANUAL', 'GIVEAWAY_PRIZE_AUTO',
      'LIKE_CHECK_INTERVAL_MS', 'POST_INTERVAL_MS', 'POST_GAP_MS',
      'INACTIVITY_LIMIT_MS', 'COMMAND_COOLDOWN_MS', 'TEXT_COMMANDS', 'LINKS',
      'OBS_SOURCES', 'OBS_AUTO_ADD_SOURCES', 'OBS_SCENES', 'WIDGET_FILE', 'CHAT_THEME',
      'WELCOME_ENABLED', 'WELCOME_MESSAGE'];
    for (let i = 0; i < syncKeys.length; i++) {
      const k = syncKeys[i];
      if (state.db[k] !== undefined) CONFIG[k] = state.db[k];
    }
    normalizeStoredYouTubeAvatars();
    // Восстанавливаем WIDGET_FILE из widgetStyle
    if (state.db.widgetStyle) {
      const resolvedWidgetFile = resolveWidgetStyleFile(state.db.widgetStyle);
      if (resolvedWidgetFile) {
        CONFIG.WIDGET_FILE = resolvedWidgetFile;
      }
    }
    if (state.db.obsSources && Object.keys(state.db.obsSources).length > 0) {
      CONFIG.OBS_SOURCES = state.db.obsSources;
    }

    // Debug: логирование отправляемых данных
    // addLog(`SSE init: SOUND_COMMANDS=${JSON.stringify(CONFIG.SOUND_COMMANDS)}, TEXT_COMMANDS=${JSON.stringify(CONFIG.TEXT_COMMANDS)}, users=${Object.keys(state.db.users || {}).length}`, 'info');

    res.write(`event: init\ndata: ${JSON.stringify({
      status: snapshot,
      config: CONFIG,
      logs: state.logs,
      users: state.db.users,
      widgetStyle: state.db.widgetStyle || '',
      chatTheme: state.db.chatTheme || 'default',
      obsSources: state.db.obsSources || {}
    })}\n\n`);

    req.on('close', () => state.adminClients.delete(res));
  });

  // SSE поток виджета чата OBS
  app.get('/api/chat-stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    state.chatClients.add(res);
    res.write(`event: config\ndata: ${JSON.stringify({
      hideMs: Number(CONFIG.CHAT_MESSAGE_HIDE_MS ?? 15000),
      theme: state.db.chatTheme || CONFIG.CHAT_THEME || 'default'
    })}\n\n`);

    req.on('close', () => state.chatClients.delete(res));
  });

  // Получить историю чата
  app.get('/api/chat/history', (req, res) => {
    const history = state.chatHistory || [];
    respond(res, { history }, 'Получена история чата');
  });

  // SSE поток виджета лайков
  app.get('/api/likes-stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    state.likeClients.add(res);
    res.write(`data: ${JSON.stringify({ likes: getVisibleLikes() })}\n\n`);
    req.on('close', () => state.likeClients.delete(res));
  });

  // SSE поток данных виджета (лайки + раздачи)
  state.widgetClients = new Set();
  app.get('/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    state.widgetClients.add(res);
    
    function sendSnapshot() {
      const gw = state.giveaway;
      const data = {
        likes: getVisibleLikes(),
        giveawayActive: gw.active,
        giveawayTrigger: CONFIG.GIVEAWAY_TRIGGERS || CONFIG.GIVEAWAY_TRIGGER || '+',
        giveawayReward: gw.prize,
        currencyName: CONFIG.CURRENCY_NAME || 'коины',
        claimedCount: gw.participants?.size || 0
      };
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    }
    
    sendSnapshot();
    req.on('close', () => state.widgetClients.delete(res));
  });

  // Получение настроек
  app.get('/api/config', (req, res) => {
    // Синхронизируем CONFIG с state.db перед ответом
    const syncKeys = ['SOUND_PRICE', 'VIP_SOUND_PRICE', 'MOD_SOUND_PRICE', 'COINS_PER_MESSAGE', 'CURRENCY_NAME',
      'TEST_MODE', 'WEB_PORT', 'OBS_URL', 'OBS_PASSWORD', 'MANUAL_VIDEO_ID', 'STREAMER_CHANNEL_ID',
      'STREAMER_NAME', 'STREAMER_AVATAR', 'BOT_CHANNEL_ID', 'BOT_NAME', 'BOT_AVATAR',
      'CHAT_MESSAGE_HIDE_MS', 'CLIENT_ID', 'CLIENT_SECRET', 'REDIRECT_URI',
      'STREAMER_REFRESH_TOKEN', 'BOT_REFRESH_TOKEN',
      'TWITCH_CHANNEL', 'TWITCH_CHANNEL_AVATAR', 'TWITCH_OAUTH',
      'TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET', 'TWITCH_REDIRECT_URI',
      'VKPLAY_CLIENT_ID', 'VKPLAY_CLIENT_SECRET', 'VKPLAY_REDIRECT_URI', 'VKPLAY_CHANNEL_SLUG',
      'VKPLAY_CHANNEL_AVATAR',
      'SOUND_COMMANDS', 'MOD_SOUND_COMMANDS', 'VIP_SOUND_COMMANDS',
      'LIKE_SOUND_STEP', 'LIKE_SOUND_FILE', 'LIKE_MILESTONE_STEP',
      'GIVEAWAY_TRIGGER', 'GIVEAWAY_TRIGGERS', 'GIVEAWAY_SOUND_FILE', 'GIVEAWAY_END_SOUND_FILE',
      'GIVEAWAY_START_MESSAGE', 'GIVEAWAY_END_MESSAGE',
      'LIKE_MULTIPLIER', 'GIVEAWAY_DURATION_MS', 'GIVEAWAY_DURATION_MANUAL_MS', 'GIVEAWAY_DURATION_AUTO_MS',
      'GIVEAWAY_AUTO_THRESHOLDS', 'GIVEAWAY_PRIZE_MANUAL', 'GIVEAWAY_PRIZE_AUTO',
      'LIKE_CHECK_INTERVAL_MS', 'POST_INTERVAL_MS', 'POST_GAP_MS',
      'INACTIVITY_LIMIT_MS', 'COMMAND_COOLDOWN_MS', 'TEXT_COMMANDS', 'LINKS',
      'OBS_SOURCES', 'OBS_AUTO_ADD_SOURCES', 'OBS_SCENES',
      'WELCOME_ENABLED', 'WELCOME_MESSAGE'];
    for (const key of syncKeys) {
      if (state.db[key] !== undefined) {
        CONFIG[key] = state.db[key];
      }
    }

    // Нормализуем сохранённые URL аватарок YouTube (старый домен ggpht и большой размер)
    normalizeStoredYouTubeAvatars();
    res.json({
      config: CONFIG,
      widgetStyle: state.db.widgetStyle || '',
      chatTheme: state.db.chatTheme || 'default',
      obsSources: state.db.obsSources || {},
      users: state.db.users || {},
      logs: state.logs || []
    });
  });

  // Обновление настроек
  app.post('/api/config', (req, res) => {
    const updates = req.body || {};
    
    // Merge obsSources from updates
    if (updates.obsSources) {
      const existing = state.db.obsSources || {};
      for (const key of Object.keys(updates.obsSources)) {
        existing[key] = { ...existing[key], ...updates.obsSources[key] };
      }
      state.db.obsSources = existing;
      updates.obsSources = existing;
      saveDb();
    }
    
    updateConfig(updates);
    
    // Синхронизируем CONFIG и state.config с обновлениями (уже нормализованными updateConfig)
    for (const key of Object.keys(updates)) {
      const value = state.config && state.config[key] !== undefined ? state.config[key] : updates[key];
      CONFIG[key] = value;
      if (state.config) state.config[key] = value;
    }
    
    if (updates.CHAT_MESSAGE_HIDE_MS !== undefined) {
      broadcastChat('config', { hideMs: Number(updates.CHAT_MESSAGE_HIDE_MS ?? 15000) });
    }
    respond(res, { ok: true, config: CONFIG }, 'Настройки сохранены в db.json');
    broadcastAdmin('status', getStatusSnapshot());
    broadcastAdmin('users', state.db.users);
    broadcastAdmin('config', CONFIG);
    broadcastWidgetState();
    if (updates.TEST_MODE !== undefined) {
      broadcastLikes(getVisibleLikes());
    }
  });

  // Симуляция сообщения из чата
  app.post('/api/simulate/message', async (req, res) => {
    const { author = 'TestUser', text = 'Привет!', isMod = false, isOwner = false } = req.body || {};
    await handleIncomingMessage({ userId: `sim_${author}`, author, text, isMod, isOwner });
    respond(res, { ok: true }, 'Симуляция сообщения', 'info');
  });

  // Симуляция лайков (только в тестовом режиме; реальные лайки не затрагиваются)
  app.post('/api/simulate/likes', async (req, res) => {
    if (!CONFIG.TEST_MODE) {
      return respond(
        res,
        { ok: false, error: 'Симуляция лайков доступна только в тестовом режиме' },
        'Симуляция лайков отклонена: включён боевой режим',
        'warn'
      );
    }
    const raw = req.body?.likes;
    const currentTestLikes = Number(state.db.testLikes) || 0;
    const count = Number(raw !== undefined && raw !== null ? raw : currentTestLikes + 10);
    if (!Number.isFinite(count) || count < 0) {
      return respond(res, { ok: false, error: 'Некорректное количество лайков' }, 'Симуляция лайков: ошибка параметра', 'warn');
    }
    await handleLikeUpdate(count);
    respond(
      res,
      { ok: true, likes: getVisibleLikes(), testLikes: Number(state.db.testLikes) || 0 },
      `Симуляция лайков (тест): ${count}`,
      'info'
    );
  });

  // Ручной запуск звука по команде (P1.6: поддержка VIP + реальная обработка ok/ошибок)
  app.post('/api/sound/play', (req, res) => {
    const { cmd, vip, mod } = req.body || {};
    let file;
    if (vip) {
      file = CONFIG.VIP_SOUND_COMMANDS?.[cmd];
    } else if (mod) {
      file = CONFIG.MOD_SOUND_COMMANDS?.[cmd];
    } else {
      file = CONFIG.SOUND_COMMANDS?.[cmd] || CONFIG.MOD_SOUND_COMMANDS?.[cmd];
    }
    if (file) {
      const ok = playSoundInOBS(file);
      if (!ok) {
        return respond(res, { ok: false, error: 'OBS недоступен или файл не найден' }, `Ошибка звука: ${cmd}`, 'warn');
      }
    }
    respond(res, { ok: true, file }, `Тест звука: ${cmd}${vip ? ' (VIP)' : ''}${mod ? ' (MOD)' : ''}`, 'info');
  });

  // P1.6: Загрузка звуковых файлов на сервер
  app.post('/api/sound/upload', (req, res) => {
    const { filename, data } = req.body || {};
    if (!filename || !data) {
      return respond(res, { ok: false, error: 'Нет filename или data' }, 'Загрузка звука: пропущены параметры', 'warn');
    }
    try {
      const soundsDir = getSoundsDir();
      const filePath = path.join(soundsDir, filename);
      fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
      respond(res, { ok: true, path: filePath }, `Звук загружен: ${filename}`, 'info');
    } catch (err) {
      respond(res, { ok: false, error: err.message }, `Ошибка загрузки звука: ${err.message}`, 'error');
    }
  });

  // Ручной запуск звука по пути к файлу
  app.post('/api/sound/play-file', (req, res) => {
    const { file } = req.body || {};
    if (file) playSoundInOBS(file);
    respond(res, { ok: true }, 'Тест звука по файлу', 'info');
  });

  // Воспроизведение звука события (giveaway_start, giveaway_end, like_sound)
  app.post('/api/sound/play-event', (req, res) => {
    const { eventKey } = req.body || {};
    const eventSounds = {
      giveaway_start: state.config.GIVEAWAY_SOUND_FILE,
      giveaway_end: state.config.GIVEAWAY_END_SOUND_FILE,
      like_sound: state.config.LIKE_SOUND_FILE
    };
    const file = eventSounds[eventKey];
    addLog(`[play-event] eventKey: ${eventKey}, file: "${file}", length: ${file?.length}`, 'info');
    addLog(`[play-event] state.config.GIVEAWAY_SOUND_FILE: "${state.config.GIVEAWAY_SOUND_FILE}"`, 'info');
    addLog(`[play-event] state.config.GIVEAWAY_END_SOUND_FILE: "${state.config.GIVEAWAY_END_SOUND_FILE}"`, 'info');
    addLog(`[play-event] state.config.LIKE_SOUND_FILE: "${state.config.LIKE_SOUND_FILE}"`, 'info');
    addLog(`[play-event] OBS connected: ${state.obsConnected}, OBS instance: ${!!getObsInstance()}`, 'info');
    if (file) {
      // giveaway_start и giveaway_end — приоритетные (прерывают текущий звук)
      const isPriority = (eventKey === 'giveaway_start' || eventKey === 'giveaway_end');
      addLog(`[play-event] Calling enqueueSound with priority=${isPriority}`, 'info');
      enqueueSound(file, `Событие: ${eventKey}`, isPriority);
    } else {
      addLog(`[play-event] No file found for eventKey: ${eventKey}`, 'warn');
    }
    respond(res, { ok: true }, `Тест звука события: ${eventKey}`, 'info');
  });

  // Управление раздачей
  app.post('/api/giveaway/start', (req, res) => {
    const { prize, durationMs } = req.body || {};
    startGiveaway(prize || 10, durationMs || 60000);
    respond(res, { ok: true }, 'Раздача запущена вручную', 'success');
  });

  app.post('/api/giveaway/stop', (req, res) => {
    finishGiveaway();
    respond(res, { ok: true }, 'Раздача остановлена вручную', 'info');
  });

  // Очистка виджета чата в OBS
  app.post('/api/chat/clear', (req, res) => {
    broadcastChat('clear', {});
    respond(res, { ok: true }, 'Экран виджета чата OBS очищен.');
  });

  // === Управление пользователями ===

  // Получить всех пользователей
  app.get('/api/users', (req, res) => {
    res.json({ users: state.db.users });
  });

  // Изменение баланса пользователя
  app.post('/api/users/coins', (req, res) => {
    const { userId, name, delta = 0 } = req.body || {};
    const u = getOrCreateAdminUser(userId, name);
    u.coins = Math.max(0, u.coins + Number(delta));
    saveDb();
    broadcastAdmin('users', state.db.users);
    respond(res, { ok: true, users: state.db.users }, `Баланс ${name}: +${delta}`, 'info');
  });

  // Установить точное количество баллов
  app.post('/api/users/set-coins', (req, res) => {
    const { userId, name, coins = 0 } = req.body || {};
    const u = getOrCreateAdminUser(userId, name);
    u.coins = Math.max(0, Number(coins));
    saveDb();
    broadcastAdmin('users', state.db.users);
    respond(res, { ok: true, users: state.db.users }, `Баланс ${name}: ${coins}`, 'info');
  });

  // Изменение ролей пользователя
  app.post('/api/users/set-role', (req, res) => {
    const { userId, name, isMod, isOwner, isVip } = req.body || {};
    const u = getOrCreateAdminUser(userId, name);
    if (isMod !== undefined) u.isMod = !!isMod;
    if (isOwner !== undefined) u.isOwner = !!isOwner;
    if (isVip !== undefined) u.isVip = !!isVip;
    saveDb();
    broadcastAdmin('users', state.db.users);
    respond(res, { ok: true, users: state.db.users }, `Роли ${name} обновлены`, 'info');
  });

  // Удаление пользователя
  app.post('/api/users/delete', (req, res) => {
    const { userId } = req.body || {};
    if (userId && state.db.users[userId]) {
      const name = state.db.users[userId].name;
      delete state.db.users[userId];
      saveDb();
      addLog(`Пользователь "${name}" удалён`, 'info');
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('users', state.db.users);
    }
    respond(res, { ok: true, users: state.db.users }, 'Пользователь удалён');
  });

  // Изменение баланса (+ или -)
  app.post('/api/users/adjust-coins', (req, res) => {
    const { userId, name, amount = 0 } = req.body || {};
    const u = getOrCreateAdminUser(userId, name);
    u.coins = Math.max(0, u.coins + Number(amount));
    saveDb();
    broadcastAdmin('users', state.db.users);
    respond(res, { ok: true, users: state.db.users }, `Баланс ${name}: ${amount > 0 ? '+' : ''}${amount}`, 'info');
  });

  // === Управление командами ===

  /** Сохранить CONFIG в state.db и на диск */
  function saveConfigFile() {
    const keys = Object.keys(CONFIG);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k !== 'WIDGET_FILE' && k !== 'OBS_SOURCES' && CONFIG[k] !== undefined) {
        state.db[k] = CONFIG[k];
      }
    }
    saveDb();
  }

  // Добавить звуковую команду
  app.post('/api/commands/sound/add', (req, res) => {
    const { cmd, file } = req.body || {};
    if (cmd && file) {
      const soundPath = resolveSoundFilePath(file);
      if (!CONFIG.SOUND_COMMANDS) CONFIG.SOUND_COMMANDS = {};
      if (!state.db.SOUND_COMMANDS) state.db.SOUND_COMMANDS = {};
      CONFIG.SOUND_COMMANDS[cmd] = soundPath;
      state.db.SOUND_COMMANDS[cmd] = soundPath;
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `Звуковая команда добавлена: ${cmd}`, 'success');
  });

  // Удалить звуковую команду
  app.post('/api/commands/sound/delete', (req, res) => {
    const { cmd } = req.body || {};
    if (cmd && CONFIG.SOUND_COMMANDS[cmd]) {
      delete CONFIG.SOUND_COMMANDS[cmd];
      if (state.db.SOUND_COMMANDS) delete state.db.SOUND_COMMANDS[cmd];
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `Звуковая команда удалена: ${cmd}`);
  });

  // Добавить текстовую команду
  app.post('/api/commands/text/add', (req, res) => {
    const { cmd, text } = req.body || {};
    if (cmd && text) {
      CONFIG.TEXT_COMMANDS[cmd] = text;
      state.db.TEXT_COMMANDS[cmd] = text;
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `Текстовая команда добавлена: ${cmd}`, 'success');
  });

  // Удалить текстовую команду
  app.post('/api/commands/text/delete', (req, res) => {
    const { cmd } = req.body || {};
    if (cmd && CONFIG.TEXT_COMMANDS[cmd]) {
      delete CONFIG.TEXT_COMMANDS[cmd];
      if (state.db.TEXT_COMMANDS) delete state.db.TEXT_COMMANDS[cmd];
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `Текстовая команда удалена: ${cmd}`);
  });

  // Обновить цену звука
  app.post('/api/commands/set-price', (req, res) => {
    const { price } = req.body || {};
    if (price !== undefined) {
      CONFIG.SOUND_PRICE = Number(price);
      state.db.SOUND_PRICE = Number(price);
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `Цена звука изменена на: ${price}`, 'info');
  });

  // Добавить VIP звуковую команду
  app.post('/api/commands/vip-sound/add', (req, res) => {
    const { cmd, file } = req.body || {};
    if (cmd && file) {
      if (!state.db.VIP_SOUND_COMMANDS) state.db.VIP_SOUND_COMMANDS = {};
      const soundPath = resolveSoundFilePath(file);
      state.db.VIP_SOUND_COMMANDS[cmd] = soundPath;
      if (!CONFIG.VIP_SOUND_COMMANDS) CONFIG.VIP_SOUND_COMMANDS = {};
      CONFIG.VIP_SOUND_COMMANDS[cmd] = soundPath;
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `VIP-команда добавлена: ${cmd}`, 'success');
  });

  // Удалить VIP звуковую команду
  app.post('/api/commands/vip-sound/delete', (req, res) => {
    const { cmd } = req.body || {};
    if (cmd && state.db.VIP_SOUND_COMMANDS && state.db.VIP_SOUND_COMMANDS[cmd]) {
      delete state.db.VIP_SOUND_COMMANDS[cmd];
      if (CONFIG.VIP_SOUND_COMMANDS) delete CONFIG.VIP_SOUND_COMMANDS[cmd];
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `VIP-команда удалена: ${cmd}`);
  });

  // Добавить MOD звуковую команду
  app.post('/api/commands/mod-sound/add', (req, res) => {
    const { cmd, file } = req.body || {};
    if (cmd && file) {
      if (!state.db.MOD_SOUND_COMMANDS) state.db.MOD_SOUND_COMMANDS = {};
      const soundPath = resolveSoundFilePath(file);
      state.db.MOD_SOUND_COMMANDS[cmd] = soundPath;
      if (!CONFIG.MOD_SOUND_COMMANDS) CONFIG.MOD_SOUND_COMMANDS = {};
      CONFIG.MOD_SOUND_COMMANDS[cmd] = soundPath;
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `MOD-команда добавлена: ${cmd}`, 'success');
  });

  // Удалить MOD звуковую команду
  app.post('/api/commands/mod-sound/delete', (req, res) => {
    const { cmd } = req.body || {};
    if (cmd && state.db.MOD_SOUND_COMMANDS && state.db.MOD_SOUND_COMMANDS[cmd]) {
      delete state.db.MOD_SOUND_COMMANDS[cmd];
      if (CONFIG.MOD_SOUND_COMMANDS) delete CONFIG.MOD_SOUND_COMMANDS[cmd];
      saveDb();
      broadcastAdmin('status', getStatusSnapshot());
      broadcastAdmin('config', CONFIG);
    }
    respond(res, { ok: true, config: CONFIG }, `MOD-команда удалена: ${cmd}`);
  });

  // === Управление стилями виджета лайков ===

  // Получить список стилей
  app.get('/api/likes/styles', (req, res) => {
    try {
      const { newStyles, oldStyles, styles } = getWidgetStylesList();
      res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.json({ styles, newStyles, oldStyles });
    } catch (err) {
      res.json({ styles: [], newStyles: [], oldStyles: [], error: err.message });
    }
  });

  // Применить стиль
  app.post('/api/likes/style', async (req, res) => {
    const { style } = req.body || {};
    if (!style) return res.status(400).json({ ok: false });

    const widgetPath = resolveWidgetStyleFile(style);
    if (!widgetPath) {
      return res.status(404).json({ ok: false, error: 'Стиль не найден' });
    }

    CONFIG.WIDGET_FILE = widgetPath;
    addLog(`Стиль виджета изменён на: ${style}`, 'success');

    // Сохраняем стиль в базу
    state.db.widgetStyle = style;
    updateConfig({ widgetStyle: style });

    // Обновляем OBS widget URL
    broadcastAdmin('status', getStatusSnapshot());

    // Перезагружаем виджет в OBS
    try {
      await restartSource('default', 'BotLikesWidget');
    } catch (e) {
      console.error('Ошибка перезагрузки виджета в OBS:', e.message);
    }

    respond(res, { ok: true, style, url: `http://localhost:${CONFIG.WEB_PORT}/likes` }, `Стиль применён: ${style}`, 'success');
  });

  // === Управление темами чата ===

  // Получить список доступных тем чата
  app.get('/api/chat/themes', (req, res) => {
    const themes = [
      'default', 'gothic', 'cyberpunk', 'inferno', 'emerald', 'royal_gold',
      'frost', 'sakura', 'toxic', 'blood_moon', 'synthwave', 'diamond',
      'coffee', 'cosmos', 'magic', 'champion', 'love', 'phantom',
      'starlight', 'ocean', 'music_vibe', 'neon', 'matrix', 'sunset',
      'nordic', 'candy'
    ];
    respond(res, { themes }, 'Список тем чата отправлен');
  });

  // Сохранить выбранную тему чата
  app.post('/api/chat/theme', async (req, res) => {
    const { theme } = req.body || {};
    if (!theme) return res.status(400).json({ ok: false, error: 'Тема не указана' });

    // Проверяем, что тема существует (опционально)
    const validThemes = [
      'default', 'gothic', 'cyberpunk', 'inferno', 'emerald', 'royal_gold',
      'frost', 'sakura', 'toxic', 'blood_moon', 'synthwave', 'diamond',
      'coffee', 'cosmos', 'magic', 'champion', 'love', 'phantom',
      'starlight', 'ocean', 'music_vibe', 'neon', 'matrix', 'sunset',
      'nordic', 'candy'
    ];
    
    if (!validThemes.includes(theme)) {
      return res.status(400).json({ ok: false, error: 'Недопустимая тема' });
    }

    // Сохраняем тему в базу
    state.db.chatTheme = theme;
    updateConfig({ chatTheme: theme });
    
    addLog(`Тема чата изменена на: ${theme}`, 'success');
    broadcastAdmin('status', getStatusSnapshot());

    // Применяем тему в уже открытом виджете OBS без перезагрузки страницы,
    // чтобы сообщения в чате не сбрасывались — меняется только стиль
    broadcastChat('config', {
      hideMs: Number(CONFIG.CHAT_MESSAGE_HIDE_MS ?? 15000),
      theme
    });

    respond(res, { ok: true, theme }, `Тема чата применена: ${theme}`, 'success');
  });

  // === Управление звуками событий ===

  // Получить/сохранить звуки событий
  app.post('/api/events/sounds', (req, res) => {
    const { giveaway_start, giveaway_end, like_sound, like_step } = req.body || {};
    addLog(`[events/sounds] Получены звуки: giveaway_start="${giveaway_start}", giveaway_end="${giveaway_end}", like_sound="${like_sound}"`, 'info');
    
    if (giveaway_start !== undefined) {
      CONFIG.GIVEAWAY_SOUND_FILE = resolveSoundFilePath(giveaway_start);
      addLog(`[events/sounds] GIVEAWAY_SOUND_FILE установлен: "${CONFIG.GIVEAWAY_SOUND_FILE}"`, 'info');
    }
    if (giveaway_end !== undefined) {
      CONFIG.GIVEAWAY_END_SOUND_FILE = resolveSoundFilePath(giveaway_end);
      addLog(`[events/sounds] GIVEAWAY_END_SOUND_FILE установлен: "${CONFIG.GIVEAWAY_END_SOUND_FILE}"`, 'info');
    }
    if (like_sound !== undefined) CONFIG.LIKE_SOUND_FILE = resolveSoundFilePath(like_sound);
    if (like_step !== undefined) CONFIG.LIKE_SOUND_STEP = Number(like_step);
    
    saveConfigFile();
    respond(res, { ok: true, config: CONFIG }, 'Звуки событий обновлены', 'success');
    broadcastAdmin('status', getStatusSnapshot());
    broadcastAdmin('users', state.db.users);
    broadcastAdmin('config', CONFIG);
  });

  // === Получить ID текущего стрима стримера ===
  app.get('/api/youtube/stream-id', async (req, res) => {
    const refreshToken = CONFIG.STREAMER_REFRESH_TOKEN;
    if (!refreshToken || refreshToken.length < 10) {
      return res.json({ ok: false, error: 'Нет токена стримера' });
    }

    try {
      const oauth2 = new google.auth.OAuth2(
        CONFIG.CLIENT_ID,
        CONFIG.CLIENT_SECRET,
        CONFIG.REDIRECT_URI
      );
      oauth2.setCredentials({ refresh_token: refreshToken });
      const yt = google.youtube({ version: 'v3', auth: oauth2 });

      let videoId = null;
      let channelId = null;

      // Определяем channelId: из настроек или из токена
      if (CONFIG.STREAMER_CHANNEL_ID) {
        channelId = CONFIG.STREAMER_CHANNEL_ID;
        addLog(`Используем STREAMER_CHANNEL_ID: ${channelId}`, 'info');
      } else {
        // Получаем channelId аккаунта токена через channels.list
        const channelData = await yt.channels.list({
          part: ['snippet', 'contentDetails'],
          mine: true
        });
        if (channelData.items && channelData.items.length > 0) {
          channelId = channelData.items[0].id;
          addLog(`Получен channelId аккаунта токена: ${channelId}`, 'info');
        }
      }

      // === Метод 1: search.list с eventType: live ===
      // search.list с eventType:live ищет ВСЕ live-видео канала (не только broadcast объекты)
      // Это основной метод — работает для стримов из YouTube Studio и OBS
      addLog('Метод 1: search.list(eventType:live, channelId)', 'info');
      try {
        const searchData = await yt.search.list({
          part: ['snippet'],
          type: ['video'],
          eventType: 'live',
          channelId: channelId,
          order: 'relevance',
          maxResults: 5
        });

        addLog(`Метод 1: totalResults=${searchData.data?.pageInfo?.totalResults}, items=${searchData.data?.items?.length}`, 'info');
        if (searchData.data?.items?.length > 0) {
          searchData.data.items.forEach((item, i) => {
            addLog(`  [${i}] videoId=${item.id?.videoId}, title=${item.snippet?.title}`, 'info');
          });
        }

        if (searchData.data?.items?.length > 0) {
          videoId = searchData.data.items[0].id.videoId;
          addLog(`Метод 1 найден: live видео (search): ${videoId}`, 'success');
          return res.json({ ok: true, videoId });
        }
        addLog('Метод 1: live видео не найдено', 'warn');
      } catch (searchErr) {
        addLog(`Метод 1 ошибка: ${searchErr.message}`, 'warn');
      }

      // === Метод 2: liveBroadcasts.list(broadcastStatus: active) ===
      // liveBroadcasts.list НЕ принимает channelId — только mine/broadcastStatus/id[]
      // broadcastStatus и mine нельзя использовать вместе
      // Ищем broadcast'ы по broadcastStatus и фильтруем по channelId
      if (channelId) {
        addLog('Метод 2: liveBroadcasts.list(broadcastStatus:active, фильтр по channelId)', 'info');
        try {
          const broadcastData = await yt.liveBroadcasts.list({
            part: ['snippet', 'contentDetails'],
            broadcastStatus: 'active',
            maxResults: 50
          });

          addLog(`Метод 2: totalResults=${broadcastData.data?.pageInfo?.totalResults}, items=${broadcastData.data?.items?.length}`, 'info');
          if (broadcastData.data?.items?.length > 0) {
            broadcastData.data.items.forEach((item, i) => {
              addLog(`  [${i}] broadcastId=${item.id}, channelId=${item.snippet?.channelId}`, 'info');
            });
          }

          if (broadcastData.data?.items?.length > 0) {
            const matched = broadcastData.data.items.find(b => b.snippet?.channelId === channelId);
            if (matched) {
              if (matched.contentDetails?.associatedStreamId) {
                videoId = matched.contentDetails.associatedStreamId;
              } else {
                videoId = matched.id;
              }
              addLog(`Метод 2 найден: active broadcast видео: ${videoId}`, 'success');
              return res.json({ ok: true, videoId });
            } else {
              addLog(`Метод 2: active broadcast для channelId=${channelId} не найден`, 'warn');
            }
          } else {
            addLog('Метод 2: active broadcast не найден', 'warn');
          }
        } catch (bcErr) {
          addLog(`Метод 2 ошибка: ${bcErr.message}`, 'warn');
        }
      } else if (CONFIG.STREAMER_REFRESH_TOKEN) {
        // STREAMER_CHANNEL_ID НЕ установлен, но есть токен — используем mine: true
        addLog('Метод 2: liveBroadcasts.list(mine:true)', 'info');
        try {
          const broadcastData = await yt.liveBroadcasts.list({
            part: ['snippet', 'contentDetails'],
            mine: true,
            maxResults: 50
          });

          addLog(`Метод 2 (mine): totalResults=${broadcastData.data?.pageInfo?.totalResults}, items=${broadcastData.data?.items?.length}`, 'info');

          if (broadcastData.data?.items?.length > 0) {
            const matched = broadcastData.data.items.find(b => b.contentDetails?.associatedStreamId);
            if (matched) {
              videoId = matched.contentDetails.associatedStreamId || matched.id;
              addLog(`Метод 2 найден (mine): active broadcast видео: ${videoId}`, 'success');
              return res.json({ ok: true, videoId });
            }
          }
          addLog('Метод 2 (mine): active broadcast не найден', 'warn');
        } catch (bcErr) {
          addLog(`Метод 2 (mine) ошибка: ${bcErr.message}`, 'warn');
        }
      }

      // === Метод 3: liveBroadcasts.list(broadcastStatus: upcoming) ===
      addLog('Метод 3: liveBroadcasts.list(broadcastStatus:upcoming)', 'info');
      try {
        const broadcastData = await yt.liveBroadcasts.list({
          part: ['snippet', 'contentDetails'],
          broadcastStatus: 'upcoming'
        });

        if (broadcastData.data?.items?.length > 0) {
          const matched = broadcastData.data.items.find(b => b.snippet?.channelId === channelId);
          if (matched) {
            if (matched.contentDetails?.associatedStreamId) {
              videoId = matched.contentDetails.associatedStreamId;
            } else {
              videoId = matched.id;
            }
            addLog(`Метод 3 найден: upcoming broadcast видео: ${videoId}`, 'info');
            return res.json({ ok: true, videoId });
          } else {
            addLog('Метод 3: upcoming broadcast для channelId не найден', 'warn');
          }
        } else {
          addLog('Метод 3: upcoming broadcast не найден', 'warn');
        }
      } catch (bcErr) {
        addLog(`Метод 3 ошибка: ${bcErr.message}`, 'warn');
      }

      return res.json({ ok: false, error: 'Не удалось найти live стрим ни одним методом' });
    } catch (err) {
      addLog(`Ошибка получения ID стрима: ${err.message}`, 'error');
      res.json({ ok: false, error: err.message });
    }
  });

  // === Логирование ошибок из NW.js ===
  app.post('/api/log/error', (req, res) => {
    const { msg, url, line, col, stack } = req.body || {};
    addLog(`NW.js Error: ${msg} at ${url}:${line}:${col}\n${stack || ''}`, 'error');
    respond(res, { ok: true });
  });

  // === Логирование из dashboard.js ===
  app.post('/api/log', (req, res) => {
    const { text, type } = req.body || {};
    if (text) addLog(text, type || 'info');
    respond(res, { ok: true });
  });

  // === Логирование консоли DevTools ===
  app.post('/api/devtools-log', (req, res) => {
    // Проверка включения логирования (по умолчанию включено)
    if (CONFIG.DEVTOOLS_LOG_ENABLED === false) {
      return respond(res, { ok: true, skipped: true });
    }
    const { level, message, timestamp, stack } = req.body || {};
    const logDir = getLogsDir();
    const logFile = path.join(logDir, 'devtools.log');
    
    // Ротация лога если превышен размер (10 МБ)
    const MAX_SIZE = 10 * 1024 * 1024;
    try {
      if (fs.existsSync(logFile)) {
        const stats = fs.statSync(logFile);
        if (stats.size > MAX_SIZE) {
          const rotationTimestamp = new Date().toISOString().replace(/[:.]/g, '-');
          const rotatedFile = path.join(logDir, `devtools-${rotationTimestamp}.log`);
          fs.renameSync(logFile, rotatedFile);
          console.log(`Лог DevTools переполнен, создан новый файл: ${rotatedFile}`);
        }
      }
    } catch (err) {
      console.error('Ошибка ротации лога DevTools:', err);
    }
    
    let line = `[${timestamp || new Date().toISOString()}] [${level || 'log'}] ${message}\n`;
    if (stack) line += `    ${stack}\n`;
    
    fs.appendFile(logFile, line, 'utf8', (err) => {
      if (err) console.error('Не удалось записать лог DevTools:', err);
    });
    
    respond(res, { ok: true });
  });

  // === Управление режимами ===

  // Переключение тестовый/боевой режим
  app.post('/api/mode', async (req, res) => {
    const { isLive } = req.body || {};
    CONFIG.TEST_MODE = !isLive;
    state.config.TEST_MODE = CONFIG.TEST_MODE;
    updateConfig({ TEST_MODE: CONFIG.TEST_MODE });

    if (isLive) {
      addLog('Боевой режим — бот может отправлять сообщения', 'success');
      // Автоматически назначаем стримера модератором
      if (CONFIG.STREAMER_CHANNEL_ID) {
        const streamer = getOrCreateUser(CONFIG.STREAMER_CHANNEL_ID, CONFIG.STREAMER_CHANNEL_ID, { isMod: true, isOwner: true });
        streamer.isMod = true;
        streamer.isOwner = true;
        saveDb();
        broadcastAdmin('users', state.db.users);
        addLog(`Стример ${streamer.name} назначен модератором`, 'success');
      }
      refreshLiveLikes().catch(() => {});
    } else {
      addLog('Тестовый режим — бот только читает чат', 'info');
    }

    broadcastAdmin('status', getStatusSnapshot());
    broadcastWidgetState();
    broadcastLikes(getVisibleLikes());
    respond(res, { ok: true, config: CONFIG }, `Режим: ${isLive ? 'боевой' : 'тестовый'}`);
  });

  // === Управление OBS ===

  // Сохранение настроек OBS
  app.post('/api/obs/settings', (req, res) => {
    const { OBS_URL, OBS_PASSWORD, OBS_AUTO_ADD_SOURCES, OBS_SCENES, OBS_SOURCES } = req.body || {};
    const updates = {};
    if (OBS_URL !== undefined) updates.OBS_URL = OBS_URL;
    if (OBS_PASSWORD !== undefined && OBS_PASSWORD !== '') updates.OBS_PASSWORD = OBS_PASSWORD;
    if (OBS_AUTO_ADD_SOURCES !== undefined) updates.OBS_AUTO_ADD_SOURCES = OBS_AUTO_ADD_SOURCES;
    if (OBS_SCENES !== undefined) updates.OBS_SCENES = OBS_SCENES;
    if (OBS_SOURCES !== undefined) {
      updates.OBS_SOURCES = JSON.parse(JSON.stringify(OBS_SOURCES));
      // Сохраняем источники в базу
      state.db.obsSources = JSON.parse(JSON.stringify(OBS_SOURCES));
      saveDb();
    }
    Object.assign(CONFIG, updates);
    updateConfig(updates);
    respond(res, { ok: true, config: CONFIG }, 'Настройки OBS сохранены');
  });

  // === Вспомогательные функции OBS ===

  /** Убедиться что источник существует глобально */
  async function ensureSourceExists(name, kind, settings) {
    try {
      const list = await getObsInstance().call('GetInputList');
      const exists = (list['inputs'] || []).some(i => i.inputName === name);
      if (exists) {
        // Обновляем настройки если источник уже есть
        addLog(`[ensureSourceExists] Обновляем "${name}"`, 'info');
        await getObsInstance().call('SetInputSettings', { inputName: name, inputSettings: settings, update: true });
        return;
      }
    } catch (e) {
      addLog(`Проверка источника "${name}": ${e.message}`, 'warn');
    }

    // Создаём источник на первой сцене
    const scenes = await getScenes();
    if (scenes.length === 0) return;
    try {
      addLog(`[ensureSourceExists] Создаём "${name}" на "${scenes[0]}"`, 'info');
      await getObsInstance().call('CreateInput', {
        inputName: name,
        inputKind: kind,
        sceneName: scenes[0],
        inputSettings: settings
      });
      addLog(`✓ Создан источник "${name}"`, 'success');
    } catch (err) {
      addLog(`✗ Создание "${name}": ${err.message}`, 'error');
    }
  }

  /** Применить источники к OBS (создать + добавить/удалить со сцен) */
  app.post('/api/obs/apply-sources', async (req, res) => {
    try {
      const { OBS_SOURCES } = req.body || {};
      const sources = OBS_SOURCES || {};

      addLog(`[apply-sources] Получено: ${JSON.stringify(sources).substring(0, 300)}`, 'info');

      const scenes = await getScenes();
      addLog(`[apply-sources] Сцены: [${scenes.join(', ')}]`, 'info');

      if (scenes.length === 0) {
        return respond(res, { ok: false, error: 'Нет сцен' }, 'Нет сцен в OBS', 'warn');
      }

      // 1. Сначала создаём/обновляем ВСЕ источники глобально
      const webPort = CONFIG.WEB_PORT;
      await ensureSourceExists('BotSound', 'ffmpeg_source', {
        local_file: CONFIG.GIVEAWAY_SOUND_FILE || '',
        close_when_inactive: 0,
        restart_on_activate: 0,
        monitoring_type: 1
      });
      await ensureSourceExists('BotLikesWidget', 'browser_source', {
        url: `http://localhost:${webPort}/likes`,
        width: sources.WIDGET_LIKES?.width || 400,
        height: sources.WIDGET_LIKES?.height || 100,
        shutdown_on_not_visible: 1
      });
      await ensureSourceExists('BotChatWidget', 'browser_source', {
        url: `http://localhost:${webPort}/chat`,
        width: sources.WIDGET_CHAT?.width || 800,
        height: sources.WIDGET_CHAT?.height || 600,
        shutdown_on_not_visible: 1
      });

      // 2. BotSound — добавляется автоматически при подключении (не трогаем здесь)

      // 3. BotLikesWidget — только на выбранных сценах
      let items;
      if (sources.WIDGET_LIKES) {
        const wName = 'BotLikesWidget';
        const targetScenes = sources.WIDGET_LIKES.scenes || scenes; // Если не выбрано — на все
        addLog(`[apply-sources] WIDGET_LIKES.targetScenes: [${targetScenes.join(', ')}]`, 'info');

        // Добавляем на выбранные
        for (const sceneName of targetScenes) {
          const trimmedTarget = sceneName.trim();
          const match = scenes.find(s => s.trim() === trimmedTarget);
          if (!match) {
            addLog(`[apply-sources] Пропускаем "${trimmedTarget}" — не найдена в сценах OBS`, 'warn');
            continue;
          }
          items = await getSceneSources(match);
          const hasWidget = items.some(s => s.name === wName);
          addLog(`[apply-sources] ${match}: hasWidget=${hasWidget}`, 'info');
          if (!hasWidget) {
            try {
              await getObsInstance().call('CreateSceneItem', { sceneName: match, sourceName: wName });
              addLog(`✓ "${wName}" добавлен на "${match}"`, 'success');
            } catch (err) {
              addLog(`✗ "${wName}": ${err.message}`, 'error');
            }
          }
        }

        // Удаляем с остальных
        for (const sceneName of scenes) {
          const trimmedScene = sceneName.trim();
          const isInTarget = targetScenes.some(t => t.trim() === trimmedScene);
          if (isInTarget) continue;
          addLog(`[apply-sources] Удаляем ${wName} с "${sceneName}"`, 'info');
          items = await getSceneSources(sceneName);
          for (const item of items) {
            if (item.name === wName) {
              try {
                await getObsInstance().call('RemoveSceneItem', { sceneName: sceneName, sceneItemId: item.id });
                addLog(`✗ "${item.name}" удалён с "${sceneName}"`, 'warn');
              } catch (err) {
                addLog(`✗ Удалить "${item.name}": ${err.message}`, 'error');
              }
            }
          }
        }
      } else {
        // Удаляем со всех сцен
        for (const sceneName of scenes) {
          items = await getSceneSources(sceneName);
          for (const item of items) {
            if (item.name === 'BotLikesWidget') {
              try {
                await getObsInstance().call('RemoveSceneItem', { sceneName: sceneName, sceneItemId: item.id });
                addLog(`✗ "${item.name}" удалён с "${sceneName}"`, 'warn');
              } catch (err) {
                addLog(`✗ Удалить "${item.name}": ${err.message}`, 'error');
              }
            }
          }
        }
      }

      // 4. BotChatWidget — только на выбранных сценах
      if (sources.WIDGET_CHAT) {
        const cName = 'BotChatWidget';
        const targetScenes = sources.WIDGET_CHAT.scenes || scenes;
        addLog(`[apply-sources] WIDGET_CHAT.targetScenes: [${targetScenes.join(', ')}]`, 'info');

        // Добавляем на выбранные
        for (const sceneName of targetScenes) {
          const trimmedTarget = sceneName.trim();
          const match = scenes.find(s => s.trim() === trimmedTarget);
          if (!match) {
            addLog(`[apply-sources] Пропускаем "${trimmedTarget}" — не найдена в сценах OBS`, 'warn');
            continue;
          }
          items = await getSceneSources(match);
          const hasWidget = items.some(s => s.name === cName);
          addLog(`[apply-sources] ${match}: hasChatWidget=${hasWidget}`, 'info');
          if (!hasWidget) {
            try {
              await getObsInstance().call('CreateSceneItem', { sceneName: match, sourceName: cName });
              addLog(`✓ "${cName}" добавлен на "${match}"`, 'success');
            } catch (err) {
              addLog(`✗ "${cName}": ${err.message}`, 'error');
            }
          }
        }

        // Удаляем с остальных
        for (const sceneName of scenes) {
          const trimmedScene = sceneName.trim();
          const isInTarget = targetScenes.some(t => t.trim() === trimmedScene);
          if (isInTarget) continue;
          addLog(`[apply-sources] Удаляем ${cName} с "${sceneName}"`, 'info');
          items = await getSceneSources(sceneName);
          for (const item of items) {
            if (item.name === cName) {
              try {
                await getObsInstance().call('RemoveSceneItem', { sceneName: sceneName, sceneItemId: item.id });
                addLog(`✗ "${item.name}" удалён с "${sceneName}"`, 'warn');
              } catch (err) {
                addLog(`✗ Удалить "${item.name}": ${err.message}`, 'error');
              }
            }
          }
        }
      } else {
        // Удаляем со всех сцен
        for (const sceneName of scenes) {
          items = await getSceneSources(sceneName);
          for (const item of items) {
            if (item.name === 'BotChatWidget') {
              try {
                await getObsInstance().call('RemoveSceneItem', { sceneName: sceneName, sceneItemId: item.id });
                addLog(`✗ "${item.name}" удалён с "${sceneName}"`, 'warn');
              } catch (err) {
                addLog(`✗ Удалить "${item.name}": ${err.message}`, 'error');
              }
            }
          }
        }
      }

      addLog('Источники применены к OBS', 'success');
      respond(res, { ok: true }, 'Источники применены');
    } catch (err) {
      addLog(`[apply-sources] Критическая ошибка: ${err.message}`, 'error');
      respond(res, { ok: false, error: err.message }, 'Ошибка применения источников', 'error');
    }
  });
  // === Управление OBS ===

  // Получить список сцен
  app.get('/api/obs/scenes', async (req, res) => {
    const scenes = await getScenes();
    respond(res, { scenes }, 'Получен список сцен');
  });

  // Получить OBS источники
  app.get('/api/obs/sources', (req, res) => {
    respond(res, { obsSources: state.db.obsSources || {} }, 'Получены источники OBS');
  });

  // Получить статус источников в сцене
  app.get('/api/obs/status', async (req, res) => {
    const scenes = await getScenes();
    const result = {};
    for (const scene of scenes) {
      result[scene] = await getSceneStatus(scene);
    }
    respond(res, { scenes: result, status: getStatusSnapshot() }, 'Получен статус OBS');
  });

  // P1.7: JSON endpoint для статуса (вместо SSE /api/stream)
  app.get('/api/status', (req, res) => {
    respond(res, { status: getStatusSnapshot() }, 'Получен статус (JSON)');
  });

  // Перезагрузить источник
  app.post('/api/obs/restart', async (req, res) => {
    const { sceneName, sourceName } = req.body || {};
    const ok = await restartSource(sceneName || 'default', sourceName);
    respond(res, { ok }, `Источник перезагружен: ${sourceName}`);
  });

  // Перезагрузить все источники
  app.post('/api/obs/restart-all', async (req, res) => {
    const sources = CONFIG.OBS_SOURCES || {};
    const sceneName = req.body?.sceneName || 'default';
    let ok = true;
    for (const key of ['WIDGET_LIKES', 'WIDGET_CHAT']) {
      if (sources[key]) {
        const res2 = await restartSource(sceneName, sources[key].name);
        if (!res2) ok = false;
      }
    }
    respond(res, { ok }, `Все источники перезагружены`);
  });

  // === Toggle источника на сценах OBS ===

  // Обновить список сцен источника в БД
  function saveSourceScene(sourceKey, sourceName, sceneName, add) {
    // Базовые параметры источника, если записи в БД ещё нет
    const defaults = sourceKey === 'WIDGET_LIKES'
      ? { name: 'BotLikesWidget', width: 400, height: 100 }
      : sourceKey === 'WIDGET_CHAT'
        ? { name: 'BotChatWidget', width: 450, height: 740 }
        : { name: sourceName };

    if (!state.db.obsSources || typeof state.db.obsSources !== 'object') state.db.obsSources = {};
    if (!state.db.OBS_SOURCES || typeof state.db.OBS_SOURCES !== 'object') state.db.OBS_SOURCES = {};

    const ensureEntry = (obj, fallback) => {
      let entry = obj[sourceKey];
      if (!entry || typeof entry !== 'object') {
        entry = { ...defaults, ...(fallback || {}), scenes: [] };
        obj[sourceKey] = entry;
      }
      if (!Array.isArray(entry.scenes)) {
        entry.scenes = [];
      }
      if (add) {
        if (!entry.scenes.includes(sceneName)) {
          entry.scenes.push(sceneName);
        }
      } else {
        entry.scenes = entry.scenes.filter(s => s.trim() !== sceneName.trim());
      }
      return entry;
    };

    const configSources = (state.config && state.config.OBS_SOURCES) || {};
    const src = ensureEntry(state.db.obsSources, configSources[sourceKey]);
    ensureEntry(state.db.OBS_SOURCES, state.db.obsSources[sourceKey]);

    // Обновляем config (state.config) и сохраняем базу
    updateConfig({
      obsSources: state.db.obsSources,
      OBS_SOURCES: state.db.OBS_SOURCES
    });
    addLog(`[toggle-source] Сохранено: ${sourceKey} scenes = [${src.scenes.join(', ')}]`, 'info');
  }

  // Добавить/удалить источник на сцене по чекбоксу
  app.post('/api/obs/toggle-source', async (req, res) => {
    try {
      const { sourceKey, sceneName, checked } = req.body || {};
      if (!sourceKey || !sceneName || checked === undefined) {
        return res.status(400).json({ ok: false, error: 'Необходимо указать sourceKey, sceneName и checked' });
      }

      addLog(`[toggle-source] ${sourceKey} на "${sceneName}" = ${checked}`, 'info');

      // Определяем имя источника
      let sourceName = null;
      if (sourceKey === 'WIDGET_LIKES') sourceName = 'BotLikesWidget';
      else if (sourceKey === 'WIDGET_CHAT') sourceName = 'BotChatWidget';

      if (!sourceName) {
        return res.status(400).json({ ok: false, error: `Неизвестный источник: ${sourceKey}` });
      }

      // Получаем экземпляр OBS
      const obsInstance = getObsInstance();

      // Проверяем подключение к OBS
      const obsConnected = state.obsConnected && obsInstance;

      if (checked) {
        if (obsConnected) {
          // Проверяем что источник существует, если нет — создаём
          try {
            const list = await obsInstance.call('GetInputList');
            const exists = (list['inputs'] || []).some(i => i.inputName === sourceName);
            if (!exists) {
              addLog(`[toggle-source] Источник "${sourceName}" не найден в OBS, создаём...`, 'info');
              // Получаем параметры источника из конфига
              const config = state.config;
              const webPort = config.WEB_PORT || 3456;
              // Используем OBS_SOURCES из конфига, если нет - используем obsSources из базы данных для обратной совместимости
              const sources = config.OBS_SOURCES || state.db.obsSources || {};
              const sourceConfig = sources[sourceKey] || {};
              
              addLog(`[toggle-source] Конфигурация ${sourceKey}: width=${sourceConfig.width}, height=${sourceConfig.height}, webPort=${webPort}`, 'info');
              
              let kind, settings;
              if (sourceKey === 'WIDGET_LIKES') {
                kind = 'browser_source';
                settings = {
                  url: `http://localhost:${webPort}/likes`,
                  width: sourceConfig.width || 400,
                  height: sourceConfig.height || 100,
                  shutdown_on_not_visible: 1
                };
              } else if (sourceKey === 'WIDGET_CHAT') {
                kind = 'browser_source';
                settings = {
                  url: `http://localhost:${webPort}/chat`,
                  width: sourceConfig.width || 800,
                  height: sourceConfig.height || 600,
                  shutdown_on_not_visible: 1
                };
              } else {
                return respond(res, { ok: false, error: `Неизвестный источник: ${sourceKey}` }, 'Неизвестный источник', 'error');
              }
              
              try {
                await obsInstance.call('CreateInput', {
                  inputName: sourceName,
                  inputKind: kind,
                  sceneName: sceneName, // Добавляем на текущую сцену при создании
                  inputSettings: settings
                });
                addLog(`[toggle-source] ✓ Источник "${sourceName}" создан`, 'success');
              } catch (createErr) {
                addLog(`[toggle-source] ✗ Не удалось создать источник "${sourceName}": ${createErr.message}`, 'error');
                return respond(res, { ok: false, error: `Не удалось создать источник: ${createErr.message}` }, 'Ошибка создания источника', 'error');
              }
            }
          } catch (err) {
            addLog(`[toggle-source] Проверка источника: ${err.message}`, 'error');
            return respond(res, { ok: false, error: err.message }, 'Ошибка проверки источника', 'error');
          }

          // Добавляем источник на сцену
          const sceneItems = await getSceneSources(sceneName);
          const hasSource = sceneItems.some(s => s.name === sourceName);
          if (hasSource) {
            addLog(`[toggle-source] "${sourceName}" уже есть на "${sceneName}"`, 'info');
            saveSourceScene(sourceKey, sourceName, sceneName, true); // всё равно сохраняем в БД
            return respond(res, { ok: true, alreadyExists: true }, 'Источник уже есть на сцене');
          }

          try {
            await obsInstance.call('CreateSceneItem', { sceneName, sourceName });
            addLog(`[toggle-source] ✓ "${sourceName}" добавлен на "${sceneName}"`, 'success');
            // Сначала сохраняем в БД, потом отправляем ответ
            saveSourceScene(sourceKey, sourceName, sceneName, true);
            respond(res, { ok: true, added: true }, 'Источник добавлен на сцену');
          } catch (err) {
            addLog(`[toggle-source] ✗ Не добавить "${sourceName}": ${err.message}`, 'error');
            respond(res, { ok: false, error: err.message }, 'Ошибка добавления источника', 'error');
          }
        } else {
          // OBS не подключён — просто сохраняем настройки в БД
          saveSourceScene(sourceKey, sourceName, sceneName, true);
          respond(res, { ok: true, saved: true, obsDisconnected: true }, 'Настройки сохранены (OBS не подключён)');
        }
      } else {
        // Удаляем источник со сцены
        if (obsConnected) {
          // Сначала проверяем, существует ли сцена в OBS
          const allScenes = await getScenes();
          const sceneExists = allScenes.some(s => s.trim() === sceneName.trim());
          if (!sceneExists) {
            addLog(`[toggle-source] Сцена "${sceneName}" не найдена в OBS, пропускаем удаление`, 'warn');
            saveSourceScene(sourceKey, sourceName, sceneName, false); // всё равно сохраняем в БД
            return respond(res, { ok: true, alreadyRemoved: true, sceneNotFound: true }, 'Сцена не найдена в OBS');
          }

          const sceneItems = await getSceneSources(sceneName);
          const sourceItem = sceneItems.find(s => s.name === sourceName);
          if (!sourceItem) {
            addLog(`[toggle-source] "${sourceName}" нет на "${sceneName}"`, 'info');
            saveSourceScene(sourceKey, sourceName, sceneName, false); // всё равно сохраняем в БД
            return respond(res, { ok: true, alreadyRemoved: true }, 'Источника нет на сцене');
          }

          try {
            await obsInstance.call('RemoveSceneItem', { sceneName, sceneItemId: sourceItem.id });
            addLog(`[toggle-source] ✗ "${sourceName}" удалён с "${sceneName}"`, 'warn');
            // Сначала сохраняем в БД, потом отправляем ответ
            saveSourceScene(sourceKey, sourceName, sceneName, false);
            respond(res, { ok: true, removed: true }, 'Источник удалён со сцены');
          } catch (err) {
            addLog(`[toggle-source] ✗ Не удалить "${sourceName}": ${err.message}`, 'error');
            respond(res, { ok: false, error: err.message }, 'Ошибка удаления источника', 'error');
          }
        } else {
          // OBS не подключён — просто сохраняем настройки в БД
          saveSourceScene(sourceKey, sourceName, sceneName, false);
          respond(res, { ok: true, saved: true, obsDisconnected: true }, 'Настройки сохранены (OBS не подключён)');
        }
      }
    } catch (err) {
      addLog(`[toggle-source] Критическая ошибка: ${err.message}`, 'error');
      respond(res, { ok: false, error: err.message }, 'Ошибка toggle источника', 'error');
    }
  });

  // === Повторное подключение к OBS ===

  // Получить статус подключения к OBS
  app.get('/api/obs/connect-status', (req, res) => {
    const status = getObsConnectStatus();
    respond(res, status, 'Статус подключения OBS');
  });

  // Повторное подключение к OBS (3 попытки)
  app.post('/api/obs/retry-connect', async (req, res) => {
    try {
      await retryConnectObs();
      respond(res, { success: true }, 'Запущено повторное подключение к OBS');
    } catch (err) {
      respond(res, { success: false, error: err.message }, 'Ошибка повторного подключения', 'error');
    }
  });

  // === Автообновление из Git ===

  // Проверка обновлений
  app.get('/api/update/check', async (req, res) => {
    const result = await checkForUpdates();
    respond(res, result, 'Проверка обновлений');
  });

  // Применение обновлений
  app.post('/api/update/apply', async (req, res) => {
    const result = await applyUpdates();
    if (result.success) {
      respond(res, result, 'Обновление применено', 'success');
    } else {
      respond(res, result, 'Ошибка обновления', 'error');
    }
  });

  // === Шатдаун сервера ===
  app.post('/api/shutdown', (req, res) => {
    respond(res, { ok: true }, 'Остановка сервера...');
    addLog('=== SHUTDOWN ENDPOINT CALLED ===', 'warn');
    addLog(`Request from: ${req.ip}`, 'warn');
    // Отправляем всем SSE клиентам событие shutdown
    const payload = 'event: shutdown\ndata: {"reason":"server_stop"}\n\n';
    for (let i = 0; i < state.adminClients.length; i++) {
      try { state.adminClients[i].write(payload); } catch(e) {}
    }
    setTimeout(() => {
      addLog('Сервер остановлен', 'warn');
      process.exit(0);
    }, 500);
  });

  // === Heartbeat: отслеживание активности NW.js окна ===
  let lastHeartbeat = Date.now();
  app.post('/api/heartbeat', (req, res) => {
    lastHeartbeat = Date.now();
    respond(res, { ok: true });
  });
  
  // Логирование всех запросов к /api/
  app.use('/api', (req, res, next) => {
    addLog(`[API] ${req.method} ${req.url} from ${req.ip}`, 'info');
    next();
  });

  // Проверка heartbeat каждые 15 сек (пропускаем если SERVER_ONLY)
  const serverOnly = process.env.SERVER_ONLY === '1';
  if (!serverOnly) {
    setInterval(function() {
      const diff = Date.now() - lastHeartbeat;
      if (diff > 180000) {
        addLog('=== HEARTBEAT TIMEOUT TRIGGERED ===', 'warn');
        addLog(`Last heartbeat: ${diff}ms ago`, 'warn');
        addLog('NW.js окно не отвечает более 3 мин — сервер остановлен', 'warn');
        // Отправляем shutdown событие перед остановкой
        const payload = 'event: shutdown\ndata: {"reason":"heartbeat_timeout"}\n\n';
        for (let i = 0; i < state.adminClients.length; i++) {
          try { state.adminClients[i].write(payload); } catch(e) {}
        }
        setTimeout(() => {
          process.exit(0);
        }, 500);
      }
    }, 15000);
  }

  // === OAuth авторизация YouTube ===
  const YOUTUBE_SCOPES = [
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/youtube.force-ssl'
  ].join(' ');

  // Храним pending state для CSRF protection
  const oauthPending = {};

  app.get('/api/youtube/oauth/:type', (req, res) => {
    const { type } = req.params;
    if (!['streamer', 'bot'].includes(type)) {
      return res.status(400).json({ ok: false, error: 'Неверный тип авторизации' });
    }

    const oauth2 = new google.auth.OAuth2(
      CONFIG.CLIENT_ID,
      CONFIG.CLIENT_SECRET,
      CONFIG.REDIRECT_URI
    );

    const state = crypto.randomUUID();
    oauthPending[state] = { type, createdAt: Date.now() };

    const url = oauth2.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: YOUTUBE_SCOPES,
      state
    });

    res.json({ ok: true, authUrl: url, state });
  });

  app.get('/api/youtube/profile/:type', async (req, res) => {
    const { type } = req.params;
    if (type !== 'streamer' && type !== 'bot') {
      return res.status(400).json({ ok: false, error: 'Неверный тип' });
    }

    const isStreamer = type === 'streamer';
    const tokenKey = isStreamer ? 'STREAMER_REFRESH_TOKEN' : 'BOT_REFRESH_TOKEN';
    const nameKey = isStreamer ? 'STREAMER_NAME' : 'BOT_NAME';
    const avatarKey = isStreamer ? 'STREAMER_AVATAR' : 'BOT_AVATAR';
    const channelIdKey = isStreamer ? 'STREAMER_CHANNEL_ID' : 'BOT_CHANNEL_ID';
    const refreshToken = CONFIG[tokenKey];

    const saveProfile = (profile) => {
      const updates = {};
      if (profile.displayName) updates[nameKey] = profile.displayName;
      if (profile.avatarUrl) updates[avatarKey] = profile.avatarUrl;
      if (profile.channelId) updates[channelIdKey] = profile.channelId;
      setCachedProfile(updates);
    };

    const getCachedProfile = () => ({
      displayName: CONFIG[nameKey] || '',
      avatarUrl: normalizeYouTubeAvatarUrl(CONFIG[avatarKey] || ''),
      channelId: CONFIG[channelIdKey] || '',
      cached: true
    });

    const fallbackToCachedOrPublic = async (errorMessage) => {
      const cached = getCachedProfile();
      if (cached.displayName && cached.avatarUrl) {
        return res.json(buildYouTubeProfileResponse(cached));
      }

      const publicProfile = await fetchYouTubePublicProfile(CONFIG[channelIdKey] || '');
      if (publicProfile) {
        saveProfile(publicProfile);
        addLog(`Профиль YouTube ${type} получен публично: ${publicProfile.displayName || '(без имени)'}`, 'info');
        return res.json(buildYouTubeProfileResponse({ ...publicProfile, public: true }));
      }

      if (cached.displayName || cached.avatarUrl) {
        return res.json(buildYouTubeProfileResponse(cached));
      }
      return res.json({ ok: false, error: errorMessage });
    };

    if (!refreshToken || refreshToken.length < 10) {
      return fallbackToCachedOrPublic('Нет токена');
    }

    try {
      const oauth2 = new google.auth.OAuth2(
        CONFIG.CLIENT_ID,
        CONFIG.CLIENT_SECRET,
        CONFIG.REDIRECT_URI
      );
      oauth2.setCredentials({ refresh_token: refreshToken });

      // google-auth-library сам обновит access_token при первом запросе
      const youtube = google.youtube({ version: 'v3', auth: oauth2 });
      const { data } = await youtube.channels.list({
        part: ['snippet', 'contentDetails'],
        mine: true
      });

      if (!data.items || data.items.length === 0) {
        return fallbackToCachedOrPublic('Канал не найден');
      }

      const channel = data.items[0];
      const profile = {
        displayName: channel.snippet.title || '',
        avatarUrl: normalizeYouTubeAvatarUrl(pickYouTubeThumbnail(channel.snippet.thumbnails)),
        channelId: channel.id || CONFIG[channelIdKey] || ''
      };
      saveProfile(profile);

      return res.json({
        ok: true,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        thumbnails: { high: { url: profile.avatarUrl } },
        channelId: profile.channelId,
        customUrl: channel.snippet.customUrl
      });
    } catch (err) {
      addLog(`Ошибка получения профиля ${type}: ${err.message}`, 'warn');
      return fallbackToCachedOrPublic(err.message);
    }
  });

  app.get('/api/youtube/callback', async (req, res) => {
    const { code, state } = req.query;

    if (!code || !state) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>Не получен code или state</p></body></html>`);
    }

    const pending = oauthPending[state];
    if (!pending) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>State истек или недействителен</p></body></html>`);
    }

    // Проверяем, что state не старше 10 минут
    if (Date.now() - pending.createdAt > 600000) {
      delete oauthPending[state];
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>State истек</p></body></html>`);
    }

    try {
      const oauth2 = new google.auth.OAuth2(
        CONFIG.CLIENT_ID,
        CONFIG.CLIENT_SECRET,
        CONFIG.REDIRECT_URI
      );

      const { tokens } = await oauth2.getToken({ code });
      oauth2.setCredentials(tokens);

      // Сохраняем refresh_token
      const refreshToken = tokens.refresh_token;
      if (!refreshToken) {
        return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка</h2><p>Нет refresh_token</p></body></html>`);
      }

      const configKey = pending.type === 'streamer' ? 'STREAMER_REFRESH_TOKEN' : 'BOT_REFRESH_TOKEN';
      CONFIG[configKey] = refreshToken;
      updateConfig({ [configKey]: refreshToken });

      addLog(`Токен ${pending.type === 'streamer' ? 'стримера' : 'бота'} сохранен`, 'success');

      // Получаем и сохраняем channelId, ник и аватар (для стримера и бота)
      try {
        const youtube = google.youtube({ version: 'v3', auth: oauth2 });
        const { data } = await youtube.channels.list({
          part: ['snippet'],
          mine: true
        });
        if (data.items && data.items.length > 0) {
          const channel = data.items[0];
          const isStreamer = pending.type === 'streamer';
          const updates = {
            [isStreamer ? 'STREAMER_CHANNEL_ID' : 'BOT_CHANNEL_ID']: channel.id || '',
            [isStreamer ? 'STREAMER_NAME' : 'BOT_NAME']: channel.snippet?.title || '',
            [isStreamer ? 'STREAMER_AVATAR' : 'BOT_AVATAR']: normalizeYouTubeAvatarUrl(pickYouTubeThumbnail(channel.snippet?.thumbnails))
          };
          setCachedProfile(updates);
          addLog(`${isStreamer ? 'STREAMER' : 'BOT'}_CHANNEL_ID сохранен: ${channel.id}`, 'success');
        }
      } catch (chErr) {
        addLog(`Ошибка получения профиля ${pending.type}: ${chErr.message}`, 'warn');
      }

      // Перезапускаем YouTube если нужно
      if (state.ytConnected) {
        await stopYouTube();
        await initYouTube(CONFIG);
      }

      // Успех — показываем страницу без window.close()
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>✅ Авторизация успешна!</h2><p>Можете закрыть эту вкладку</p></body></html>`);
    } catch (err) {
    addLog(`Ошибка OAuth callback: ${err.message}`, 'error');
    return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка</h2><p>${err.message}</p></body></html>`);
    }
  });

  app.post('/api/youtube/save-tokens', (req, res) => {
    const { type, refreshToken } = req.body;
    if (!type || !refreshToken) {
      return res.status(400).json({ ok: false, error: 'Необходимо type и refreshToken' });
    }
    addLog(`Токен ${type === 'streamer' ? 'стримера' : 'бота'} подтвержден`, 'success');
    res.json({ ok: true });
  });

  // === Открыть URL в браузере ===
  app.post('/api/youtube/open-url', async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ ok: false, error: 'Нет URL' });
    try {
      openExternalUrl(url);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/vkplay/open-url', async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ ok: false, error: 'Нет URL' });
    try {
      openExternalUrl(url);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  // === Деавторизация YouTube ===
  app.post('/api/youtube/revoke/:type', (req, res) => {
    const { type } = req.params;
    if (!['streamer', 'bot'].includes(type)) {
      return res.status(400).json({ ok: false, error: 'Неверный тип' });
    }
    const configKey = type === 'streamer' ? 'STREAMER_REFRESH_TOKEN' : 'BOT_REFRESH_TOKEN';
    const isStreamer = type === 'streamer';
    const clearKeys = isStreamer
      ? ['STREAMER_CHANNEL_ID', 'STREAMER_NAME', 'STREAMER_AVATAR']
      : ['BOT_CHANNEL_ID', 'BOT_NAME', 'BOT_AVATAR'];
    CONFIG[configKey] = '';
    const updates = { [configKey]: '' };
    for (const key of clearKeys) {
      CONFIG[key] = '';
      updates[key] = '';
    }
    updateConfig(updates);
    // Токены защищены от очистки пустым значением в updateConfig, поэтому для revoke пишем напрямую
    if (state.db) state.db[configKey] = '';
    saveDbSync();
    addLog(`Токен ${isStreamer ? 'стримера' : 'бота'} удалён`, 'warn');
    res.json({ ok: true });
  });

  // === OAuth авторизация Twitch (P1.8: CONFIG на каждый запрос) ===
  
  // Храним pending state для Twitch
  const twitchOauthPending = {};
  
  app.get('/api/twitch/oauth', (req, res) => {
    // P1.8: читаем из CONFIG на каждый запрос
    const clientId = CONFIG.TWITCH_CLIENT_ID || '';
    const clientSecret = CONFIG.TWITCH_CLIENT_SECRET || '';
    const redirectUri = CONFIG.TWITCH_REDIRECT_URI || 'http://localhost:3456/api/twitch/callback';
    
    if (!clientId || !clientSecret) {
      return res.status(400).json({ ok: false, error: 'Не настроен TWITCH_CLIENT_ID или TWITCH_CLIENT_SECRET' });
    }
    
    const state = crypto.randomUUID();
    twitchOauthPending[state] = { createdAt: Date.now() };
    
    const authUrl = `https://id.twitch.tv/oauth2/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=chat%3Aread+chat%3Aedit&state=${state}`;
    
    res.json({ ok: true, authUrl, state });
  });
  
  app.get('/api/twitch/callback', async (req, res) => {
    const { code, state } = req.query;
    
    if (!code || !state) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>Не получен code или state</p></body></html>`);
    }
    
    const pending = twitchOauthPending[state];
    if (!pending) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>State истек или недействителен</p></body></html>`);
    }
    
    if (Date.now() - pending.createdAt > 600000) {
      delete twitchOauthPending[state];
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>State истек</p></body></html>`);
    }
    
    try {
      // P1.8: читаем из CONFIG на каждый запрос
      const clientId = CONFIG.TWITCH_CLIENT_ID || '';
      const clientSecret = CONFIG.TWITCH_CLIENT_SECRET || '';
      const redirectUri = CONFIG.TWITCH_REDIRECT_URI || 'http://localhost:3456/api/twitch/callback';
      
      const response = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri
        })
      });
      
      const data = await response.json();
      
      if (!data.access_token) {
        return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка</h2><p>Нет access_token</p></body></html>`);
      }
      
      // Сохраняем token
      CONFIG.TWITCH_OAUTH = data.access_token;
      updateConfig({ TWITCH_OAUTH: data.access_token });
      
      addLog('Twitch токен сохранен', 'success');

      // Автоматически определяем логин канала по токену
      try {
        const userRes = await fetch('https://api.twitch.tv/helix/users', {
          headers: {
            'Authorization': `Bearer ${data.access_token}`,
            'Client-Id': clientId,
          },
        });
        const userData = await userRes.json();
        const user = userData?.data?.[0];
        if (user && user.login) {
          const updates = { TWITCH_CHANNEL: user.login };
          if (user.profile_image_url) updates.TWITCH_CHANNEL_AVATAR = user.profile_image_url;
          setCachedProfile(updates);
          addLog(`Twitch канал определён автоматически: ${user.login}`, 'success');
        }
      } catch (e) {
        addLog(`Не удалось автоматически определить Twitch канал: ${e.message}`, 'warn');
      }
      
      // Перезапускаем Twitch если нужно
      if (state.twitchConnected) {
        const { stopTwitch, initTwitch } = require('./twitch.js');
        await stopTwitch();
        await initTwitch(CONFIG);
      }
      
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>✅ Авторизация Twitch успешна!</h2><p>Можете закрыть эту вкладку</p></body></html>`);
    } catch (err) {
      addLog(`Ошибка Twitch OAuth callback: ${err.message}`, 'error');
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка</h2><p>${err.message}</p></body></html>`);
    }
  });
  
  // === Получить никнейм канала через Twitch API ===
  app.get('/api/twitch/channel-name', async (req, res) => {
    try {
      const response = await fetch('https://api.twitch.tv/helix/users', {
        headers: {
          'Authorization': `Bearer ${CONFIG.TWITCH_OAUTH}`,
          'Client-Id': CONFIG.TWITCH_CLIENT_ID,
        },
      });
      
      const data = await response.json();
      
      if (!data.data || !data.data.length) {
        return res.status(404).json({ ok: false, error: 'Не удалось получить информацию о канале' });
      }
      
      const user = data.data[0];
      const login = user.login;
      const updates = { TWITCH_CHANNEL: login };
      if (user.profile_image_url) updates.TWITCH_CHANNEL_AVATAR = user.profile_image_url;

      // Сохраняем никнейм и аватар
      setCachedProfile(updates);

      addLog(`Twitch канал определён: ${login}`, 'success');
      res.json({ ok: true, channel: login, avatarUrl: updates.TWITCH_CHANNEL_AVATAR || '' });
    } catch (err) {
      addLog(`Ошибка получения Twitch канала: ${err.message}`, 'error');
      const cached = CONFIG.TWITCH_CHANNEL
        ? { ok: true, channel: CONFIG.TWITCH_CHANNEL, avatarUrl: CONFIG.TWITCH_CHANNEL_AVATAR || '', cached: true }
        : null;
      if (cached) return res.json(cached);
      res.status(500).json({ ok: false, error: err.message });
    }
  });
  
  app.post('/api/twitch/save-config', (req, res) => {
    const { TWITCH_CHANNEL } = req.body || {};
    if (TWITCH_CHANNEL !== undefined) CONFIG.TWITCH_CHANNEL = TWITCH_CHANNEL;
    updateConfig({ TWITCH_CHANNEL });
    respond(res, { ok: true }, 'Twitch настройки сохранены');
  });
  
  app.post('/api/twitch/revoke', (req, res) => {
    CONFIG.TWITCH_OAUTH = '';
    CONFIG.TWITCH_CHANNEL_AVATAR = '';
    updateConfig({ TWITCH_OAUTH: '', TWITCH_CHANNEL_AVATAR: '' });
    addLog('Twitch токен удалён', 'warn');
    res.json({ ok: true });
  });
  
  // === Получить аватарку канала Twitch ===
  app.get('/api/twitch/channel-avatar', async (req, res) => {
    const getCached = () => {
      const avatarUrl = CONFIG.TWITCH_CHANNEL_AVATAR || '';
      const login = CONFIG.TWITCH_CHANNEL || '';
      if (!avatarUrl && !login) return null;
      return { ok: true, avatarUrl, login, cached: true };
    };

    try {
      if (!CONFIG.TWITCH_OAUTH || CONFIG.TWITCH_OAUTH.length <= 10) {
        return res.status(401).json({ ok: false, error: 'Не авторизован' });
      }
      
      const login = CONFIG.TWITCH_CHANNEL || '';
      const url = `https://api.twitch.tv/helix/users?login=${encodeURIComponent(login)}`;
      
      const response = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${CONFIG.TWITCH_OAUTH}`,
          'Client-Id': CONFIG.TWITCH_CLIENT_ID,
        },
      });
      
      const data = await response.json();
      
      if (!data.data || !data.data.length) {
        const cached = getCached();
        if (cached) return res.json(cached);
        return res.status(404).json({ ok: false, error: 'Не удалось получить информацию о канале' });
      }
      
      const userData = data.data[0];
      const avatarUrl = userData.profile_image_url || '';
      const channelLogin = userData.login || '';
      const updates = {};
      if (channelLogin && CONFIG.TWITCH_CHANNEL !== channelLogin) updates.TWITCH_CHANNEL = channelLogin;
      if (avatarUrl && CONFIG.TWITCH_CHANNEL_AVATAR !== avatarUrl) updates.TWITCH_CHANNEL_AVATAR = avatarUrl;
      if (Object.keys(updates).length > 0) setCachedProfile(updates);
      
      res.json({ ok: true, avatarUrl, login: channelLogin || CONFIG.TWITCH_CHANNEL || '' });
    } catch (err) {
      const cached = getCached();
      if (cached) return res.json(cached);
      addLog(`Ошибка получения аватарки Twitch: ${err.message}`, 'error');
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // === OAuth авторизация VK Play Live (P1.8: константы из CONFIG, секрет не хардкодится) ===
  const vkplayOauthPending = {};
  
  // Используем CONFIG для всех OAuth-параметров — секрет хранится в db.json, не в исходниках
  function getVkplayOAuthConfig() {
    return {
      clientId: CONFIG.VKPLAY_CLIENT_ID || '',
      clientSecret: CONFIG.VKPLAY_CLIENT_SECRET || '',
      redirectUri: CONFIG.VKPLAY_REDIRECT_URI || 'http://localhost:3456/api/vkplay/callback',
      channelSlug: CONFIG.VKPLAY_CHANNEL_SLUG || ''
    };
  }

  // Права, необходимые для управления стримом, чатом и наградами через DevAPI
  const VKPLAY_OAUTH_SCOPES = [
    'channel:points',
    'channel:points:rewards',
    'channel:points:rewards:demands',
    'chat:message:send',
    'channel:stream:settings',
    'channel:credentials',
  ];

  function saveVkplayTokens(tokens) {
    CONFIG.VKPLAY_ACCESS_TOKEN = tokens.access_token || CONFIG.VKPLAY_ACCESS_TOKEN || '';
    CONFIG.VKPLAY_REFRESH_TOKEN = tokens.refresh_token || CONFIG.VKPLAY_REFRESH_TOKEN || '';
    CONFIG.VKPLAY_EXPIRES_AT = tokens.expires_in
      ? Math.floor(Date.now() / 1000) + Number(tokens.expires_in)
      : (CONFIG.VKPLAY_EXPIRES_AT || 0);
    updateConfig({
      VKPLAY_ACCESS_TOKEN: CONFIG.VKPLAY_ACCESS_TOKEN,
      VKPLAY_REFRESH_TOKEN: CONFIG.VKPLAY_REFRESH_TOKEN,
      VKPLAY_EXPIRES_AT: CONFIG.VKPLAY_EXPIRES_AT,
    });
  }

  /** Создать VkplayApi с текущими учётными данными и автосохранением обновлённых токенов */
  function createVkplayApi() {
    const api = new VkplayApi(CONFIG);
    const { clientId, clientSecret, redirectUri, channelSlug } = getVkplayOAuthConfig();
    api.setCredentials(
      clientId,
      clientSecret,
      CONFIG.VKPLAY_ACCESS_TOKEN,
      CONFIG.VKPLAY_REFRESH_TOKEN,
      CONFIG.VKPLAY_EXPIRES_AT,
      redirectUri
    );
    if (channelSlug) api.setChannelSlug(channelSlug);
    api.onTokensUpdated = (tokens) => {
      if (tokens.access_token) CONFIG.VKPLAY_ACCESS_TOKEN = tokens.access_token;
      if (tokens.refresh_token) CONFIG.VKPLAY_REFRESH_TOKEN = tokens.refresh_token;
      if (tokens.expires_at) CONFIG.VKPLAY_EXPIRES_AT = tokens.expires_at;
      updateConfig({
        VKPLAY_ACCESS_TOKEN: CONFIG.VKPLAY_ACCESS_TOKEN,
        VKPLAY_REFRESH_TOKEN: CONFIG.VKPLAY_REFRESH_TOKEN,
        VKPLAY_EXPIRES_AT: CONFIG.VKPLAY_EXPIRES_AT,
      });
    };
    return api;
  }

  /** После OAuth определить slug и аватар канала через /v1/current_user */
  async function resolveVkplaySlug(api) {
    try {
      const cu = await api.getCurrentUser();
      const slug = cu?.channel?.url || '';
      const avatarUrl = cu?.channel?.avatar_url || cu?.user?.avatar_url || '';
      const updates = {};
      if (slug) updates.VKPLAY_CHANNEL_SLUG = slug;
      if (avatarUrl) updates.VKPLAY_CHANNEL_AVATAR = avatarUrl;
      if (Object.keys(updates).length > 0) {
        setCachedProfile(updates);
        if (slug) api.setChannelSlug(slug);
      }
      return slug;
    } catch (e) {
      addLog(`VK Play Live: не удалось определить slug канала: ${e.message}`, 'warn');
      return '';
    }
  }

  app.get('/api/vkplay/oauth', (req, res) => {
    const { clientId, redirectUri } = getVkplayOAuthConfig();
    if (!clientId) {
      return res.status(400).json({ ok: false, error: 'VKPLAY_CLIENT_ID не настроен. Введите в настройках.' });
    }

    const state = crypto.randomUUID();
    vkplayOauthPending[state] = { createdAt: Date.now() };

    // Пользовательская авторизация через auth.live.vkvideo.ru (с требуемыми scope)
    const authUrl = `https://auth.live.vkvideo.ru/app/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&state=${encodeURIComponent(state)}&response_mode=form_post&scope=${encodeURIComponent(VKPLAY_OAUTH_SCOPES.join(','))}`;

    res.json({ ok: true, authUrl, state });
  });
  
  app.get('/api/vkplay/callback', async (req, res) => {
    const { code, state, error } = req.query;
    
    if (error) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>${error}</p></body></html>`);
    }
    
    if (!code || !state) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>Не получен code или state</p></body></html>`);
    }
    
    const pending = vkplayOauthPending[state];
    if (!pending) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>State истек или недействителен</p></body></html>`);
    }
    
    if (Date.now() - pending.createdAt > 600000) {
      delete vkplayOauthPending[state];
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>State истек</p></body></html>`);
    }
    
    delete vkplayOauthPending[state];
    
    try {
      const { clientId, clientSecret, redirectUri } = getVkplayOAuthConfig();
      const tokens = await VkplayApi.exchangeCode(clientId, clientSecret, code, redirectUri);
      saveVkplayTokens(tokens);
      await resolveVkplaySlug(createVkplayApi());

      addLog('VK Play Live OAuth токен получен', 'success');
      
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>✅ Авторизация выполнена</h2><p>Теперь эту вкладку можно закрыть</p><script>setTimeout(()=>window.close(),3000)</script></body></html>`);
    } catch (e) {
      addLog(`Ошибка OAuth VK Play Live: ${e.message}`, 'error');
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка</h2><p>${e.message}</p></body></html>`);
    }
  });
  
  // POST callback для пользовательской авторизации (response_mode=form_post)
  app.post('/api/vkplay/callback', async (req, res) => {
    const { code, state, error } = req.body || {};
    
    if (error) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>${error}</p></body></html>`);
    }
    
    if (!code || !state) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>Не получен code или state</p></body></html>`);
    }
    
    const pending = vkplayOauthPending[state];
    if (!pending) {
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>State истек или недействителен</p></body></html>`);
    }
    
    if (Date.now() - pending.createdAt > 600000) {
      delete vkplayOauthPending[state];
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка авторизации</h2><p>State истек</p></body></html>`);
    }
    
    delete vkplayOauthPending[state];
    
    try {
      const { clientId, clientSecret, redirectUri } = getVkplayOAuthConfig();
      const tokens = await VkplayApi.exchangeCode(clientId, clientSecret, code, redirectUri);
      saveVkplayTokens(tokens);
      await resolveVkplaySlug(createVkplayApi());

      addLog('VK Play Live OAuth токен получен', 'success');
      
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>✅ Авторизация выполнена</h2><p>Теперь эту вкладку можно закрыть</p><script>setTimeout(()=>window.close(),3000)</script></body></html>`);
    } catch (e) {
      addLog(`Ошибка OAuth VK Play Live: ${e.message}`, 'error');
      return res.send(`<html><body style="background:#0b0d12;color:#fff;font-family:sans-serif;text-align:center;padding:40px;"><h2>❌ Ошибка</h2><p>${e.message}</p></body></html>`);
    }
  });
  
  app.get('/api/vkplay/status', (req, res) => {
    res.json({
      ok: !!CONFIG.VKPLAY_ACCESS_TOKEN,
      hasToken: !!CONFIG.VKPLAY_ACCESS_TOKEN,
      hasRefreshToken: !!CONFIG.VKPLAY_REFRESH_TOKEN,
      clientId: CONFIG.VKPLAY_CLIENT_ID ? true : false,
      channelSlug: !!CONFIG.VKPLAY_CHANNEL_SLUG,
      connected: !!state.vkplayConnected,
    });
  });
  
  // P1.5: Endpoint для отключения VK Play Live
  app.post('/api/vkplay/revoke', (req, res) => {
    stopVkplay().catch(err => {
      addLog(`Ошибка остановки VK Play Live: ${err.message}`, 'warn');
    });
    CONFIG.VKPLAY_ACCESS_TOKEN = '';
    CONFIG.VKPLAY_REFRESH_TOKEN = '';
    CONFIG.VKPLAY_EXPIRES_AT = 0;
    CONFIG.VKPLAY_CHANNEL_SLUG = '';
    CONFIG.VKPLAY_CHANNEL_AVATAR = '';
    updateConfig({
      VKPLAY_ACCESS_TOKEN: '',
      VKPLAY_REFRESH_TOKEN: '',
      VKPLAY_EXPIRES_AT: 0,
      VKPLAY_CHANNEL_SLUG: '',
      VKPLAY_CHANNEL_AVATAR: '',
    });
    addLog('VK Play Live отключён', 'info');
    res.json({ ok: true });
  });
  
  app.post('/api/vkplay/save-config', (req, res) => {
    const { VKPLAY_CLIENT_ID: newClientId, VKPLAY_CLIENT_SECRET: newClientSecret, VKPLAY_REDIRECT_URI: newRedirectUri, VKPLAY_CHANNEL_SLUG } = req.body || {};
    
    if (newClientId !== undefined) CONFIG.VKPLAY_CLIENT_ID = newClientId;
    if (newClientSecret !== undefined) CONFIG.VKPLAY_CLIENT_SECRET = newClientSecret;
    if (newRedirectUri !== undefined) CONFIG.VKPLAY_REDIRECT_URI = newRedirectUri;
    if (VKPLAY_CHANNEL_SLUG !== undefined) CONFIG.VKPLAY_CHANNEL_SLUG = VKPLAY_CHANNEL_SLUG;
    
    updateConfig({
      VKPLAY_CLIENT_ID: CONFIG.VKPLAY_CLIENT_ID,
      VKPLAY_CLIENT_SECRET: CONFIG.VKPLAY_CLIENT_SECRET,
      VKPLAY_REDIRECT_URI: CONFIG.VKPLAY_REDIRECT_URI,
      VKPLAY_CHANNEL_SLUG: CONFIG.VKPLAY_CHANNEL_SLUG,
    });
    
    res.json({ ok: true });
  });

  // === Обмен кода на токен (ручной ввод) (P1.8: из CONFIG) ===
  app.post('/api/vkplay/exchange-code', async (req, res) => {
    const { code } = req.body || {};
    if (!code) return res.status(400).json({ ok: false, error: 'Нет code' });
    
    try {
      const { clientId, clientSecret, redirectUri } = getVkplayOAuthConfig();
      const tokens = await VkplayApi.exchangeCode(clientId, clientSecret, code, redirectUri);
      saveVkplayTokens(tokens);
      await resolveVkplaySlug(createVkplayApi());

      addLog('VK Play Live OAuth токен получен', 'success');
      res.json({ ok: true });
    } catch (e) {
      addLog(`Ошибка OAuth VK Play Live: ${e.message}`, 'error');
      res.status(400).json({ ok: false, error: e.message });
    }
  });

  // === Получить streamKey через API (P1.8: из CONFIG) ===
  app.get('/api/vkplay/stream-key', async (req, res) => {
    try {
      const api = createVkplayApi();
      // Если slug не сохранён — определяем по текущему пользователю
      if (!CONFIG.VKPLAY_CHANNEL_SLUG) {
        const slug = await resolveVkplaySlug(api);
        if (!slug) {
          return res.status(404).json({ ok: false, error: 'Не удалось определить канал VK Play Live' });
        }
      }

      const streamKey = await api.getStreamKey();
      if (!streamKey) {
        return res.status(404).json({ ok: false, error: 'Stream key не найден' });
      }

      // Сохраняем streamKey
      CONFIG.VKPLAY_STREAM_KEY = streamKey;
      updateConfig({ VKPLAY_STREAM_KEY: streamKey });

      addLog('VK Play Live stream key получен', 'success');
      res.json({ ok: true, streamKey });
    } catch (e) {
      addLog(`Ошибка получения stream key: ${e.message}`, 'error');
      res.status(500).json({ ok: false, error: e.message });
    }
  });
  
  // === Получить аватарку канала VK Play Live ===
  app.get('/api/vkplay/channel-avatar', async (req, res) => {
    const getCached = () => {
      const avatarUrl = CONFIG.VKPLAY_CHANNEL_AVATAR || '';
      const slug = CONFIG.VKPLAY_CHANNEL_SLUG || '';
      if (!avatarUrl && !slug) return null;
      return { ok: true, avatarUrl, slug, cached: true };
    };

    try {
      if (!CONFIG.VKPLAY_ACCESS_TOKEN || CONFIG.VKPLAY_ACCESS_TOKEN.length <= 10) {
        return res.status(401).json({ ok: false, error: 'Не авторизован' });
      }

      const api = createVkplayApi();

      // Текущий пользователь: data.user (аватар) + data.channel (slug канала)
      let currentUser = null;
      try {
        currentUser = await api.getCurrentUser();
      } catch (e) {
        addLog(`VK Play Live: ошибка /v1/current_user: ${e.message}`, 'warn');
      }

      const slug = currentUser?.channel?.url || CONFIG.VKPLAY_CHANNEL_SLUG || '';
      if (!slug && !currentUser) {
        const cached = getCached();
        if (cached) return res.json(cached);
        return res.status(404).json({ ok: false, error: 'Не удалось получить информацию о канале' });
      }
      if (slug) api.setChannelSlug(slug);

      let channelInfo = null;
      if (slug) {
        try {
          channelInfo = await api.getChannelInfo(slug);
        } catch (e) {
          addLog(`VK Play Live: ошибка /v1/channel: ${e.message}`, 'warn');
        }
      }

      const channel = channelInfo?.channel || currentUser?.channel || {};
      const owner = channelInfo?.owner || currentUser?.user || {};
      const avatarUrl = channel.avatar_url || owner.avatar_url || currentUser?.user?.avatar_url || CONFIG.VKPLAY_CHANNEL_AVATAR || '';
      const resolvedSlug = channel.url || slug || CONFIG.VKPLAY_CHANNEL_SLUG || '';

      // Сохраняем slug и аватар
      const updates = {};
      if (resolvedSlug && CONFIG.VKPLAY_CHANNEL_SLUG !== resolvedSlug) updates.VKPLAY_CHANNEL_SLUG = resolvedSlug;
      if (avatarUrl && CONFIG.VKPLAY_CHANNEL_AVATAR !== avatarUrl) updates.VKPLAY_CHANNEL_AVATAR = avatarUrl;
      if (Object.keys(updates).length > 0) setCachedProfile(updates);

      res.json({ ok: true, avatarUrl, slug: resolvedSlug });
    } catch (err) {
      const cached = getCached();
      if (cached) return res.json(cached);
      addLog(`Ошибка получения аватарки VK Play: ${err.message}`, 'error');
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  return new Promise((resolve) => {
    app.listen(CONFIG.WEB_PORT, () => {
      addLog(`Веб-сервер запущен: http://localhost:${CONFIG.WEB_PORT}/admin`, 'success');
      addLog(`Виджет чата OBS: http://localhost:${CONFIG.WEB_PORT}/chat`, 'info');
      addLog(`Виджет лайков OBS: http://localhost:${CONFIG.WEB_PORT}/likes`, 'info');
      resolve();
    });
  });
}

module.exports = { startServer };