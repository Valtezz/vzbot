const THEMES = {
  1: {
    slug: "gothic",
    name: "GOTHIC",
    icon: "🖤",
    label: "ЛАЙКИ",
    particle: "✦",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #140f1d 0%, #241734 100%)",
    border: "#8b5cf6",
    text: "#f3e8ff",
    accent: "#fbbf24",
    glow: "#c084fc",
    inset: "rgba(251,191,36,0.35)"
  },
  2: {
    slug: "cyberpunk",
    name: "CYBERPUNK",
    icon: "⚡",
    label: "ЭНЕРГИЯ",
    particle: "⚡",
    font: "'Courier New', monospace",
    bg: "linear-gradient(135deg, #090d16 0%, #1a103c 100%)",
    border: "#06b6d4",
    text: "#cffafe",
    accent: "#f43f5e",
    glow: "#22d3ee",
    inset: "rgba(6,182,212,0.35)"
  },
  3: {
    slug: "inferno",
    name: "INFERNO",
    icon: "🔥",
    label: "ОГОНЬ",
    particle: "🔥",
    font: "'Impact', 'Arial Black', sans-serif",
    bg: "linear-gradient(135deg, #1f0909 0%, #45120c 100%)",
    border: "#f97316",
    text: "#ffedd5",
    accent: "#fde047",
    glow: "#ea580c",
    inset: "rgba(249,115,22,0.4)"
  },
  4: {
    slug: "royal_gold",
    name: "ROYAL GOLD",
    icon: "👑",
    label: "РЕСПЕКТ",
    particle: "✨",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #1c1608 0%, #36290e 100%)",
    border: "#eab308",
    text: "#fef9c3",
    accent: "#ffffff",
    glow: "#facc15",
    inset: "rgba(234,179,8,0.35)"
  },
  5: {
    slug: "emerald",
    name: "EMERALD",
    icon: "🍀",
    label: "УДАЧА",
    particle: "✦",
    font: "'Trebuchet MS', sans-serif",
    bg: "linear-gradient(135deg, #061c14 0%, #0d3828 100%)",
    border: "#10b981",
    text: "#d1fae5",
    accent: "#6ee7b7",
    glow: "#34d399",
    inset: "rgba(16,185,129,0.35)"
  },
  6: {
    slug: "sakura",
    name: "SAKURA",
    icon: "🌸",
    label: "МИЛОТА",
    particle: "🌸",
    font: "'Comic Sans MS', 'Segoe UI', sans-serif",
    bg: "linear-gradient(135deg, #2b101d 0%, #4a1930 100%)",
    border: "#f472b6",
    text: "#fce7f3",
    accent: "#fbcfe8",
    glow: "#ec4899",
    inset: "rgba(244,114,182,0.35)"
  },
  7: {
    slug: "frost",
    name: "FROST",
    icon: "❄️",
    label: "СВЕЖЕСТЬ",
    particle: "❄",
    font: "'Segoe UI', sans-serif",
    bg: "linear-gradient(135deg, #081b29 0%, #10354f 100%)",
    border: "#38bdf8",
    text: "#e0f2fe",
    accent: "#bae6fd",
    glow: "#0ea5e9",
    inset: "rgba(56,189,248,0.35)"
  },
  8: {
    slug: "toxic",
    name: "TOXIC",
    icon: "☢️",
    label: "ТОКСИК",
    particle: "☣",
    font: "'Courier New', monospace",
    bg: "linear-gradient(135deg, #0d1706 0%, #1d330c 100%)",
    border: "#84cc16",
    text: "#ecfccb",
    accent: "#bef264",
    glow: "#a3e635",
    inset: "rgba(132,204,22,0.4)"
  },
  9: {
    slug: "blood_moon",
    name: "BLOOD MOON",
    icon: "🩸",
    label: "ЛАЙКИ",
    particle: "✦",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #170404 0%, #330808 100%)",
    border: "#dc2626",
    text: "#fee2e2",
    accent: "#fca5a5",
    glow: "#ef4444",
    inset: "rgba(220,38,38,0.4)"
  },
  10: {
    slug: "synthwave",
    name: "SYNTHWAVE",
    icon: "🕹️",
    label: "ВАЙБ",
    particle: "★",
    font: "'Verdana', sans-serif",
    bg: "linear-gradient(135deg, #1e092b 0%, #3b0d54 100%)",
    border: "#e879f9",
    text: "#fae8ff",
    accent: "#22d3ee",
    glow: "#d946ef",
    inset: "rgba(232,121,249,0.35)"
  },
  11: {
    slug: "diamond",
    name: "DIAMOND",
    icon: "💎",
    label: "ТОПЧИК",
    particle: "✧",
    font: "'Segoe UI', sans-serif",
    bg: "linear-gradient(135deg, #0c192c 0%, #193257 100%)",
    border: "#60a5fa",
    text: "#dbeafe",
    accent: "#93c5fd",
    glow: "#3b82f6",
    inset: "rgba(96,165,250,0.35)"
  },
  12: {
    slug: "coffee",
    name: "COFFEE",
    icon: "☕",
    label: "УЮТ",
    particle: "♨",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #1c110a 0%, #362113 100%)",
    border: "#d97706",
    text: "#fef3c7",
    accent: "#fcd34d",
    glow: "#f59e0b",
    inset: "rgba(217,119,6,0.35)"
  },
  13: {
    slug: "cosmos",
    name: "COSMOS",
    icon: "🚀",
    label: "КОСМОС",
    particle: "★",
    font: "'Trebuchet MS', sans-serif",
    bg: "linear-gradient(135deg, #070919 0%, #141842 100%)",
    border: "#818cf8",
    text: "#e0e7ff",
    accent: "#fde047",
    glow: "#6366f1",
    inset: "rgba(129,140,248,0.35)"
  },
  14: {
    slug: "magic",
    name: "MAGIC",
    icon: "🔮",
    label: "МАГИЯ",
    particle: "✨",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #190b2e 0%, #301457 100%)",
    border: "#a855f7",
    text: "#f3e8ff",
    accent: "#e879f9",
    glow: "#9333ea",
    inset: "rgba(168,85,247,0.4)"
  },
  15: {
    slug: "champion",
    name: "CHAMPION",
    icon: "🏆",
    label: "ПОБЕДА",
    particle: "★",
    font: "'Arial Black', sans-serif",
    bg: "linear-gradient(135deg, #1a1406 0%, #382b0c 100%)",
    border: "#f59e0b",
    text: "#fef3c7",
    accent: "#fde68a",
    glow: "#fbbf24",
    inset: "rgba(245,158,11,0.35)"
  },
  16: {
    slug: "love",
    name: "LOVE",
    icon: "❤️",
    label: "ЛАЙКИ",
    particle: "♥",
    font: "'Segoe UI', sans-serif",
    bg: "linear-gradient(135deg, #260811 0%, #4d0f22 100%)",
    border: "#fb7185",
    text: "#ffe4e6",
    accent: "#fda4af",
    glow: "#f43f5e",
    inset: "rgba(251,113,133,0.35)"
  },
  17: {
    slug: "phantom",
    name: "PHANTOM",
    icon: "👻",
    label: "БУУУ",
    particle: "✦",
    font: "'Courier New', monospace",
    bg: "linear-gradient(135deg, #111827 0%, #1f2937 100%)",
    border: "#9ca3af",
    text: "#f3f4f6",
    accent: "#e5e7eb",
    glow: "#d1d5db",
    inset: "rgba(156,163,175,0.3)"
  },
  18: {
    slug: "starlight",
    name: "STARLIGHT",
    icon: "⭐",
    label: "ЗВЕЗДЫ",
    particle: "✦",
    font: "'Trebuchet MS', sans-serif",
    bg: "linear-gradient(135deg, #17132b 0%, #2b2352 100%)",
    border: "#facc15",
    text: "#fefce8",
    accent: "#fde047",
    glow: "#eab308",
    inset: "rgba(250,204,21,0.35)"
  },
  19: {
    slug: "ocean",
    name: "OCEAN",
    icon: "🌊",
    label: "ВОЛНА",
    particle: "💧",
    font: "'Segoe UI', sans-serif",
    bg: "linear-gradient(135deg, #041c24 0%, #09394a 100%)",
    border: "#14b8a6",
    text: "#ccfbf1",
    accent: "#5eead4",
    glow: "#0d9488",
    inset: "rgba(20,184,166,0.35)"
  },
  20: {
    slug: "music_vibe",
    name: "MUSIC VIBE",
    icon: "🎵",
    label: "КАЧАЕТ",
    particle: "♪",
    font: "'Verdana', sans-serif",
    bg: "linear-gradient(135deg, #1d0c24 0%, #3b154a 100%)",
    border: "#ec4899",
    text: "#fce7f3",
    accent: "#f472b6",
    glow: "#db2777",
    inset: "rgba(236,72,153,0.35)"
  },
  21: {
    slug: "samurai",
    name: "SAMURAI",
    icon: "⚔️",
    label: "ЧЕСТЬ",
    particle: "刃",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #1c080a 0%, #3d1014 100%)",
    border: "#ef4444",
    text: "#fee2e2",
    accent: "#fbbf24",
    glow: "#dc2626",
    inset: "rgba(239,68,68,0.4)"
  },
  22: {
    slug: "matrix",
    name: "MATRIX",
    icon: "💻",
    label: "СИСТЕМА",
    particle: "01",
    font: "'Courier New', monospace",
    bg: "linear-gradient(135deg, #020d04 0%, #06260b 100%)",
    border: "#22c55e",
    text: "#dcfce7",
    accent: "#86efac",
    glow: "#16a34a",
    inset: "rgba(34,197,94,0.4)"
  },
  23: {
    slug: "dragon",
    name: "DRAGON",
    icon: "🐉",
    label: "МОЩЬ",
    particle: "🔥",
    font: "'Impact', sans-serif",
    bg: "linear-gradient(135deg, #0a1f16 0%, #16422f 100%)",
    border: "#eab308",
    text: "#fef9c3",
    accent: "#34d399",
    glow: "#f59e0b",
    inset: "rgba(234,179,8,0.35)"
  },
  24: {
    slug: "vampire",
    name: "VAMPIRE",
    icon: "🦇",
    label: "НОЧЬ",
    particle: "✦",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #12040a 0%, #2b0917 100%)",
    border: "#be123c",
    text: "#ffe4e6",
    accent: "#fda4af",
    glow: "#e11d48",
    inset: "rgba(190,18,60,0.4)"
  },
  25: {
    slug: "alien",
    name: "ALIEN",
    icon: "👽",
    label: "КОНТАКТ",
    particle: "🛸",
    font: "'Courier New', monospace",
    bg: "linear-gradient(135deg, #0d0724 0%, #1d104f 100%)",
    border: "#a3e635",
    text: "#ecfccb",
    accent: "#c084fc",
    glow: "#84cc16",
    inset: "rgba(163,230,53,0.4)"
  },
  26: {
    slug: "pirate",
    name: "PIRATE",
    icon: "🏴‍☠️",
    label: "ДОБЫЧА",
    particle: "🪙",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #1c150e 0%, #382a1c 100%)",
    border: "#d97706",
    text: "#fef3c7",
    accent: "#fde047",
    glow: "#b45309",
    inset: "rgba(217,119,6,0.35)"
  },
  27: {
    slug: "candy",
    name: "CANDY",
    icon: "🍭",
    label: "СЛАДКО",
    particle: "🍬",
    font: "'Comic Sans MS', sans-serif",
    bg: "linear-gradient(135deg, #2e0f24 0%, #571c44 100%)",
    border: "#f472b6",
    text: "#fce7f3",
    accent: "#38bdf8",
    glow: "#ec4899",
    inset: "rgba(244,114,182,0.4)"
  },
  28: {
    slug: "sunset",
    name: "SUNSET",
    icon: "🌅",
    label: "ЗАКАТ",
    particle: "☀",
    font: "'Trebuchet MS', sans-serif",
    bg: "linear-gradient(135deg, #290d16 0%, #4d1b17 100%)",
    border: "#fb923c",
    text: "#ffedd5",
    accent: "#fde047",
    glow: "#f97316",
    inset: "rgba(251,146,60,0.4)"
  },
  29: {
    slug: "stealth",
    name: "STEALTH",
    icon: "🥷",
    label: "ТЕНЬ",
    particle: "✦",
    font: "'Verdana', sans-serif",
    bg: "linear-gradient(135deg, #09090b 0%, #18181b 100%)",
    border: "#52525b",
    text: "#e4e4e7",
    accent: "#a1a1aa",
    glow: "#71717a",
    inset: "rgba(113,113,122,0.3)"
  },
  30: {
    slug: "nordic",
    name: "NORDIC",
    icon: "🪓",
    label: "ВАЛЬГАЛЛА",
    particle: "❄",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
    border: "#7dd3fc",
    text: "#f0f9ff",
    accent: "#bae6fd",
    glow: "#38bdf8",
    inset: "rgba(125,211,252,0.35)"
  },
  31: {
    slug: "phoenix",
    name: "PHOENIX",
    icon: "🦅",
    label: "ВОЗРОЖДЕНИЕ",
    particle: "🔥",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #240a05 0%, #4a160a 100%)",
    border: "#f59e0b",
    text: "#fef3c7",
    accent: "#fb923c",
    glow: "#ea580c",
    inset: "rgba(245,158,11,0.4)"
  },
  32: {
    slug: "alchemy",
    name: "ALCHEMY",
    icon: "🧪",
    label: "ЭЛИКСИР",
    particle: "✦",
    font: "'Courier New', monospace",
    bg: "linear-gradient(135deg, #130924 0%, #27134a 100%)",
    border: "#2dd4bf",
    text: "#ccfbf1",
    accent: "#c084fc",
    glow: "#14b8a6",
    inset: "rgba(45,212,191,0.4)"
  },
  33: {
    slug: "arcade",
    name: "ARCADE",
    icon: "👾",
    label: "ОЧКИ",
    particle: "+1",
    font: "'Courier New', monospace",
    bg: "linear-gradient(135deg, #100826 0%, #221152 100%)",
    border: "#facc15",
    text: "#fef08a",
    accent: "#f43f5e",
    glow: "#eab308",
    inset: "rgba(250,204,21,0.4)"
  },
  34: {
    slug: "forest",
    name: "FOREST",
    icon: "🌲",
    label: "ПРИРОДА",
    particle: "🍃",
    font: "'Trebuchet MS', sans-serif",
    bg: "linear-gradient(135deg, #08170e 0%, #12331f 100%)",
    border: "#4ade80",
    text: "#dcfce7",
    accent: "#bbf7d0",
    glow: "#22c55e",
    inset: "rgba(74,222,128,0.35)"
  },
  35: {
    slug: "thunder",
    name: "THUNDER",
    icon: "🌩️",
    label: "ШТОРМ",
    particle: "⚡",
    font: "'Impact', sans-serif",
    bg: "linear-gradient(135deg, #0c1021 0%, #1b2447 100%)",
    border: "#fde047",
    text: "#fef9c3",
    accent: "#93c5fd",
    glow: "#eab308",
    inset: "rgba(253,224,71,0.4)"
  },
  36: {
    slug: "cherry",
    name: "CHERRY",
    icon: "🍒",
    label: "СОЧНО",
    particle: "♥",
    font: "'Segoe UI', sans-serif",
    bg: "linear-gradient(135deg, #24060d 0%, #470c1a 100%)",
    border: "#e11d48",
    text: "#ffe4e6",
    accent: "#fda4af",
    glow: "#be123c",
    inset: "rgba(225,29,72,0.4)"
  },
  37: {
    slug: "steampunk",
    name: "STEAMPUNK",
    icon: "⚙️",
    label: "МЕХАНИКА",
    particle: "⚙",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #1f140b 0%, #3d2716 100%)",
    border: "#b45309",
    text: "#fef3c7",
    accent: "#fbbf24",
    glow: "#d97706",
    inset: "rgba(180,83,9,0.4)"
  },
  38: {
    slug: "angel",
    name: "ANGEL",
    icon: "🕊️",
    label: "СВЕТ",
    particle: "✨",
    font: "'Georgia', serif",
    bg: "linear-gradient(135deg, #1e2433 0%, #333d57 100%)",
    border: "#e2e8f0",
    text: "#ffffff",
    accent: "#fde047",
    glow: "#cbd5e1",
    inset: "rgba(226,232,240,0.4)"
  },
  39: {
    slug: "lava",
    name: "LAVA",
    icon: "🌋",
    label: "ВУЛКАН",
    particle: "🔥",
    font: "'Arial Black', sans-serif",
    bg: "linear-gradient(135deg, #170805 0%, #36120b 100%)",
    border: "#ea580c",
    text: "#ffedd5",
    accent: "#ef4444",
    glow: "#dc2626",
    inset: "rgba(234,88,12,0.45)"
  },
  40: {
    slug: "disco",
    name: "DISCO",
    icon: "🪩",
    label: "ТАНЦЫ",
    particle: "✨",
    font: "'Verdana', sans-serif",
    bg: "linear-gradient(135deg, #150b29 0%, #2d1757 100%)",
    border: "#38bdf8",
    text: "#f0f9ff",
    accent: "#f472b6",
    glow: "#818cf8",
    inset: "rgba(56,189,248,0.4)"
  },
  41: {
    slug: "neumorphism",
    name: "NEOMORPHISM",
    icon: "⭕",
    label: "ЛАЙКИ",
    particle: "⬤",
    font: "'Segoe UI', 'Inter', sans-serif",
    bg: "linear-gradient(145deg, #e6e6e6, #ffffff)",
    border: "#d1d1d1",
    text: "#555555",
    accent: "#ff8a00",
    glow: "#ff8a00",
    inset: "rgba(255, 138, 0, 0.25)"
  }
};

