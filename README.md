# Telegram Sales Notification Bot (Webhook)

Полноценный сервис уведомлений владельца магазина о новых продажах в Telegram с использованием **Express.js**, **HTTPS Webhook** (без Long Polling), **SQLite** и современной **административной панели на русском языке**.

## Возможности

- **Мгновенные уведомления в Telegram** при каждом новом заказе (имя и ID клиента, номер заказа, каждый товар с категорией, подкатегорией, ценой за единицу и количеством, общая сумма в `UZS`, способ и статус оплаты, дата и точное время).
- **Строго Webhook** (`POST /webhook/telegram` с проверкой `X-Telegram-Bot-Api-Secret-Token` и дедупликацией `update_id`).
- **Защита от дублирования заказов** по `orderNumber` и `idempotencyKey` на уровне транзакции SQLite. Уведомление отправляется только после успешного сохранения заказа и никогда не дублируется при повторной доставке.
- **Универсальная система категорий**: 18 базовых категорий + подкатегории, а также создание собственных категорий и подкатегорий через панель или API.
- **История клиентов**: автоматическое связывание повторных покупок, хранение всех заказов, товаров, категорий и общей суммы покупок клиента.
- **Команды бота (только для владельца)**: `/start`, `/help`, `/stats`, `/today`, `/month`, `/orders`, `/categories`, `/customers`, `/customer ID`, `/top`.
- **Административная панель**: Дашборд с графиком продаж, Заказы с деталями, Клиенты с историей, Категории, Товары, Статистика продаж, Настройки и управление Webhook.
- **Безопасность**: токены в `.env`, проверка секрета API (`X-API-Secret`), сессии администратора (`HttpOnly` cookie), HTTPS, блокировка сохранения данных банковских карт (PAN/CVV).

---

## Структура проекта

```text
telegram-sales-bot/
├── src/
│   ├── bot/
│   │   ├── commands.js        # Обработка команд Telegram-бота (только владелец)
│   │   ├── notifications.js   # Форматирование и отправка уведомлений о заказах
│   │   └── telegramClient.js  # HTTP-клиент Telegram Bot API (Webhook, без polling)
│   ├── database/
│   │   └── database.js        # SQLite схема и начальное заполнение 18 категорий
│   ├── middleware/
│   │   └── auth.js            # Авторизация API, админ-сессии и проверка секрета Webhook
│   ├── routes/
│   │   ├── webhook.js         # POST /webhook/telegram
│   │   ├── orders.js          # POST/GET /api/orders, детали и статус
│   │   ├── stats.js           # GET /api/stats
│   │   └── admin.js           # Категории, клиенты, товары, авторизация и настройки
│   ├── services/
│   │   ├── categoryService.js # Управление категориями и подкатегориями
│   │   └── orderService.js    # Транзакционное сохранение заказов, история и статистика
│   ├── utils/
│   │   ├── formatters.js      # Форматирование UZS, дат, времени и HTML-экранирование
│   │   └── validators.js      # Валидация заказов, HTTPS URL и запрет данных карт
│   └── server.js              # Точка входа Express (HTTP / HTTPS)
├── public/
│   ├── index.html             # Административная панель (RU)
│   ├── style.css
│   └── app.js
├── scripts/
│   ├── seedTestOrders.js      # Создание тестовых заказов
│   ├── setWebhook.js          # Регистрация HTTPS Webhook в Telegram API
│   └── generateCert.js        # Генерация самоподписанного SSL-сертификата
├── tests/
│   └── app.test.js            # Автоматические интеграционные тесты
├── .env.example
├── package.json
└── README.md
```

---

## Быстрый старт

### 1. Установка зависимостей

```bash
cd telegram-sales-bot
npm install
```

### 2. Настройка `.env`

Скопируйте `.env.example` в `.env` и заполните значения:

```bash
cp .env.example .env
```

