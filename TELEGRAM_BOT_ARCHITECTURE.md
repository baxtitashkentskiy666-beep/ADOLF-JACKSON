# Архитектура, интерфейс и логика Telegram-бота MyBazar

## 1. Дизайн и визуальная концепция

### Фирменная палитра (MyBazar Mini App `/tg-app`)
- **Основной фон (глубокий тёмно-синий):** `#071226`, `#0B1933`, `#0F1F3D`
- **Акцентный цвет (бирюзовый):** `#14B8A6`, `#2DD4BF`, `#0D9488`
- **Семантические статусы:**
  - `🟢 Опубликовано` — `#14B8A6`
  - `🟡 На модерации` — `#F59E0B`
  - `🔴 Снято с публикации` — `#F43F5E`
  - `🗃 Перенесено в архив` — `#64748B`

### Навигация бота (Inline Keyboards) и Web App
Главное меню бота (`/start`, кнопка `🏠 Главное меню`) и нижняя панель Web App дублируют ключевые разделы веб-платформы:
1. `🛍 Каталог` (`cat:menu`) — список категорий с подсчётом активных товаров, фильтр `cat:all:0` и карточки товаров (`pr:<id>`) с фото, ценой в UZS и кнопкой `💬 Написать продавцу` (`cs:<id>`).
2. `🔍 Поиск` (`search:prompt`) — поиск по названию, описанию и категории + пагинация (`search:page:<n>`).
3. `📋 Мои заказы` (`orders:list:0`) — история заказов пользователя с деталями (`ov:<orderNumber>`).
4. `🛒 Корзина` (`cart:view`) — синхронизированная корзина, изменение количества, итог в сумах, кнопка быстрого заказа (`checkout:start`) или перехода к `/checkout`.
5. `💬 Связь с продавцом` (`chats:list:0`) — список диалогов и быстрый ответ в чат прямо из Telegram (`cr:<hash>`).
6. `👤 Личный кабинет` (`profile:menu`) — профиль, статус привязки, уведомлений, `📦 Мои объявления` (`mylist:0`), `📊 Проверить остатки` (`mylist:stock`), `❤️ Избранное` (`fav:list:0`).
7. `📱 MyBazar App` (`web_app` → `https://mybazaraistudio.vercel.app/tg-app`) и `🌐 Сайт MyBazar` (`url` → `https://mybazaraistudio.vercel.app/`).

---

## 2. Схема Webhook и API-эндпоинтов

| Метод и путь | Назначение | Аутентификация и защита |
|---|---|---|
| `POST /telegram/webhook` | Приём апдейтов от Telegram Bot API (`message`, `edited_message`, `callback_query`) | Заголовок `X-Telegram-Bot-Api-Secret-Token` (`crypto.timingSafeEqual` с `WEBHOOK_SECRET`), `allowed_updates` задаётся в `setWebhook` |
| `POST /api/bot/webapp/verify` | Проверка сессии Telegram Mini App и загрузка профиля/данных | HMAC-SHA256 проверка `Telegram.WebApp.initData` + проверка `auth_date` (TTL 24 ч) |
| `POST /api/bot/webapp/link` | Безопасная привязка Telegram ID к аккаунту MyBazar в 1 клик из Mini App | `Telegram.WebApp.initData` (HMAC-SHA256) + `Authorization: Bearer <Firebase ID Token>` |
| `GET /api/bot/link-status` | Статус привязки `uid ↔ chat_id` | Firebase ID Token (`RS256` JWKS) + rate limit `20 req/min` |
| `POST /api/bot/link-code` | Генерация одноразового 6-значного кода и deep-link (`?start=link_<tok>`) | Firebase ID Token |
| `POST /api/bot/complete-link` | Завершение привязки при переходе с бота по `?tg_link=<tok>` | Firebase ID Token + одноразовый токен (TTL 10 мин) |
| `POST /api/bot/events/order` | Синхронизация нового заказа покупателю и продавцу в Telegram | Firebase ID Token + проверка `buyerUid == req.user.uid` (или admin) + дедупликация `order:<orderNumber>` |
| `POST /api/bot/events/chat` | Мгновенное push-уведомление собеседнику о сообщении в `/chat` | Firebase ID Token + проверка членства в `chats/{chatId}.participants` и `msg.senderUid == req.user.uid` |
| `POST /api/bot/events/moderation` | Push-уведомление продавцу о модерации (`approve`, `unpublish`, `archive`, `restore`, `reject`) | Firebase ID Token + проверка `isCallerAdmin` (`email_verified` + allowlist/collection `admins`) |
| `GET / POST /api/bot/cart` | Двусторонняя синхронизация корзины | Firebase ID Token |
| `GET / POST /api/bot/favorites` | Двусторонняя синхронизация избранного | Firebase ID Token |
| `POST /api/bot/seller-listings` | Синхронизация объявлений продавца (статусы и остатки) | Firebase ID Token |
| `POST /api/bot/chats-sync` | Синхронизация списка чатов пользователя | Firebase ID Token |

---

## 3. Структуры JSON-запросов и ответов

