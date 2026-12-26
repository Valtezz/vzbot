  // ==========================================
  // ГЛОБАЛЬНЫЙ ОБРАБОТЧИК ОШИБОК
  // ==========================================

  console.log('=== DASHBOARD.JS v23 LOADED ===');
  console.log('[DASHBOARD] Loaded from:', window.location.href);
  console.log('[DASHBOARD] Base href:', document.baseURI);
  console.log('[DASHBOARD] Document readyState:', document.readyState);
  
  // NW.js API: пробуем window.nw, затем require('nw.gui')
  let nwWin = null;
  if (typeof window.nw !== 'undefined' && window.nw.Window) {
    nwWin = window.nw.Window;
    console.log('[DASHBOARD] Using window.nw.Window');
  } else if (typeof require === 'function') {
    try {
      const gui = require('nw.gui');
      if (gui.Window) {
        nwWin = gui.Window;
        console.log('[DASHBOARD] Using require("nw.gui").Window');
      } else {
        console.error('[DASHBOARD] require("nw.gui") returned, but no Window property');
      }
    } catch(e) {
      console.error('[DASHBOARD] require("nw.gui") error:', e.message);
    }
  } else {
    console.error('[DASHBOARD] require is not available — running in browser, not NW.js');
  }
  console.log('[DASHBOARD] nwWin:', nwWin ? 'OK' : 'NULL');
  
  // Глобальная функция addLog — отправляет лог на сервер для отображения в UI
  window.addLog = function(text, type = 'info') {
    fetch('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, type })
    }).catch(() => {});
  };
  
  // Ждём загрузки DOM
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      console.log('[DASHBOARD] DOMContentLoaded fired');
    });
  } else {
    console.log('[DASHBOARD] DOM already loaded');
  }
  
  window.onerror = function(msg, url, line, col, error) {
    console.error('[GLOBAL ERROR]', msg, 'at line:', line, 'col:', col, 'error:', error);
    try {
      fetch('/api/log/error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msg, url, line, col, stack: error ? error.stack : null })
      }).catch(() => {});
    } catch(e) {}
    return false;
  };

  window.addEventListener('unhandledrejection', function(event) {
    console.error('[UNHANDLED REJECTION]', event.reason);
  });

  // ==========================================
  // ПЕРЕХВАТ КОНСОЛИ DevTools
  // ==========================================
  (function captureConsole() {
    const originalConsole = {
      log: console.log,
      warn: console.warn,
      error: console.error,
      info: console.info,
      debug: console.debug
    };
    
    let isLogging = false;
    
    function sendToServer(level, args) {
      if (isLogging) return;
      isLogging = true;
      try {
        const message = Array.from(args).map(arg => {
          if (typeof arg === 'object') {
            try {
              return JSON.stringify(arg);
            } catch (e) {
              return String(arg);
            }
          }
          return String(arg);
        }).join(' ');
        
        fetch('/api/devtools-log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            level,
            message,
            timestamp: new Date().toISOString(),
            stack: level === 'error' ? new Error().stack : null
          })
        }).catch(() => {});
      } catch (e) {
        // Игнорируем ошибки при логировании
      } finally {
        isLogging = false;
      }
    }
    
    ['log', 'warn', 'error', 'info', 'debug'].forEach(method => {
      console[method] = function(...args) {
        sendToServer(method, args);
        originalConsole[method].apply(console, args);
      };
    });
    
    console.log('[DevTools] Console capture enabled');
  })();

  // ==========================================
  // УТИЛИТЫ И UI-ХЕЛПЕРЫ
  // ==========================================

  /** Привести URL аватарки YouTube к рабочему CDN и компактному размеру */
  function normalizeYouTubeAvatarUrl(url) {
    if (!url) return '';
    var u = String(url).trim();
    if (!u) return '';
    if (u.indexOf('//') === 0) u = 'https:' + u;
    u = u.replace(/^http:\/\//i, 'https://');
    u = u.replace(/^https:\/\/yt3\.ggpht\.com\//i, 'https://yt3.googleusercontent.com/');
    if (/^https:\/\/yt3\.googleusercontent\.com\//i.test(u)) {
      u = u.replace(/=s\d+[^\/?#]*$/i, '=s176-c-k-c0x00ffffff-no-rj');
    }
    return u;
  }

  /** Получить полный путь выбранного файла (в NW.js file.path / input.value содержит абсолютный путь) */
  function getSelectedFilePath(input) {
    if (!input) return '';
    const files = input.files;
    const candidates = [];
    if (files && files.length > 0) {
      const file = files[0];
      candidates.push(file.path, input.value, file.webkitRelativePath, file.name);
    } else {
      candidates.push(input.value);
    }
    for (let i = 0; i < candidates.length; i++) {
      const value = candidates[i];
      if (typeof value !== 'string') continue;
      const trimmed = value.trim();
      if (!trimmed || /fakepath/i.test(trimmed)) continue;
      if (/^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(trimmed)) return trimmed;
    }
    for (let i = 0; i < candidates.length; i++) {
      const value = candidates[i];
      if (typeof value !== 'string') continue;
      const trimmed = value.trim();
      if (trimmed && !/fakepath/i.test(trimmed)) return trimmed;
    }
    return '';
  }

  /** Экранирование значения для вставки в HTML-атрибут */
  function escapeSoundUi(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /** Иконка окна задаётся через "icon" в package.json — ничего делать не нужно */
  function setupNwIcon() {
    // Иконка устанавливается через package.json "icon": "icon.png"
    // Метода setIcon в NW.js Window API не существует
  }

  /** Свернуть окно NW.js */
  window.nwMinimize = function() {
    console.log('[nwMinimize] Кнопка сворачивания нажата');
    try {
      if (nwWin) {
        nwWin.get().minimize();
        console.log('[nwMinimize] Окно свернуто через nwWin.get().minimize()');
      } else {
        console.error('[nwMinimize] nwWin недоступен');
      }
    } catch(e) {
      console.error('[nwMinimize] error:', e);
    }
  };

  /** Закрыть окно NW.js и остановить сервер */
  window.nwClose = function() {
    console.log('[nwClose] Кнопка закрытия нажата');
    
    // Сначала останавливаем сервер
    fetch('/api/shutdown', { method: 'POST' }).catch(() => {});
    
    // Затем закрываем окно NW.js (force=true чтобы игнорировать событие close)
    try {
      if (nwWin) {
        nwWin.get().close(true);
        console.log('[nwClose] Окно закрыто через nwWin.get().close(true)');
      } else {
        console.error('[nwClose] nwWin недоступен');
      }
    } catch(e) {
      console.error('[nwClose] error:', e);
    }
  };

  /**
   * Перезапустить приложение NW.js.
   * В NW.js нет надёжного App.restart(), поэтому запускаем новый экземпляр
   * приложения через detached-процесс с задержкой (чтобы старый успел
   * освободить порт 3456) и завершаем текущий процесс.
   */
  window.restartApp = function() {
    console.log('[restartApp] Перезапуск приложения...');

    // Не в NW.js (обычный браузер) — просто перезагружаем страницу
    if (typeof window.nw === 'undefined' || !window.nw.App) {
      console.log('[restartApp] NW.js API недоступен — перезагрузка страницы');
      setTimeout(() => location.reload(), 200);
      return;
    }

    try {
      const cp = require('child_process');
      const path = require('path');
      const exe = process.execPath;
      const cwd = process.cwd();
      const exeName = path.basename(exe).toLowerCase();
      // В dev-режиме (nw .) нужно передать путь к приложению;
      // в собранном VzBot.exe приложение встроено и аргументы не нужны
      const isNwDev = exeName === 'nw.exe' || exeName === 'nwjs.exe' || exeName === 'nw' || exeName === 'nwjs';
      const args = isNwDev ? [cwd] : [];

      console.log('[restartApp] Запуск нового экземпляра:', exe, args.join(' '));

      if (process.platform === 'win32') {
        // Надёжный перезапуск через VBScript-хелпер и wscript.exe:
        // - wscript.exe — GUI-процесс, консольное окно не появляется;
        // - detached-процесс переживает выход приложения;
        // - хелпер ждёт 2 секунды (старый процесс освобождает порт 3456),
        //   запускает VzBot.exe заново и удаляет сам себя.
        const fs = require('fs');
        const os = require('os');
        const cmdLine = [exe, ...args]
          .map((p) => '"' + String(p).replace(/"/g, '""') + '"')
          .join(' ');
        const vbsCmd = '"' + cmdLine.replace(/"/g, '""') + '"';
        const vbsContent = [
          'Option Explicit',
          'Dim sh',
          'Set sh = CreateObject("WScript.Shell")',
          'WScript.Sleep 2000',
          'sh.Run ' + vbsCmd + ', 1, False',
          'On Error Resume Next',
          'CreateObject("Scripting.FileSystemObject").DeleteFile WScript.ScriptFullName',
          ''
        ].join('\r\n');
        // WSH корректно читает Unicode-скрипты только с UTF-16LE BOM
        const vbsPath = path.join(os.tmpdir(), `vzbot-restart-${process.pid}-${Date.now()}.vbs`);
        const vbsBuffer = Buffer.concat([
          Buffer.from([0xFF, 0xFE]),
          Buffer.from(vbsContent, 'utf16le')
        ]);
        fs.writeFileSync(vbsPath, vbsBuffer);

        const child = cp.spawn('wscript.exe', ['//B', '//Nologo', vbsPath], {
          cwd,
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.on('error', (err) => {
          console.error('[restartApp] Не удалось запустить wscript:', err.message);
          showToast('Ошибка перезапуска: ' + err.message, true);
        });
        child.unref();
      } else {
        const child = cp.spawn(exe, args, {
          cwd,
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
      }

      showToast('Приложение перезапускается...', false);

      // Даём detached-процессу стартовать и завершаем текущее приложение
      setTimeout(() => {
        try {
          if (window.nw && window.nw.App && typeof window.nw.App.quit === 'function') {
            console.log('[restartApp] Завершение текущего процесса через nw.App.quit()');
            window.nw.App.quit();
          } else if (nwWin && typeof nwWin.get === 'function') {
            nwWin.get().close(true);
          }
        } catch (e) {
          console.error('[restartApp] Ошибка завершения:', e);
        }
      }, 250);
    } catch (e) {
      console.error('[restartApp] error:', e);
      showToast('Ошибка перезапуска: ' + e.message, true);
    }
  };

  /** Инициализация кнопок окна */
  function initWindowControls() {
    console.log('[initWindowControls] window.nw:', typeof window.nw, 'nwWin:', nwWin ? 'OK' : 'NULL');
    if (!nwWin) {
      console.warn('[initWindowControls] NW.js Window API недоступен — кнопки не будут привязаны');
      return;
    }
    
    const win = nwWin.get();
    console.log('[initWindowControls] nwWin.get() OK, win:', !!win);
    console.log('[initWindowControls] win:', win);

    // Устанавливаем название окна
    win.title = 'Vz_Bot - Панель управления';

    // Размеры окна 1000x900
    try { win.resizeTo(1000, 900); } catch(e) { console.warn('resizeTo error:', e.message); }

    // Центрируем окно, если оно в левом верхнем углу (пользователь не перемещал)
    try {
      const x = win.x || 0;
      const y = win.y || 0;
      if (x <= 10 && y <= 10 && window.screen && window.screen.width && window.screen.height) {
        const centerX = Math.round((window.screen.width - 1000) / 2);
        const centerY = Math.round((window.screen.height - 900) / 2);
        win.moveTo(centerX, centerY);
        console.log('[initWindowControls] Окно центрировано:', centerX, centerY);
      } else {
        console.log('[initWindowControls] Окно уже размещено пользователем:', x, y);
      }
    } catch(e) {
      console.warn('[initWindowControls] Ошибка центрирования:', e.message);
    }

    // Убираем системную тень
    try { win.setShadow(false); } catch(e) {}

    // Установить иконку окна NW.js (иконка header подгружается как icon.ico)
    setupNwIcon();

    // Раскраска кнопок (CSS не работает на SVG в NW.js)
    const minBtn = document.querySelector('.win-min, .win-btn.minimize');
    const closeBtn = document.querySelector('.win-close, .win-btn.close');
    if (minBtn) {
      minBtn.style.background = 'rgba(255, 204, 0, 0.15)';
      minBtn.addEventListener('mouseenter', () => {
        minBtn.style.background = 'rgba(255, 204, 0, 0.35)';
      });
      minBtn.addEventListener('mouseleave', () => {
        minBtn.style.background = 'rgba(255, 204, 0, 0.15)';
      });
      const minIcon = minBtn.querySelector('svg rect');
      if (minIcon) minIcon.setAttribute('fill', '#ffcc00');
    }
    if (closeBtn) {
      closeBtn.style.background = 'rgba(255, 50, 50, 0.15)';
      closeBtn.addEventListener('mouseenter', () => {
        closeBtn.style.background = '#e81123';
      });
      closeBtn.addEventListener('mouseleave', () => {
        closeBtn.style.background = 'rgba(255, 50, 50, 0.15)';
      });
      const closeIcon = closeBtn.querySelectorAll('svg line');
      closeIcon.forEach(line => line.setAttribute('stroke', '#ff4444'));
    }

    // Обработчики кликов по кнопкам окна
    if (minBtn) {
      minBtn.addEventListener('click', () => {
        console.log('[click] minimize button clicked, nwWin:', nwWin ? 'OK' : 'NULL');
        try {
          if (nwWin) {
            nwWin.get().minimize();
            console.log('[click] window minimized');
          } else {
            console.error('[click] nwWin unavailable');
          }
        } catch(e) {
          console.error('[click] minimize error:', e);
        }
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        console.log('[click] close button clicked, nwWin:', nwWin ? 'OK' : 'NULL');
        try {
          // Сначала останавливаем сервер
          fetch('/api/shutdown', { method: 'POST' }).catch(() => {});
          // Затем закрываем окно (force=true)
          if (nwWin) {
            nwWin.get().close(true);
            console.log('[click] window closed');
          } else {
            console.error('[click] nwWin unavailable');
          }
        } catch(e) {
          console.error('[click] close error:', e);
        }
      });
    }
  }

  function showToast(msg, isError) {
    const container = document.getElementById('toast-container');
    const t = document.createElement('div');
    t.className = 'toast' + (isError ? ' error' : '');
    t.textContent = msg;
    container.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  function reloadSoon() { setTimeout(() => location.reload(), 800); }

  // ==========================================
  // ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ
  // ==========================================

  let currentTab = 'main';
  let currentStyle = '';
  let isMinimal = false;
  let currentChatTheme = 'default';

  // ==========================================
  // ОБНОВЛЕНИЕ ВКЛАДКИ (REFRESH)
  // ==========================================

  /** Бесшовное обновление данных текущей вкладки (P1.7: JSON-статус вместо SSE) */
  function refreshCurrentTab() {
    fetch('/api/config').then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function(data) {
      var cfg = data.config;

      switch (currentTab) {
        case 'main':
          // P1.7: Используем JSON endpoint вместо SSE
          fetch('/api/status').then(function(r) {
            return r.json();
          }).then(function(statusData) {
            applyStatus(statusData.status);
            document.getElementById('mode-checkbox').checked = !cfg.TEST_MODE;
            document.getElementById('stream-video-id').value = cfg.MANUAL_VIDEO_ID || '';
            updateModeLabels(cfg.TEST_MODE);
            updateOAuthStatus(cfg);
          }).catch(function() {});
          break;

        case 'currency':
          document.getElementById('sound-price-input').value = cfg.SOUND_PRICE != null ? cfg.SOUND_PRICE : 10;
          document.getElementById('vip-sound-price-input').value = cfg.VIP_SOUND_PRICE != null ? cfg.VIP_SOUND_PRICE : 20;
          document.getElementById('mod-sound-price-input').value = cfg.MOD_SOUND_PRICE != null ? cfg.MOD_SOUND_PRICE : 15;
          document.getElementById('coins-per-msg-input').value = cfg.COINS_PER_MESSAGE != null ? cfg.COINS_PER_MESSAGE : 1;
          document.getElementById('currency-name-input').value = cfg.CURRENCY_NAME || 'коины';
          renderUsers();
          break;

        case 'commands':
          // Обновляем команды
          renderSoundCommands(cfg.SOUND_COMMANDS || {});
          renderTextCommands(cfg.TEXT_COMMANDS || {});
          renderVipSoundCommands(cfg.VIP_SOUND_COMMANDS || {});
          renderModSoundCommands(cfg.MOD_SOUND_COMMANDS || {});
          break;

        case 'giveaway':
          // Обновляем настройки раздачи
          initGiveaway(cfg);
          break;

        case 'timers':
          // Обновляем таймеры
          initTimers(cfg);
          break;

        case 'obs':
          // Обновляем стили, чекбоксы и порты
          const chatPortEl = document.getElementById('chat-port-display');
          const likesPortEl = document.getElementById('likes-port-display');
          if (chatPortEl) chatPortEl.textContent = cfg.WEB_PORT || 3456;
          if (likesPortEl) likesPortEl.textContent = cfg.WEB_PORT || 3456;
          initObs(cfg, data.obsSources);
          break;
      }
    }).catch(function(e) {
      console.error('Ошибка обновления вкладки:', e);
    });
  }

  // ==========================================
  // РЕЖИМ (MODE TOGGLE)
  // ==========================================

  function toggleMode(isLive) {
    fetch('/api/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isLive })
    });
    showToast(isLive ? 'Боевой режим включён' : 'Тестовый режим включён');
    refreshCurrentTab();
  }

  // ==========================================
  // РЕЖИМ (MODE TOGGLE)
  // ==========================================

  async   function updateOAuthStatus(cfg) {
    console.log('[updateOAuthStatus] cfg keys:', Object.keys(cfg).filter(k => k.includes('STREAMER') || k.includes('BOT') || k.includes('AVATAR')));
    const streamerToken = cfg.STREAMER_REFRESH_TOKEN;
    const botToken = cfg.BOT_REFRESH_TOKEN;
    const hasStreamer = streamerToken && streamerToken.length > 10;
    const hasBot = botToken && botToken.length > 10;
    const bothAuthorized = hasStreamer && hasBot;
    console.log('[updateOAuthStatus] hasStreamer:', hasStreamer, 'hasBot:', hasBot);

    const streamerStatus = document.getElementById('status-streamer');
    const botStatus = document.getElementById('status-bot');
    const btnStreamerAuth = document.getElementById('btn-oauth-streamer');
    const btnBotAuth = document.getElementById('btn-oauth-bot');
    console.log('[updateOAuthStatus] elements found:', { streamerStatus: !!streamerStatus, botStatus: !!botStatus, btnStreamerAuth: !!btnStreamerAuth, btnBotAuth: !!btnBotAuth });

    // Скрываем/показываем кнопки авторизации
    if (btnStreamerAuth) btnStreamerAuth.style.display = hasStreamer ? 'none' : '';
    if (btnBotAuth) btnBotAuth.style.display = hasBot ? 'none' : '';

    // Элементы стримера
    const nameStreamer = document.getElementById('name-streamer');
    const avatarStreamer = document.getElementById('avatar-streamer');
    const btnRevokeStreamer = document.getElementById('btn-revoke-streamer');
    console.log('[updateOAuthStatus] streamer elements:', { nameStreamer: !!nameStreamer, avatarStreamer: !!avatarStreamer, btnRevokeStreamer: !!btnRevokeStreamer });

    // Элементы бота
    const nameBot = document.getElementById('name-bot');
    const avatarBot = document.getElementById('avatar-bot');
    const btnRevokeBot = document.getElementById('btn-revoke-bot');
    console.log('[updateOAuthStatus] bot elements:', { nameBot: !!nameBot, avatarBot: !!avatarBot, btnRevokeBot: !!btnRevokeBot });

    if (hasStreamer) {
      if (streamerStatus) { streamerStatus.textContent = '✅'; streamerStatus.title = 'Авторизован'; streamerStatus.style.color = '#4ade80'; }
      if (btnRevokeStreamer) btnRevokeStreamer.style.display = '';

      // Сначала показываем сохранённый профиль (если есть), затем обновляем через API
      if (nameStreamer && cfg.STREAMER_NAME) {
        nameStreamer.textContent = cfg.STREAMER_NAME;
        nameStreamer.style.display = '';
      }
      if (avatarStreamer && cfg.STREAMER_AVATAR) {
        avatarStreamer.src = normalizeYouTubeAvatarUrl(cfg.STREAMER_AVATAR);
        avatarStreamer.style.display = 'block';
      }
      
      // Загружаем профиль стримера
      fetch('/api/youtube/profile/streamer')
        .then(r => r.json())
        .then(data => {
          console.log('Streamer profile:', data);
          if (data.ok && nameStreamer) {
            if (data.displayName) {
              nameStreamer.textContent = data.displayName;
              nameStreamer.style.display = '';
            }
            if (avatarStreamer) {
              var thumb = data.avatarUrl || null;
              if (!thumb && data.thumbnails && data.thumbnails.high) thumb = data.thumbnails.high.url;
              if (!thumb && data.thumbnails && data.thumbnails.medium) thumb = data.thumbnails.medium.url;
              if (!thumb && data.thumbnails && data.thumbnails.default) thumb = data.thumbnails.default.url;
              if (thumb) {
                avatarStreamer.src = normalizeYouTubeAvatarUrl(thumb);
                avatarStreamer.style.display = 'block';
              }
            }
          }
        })
        .catch(e => console.error('Ошибка загрузки профиля стримера:', e));
    } else {
      if (streamerStatus) { streamerStatus.textContent = 'Не авторизован'; streamerStatus.title = ''; streamerStatus.style.color = '#555'; }
      if (btnRevokeStreamer) btnRevokeStreamer.style.display = 'none';
      if (nameStreamer) nameStreamer.style.display = 'none';
      if (avatarStreamer) avatarStreamer.style.display = 'none';
    }

    if (hasBot) {
      if (botStatus) { botStatus.textContent = '✅'; botStatus.title = 'Авторизован'; botStatus.style.color = '#4ade80'; }
      if (btnRevokeBot) btnRevokeBot.style.display = '';

      // Сначала показываем сохранённый профиль (если есть), затем обновляем через API
      if (nameBot && cfg.BOT_NAME) {
        nameBot.textContent = cfg.BOT_NAME;
        nameBot.style.display = '';
      }
      if (avatarBot && cfg.BOT_AVATAR) {
        avatarBot.src = normalizeYouTubeAvatarUrl(cfg.BOT_AVATAR);
        avatarBot.style.display = 'block';
      }
      
      // Загружаем профиль бота
      fetch('/api/youtube/profile/bot')
        .then(r => r.json())
        .then(data => {
          console.log('Bot profile response:', data);
          if (data.ok && nameBot) {
            if (data.displayName || !nameBot.textContent) {
              nameBot.textContent = data.displayName || 'Бот';
            }
            nameBot.style.display = '';
            if (avatarBot) {
              var thumb = data.avatarUrl || null;
              if (!thumb && data.thumbnails && data.thumbnails.high) thumb = data.thumbnails.high.url;
              if (!thumb && data.thumbnails && data.thumbnails.medium) thumb = data.thumbnails.medium.url;
              if (!thumb && data.thumbnails && data.thumbnails.default) thumb = data.thumbnails.default.url;
              if (thumb) {
                avatarBot.src = normalizeYouTubeAvatarUrl(thumb);
                avatarBot.style.display = 'block';
              } else {
                console.warn('Bot profile: thumbnails не найдены');
              }
            }
          } else {
            console.error('Bot profile error:', data.error);
          }
        })
        .catch(e => console.error('Ошибка загрузки профиля бота:', e));
    } else {
      if (botStatus) { botStatus.textContent = 'Не авторизован'; botStatus.title = ''; botStatus.style.color = '#555'; }
      if (btnRevokeBot) btnRevokeBot.style.display = 'none';
      if (nameBot) nameBot.style.display = 'none';
      if (avatarBot) avatarBot.style.display = 'none';
    }
  }

  // ==========================================
  // OAUTH REVOKE
  // ==========================================

  async function revokeOAuth(type) {
    if (!confirm(`Выйти из аккаунта ${type === 'streamer' ? 'стримера' : 'бота'}?`)) return;
    try {
      const res = await fetch(`/api/youtube/revoke/${type}`, { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        showToast(`Аккаунт ${type === 'streamer' ? 'стримера' : 'бота'} отключён`);
        // Обновляем UI напрямую
        if (type === 'streamer') {
          document.getElementById('status-streamer').textContent = 'Не авторизован';
          document.getElementById('status-streamer').title = '';
          document.getElementById('status-streamer').style.color = '#555';
          document.getElementById('btn-revoke-streamer').style.display = 'none';
          document.getElementById('btn-oauth-streamer').style.display = '';
          document.getElementById('name-streamer').style.display = 'none';
          document.getElementById('avatar-streamer').style.display = 'none';
        } else {
          document.getElementById('status-bot').textContent = 'Не авторизован';
          document.getElementById('status-bot').title = '';
          document.getElementById('status-bot').style.color = '#555';
          document.getElementById('btn-revoke-bot').style.display = 'none';
          document.getElementById('btn-oauth-bot').style.display = '';
          document.getElementById('name-bot').style.display = 'none';
          document.getElementById('avatar-bot').style.display = 'none';
        }
      } else {
        showToast('Ошибка отключения аккаунта', true);
      }
    } catch (e) {
      showToast('Ошибка: ' + e.message, true);
    }
  }

  // ==========================================
  // OAUTH AUTHORIZATION
  // ==========================================

  async function startOAuth(type) {
    try {
      const res = await fetch(`/api/youtube/oauth/${type}`);
      const data = await res.json();
      
      if (!data.ok || !data.authUrl) {
        showToast('Ошибка получения URL авторизации', true);
        return;
      }

      // Обновляем статус кнопки
      const statusEl = document.getElementById(`status-${type}`);
      statusEl.textContent = 'Открываю браузер...';
      statusEl.style.color = '#f0a500';

      // Открываем OAuth URL в системном браузере
      await fetch('/api/youtube/open-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: data.authUrl })
      });

      // Ждем подтверждения (проверяем наличие токена)
      const checkStatus = setInterval(async () => {
        try {
          const configRes = await fetch('/api/config');
          const configData = await configRes.json();
          const hasToken = type === 'streamer' 
            ? configData.config.STREAMER_REFRESH_TOKEN
            : configData.config.BOT_REFRESH_TOKEN;
          
          if (hasToken && hasToken.length > 10) {
            statusEl.textContent = '✅';
            statusEl.title = 'Авторизован';
            statusEl.style.color = '#4ade80';
            document.getElementById(`btn-revoke-${type}`).style.display = '';
            document.getElementById(`btn-oauth-${type}`).style.display = 'none';
            clearInterval(checkStatus);
            showToast(`${type === 'streamer' ? 'Стример' : 'Бот'} авторизован!`);
            
            // Загружаем профиль (ник и аватарку)
            fetch(`/api/youtube/profile/${type}`)
              .then(r => r.json())
              .then(profileData => {
                console.log(`${type} profile after OAuth:`, profileData);
                if (profileData.ok) {
                  const nameEl = document.getElementById(`name-${type}`);
                  const avatarEl = document.getElementById(`avatar-${type}`);
                  if (nameEl) {
                    nameEl.textContent = profileData.displayName || type;
                    nameEl.style.display = '';
                  }
                  if (avatarEl && profileData.thumbnails) {
                    let thumb = null;
                    if (profileData.thumbnails.high) thumb = profileData.thumbnails.high.url;
                    if (!thumb && profileData.thumbnails.medium) thumb = profileData.thumbnails.medium.url;
                    if (!thumb && profileData.thumbnails.default) thumb = profileData.thumbnails.default.url;
                    if (thumb) {
                      avatarEl.src = normalizeYouTubeAvatarUrl(thumb);
                      avatarEl.style.display = 'block';
                    }
                  }
                }
              })
              .catch(e => console.error(`Ошибка загрузки профиля ${type}:`, e));
          }
        } catch (e) {
          // Игнорируем ошибки проверки
        }
      }, 2000);

      // Останавливаем проверку через 5 минут
      setTimeout(() => clearInterval(checkStatus), 300000);

    } catch (e) {
      showToast('Ошибка: ' + e.message, true);
      document.getElementById(`status-${type}`).textContent = '❌ Ошибка';
      document.getElementById(`status-${type}`).style.color = '#ef4444';
    }
  }

  // === Получение ID стрима ===
  async function fetchStreamerVideoId() {
    try {
      const res = await fetch('/api/youtube/stream-id');
      const data = await res.json();
      
      if (data.ok) {
        document.getElementById('stream-video-id').value = data.videoId;
        showToast(`ID стрима: ${data.videoId}`);
        // Сохраняем в базу
        fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ MANUAL_VIDEO_ID: data.videoId })
        });
      } else {
        showToast('Ошибка: ' + (data.error || 'Не удалось получить ID'), true);
      }
    } catch (e) {
      showToast('Ошибка: ' + e.message, true);
    }
  }

  function saveStreamVideoId() {
    const videoId = document.getElementById('stream-video-id').value.trim();
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ MANUAL_VIDEO_ID: videoId })
    });
    showToast('ID стрима сохранён');
    refreshCurrentTab();
  }

  function saveWelcomeSettings() {
    const enabled = document.getElementById('welcome-enabled').checked;
    const message = document.getElementById('welcome-message').value.trim();
    
    console.log('[Welcome] Saving settings:', { WELCOME_ENABLED: enabled, WELCOME_MESSAGE: message });
    
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        WELCOME_ENABLED: enabled,
        WELCOME_MESSAGE: message
      })
    })
    .then(response => {
      console.log('[Welcome] Response status:', response.status);
      return response.json();
    })
    .then(data => {
      console.log('[Welcome] Response data:', data);
      if (data.ok) {
        showToast('Настройки приветствий сохранены');
      } else {
        showToast('Ошибка сохранения: ' + (data.error || 'неизвестная ошибка'), true);
      }
    })
    .catch(error => {
      console.error('[Welcome] Fetch error:', error);
      showToast('Ошибка сети при сохранении настроек', true);
    });
  }

  function testObs() {
    const obsUrl = document.getElementById('obs-url').value.trim();
    if (!obsUrl) {
      showToast('Введите OBS URL', true);
      return;
    }
    fetch('/api/obs/status')
      .then(r => r.json())
      .then(data => {
        if (data.ok) {
          showToast('OBS подключён!');
        } else {
          showToast('Ошибка: ' + (data.error || 'Не удалось подключиться'), true);
        }
      })
      .catch(e => {
        showToast('Ошибка: ' + e.message, true);
      });
  }

  function saveWebPort() {
    const port = Number(document.getElementById('web-port').value);
    if (isNaN(port) || port < 1024 || port > 65535) {
      showToast('Некорректный порт (1024-65535)', true);
      return;
    }
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ WEB_PORT: port })
    });
    showToast('Порт сохранён. Перезапустите бота для применения.');
  }

  function updateModeLabels(isTest) {
    document.getElementById('mode-label-test').style.opacity = isTest ? '1' : '0.4';
    document.getElementById('mode-label-live').style.opacity = isTest ? '0.4' : '1';
  }

  // ==========================================
  // OBS SETTINGS
  // ==========================================

  let obsScenesList = [];
  let prevObsConnected = false;

  function initObs(cfg, obsSources) {
    console.log('[initObs] Called with cfg:', cfg, 'obsSources:', obsSources);
    
    // Если cfg пустой — загружаем из API
    if (!cfg || typeof cfg !== 'object' || Object.keys(cfg).length === 0) {
      console.warn('[initObs] cfg пустой, загружаем из API...');
      fetch('/api/config')
        .then(r => r.json())
        .then(data => {
          console.log('[initObs] Config loaded from API:', data);
          initObsInternal(data, obsSources);
        })
        .catch(err => {
          console.error('[initObs] Failed to load config from API:', err);
        });
      return;
    }
    
    // Если obsSources пустой — загружаем из API
    if (!obsSources || typeof obsSources !== 'object' || Object.keys(obsSources).length === 0) {
      console.warn('[initObs] obsSources пустой, загружаем из API...');
      fetch('/api/obs/sources')
        .then(r => r.json())
        .then(data => {
          console.log('[initObs] obsSources loaded from API:', data);
          initObsInternal(cfg, data.obsSources || {});
        })
        .catch(err => {
          console.error('[initObs] Failed to load obsSources from API:', err);
          initObsInternal(cfg, {});
        });
      return;
    }
    
    initObsInternal(cfg, obsSources);
  }
  
  function initObsInternal(cfg, obsSources) {
    const obsUrlEl = document.getElementById('obs-url');
    const obsPassEl = document.getElementById('obs-password');
    if (obsUrlEl) obsUrlEl.value = cfg.OBS_URL || '';
    if (obsPassEl) obsPassEl.value = cfg.OBS_PASSWORD || '';

    // Восстанавливаем размеры виджетов лайков
    var likesW = document.getElementById('likes-widget-width');
    var likesH = document.getElementById('likes-widget-height');
    if (likesW && obsSources && obsSources.WIDGET_LIKES) likesW.value = obsSources.WIDGET_LIKES.width || 350;
    if (likesH && obsSources && obsSources.WIDGET_LIKES) likesH.value = obsSources.WIDGET_LIKES.height || 110;

    // Восстанавливаем размеры виджета чата
    var chatW = document.getElementById('chat-widget-width');
    var chatH = document.getElementById('chat-widget-height');
    if (chatW && obsSources && obsSources.WIDGET_CHAT) chatW.value = obsSources.WIDGET_CHAT.width || 800;
    if (chatH && obsSources && obsSources.WIDGET_CHAT) chatH.value = obsSources.WIDGET_CHAT.height || 600;

    // Конвертируем формат из базы в формат дашборда
    // База: { WIDGET_LIKES: { name: ..., scenes: [...] } }
    // Дашборд: { WIDGET_LIKES: true, WIDGET_LIKES_SCENES: [...] }
    var sources = {};
    if (obsSources && typeof obsSources === 'object' && Object.keys(obsSources).length > 0) {
      var keys = Object.keys(obsSources);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var val = obsSources[key];
        if (val && val.name) {
          sources[key] = true;
          if (Array.isArray(val.scenes) && val.scenes.length > 0) {
            sources[key + '_SCENES'] = val.scenes;
          }
        }
      }
    }
    // Если из базы ничего нет, берём из конфига
    if (Object.keys(sources).length === 0) {
      sources = cfg.OBS_SOURCES || {};
    }
    
    // Чекбоксы источников с выбором сцен
    const container = document.getElementById('obs-sources-checks') || document.getElementById('obs-sources-list');
    if (!container) return;

    const sourceTypes = [
      { key: 'SOUND', label: '🔊 BotSound (звук)', always: true, sceneKey: 'SOUND_SCENES' },
      { key: 'WIDGET_LIKES', label: '👍 BotLikesWidget (лайки)', always: false, sceneKey: 'WIDGET_LIKES_SCENES' },
      { key: 'WIDGET_CHAT', label: '💬 BotChatWidget (чат)', always: false, sceneKey: 'WIDGET_CHAT_SCENES' }
    ];

    // Рендерим чекбоксы сразу (даже если сцены ещё не загружены)
    renderObsSourceChecks(sources, sourceTypes);

    // Загружаем список сцен с сервера и обновляем чекбоксы
    console.log('[initObs] Fetching scenes from /api/obs/scenes...');
    fetch('/api/obs/scenes')
      .then(r => r.json())
      .then(data => {
        console.log('[initObs] Scenes received:', data);
        const newScenes = data.scenes || [];
        if (newScenes.length !== obsScenesList.length || newScenes.some((s, i) => s !== obsScenesList[i])) {
          obsScenesList = newScenes;
          renderObsSourceChecks(sources, sourceTypes);
        }
      })
      .catch((err) => {
        console.error('[initObs] Failed to fetch scenes:', err);
      });
  }

  function renderObsSourceChecks(sources, sourceTypes) {
    const container = document.getElementById('obs-sources-checks') || document.getElementById('obs-sources-list');
    if (!container) return;
    container.innerHTML = '';

    sourceTypes.forEach(({ key, label, always, sceneKey }) => {
      const div = document.createElement('div');
      div.className = 'timer-item';
      div.style.marginBottom = '12px';

      // Поддерживаем два формата: старый (scenesKey) и новый (nested scenes)
      let selectedScenes = [];
      if (Array.isArray(sources[sceneKey])) {
        selectedScenes = sources[sceneKey];
      } else {
        const nestedKey = key.replace(/_SCENES$/, '');
        if (sources[nestedKey] && Array.isArray(sources[nestedKey].scenes)) {
          selectedScenes = sources[nestedKey].scenes;
        }
      }
      // Фильтруем только по реальным сценам из OBS
      const realScenesSet = new Set(obsScenesList.map(s => s.trim()));
      selectedScenes = selectedScenes.filter(s => realScenesSet.has(s.trim()));

      let scenesHtml = '';
      if (obsScenesList.length > 0) {
        scenesHtml = '<div style="margin-top:6px;padding-left:12px;">';
        obsScenesList.forEach(sceneName => {
          const trimmedScene = sceneName.trim();
          const checked = selectedScenes.some(s => s.trim() === trimmedScene) ? 'checked' : '';
          const cbId = `obs-scene-${key}-${trimmedScene.replace(/\s/g, '_')}`;
          scenesHtml += `<label style="display:block;font-size:12px;margin:2px 0;"><input type="checkbox" id="${cbId}" data-scene="${trimmedScene}" ${checked} onchange="toggleSourceScene('${key}', this.dataset.scene, this.checked, '${cbId}')" /> ${trimmedScene}</label>`;
        });
        scenesHtml += '</div>';
      }

      // Проверяем: всегда true ИЛИ (ключ существует И (true ИЛИ есть scenes))
      // Используем отфильтрованный selectedScenes (только реальные сцены из OBS)
      const hasRealScenes = selectedScenes && selectedScenes.length > 0;
      const isChecked = always || (sources[key] === true) || (sources[key] && hasRealScenes);

      div.innerHTML = always
        ? `<label style="color:#888;">🔒 ${label} (всегда)</label>`
        : `<label style="font-weight:600;"><input type="checkbox" id="obs-src-${key}" ${isChecked ? 'checked' : ''} onchange="toggleSourceScenes('${key}', this.checked)" /> ${label}</label>` + scenesHtml;

      container.appendChild(div);
    });
  }

  // Переключение одной сцены
  async function toggleSourceScene(key, sceneName, isChecked, cbId) {
    try {
      const response = await fetch('/api/obs/toggle-source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceKey: key, sceneName, checked: isChecked })
      });
      const result = await response.json();
      if (result.ok) {
        if (isChecked) {
          if (result.alreadyExists) {
            console.log(`[toggleSourceScene] "${key}" уже есть на "${sceneName}"`);
          } else {
            console.log(`[toggleSourceScene] ✓ Добавлен "${key}" на "${sceneName}"`);
          }
        } else {
          if (result.alreadyRemoved) {
            console.log(`[toggleSourceScene] "${key}" нет на "${sceneName}"`);
          } else {
            console.log(`[toggleSourceScene] ✗ Удалён "${key}" с "${sceneName}"`);
          }
        }
        // После успешного действия обновляем данные
        refreshCurrentTab();
      } else {
        console.error(`[toggleSourceScene] ✗ Ошибка: ${result.error}`);
        // Откат чекбокса при ошибке
        if (cbId) {
          const cb = document.getElementById(cbId);
          if (cb) cb.checked = !isChecked;
        }
      }
    } catch (err) {
      console.error(`[toggleSourceScene] Ошибка запроса:`, err);
      if (cbId) {
        const cb = document.getElementById(cbId);
        if (cb) cb.checked = !isChecked;
      }
    }
  }

  // Переключение главного чекбокса — включает/выключает все сцены
  async function toggleSourceScenes(key, checked) {
    const checkboxes = document.querySelectorAll(`input[id^="obs-scene-${key}-"]`);
    
    for (const checkbox of checkboxes) {
      checkbox.checked = checked;
      const sceneName = checkbox.dataset.scene;
      await toggleSourceScene(key, sceneName, checked);
    }
  }

  function toggleObsPassword() {
    const inp = document.getElementById('obs-password');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  }

  function saveObsSettings() {
    const updates = {
      OBS_URL: document.getElementById('obs-url').value,
      OBS_PASSWORD: document.getElementById('obs-password').value
    };
    fetch('/api/obs/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    showToast('Настройки OBS сохранены');
    refreshCurrentTab();
  }

  // ==========================================
  // LIVE CHAT
  // ==========================================

  let liveChatMessages = [];

  // ==========================================
  // СТИЛИ ВИДЖЕТА ЛАЙКОВ
  // ==========================================

  // Новые 3D-стили (без суффикса _classic/_minimal)
  function is3DStyle(style) {
    return !!style && !/_(classic|minimal)$/.test(style);
  }

  function updateMinimalToggleState() {
    const minimalToggle = document.getElementById('minimal-toggle');
    if (!minimalToggle) return;
    const isOldStyle = !!currentStyle && /_(classic|minimal)$/.test(currentStyle);
    // Для новых 3D-стилей минимального режима нет — полностью скрываем блок галочки.
    const field = minimalToggle.closest('.field');
    if (field) field.style.display = isOldStyle ? '' : 'none';
    minimalToggle.disabled = !isOldStyle;
    minimalToggle.checked = isOldStyle && isMinimal;
    minimalToggle.title = isOldStyle ? '' : 'Для 3D-стилей доступен только один режим';
  }

  function initStyles(cfg, widgetStyle, obsSources, chatTheme) {
    // Восстанавливаем выбранный стиль
    if (widgetStyle && typeof widgetStyle === 'string' && widgetStyle.length > 0) {
      currentStyle = widgetStyle;
      isMinimal = widgetStyle.includes('_minimal');
    } else {
      currentStyle = extractStyleFromPath(cfg.WIDGET_FILE);
      isMinimal = currentStyle.includes('_minimal');
    }
    
    const nameEl = document.getElementById('current-style-name');
    const minimalToggle = document.getElementById('minimal-toggle');
    const likesPreview = document.getElementById('likes-preview');
    const chatPreview = document.getElementById('chat-preview');
    const chatPortDisplay = document.getElementById('chat-port-display');
    const likesPortDisplay = document.getElementById('likes-port-display');
    // P0.4: добавляем отсутствующие ID
    const likesW = document.getElementById('likes-widget-width');
    const likesH = document.getElementById('likes-widget-height');
    const chatW = document.getElementById('chat-widget-width');
    const chatH = document.getElementById('chat-widget-height');
    
    if (nameEl) nameEl.textContent = currentStyle.replace(/_/g, ' ') || '—';
    if (chatPortDisplay) chatPortDisplay.textContent = cfg.WEB_PORT || 3456;
    if (likesPortDisplay) likesPortDisplay.textContent = cfg.WEB_PORT || 3456;
    if (minimalToggle) {
      if (!minimalToggle.dataset.listenerAttached) {
        minimalToggle.dataset.listenerAttached = 'true';
        minimalToggle.addEventListener('change', (e) => {
          toggleMinimalMode(e.target.checked);
        });
      }
    }
    updateMinimalToggleState();
    // P0.4: URL строится от location.origin (preview=1 — уменьшенный масштаб только в предпросмотре)
    if (likesPreview) likesPreview.src = `${location.origin}/likes?preview=1&t=${Date.now()}`;
    if (chatPreview) chatPreview.src = `${location.origin}/chat?preview=1&t=${Date.now()}`;
    if (obsSources && obsSources.WIDGET_LIKES) {
      if (likesW) likesW.value = obsSources.WIDGET_LIKES.width || 400;
      if (likesH) likesH.value = obsSources.WIDGET_LIKES.height || 100;
    }
    if (obsSources && obsSources.WIDGET_CHAT) {
      if (chatW) chatW.value = obsSources.WIDGET_CHAT.width || 800;
      if (chatH) chatH.value = obsSources.WIDGET_CHAT.height || 600;
    }
    
    // Загружаем стили — они сами восстановят выбор
    loadStyles();
    
    // Инициализация темы чата (сохранённая тема из db.json)
    currentChatTheme = chatTheme || cfg.CHAT_THEME || 'default';
    
    const currentChatThemeName = document.getElementById('current-chat-theme-name');
    if (currentChatThemeName) {
      currentChatThemeName.textContent = currentChatTheme.replace(/_/g, ' ');
    }
    
    // Обновляем предпросмотр чата с темой
    if (chatPreview) {
      chatPreview.src = `${location.origin}/chat?preview=1&theme=${currentChatTheme}&t=${Date.now()}`;
    }
    
    // Загружаем список тем чата
    loadChatThemes();
  }

  function extractStyleFromPath(widgetFile) {
    if (!widgetFile) return '';
    // Старый стиль: .../widgets/01_gothic_minimal.html
    const oldMatch = widgetFile.match(/\d{2}_(.+)_(minimal|classic)\.html/);
    if (oldMatch) {
      return oldMatch[1] + '_' + oldMatch[2];
    }
    // Новый 3D-стиль: .../widgets/01_gothic_amethyst.html
    const newMatch = widgetFile.match(/\d{2}_(.+)\.html/);
    if (newMatch) {
      return newMatch[1];
    }
    return '';
  }

  function addLiveChatMessage(author, text, isOwner, isMod, platform) {
    console.log('[addLiveChatMessage] Called with:', author, text.substring(0, 50));
    const box = document.getElementById('live-chat-messages');
    console.log('[addLiveChatMessage] box found:', !!box);
    
    if (!box) {
      console.error('[addLiveChatMessage] live-chat-messages element not found!');
      return;
    }
    
    // Удаляем placeholder если это первое сообщение
    const placeholder = box.querySelector('.text-muted');
    if (placeholder) placeholder.remove();
    
    const div = document.createElement('div');
    div.style.padding = '8px 10px';
    div.style.borderBottom = '1px solid #1e293b';
    div.style.fontSize = '13px';
    div.style.lineHeight = '1.5';
    div.style.display = 'flex';
    div.style.alignItems = 'flex-start';
    div.style.gap = '8px';
    
    // Иконки платформ
    const platformIcons = {
      youtube: { icon: '🔴', label: 'YouTube', color: '#ff0000' },
      twitch: { icon: '🟣', label: 'Twitch', color: '#9146ff' },
      vkplay: { icon: '🟢', label: 'VK Play', color: '#00ff00' }
    };
    
    const platformInfo = platform && platformIcons[platform] ? platformIcons[platform] : null;
    const platformBadge = platformInfo 
      ? `<span style="display:inline-flex;align-items:center;gap:3px;background:#1e293b;padding:2px 6px;border-radius:4px;font-size:11px;color:${platformInfo.color};margin-right:4px;">${platformInfo.icon} ${platformInfo.label}</span>`
      : '';
    
    const role = isOwner ? '👑' : isMod ? '🛡️' : '';
    const authorColor = isOwner ? '#f59e0b' : isMod ? '#3b82f6' : '#e2e8f0';
    
    div.innerHTML = `
      <div style="flex:1;">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;">
          ${platformBadge}
          <span style="color:${authorColor}; font-weight:bold;">${role} ${author}</span>
        </div>
        <div style="color:#f1f5f9; margin-left:4px;">${text}</div>
      </div>
    `;
    
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
    
    liveChatMessages.push({ author, text, platform, time: new Date().toLocaleTimeString() });
    if (liveChatMessages.length > 100) liveChatMessages.shift();
  }

  function sendLiveChatMessage() {
    const input = document.getElementById('live-chat-input');
    const text = input.value.trim();
    if (!text) return;
    fetch('/api/simulate/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ author: 'Bot', text })
    });
    input.value = '';
  }

  // ==========================================
  // ТАБЫ (ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК)
  // ==========================================

  document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      currentTab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn[data-tab]').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      
      // Загружаем стили при переключении на вкладку OBS
      if (btn.dataset.tab === 'obs' && currentStyle) {
        loadStyles();
        loadChatThemes();
      }
      
      // Загружаем сцены OBS при переключении на вкладку
      if (btn.dataset.tab === 'obs') {
        loadObsScenes();
        // Предпросмотр лайков загружается скрытым (display:none), поэтому
        // при показе вкладки просим iframe пересчитать масштаб виджета
        const likesPreview = document.getElementById('likes-preview');
        if (likesPreview && likesPreview.contentWindow) {
          requestAnimationFrame(() => {
            try {
              const win = likesPreview.contentWindow;
              if (typeof win.__fitLikesPreview === 'function') {
                win.__fitLikesPreview();
              } else {
                win.dispatchEvent(new win.Event('resize'));
              }
            } catch (e) { /* iframe ещё не готов */ }
          });
        }
      }
      
      // Загружаем список пользователей при переключении на вкладку Валюты
      if (btn.dataset.tab === 'currency') {
        renderCurrencyUsers();
      }
    });
  });

  // ==========================================
  // ЗАГРУЗКА СЦЕН OBS
  // ==========================================

  function loadObsScenes() {
    console.log('[loadObsScenes] Загрузка сцен OBS...');
    
    // Загружаем obsSources из API если ещё не загружены
    if (!window._obsSourcesLoaded) {
      fetch('/api/config')
        .then(r => r.json())
        .then(data => {
          window._obsSourcesLoaded = true;
          window._obsSources = data.obsSources || {};
          console.log('[loadObsScenes] obsSources загружены из API:', window._obsSources);
        })
        .catch(err => {
          console.error('[loadObsScenes] Не удалось загрузить obsSources:', err);
        });
    }
    
    fetch('/api/obs/scenes')
      .then(r => r.json())
      .then(data => {
        console.log('[loadObsScenes] Сцены получены:', data);
        const newScenes = data.scenes || [];
        if (newScenes.length !== obsScenesList.length || newScenes.some((s, i) => s !== obsScenesList[i])) {
          obsScenesList = newScenes;
          console.log('[loadObsScenes] Обновлено obsScenesList:', obsScenesList);
          
          // Получаем obsSources из глобального контекста
          const obsSources = window._obsSources || (window.state?.db?.obsSources) || {};
          console.log('[loadObsScenes] Используем obsSources:', obsSources);
          
          // Конвертируем формат из базы в формат дашборда (как в initObsInternal)
          // База: { WIDGET_LIKES: { name: ..., scenes: [...] } }
          // Дашборд: { WIDGET_LIKES: true, WIDGET_LIKES_SCENES: [...] }
          var sources = {};
          if (obsSources && typeof obsSources === 'object' && Object.keys(obsSources).length > 0) {
            var keys = Object.keys(obsSources);
            for (var i = 0; i < keys.length; i++) {
              var key = keys[i];
              var val = obsSources[key];
              if (val && val.name) {
                sources[key] = true;
                if (Array.isArray(val.scenes) && val.scenes.length > 0) {
                  sources[key + '_SCENES'] = val.scenes;
                }
              }
            }
          }
          // Если из базы ничего нет, берём из конфига (но конфиг не загружен, оставляем пустым)
          
          renderObsSourceChecks(sources, [
            { key: 'WIDGET_LIKES', label: '👍 BotLikesWidget (лайки)', always: false, sceneKey: 'WIDGET_LIKES_SCENES' },
            { key: 'WIDGET_CHAT', label: '💬 BotChatWidget (чат)', always: false, sceneKey: 'WIDGET_CHAT_SCENES' }
          ]);
        }
      })
      .catch(err => {
        console.error('[loadObsScenes] Ошибка загрузки сцен:', err);
      });
  }

  // ==========================================
  // SSE (SERVER-SENT EVENTS)
  // ==========================================

  let currentLikes = 0;
  let allUsers = {};
  let currentFilter = 'all';

  var es;
  var initReceived = false;
  var sseReconnectAttempts = 0;
  var maxSseReconnectAttempts = 20; // После 20 неудачных попыток — не закрываем
  var sseInitialized = false; // Защита от дублирования SSE

  function initSse() {
    // Защита от дублирования
    if (sseInitialized) {
      console.warn('initSse: уже инициализировано, пропускаем');
      return;
    }
    sseInitialized = true;
    
    console.log('[SSE] Connecting to /api/stream...');
    es = new EventSource('/api/stream');
    
    es.addEventListener('open', () => {
      console.log('[SSE] Connected successfully');
    });
    
    es.addEventListener('error', (e) => {
      console.error('[SSE] Connection error:', e);
    });
    
    es.addEventListener('init', (e) => {
      console.log('[SSE] Init received:', e.data.substring(0, 200));
      var data = JSON.parse(e.data);
      sseReconnectAttempts = 0; // Сбрасываем счётчик при успешном подключении
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() { applyInitData(data); });
      } else {
        applyInitData(data);
      }
    });
    
    es.addEventListener('status', (e) => applyStatus(JSON.parse(e.data)));
    es.addEventListener('log', (e) => appendLog(JSON.parse(e.data)));
    es.addEventListener('config', (e) => {
      var cfg = JSON.parse(e.data);
      if (currentTab === 'commands') {
        renderSoundCommands(cfg.SOUND_COMMANDS || {});
        renderTextCommands(cfg.TEXT_COMMANDS || {});
        renderVipSoundCommands(cfg.VIP_SOUND_COMMANDS || {});
        renderModSoundCommands(cfg.MOD_SOUND_COMMANDS || {});
      }
      if (cfg.SOUND_PRICE !== undefined) {
        var sp = document.getElementById('sound-price-input');
        if (sp) sp.value = cfg.SOUND_PRICE;
      }
      if (cfg.VIP_SOUND_PRICE !== undefined) {
        var vsp = document.getElementById('vip-sound-price-input');
        if (vsp) vsp.value = cfg.VIP_SOUND_PRICE;
      }
      if (cfg.MOD_SOUND_PRICE !== undefined) {
        var msp = document.getElementById('mod-sound-price-input');
        if (msp) msp.value = cfg.MOD_SOUND_PRICE;
      }
    });
    es.addEventListener('users', (e) => {
      var users = JSON.parse(e.data);
      allUsers = users || {};
      renderUsers();
      renderCurrencyUsers();
    });
    es.addEventListener('chatMsg', (e) => {
      console.log('[SSE] chatMsg received:', e.data.substring(0, 100));
      var msg = JSON.parse(e.data);
      if (msg && msg.author && msg.text) {
        addLiveChatMessage(msg.author, msg.text, msg.isOwner, msg.isMod, msg.platform);
        // Обновляем данные пользователя
        fetch('/api/users').then(function(r) {
          return r.json();
        }).then(function(data) {
          allUsers = data.users || {};
          renderUsers();
          renderCurrencyUsers();
        }).catch(function() {});
      }
    });
    
    // Загружаем историю чата при подключении
    console.log('[SSE] Loading chat history...');
    fetch('/api/chat/history')
      .then(r => r.json())
      .then(data => {
        const history = data.history || [];
        console.log('[SSE] Chat history loaded:', history.length, 'messages');
        for (let i = 0; i < history.length; i++) {
          const msg = history[i];
          addLiveChatMessage(msg.author, msg.text, msg.isOwner, msg.isMod, msg.platform);
        }
      })
      .catch(err => {
        console.error('[SSE] Failed to load chat history:', err);
      });
    es.addEventListener('soundQueue', (e) => {
      var data = JSON.parse(e.data);
      renderSoundQueue(data);
    });
    es.addEventListener('shutdown', (e) => {
      var data = JSON.parse(e.data);
      console.log('Сервер остановлен:', data.reason);
      setTimeout(function() { closeWindow(); }, 500);
    });
    es.onerror = function() {
      // SSE переподключается автоматически
      sseReconnectAttempts++;
      if (sseReconnectAttempts > maxSseReconnectAttempts) {
        // Слишком много попыток переподключения — сервер возможно упал
        console.error('SSE: слишком много попыток reconnect, сервер недоступен');
      }
    };
  }

  // Инициализируем SSE и окна после готовности DOM
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initSse();
      initWindowControls();
      // Автоматическая проверка обновлений через 5 секунд после загрузки
      setTimeout(checkForUpdates, 5000);
    });
  } else {
    initSse();
    initWindowControls();
    setTimeout(checkForUpdates, 5000);
  }

  function applyInitData(data) {
    if (initReceived) return;
    initReceived = true;
    
    applyStatus(data.status);
    const sp = document.getElementById('sound-price-input');
    const cpm = document.getElementById('coins-per-msg-input');
    const cn = document.getElementById('currency-name-input');
    const mc = document.getElementById('mode-checkbox');
    const streamId = document.getElementById('stream-video-id');
    if (sp) sp.value = data.config.SOUND_PRICE != null ? data.config.SOUND_PRICE : 10;
    if (cpm) cpm.value = data.config.COINS_PER_MESSAGE != null ? data.config.COINS_PER_MESSAGE : 1;
    if (cn) cn.value = data.config.CURRENCY_NAME || 'коины';
    if (mc) mc.checked = !data.config.TEST_MODE;
    if (streamId) streamId.value = data.config.MANUAL_VIDEO_ID || '';
    updateModeLabels(data.config.TEST_MODE);
    initTimers(data.config);
    initGiveaway(data.config);
    initWelcome(data.config);
    initStyles(data.config, data.widgetStyle, data.obsSources, data.chatTheme);
    initObs(data.config, data.obsSources);
    
    // Сохраняем obsSources для loadObsScenes
    window._obsSources = data.obsSources || {};
    window._obsSourcesLoaded = true;
    
    allUsers = data.users || {};
    renderUsers();
    renderSoundCommands(data.config.SOUND_COMMANDS || {});
    renderTextCommands(data.config.TEXT_COMMANDS || {});
    renderVipSoundCommands(data.config.VIP_SOUND_COMMANDS || {});
    renderModSoundCommands(data.config.MOD_SOUND_COMMANDS || {});
    // Восстанавливаем цены VIP и MOD
    var vipEl = document.getElementById('vip-sound-price-input');
    var modEl = document.getElementById('mod-sound-price-input');
    if (vipEl) vipEl.value = data.config.VIP_SOUND_PRICE != null ? data.config.VIP_SOUND_PRICE : 20;
    if (modEl) modEl.value = data.config.MOD_SOUND_PRICE != null ? data.config.MOD_SOUND_PRICE : 15;
    
    // Обновляем статус OAuth YouTube
    updateOAuthStatus(data.config);
    
    // Обновляем статус VK Play
    updateVkplayStatus(data.config);
    
    // Обновляем статус Twitch
    updateTwitchStatus(data.config);
    
    data.logs.forEach(appendLog);
  }


  // Обработка результатов OAuth
  const params = new URLSearchParams(location.search);
  const oauthStatus = params.get('oauth');
  if (oauthStatus === 'success') {
    const type = params.get('type') === 'streamer' ? 'стримера' : 'бота';
    showToast(`✅ Токен ${type} сохранён!`);
    addLog(`OAuth: токен ${type} успешно сохранён`, 'success');
  } else if (oauthStatus === 'error') {
    const msg = params.get('msg') || 'Неизвестная ошибка';
    showToast('❌ OAuth ошибка: ' + msg, true);
    addLog(`OAuth ошибка: ${msg}`, 'error');
  }
  if (oauthStatus) history.replaceState(null, '', '/admin');

  const chatUrlEl = document.getElementById('chat-url');
  if (chatUrlEl) chatUrlEl.value = `${location.origin}/chat`;

  function applyStatus(st) {
    console.log('applyStatus called with:', st);
    currentLikes = st.likes != null ? st.likes : currentLikes;
    const yt = document.getElementById('st-yt');
    yt.textContent = st.ytConnected ? 'YouTube: Онлайн' : 'YouTube: Офлайн';
    yt.className = 'badge ' + (st.ytConnected ? 'ok' : '');
    const tw = document.getElementById('st-twitch');
    tw.textContent = st.twitchConnected ? 'Twitch: Онлайн' : 'Twitch: Офлайн';
    tw.className = 'badge ' + (st.twitchConnected ? 'ok' : '');
    const vk = document.getElementById('st-vkplay');
    vk.textContent = st.vkplayConnected ? 'VK Play: Онлайн' : 'VK Play: Офлайн';
    vk.className = 'badge ' + (st.vkplayConnected ? 'ok' : '');
    const obsBadge = document.getElementById('st-obs');
    if (st.obsConnected) {
      obsBadge.textContent = 'OBS: Подключен';
      obsBadge.className = 'badge ok';
      obsBadge.style.cursor = 'default';
      obsBadge.title = 'OBS подключен';
      obsBadge.onclick = null;
    } else {
      obsBadge.textContent = 'OBS: Офлайн';
      obsBadge.className = 'badge';
      // Проверяем, остановлено ли подключение (исчерпаны попытки)
      fetch('/api/obs/connect-status')
        .then(r => r.json())
        .then(connectStatus => {
          if (connectStatus.stopped) {
            obsBadge.style.cursor = 'pointer';
            obsBadge.title = 'Нажмите для повторного подключения';
            obsBadge.onclick = function() {
              fetch('/api/obs/retry-connect', { method: 'POST' })
                .then(r => r.json())
                .then(result => {
                  if (result.success) {
                    showToast('🔄 Запущено повторное подключение к OBS (3 попытки)...');
                    addLog('[Dashboard] Запрошена повторная попытка подключения к OBS', 'info');
                  } else {
                    showToast('❌ Ошибка: ' + result.error, true);
                  }
                })
                .catch(err => {
                  showToast('❌ Ошибка подключения: ' + err.message, true);
                  addLog('[Dashboard] Ошибка запроса на переподключение к OBS: ' + err.message, 'error');
                });
            };
          } else {
            obsBadge.style.cursor = 'default';
            obsBadge.title = 'Попытки подключения...';
            obsBadge.onclick = null;
          }
        })
        .catch(() => {
          obsBadge.style.cursor = 'default';
          obsBadge.title = 'OBS недоступен';
        });
    }
    document.getElementById('st-likes').textContent = `Лайки: ${currentLikes}`;
    console.log('Current likes updated to:', currentLikes);
    
    // Обновляем статус раздачи
    const giveawayStatus = document.getElementById('giveaway-status');
    if (giveawayStatus) {
      giveawayStatus.textContent = st.giveawayActive ? '🎉 Раздача активна' : '📭 Раздача неактивна';
      giveawayStatus.style.color = st.giveawayActive ? '#22c55e' : '#94a3b8';
    }
    
    // Автоматически загружаем список сцен при подключении OBS
    if (st.obsConnected && !prevObsConnected) {
      console.log('[applyStatus] OBS подключён, загружаем сцены...');
      loadObsScenes();
    }
    prevObsConnected = st.obsConnected;
  }

  function appendLog(l) {
    // Фильтруем сообщения чата из логов — они отображаются в отдельном блоке
    if (l.text && l.text.startsWith('Чат: ')) return;
    
    const box = document.getElementById('logs');
    if (!box) return; // Элемент ещё не загружен
    
    const div = document.createElement('div');
    div.textContent = `[${l.time}] ${l.text}`;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  // ==========================================
  // ОЧЕРЕДЬ ЗВУКОВ
  // ==========================================

  function renderSoundQueue(data) {
    const container = document.getElementById('sound-queue-list');
    const emptyMsg = document.getElementById('sound-queue-empty');
    const countEl = document.getElementById('sound-queue-count');
    
    if (!container) return;
    
    container.innerHTML = '';
    
    if (!data || (!data.playing && (!data.queue || data.queue.length === 0))) {
      // Очередь пуста
      const emptyDiv = document.createElement('div');
      emptyDiv.id = 'sound-queue-empty';
      emptyDiv.style.cssText = 'color:#555;text-align:center;padding:20px;';
      emptyDiv.textContent = 'Очередь пуста';
      container.appendChild(emptyDiv);
      if (countEl) countEl.textContent = '0';
      return;
    }
    
    let totalCount = 0;
    
    // Отображаем играющий звук
    if (data.playing) {
      totalCount++;
      const item = document.createElement('div');
      item.className = 'sound-queue-item playing' + (data.playing.priority ? ' priority' : '');
      
      const nick = data.playing.priority ? 'Система' : (data.playing.nick || 'Бот');
      const cmd = data.playing.label || data.playing.filePath;
      const icon = data.playing.priority ? '⚡' : '▶';
      
      item.innerHTML = `
        <span class="queue-nick">${nick}</span>
        <span class="queue-cmd">${cmd}</span>
        <span class="queue-icon">${icon}</span>
      `;
      container.appendChild(item);
    }
    
    // Отображаем оставшуюся очередь
    if (data.queue && data.queue.length > 0) {
      totalCount += data.queue.length;
      data.queue.forEach((item, index) => {
        const div = document.createElement('div');
        div.className = 'sound-queue-item';
        
        const nick = item.nick || 'Бот';
        const cmd = item.label || item.filePath;
        
        div.innerHTML = `
          <span class="queue-nick">${nick}</span>
          <span class="queue-cmd">${cmd}</span>
          <span class="queue-icon">${index + 1}</span>
        `;
        container.appendChild(div);
      });
    }
    
    if (countEl) countEl.textContent = totalCount;
  }

  // ==========================================
  // РАЗДАЧА (GIVEAWAY)
  // ==========================================

  function initGiveaway(cfg) {
    const el = (id) => document.getElementById(id);
    // Триггеры (старый ключ GIVEAWAY_TRIGGER, новый GIVEAWAY_TRIGGERS)
    const triggers = cfg.GIVEAWAY_TRIGGERS || cfg.GIVEAWAY_TRIGGER || '+';
    if (el('gw-trigger')) el('gw-trigger').value = triggers;
    // Ручная длительность (старый ключ GIVEAWAY_DURATION_MS, новый GIVEAWAY_DURATION_MANUAL_MS)
    const manualDuration = cfg.GIVEAWAY_DURATION_MANUAL_MS || cfg.GIVEAWAY_DURATION_MS || 60000;
    if (el('gw-duration-manual')) el('gw-duration-manual').value = msToMin(manualDuration);
    if (el('giveaway-duration-manual-input')) el('giveaway-duration-manual-input').value = msToMin(manualDuration);
    // Авто длительность (новый ключ GIVEAWAY_DURATION_AUTO_MS)
    const autoDuration = cfg.GIVEAWAY_DURATION_AUTO_MS || 300000; // 5 минут по умолчанию
    if (el('gw-duration-auto')) el('gw-duration-auto').value = msToMin(autoDuration);
    // Пороги лайков для автораздачи (новый ключ GIVEAWAY_AUTO_THRESHOLDS)
    const thresholds = cfg.GIVEAWAY_AUTO_THRESHOLDS || '';
    if (el('gw-auto-thresholds')) el('gw-auto-thresholds').value = thresholds;
    // Приз ручной раздачи (старый ключ GIVEAWAY_PRIZE, новый GIVEAWAY_PRIZE_MANUAL)
    const manualPrize = cfg.GIVEAWAY_PRIZE_MANUAL || cfg.GIVEAWAY_PRIZE || 100;
    if (el('giveaway-prize-manual')) el('giveaway-prize-manual').value = manualPrize;
    if (el('giveaway-prize-manual-input')) el('giveaway-prize-manual-input').value = manualPrize;
    // Приз автораздачи (новый ключ GIVEAWAY_PRIZE_AUTO)
    const autoPrize = cfg.GIVEAWAY_PRIZE_AUTO || 50;
    if (el('giveaway-prize-auto')) el('giveaway-prize-auto').value = autoPrize;
    // Задержка между фрагментами автопоста
    const postGapSec = (cfg.POST_GAP_MS || 10000) / 1000;
    if (el('tm-post-gap')) el('tm-post-gap').value = postGapSec;
    // Остальные поля

    if (el('gw-multiplier')) el('gw-multiplier').value = cfg.LIKE_MULTIPLIER || 1;
    if (el('gw-sound-step')) el('gw-sound-step').value = cfg.LIKE_SOUND_STEP || 10;
    if (el('gw-sound-start')) el('gw-sound-start').value = cfg.GIVEAWAY_SOUND_FILE || '';
    if (el('gw-sound-end')) el('gw-sound-end').value = cfg.GIVEAWAY_END_SOUND_FILE || '';
    if (el('gw-sound-like')) el('gw-sound-like').value = cfg.LIKE_SOUND_FILE || '';
    if (el('gw-start-message')) el('gw-start-message').value = cfg.GIVEAWAY_START_MESSAGE || '🎉 РАЗДАЧА на {prize} {currency}! Пишите "{trigger}" в чат ({seconds} сек)!';
    if (el('gw-end-message')) el('gw-end-message').value = cfg.GIVEAWAY_END_MESSAGE || '🏁 Раздача завершена! Победитель определён.';
    window['_gwSound_giveaway_start'] = cfg.GIVEAWAY_SOUND_FILE || '';
    window['_gwSound_giveaway_end'] = cfg.GIVEAWAY_END_SOUND_FILE || '';
    window['_gwSound_like_sound'] = cfg.LIKE_SOUND_FILE || '';
  }

  function initWelcome(cfg) {
    const el = (id) => document.getElementById(id);
    console.log('[Welcome] Initializing with cfg.WELCOME_ENABLED:', cfg.WELCOME_ENABLED);
    if (el('welcome-enabled')) el('welcome-enabled').checked = cfg.WELCOME_ENABLED || false;
    if (el('welcome-message')) el('welcome-message').value = cfg.WELCOME_MESSAGE || 'Добро пожаловать, {name}! Рады тебя видеть! 🎉';
  }

  function saveGiveawaySettings() {
    const el = (id) => document.getElementById(id);
    const updates = {
      // Триггеры (сохраняем как строку через запятую)
      GIVEAWAY_TRIGGERS: el('gw-trigger') ? el('gw-trigger').value.trim() : '+',
      // Ручная длительность
      GIVEAWAY_DURATION_MANUAL_MS: (el('gw-duration-manual') ? Number(el('gw-duration-manual').value) : 0) * 60000,
      // Авто длительность
      GIVEAWAY_DURATION_AUTO_MS: (el('gw-duration-auto') ? Number(el('gw-duration-auto').value) : 0) * 60000,
      // Пороги лайков для автораздачи
      GIVEAWAY_AUTO_THRESHOLDS: el('gw-auto-thresholds') ? el('gw-auto-thresholds').value.trim() : '',
      // Призы
      GIVEAWAY_PRIZE_MANUAL: el('giveaway-prize-manual') ? Number(el('giveaway-prize-manual').value) : 100,
      GIVEAWAY_PRIZE_AUTO: el('giveaway-prize-auto') ? Number(el('giveaway-prize-auto').value) : 50,
      // Звуки
      GIVEAWAY_SOUND_FILE: el('gw-sound-start') ? el('gw-sound-start').value.trim() : '',
      GIVEAWAY_END_SOUND_FILE: el('gw-sound-end') ? el('gw-sound-end').value.trim() : '',
      // Остальные поля
      LIKE_MULTIPLIER: el('gw-multiplier') ? (Number(el('gw-multiplier').value) || 1) : 1,
      LIKE_SOUND_STEP: el('gw-sound-step') ? (Number(el('gw-sound-step').value) || 10) : 10
    };
    if (el('gw-start-message')) updates.GIVEAWAY_START_MESSAGE = el('gw-start-message').value.trim() || '🎉 РАЗДАЧА на {prize} {currency}! Пишите "{trigger}" в чат ({seconds} сек)!';
    if (el('gw-end-message')) updates.GIVEAWAY_END_MESSAGE = el('gw-end-message').value.trim() || '🏁 Раздача завершена! Победитель определён.';
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    showToast('Настройки раздачи сохранены');
    refreshCurrentTab();
  }

  function saveGiveawayMessages() {
    const el = (id) => document.getElementById(id);
    const startEl = el('gw-start-message');
    const endEl = el('gw-end-message');
    const updates = {
      GIVEAWAY_START_MESSAGE: (startEl ? startEl.value.trim() : '') || '🎉 РАЗДАЧА на {prize} {currency}! Пишите "{trigger}" в чат ({seconds} сек)!',
      GIVEAWAY_END_MESSAGE: (endEl ? endEl.value.trim() : '') || '🏁 Раздача завершена! Победитель определён.'
    };
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    })
      .then(r => r.json())
      .then(data => {
        if (data.ok) {
          if (startEl) startEl.value = updates.GIVEAWAY_START_MESSAGE;
          if (endEl) endEl.value = updates.GIVEAWAY_END_MESSAGE;
          showToast('Сообщения раздачи сохранены');
        } else {
          showToast('Ошибка: ' + (data.error || 'не удалось сохранить'), true);
        }
      })
      .catch(e => {
        console.error('saveGiveawayMessages error:', e);
        showToast('Ошибка сохранения сообщений', true);
      });
  }

  function saveGiveawaySounds() {
    const el = (id) => document.getElementById(id);
    const updates = {
      giveaway_start: el('gw-sound-start') ? el('gw-sound-start').value.trim() : '',
      giveaway_end: el('gw-sound-end') ? el('gw-sound-end').value.trim() : '',
      like_sound: el('gw-sound-like') ? el('gw-sound-like').value.trim() : ''
    };
    console.log('[UI] saveGiveawaySounds:', updates);
    
    fetch('/api/events/sounds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    showToast('Звуки раздачи сохранены');
    refreshCurrentTab();
  }

  function onGiveawaySoundSelect(input, displayId, eventKey) {
    const selectedPath = getSelectedFilePath(input);
    if (selectedPath) {
      document.getElementById(displayId).value = selectedPath;
      window['_gwSound_' + eventKey] = selectedPath;
    }
  }

  const giveawaySoundIds = {
    giveaway_start: 'gw-sound-start',
    giveaway_end: 'gw-sound-end',
    like_sound: 'gw-sound-like'
  };

  function clearGiveawaySound(eventKey) {
    window['_gwSound_' + eventKey] = '';
    const displayEl = document.getElementById(giveawaySoundIds[eventKey] || '');
    if (displayEl) displayEl.value = '';
  }

  function playGiveawaySound(eventKey) {
    console.log(`[UI] playGiveawaySound called with eventKey: ${eventKey}`);
    const soundInput = document.getElementById(giveawaySoundIds[eventKey] || '');
    console.log(`[UI] Sound input value: ${soundInput?.value || 'none'}`);
    
    fetch('/api/sound/play-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventKey })
    }).then(() => showToast('Звук воспроизведён'))
      .catch(() => showToast('Ошибка воспроизведения', true));
  }

  // ==========================================
  // КОНФИГУРАЦИЯ И ТАЙМЕРЫ
  // ==========================================

  function saveAllEconomySettings() {
    var currencyName = document.getElementById('currency-name-input').value.trim() || 'коины';
    var coinsPerMsg = Number(document.getElementById('coins-per-msg-input').value);
    if (isNaN(coinsPerMsg)) coinsPerMsg = 1;
    var soundPrice = Number(document.getElementById('sound-price-input').value);
    if (isNaN(soundPrice)) soundPrice = 10;
    var vipSoundPrice = Number(document.getElementById('vip-sound-price-input').value);
    if (isNaN(vipSoundPrice)) vipSoundPrice = 20;
    var modSoundPrice = Number(document.getElementById('mod-sound-price-input').value);
    if (isNaN(modSoundPrice)) modSoundPrice = 15;
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        CURRENCY_NAME: currencyName,
        COINS_PER_MESSAGE: coinsPerMsg,
        SOUND_PRICE: soundPrice,
        VIP_SOUND_PRICE: vipSoundPrice,
        MOD_SOUND_PRICE: modSoundPrice
      })
    });
    showToast('Настройки сохранены');
  }

  function applyWidgetSize() {
    var el1 = document.getElementById('likes-widget-width');
    var el2 = document.getElementById('likes-widget-height');
    var w = el1 ? Number(el1.value) : 350;
    var h = el2 ? Number(el2.value) : 110;
    if (!w || w < 100) w = 350;
    if (!h || h < 100) h = 110;
    
    // P0.4: URL строится от location.origin
    fetch(`${location.origin}/api/config`).then(r => r.json()).then(cfg => {
      var currentSources = (cfg && cfg.obsSources) || {};
      var allSources = Object.assign({}, currentSources, {
        WIDGET_LIKES: Object.assign({}, currentSources.WIDGET_LIKES || {}, {
          name: 'BotLikesWidget',
          width: w,
          height: h
        })
      });
      
      fetch(`${location.origin}/api/obs/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ OBS_SOURCES: allSources })
      }).then(() => {
        return fetch(`${location.origin}/api/obs/apply-sources`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ OBS_SOURCES: allSources })
        });
      });
    });
    showToast('Размер виджета лайков применён');
  }

  function applyChatSize() {
    var el1 = document.getElementById('chat-widget-width');
    var el2 = document.getElementById('chat-widget-height');
    var w = el1 ? Number(el1.value) : 800;
    var h = el2 ? Number(el2.value) : 600;
    if (!w || w < 100) w = 800;
    if (!h || h < 100) h = 600;
    
    // P0.4: URL строится от location.origin
    fetch(`${location.origin}/api/config`).then(r => r.json()).then(cfg => {
      var currentSources = (cfg && cfg.obsSources) || {};
      var allSources = Object.assign({}, currentSources, {
        WIDGET_CHAT: Object.assign({}, currentSources.WIDGET_CHAT || {}, {
          name: 'BotChatWidget',
          width: w,
          height: h
        })
      });
      
      fetch(`${location.origin}/api/obs/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ OBS_SOURCES: allSources })
      }).then(() => {
        return fetch(`${location.origin}/api/obs/apply-sources`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ OBS_SOURCES: allSources })
        });
      });
    });
    showToast('Размер виджета чата применён');
  }

  // ==========================================
  // ТАЙМЕРЫ
  // ==========================================

  function msToMin(ms) {
    if (!ms || ms === 0) return 0;
    const min = ms / 60000;
    return Number.isInteger(min) ? min : parseFloat(min.toFixed(2));
  }

  function initTimers(cfg) {
    const el = (id) => document.getElementById(id);
    if (el('tm-hide-sec')) el('tm-hide-sec').value = Math.round((cfg.CHAT_MESSAGE_HIDE_MS || 15000) / 1000);
    if (el('tm-cmd-cooldown')) el('tm-cmd-cooldown').value = (cfg.COMMAND_COOLDOWN_MS || 5000) / 1000;
    if (el('tm-like-check')) el('tm-like-check').value = (cfg.LIKE_CHECK_INTERVAL_MS || 15000) / 1000;
    if (el('tm-post-interval')) el('tm-post-interval').value = msToMin(cfg.POST_INTERVAL_MS || 180000);
    if (el('tm-inactivity')) el('tm-inactivity').value = msToMin(cfg.INACTIVITY_LIMIT_MS || 240000);
    
    // Загружаем ссылки автопостинга
    if (el('auto-post-text')) {
      const links = cfg.LINKS || [];
      el('auto-post-text').value = links.join(', ');
    }
  }

  function saveAllTimers() {
    const el = (id) => document.getElementById(id);
    const updates = {};
    // P0.4: не отправляем 0 при отсутствии поля
    const hideSec = el('tm-hide-sec');
    if (hideSec && Number(hideSec.value) > 0) updates.CHAT_MESSAGE_HIDE_MS = Number(hideSec.value) * 1000;
    const cmdCooldown = el('tm-cmd-cooldown');
    if (cmdCooldown && Number(cmdCooldown.value) > 0) updates.COMMAND_COOLDOWN_MS = Number(cmdCooldown.value) * 1000;
    const likeCheck = el('tm-like-check');
    if (likeCheck && Number(likeCheck.value) > 0) updates.LIKE_CHECK_INTERVAL_MS = Number(likeCheck.value) * 1000;
    const postInterval = el('tm-post-interval');
    if (postInterval && Number(postInterval.value) > 0) updates.POST_INTERVAL_MS = Number(postInterval.value) * 60000;
    const inactivity = el('tm-inactivity');
    if (inactivity && Number(inactivity.value) > 0) updates.INACTIVITY_LIMIT_MS = Number(inactivity.value) * 60000;
    
    if (Object.keys(updates).length === 0) {
      showToast('Нет изменений для сохранения');
      return;
    }
    
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    showToast('Таймеры сохранены');
    refreshCurrentTab();
  }

  function saveAutoPostLinks() {
    const el = (id) => document.getElementById(id);
    const linksText = el('auto-post-text')?.value || '';
    const links = linksText
      .split(/[,;]/)
      .map(l => l.trim())
      .filter(l => l.length > 0);
    
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ LINKS: links })
    });
    showToast('Ссылки автопостинга сохранены');
    refreshCurrentTab();
  }

  function saveAutoPostSettings() {
    const el = (id) => document.getElementById(id);
    const linksText = el('auto-post-text')?.value || '';
    const links = linksText
      .split(/[,;]/)
      .map(l => l.trim())
      .filter(l => l.length > 0);

    const updates = { LINKS: links };
    const postInterval = el('tm-post-interval');
    if (postInterval && Number(postInterval.value) > 0) {
      updates.POST_INTERVAL_MS = Number(postInterval.value) * 60000;
    }
    const inactivity = el('tm-inactivity');
    if (inactivity && Number(inactivity.value) > 0) {
      updates.INACTIVITY_LIMIT_MS = Number(inactivity.value) * 60000;
    }
    const postGap = el('tm-post-gap');
    if (postGap && Number(postGap.value) > 0) {
      updates.POST_GAP_MS = Number(postGap.value) * 1000;
    }

    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    showToast('Настройки автопоста сохранены');
    refreshCurrentTab();
  }

  // ==========================================
  // СИМУЛЯЦИЯ
  // ==========================================

  function simMsg() {
    fetch('/api/simulate/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        author: document.getElementById('sim-author').value,
        text: document.getElementById('sim-text').value
      })
    });
    showToast('Сообщение отправлено');
  }

  async function simLikes() {
    try {
      const res = await fetch('/api/simulate/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.error || 'Симуляция лайков недоступна', true);
        return;
      }
      if (data.likes != null) {
        currentLikes = data.likes;
        const badge = document.getElementById('st-likes');
        if (badge) badge.textContent = `Лайки: ${currentLikes}`;
      }
      showToast('Симуляция +10 лайков');
    } catch (e) {
      showToast('Ошибка симуляции лайков', true);
    }
  }

  // ==========================================
  // РАЗДАЧА (GIVEAWAY CONTROL)
  // ==========================================

  function startGiveawayManual() {
    const prizeEl = document.getElementById('giveaway-prize-manual');
    const durationEl = document.getElementById('gw-duration-manual');
    const prize = prizeEl ? Number(prizeEl.value) : 100;
    const durationMinutes = durationEl ? Number(durationEl.value) : 10;
    if (!prize || prize <= 0) {
      showToast('Введите количество баллов для раздачи', true);
      return;
    }
    if (!durationMinutes || durationMinutes <= 0) {
      showToast('Введите длительность раздачи (минуты)', true);
      return;
    }
    // Локальное обновление статуса
    const giveawayStatus = document.getElementById('giveaway-status');
    if (giveawayStatus) {
      giveawayStatus.textContent = '🎉 Раздача активна';
      giveawayStatus.style.color = '#22c55e';
    }
    fetch('/api/giveaway/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prize, durationMs: durationMinutes * 60000 })
    });
    showToast('Раздача запущена!');
  }

  function stopGiveaway() {
    // Локальное обновление статуса
    const giveawayStatus = document.getElementById('giveaway-status');
    if (giveawayStatus) {
      giveawayStatus.textContent = '📭 Раздача неактивна';
      giveawayStatus.style.color = '#94a3b8';
    }
    fetch('/api/giveaway/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    showToast('Раздача остановлена');
  }

  // ==========================================
  // ПОЛЬЗОВАТЕЛИ
  // ==========================================

  function escapeUserHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeUserJs(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r?\n/g, ' ');
  }

  function renderCurrencyUsers() {
    const container = document.getElementById('users-list');
    if (!container) return;

    const users = Object.values(allUsers || {});
    const filtered = users.filter(u => {
      if (currentFilter === 'test') return u.isTestUser === true;
      if (currentFilter === 'real') return u.isTestUser !== true;
      return true;
    });

    const countAll = document.getElementById('count-all');
    const countTest = document.getElementById('count-test');
    const countReal = document.getElementById('count-real');
    if (countAll) countAll.textContent = users.length;
    if (countTest) countTest.textContent = users.filter(u => u.isTestUser === true).length;
    if (countReal) countReal.textContent = users.filter(u => u.isTestUser !== true).length;

    const noUsers = document.getElementById('no-users');
    if (noUsers) noUsers.style.display = 'none';

    if (filtered.length === 0) {
      container.innerHTML = '<p style="color:#94a3b8; text-align:center; padding:20px;">' +
        (users.length === 0 ? 'Нет пользователей' : 'Нет пользователей в выбранном фильтре') + '</p>';
      return;
    }

    // Сортируем по балансу (убывание)
    const sorted = filtered.sort((a, b) => (b.coins || 0) - (a.coins || 0));

    let html = '';
    sorted.forEach(u => {
      const name = u.name || u.id || 'Неизвестный';
      const nameEsc = escapeUserJs(name);
      const idEsc = escapeUserJs(u.id || '');
      const rawId = u.id || '';
      const coins = Number(u.coins) || 0;

      const roles = [];
      if (u.isOwner) roles.push('<span class="role-badge role-owner">Автор</span>');
      if (u.isMod) roles.push('<span class="role-badge role-mod">Мод</span>');
      if (u.isVip) roles.push('<span class="role-badge role-vip">VIP</span>');
      if (u.isTestUser) roles.push('<span class="role-badge" style="background:#f59e0b;">Тест</span>');

      html += '<div class="currency-user-item" style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 12px; border-bottom:1px solid #1e293b;">' +
        '<div style="flex:1; min-width:0;">' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<span style="font-weight:600; color:#f1f5f9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:220px;">' + escapeUserHtml(name) + '</span>' +
            roles.join(' ') +
          '</div>' +
          '<div style="color:#64748b; font-size:12px; margin-top:2px;">ID: ' + escapeUserHtml(rawId || '—') + ' · сообщений: ' + (u.messages || 0) + '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap; justify-content:flex-end;">' +
          '<button class="sec sm" onclick="adjustCoins(\'' + idEsc + '\',\'' + nameEsc + '\',-10)" title="−10" style="padding:2px 7px; font-size:14px;">−</button>' +
          '<span style="min-width:52px; text-align:center; font-weight:700; color:#38bdf8;">' + coins + '</span>' +
          '<button class="sec sm" onclick="adjustCoins(\'' + idEsc + '\',\'' + nameEsc + '\',10)" title="+10" style="padding:2px 7px; font-size:14px;">+</button>' +
          '<button class="sec sm" onclick="setCoins(\'' + idEsc + '\',\'' + nameEsc + '\', prompt(\'Новое кол-во баллов:\',\'' + coins + '\'))" title="Задать баллы">✎</button>' +
          '<button class="sec sm" onclick="setRole(\'' + idEsc + '\',\'' + nameEsc + '\')" title="Роли">🛡</button>' +
          '<button class="danger sm" onclick="deleteUser(\'' + idEsc + '\',\'' + nameEsc + '\')" title="Удалить">🗑</button>' +
        '</div>' +
      '</div>';
    });

    container.innerHTML = html;
  }

  function adjustCoins(userId, name, amount) {
    fetch('/api/users/adjust-coins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: userId, name: name, amount: amount })
    }).then(function(r) {
      return r.json().catch(function() { return null; });
    }).then(function(data) {
      if (data && data.users) allUsers = data.users;
      showToast((amount > 0 ? '+' : '') + amount + ' баллов');
      renderCurrencyUsers();
    }).catch(function() {
      showToast('Ошибка', true);
    });
  }

  function filterUsers(filter, btn) {
    currentFilter = filter;
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    renderUsers();
  }

  // Основной рендер списка пользователей (вкладка «Валюты»)
  function renderUsers() {
    renderCurrencyUsers();
  }

  function setCoins(userId, name, coins) {
    if (coins === null || coins === '') return;
    fetch('/api/users/set-coins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: userId, name: name, coins: Number(coins) })
    });
    showToast('Баллы обновлены');
    refreshCurrentTab();
  }

  function setRole(userId, name) {
    var roles = prompt('Роли (через запятую: mod,owner,vip):', '');
    if (!roles) return;
    var parts = roles.split(',').map(function(r) { return r.trim().toLowerCase(); });
    fetch('/api/users/set-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: userId, name: name,
        isMod: parts.indexOf('mod') >= 0,
        isOwner: parts.indexOf('owner') >= 0,
        isVip: parts.indexOf('vip') >= 0
      })
    });
    showToast('Роли обновлены');
    refreshCurrentTab();
  }

  function deleteUser(userId, name) {
    fetch('/api/users/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: userId })
    }).then(function() {
      return fetch('/api/users');
    }).then(function(r) {
      return r.json();
    }).then(function(data) {
      allUsers = data.users || {};
      renderUsers();
      showToast('Пользователь удалён');
    }).catch(function(e) {
      console.error('Ошибка при удалении:', e);
      showToast('Ошибка при удалении');
    });
  }

  function renderSoundCommands(cmds) {
    console.log('[renderSoundCommands] cmds:', JSON.stringify(cmds));
    var list = document.getElementById('sound-commands-list');
    if (!list) { console.error('[renderSoundCommands] list not found'); return; }
    list.innerHTML = '';
    var keys = Object.keys(cmds);
    console.log('[renderSoundCommands] keys:', keys);
    for (var i = 0; i < keys.length; i++) {
      var cmd = keys[i];
      var file = cmds[cmd];
      var div = document.createElement('div');
      div.className = 'cmd-item';
      var safeCmd = cmd.replace(/'/g, "\\'");
      var safeFile = escapeSoundUi(file);
      div.innerHTML = '<input value="' + escapeSoundUi(cmd) + '" readonly style="width:100px;" />' +
        '<input value="' + safeFile + '" readonly title="' + safeFile + '" style="flex:1;min-width:0;font-size:12px;color:#aaa;" />' +
        '<button class="success sm" onclick="playSoundCommand(\'' + safeCmd + '\')" title="Воспроизвести">▶</button>' +
        '<button class="danger sm" onclick="deleteSoundCommand(\'' + safeCmd + '\')" title="Удалить">🗑</button>';
      list.appendChild(div);
    }
  }

  function renderTextCommands(cmds) {
    var list = document.getElementById('text-commands-list');
    if (!list) return;
    list.innerHTML = '';
    var keys = Object.keys(cmds);
    for (var i = 0; i < keys.length; i++) {
      var cmd = keys[i];
      var text = cmds[cmd];
      var div = document.createElement('div');
      div.className = 'cmd-item';
      div.innerHTML = '<input value="' + cmd + '" readonly style="width:100px;" />' +
        '<input value="' + text + '" readonly style="flex:1;font-size:12px;color:#888;" />' +
        '<button class="danger sm" onclick="deleteTextCommand(\'' + cmd.replace(/'/g,"\\'") + '\')" title="Удалить">🗑</button>';
      list.appendChild(div);
    }
  }

  async function addSoundCommand() {
    const cmd = document.getElementById('new-sound-cmd').value.trim();
    const file = document.getElementById('new-sound-file').value.trim();
    if (!cmd || !file) return showToast('Заполните оба поля', true);
    await fetch('/api/commands/sound/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd, file })
    });
    document.getElementById('new-sound-cmd').value = '';
    document.getElementById('new-sound-file').value = '';
    showToast('Команда добавлена');
    refreshCurrentTab();
  }

  async function deleteSoundCommand(cmd) {
    await fetch('/api/commands/sound/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd })
    });
    showToast('Команда удалена');
    refreshCurrentTab();
  }

  // Воспроизведение звука команды
  async function playSoundCommand(cmd) {
    try {
      await fetch('/api/sound/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd })
      });
      showToast('Звук воспроизведён');
    } catch (e) {
      showToast('Ошибка воспроизведения', true);
    }
  }

  // Обработка выбора файла через обозреватель
  function onSoundFileSelect(input) {
    const selectedPath = getSelectedFilePath(input);
    if (selectedPath) {
      document.getElementById('new-sound-file').value = selectedPath;
    }
  }

  async function addTextCommand() {
    const cmd = document.getElementById('new-text-cmd').value.trim();
    const text = document.getElementById('new-text-response').value.trim();
    if (!cmd || !text) return showToast('Заполните оба поля', true);
    await fetch('/api/commands/text/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd, text })
    });
    document.getElementById('new-text-cmd').value = '';
    document.getElementById('new-text-response').value = '';
    showToast('Команда добавлена');
    refreshCurrentTab();
  }

  async function deleteTextCommand(cmd) {
    await fetch('/api/commands/text/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd })
    });
    showToast('Команда удалена');
    refreshCurrentTab();
  }

  // ==========================================
  // VIP ЗВУКОВЫЕ КОМАНДЫ
  // ==========================================

  async function addVipSoundCommand() {
    const cmd = document.getElementById('new-vip-sound-cmd').value.trim();
    const file = document.getElementById('new-vip-sound-file').value.trim();
    if (!cmd || !file) return showToast('Заполните оба поля', true);
    await fetch('/api/commands/vip-sound/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd, file })
    });
    document.getElementById('new-vip-sound-cmd').value = '';
    document.getElementById('new-vip-sound-file').value = '';
    showToast('VIP-команда добавлена');
    refreshCurrentTab();
  }

  async function deleteVipSoundCommand(cmd) {
    await fetch('/api/commands/vip-sound/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd })
    });
    showToast('VIP-команда удалена');
    refreshCurrentTab();
  }

  async function playVipSoundCommand(cmd) {
    try {
      await fetch('/api/sound/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd, vip: true })
      });
      showToast('Звук воспроизведён');
    } catch (e) {
      showToast('Ошибка воспроизведения', true);
    }
  }

  function onVipSoundFileSelect(input) {
    const selectedPath = getSelectedFilePath(input);
    if (selectedPath) {
      document.getElementById('new-vip-sound-file').value = selectedPath;
    }
  }

  function renderVipSoundCommands(cmds) {
    var list = document.getElementById('vip-sound-commands-list');
    if (!list) return;
    list.innerHTML = '';
    var keys = Object.keys(cmds);
    for (var i = 0; i < keys.length; i++) {
      var cmd = keys[i];
      var file = cmds[cmd];
      var div = document.createElement('div');
      div.className = 'cmd-item';
      var safeCmd = cmd.replace(/'/g, "\\'");
      var safeFile = escapeSoundUi(file);
      div.innerHTML = '<input value="' + escapeSoundUi(cmd) + '" readonly style="width:100px;" />' +
        '<input value="' + safeFile + '" readonly title="' + safeFile + '" style="flex:1;min-width:0;font-size:12px;color:#aaa;" />' +
        '<button class="success sm" onclick="playVipSoundCommand(\'' + safeCmd + '\')" title="Воспроизвести">▶</button>' +
        '<button class="danger sm" onclick="deleteVipSoundCommand(\'' + safeCmd + '\')" title="Удалить">🗑</button>';
      list.appendChild(div);
    }
  }

  // ==========================================
  // MOD ЗВУКОВЫЕ КОМАНДЫ
  // ==========================================

  async function addModSoundCommand() {
    const cmd = document.getElementById('new-mod-sound-cmd').value.trim();
    const file = document.getElementById('new-mod-sound-file').value.trim();
    if (!cmd || !file) return showToast('Заполните оба поля', true);
    await fetch('/api/commands/mod-sound/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd, file })
    });
    document.getElementById('new-mod-sound-cmd').value = '';
    document.getElementById('new-mod-sound-file').value = '';
    showToast('Мод-команда добавлена');
    refreshCurrentTab();
  }

  async function deleteModSoundCommand(cmd) {
    await fetch('/api/commands/mod-sound/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd })
    });
    showToast('Мод-команда удалена');
    refreshCurrentTab();
  }

  async function playModSoundCommand(cmd) {
    try {
      await fetch('/api/sound/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd, mod: true })
      });
      showToast('Звук воспроизведён');
    } catch (e) {
      showToast('Ошибка воспроизведения', true);
    }
  }

  function onModSoundFileSelect(input) {
    const selectedPath = getSelectedFilePath(input);
    if (selectedPath) {
      document.getElementById('new-mod-sound-file').value = selectedPath;
    }
  }

  function renderModSoundCommands(cmds) {
    var list = document.getElementById('mod-sound-commands-list');
    if (!list) return;
    list.innerHTML = '';
    var keys = Object.keys(cmds);
    for (var i = 0; i < keys.length; i++) {
      var cmd = keys[i];
      var file = cmds[cmd];
      var div = document.createElement('div');
      div.className = 'cmd-item';
      var safeCmd = cmd.replace(/'/g, "\\'");
      var safeFile = escapeSoundUi(file);
      div.innerHTML = '<input value="' + escapeSoundUi(cmd) + '" readonly style="width:100px;" />' +
        '<input value="' + safeFile + '" readonly title="' + safeFile + '" style="flex:1;min-width:0;font-size:12px;color:#aaa;" />' +
        '<button class="success sm" onclick="playModSoundCommand(\'' + safeCmd + '\')" title="Воспроизвести">▶</button>' +
        '<button class="danger sm" onclick="deleteModSoundCommand(\'' + safeCmd + '\')" title="Удалить">🗑</button>';
      list.appendChild(div);
    }
  }

  // ==========================================
  // СТИЛИ ВИДЖЕТА (LOAD/APPLY)
  // ==========================================

  async function loadStyles() {
    // Защита от дублирования вызовов
    if (loadStyles._pending) {
      console.log('loadStyles: уже выполняется, пропускаем');
      return;
    }
    loadStyles._pending = true;
    
    const select = document.getElementById('style-select');
    const hint = document.getElementById('style-hint');
    
    if (!select) {
      console.warn('loadStyles: style-select не найден');
      loadStyles._pending = false;
      return;
    }

    try {
      const res = await fetch('/api/likes/styles');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const allStyles = Array.isArray(data.styles) ? data.styles : [];
      
      if (!allStyles || allStyles.length === 0) {
        hint.textContent = 'Стили не найдены';
        return;
      }

      // Очищаем и заполняем select — новые 3D-стили и старые classic-стили
      select.innerHTML = '<option value="">— Выберите стиль —</option>';
      
      // Новые 3D-стили (без суффиксов _classic/_minimal)
      const newStyles = Array.isArray(data.newStyles)
        ? data.newStyles
        : allStyles.filter(s => s && !s.endsWith('_classic') && !s.endsWith('_minimal'));
      // Старые стили: показываем только _classic, _minimal включается галочкой
      const oldStyles = Array.isArray(data.oldStyles) ? data.oldStyles : allStyles;
      const classicStyles = oldStyles.filter(s => s && s.endsWith('_classic'));
      
      if (newStyles.length > 0) {
        const newGroup = document.createElement('optgroup');
        newGroup.label = '-----new-----';
        newStyles.forEach(style => {
          const opt = document.createElement('option');
          opt.value = style;
          opt.textContent = style.replace(/_/g, ' ');
          newGroup.appendChild(opt);
        });
        select.appendChild(newGroup);
      }

      if (classicStyles.length > 0) {
        const classicGroup = document.createElement('optgroup');
        classicGroup.label = '-------old-----';
        classicStyles.forEach(style => {
          const opt = document.createElement('option');
          opt.value = style;
          opt.textContent = style.replace(/_/g, ' ').replace(' classic', '');
          classicGroup.appendChild(opt);
        });
        select.appendChild(classicGroup);
      }
      
      // Восстанавливаем выбранный стиль
      // currentStyle может быть "gothic_minimal" — ищем "gothic_classic" в dropdown
      if (currentStyle) {
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
        const directOption = [...select.options].find(o => o.value === currentStyle);
        let valueToSelect = directOption ? currentStyle : null;
        if (!valueToSelect) {
          const slug = currentStyle.replace(/_(classic|minimal)$/, '');
          const classicOption = [...select.options].find(o => o.value === slug + '_classic');
          if (classicOption) valueToSelect = slug + '_classic';
        }
        if (valueToSelect) {
          // Устанавливаем value без триггерки события change
          nativeInputValueSetter.call(select, valueToSelect);
          // Не вызываем событие change — это автоматическое восстановление
          console.log('loadStyles: восстановлен стиль', valueToSelect, 'minimal=' + isMinimal);
        }
      }
      
      hint.textContent = `Всего стилей: ${allStyles.length}`;
      console.log('loadStyles: загружено', allStyles.length, 'стилей (новых:', newStyles.length + ')');
    } catch (e) {
      console.error('loadStyles error:', e);
      if (hint) hint.textContent = 'Ошибка загрузки: ' + e.message;
    } finally {
      loadStyles._pending = false;
    }
  }
  loadStyles._pending = false;

  // Загрузка списка тем чата
  async function loadChatThemes() {
    const select = document.getElementById('chat-theme-select');
    const hint = document.getElementById('chat-theme-hint');
    
    if (!select) {
      console.warn('loadChatThemes: chat-theme-select не найден');
      return;
    }

    try {
      const res = await fetch('/api/chat/themes');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      
      if (!data.themes || !Array.isArray(data.themes) || data.themes.length === 0) {
        hint.textContent = 'Темы не найдены';
        return;
      }

      // Очищаем и заполняем select
      select.innerHTML = '<option value="">— Выберите тему —</option>';
      
      data.themes.forEach(theme => {
        const opt = document.createElement('option');
        opt.value = theme;
        opt.textContent = theme.replace(/_/g, ' ').replace(' default', '').toUpperCase();
        select.appendChild(opt);
      });
      
      // Восстанавливаем выбранную тему
      if (currentChatTheme) {
        const option = [...select.options].find(o => o.value === currentChatTheme);
        if (option) {
          const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
          nativeInputValueSetter.call(select, currentChatTheme);
          console.log('loadChatThemes: восстановлена тема', currentChatTheme);
        }
      }
      
      // Автоматически применяем тему при выборе в списке
      if (!select.dataset.listenerAttached) {
        select.dataset.listenerAttached = 'true';
        select.addEventListener('change', () => {
          if (select.value) applyChatTheme();
        });
      }
      
      hint.textContent = `Всего тем: ${data.themes.length}`;
      console.log('loadChatThemes: загружено', data.themes.length, 'тем');
    } catch (e) {
      console.error('loadChatThemes error:', e);
      if (hint) hint.textContent = 'Ошибка загрузки: ' + e.message;
    }
  }

  // Применить выбранную тему чата
  async function applyChatTheme() {
    const select = document.getElementById('chat-theme-select');
    if (!select || !select.value) {
      alert('Выберите тему чата');
      return;
    }
    
    try {
      const res = await fetch('/api/chat/theme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: select.value })
      });
      
      const data = await res.json();
      if (data.ok) {
        currentChatTheme = select.value;
        
        const nameEl = document.getElementById('current-chat-theme-name');
        if (nameEl) nameEl.textContent = select.value.replace(/_/g, ' ');
        
        // Обновляем предпросмотр чата
        const chatPreview = document.getElementById('chat-preview');
        if (chatPreview) {
          chatPreview.src = `${location.origin}/chat?preview=1&theme=${currentChatTheme}&t=${Date.now()}`;
        }
        
        showToast('Тема чата применена');
        console.log('Тема чата применена:', currentChatTheme);
      } else {
        showToast('Ошибка применения темы: ' + (data.error || 'неизвестная ошибка'), true);
      }
    } catch (e) {
      console.error('applyChatTheme error:', e);
      showToast('Ошибка сети: ' + e.message, true);
    }
  }
  window.applyChatTheme = applyChatTheme;

  // Обёртка для HTML onchange — вызывается из dashboard.html
  function applyWidgetStyle() {
    const select = document.getElementById('style-select');
    if (select && select.value) {
      applyStyle(select.value);
    }
  }

  async function applyStyle(style) {
    try {
      const res = await fetch('/api/likes/style', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ style })
      });
      const data = await res.json();
      if (data.ok) {
        currentStyle = style;
        isMinimal = style.includes('_minimal');
        
        updateMinimalToggleState();
        
        const nameEl = document.getElementById('current-style-name');
        if (nameEl) nameEl.textContent = style.replace(/_/g, ' ');
        
        const preview = document.getElementById('likes-preview');
        if (preview) preview.src = `${location.origin}/likes?preview=1&t=${Date.now()}`;
        
        // Показываем toast только если это не повторный вызов (защита от дубликатов)
        if (!applyStyle._lastCalled || Date.now() - applyStyle._lastCalled > 2000) {
          showToast('Стиль применён');
          applyStyle._lastCalled = Date.now();
        }
      } else {
        showToast('Ошибка: ' + (data.error || 'Неизвестная ошибка'), true);
      }
    } catch (e) {
      console.error('applyStyle error:', e);
      showToast('Ошибка применения стиля', true);
    }
  }
  applyStyle._lastCalled = 0;

  async function toggleMinimalMode(checked) {
    if (!currentStyle) return;
    if (is3DStyle(currentStyle)) {
      updateMinimalToggleState();
      return;
    }
    
    // Определяем slug текущего стиля
    const slug = currentStyle.replace(/_(classic|minimal)$/, '');
    const newStyle = checked ? `${slug}_minimal` : `${slug}_classic`;
    
    if (newStyle !== currentStyle) {
      await applyStyle(newStyle);
    }
  }

  // Обработчик выбора стиля — с проверкой готовности DOM
  function setupStyleSelect() {
    const styleSelect = document.getElementById('style-select');
    if (styleSelect) {
      if (!styleSelect.dataset.listenerAttached) {
        styleSelect.dataset.listenerAttached = 'true';
        styleSelect.addEventListener('change', (e) => {
          // Проверяем: если select уже содержал опции до выбора — это ручной выбор
          // Если это восстановление из loadStyles — не показываем toast
          if (e.target.value) {
            applyStyle(e.target.value);
          }
        });
      }
      console.log('setupStyleSelect: обработчик добавлен');
    } else {
      console.warn('setupStyleSelect: style-select не найден, повтор через 500мс');
      // Защита от бесконечной рекурсии — максимум 10 попыток (5 секунд)
      if (!setupStyleSelect._attempts) {
        setupStyleSelect._attempts = 0;
      }
      setupStyleSelect._attempts++;
      if (setupStyleSelect._attempts < 10) {
        setTimeout(setupStyleSelect, 500);
      } else {
        console.error('setupStyleSelect: не удалось найти style-select после 10 попыток');
      }
    }
  }
  setupStyleSelect();

  // Fallback: загрузить стили через 2 сек если SSE не сработало
  setTimeout(() => {
    const styleSelect = document.getElementById('style-select');
    if (styleSelect && styleSelect.options.length <= 1) {
      console.log('loadStyles fallback: SSE не сработало, загружаю стили');
      loadStyles();
    }
  }, 2000);

  // ==========================================
  // HEARTBEAT
  // ==========================================

  var heartbeatFailedCount = 0;
  var maxHeartbeatFailures = 30;
  // URL сервера: при открытии с HTTP — текущий origin, из пакета NW.js — localhost
  var serverUrl = (location.protocol === 'http:' || location.protocol === 'https:')
    ? location.origin
    : 'http://localhost:3456';
  
  function sendHeartbeat() {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', serverUrl + '/api/heartbeat', true);
    xhr.onload = function() {
      heartbeatFailedCount = 0;
    };
    xhr.onerror = function() {
      heartbeatFailedCount++;
      if (heartbeatFailedCount <= 3 || heartbeatFailedCount % 10 === 0) {
        console.error('[HEARTBEAT] failed (' + heartbeatFailedCount + ') - cannot reach server');
      }
    };
    xhr.ontimeout = function() {
      // silently ignore timeouts
    };
    xhr.timeout = 5000;
    try {
      xhr.send();
    } catch(e) {
      console.error('[HEARTBEAT] exception:', e);
    }
  }

  sendHeartbeat();
  setInterval(sendHeartbeat, 3000);

  // P0.4: Убран beforeunload → /api/shutdown (не блокирует закрытие окна)

  // Функция закрытия окна
  function closeWindow() {
    if (typeof window.nw !== 'undefined' && window.nw.Window) {
      window.nw.Window.get().close(true);
      return;
    }
    try { process.exit(0); } catch(e) {}
  }

  // ==========================================
  // АВТООБНОВЛЕНИЕ ИЗ GIT
  // ==========================================

  async function checkForUpdates() {
    const badge = document.getElementById('st-update');
    if (!badge) return;
    
    badge.textContent = '🔄 Проверка...';
    badge.style.color = '#f0a500';
    
    try {
      const res = await fetch('/api/update/check');
      const data = await res.json();
      
      if (data.disabled) {
        badge.textContent = 'ℹ️ Обновление отключено';
        badge.style.color = '#94a3b8';
        showToast(data.message || 'Автообновление отключено', false);
        return;
      }

      if (data.error) {
        badge.textContent = '❌ Ошибка проверки';
        badge.style.color = '#ef4444';
        showToast('Ошибка проверки обновлений: ' + data.error, true);
        return;
      }

      if (data.hasUpdate) {
        badge.textContent = `🔄 ${data.message.substring(0, 20)}...`;
        badge.style.color = '#4ade80';
        
        // Показываем toast и кнопку обновления
        showToast('Доступно обновление!', false);
        
        // Добавляем кнопку "Обновить"
        if (!document.getElementById('btn-update')) {
          const btn = document.createElement('button');
          btn.id = 'btn-update';
          btn.className = 'btn success';
          btn.textContent = '🔄 Обновить';
          btn.onclick = applyUpdate;
          const container = document.querySelector('.header-right');
          if (container) container.insertBefore(btn, container.firstChild);
        }
      } else {
        badge.textContent = '✅ Обновлений нет';
        badge.style.color = '#4ade80';
        showToast('Обновлений нет', false);
      }
    } catch (e) {
      badge.textContent = '❌ Ошибка';
      badge.style.color = '#ef4444';
      showToast('Ошибка проверки обновлений', true);
    }
  }
  window.checkForUpdates = checkForUpdates;

  async function applyUpdate() {
    const btn = document.getElementById('btn-update');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⬇️ Обновление...';
    }
    
    try {
      const res = await fetch('/api/update/apply', { method: 'POST' });
      const data = await res.json();
      
      if (data.success) {
        addLog('Обновление применено!', 'success');
        
        // Удаляем кнопку обновления
        if (btn) btn.remove();
        
        // Обновляем бейдж
        const badge = document.getElementById('st-update');
        if (badge) {
          badge.textContent = '✅ Обновлено';
          badge.style.color = '#4ade80';
        }
        
        // Если требуется перезапуск — перезапускаем приложение автоматически
        if (data.requiresRestart) {
          showToast('Обновление применено! Приложение перезапускается...', false);
          setTimeout(() => restartApp(), 800);
        }
      } else if (data.disabled) {
        showToast(data.message || 'Автообновление отключено', false);
        const badge = document.getElementById('st-update');
        if (badge) {
          badge.textContent = 'ℹ️ Обновление отключено';
          badge.style.color = '#94a3b8';
        }
        if (btn) btn.remove();
      } else {
        showToast('Ошибка: ' + data.message, true);
        if (btn) {
          btn.disabled = false;
          btn.textContent = '🔄 Обновить';
        }
      }
    } catch (e) {
      showToast('Ошибка обновления: ' + e.message, true);
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🔄 Обновить';
      }
    }
  }
  window.applyUpdate = applyUpdate;

  // ==========================================
  // TWITCH OAUTH
  // ==========================================

  function updateTwitchStatus(cfg) {
    console.log('[updateTwitchStatus] cfg.TWITCH_OAUTH:', cfg.TWITCH_OAUTH ? 'yes' : 'no', 'cfg.TWITCH_CHANNEL:', cfg.TWITCH_CHANNEL || 'none');
    const statusEl = document.getElementById('status-twitch');
    const btnAuth = document.getElementById('btn-start-twitch-oauth');
    const btnRevoke = document.getElementById('btn-revoke-twitch');
    const nameEl = document.getElementById('name-twitch');
    const avatarEl = document.getElementById('avatar-twitch');
    console.log('[updateTwitchStatus] elements:', { statusEl: !!statusEl, btnAuth: !!btnAuth, btnRevoke: !!btnRevoke, nameEl: !!nameEl, avatarEl: !!avatarEl });
    
    if (!statusEl) return;
    
    const hasToken = cfg.TWITCH_OAUTH && cfg.TWITCH_OAUTH.length > 10;
    
    if (hasToken) {
      statusEl.textContent = '✅';
      statusEl.title = 'Авторизован';
      statusEl.style.color = '#4ade80';
      
      // Скрываем кнопку авторизации
      if (btnAuth) btnAuth.style.display = 'none';
      // Показываем кнопку отключения
      if (btnRevoke) btnRevoke.style.display = '';
      
      // Показываем канал если известен
      if (cfg.TWITCH_CHANNEL) {
        if (nameEl) {
          nameEl.textContent = cfg.TWITCH_CHANNEL;
          nameEl.style.display = '';
        }
      } else {
        // Логин не сохранён — определяем автоматически
        resolveTwitchChannel();
      }

      // Сначала показываем сохранённый аватар (если есть)
      if (avatarEl && cfg.TWITCH_CHANNEL_AVATAR) {
        avatarEl.src = cfg.TWITCH_CHANNEL_AVATAR;
        avatarEl.style.display = 'block';
      }
      
      // Загружаем аватарку и канал всегда когда есть токен
      fetch('/api/twitch/channel-avatar')
        .then(r => r.json())
        .then(data => {
          if (data.ok && avatarEl && data.avatarUrl) {
            avatarEl.src = data.avatarUrl;
            avatarEl.style.display = 'block';
          }
          // Если канал не был установлен, подтягиваем из API
          if (data.ok && data.login) {
            if (nameEl) {
              nameEl.textContent = data.login;
              nameEl.style.display = '';
            }
          }
        })
        .catch(e => console.error('Ошибка загрузки аватарки Twitch:', e));
    } else {
      statusEl.textContent = 'Не авторизован';
      statusEl.title = '';
      statusEl.style.color = '#555';
      
      // Показываем кнопку авторизации
      if (btnAuth) btnAuth.style.display = '';
      // Скрываем кнопку отключения
      if (btnRevoke) btnRevoke.style.display = 'none';
      
      if (nameEl) nameEl.style.display = 'none';
      if (avatarEl) avatarEl.style.display = 'none';
    }
  }

  async function resolveTwitchChannel() {
    try {
      const res = await fetch('/api/twitch/channel-name');
      const data = await res.json();
      
      if (!data.ok) {
        showToast('Ошибка: ' + data.error, true);
        return;
      }
      
      const nameEl = document.getElementById('name-twitch');
      if (nameEl) {
        nameEl.textContent = data.channel;
        nameEl.style.display = '';
      }
      showToast('✅ Канал определён: ' + data.channel, false);
    } catch (e) {
      showToast('Ошибка: ' + e.message, true);
    }
  }

  async function startTwitchOAuth() {
    try {
      const res = await fetch('/api/twitch/oauth');
      const data = await res.json();
      
      if (!data.ok || !data.authUrl) {
        showToast('Ошибка: ' + (data.error || 'Не настроен Client ID или Client Secret'), true);
        return;
      }

      // Показываем статус ожидания
      const statusEl = document.getElementById('status-twitch');
      statusEl.textContent = '⏳ Ожидание авторизации...';
      statusEl.style.color = '#f0a500';
      
      showToast('Открываю Twitch авторизацию...', false);

      // Открываем OAuth URL в системном браузере
      await fetch('/api/youtube/open-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: data.authUrl })
      });

      // Проверяем статус
      const checkStatus = setInterval(async () => {
        try {
          const configRes = await fetch('/api/config');
          const configData = await configRes.json();
          const hasToken = configData.config.TWITCH_OAUTH;
          
          if (hasToken && hasToken.length > 10) {
            clearInterval(checkStatus);
            showToast('Twitch авторизован!', false);
            
            // Обновляем статус через функцию
            updateTwitchStatus(configData.config);
            
            // Автоматически определяем канал
            resolveTwitchChannel();
          }
        } catch (e) {}
      }, 2000);

      setTimeout(() => clearInterval(checkStatus), 300000);

    } catch (e) {
      showToast('Ошибка: ' + e.message, true);
      const statusEl = document.getElementById('status-twitch');
      if (statusEl) {
        statusEl.textContent = 'Не авторизован';
        statusEl.style.color = '#555';
      }
    }
  }

  async function revokeTwitch() {
    if (!confirm('Отключить Twitch?')) return;
    try {
      await fetch('/api/twitch/revoke', { method: 'POST' });
      showToast('Twitch отключён', false);
      
      // Сбрасываем статус
      const statusEl = document.getElementById('status-twitch');
      statusEl.textContent = 'Не авторизован';
      statusEl.title = '';
      statusEl.style.color = '#555';
      document.getElementById('btn-revoke-twitch').style.display = 'none';
      document.getElementById('btn-start-twitch-oauth').style.display = '';
      document.getElementById('name-twitch').style.display = 'none';
      document.getElementById('avatar-twitch').style.display = 'none';
    } catch (e) {
      showToast('Ошибка: ' + e.message, true);
    }
  }

  async function openVkplayAuth() {
    try {
      const res = await fetch('/api/vkplay/oauth');
      const data = await res.json();
      if (!data.ok) {
        showToast('Ошибка: ' + data.error, true);
        return;
      }
      
      // Показываем статус ожидания
      const statusEl = document.getElementById('status-vkplay');
      statusEl.textContent = '⏳ Ожидание авторизации...';
      statusEl.style.color = '#f0a500';
      
      showToast('Открываю VK Play авторизацию...', false);
      
      // Открываем URL в системном браузере через API
      await fetch('/api/vkplay/open-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: data.authUrl })
      });
      
      // Проверяем статус
      const checkStatus = setInterval(async () => {
        try {
          const configRes = await fetch('/api/config');
          const configData = await configRes.json();
          const hasToken = configData.config.VKPLAY_ACCESS_TOKEN;
          
          if (hasToken && hasToken.length > 10) {
            clearInterval(checkStatus);
            showToast('✅ VK Play Live подключён!', false);
            updateVkplayStatus(configData.config);
          }
        } catch (e) {}
      }, 2000);

      setTimeout(() => clearInterval(checkStatus), 300000);
    } catch (e) {
      showToast('Ошибка: ' + e.message, true);
      const statusEl = document.getElementById('status-vkplay');
      if (statusEl) {
        statusEl.textContent = 'Не подключён';
        statusEl.style.color = '#555';
      }
    }
  }

  function updateVkplayStatus(cfg) {
    console.log('[updateVkplayStatus] cfg.VKPLAY_ACCESS_TOKEN:', cfg.VKPLAY_ACCESS_TOKEN ? 'yes' : 'no', 'cfg.VKPLAY_CHANNEL_SLUG:', cfg.VKPLAY_CHANNEL_SLUG || 'none');
    const statusEl = document.getElementById('status-vkplay');
    const btnAuth = document.getElementById('btn-start-vkplay-oauth');
    const btnRevoke = document.getElementById('btn-revoke-vkplay');
    const nameEl = document.getElementById('name-vkplay');
    const avatarEl = document.getElementById('avatar-vkplay');
    console.log('[updateVkplayStatus] elements:', { statusEl: !!statusEl, btnAuth: !!btnAuth, btnRevoke: !!btnRevoke, nameEl: !!nameEl, avatarEl: !!avatarEl });
    
    if (!statusEl) return;
    
    const hasToken = cfg.VKPLAY_ACCESS_TOKEN && cfg.VKPLAY_ACCESS_TOKEN.length > 10;
    
    if (hasToken) {
      statusEl.textContent = '✅';
      statusEl.title = 'Авторизован';
      statusEl.style.color = '#4ade80';
      
      // Скрываем кнопку авторизации
      if (btnAuth) btnAuth.style.display = 'none';
      // Показываем кнопку отключения
      if (btnRevoke) btnRevoke.style.display = '';
      
      // Показываем slug канала если известен
      if (cfg.VKPLAY_CHANNEL_SLUG) {
        if (nameEl) {
          nameEl.textContent = cfg.VKPLAY_CHANNEL_SLUG;
          nameEl.style.display = '';
        }
      }

      // Сначала показываем сохранённую аватарку (если есть)
      if (avatarEl && cfg.VKPLAY_CHANNEL_AVATAR) {
        avatarEl.src = cfg.VKPLAY_CHANNEL_AVATAR;
        avatarEl.style.display = 'block';
      }
      
      // Загружаем аватарку всегда когда есть токен
      fetch('/api/vkplay/channel-avatar')
        .then(r => r.json())
        .then(data => {
          if (data.ok && avatarEl && data.avatarUrl) {
            avatarEl.src = data.avatarUrl;
            avatarEl.style.display = 'block';
          }
          // Если slug не был установлен, подтягиваем из API
          if (data.ok && data.slug && cfg.VKPLAY_CHANNEL_SLUG !== data.slug) {
            if (nameEl) {
              nameEl.textContent = data.slug;
              nameEl.style.display = '';
            }
          }
        })
        .catch(e => console.error('Ошибка загрузки аватарки VK Play:', e));
    } else {
      statusEl.textContent = 'Не подключён';
      statusEl.title = '';
      statusEl.style.color = '#555';
      
      // Показываем кнопку авторизации
      if (btnAuth) btnAuth.style.display = '';
      // Скрываем кнопку отключения
      if (btnRevoke) btnRevoke.style.display = 'none';
      
      if (nameEl) nameEl.style.display = 'none';
      if (avatarEl) avatarEl.style.display = 'none';
    }
  }

  async function revokeVkplay() {
    if (!confirm('Отключить VK Play Live?')) return;
    try {
      // P1.5: проверяем res.ok
      const res = await fetch('/api/vkplay/revoke', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Не удалось отключить');
      
      showToast('VK Play Live отключён', false);
      
      // Сбрасываем статус
      const statusEl = document.getElementById('status-vkplay');
      statusEl.textContent = 'Не подключён';
      statusEl.title = '';
      statusEl.style.color = '#555';
      document.getElementById('btn-revoke-vkplay').style.display = 'none';
      document.getElementById('btn-start-vkplay-oauth').style.display = '';
      document.getElementById('name-vkplay').style.display = 'none';
      document.getElementById('avatar-vkplay').style.display = 'none';
    } catch (e) {
      showToast('Ошибка: ' + e.message, true);
    }
  }

  // ==========================================
  // ИНИЦИАЛИЗАЦИЯ
  // ==========================================

  try {
    loadStyles();
  } catch (err) {
    console.error('Dashboard init error:', err);
  }
