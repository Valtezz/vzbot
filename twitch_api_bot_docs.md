# Документация и спецификация Twitch API (Helix + EventSub) для разработки чат-бота

Этот файл предназначен для передачи в контекст AI-ассистента при разработке чат-бота (на Node.js / TypeScript / Python) с функциями:
1. Подключение к чату канала (чтение и отправка сообщений).
2. Изменение названия и категории стрима.
3. Управление баллами канала и наградами (создание, включение/выключение, цена, обработка активаций).

---

## 1. Базовая информация и протоколы Twitch

* **Официальный портал документации**: `https://dev.twitch.tv/docs/`
* **Справочник REST API (Helix)**: `https://dev.twitch.tv/docs/api/reference/`
* **Base URL для REST-запросов**: `https://api.twitch.tv/helix`
* **OAuth сервер**: `https://id.twitch.tv/oauth2`
* **EventSub WebSocket URL**: `wss://eventsub.wss.twitch.tv/ws`
* **Обязательные заголовки для всех запросов к Helix**:
  * `Authorization: Bearer <USER_ACCESS_TOKEN>`
  * `Client-Id: <CLIENT_ID>`
  * `Content-Type: application/json` (для `POST`, `PATCH`, `PUT`)

---

## 2. Авторизация и права доступа (Scopes)

Для работы с чатом, изменением стрима и наградами используется **User Access Token** (Authorization Code Grant Flow).

### Необходимые Scopes:
* **Чат (EventSub / Helix)**:
  * `user:read:chat` — чтение сообщений чата через EventSub (`channel.chat.message`).
  * `user:write:chat` — отправка сообщений через Helix (`POST /chat/messages`).
  * `user:bot` / `channel:bot` — если бот работает от имени отдельного аккаунта-бота.
* **Управление стримом**:
  * `channel:manage:broadcast` — изменение названия (`title`), категории (`game_id`), языка и тегов стрима.
* **Награды за баллы канала (Channel Points)**:
  * `channel:read:redemptions` — просмотр наград и активаций.
  * `channel:manage:redemptions` — управление наградами (создание, изменение, включение/выключение) и смена статуса активаций (`FULFILLED` / `CANCELED`).
  * *Важное ограничение Twitch API*: бот может изменять (`PATCH`) и удалять (`DELETE`) **только те награды, которые были созданы тем же `Client-Id` (приложением)**. Награды, созданные стримером вручную в панели управления Twitch, доступны только для чтения и смены статуса активации, но не для редактирования через API.

### Обновление токена (Refresh Flow):
* Запрос `POST https://id.twitch.tv/oauth2/token` с `grant_type=refresh_token`, `refresh_token`, `client_id`, `client_secret`.
* В ответе возвращаются новые `access_token` и `refresh_token` (старый `refresh_token` при этом становится недействительным).

---

## 3. Подключение к событиям в реальном времени (EventSub WebSocket)

Современный стандарт Twitch для ботов — **EventSub WebSocket** (вместо устаревшего IRC):

1. Подключиться к `wss://eventsub.wss.twitch.tv/ws`.
2. Получить приветственное сообщение `session_welcome` с полем `payload.session.id` (`session_id`) и `keepalive_timeout_seconds`.
3. В течение 10 секунд зарегистрировать подписки через `POST https://api.twitch.tv/helix/eventsub/subscriptions`, передав `transport: { method: "websocket", session_id }`.
4. **Основные типы подписок (`type` и `version`)**:
   * `channel.chat.message` (`version: "1"`) — входящие сообщения чата. Condition: `{ broadcaster_user_id, user_id }`.
   * `channel.channel_points_custom_reward_redemption.add` (`version: "1"`) — активация награды за баллы канала. Condition: `{ broadcaster_user_id }`.
   * `channel.channel_points_custom_reward_redemption.update` (`version: "1"`) — изменение статуса активации награды.
5. Поддерживать соединение: обрабатывать `session_keepalive` и `session_reconnect` (при получении `reconnect_url` открыть новое соединение до закрытия старого).

---

## 4. Спецификация REST-эндпоинтов (Helix)