// Функция создания DOM-элемента виджета и привязки анимаций
function createLikeWidget(themeId, mode = 'classic') {
  const theme = THEMES[themeId] || THEMES[1];
  const widget = document.createElement('div');
  widget.className = `widget ${mode}`;
  
  widget.style.setProperty('--font-family', theme.font);
  widget.style.setProperty('--bg', theme.bg);
  widget.style.setProperty('--border-color', theme.border);
  widget.style.setProperty('--text-color', theme.text);
  widget.style.setProperty('--accent-color', theme.accent);
  widget.style.setProperty('--glow-color', theme.glow);
  widget.style.setProperty('--flash-inset', theme.inset);

  widget.innerHTML = `
    <div class="main-row">
      <div class="icon-wrap">
        <span class="icon">${theme.icon}</span>
      </div>
      <div class="count-wrap">
        <div class="label">${theme.label}</div>
        <div class="count">0</div>
      </div>
    </div>
    <div class="giveaway-banner"></div>
  `;

  const likesEl = widget.querySelector('.count');
  const iconWrap = widget.querySelector('.icon-wrap');
  const banner = widget.querySelector('.giveaway-banner');
  let lastLikes = null;
  let endHideTimer = null;

  function spawnParticle(delta) {
    const p = document.createElement('span');
    p.className = 'particle';
    p.textContent = delta > 1 ? '+' + delta : theme.particle;
    p.style.left = (Math.random() * 16 - 4) + 'px';
    iconWrap.appendChild(p);
    setTimeout(() => p.remove(), 900);
  }

  function triggerLikeAnim(delta) {
    widget.classList.remove('like-bounce');
    void widget.offsetWidth;
    widget.classList.add('like-bounce');
    spawnParticle(delta);
  }

  widget.updateState = (data) => {
    const likes = Number(data.likes) || 0;
    if (lastLikes !== null && likes > lastLikes) {
      triggerLikeAnim(likes - lastLikes);
    }
    lastLikes = likes;
    likesEl.textContent = likes;

    const trigger = data.giveawayTrigger || '+';
    const currency = data.currencyName || 'коинов';

    if (data.giveawayActive) {
      if (endHideTimer) { clearTimeout(endHideTimer); endHideTimer = null; }
      banner.textContent = `🎁 РАЗДАЧА! Пиши "${trigger}"`;
      banner.classList.add('active');
    } else if (data.event === 'giveaway_end') {
      banner.textContent = `⏰ Раздача завершена! Забрали: ${data.claimedCount || 0}`;
      banner.classList.add('active');
      if (endHideTimer) clearTimeout(endHideTimer);
      endHideTimer = setTimeout(() => banner.classList.remove('active'), 5000);
    } else if (!endHideTimer) {
      banner.classList.remove('active');
    }
  };

  return widget;
}

