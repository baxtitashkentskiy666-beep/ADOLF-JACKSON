const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Настраиваем изолированное тестовое окружение до импорта server.js
process.env.NODE_ENV = 'test';
process.env.TZ = 'Asia/Tashkent';
process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_BOT_TOKEN_SECRET';
process.env.TELEGRAM_OWNER_ID = '555000111';
process.env.TELEGRAM_WEBHOOK_SECRET = 'test_webhook_secret_token_123';
process.env.API_SECRET = 'test_api_secret_key_123';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD = 'strong_test_password';
process.env.SESSION_SECRET = 'test_session_secret_key_123';
process.env.WEBHOOK_URL = 'https://example.com/webhook/telegram';

const TelegramClient = require('../src/bot/telegramClient');
const { createApp } = require('../src/server');

/**
 * Запускает локальный mock-сервер Telegram Bot API для перехвата и проверки всех исходящих вызовов.
 */
function startMockTelegramServer() {
  const calls = [];
  let messageSeq = 1000;

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const parsed = body ? JSON.parse(body) : {};
      const method = req.url.split('/').pop();
      calls.push({ url: req.url, method, body: parsed });

      res.setHeader('Content-Type', 'application/json');
      if (method === 'sendMessage') {
        messageSeq += 1;
        res.end(JSON.stringify({
          ok: true,
          result: {
            message_id: messageSeq,
            chat: { id: parsed.chat_id },
            text: parsed.text
          }
        }));
        return;
      }
      if (method === 'getWebhookInfo') {
        res.end(JSON.stringify({
          ok: true,
          result: { url: process.env.WEBHOOK_URL, pending_update_count: 0 }
        }));
        return;
      }
      res.end(JSON.stringify({ ok: true, result: true }));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        calls,
        close: () => new Promise((r) => (server.listening ? server.close(r) : r()))
      });
    });
  });
}

function startAppServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r))
      });
    });
  });
}