### Модуль 1: Чат
* **Отправка сообщения в чат**:
  * `POST https://api.twitch.tv/helix/chat/messages`
  * Body:
    ```json
    {
      "broadcaster_id": "123456",
      "sender_id": "123456",
      "message": "Текст сообщения",
      "reply_parent_message_id": "optional-message-uuid"
    }
    ```
* **Проверка прав отправителя в событии `channel.chat.message`**:
  * Поле `event.badges` содержит массив бейджей (`set_id`: `"broadcaster"`, `"moderator"`, `"vip"`). Команды управления стримом и наградами разрешать только при наличии `broadcaster` или `moderator`.

### Модуль 2: Управление названием и категорией стрима
* **Получение информации о канале**:
  * `GET https://api.twitch.tv/helix/channels?broadcaster_id=<ID>`
* **Изменение названия и/или категории стрима**:
  * `PATCH https://api.twitch.tv/helix/channels?broadcaster_id=<ID>`
  * Body (все поля опциональны, передаются только изменяемые):
    ```json
    {
      "title": "Новое название стрима",
      "game_id": "509658",
      "broadcaster_language": "ru"
    }
    ```
  * Ответ: `204 No Content`.
* **Поиск ID категории / игры по названию**:
  * `GET https://api.twitch.tv/helix/search/categories?query=<название_игры>&first=5`
  * Возвращает массив `data` с полями `id` (`game_id`) и `name`. (Например, `509658` — Just Chatting).

### Модуль 3: Управление наградами за баллы канала (Channel Points)
* **Получение списка наград канала**:
  * `GET https://api.twitch.tv/helix/channel_points/custom_rewards?broadcaster_id=<ID>`
  * Опциональный query-параметр: `only_manageable_rewards=true` (вернёт только награды, созданные этим `Client-Id`).
* **Создание новой награды (чтобы бот мог ею управлять)**:
  * `POST https://api.twitch.tv/helix/channel_points/custom_rewards?broadcaster_id=<ID>`
  * Body:
    ```json
    {
      "title": "Название награды",
      "cost": 500,
      "prompt": "Описание для зрителя",
      "is_enabled": true,
      "is_user_input_required": false
    }
    ```
* **Изменение награды (включение, выключение, пауза, изменение цены/названия)**:
  * `PATCH https://api.twitch.tv/helix/channel_points/custom_rewards?broadcaster_id=<ID>&id=<REWARD_ID>`
  * Body (передаются только нужные поля):
    ```json
    {
      "is_enabled": false,
      "is_paused": false,
      "cost": 1000,
      "title": "Обновлённое название"
    }
    ```
* **Подтверждение или отмена (возврат баллов) активации награды**:
  * `PATCH https://api.twitch.tv/helix/channel_points/custom_rewards/redemptions?broadcaster_id=<ID>&reward_id=<REWARD_ID>&id=<REDEMPTION_ID>`
  * Body:
    ```json
    {
      "status": "FULFILLED"
    }
    ```
    *(Значения `status`: `"FULFILLED"` — выполнено, `"CANCELED"` — отменено с возвратом баллов зрителю).*

---

## 5. Рекомендуемые библиотеки (Node.js)

Для Node.js рекомендуется использовать официальный/стандартный стек **Twurple** (`@twurple/auth`, `@twurple/api`, `@twurple/eventsub-ws`), который автоматически управляет обновлением токенов, очередями запросов (rate limits) и переподключением EventSub WebSocket.

---

## 6. Инструкция для AI-ассистента при генерации кода
1. Используй актуальный **Twitch Helix API** (`https://api.twitch.tv/helix`) и **EventSub WebSocket** (`wss://eventsub.wss.twitch.tv/ws`). Не используй устаревшие API v5 (Kraken) или PubSub (отключён Twitch).
2. Во всех запросах к Helix передавай оба заголовка: `Authorization: Bearer <token>` и `Client-Id: <client_id>`.
3. Учитывай ограничение Twitch на управление наградами: редактировать (`PATCH`) можно только награды, созданные тем же приложением (`Client-Id`). Предусмотри в боте команду создания базовых наград или работу с `only_manageable_rewards=true`.
4. Реализуй сохранение обновлённой пары `access_token` + `refresh_token` при срабатывании рефреша, так как Twitch инвалидирует старый `refresh_token` после использования.
