const crypto = require('crypto');

const SESSION_COOKIE_NAME = 'tsb_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 дней

/**
 * Сравнение строк за постоянное время (защита от timing-атак).
 * @param {string} a
 * @param {string} b
 */
function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Выполняем фиктивное сравнение для выравнивания времени
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function getSessionSecret() {
  return process.env.SESSION_SECRET || process.env.API_SECRET || 'dev-only-fallback-session-secret';
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function createSessionToken(username) {
  const payload = {
    u: username,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  if (!safeCompare(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function getAdminSessionFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  return verifySessionToken(token);
}

function hasValidApiSecret(req) {
  const expectedSecret = String(process.env.API_SECRET || '').trim();
  if (!expectedSecret) return false;

  const headerSecret = req.get('x-api-secret');
  if (headerSecret && safeCompare(headerSecret.trim(), expectedSecret)) {
    return true;
  }

  const authHeader = req.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (safeCompare(bearer, expectedSecret)) {
      return true;
    }
  }

  return false;
}

/**
 * Авторизация для API магазина и администратора (X-API-Secret, Bearer или активная админ-сессия).
 */
function requireApiOrAdminAuth(req, res, next) {
  if (hasValidApiSecret(req)) {
    req.authType = 'api_secret';
    return next();
  }

  const session = getAdminSessionFromRequest(req);
  if (session) {
    req.authType = 'admin_session';
    req.adminUser = session.u;
    return next();
  }

  return res.status(401).json({
    ok: false,
    error: 'Требуется авторизация (X-API-Secret или вход в административную панель).'
  });
}

/**
 * Строгая авторизация только для административной панели (сессия или X-API-Secret).
 */
function requireAdminAuth(req, res, next) {
  return requireApiOrAdminAuth(req, res, next);
}

/**
 * Проверяет секретный токен Telegram Webhook (X-Telegram-Bot-Api-Secret-Token).
 */
function verifyTelegramWebhookSecret(req, res, next) {
  const expected = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (!expected) {
    return res.status(503).json({
      ok: false,
      error: 'TELEGRAM_WEBHOOK_SECRET не настроен на сервере.'
    });
  }

  const received = req.get('x-telegram-bot-api-secret-token') || '';
  if (!received || !safeCompare(received.trim(), expected)) {
    return res.status(403).json({
      ok: false,
      error: 'Недействительный секретный токен Telegram Webhook.'
    });
  }

  return next();
}

module.exports = {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  safeCompare,
  createSessionToken,
  verifySessionToken,
  getAdminSessionFromRequest,
  hasValidApiSecret,
  requireApiOrAdminAuth,
  requireAdminAuth,
  verifyTelegramWebhookSecret
};
