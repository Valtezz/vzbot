import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// PNG иконки в src/icons/ (используются для NW.js окна)
const ICONS_DIR_PNG = path.join(__dirname, 'icons');
// ICO иконки в src/app.nw/icons/ (используются для favicon и header дашборда)
const ICONS_DIR_ICO = path.join(__dirname, 'app.nw', 'icons');
// Иконка для дашборда (favicon + header)
const ICON_DEST_APP = path.join(__dirname, 'app.nw', 'icon.ico');
// Иконка для NW.js окна (PNG)
const ICON_DEST_NW = path.join(__dirname, 'nw-temp', 'icon.png');

/**
 * Определить праздничную иконку по дате
 * Иконка показывается: за 4 дня до праздника, в сам праздник и 4 дня после
 * @param {Date} date - Дата (по умолчанию текущая)
 * @returns {{ name: string, icon: string, label: string, iconPath: string }}
 */
export function getHolidayIcon(date = new Date()) {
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
 * - PNG в src/nw-temp/icon.png (для NW.js окна)
 * - ICO в src/app.nw/icon.ico (для favicon и header дашборда)
 * @param {Date} date - Дата (по умолчанию текущая)
 * @returns {{ icon: string, label: string }}
 */
export function setupHolidayIcon(date = new Date()) {
  const holiday = getHolidayIcon(date);
  
  // Копируем PNG иконку для NW.js окна
  const iconSrcPng = path.join(ICONS_DIR_PNG, holiday.icon + '.png');
  if (fs.existsSync(iconSrcPng)) {
    const nwTempDir = path.dirname(ICON_DEST_NW);
    if (!fs.existsSync(nwTempDir)) {
      fs.mkdirSync(nwTempDir, { recursive: true });
    }
    fs.copyFileSync(iconSrcPng, ICON_DEST_NW);
    console.log(`🎨 Праздничная иконка: ${holiday.label} → icon.png (NW.js)`);
  } else {
    console.warn(`⚠ PNG иконка не найдена: ${iconSrcPng}`);
  }
  
  // Копируем ICO иконку для favicon и header дашборда
  const iconSrcIco = path.join(ICONS_DIR_ICO, holiday.icon + '.ico');
  if (fs.existsSync(iconSrcIco)) {
    fs.copyFileSync(iconSrcIco, ICON_DEST_APP);
  } else {
    console.warn(`⚠ ICO иконка не найдена: ${iconSrcIco}`);
  }
  
  return { icon: holiday.icon, label: holiday.label };
}

/**
 * Получить иконку для конкретного месяца/дня (для планировщика)
 */
export function getIconForDate(month, day) {
  return getHolidayIcon(new Date(2024, month - 1, day));
}