// Уменьшенный масштаб только для предпросмотра в дашборде (?preview=1).
// В OBS виджет открывается без этого параметра и сохраняет оригинальный размер.
(function setupLikesPreviewMode() {
  let isPreview = false;
  try {
    isPreview = new URLSearchParams(window.location.search).get('preview') === '1';
  } catch (e) {
    isPreview = false;
  }
  if (!isPreview) {
    // В OBS виджет растягивается на весь размер источника (100vw x 100vh).
    // В preview-режиме дашборда оставляем уменьшенный масштаб.
    if (document.body && document.body.classList.contains('obs-body')) {
      document.documentElement.classList.add('likes-obs-mode');
    }
    return;
  }

  function fitPreview() {
    const container = document.getElementById('mount');
    const widget = container ? container.querySelector('.widget') : null;
    if (!container || !widget) return;
    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;
    if (!containerWidth || !containerHeight) return;

    // В предпросмотре вкладка OBS может быть скрыта при загрузке iframe.
    // После показа контейнер получает размеры — пересчитываем масштаб.
    widget.style.flexShrink = '0';

    // Базовые размеры виджета как в resizeWidget(), но с запасом 15%,
    // чтобы виджет целиком помещался в окно предпросмотра
    const baseWidth = 900;
    const baseHeight = 120;
    const scale = Math.min(containerWidth / baseWidth, containerHeight / baseHeight) * 0.85;
    widget.style.transform = 'scale(' + scale + ')';
  }

  // Запускаем после встроенного resizeWidget(), чтобы наш масштаб был итоговым
  function initPreviewResize() {
    fitPreview();
    window.addEventListener('resize', fitPreview);
  }

  function fitPreviewWhenVisible(attempts) {
    attempts = attempts || 0;
    const mount = document.getElementById('mount');
    const widget = mount ? mount.querySelector('.widget') : null;
    if (mount && widget && mount.clientWidth > 0 && mount.clientHeight > 0) {
      fitPreview();
      return;
    }
    if (attempts < 30) {
      setTimeout(() => fitPreviewWhenVisible(attempts + 1), 100);
    }
  }

  // Дашборд вызывает это при открытии вкладки OBS, когда iframe становится видимым
  window.__fitLikesPreview = function () {
    fitPreview();
    fitPreviewWhenVisible(0);
  };

  // Следим за появлением/изменением размеров контейнера (вкладка предпросмотра
  // может быть скрыта в момент загрузки iframe, тогда clientWidth/Height = 0)
  if (typeof ResizeObserver !== 'undefined') {
    const mount = document.getElementById('mount');
    if (mount) {
      new ResizeObserver(fitPreview).observe(mount);
    }
  }

  if (document.readyState === 'complete') {
    initPreviewResize();
  } else {
    window.addEventListener('load', initPreviewResize);
  }
})();
