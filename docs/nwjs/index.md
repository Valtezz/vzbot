# Документация NW.js — Индекс

Полный дамп официальной документации NW.js из репозитория [nwjs/nw.js](https://github.com/nwjs/nw.js).

## 📂 Структура

### 🚀 For Users (Для пользователей)
Основная документация по использованию NW.js.

| Файл | Описание |
|------|----------|
| [Getting Started.md](For%20Users/Getting%20Started.md) | **Быстрый старт** — как создать первое NW.js приложение за 3 шага |
| [FAQ.md](For%20Users/FAQ.md) | **Часто задаваемые вопросы** — ответы на типичные проблемы |
| [Debugging with DevTools.md](For%20Users/Debugging%20with%20DevTools.md) | **Отладка** — как использовать DevTools для отладки NW.js приложений |
| [Package and Distribute.md](For%20Users/Package%20and%20Distribute.md) | **Сборка и распространение** — как упаковать приложение в .exe/.dmg/.deb |

#### Advanced (Продвинутое)
| Файл | Описание |
|------|----------|
| [Autoupdates.md](For%20Users/Advanced/Autoupdates.md) | Автоматические обновления приложений |
| [Build Flavors.md](For%20Users/Advanced/Build%20Flavors.md) | Различия между SDK и Release версиями NW.js |
| [Content Verification.md](For%20Users/Advanced/Content%20Verification.md) | Проверка контента приложения |
| [Customize Menubar.md](For%20Users/Advanced/Customize%20Menubar.md) | Кастомизация меню приложения |
| [JavaScript Contexts in NW.js.md](For%20Users/Advanced/JavaScript%20Contexts%20in%20NW.js.md) | **Важно!** — контексты JavaScript (background page, renderer, node) |
| [Protect JavaScript Source Code.md](For%20Users/Advanced/Protect%20JavaScript%20Source%20Code.md) | Защита исходного кода JavaScript |
| [Security in NW.js.md](For%20Users/Advanced/Security%20in%20NW.js.md) | Безопасность в NW.js |
| [Support for Mac App Store.md](For%20Users/Advanced/Support%20for%20Mac%20App%20Store.md) | Публикация в Mac App Store |
| [Test with ChromeDriver.md](For%20Users/Advanced/Test%20with%20ChromeDriver.md) | Тестирование с ChromeDriver |
| [Transparent Window.md](For%20Users/Advanced/Transparent%20Window.md) | Прозрачные окна |
| [Use Flash Plugin.md](For%20Users/Advanced/Use%20Flash%20Plugin.md) | Использование Flash плагина |
| [Use NaCl in NW.js.md](For%20Users/Advanced/Use%20NaCl%20in%20NW.js.md) | Использование Native Client |
| [Use Native Node Modules.md](For%20Users/Advanced/Use%20Native%20Node%20Modules.md) | Использование нативных Node модулей (nw-gyp) |

#### Migration (Миграция)
| Файл | Описание |
|------|----------|
| [From 0.12 to 0.13.md](For%20Users/Migration/From%200.12%20to%200.13.md) | Миграция с NW.js 0.12 на 0.13 |

---

### 🔧 References (Справочник API)
Официальная документация по API NW.js.

| Файл | Описание |
|------|----------|
| [Manifest Format.md](References/Manifest%20Format.md) | **КРИТИЧНО!** — формат package.json: все поля (main, bg-script, node-main, window, nodejs и др.) |
| [Window.md](References/Window.md) | **КРИТИЧНО!** — API nw.Window: создание, управление, события, размеры, позиционирование |
| [App.md](References/App.md) | API nw.App: управление приложением, keepRunning, exit, события |
| [Menu.md](References/Menu.md) | API nw.Menu: создание контекстных и выпадающих меню |
| [MenuItem.md](References/MenuItem.md) | API nw.MenuItem: типы элементов меню, события кликов |
| [Tray.md](References/Tray.md) | API nw.Tray: системный трей, иконки, контекстное меню |
| [Shell.md](References/Shell.md) | API nw.Shell: open, copy, move, trash — работа с ОС |
| [Clipboard.md](References/Clipboard.md) | API nw.Clipboard: буфер обмена |
| [Screen.md](References/Screen.md) | API nw.Screen: мониторы, размеры, позиционирование |
| [Shortcut.md](References/Shortcut.md) | API nw.Shortcut: горячие клавиши |
| [Command Line Options.md](References/Command%20Line%20Options.md) | Флаги командной строки NW.js (remote-debugging-port, disable-gpu и др.) |
| [Changes to DOM.md](References/Changes%20to%20DOM.md) | Изменения DOM в NW.js |
| [Changes to Node.md](References/Changes%20to%20Node.md) | Изменения Node.js в NW.js |
| [Chrome Extension APIs.md](References/Chrome%20Extension%20APIs.md) | Поддержка Chrome Extension API |
| [webview Tag.md](References/webview%20Tag.md) | Тег `<webview>` для встраивания страниц |

---

### 👨‍💻 For Developers (Для разработчиков NW.js)
Документация для участников проекта NW.js.

| Файл | Описание |
|------|----------|
| [Building NW.js.md](For%20Developers/Building%20NW.js.md) | Сборка NW.js из исходного кода |
| [Contributing to NW.js.md](For%20Developers/Contributing%20to%20NW.js.md) | Вклад в проект |
| [Contributors of Documents.md](For%20Developers/Contributors%20of%20Documents.md) | Авторы документации |
| [Enable Proprietary Codecs.md](For%20Developers/Enable%20Proprietary%20Codecs.md) | Включение проприетарных кодеков (H.264, AAC) |
| [Repositories.md](For%20Developers/Repositories.md) | Репозитории проекта |
| [Understanding Crash Dump.md](For%20Developers/Understanding%20Crash%20Dump.md) | Анализ crash dump файлов |
| [Writing Documents for NW.js.md](For%20Developers/Writing%20Documents%20for%20NW.js.md) | Написание документации |
| [Writing Test Cases for NW.js.md](For%20Developers/Writing%20Test%20Cases%20for%20NW.js.md) | Написание тестов |

---

## 🎯 Ключевые файлы для проекта

Для работы с NW.js в проекте **ytbot** наиболее важны:

1. **`References/Manifest Format.md`** — описание всех полей `package.json`:
   - `main` — точка входа (HTML или JS)
   - `bg-script` — фоновый скрипт (выполняется в background page)
   - `node-main` — скрипт в Node-контексте до загрузки окна
   - `window` — конфигурация окна (размеры, frame, show, icon и др.)
   - `nodejs: true` — включить Node.js интеграцию
   - `node-remote` — доступ к удалённым модулям

2. **`References/Window.md`** — API для управления окнами:
   - `nw.Window.open()` — открыть новое окно
   - `nw.Window.get()` — получить текущее окно
   - `.hide()`, `.show()`, `.close()` — управление видимостью
   - `.minimize()`, `.maximize()` — управление состоянием

3. **`References/App.md`** — управление приложением:
   - `nw.App.keepRunning = true` — предотвратить закрытие при закрытии окон
   - `nw.App.exit()` — завершить приложение
   - События `nw.App.on('exit', ...)`

4. **`For Users/Advanced/JavaScript Contexts in NW.js.md`** — понимание контекстов:
   - Background page (Node.js + Chromium)
   - Renderer page (Chromium + Node.js если `nodejs: true`)
   - Различия между `bg-script` и `node-main`

5. **`For Users/Package and Distribute.md`** — упаковка в исполняемый файл

---

*Дата скачивания: 19 декабря 2026*
*Источник: https://github.com/nwjs/nw.js (ветка main)*