test('Полный интеграционный тест Telegram Sales Notification Bot (Webhook, SQLite, API, Admin, Categories, Customers)', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsb-test-'));
  const dbPath = path.join(tmpDir, 'test-sales.db');

  const mockTg = await startMockTelegramServer();
  const tgClient = new TelegramClient({
    token: process.env.TELEGRAM_BOT_TOKEN,
    apiBaseUrl: mockTg.baseUrl
  });

  const ctx = createApp({ dbPath, telegramClient: tgClient });
  const srv = await startAppServer(ctx.app);

  t.after(async () => {
    await srv.close();
    await mockTg.close();
    ctx.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const apiHeaders = {
    'Content-Type': 'application/json',
    'X-API-Secret': process.env.API_SECRET
  };

  // 0. Health check
  {
    const res = await fetch(`${srv.baseUrl}/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.mode, 'webhook');
    assert.equal(data.polling, false);
    assert.equal(data.database, 'sqlite-connected');
  }

  // 1. Проверка авторизации API и админ-панели
  {
    const unauth = await fetch(`${srv.baseUrl}/api/orders`);
    assert.equal(unauth.status, 401);

    const loginFail = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' })
    });
    assert.equal(loginFail.status, 401);

    const loginOk = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: process.env.ADMIN_PASSWORD })
    });
    assert.equal(loginOk.status, 200);
    const cookie = loginOk.headers.get('set-cookie').split(';')[0];

    const meRes = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie }
    });
    assert.equal(meRes.status, 200);
    const meData = await meRes.json();
    assert.equal(meData.authenticated, true);
    assert.equal(meData.user.username, 'admin');
  }

  // 2. Проверка 18 базовых категорий и создание собственной категории + подкатегории
  {
    const res = await fetch(`${srv.baseUrl}/api/categories`, { headers: apiHeaders });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.categories.length, 18);

    const createCat = await fetch(`${srv.baseUrl}/api/categories`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({ name: 'Музыкальные инструменты', subcategories: ['Гитары'] })
    });
    assert.equal(createCat.status, 201);
    const created = await createCat.json();
    assert.equal(created.category.name, 'Музыкальные инструменты');
    assert.equal(created.category.subcategories[0].name, 'Гитары');
  }

  // 3. Защита от сохранения данных банковских карт
  {
    const badOrder = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        orderNumber: '99999',
        customer: { id: '111', name: 'Test' },
        items: [{ name: 'Телевизор Samsung', category: 'Электроника', price: 5500000, quantity: 1 }],
        paymentMethod: 'Card',
        cardNumber: '8600123412341234',
        paymentStatus: 'Оплачено'
      })
    });
    assert.equal(badOrder.status, 400);
    const badBody = await badOrder.json();
    assert.equal(badBody.ok, false);
  }

  // 4. Создание тестовых заказов (Телевизор Samsung, Диван, Футболка, Холодильник LG, Кроссовки)
  // Заказ #10025: Телевизор Samsung (Электроника) + Диван (Мебель) для клиента Ali (123456789)
  {
    const res = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        orderNumber: '10025',
        customer: { id: '123456789', name: 'Ali' },
        items: [
          { name: 'Телевизор Samsung', category: 'Электроника', subcategory: 'Телевизоры', price: 5500000, quantity: 1 },
          { name: 'Диван', category: 'Мебель', subcategory: 'Мягкая мебель', price: 3000000, quantity: 1 }
        ],
        paymentMethod: 'Click',
        paymentStatus: 'Оплачено',
        purchasedAt: '2026-12-04T08:08:00.000Z' // 13:08 Asia/Tashkent
      })
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.duplicate, false);
    assert.equal(data.order.orderNumber, '10025');
    assert.equal(data.order.totalAmount, 8500000);
    assert.equal(data.order.purchaseDateDisplay, '04.12.2026');
    assert.equal(data.order.purchaseTimeDisplay, '13:08');
    assert.equal(data.order.telegramNotified, true);
    assert.equal(data.notification.sent, true);

    // Проверяем содержимое уведомления в Telegram
    const sentMsg = mockTg.calls.find((c) => c.method === 'sendMessage');
    assert.ok(sentMsg, 'Telegram sendMessage должен быть вызван');
    assert.equal(sentMsg.body.chat_id, process.env.TELEGRAM_OWNER_ID);
    assert.match(sentMsg.body.text, /НОВАЯ ПОКУПКА!/);
    assert.match(sentMsg.body.text, /Ali/);
    assert.match(sentMsg.body.text, /123456789/);
    assert.match(sentMsg.body.text, /#10025/);
    assert.match(sentMsg.body.text, /Телевизор Samsung/);
    assert.match(sentMsg.body.text, /Электроника/);
    assert.match(sentMsg.body.text, /Телевизоры/);
    assert.match(sentMsg.body.text, /Диван/);
    assert.match(sentMsg.body.text, /Мебель/);
    assert.match(sentMsg.body.text, /8 500 000 сум/);
    assert.match(sentMsg.body.text, /Click/);
    assert.match(sentMsg.body.text, /Оплачено/);
    assert.match(sentMsg.body.text, /04\.12\.2026/);
    assert.match(sentMsg.body.text, /13:08/);
  }

  // 5. Защита от дублирования заказа: повторный POST /api/orders с тем же orderNumber
  {
    const beforeCallsCount = mockTg.calls.length;
    const dupRes = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        orderNumber: '10025',
        customer: { id: '123456789', name: 'Ali' },
        items: [
          { name: 'Телевизор Samsung', category: 'Электроника', price: 5500000, quantity: 1 }
        ],
        paymentMethod: 'Click',
        paymentStatus: 'Оплачено'
      })
    });
    assert.equal(dupRes.status, 200);
    const dupData = await dupRes.json();
    assert.equal(dupData.duplicate, true);
    assert.equal(mockTg.calls.length, beforeCallsCount, 'Повторное уведомление в Telegram НЕ должно отправляться');
  }

  // 6. Создание остальных тестовых заказов (Футболка, Кроссовки, Холодильник LG) + повторная покупка Ali
  {
    const res2 = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        orderNumber: '10026',
        customer: { id: '987654321', name: 'Madina' },
        items: [
          { name: 'Футболка', category: 'Одежда', subcategory: 'Повседневная одежда', price: 180000, quantity: 2 },
          { name: 'Кроссовки', category: 'Обувь', subcategory: 'Кроссовки', price: 650000, quantity: 1 }
        ],
        paymentMethod: 'Payme',
        paymentStatus: 'Оплачено'
      })
    });
    assert.equal(res2.status, 201);

    const res3 = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        orderNumber: '10027',
        customer: { id: '123456789', name: 'Ali' },
        items: [
          { name: 'Холодильник LG', category: 'Бытовая техника', subcategory: 'Холодильники', price: 7200000, quantity: 1 }
        ],
        paymentMethod: 'Uzum',
        paymentStatus: 'Оплачено'
      })
    });
    assert.equal(res3.status, 201);
  }

  // 7. Проверка истории клиента и общей выручки в SQLite
  {
    const custRes = await fetch(`${srv.baseUrl}/api/customers/123456789`, { headers: apiHeaders });
    assert.equal(custRes.status, 200);
    const custData = await custRes.json();
    assert.equal(custData.customer.name, 'Ali');
    assert.equal(custData.customer.totalOrders, 2);
    assert.equal(custData.customer.totalSpent, 15700000); // 8 500 000 + 7 200 000
    assert.equal(custData.orders.length, 2);
    assert.equal(custData.categories.length, 3); // Электроника, Мебель, Бытовая техника

    const statsRes = await fetch(`${srv.baseUrl}/api/stats`, { headers: apiHeaders });
    assert.equal(statsRes.status, 200);
    const stats = await statsRes.json();
    // 8 500 000 + (180 000*2 + 650 000 = 1 010 000) + 7 200 000 = 16 710 000
    assert.equal(stats.overview.totalRevenue, 16710000);
    assert.equal(stats.overview.totalOrders, 3);
    assert.equal(stats.overview.totalItemsSold, 6);
    assert.equal(stats.overview.totalCustomers, 2);
  }

  // 8. Проверка работы Webhook Telegram, секрета, дедупликации update_id, авторизации владельца и всех команд
  {
    // Неверный секрет Webhook -> 403
    const badSecret = await fetch(`${srv.baseUrl}/webhook/telegram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'wrong' },
      body: JSON.stringify({ update_id: 1 })
    });
    assert.equal(badSecret.status, 403);

    const webhookHeaders = {
      'Content-Type': 'application/json',
      'X-Telegram-Bot-Api-Secret-Token': process.env.TELEGRAM_WEBHOOK_SECRET
    };

    // Неавторизованный пользователь Telegram -> отказ
    const unauthUser = await fetch(`${srv.baseUrl}/webhook/telegram`, {
      method: 'POST',
      headers: webhookHeaders,
      body: JSON.stringify({
        update_id: 100,
        message: {
          message_id: 1,
          from: { id: 999999999, first_name: 'Stranger' },
          chat: { id: 999999999, type: 'private' },
          text: '/stats'
        }
      })
    });
    assert.equal(unauthUser.status, 200);
    const unauthBody = await unauthUser.json();
    assert.equal(unauthBody.authorized, false);
    const lastReply = mockTg.calls[mockTg.calls.length - 1];
    assert.match(lastReply.body.text, /Доступ запрещён/);

    // Повторная доставка того же update_id -> игнорируется без повторного ответа
    const beforeDupCalls = mockTg.calls.length;
    const dupUpdate = await fetch(`${srv.baseUrl}/webhook/telegram`, {
      method: 'POST',
      headers: webhookHeaders,
      body: JSON.stringify({
        update_id: 100,
        message: {
          message_id: 1,
          from: { id: 999999999, first_name: 'Stranger' },
          chat: { id: 999999999, type: 'private' },
          text: '/stats'
        }
      })
    });
    assert.equal(dupUpdate.status, 200);
    const dupUpdateBody = await dupUpdate.json();
    assert.equal(dupUpdateBody.duplicate, true);
    assert.equal(mockTg.calls.length, beforeDupCalls);

    // Все команды от авторизованного владельца
    const commandsToTest = [
      ['/start', /Добро пожаловать/],
      ['/help', /Справка по командам/],
      ['/stats', /16 710 000 сум/],
      ['/today', /ПРОДАЖИ ЗА СЕГОДНЯ/],
      ['/month', /ПРОДАЖИ ЗА МЕСЯЦ/],
      ['/orders', /#10027/],
      ['/categories', /КАТЕГОРИИ ТОВАРОВ/],
      ['/customers', /Ali/],
      ['/customer 123456789', /15 700 000 сум/],
      ['/top', /САМЫЕ ПРОДАВАЕМЫЕ ТОВАРЫ/]
    ];

    let updateId = 200;
    for (const [cmdText, expectedPattern] of commandsToTest) {
      updateId += 1;
      const res = await fetch(`${srv.baseUrl}/webhook/telegram`, {
        method: 'POST',
        headers: webhookHeaders,
        body: JSON.stringify({
          update_id: updateId,
          message: {
            message_id: updateId,
            from: { id: Number(process.env.TELEGRAM_OWNER_ID), first_name: 'Owner' },
            chat: { id: Number(process.env.TELEGRAM_OWNER_ID), type: 'private' },
            text: cmdText
          }
        })
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.authorized, true);
      const reply = mockTg.calls[mockTg.calls.length - 1];
      assert.match(reply.body.text, expectedPattern, `Команда ${cmdText} должна вернуть ожидаемый ответ`);
    }
  }

  // 9. Проверка отдачи админ-панели, товаров, настроек и устойчивости при ошибке Telegram API
  {
    const htmlRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.match(htmlText, /Панель управления продажами/);

    const prodRes = await fetch(`${srv.baseUrl}/api/products`, { headers: apiHeaders });
    assert.equal(prodRes.status, 200);
    const prodData = await prodRes.json();
    assert.ok(prodData.products.length >= 5);

    const setRes = await fetch(`${srv.baseUrl}/api/settings`, { headers: apiHeaders });
    assert.equal(setRes.status, 200);
    const setData = await setRes.json();
    assert.equal(setData.security.botTokenConfigured, true);
    assert.equal(JSON.stringify(setData).includes(process.env.TELEGRAM_BOT_TOKEN), false, 'Токен не должен утекать в /api/settings');

    // Проверка идемпотентности по idempotencyKey
    const beforeIdem = mockTg.calls.length;
    const idem1 = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        idempotencyKey: 'idem-key-10028',
        customer: { id: '987654321', name: 'Madina' },
        items: [{ name: 'Кроссовки', category: 'Обувь', subcategory: 'Кроссовки', price: 650000, quantity: 1 }],
        paymentMethod: 'Click',
        paymentStatus: 'Оплачено'
      })
    });
    assert.equal(idem1.status, 201);
    assert.equal(mockTg.calls.length, beforeIdem + 1);

    const idem2 = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        idempotencyKey: 'idem-key-10028',
        customer: { id: '987654321', name: 'Madina' },
        items: [{ name: 'Кроссовки', category: 'Обувь', subcategory: 'Кроссовки', price: 650000, quantity: 1 }],
        paymentMethod: 'Click',
        paymentStatus: 'Оплачено'
      })
    });
    assert.equal(idem2.status, 200);
    const idem2Body = await idem2.json();
    assert.equal(idem2Body.duplicate, true);
    assert.equal(mockTg.calls.length, beforeIdem + 1);

    // Остановка mock Telegram для проверки сохранения заказа при сбое Telegram API
    await mockTg.close();
    const offlineOrder = await fetch(`${srv.baseUrl}/api/orders`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        orderNumber: '10029',
        customer: { id: '777', name: 'Sardor' },
        items: [{ name: 'Диван', category: 'Мебель', price: 3000000, quantity: 1 }],
        paymentMethod: 'Наличные',
        paymentStatus: 'Ожидает оплаты'
      })
    });
    assert.equal(offlineOrder.status, 201);
    const offlineData = await offlineOrder.json();
    assert.equal(offlineData.order.orderNumber, '10029');
    assert.equal(offlineData.order.notificationStatus, 'failed');
    assert.equal(offlineData.notification.sent, false);
  }
});

