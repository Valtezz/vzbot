/* ==========================================================================
   ЯДРО 3D-ВИДЖЕТА ЛАЙКОВ И РАЗДАЧИ (ОБЩИЙ СКРИПТ ДЛЯ ВСЕХ 20 СТИЛЕЙ)
   ========================================================================== */
const DEFAULT_CONFIG = {
  shape: 'heart',
  initialLikes: 0,
  giveawayAmount: 0,
  currencyName: 'коины',
  triggerCommand: '+',
  digitHeight: 96,
  rollDurationMs: 1250,
  shiftDelayMs: 480
};

const WIDGET_CONFIG = Object.assign({}, DEFAULT_CONFIG, window.WIDGET_THEME_CONFIG || {});

const widgetQuery = window.location.search || '';
const isPreviewMode = new URLSearchParams(widgetQuery).get('preview') === '1';
const isObsMode = !isPreviewMode && (!!window.obsstudio || widgetQuery.includes('obs=1'));
const isEmbedMode = widgetQuery.includes('embed=1') || isPreviewMode;

if (isObsMode) {
  document.body.classList.add('is-obs');
}
if (isEmbedMode) {
  document.body.classList.add('is-embed');
}

const SHAPE_PATHS = {
  heart: {
    d: "M32 57.5C32 57.5 5 40.6 5 21.5C5 13 11.8 6.5 20.1 6.5C25.2 6.5 29.7 9 32 12.9C34.3 9 38.8 6.5 43.9 6.5C52.2 6.5 59 13 59 21.5C59 40.6 32 57.5 32 57.5Z",
    hi: "M15 16.5C16.5 13 20 11.5 23.5 12.2"
  },
  crystal: {
    d: "M32 3L52 20L45 56L32 61L19 56L12 20L32 3Z",
    hi: "M32 9L20 21L24 49"
  },
  bolt: {
    d: "M36 3L11 35H30L26 61L53 27H34L36 3Z",
    hi: "M33 11L18 31H31"
  },
  crown: {
    d: "M6 48L10 18L22 30L32 12L42 30L54 18L58 48H6ZM8 52H56V57H8V52Z",
    hi: "M13 24L22 33L32 17"
  },
  skull: {
    d: "M32 5C17 5 9 15 9 28C9 36 13 42 19 45V56H25V50H29V56H35V50H39V56H45V45C51 42 55 36 55 28C55 15 47 5 32 5ZM22 33C19 33 17 30 17 27C17 24 19 21 22 21C25 21 27 24 27 27C27 30 25 33 22 33ZM42 33C39 33 37 30 37 27C37 24 39 21 42 21C45 21 47 24 47 27C47 30 45 33 42 33Z",
    hi: "M16 14C20 10 26 8 32 8"
  },
  flame: {
    d: "M33 4C33 4 49 17 49 34C49 48 39 59 27 59C16 59 11 49 11 40C11 31 18 24 18 24C18 24 17 32 22 34C20 23 27 12 33 4Z",
    hi: "M31 13C27 20 25 27 26 35"
  },
  diamond: {
    d: "M18 8H46L59 24L32 58L5 24L18 8Z",
    hi: "M20 12H44L52 23"
  },
  cross: {
    d: "M26 4H38L36 22H54V34L36 32L38 60H26L28 32L10 34V22L28 22L26 4Z",
    hi: "M30 8V54M14 26H50"
  },
  star: {
    d: "M32 4L40 22L60 24L45 38L49 58L32 48L15 58L19 38L4 24L24 22L32 4Z",
    hi: "M32 10L26 24L11 26"
  },
  bat: {
    d: "M32 20L36 14L38 21C44 16 53 16 61 23C56 26 53 31 54 37C48 34 43 36 40 42C37 39 34 41 32 46C30 41 27 39 24 42C21 36 16 34 10 37C11 31 8 26 3 23C11 16 20 16 26 21L28 14L32 20Z",
    hi: "M12 22C18 19 23 20 27 24"
  },
  sword: {
    d: "M32 3L38 14L36 42H48V47H35V57H38V61H26V57H29V47H16V42H28L26 14L32 3Z",
    hi: "M32 8V40"
  },
  shield: {
    d: "M32 4L54 13V31C54 45 44 55 32 60C20 55 10 45 10 31V13L32 4Z",
    hi: "M32 9L15 16V30"
  },
  moon: {
    d: "M38 6C22 7 11 20 12 36C13 51 26 60 41 58C31 53 25 43 26 31C27 19 33 11 43 7C41 6 39 6 38 6Z",
    hi: "M31 11C21 15 16 25 17 36"
  },
  spade: {
    d: "M32 5C32 5 8 24 8 38C8 46 14 51 21 51C25 51 28 49 30 46L25 59H39L34 46C36 49 39 51 43 51C50 51 56 46 56 38C56 24 32 5 32 5Z",
    hi: "M29 12C21 20 13 29 13 37"
  },
  eye: {
    d: "M32 14C16 14 4 32 4 32C4 32 16 50 32 50C48 50 60 32 60 32C60 32 48 14 32 14ZM32 42C26 42 22 38 22 32C22 26 26 22 32 22C38 22 42 26 42 32C42 38 38 42 32 42Z",
    hi: "M12 30C18 22 25 19 32 19"
  },
  sun: {
    d: "M32 16C23 16 16 23 16 32C16 41 23 48 32 48C41 48 48 41 48 32C48 23 41 16 32 16ZM32 3L35 12H29L32 3ZM32 61L29 52H35L32 61ZM3 32L12 29V35L3 32ZM61 32L52 35V29L61 32ZM11 11L19 15L15 19L11 11ZM53 53L45 49L49 45L53 53ZM53 11L49 19L45 15L53 11ZM11 53L15 45L19 49L11 53Z",
    hi: "M23 23C26 20 30 19 34 20"
  },
  hexagon: {
    d: "M32 4L56 18V46L32 60L8 46V18L32 4ZM32 17L19 25V39L32 47L45 39V25L32 17Z",
    hi: "M32 8L12 20V35"
  },
  rose: {
    d: "M32 6C23 6 17 12 18 20C13 22 11 28 14 34C12 41 18 48 27 49V59H37V49C46 48 52 41 50 34C53 28 51 22 46 20C47 12 41 6 32 6Z",
    hi: "M24 14C27 11 32 10 36 12"
  },
  ghost: {
    d: "M32 6C19 6 11 16 11 30V57L19 50L26 57L32 50L38 57L45 50L53 57V30C53 16 45 6 32 6ZM24 29C22 29 20 27 20 25C20 23 22 21 24 21C26 21 28 23 28 25C28 27 26 29 24 29ZM40 29C38 29 36 27 36 25C36 23 38 21 40 21C42 21 44 23 44 25C44 27 42 29 40 29Z",
    hi: "M17 18C19 13 24 10 29 10"
  },
  wings: {
    d: "M29 28C22 14 10 9 3 12C6 18 11 21 16 22C10 23 6 26 5 31C10 33 15 33 19 31C14 35 12 39 13 44C19 43 25 38 29 33V28ZM35 28C42 14 54 9 61 12C58 18 53 21 48 22C54 23 58 26 59 31C54 33 49 33 45 31C50 35 52 39 51 44C45 43 39 38 35 33V28Z",
    hi: "M9 14C15 14 21 18 25 24"
  }
};

