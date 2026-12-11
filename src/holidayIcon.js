import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ICONS_DIR = path.join(__dirname, 'app.nw', 'icons');
const ICON_DEST = path.join(__dirname, 'app.nw', 'icon.ico');

/**
 * Определить праздничную иконку по дате
 * Иконка показывается: за 4 дня до праздника, в сам праздник и 4 дня после
 * @param {Date} date - Дата (по умолчанию текущая)
 * @returns {{ name: string, icon: string, label: string, iconPath: string }}
 */
export function getHolidayIcon(date = new Date()) {
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  
  const holidays = [
    { month: 1,  day: 1,   icon: 'new_year_ico.ico',       label: '🎄 Новый год' },
    { month: 1,  day: 7,   icon: 'christmas_ico.ico',      label: '🎄 Рождество' },
    { month: 2,  day: 23,  icon: 'red_ico.ico',            label: '🎖️ День защитника Отечества' },
    { month: 3,  day: 8,   icon: '8march_ico.ico',         label: '🌸 8 Марта' },
    { month: 5,  day: 1,   icon: '1may_ico.ico',           label: '🌷 Праздник Весны и Труда' },
    { month: 5,  day: 9,   icon: '9may_ico.ico',           label: '🎖️ День Победы' },
    { month: 6,  day: 12,  icon: 'russia_ico.ico',         label: '🇷🇺 День России' },
    { month: 11, day: 4,   icon: 'unite_ico.ico',          label: '🤝 День народного единства' },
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
        iconPath: path.join(ICONS_DIR, holiday.icon),
        label: holiday.label,
        daysDiff: diffDays
      };
    }
  }
  
  return {
    name: 'default',
    icon: 'default_ico.ico',
    iconPath: path.join(ICONS_DIR, 'default_ico.ico'),
    label: '🤖 YtBot'
  };
}

/**
 * Копировать праздничную иконку в src/app.nw/icon.ico
 * @param {Date} date - Дата (по умолчанию текущая)
 * @returns {{ icon: string, label: string }}
 */
export function setupHolidayIcon(date = new Date()) {
  const holiday = getHolidayIcon(date);
  const iconSrc = path.join(ICONS_DIR, holiday.icon);
  
  if (fs.existsSync(iconSrc)) {
    fs.copyFileSync(iconSrc, ICON_DEST);
    console.log(`🎨 Праздничная иконка: ${holiday.label} → icon.ico`);
    return { icon: holiday.icon, label: holiday.label };
  } else {
    console.warn(`⚠ Иконка не найдена: ${iconSrc}`);
    return { icon: 'default', label: '🤖 YtBot' };
  }
}

/**
 * Получить иконку для конкретного месяца/дня (для планировщика)
 */
export function getIconForDate(month, day) {
  return getHolidayIcon(new Date(2024, month - 1, day));
}