test('Long Polling и подсказка ID при пустом TELEGRAM_OWNER_ID', async (t) => {
  const { TelegramPoller } = require('../src/bot/polling');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsb-poll-'));
  const dbPath = path.join(tmpDir, 'test-poll.db');

  const prevOwner = process.env.TELEGRAM_OWNER_ID;
  const prevExtra = process.env.TELEGRAM_EXTRA_OWNER_IDS;
  process.env.TELEGRAM_OWNER_ID = '';
  process.env.TELEGRAM_EXTRA_OWNER_IDS = '';

  const sentMessages = [];
  let updatesBatch = [
    {
      update_id: 9001,
      message: {
        message_id: 1,
        from: { id: 42424242, first_name: 'Owner' },
        chat: { id: 42424242, type: 'private' },
        text: '/start'
      }
    }
  ];

  const fakeClient = {
    isConfigured: () => true,
    getMe: async () => ({ id: 9157777409, username: 'taashketndigital_bot', first_name: 'Tashkent Digital school' }),
    deleteWebhook: async () => true,
    setMyCommands: async () => true,
    getUpdates: async (offset) => {
      if (offset && offset > 9001) {
        await new Promise((r) => setTimeout(r, 40));
        return [];
      }
      const out = updatesBatch;
      updatesBatch = [];
      return out;
    },
    sendMessage: async (chatId, text) => {
      sentMessages.push({ chatId, text });
      return { message_id: 777 };
    }
  };

  const ctx = createApp({ dbPath, telegramClient: fakeClient, polling: true });
  const poller = new TelegramPoller({
    db: ctx.db,
    telegramClient: fakeClient,
    commandHandler: ctx.commandHandler
  });

  t.after(() => {
    poller.stop();
    ctx.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.env.TELEGRAM_OWNER_ID = prevOwner;
    process.env.TELEGRAM_EXTRA_OWNER_IDS = prevExtra;
  });

  await poller.start();
  await new Promise((r) => setTimeout(r, 80));
  poller.stop();

  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].chatId, '42424242');
  assert.match(sentMessages[0].text, /42424242/);
  assert.match(sentMessages[0].text, /TELEGRAM_OWNER_ID=42424242/);
});
