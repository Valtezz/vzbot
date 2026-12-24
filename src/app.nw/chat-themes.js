// Темы чата, преобразованные из тем виджетов лайков
// Используются в chat-widget-themable.html и chat-preview.html

const CHAT_THEMES = {
  default: {
    name: "По умолчанию",
    font: "'Segoe UI', system-ui, sans-serif",
    msgBg: "rgba(15, 17, 23, 0.82)",
    msgBorder: "#6b7280",
    msgText: "#f3f4f6",
    ownerColor: "#f59e0b",
    modColor: "#3b82f6",
    vipColor: "#ec4899",
    authorColor: "#93c5fd"
  },
  
  // Преобразованные темы из widget-core.js
  gothic: {
    name: "GOTHIC",
    font: "'Georgia', serif",
    msgBg: "rgba(20, 15, 29, 0.82)",
    msgBorder: "#8b5cf6",
    msgText: "#f3e8ff",
    ownerColor: "#fbbf24",
    modColor: "#c084fc",
    vipColor: "#ec4899",
    authorColor: "#d8b4fe"
  },
  
  cyberpunk: {
    name: "CYBERPUNK",
    font: "'Courier New', monospace",
    msgBg: "rgba(9, 13, 22, 0.82)",
    msgBorder: "#06b6d4",
    msgText: "#cffafe",
    ownerColor: "#f43f5e",
    modColor: "#22d3ee",
    vipColor: "#ec4899",
    authorColor: "#67e8f9"
  },
  
  inferno: {
    name: "INFERNO",
    font: "'Impact', 'Arial Black', sans-serif",
    msgBg: "rgba(31, 9, 9, 0.82)",
    msgBorder: "#f97316",
    msgText: "#ffedd5",
    ownerColor: "#fde047",
    modColor: "#ea580c",
    vipColor: "#fb923c",
    authorColor: "#fed7aa"
  },
  
  emerald: {
    name: "EMERALD",
    font: "'Trebuchet MS', sans-serif",
    msgBg: "rgba(6, 28, 20, 0.82)",
    msgBorder: "#10b981",
    msgText: "#d1fae5",
    ownerColor: "#6ee7b7",
    modColor: "#34d399",
    vipColor: "#a7f3d0",
    authorColor: "#a7f3d0"
  },
  
  royal_gold: {
    name: "ROYAL GOLD",
    font: "'Georgia', serif",
    msgBg: "rgba(28, 22, 8, 0.82)",
    msgBorder: "#eab308",
    msgText: "#fef9c3",
    ownerColor: "#ffffff",
    modColor: "#facc15",
    vipColor: "#fde047",
    authorColor: "#fef08a"
  },
  
  frost: {
    name: "FROST",
    font: "'Segoe UI', sans-serif",
    msgBg: "rgba(8, 27, 41, 0.82)",
    msgBorder: "#38bdf8",
    msgText: "#e0f2fe",
    ownerColor: "#bae6fd",
    modColor: "#0ea5e9",
    vipColor: "#7dd3fc",
    authorColor: "#7dd3fc"
  },
  
  sakura: {
    name: "SAKURA",
    font: "'Comic Sans MS', 'Segoe UI', sans-serif",
    msgBg: "rgba(43, 16, 29, 0.82)",
    msgBorder: "#f472b6",
    msgText: "#fce7f3",
    ownerColor: "#fbcfe8",
    modColor: "#ec4899",
    vipColor: "#f9a8d4",
    authorColor: "#f9a8d4"
  },
  
  toxic: {
    name: "TOXIC",
    font: "'Courier New', monospace",
    msgBg: "rgba(13, 23, 6, 0.82)",
    msgBorder: "#84cc16",
    msgText: "#ecfccb",
    ownerColor: "#bef264",
    modColor: "#a3e635",
    vipColor: "#d9f99d",
    authorColor: "#d9f99d"
  },
  
  blood_moon: {
    name: "BLOOD MOON",
    font: "'Georgia', serif",
    msgBg: "rgba(23, 4, 4, 0.82)",
    msgBorder: "#dc2626",
    msgText: "#fee2e2",
    ownerColor: "#fca5a5",
    modColor: "#ef4444",
    vipColor: "#f87171",
    authorColor: "#f87171"
  },
  
  synthwave: {
    name: "SYNTHWAVE",
    font: "'Verdana', sans-serif",
    msgBg: "rgba(30, 9, 43, 0.82)",
    msgBorder: "#e879f9",
    msgText: "#fae8ff",
    ownerColor: "#22d3ee",
    modColor: "#d946ef",
    vipColor: "#e879f9",
    authorColor: "#f0abfc"
  },
  
  diamond: {
    name: "DIAMOND",
    font: "'Segoe UI', sans-serif",
    msgBg: "rgba(12, 25, 44, 0.82)",
    msgBorder: "#60a5fa",
    msgText: "#dbeafe",
    ownerColor: "#93c5fd",
    modColor: "#3b82f6",
    vipColor: "#93c5fd",
    authorColor: "#bfdbfe"
  },
  
  coffee: {
    name: "COFFEE",
    font: "'Georgia', serif",
    msgBg: "rgba(28, 17, 10, 0.82)",
    msgBorder: "#d97706",
    msgText: "#fef3c7",
    ownerColor: "#fcd34d",
    modColor: "#f59e0b",
    vipColor: "#fbbf24",
    authorColor: "#fde68a"
  },
  
  cosmos: {
    name: "COSMOS",
    font: "'Trebuchet MS', sans-serif",
    msgBg: "rgba(7, 9, 25, 0.82)",
    msgBorder: "#818cf8",
    msgText: "#e0e7ff",
    ownerColor: "#fde047",
    modColor: "#6366f1",
    vipColor: "#818cf8",
    authorColor: "#c7d2fe"
  },
  
  magic: {
    name: "MAGIC",
    font: "'Georgia', serif",
    msgBg: "rgba(25, 11, 46, 0.82)",
    msgBorder: "#a855f7",
    msgText: "#f3e8ff",
    ownerColor: "#e879f9",
    modColor: "#9333ea",
    vipColor: "#c084fc",
    authorColor: "#ddd6fe"
  },
  
  champion: {
    name: "CHAMPION",
    font: "'Impact', sans-serif",
    msgBg: "rgba(21, 8, 8, 0.82)",
    msgBorder: "#ef4444",
    msgText: "#fef2f2",
    ownerColor: "#fca5a5",
    modColor: "#dc2626",
    vipColor: "#f87171",
    authorColor: "#fecaca"
  },
  
  love: {
    name: "LOVE",
    font: "'Comic Sans MS', cursive",
    msgBg: "rgba(46, 11, 29, 0.82)",
    msgBorder: "#f472b6",
    msgText: "#fdf2f8",
    ownerColor: "#f9a8d4",
    modColor: "#ec4899",
    vipColor: "#f472b6",
    authorColor: "#fbcfe8"
  },
  
  phantom: {
    name: "PHANTOM",
    font: "'Courier New', monospace",
    msgBg: "rgba(15, 23, 42, 0.82)",
    msgBorder: "#6366f1",
    msgText: "#e0e7ff",
    ownerColor: "#818cf8",
    modColor: "#4f46e5",
    vipColor: "#6366f1",
    authorColor: "#c7d2fe"
  },
  
  starlight: {
    name: "STARLIGHT",
    font: "'Segoe UI', sans-serif",
    msgBg: "rgba(12, 25, 44, 0.82)",
    msgBorder: "#38bdf8",
    msgText: "#e0f2fe",
    ownerColor: "#7dd3fc",
    modColor: "#0ea5e9",
    vipColor: "#38bdf8",
    authorColor: "#bae6fd"
  },
  
  ocean: {
    name: "OCEAN",
    font: "'Trebuchet MS', sans-serif",
    msgBg: "rgba(6, 28, 41, 0.82)",
    msgBorder: "#0ea5e9",
    msgText: "#ecfeff",
    ownerColor: "#22d3ee",
    modColor: "#0891b2",
    vipColor: "#0ea5e9",
    authorColor: "#a5f3fc"
  },
  
  music_vibe: {
    name: "MUSIC VIBE",
    font: "'Verdana', sans-serif",
    msgBg: "rgba(30, 9, 43, 0.82)",
    msgBorder: "#8b5cf6",
    msgText: "#f5f3ff",
    ownerColor: "#c4b5fd",
    modColor: "#7c3aed",
    vipColor: "#8b5cf6",
    authorColor: "#ddd6fe"
  }
};