### 3.1. Telegram Webhook (`POST /telegram/webhook`)
**Заголовок:** `X-Telegram-Bot-Api-Secret-Token: <WEBHOOK_SECRET>`  
**Запрос от Telegram API (`callback_query` или `message`):**
```json
{
  "update_id": 891234567,
  "callback_query": {
    "id": "123456789012345678",
    "from": { "id": 8802497975, "first_name": "Ali", "username": "ali_seller" },
    "message": { "message_id": 42, "chat": { "id": 8802497975, "type": "private" } },
    "data": "orders:list:0"
  }
}
```
**Ответ сервера:** `200 OK` `{ "ok": true }` (при неверном секрете — `401 Unauthorized`).

### 3.2. Верификация Telegram WebApp (`POST /api/bot/webapp/verify`)
**Запрос:**
```json
{
  "initData": "query_id=AAHdF6IQ...&user=%7B%22id%22%3A8802497975...%7D&auth_date=1766041200&hash=..."
}
```
**Ответ (`200 OK`):**
```json
{
  "telegramUser": { "id": "8802497975", "firstName": "Ali", "username": "ali_seller" },
  "linked": true,
  "profile": { "uid": "uid_abc123", "displayName": "Ali", "linkedAt": "2026-12-18T06:50:00.000Z" },
  "catalog": [ ... ],
  "orders": [ ... ],
  "chats": [ ... ],
  "listings": [ ... ],
  "favorites": ["item-1"],
  "cart": [{ "productId": "item-1", "quantity": 1 }]
}
```

### 3.3. Синхронизация заказа (`POST /api/bot/events/order`)
**Запрос (`Authorization: Bearer <Firebase ID Token>`):**
```json
{
  "orderId": "ord-9c6b4d2e-1111-4444-8888-aaaaaaaaaaaa",
  "orderNumber": "MB-482910"
}
```
**Логика с Firestore (`/orders/{orderId}` и `/products/{productId}`):**
Сервер читает заказ токеном покупателя/админа, проверяет владение (`buyerUid === user.uid`), группирует позиции по `sellerUid`, отправляет покупателю статус заказа и каждому продавцу — карточку с контактами покупателя, товарами, суммой и кнопкой прямого ответа `cr:<hash>`.
**Ответ (`200 OK`):**
```json
{
  "ok": true,
  "notified": true,
  "sellersNotified": 1
}
```

### 3.4. Чаты и ответ из бота в Firestore (`POST /api/bot/events/chat` и запись `/chats/{chatId}/messages`)
**Запрос от сайта (`POST /api/bot/events/chat`):**
```json
{
  "chatId": "buyerUid__sellerUid",
  "messageId": "msg-2a8e110c-..."
}
```
**Ответ от бота обратно в Firestore (обработчик `awaiting_chat_reply` / `awaiting_new_chat`):**
1. Записывает документ `/chats/{chatId}/messages/{messageId}`:
```json
{
  "id": "msg-uuid",
  "senderUid": "uid_sender",
  "senderName": "Ali",
  "text": "Товар есть в наличии, доставим сегодня!",
  "type": "text",
  "createdAt": "2026-12-18T07:05:00.000Z"
}
```
2. Обновляет предпросмотр в `/chats/{chatId}` (`lastMessage`, `lastMessageAt`, `updatedAt`) и отправляет push получателю в Telegram.

### 3.5. Уведомления о модерации и статусе (`POST /api/bot/events/moderation`)
**Запрос (`Authorization: Bearer <Admin Firebase ID Token>`):**
```json
{
  "productId": "item-c4a13d50-a915-40e1-875e-da0ca015b719",
  "action": "approve",
  "sellerUid": "O86T2rW2JvXitwfrIuI9DGtnlzc2",
  "title": "Samsung Smart TV",
  "reason": ""
}
```
Допустимые значения `action`: `"approve"` | `"unpublish"` | `"archive"` | `"restore"` | `"reject"`.

---

## 4. Защита запросов от подделки
1. **Webhook Secret Token:** каждый `POST /telegram/webhook` проверяется по заголовку `X-Telegram-Bot-Api-Secret-Token` функцией `timingSafeEqualStr`. Поддельные запросы получают `401 Unauthorized`.
2. **Telegram WebApp `initData` HMAC-SHA256:**
   - Парсятся параметры `URLSearchParams`, исключается `hash`, оставшиеся пары `key=value` сортируются по алфавиту и объединяются через `\n`.
   - Вычисляется ключ: `secret_key = HMAC_SHA256("WebAppData", TELEGRAM_BOT_TOKEN)`.
   - Сравнивается `HMAC_SHA256(secret_key, data_check_string)` с `hash` через `crypto.timingSafeEqual`.
   - Проверяется `auth_date` (не старше 24 часов).
3. **Firebase JWT (JWKS):** все клиентские запросы к `/api/bot/*` проверяют подпись токена публичными ключами Google (`https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com`), `aud` и `iss` проекта `gen-lang-client-0245800940`.
4. **Ограничения доступа и антиспам:** rate limit `20 req/min` на `uid`, проверка `participants` для чатов, `isAdmin` для модерации, лимит 64 байта для `callback_data` и защита от повторных событий в памяти (`MAX_RECENT_EVENTS = 500`).