Обязательные переменные в `.env`:
- `TELEGRAM_BOT_TOKEN` — токен бота от [@BotFather](https://t.me/BotFather)
- `TELEGRAM_OWNER_ID` — ваш числовой Telegram ID (можно узнать через `@userinfobot`)
- `WEBHOOK_URL` — публичный **HTTPS** URL вида `https://ваш-домен.uz/webhook/telegram`
- `TELEGRAM_WEBHOOK_SECRET` — длинная случайная строка (проверяется в заголовке `X-Telegram-Bot-Api-Secret-Token`)
- `API_SECRET` — секретный ключ для интеграции магазина (`X-API-Secret`)
- `ADMIN_USERNAME` / `ADMIN_PASSWORD` — логин и пароль для входа в админ-панель
- `SESSION_SECRET` — длинная случайная строка для подписи cookie-сессий

### 3. Запуск сервера

```bash
npm start
```

Для разработки с автоперезапуском:

```bash
npm run dev
```

Панель управления будет доступна по адресу `http://localhost:3000` (или `https://...` при включённом `USE_HTTPS=true`).

---

## Настройка HTTPS и Webhook

Telegram принимает Webhook **только по HTTPS**. Есть два способа:

### Вариант A: Reverse Proxy (рекомендуется для продакшена — Nginx / Caddy)

1. Направьте домен (например `bot.example.uz`) на сервер с SSL-сертификатом Let's Encrypt.
2. В Nginx проксируйте запросы на `http://127.0.0.1:3000`:
   ```nginx
   server {
       listen 443 ssl;
       server_name bot.example.uz;

       ssl_certificate /etc/letsencrypt/live/bot.example.uz/fullchain.pem;
       ssl_certificate_key /etc/letsencrypt/live/bot.example.uz/privkey.pem;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-Proto $scheme;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       }
   }
   ```
3. В `.env` оставьте `USE_HTTPS=false`, `TRUST_PROXY=true`, укажите `WEBHOOK_URL=https://bot.example.uz/webhook/telegram`.

### Вариант B: Прямой HTTPS в Node.js или туннель для локального теста (`ngrok` / `cloudflared`)

Для локального тестирования можно поднять HTTPS-туннель:
```bash
ngrok http 3000
```
Скопируйте выданный `https://....ngrok-free.app` и укажите в `.env`:
```env
WEBHOOK_URL=https://xxxx.ngrok-free.app/webhook/telegram
```
Или для локального SSL в Node.js сгенерируйте сертификат (`npm run gen-cert`) и задайте `USE_HTTPS=true`.

### Регистрация Webhook в Telegram

Выполните команду:

```bash
npm run set-webhook
```

Или укажите URL в админ-панели в разделе **Настройки → Настройка HTTPS Webhook Telegram** и нажмите **Установить Webhook**.

---

## Интеграция с магазином (`POST /api/orders`)

Отправляйте POST-запрос при оформлении заказа в магазине:

```bash
curl -X POST https://ваш-домен.uz/api/orders \
  -H "Content-Type: application/json" \
  -H "X-API-Secret: ВАШ_API_SECRET" \
  -d '{
    "orderNumber": "10025",
    "customer": { "id": "123456789", "name": "Ali" },
    "items": [
      {
        "name": "Телевизор Samsung",
        "category": "Электроника",
        "subcategory": "Телевизоры",
        "price": 5500000,
        "quantity": 1
      },
      {
        "name": "Диван",
        "category": "Мебель",
        "subcategory": "Мягкая мебель",
        "price": 3000000,
        "quantity": 1
      }
    ],
    "paymentMethod": "Click",
    "paymentStatus": "Оплачено"
  }'
```

---

## Тестирование

Запуск автоматических интеграционных тестов (проверяют SQLite, все категории, тестовые заказы, mock Telegram Webhook, команды бота, защиту от дублирования, запрет данных банковских карт и авторизацию):

```bash
npm test
```

Заполнение базы демонстрационными заказами (Телевизор Samsung, Диван, Футболка, Холодильник LG, Кроссовки):

```bash
npm run seed
```