// Функция для получения темы по имени
function getChatTheme(themeName) {
  return CHAT_THEMES[themeName] || CHAT_THEMES.default;
}

// Функция для преобразования темы виджета лайков в тему чата
function convertWidgetThemeToChatTheme(widgetTheme) {
  // widgetTheme: { bg, border, text, accent, glow, font }
  // Преобразуем градиентный фон в полупрозрачный твёрдый цвет
  let bgColor = widgetTheme.bg;
  // Если это градиент, берём первый цвет и добавляем прозрачность
  if (bgColor.includes('linear-gradient')) {
    // Пример: linear-gradient(135deg, #140f1d 0%, #241734 100%)
    // Берём первый цвет #140f1d
    const match = bgColor.match(/#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}/);
    if (match) {
      bgColor = match[0];
    }
  }
  
  // Добавляем прозрачность
  if (!bgColor.includes('rgba')) {
    // Преобразуем hex в rgba с прозрачностью
    bgColor = hexToRgba(bgColor, 0.82);
  }
  
  return {
    name: widgetTheme.name || 'Unknown',
    font: widgetTheme.font || "'Segoe UI', sans-serif",
    msgBg: bgColor,
    msgBorder: widgetTheme.border || '#6b7280',
    msgText: widgetTheme.text || '#f3f4f6',
    ownerColor: widgetTheme.accent || '#f59e0b',
    modColor: widgetTheme.glow || '#3b82f6',
    vipColor: widgetTheme.accent || '#ec4899',
    authorColor: widgetTheme.text || '#93c5fd'
  };
}

// Вспомогательная функция для преобразования hex в rgba
function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Экспорт для использования в других файлах
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CHAT_THEMES, getChatTheme, convertWidgetThemeToChatTheme };
}