const widgetRoot = document.getElementById('widgetRoot');
const heartStage = document.getElementById('heartStage');
const heart3D = document.getElementById('heart3D');
const heartLayersEl = document.getElementById('heartLayers');
const odometerEl = document.getElementById('odometer');
const marqueeTextA = document.getElementById('marqueeTextA');
const marqueeTextB = document.getElementById('marqueeTextB');

function fitWidgetToViewport() {
  if (!widgetRoot) return;
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
  if (!viewportWidth || !viewportHeight) return;

  const baseWidth = widgetRoot.offsetWidth || 1;
  const baseHeight = widgetRoot.offsetHeight || 1;
  const scale = Math.min(viewportWidth / baseWidth, viewportHeight / baseHeight);
  widgetRoot.style.transform = `scale(${scale})`;
}

window.__fitLikesPreview = fitWidgetToViewport;
window.addEventListener('resize', fitWidgetToViewport);

function build3DObject(shapeKey) {
  heartLayersEl.innerHTML = '';
  const shape = SHAPE_PATHS[shapeKey] || SHAPE_PATHS.heart;
  const depthLayers = 14;
  const totalDepth = 16;

  for (let i = 0; i < depthLayers; i++) {
    const z = (i / (depthLayers - 1) - 0.5) * totalDepth;
    const layer = document.createElement('div');
    let role = 'mid';
    if (i === depthLayers - 1) role = 'front';
    else if (i === 0) role = 'back';

    layer.className = `heart-layer ${role}`;
    layer.style.transform = `translateZ(${z.toFixed(2)}px)`;

    const defs = role === 'front' ? `
      <defs>
        <linearGradient id="objGrad" x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stop-color="var(--obj-edge)" stop-opacity="0.65"/>
          <stop offset="35%" stop-color="var(--obj-primary)"/>
          <stop offset="80%" stop-color="var(--obj-secondary)"/>
          <stop offset="100%" stop-color="var(--obj-primary)"/>
        </linearGradient>
      </defs>` : '';

    const highlight = (role === 'front' && shape.hi)
      ? `<path d="${shape.hi}" stroke="rgba(255,255,255,0.5)" stroke-width="2.2" stroke-linecap="round" fill="none"/>`
      : '';

    layer.innerHTML = `
      <svg viewBox="0 0 64 64" fill="none">
        ${defs}
        <path d="${shape.d}"/>
        ${highlight}
      </svg>
    `;
    heartLayersEl.appendChild(layer);
  }
}

