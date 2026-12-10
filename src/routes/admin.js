const express = require('express');
const {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  safeCompare,
  createSessionToken,
  getAdminSessionFromRequest,
  requireApiOrAdminAuth
} = require('../middleware/auth');
const { validateHttpsWebhookUrl } = require('../utils/validators');

/**
 * Создаёт роутер для авторизации, категорий, клиентов, товаров и настроек админ-панели.
 * @param {object} deps
 * @param {import('better-sqlite3').Database} deps.db
 * @param {import('../services/categoryService')} deps.categoryService
 * @param {import('../services/orderService')} deps.orderService
 * @param {import('../bot/telegramClient')} deps.telegramClient
 */
function createAdminRouter({ db, categoryService, orderService, telegramClient }) {
  const router = express.Router();

  // --- Авторизация администратора ---
  router.post('/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    const expectedUser = String(process.env.ADMIN_USERNAME || 'admin').trim();
    const expectedPass = String(process.env.ADMIN_PASSWORD || '').trim();

    if (!expectedPass) {
      return res.status(503).json({
        ok: false,
        error: 'ADMIN_PASSWORD не настроен в файле .env.'
      });
    }

    if (!safeCompare(username, expectedUser) || !safeCompare(password, expectedPass)) {
      return res.status(401).json({
        ok: false,
        error: 'Неверный логин или пароль.'
      });
    }

    const token = createSessionToken(username);
    const isSecure = req.secure || req.get('x-forwarded-proto') === 'https' || process.env.USE_HTTPS === 'true';

    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecure,
      maxAge: SESSION_TTL_MS,
      path: '/'
    });

    return res.json({
      ok: true,
      user: { username }
    });
  });

  router.post('/auth/logout', (req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return res.json({ ok: true });
  });

  router.get('/auth/me', (req, res) => {
    const session = getAdminSessionFromRequest(req);
    if (!session) {
      return res.status(401).json({ ok: false, authenticated: false });
    }
    return res.json({
      ok: true,
      authenticated: true,
      user: { username: session.u }
    });
  });

  // --- Категории и подкатегории ---
  router.get('/categories', requireApiOrAdminAuth, (req, res) => {
    try {
      const categories = categoryService.listCategories();
      return res.json({ ok: true, categories });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.post('/categories', requireApiOrAdminAuth, (req, res) => {
    try {
      const { name, subcategories } = req.body || {};
      const subs = Array.isArray(subcategories)
        ? subcategories
        : (typeof subcategories === 'string' ? subcategories.split(',').map((s) => s.trim()).filter(Boolean) : []);
      const category = categoryService.createCategory(name, subs);
      return res.status(201).json({ ok: true, category });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.put('/categories/:id', requireApiOrAdminAuth, (req, res) => {
    try {
      const category = categoryService.updateCategory(Number(req.params.id), req.body?.name);
      return res.json({ ok: true, category });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.delete('/categories/:id', requireApiOrAdminAuth, (req, res) => {
    try {
      const result = categoryService.deleteCategory(Number(req.params.id));
      return res.json({ ok: true, ...result });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.post('/categories/:id/subcategories', requireApiOrAdminAuth, (req, res) => {
    try {
      const subcategory = categoryService.createSubcategory(Number(req.params.id), req.body?.name);
      return res.status(201).json({ ok: true, subcategory });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.delete('/subcategories/:id', requireApiOrAdminAuth, (req, res) => {
    try {
      const result = categoryService.deleteSubcategory(Number(req.params.id));
      return res.json({ ok: true, ...result });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  // --- Клиенты и история покупок ---
  router.get('/customers', requireApiOrAdminAuth, (req, res) => {
    try {
      const { search, limit, offset } = req.query;
      const result = orderService.listCustomers({ search, limit, offset });
      return res.json({ ok: true, ...result });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.get('/customers/:id', requireApiOrAdminAuth, (req, res) => {
    try {
      const history = orderService.getCustomerHistory(req.params.id);
      if (!history) {
        return res.status(404).json({ ok: false, error: 'Клиент не найден.' });
      }
      return res.json({ ok: true, ...history });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // --- Товары ---
  router.get('/products', requireApiOrAdminAuth, (req, res) => {
    try {
      const { search, categoryId } = req.query;
      const products = orderService.listProducts({
        search,
        categoryId: categoryId ? Number(categoryId) : null
      });
      return res.json({ ok: true, products });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  router.post('/products', requireApiOrAdminAuth, (req, res) => {
    try {
      const product = orderService.createProduct(req.body || {});
      return res.status(201).json({ ok: true, product });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message });
    }
  });

  // --- Настройки (без утечки токенов и секретов) ---
  router.get('/settings', requireApiOrAdminAuth, (req, res) => {
    const rows = db.prepare('SELECT key, value FROM settings').all();
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return res.json({
      ok: true,
      settings: {
        storeName: map.store_name || 'Мой Магазин',
        currency: map.currency || 'UZS',
        timezone: map.timezone || 'Asia/Tashkent',
        notificationsEnabled: map.notifications_enabled !== 'false'
      },
      security: {
        botTokenConfigured: telegramClient.isConfigured(),
        ownerIdConfigured: Boolean(String(process.env.TELEGRAM_OWNER_ID || '').trim()),
        ownerId: String(process.env.TELEGRAM_OWNER_ID || '').trim() || null,
        webhookSecretConfigured: Boolean(String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim()),
        apiSecretConfigured: Boolean(String(process.env.API_SECRET || '').trim()),
        webhookUrl: String(process.env.WEBHOOK_URL || '').trim() ||
          (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}/webhook/telegram` : null),
        httpsMode: process.env.USE_HTTPS === 'true' || Boolean(process.env.RAILWAY_PUBLIC_DOMAIN)
      }
    });
  });

  router.put('/settings', requireApiOrAdminAuth, (req, res) => {
    const { storeName, timezone, notificationsEnabled } = req.body || {};
    const now = new Date().toISOString();
    const upsert = db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `);

    if (storeName !== undefined) {
      upsert.run('store_name', String(storeName).trim().slice(0, 100) || 'Мой Магазин', now);
    }
    if (timezone !== undefined) {
      upsert.run('timezone', String(timezone).trim().slice(0, 60) || 'Asia/Tashkent', now);
    }
    if (notificationsEnabled !== undefined) {
      upsert.run('notifications_enabled', notificationsEnabled ? 'true' : 'false', now);
    }

    return res.json({ ok: true, message: 'Настройки сохранены.' });
  });

  router.get('/settings/webhook', requireApiOrAdminAuth, async (req, res) => {
    if (!telegramClient.isConfigured()) {
      return res.json({
        ok: true,
        configured: false,
        info: null,
        message: 'TELEGRAM_BOT_TOKEN не задан в .env'
      });
    }

    try {
      const info = await telegramClient.getWebhookInfo();
      return res.json({ ok: true, configured: true, info });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  router.post('/settings/webhook', requireApiOrAdminAuth, async (req, res) => {
    const targetUrl = String(req.body?.url || process.env.WEBHOOK_URL || '').trim();
    const check = validateHttpsWebhookUrl(targetUrl);
    if (!check.valid) {
      return res.status(400).json({ ok: false, error: check.reason });
    }

    const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (!secret || secret.length < 8) {
      return res.status(400).json({
        ok: false,
        error: 'Задайте надёжный TELEGRAM_WEBHOOK_SECRET (минимум 8 символов) в .env.'
      });
    }

    try {
      await telegramClient.setWebhook(check.url, secret);
      const info = await telegramClient.getWebhookInfo();
      return res.json({ ok: true, message: 'HTTPS Webhook успешно зарегистрирован в Telegram.', info });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  return router;
}

module.exports = createAdminRouter;
