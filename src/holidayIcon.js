const path = require('path');
const fs = require('fs');
const { getDataDir, getUiDir, getResourceDir } = require('./paths.js');

// __filename and __dirname are available in CommonJS

const APP_NW_DIR = getUiDir();
const DATA_ICONS_DIR = path.join(getDataDir(), 'icons');
const DATA_ICON_ICO = path.join(DATA_ICONS_DIR, 'icon.ico');
const DATA_ICON_PNG = path.join(DATA_ICONS_DIR, 'icon.png');

/** Найти файл иконки в ресурсах (dev: src/icons + src/app.nw/icons, dist: icons/) */
function findIconFile(filename) {
  const candidates = [
    path.join(getResourceDir(), 'icons'),
    path.join(APP_NW_DIR, 'icons'),
    APP_NW_DIR
  ];
  for (const dir of candidates) {
    const filePath = path.join(dir, filename);
    if (fs.existsSync(filePath)) return filePath;
  }
  return null;
}

/**
 * Определить праздничную иконку по дате
 * Иконка показывается: за 4 дня до праздника, в сам праздник и 4 дня после
 * @param {Date} date - Дата (по умолчанию текущая)
 * @returns {{ name: string, icon: string, label: string, iconPath: string }}
 */
function getHolidayIcon(date = new Date()) {
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  
  const holidays = [
    { month: 1,  day: 1,   icon: 'new_year_ico',         label: '🎄 Новый год' },
    { month: 1,  day: 7,   icon: 'christmas_ico',        label: '🎄 Рождество' },
    { month: 2,  day: 23,  icon: 'red_ico',              label: '🎖️ День защитника Отечества' },
    { month: 3,  day: 8,   icon: '8march_ico',           label: '🌸 8 Марта' },
    { month: 5,  day: 1,   icon: '1may_ico',             label: '🌷 Праздник Весны и Труда' },
    { month: 5,  day: 9,   icon: '9may_ico',             label: '🎖️ День Победы' },
    { month: 6,  day: 12,  icon: 'russia_ico',           label: '🇷🇺 День России' },
    { month: 11, day: 4,   icon: 'unite_ico',            label: '🤝 День народного единства' },
  ];
  
  for (const holiday of holidays) {
    // Определяем год праздника (если праздник в январе-марте, а сейчас октябрь-декабрь → следующий год)
    let holidayYear = date.getFullYear();
    if (date.getMonth() >= 9 && holiday.month <= 3) {
      holidayYear++;
    }
    
    const holidayDate = new Date(holidayYear, holiday.month - 1, holiday.day);
    const diffDays = Math.round((today - holidayDate) / (1000 * 60 * 60 * 24));
    
    // -4 = за 4 дня до, 0 = в праздник, +4 = через 4 дня после
    if (diffDays >= -4 && diffDays <= 4) {
      return {
        name: holiday.label,
        icon: holiday.icon,
        iconPath: holiday.icon,
        label: holiday.label,
        daysDiff: diffDays
      };
    }
  }
  
  return {
    name: 'default',
    icon: 'default_ico',
    iconPath: 'default_ico',
    label: '🤖 YtBot'
  };
}

/**
 * Копировать праздничную иконку:
 * - PNG в src/app.nw/icon.png (для NW.js окна)
 * - ICO в src/app.nw/icon.ico (для favicon и header дашборда)
 * @param {Date} date - Дата (по умолчанию текущая)
 * @returns {{ icon: string, label: string }}
 */
function setupHolidayIcon(date = new Date()) {
  const holiday = getHolidayIcon(date);
  const iconName = holiday.icon;

  try {
    if (!fs.existsSync(DATA_ICONS_DIR)) {
      fs.mkdirSync(DATA_ICONS_DIR, { recursive: true });
    }
  } catch (e) {
    console.warn(`⚠ Не удалось создать каталог иконок: ${DATA_ICONS_DIR}: ${e.message}`);
  }

  // Копируем PNG иконку в пользовательский каталог (для routes и как запасной вариант)
  const iconSrcPng = findIconFile(iconName + '.png');
  if (iconSrcPng) {
    try {
      fs.copyFileSync(iconSrcPng, DATA_ICON_PNG);
    } catch (e) {
      console.warn(`⚠ Не удалось сохранить PNG иконку в dataDir: ${e.message}`);
    }
    // Best-effort: обновляем иконку NW.js окна в папке UI, если она доступна для записи
    try {
      const destPng = path.join(APP_NW_DIR, 'icon.png');
      if (path.resolve(iconSrcPng) !== path.resolve(destPng)) {
        fs.copyFileSync(iconSrcPng, destPng);
      }
    } catch (e) {
      // Ресурсная папка может быть read-only — это не критично
    }
    console.log(`🎨 Праздничная иконка: ${holiday.label} → icon.png`);
  } else {
    console.warn(`⚠ PNG иконка не найдена: ${iconName}.png`);
  }

  // Копируем ICO иконку для favicon и header дашборда
  const iconSrcIco = findIconFile(iconName + '.ico');
  if (iconSrcIco) {
    try {
      fs.copyFileSync(iconSrcIco, DATA_ICON_ICO);
    } catch (e) {
      console.warn(`⚠ Не удалось сохранить ICO иконку в dataDir: ${e.message}`);
    }
    try {
      const destIco = path.join(APP_NW_DIR, 'icon.ico');
      if (path.resolve(iconSrcIco) !== path.resolve(destIco)) {
        fs.copyFileSync(iconSrcIco, destIco);
      }
    } catch (e) {
      // Ресурсная папка может быть read-only
    }
  } else {
    console.warn(`⚠ ICO иконка не найдена: ${iconName}.ico`);
  }
  
  return { icon: holiday.icon, label: holiday.label };
}

/**
 * Получить иконку для конкретного месяца/дня (для планировщика)
 */
function getIconForDate(month, day) {
  return getHolidayIcon(new Date(2024, month - 1, day));
}

module.exports = { getHolidayIcon, getIconForDate, setupHolidayIcon };
