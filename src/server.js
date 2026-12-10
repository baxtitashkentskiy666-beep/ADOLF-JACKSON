require('dotenv').config();

const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const express = require('express');

const { createDatabase } = require('./database/database');
const CategoryService = require('./services/categoryService');
const OrderService = require('./services/orderService');
const TelegramClient = require('./bot/telegramClient');
const { NotificationService } = require('./bot/notifications');
const BotCommandHandler = require('./bot/commands');
const { TelegramPoller, BOT_COMMANDS } = require('./bot/polling');

const createWebhookRouter = require('./routes/webhook');
const createOrdersRouter = require('./routes/orders');
const createStatsRouter = require('./routes/stats');
const createAdminRouter = require('./routes/admin');

/**
 * Создаёт и настраивает Express-приложение и все сервисы.
 * @param {object} [options]
 * @param {string} [options.dbPath]
 * @param {TelegramClient} [options.telegramClient]
 */
function createApp(options = {}) {
  const db = createDatabase(options.dbPath);
  const categoryService = new CategoryService(db);
  const orderService = new OrderService(db, categoryService);
  const telegramClient = options.telegramClient || new TelegramClient();
  const notificationService = new NotificationService({ telegramClient, orderService, db });
  const commandHandler = new BotCommandHandler({ telegramClient, orderService, categoryService });
  const pollingEnabled = Boolean(options.polling);

  const app = express();

  if (process.env.TRUST_PROXY === 'true' || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PUBLIC_DOMAIN) {
    app.set('trust proxy', 1);
  }

  // Базовые заголовки безопасности
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  // Статические файлы административной панели
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Проверка работоспособности сервера (GET /health)
  app.get('/health', (req, res) => {
    try {
      db.prepare('SELECT 1 AS ok').get();
      const ordersCount = db.prepare('SELECT COUNT(*) AS cnt FROM orders').get().cnt;
      return res.json({
        ok: true,
        status: 'healthy',
        mode: pollingEnabled ? 'polling' : 'webhook',
        polling: pollingEnabled,
        database: 'sqlite-connected',
        ordersCount,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        status: 'unhealthy',
        error: 'Database check failed'
      });
    }
  });

  // Основные маршруты Webhook и API
  app.use('/webhook', createWebhookRouter({ db, commandHandler }));
  app.use('/api/orders', createOrdersRouter({ orderService, notificationService }));
  app.use('/api/stats', createStatsRouter({ orderService }));
  app.use('/api', createAdminRouter({ db, categoryService, orderService, telegramClient }));

  // Обработка ошибок некорректного JSON
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ ok: false, error: 'Некорректный JSON в теле запроса.' });
    }
    console.error('[Express Error]', err);
    return res.status(500).json({ ok: false, error: 'Внутренняя ошибка сервера.' });
  });

  // SPA fallback для панели управления
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/webhook/')) {
      return res.status(404).json({ ok: false, error: 'Маршрут не найден.' });
    }
    return res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  return {
    app,
    db,
    categoryService,
    orderService,
    telegramClient,
    notificationService,
    commandHandler
  };
}

function getEffectiveWebhookUrl() {
  const explicit = String(process.env.WEBHOOK_URL || '').trim();
  if (explicit) return explicit;
  const railwayDomain = String(process.env.RAILWAY_PUBLIC_DOMAIN || '').trim();
  if (railwayDomain) {
    return `https://${railwayDomain}/webhook/telegram`;
  }
  return '';
}

function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const HOST = process.env.HOST || '0.0.0.0';
  const useHttps = process.env.USE_HTTPS === 'true';
  const webhookUrl = getEffectiveWebhookUrl();
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const hasBotToken = Boolean(botToken && botToken !== 'your_telegram_bot_token_here');
  const shouldUsePolling = !webhookUrl && hasBotToken;

  const context = createApp({ polling: shouldUsePolling });
  const poller = shouldUsePolling
    ? new TelegramPoller({
        db: context.db,
        telegramClient: context.telegramClient,
        commandHandler: context.commandHandler
      })
    : null;
  let server;

  if (useHttps) {
    const keyPath = path.resolve(process.env.SSL_KEY_PATH || './certs/server.key');
    const certPath = path.resolve(process.env.SSL_CERT_PATH || './certs/server.crt');

    if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
      console.error('❌ USE_HTTPS=true, но SSL-сертификаты не найдены:', keyPath, certPath);
      console.error('Сгенерируйте самоподписанный сертификат командой: npm run gen-cert');
      process.exit(1);
    }

    const sslOptions = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath)
    };
    server = https.createServer(sslOptions, context.app);
  } else {
    server = http.createServer(context.app);
  }

  server.listen(PORT, HOST, () => {
    const protocol = useHttps ? 'https' : 'http';
    console.log(`🚀 Сервер Telegram Sales Notification Bot запущен: ${protocol}://${HOST}:${PORT}`);
    if (poller) {
      console.log('📡 Режим бота: Long Polling (WEBHOOK_URL не задан)');
      poller.start();
    } else {
      console.log('📡 Режим бота: Webhook (POST /webhook/telegram) | Long Polling: отключён');
      const shouldAutoRegister =
        Boolean(webhookUrl) &&
        hasBotToken &&
        (process.env.AUTO_SET_WEBHOOK === 'true' || Boolean(process.env.RAILWAY_PUBLIC_DOMAIN));
      if (shouldAutoRegister && webhookUrl.startsWith('https://')) {
        const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
        context.telegramClient
          .setWebhook(webhookUrl, secret)
          .then(() => context.telegramClient.setMyCommands(BOT_COMMANDS).catch(() => {}))
          .then(() => console.log(`✅ Telegram Webhook автоматически зарегистрирован: ${webhookUrl}`))
          .catch((err) => console.error('⚠️ Не удалось автоматически установить Webhook:', err.message));
      } else if (hasBotToken) {
        context.telegramClient.setMyCommands(BOT_COMMANDS).catch(() => {});
      }
    }
    console.log(`🛡  Панель управления: ${protocol}://localhost:${PORT}/`);
    if (!useHttps) {
      console.log('ℹ️  Для продакшена используйте HTTPS (USE_HTTPS=true или reverse-proxy Nginx/Caddy/Railway).');
    }
  });

  const shutdown = () => {
    console.log('\n🛑 Остановка сервера...');
    if (poller) {
      poller.stop();
    }
    server.close(() => {
      context.db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { server, poller, ...context };
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createApp,
  startServer
};