function triggerHeartFlash() {
  heart3D.classList.remove('like-flash');
  void heart3D.offsetWidth;
  heart3D.classList.add('like-flash');
}

/* ==========================================================================
   ОДНОНАПРАВЛЕННЫЙ ОДОМЕТР + ДВУХФАЗНЫЙ СДВИГ ОБЪЕКТА
   ========================================================================== */
let currentLikes = WIDGET_CONFIG.initialLikes;
const columns = [];

function createDigitColumn(initialDigit, isNewEntering = false) {
  const col = document.createElement('div');
  col.className = 'digit-column';
  if (isNewEntering) col.classList.add('entering-hidden');

  const reel = document.createElement('div');
  reel.className = 'digit-reel';

  for (let i = 0; i < 20; i++) {
    const cell = document.createElement('div');
    cell.className = 'digit-cell';
    cell.textContent = i % 10;
    reel.appendChild(cell);
  }

  col.appendChild(reel);
  reel.style.transform = `translateY(${-initialDigit * WIDGET_CONFIG.digitHeight}px)`;

  return { el: col, reel, digit: initialDigit, resetTimer: null };
}

function updateOdometer(newValue, animate = true) {
  const safeVal = Math.max(0, Math.floor(newValue));
  const digitsStr = String(safeVal);
  const oldLen = columns.length;
  const newLen = digitsStr.length;
  const addedCount = Math.max(0, newLen - oldLen);

  while (columns.length > newLen) {
    const removed = columns.shift();
    removed.el.remove();
  }

  if (addedCount > 0 && animate) {
    heartStage.style.transform = `translateX(${-addedCount * 14}px)`;
    setTimeout(() => {
      heartStage.style.transform = 'translateX(0px)';
    }, 50);
  }

  for (let i = 0; i < addedCount; i++) {
    const targetDigit = Number(digitsStr[addedCount - 1 - i]);
    const newCol = createDigitColumn(targetDigit, animate);
    odometerEl.prepend(newCol.el);
    columns.unshift(newCol);

    if (animate) {
      setTimeout(() => {
        newCol.el.classList.remove('entering-hidden');
        newCol.el.classList.add('entering-visible');
      }, WIDGET_CONFIG.shiftDelayMs);
    }
  }

  digitsStr.split('').forEach((char, idx) => {
    const target = Number(char);
    const col = columns[idx];

    if (idx < addedCount) return;
    if (col.digit === target) return;

    if (!animate) {
      col.reel.style.transition = 'none';
      col.reel.style.transform = `translateY(${-target * WIDGET_CONFIG.digitHeight}px)`;
      col.digit = target;
      return;
    }

    const stepsForward = (target - col.digit + 10) % 10;
    const targetIndex = col.digit + stepsForward;

    col.reel.style.transition = `transform ${WIDGET_CONFIG.rollDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    col.reel.style.transform = `translateY(${-targetIndex * WIDGET_CONFIG.digitHeight}px)`;
    col.digit = target;

    clearTimeout(col.resetTimer);
    col.resetTimer = setTimeout(() => {
      col.reel.style.transition = 'none';
      col.reel.style.transform = `translateY(${-target * WIDGET_CONFIG.digitHeight}px)`;
    }, WIDGET_CONFIG.rollDurationMs + 40);
  });

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(fitWidgetToViewport);
  } else {
    setTimeout(fitWidgetToViewport, 0);
  }
}

/* ==========================================================================
   БЕГУЩАЯ СТРОКА РАЗДАЧИ
   ========================================================================== */
let isGiveawayActive = false;
let giveawayEndTimer = null;

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderGiveawayText() {
  const { giveawayAmount, currencyName, triggerCommand } = WIDGET_CONFIG;
  const amount = Number(giveawayAmount) || 0;
  const html = `Раздача на <span class="hl">${escapeHtml(amount)} ${escapeHtml(currencyName)}</span> активна! Присылай "<span class="hl">${escapeHtml(triggerCommand)}</span>" в чат для получения награды!`;
  marqueeTextA.innerHTML = html;
  marqueeTextB.innerHTML = html;
}

function renderGiveawayEndText(claimedCount) {
  const { giveawayAmount, currencyName, triggerCommand } = WIDGET_CONFIG;
  const amount = Number(giveawayAmount) || 0;
  const html = `Раздача завершена! Забрали: <span class="hl">${escapeHtml(Number(claimedCount) || 0)}</span> · <span class="hl">${escapeHtml(amount)} ${escapeHtml(currencyName)}</span> за "<span class="hl">${escapeHtml(triggerCommand)}</span>"`;
  marqueeTextA.innerHTML = html;
  marqueeTextB.innerHTML = html;
}

window.updateLikes = function(newCount) {
  if (newCount > currentLikes) {
    triggerHeartFlash();
  }
  currentLikes = newCount;
  updateOdometer(currentLikes, true);
};

window.addLikes = function(delta = 1) {
  window.updateLikes(currentLikes + delta);
};

window.resetLikes = function() {
  currentLikes = 0;
  updateOdometer(0, false);
};

window.startGiveaway = function(options = {}) {
  if (options.amount !== undefined) WIDGET_CONFIG.giveawayAmount = options.amount;
  if (options.currency !== undefined) WIDGET_CONFIG.currencyName = options.currency;
  if (options.trigger !== undefined) WIDGET_CONFIG.triggerCommand = options.trigger;

  if (giveawayEndTimer) {
    clearTimeout(giveawayEndTimer);
    giveawayEndTimer = null;
  }
  renderGiveawayText();
  isGiveawayActive = true;
  widgetRoot.classList.add('giveaway-active');
};

window.stopGiveaway = function() {
  if (giveawayEndTimer) {
    clearTimeout(giveawayEndTimer);
    giveawayEndTimer = null;
  }
  isGiveawayActive = false;
  widgetRoot.classList.remove('giveaway-active');
};

window.toggleGiveaway = function(forceState) {
  const nextState = typeof forceState === 'boolean' ? forceState : !isGiveawayActive;
  if (nextState) {
    window.startGiveaway();
  } else {
    window.stopGiveaway();
  }
};

let hasBotSnapshot = false;

function applyBotState(data) {
  if (!data || typeof data !== 'object') return;

  const hasGiveawayReward = data.giveawayReward !== undefined && data.giveawayReward !== null;
  const hasCurrency = data.currencyName !== undefined && data.currencyName !== null;
  const hasTrigger = data.giveawayTrigger !== undefined && data.giveawayTrigger !== null;

  if (hasGiveawayReward) WIDGET_CONFIG.giveawayAmount = Number(data.giveawayReward) || 0;
  if (hasCurrency) WIDGET_CONFIG.currencyName = data.currencyName;
  if (hasTrigger) WIDGET_CONFIG.triggerCommand = data.giveawayTrigger;

  const isGiveawayEnd = data.event === 'giveaway_end';

  if (isGiveawayEnd) {
    if (giveawayEndTimer) clearTimeout(giveawayEndTimer);
    renderGiveawayEndText(data.claimedCount);
    isGiveawayActive = true;
    widgetRoot.classList.add('giveaway-active');
    giveawayEndTimer = setTimeout(() => {
      giveawayEndTimer = null;
      isGiveawayActive = false;
      widgetRoot.classList.remove('giveaway-active');
      renderGiveawayText();
    }, 5000);
  } else if (data.giveawayActive === true) {
    if (giveawayEndTimer) {
      clearTimeout(giveawayEndTimer);
      giveawayEndTimer = null;
    }
    renderGiveawayText();
    isGiveawayActive = true;
    widgetRoot.classList.add('giveaway-active');
  } else if (data.giveawayActive === false) {
    if (!giveawayEndTimer) {
      isGiveawayActive = false;
      widgetRoot.classList.remove('giveaway-active');
      if (hasGiveawayReward || hasCurrency || hasTrigger) {
        renderGiveawayText();
      }
    }
  } else if (hasGiveawayReward || hasCurrency || hasTrigger) {
    renderGiveawayText();
  }

  if (data.likes !== undefined) {
    const likes = Math.max(0, Math.floor(Number(data.likes) || 0));
    if (!hasBotSnapshot) {
      hasBotSnapshot = true;
      currentLikes = likes;
      updateOdometer(currentLikes, false);
    } else {
      window.updateLikes(likes);
    }
  } else {
    hasBotSnapshot = true;
  }

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(fitWidgetToViewport);
  } else {
    setTimeout(fitWidgetToViewport, 0);
  }
}

build3DObject(WIDGET_CONFIG.shape);
renderGiveawayText();
updateOdometer(WIDGET_CONFIG.initialLikes, false);
fitWidgetToViewport();

if (typeof ResizeObserver !== 'undefined' && widgetRoot) {
  new ResizeObserver(fitWidgetToViewport).observe(widgetRoot);
}
if (document.readyState === 'complete') {
  fitWidgetToViewport();
} else {
  window.addEventListener('load', fitWidgetToViewport);
}

if (typeof EventSource !== 'undefined') {
  const evtSource = new EventSource('/events');
  evtSource.onmessage = (event) => {
    try {
      applyBotState(JSON.parse(event.data));
    } catch (e) {
      // Игнорируем некорректные данные SSE
    }
  };
}
