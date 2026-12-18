import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {Bot, InlineKeyboard, InputFile, type Context, webhookCallback} from 'grammy';
import type {Request, Response} from 'express';
import {DEFAULT_CATEGORIES} from '../constants/categories';
import {
  appendChatReplyFromTelegram,
  createBotAuthToken,
  createOrderFromTelegramCart,
  consumeWebLinkTokenOrCode,
  findSellerUidInSnapshots,
  getCachedPhotoFileId,
  getProductById,
  getProductPrimaryPhoto,
  getTelegramLinkByChatId,
  getTelegramLinkByUid,
  getUserCart,
  getUserFavoriteProductIds,
  getUserProfile,
  hasServiceAccount,
  isProductAvailableForSale,
  listActiveCatalogProducts,
  listBuyerOrders,
  listSellerProducts,
  listUserChats,
  registerShortRef,
  removeTelegramLinkByChatId,
  resolveShortRef,
  saveTelegramLink,
  saveUserCart,
  setCachedPhotoFileId,
  toggleUserFavorite,
  type FirestoreOrder,
  type FirestoreProduct,
  type TelegramLinkRecord,
} from './firestoreAdmin';

type ConversationStateInput =
  | {step: 'awaiting_link_code'}
  | {step: 'awaiting_search_query'}
  | {step: 'awaiting_chat_reply'; chatId: string}
  | {
      step: 'awaiting_new_chat';
      chatId: string;
      productId: string;
      productTitle: string;
      sellerUid: string;
      sellerName: string;
    }
  | {
      step: 'checkout_name' | 'checkout_phone' | 'checkout_city' | 'checkout_address' | 'checkout_payment';
      fullName?: string;
      phone?: string;
      city?: string;
      address?: string;
    };

type ConversationState = ConversationStateInput & {expiresAtMs: number};

const CITIES = ['Ташкент', 'Самарканд', 'Бухара', 'Наманган', 'Андижан', 'Фергана'];
const PAGE_SIZE = 5;
const FREE_DELIVERY_THRESHOLD = 500_000;
const STANDARD_DELIVERY_FEE = 35_000;
const MAX_RECENT_EVENTS = 500;

const conversationStates = new Map<string, ConversationState>();
const lastBackByChat = new Map<string, string>();
const lastSearchQueryByChat = new Map<string, string>();
const lastFavPageByChat = new Map<string, number>();
const recentEventKeys = new Set<string>();

function encodeCallbackId(prefix: string, rawId: string): string {
  const direct = `${prefix}:${rawId}`;
  if (Buffer.byteLength(direct, 'utf8') <= 58) {
    return direct;
  }
  return registerShortRef(prefix, rawId);
}

function decodeCallbackId(prefix: string, value: string): string {
  const resolved = resolveShortRef(`${prefix}:${value}`) || resolveShortRef(value);
  return resolved || value;
}

async function safeEditOrReply(
  ctx: Context,
  text: string,
  extra: {parse_mode?: 'HTML'; reply_markup?: InlineKeyboard},
): Promise<void> {
  if (ctx.callbackQuery) {
    const msg = ctx.callbackQuery.message;
    const isMediaMessage = Boolean(msg && ('photo' in msg || 'document' in msg || 'video' in msg));
    if (!isMediaMessage) {
      try {
        await ctx.editMessageText(text, extra);
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        if (errMsg.toLowerCase().includes('message is not modified')) {
          return;
        }
      }
    }
  }
  await ctx.reply(text, extra);
}

const DEFAULT_SITE_URL = 'https://mybazaraistudio.vercel.app';

function getEnvConfig() {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const webhookSecret = String(
    process.env.WEBHOOK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || '',
  ).trim();
  const rawPublicUrl = String(
    process.env.PUBLIC_URL ||
      (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : ''),
  ).trim();
  const publicUrl = rawPublicUrl.replace(/\/+$/, '');
  const rawSiteUrl = String(
    process.env.SITE_URL || process.env.FRONTEND_URL || DEFAULT_SITE_URL,
  ).trim();
  const siteUrl = rawSiteUrl.replace(/\/+$/, '');
  return {token, webhookSecret, publicUrl, siteUrl};
}

export function sanitizeLogText(input: unknown): string {
  const {token, webhookSecret} = getEnvConfig();
  let msg = input instanceof Error ? input.message : String(input ?? 'Unknown error');
  if (token) msg = msg.split(token).join('[REDACTED]');
  if (webhookSecret) msg = msg.split(webhookSecret).join('[REDACTED]');
  return msg.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

export interface ValidatedTelegramWebAppUser {
  id: string;
  firstName?: string;
  lastName?: string;
  username?: string;
}

/**
 * Cryptographically validates Telegram.WebApp.initData using HMAC-SHA256
 * with key = HMAC_SHA256("WebAppData", botToken) and enforces a 24h auth_date TTL.
 */
export function validateTelegramWebAppInitData(
  initDataRaw: string,
  overrideBotToken?: string,
): {valid: true; user: ValidatedTelegramWebAppUser} | {valid: false; error: string} {
  const botToken = String(overrideBotToken || process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    return {valid: false, error: 'Bot token is not configured'};
  }
  const clean = String(initDataRaw || '').trim();
  if (!clean) {
    return {valid: false, error: 'Missing initData'};
  }

  const params = new URLSearchParams(clean);
  const providedHash = params.get('hash') || '';
  if (!/^[a-f0-9]{64}$/i.test(providedHash)) {
    return {valid: false, error: 'Invalid initData hash format'};
  }

  const authDateSec = Number(params.get('auth_date') || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDateSec) || authDateSec <= 0 || nowSec - authDateSec > 86_400) {
    return {valid: false, error: 'Expired initData auth_date'};
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`);
    }
  });
  pairs.sort((a, b) => a.localeCompare(b));
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHex = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  if (!timingSafeEqualStr(computedHex.toLowerCase(), providedHash.toLowerCase())) {
    return {valid: false, error: 'Invalid initData signature'};
  }

  const userJson = params.get('user');
  if (!userJson) {
    return {valid: false, error: 'Missing Telegram user in initData'};
  }

  try {
    const parsed = JSON.parse(userJson) as {
      id?: number | string;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
    if (!parsed || parsed.id === undefined || parsed.id === null) {
      return {valid: false, error: 'Invalid Telegram user id'};
    }
    return {
      valid: true,
      user: {
        id: String(parsed.id),
        firstName: typeof parsed.first_name === 'string' ? parsed.first_name : undefined,
        lastName: typeof parsed.last_name === 'string' ? parsed.last_name : undefined,
        username: typeof parsed.username === 'string' ? parsed.username : undefined,
      },
    };
  } catch {
    return {valid: false, error: 'Malformed user payload'};
  }
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatUzs(amount: unknown): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? Math.round(num) : 0;
  return `${new Intl.NumberFormat('ru-RU').format(safe)} сум`;
}

function buildPublicHttpsUrl(relativePath: string): string | null {
  const {siteUrl, publicUrl} = getEnvConfig();
  const base = siteUrl || publicUrl;
  if (!base || !base.startsWith('https://')) {
    return null;
  }
  const clean = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  return `${base}${clean}`;
}

function addUrlButton(
  kb: InlineKeyboard,
  label: string,
  relativePath: string,
): InlineKeyboard {
  const full = buildPublicHttpsUrl(relativePath);
  if (full) {
    return kb.url(label, full);
  }
  return kb;
}

function setChatState(chatId: string, state: ConversationStateInput): void {
  conversationStates.set(chatId, {
    ...state,
    expiresAtMs: Date.now() + 15 * 60_000,
  } as ConversationState);
}

function getChatState(chatId: string): ConversationState | null {
  const st = conversationStates.get(chatId);
  if (!st) return null;
  if (st.expiresAtMs < Date.now()) {
    conversationStates.delete(chatId);
    return null;
  }
  return st;
}

function clearChatState(chatId: string): void {
  conversationStates.delete(chatId);
}

function trackEventKey(key: string): boolean {
  if (recentEventKeys.has(key)) {
    return false;
  }
  recentEventKeys.add(key);
  while (recentEventKeys.size > MAX_RECENT_EVENTS) {
    const oldest = recentEventKeys.values().next().value;
    if (oldest === undefined) break;
    recentEventKeys.delete(oldest);
  }
  return true;
}

function buildBotBackendHttpsUrl(relativePath: string): string | null {
  const {publicUrl} = getEnvConfig();
  if (!publicUrl || !publicUrl.startsWith('https://')) {
    return null;
  }
  const clean = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  return `${publicUrl}${clean}`;
}

function listingStatusBadge(p: FirestoreProduct): {icon: string; label: string} {
  if (p.status === 'unpublished') {
    return {icon: '🔴', label: 'Снято с публикации'};
  }
  const expired = p.expiresAt ? Date.parse(p.expiresAt) <= Date.now() : false;
  if (p.status === 'archived' || expired || (p.is_active && p.stock <= 0)) {
    return {icon: '🗃', label: 'Перенесено в архив'};
  }
  if (p.is_active) {
    return {icon: '🟢', label: 'Опубликовано'};
  }
  return {icon: '🟡', label: 'На модерации'};
}

function buildDirectChatId(uidA: string, uidB: string): string {
  const cleanA = uidA.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  const cleanB = uidB.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  const [first, second] = [cleanA, cleanB].sort();
  return `${first}__${second}`.slice(0, 128);
}

function buildMainMenuKeyboard(linked: TelegramLinkRecord | null): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text('🛍 Каталог', 'cat:menu')
    .text('🔍 Поиск', 'search:prompt')
    .row()
    .text('📋 Мои заказы', 'orders:list:0')
    .text('🛒 Корзина', 'cart:view')
    .row()
    .text('📦 Мои объявления', 'mylist:0')
    .text('❤️ Избранное', 'fav:list:0')
    .row()
    .text('💬 Связь с продавцом', 'chats:list:0')
    .text(linked ? '👤 Личный кабинет' : '🔗 Личный кабинет', 'profile:menu');

  const webAppUrl = buildBotBackendHttpsUrl('/tg-app');
  const siteUrl = buildPublicHttpsUrl('/');
  if (webAppUrl || siteUrl) {
    kb.row();
    if (webAppUrl) {
      kb.webApp('📱 MyBazar App', webAppUrl);
    }
    if (siteUrl) {
      kb.url('🌐 Сайт MyBazar', siteUrl);
    }
  }
  return kb;
}

interface ResolvedTelegramPhoto {
  input: string | InputFile;
  cacheKey: string;
  isFileId: boolean;
}

async function resolveTelegramPhotoInput(
  product: FirestoreProduct,
): Promise<ResolvedTelegramPhoto | null> {
  let raw = product.thumb || product.imageUrl || null;
  if (!raw) {
    raw = await getProductPrimaryPhoto(product.id).catch(() => null);
  }
  if (!raw) return null;

  const trimmed = raw.trim();
  const photoSig = crypto
    .createHash('sha1')
    .update(`${product.id}:${trimmed.length}:${trimmed.slice(0, 128)}`)
    .digest('base64url')
    .slice(0, 12);
  const cacheKey = `${product.id}:${photoSig}`;

  const cachedFileId = getCachedPhotoFileId(cacheKey);
  if (cachedFileId) {
    return {input: cachedFileId, cacheKey, isFileId: true};
  }

  if (trimmed.startsWith('https://')) {
    return {input: trimmed, cacheKey, isFileId: false};
  }

  const base64Match = /^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/i.exec(trimmed);
  if (base64Match) {
    const ext = base64Match[1].toLowerCase() === 'png' ? 'png' : 'jpg';
    const buffer = Buffer.from(base64Match[2], 'base64');
    if (buffer.length > 0 && buffer.length <= 10 * 1024 * 1024) {
      return {input: new InputFile(buffer, `product.${ext}`), cacheKey, isFileId: false};
    }
  }

  if (trimmed.startsWith('/')) {
    const candidates = [
      path.resolve(process.cwd(), 'dist', trimmed.slice(1)),
      path.resolve(process.cwd(), 'public', trimmed.slice(1)),
      path.resolve(process.cwd(), trimmed.slice(1)),
    ];
    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        return {input: new InputFile(filePath), cacheKey, isFileId: false};
      }
    }
    const remote = buildPublicHttpsUrl(trimmed);
    if (remote) return {input: remote, cacheKey, isFileId: false};
  }

  return null;
}

async function requireLinkedAccount(
  ctx: Context,
  chatId: string,
): Promise<TelegramLinkRecord | null> {
  const link = await getTelegramLinkByChatId(chatId);
  if (link) {
    return link;
  }

  const authTok = await createBotAuthToken({
    chatId,
    telegramUsername: ctx.from?.username,
    telegramFirstName: ctx.from?.first_name,
  }).catch(() => null);

  const kb = new InlineKeyboard();
  if (authTok) {
    const authUrl = buildPublicHttpsUrl(`/my-listings?tg_link=${encodeURIComponent(authTok.token)}`);
    if (authUrl) {
      kb.url('🔑 Войти / Регистрация в 1 клик', authUrl).row();
    }
  }
  kb.text('📝 Ввести код с сайта', 'auth:enter_code').row();
  kb.text('🏠 Главное меню', 'menu:home');

  const text = [
    '🔒 <b>Требуется привязка аккаунта MyBazar</b>',
    '',
    'Войдите или зарегистрируйтесь на сайте в один клик по одноразовой ссылке, либо введите код подтверждения из личного кабинета (/my-listings).',
  ].join('\n');

  await safeEditOrReply(ctx, text, {parse_mode: 'HTML', reply_markup: kb});
  return null;
}

async function sendMainMenu(ctx: Context, chatId: string, greetingPrefix?: string): Promise<void> {
  clearChatState(chatId);
  const link = await getTelegramLinkByChatId(chatId);
  const kb = buildMainMenuKeyboard(link);

  const header = greetingPrefix || '🛍 <b>MyBazar — мобильный компаньон маркетплейса</b>';
  const accountLine = link
    ? `✅ Аккаунт привязан: <b>${escapeHtml(link.displayName || 'Пользователь MyBazar')}</b>`
    : '⚠️ Аккаунт не привязан. Нажмите <b>«Привязать аккаунт»</b>, чтобы управлять объявлениями, корзиной, избранным и получать уведомления.';

  const text = [
    header,
    '',
    'Здесь вы можете:',
    '• 🔍 Искать товары по названию и описанию (просто напишите текст в чат)',
    '• 🛍 Выбирать товары по категориям',
    '• 📦 Следить за статусами своих объявлений',
    '• ❤️ Синхронизировать избранное и 🛒 оформлять заказы из корзины',
    '• 🔔 Получать мгновенные уведомления о чатах, заказах и модерации',
    '',
    accountLine,
  ].join('\n');

  await safeEditOrReply(ctx, text, {parse_mode: 'HTML', reply_markup: kb});
}

async function showAuthMenu(ctx: Context, chatId: string): Promise<void> {
  const link = await getTelegramLinkByChatId(chatId);
  const kb = new InlineKeyboard();

  if (link) {
    addUrlButton(kb, '🌐 Личный кабинет на сайте', '/my-listings');
    kb.row()
      .text('🔓 Отвязать аккаунт', 'auth:unlink')
      .row()
      .text('🏠 Главное меню', 'menu:home');

    const text = [
      '🔗 <b>Аккаунт MyBazar привязан</b>',
      '',
      `👤 Профиль: <b>${escapeHtml(link.displayName || 'Пользователь MyBazar')}</b>`,
      `🆔 UID: <code>${escapeHtml(link.uid)}</code>`,
      '🔔 <b>Уведомления о покупках ваших товаров, чатах и модерации: ВКЛЮЧЕНЫ</b>',
    ].join('\n');

    await safeEditOrReply(ctx, text, {parse_mode: 'HTML', reply_markup: kb});
    return;
  }

  const authTok = await createBotAuthToken({
    chatId,
    telegramUsername: ctx.from?.username,
    telegramFirstName: ctx.from?.first_name,
  }).catch(() => null);

  if (authTok) {
    const authUrl = buildPublicHttpsUrl(`/my-listings?tg_link=${encodeURIComponent(authTok.token)}`);
    if (authUrl) {
      kb.url('🔐 Одноразовая ссылка (войти / привязать)', authUrl).row();
    }
  }
  kb.text('🔑 Ввести код подтверждения', 'auth:enter_code').row();
  addUrlButton(kb, '🌐 Открыть /my-listings на сайте', '/my-listings');
  kb.row().text('🏠 Главное меню', 'menu:home');

  const text = [
    '🔗 <b>Привязка аккаунта MyBazar</b>',
    '',
    'Выберите удобный способ:',
    '1. Нажмите <b>«Одноразовая ссылка»</b> — откроется сайт, где можно войти или зарегистрироваться в 1 клик, и Telegram привяжется автоматически.',
    '2. Или сгенерируйте 6-значный код в личном кабинете на сайте (/my-listings) и нажмите <b>«Ввести код подтверждения»</b>.',
  ].join('\n');

  await safeEditOrReply(ctx, text, {parse_mode: 'HTML', reply_markup: kb});
}

async function showCategoryMenu(ctx: Context): Promise<void> {
  const allProducts = await listActiveCatalogProducts(200).catch((): FirestoreProduct[] => []);
  const counts = new Map<string, number>();
  for (const p of allProducts) {
    counts.set(p.categoryId, (counts.get(p.categoryId) || 0) + 1);
  }

  const kb = new InlineKeyboard();
  kb.text(`🛍 Все активные товары (${allProducts.length})`, 'cat:all:0').row();

  DEFAULT_CATEGORIES.forEach((cat, idx) => {
    const cnt = counts.get(cat.id) || 0;
    const label = cnt > 0 ? `${cat.name} (${cnt})` : cat.name;
    kb.text(label, `cat:list:${cat.id}:0`);
    if (idx % 2 === 1) {
      kb.row();
    }
  });
  if (DEFAULT_CATEGORIES.length % 2 === 1) {
    kb.row();
  }
  kb.text('🏠 Главное меню', 'menu:home');

  const text = `🛍 <b>Каталог MyBazar</b>\n\nАктивных товаров на витрине: <b>${allProducts.length}</b>\nВыберите категорию:`;
  await safeEditOrReply(ctx, text, {parse_mode: 'HTML', reply_markup: kb});
}

async function showProductList(
  ctx: Context,
  chatId: string,
  params: {
    title: string;
    products: FirestoreProduct[];
    page: number;
    pagePrefix: string;
    backCallback: string;
    backLabel: string;
  },
): Promise<void> {
  const {title, products, page, pagePrefix, backCallback, backLabel} = params;
  const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = products.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  lastBackByChat.set(chatId, `${pagePrefix}:${safePage}`);

  const kb = new InlineKeyboard();
  if (slice.length === 0) {
    kb.text(backLabel, backCallback).text('🏠 Главное меню', 'menu:home');
    const emptyText = `${title}\n\n😔 По вашему запросу активных товаров не найдено.`;
    await safeEditOrReply(ctx, emptyText, {parse_mode: 'HTML', reply_markup: kb});
    return;
  }

  const lines = [title, ''];
  slice.forEach((p, idx) => {
    const num = safePage * PAGE_SIZE + idx + 1;
    lines.push(
      `${num}. <b>${escapeHtml(p.title)}</b> — <b>${formatUzs(p.price)}</b>\n` +
        `   📂 ${escapeHtml(p.categoryName)} • 👤 ${escapeHtml(p.sellerName)}`,
    );
    kb.text(`${num}. ${p.title.slice(0, 26)}`, encodeCallbackId('pr', p.id)).row();
  });

  if (totalPages > 1) {
    if (safePage > 0) {
      kb.text('⬅️', `${pagePrefix}:${safePage - 1}`);
    }
    kb.text(`${safePage + 1}/${totalPages}`, 'noop');
    if (safePage < totalPages - 1) {
      kb.text('➡️', `${pagePrefix}:${safePage + 1}`);
    }
    kb.row();
  }

  kb.text(backLabel, backCallback).text('🏠 Главное меню', 'menu:home');
  await safeEditOrReply(ctx, lines.join('\n'), {parse_mode: 'HTML', reply_markup: kb});
}

async function showProductCard(
  ctx: Context,
  chatId: string,
  productId: string,
  backCallback?: string,
): Promise<void> {
  const resolvedBack = backCallback || lastBackByChat.get(chatId) || 'cat:menu';
  const [product, link] = await Promise.all([
    getProductById(productId),
    getTelegramLinkByChatId(chatId),
  ]);
  if (!product || !isProductAvailableForSale(product)) {
    const kb = new InlineKeyboard()
      .text('◀️ Назад', resolvedBack)
      .text('🏠 Главное меню', 'menu:home');
    await ctx.reply(
      '⚠️ К сожалению, этот товар уже продан, снят с публикации или временно недоступен.',
      {reply_markup: kb},
    );
    return;
  }

  const [favIds, photo] = await Promise.all([
    link ? getUserFavoriteProductIds(link.uid).catch((): string[] => []) : Promise.resolve([]),
    resolveTelegramPhotoInput(product),
  ]);
  const isFav = favIds.includes(product.id);

  const condLabel = product.condition === 'used' ? 'Б/У' : 'Новый';
  const desc = product.description
    ? `\n\n${escapeHtml(product.description.slice(0, 320))}${product.description.length > 320 ? '...' : ''}`
    : '';

  const caption = [
    `🛍 <b>${escapeHtml(product.title)}</b>`,
    '',
    `💰 Цена: <b>${formatUzs(product.price)}</b>`,
    `📂 Категория: ${escapeHtml(product.categoryName)}`,
    `✨ Состояние: ${condLabel}`,
    `📦 В наличии: ${product.stock} шт.`,
    `👤 Продавец: ${escapeHtml(product.sellerName)}${desc}`,
  ].join('\n');

  const kb = new InlineKeyboard();
  addUrlButton(kb, '🌐 Открыть на сайте', `/product/${product.id}`);
  kb.row()
    .text('🛒 В корзину', encodeCallbackId('ca', product.id))
    .text(isFav ? '💔 Из избранного' : '❤️ В избранное', encodeCallbackId('ft', product.id));
  if (product.sellerUid) {
    kb.row().text('💬 Написать продавцу', encodeCallbackId('cs', product.id));
  }
  kb.row()
    .text('◀️ Назад', resolvedBack)
    .text('🏠 Главное меню', 'menu:home');

  if (photo) {
    if (!photo.isFileId) {
      void ctx.replyWithChatAction('upload_photo').catch(() => {});
    }
    try {
      const sent = await ctx.replyWithPhoto(photo.input, {
        caption,
        parse_mode: 'HTML',
        reply_markup: kb,
      });
      const bestPhoto = sent.photo?.[sent.photo.length - 1];
      if (!photo.isFileId && bestPhoto?.file_id) {
        setCachedPhotoFileId(photo.cacheKey, bestPhoto.file_id);
      }
      return;
    } catch (err) {
      console.error('Telegram replyWithPhoto fallback:', sanitizeLogText(err));
    }
  }

  await ctx.reply(caption, {parse_mode: 'HTML', reply_markup: kb});
}

async function showMyListings(ctx: Context, chatId: string, page = 0): Promise<void> {
  const link = await requireLinkedAccount(ctx, chatId);
  if (!link) return;

  const listings = await listSellerProducts(link.uid);
  const kb = new InlineKeyboard();

  if (listings.length === 0) {
    addUrlButton(kb, '➕ Подать объявление на сайте', '/sell');
    kb.row();
    addUrlButton(kb, '🔄 Синхронизировать с /my-listings', '/my-listings');
    kb.row().text('🏠 Главное меню', 'menu:home');
    const text =
      '📦 <b>Мои объявления</b>\n\nУ вас пока нет объявлений в MyBazar (или откройте раздел «Мои объявления» на сайте для синхронизации статусов модерации).';
    await safeEditOrReply(ctx, text, {parse_mode: 'HTML', reply_markup: kb});
    return;
  }

  const totalPages = Math.max(1, Math.ceil(listings.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = listings.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const lines = [`📦 <b>Мои объявления (${listings.length})</b>`, ''];
  slice.forEach((item, idx) => {
    const num = safePage * PAGE_SIZE + idx + 1;
    const st = listingStatusBadge(item);
    const reasonLine =
      item.status === 'unpublished'
        ? `\n   ❗ Причина снятия: <i>${escapeHtml(item.unpublishReason || 'Не указана')}</i>`
        : '';
    lines.push(
      `${num}. <b>${escapeHtml(item.title)}</b> — ${formatUzs(item.price)}\n` +
        `   ${st.icon} ${st.label} • Остаток: <b>${item.stock} шт.</b>${reasonLine}`,
    );
    kb.text(`${st.icon} ${item.title.slice(0, 26)}`, encodeCallbackId('ml', item.id)).row();
  });

  if (totalPages > 1) {
    if (safePage > 0) kb.text('⬅️', `mylist:${safePage - 1}`);
    kb.text(`${safePage + 1}/${totalPages}`, 'noop');
    if (safePage < totalPages - 1) kb.text('➡️', `mylist:${safePage + 1}`);
    kb.row();
  }

  kb.text('📊 Проверить остатки', 'mylist:stock');
  addUrlButton(kb, '✏️ На сайте', '/my-listings');
  kb.row().text('👤 Личный кабинет', 'profile:menu').text('🏠 Главное меню', 'menu:home');

  await safeEditOrReply(ctx, lines.join('\n'), {parse_mode: 'HTML', reply_markup: kb});
}

async function showSellerStockCheck(ctx: Context, chatId: string): Promise<void> {
  const link = await requireLinkedAccount(ctx, chatId);
  if (!link) return;

  const listings = await listSellerProducts(link.uid);
  const kb = new InlineKeyboard();

  if (listings.length === 0) {
    addUrlButton(kb, '➕ Подать объявление', '/sell');
    kb.row().text('◀️ Мои объявления', 'mylist:0').text('🏠 Главное меню', 'menu:home');
    await safeEditOrReply(ctx, '📊 <b>Проверка остатков</b>\n\nОбъявлений пока нет.', {
      parse_mode: 'HTML',
      reply_markup: kb,
    });
    return;
  }

  const lines = [`📊 <b>Остатки по вашим объявлениям (${listings.length})</b>`, ''];
  listings.slice(0, 15).forEach((item, idx) => {
    const st = listingStatusBadge(item);
    const stockBadge = item.stock <= 0 ? '⚠️ 0 шт. (закончился)' : `${item.stock} шт.`;
    lines.push(
      `${idx + 1}. ${st.icon} <b>${escapeHtml(item.title)}</b> — <b>${stockBadge}</b> (${formatUzs(item.price)})`,
    );
  });

  addUrlButton(kb, '✏️ Обновить остатки на сайте', '/my-listings');
  kb.row().text('◀️ Назад к объявлениям', 'mylist:0').text('🏠 Главное меню', 'menu:home');

  await safeEditOrReply(ctx, lines.join('\n'), {parse_mode: 'HTML', reply_markup: kb});
}

async function showOrdersList(ctx: Context, chatId: string, page = 0): Promise<void> {
  const link = await requireLinkedAccount(ctx, chatId);
  if (!link) return;

  const orders = await listBuyerOrders(link.uid);
  const kb = new InlineKeyboard();

  if (orders.length === 0) {
    kb.text('🛍 Перейти в каталог', 'cat:menu').row();
    const webAppUrl = buildBotBackendHttpsUrl('/tg-app');
    if (webAppUrl) kb.webApp('📱 Открыть MyBazar App', webAppUrl).row();
    kb.text('👤 Личный кабинет', 'profile:menu').text('🏠 Главное меню', 'menu:home');
    await safeEditOrReply(
      ctx,
      '📋 <b>Мои заказы</b>\n\nУ вас пока нет оформленных заказов.',
      {parse_mode: 'HTML', reply_markup: kb},
    );
    return;
  }

  const totalPages = Math.max(1, Math.ceil(orders.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = orders.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const lines = [`📋 <b>Мои заказы (${orders.length})</b>`, ''];
  slice.forEach((ord, idx) => {
    const num = safePage * PAGE_SIZE + idx + 1;
    const dateStr = ord.createdAt
      ? new Date(ord.createdAt).toLocaleDateString('ru-RU')
      : '';
    lines.push(
      `${num}. <code>${escapeHtml(ord.orderNumber)}</code> — <b>${formatUzs(ord.total)}</b>\n` +
        `   🟢 ${escapeHtml(ord.status === 'confirmed' ? 'Подтверждён' : ord.status)}${dateStr ? ` • ${dateStr}` : ''}`,
    );
    kb.text(`📦 Заказ ${ord.orderNumber}`, encodeCallbackId('ov', ord.orderNumber)).row();
  });

  if (totalPages > 1) {
    if (safePage > 0) kb.text('⬅️', `orders:list:${safePage - 1}`);
    kb.text(`${safePage + 1}/${totalPages}`, 'noop');
    if (safePage < totalPages - 1) kb.text('➡️', `orders:list:${safePage + 1}`);
    kb.row();
  }

  kb.text('👤 Личный кабинет', 'profile:menu').text('🏠 Главное меню', 'menu:home');
  await safeEditOrReply(ctx, lines.join('\n'), {parse_mode: 'HTML', reply_markup: kb});
}

async function showOrderDetail(ctx: Context, chatId: string, orderNumber: string): Promise<void> {
  const link = await requireLinkedAccount(ctx, chatId);
  if (!link) return;

  const orders = await listBuyerOrders(link.uid);
  const order = orders.find((o) => o.orderNumber === orderNumber || o.id === orderNumber);
  const kb = new InlineKeyboard()
    .text('◀️ К заказам', 'orders:list:0')
    .text('🏠 Главное меню', 'menu:home');

  if (!order) {
    await safeEditOrReply(ctx, '❌ Заказ не найден.', {reply_markup: kb});
    return;
  }

  const text = ['📋 <b>Детали заказа</b>', '', ...formatOrderSummaryLines(order)].join('\n');
  await safeEditOrReply(ctx, text, {parse_mode: 'HTML', reply_markup: kb});
}

async function showChatsList(ctx: Context, chatId: string, page = 0): Promise<void> {
  const link = await requireLinkedAccount(ctx, chatId);
  if (!link) return;

  const chats = await listUserChats(link.uid);
  const kb = new InlineKeyboard();

  if (chats.length === 0) {
    kb.text('🛍 Выбрать товар в каталоге', 'cat:menu').row();
    addUrlButton(kb, '💬 Открыть чаты на сайте', '/chat');
    kb.row().text('🏠 Главное меню', 'menu:home');
    await safeEditOrReply(
      ctx,
      '💬 <b>Связь с продавцом</b>\n\nУ вас пока нет активных диалогов.\nОткройте любой товар в каталоге и нажмите <b>«💬 Написать продавцу»</b>!',
      {parse_mode: 'HTML', reply_markup: kb},
    );
    return;
  }

  const totalPages = Math.max(1, Math.ceil(chats.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = chats.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const lines = [`💬 <b>Связь с продавцами и покупателями (${chats.length})</b>`, ''];
  slice.forEach((c, idx) => {
    const num = safePage * PAGE_SIZE + idx + 1;
    const partnerName = c.buyerUid === link.uid ? c.sellerName : c.buyerName;
    lines.push(
      `${num}. <b>${escapeHtml(partnerName)}</b> — ${escapeHtml(c.lastProductTitle)}\n` +
        `   <i>«${escapeHtml(c.lastMessage.slice(0, 70))}»</i>`,
    );
    kb.text(`💬 Ответить: ${partnerName.slice(0, 18)}`, encodeCallbackId('cr', c.id)).row();
  });

  if (totalPages > 1) {
    if (safePage > 0) kb.text('⬅️', `chats:list:${safePage - 1}`);
    kb.text(`${safePage + 1}/${totalPages}`, 'noop');
    if (safePage < totalPages - 1) kb.text('➡️', `chats:list:${safePage + 1}`);
    kb.row();
  }

  addUrlButton(kb, '🌐 Все чаты на сайте', '/chat');
  kb.row().text('👤 Личный кабинет', 'profile:menu').text('🏠 Главное меню', 'menu:home');
  await safeEditOrReply(ctx, lines.join('\n'), {parse_mode: 'HTML', reply_markup: kb});
}

async function showProfileMenu(ctx: Context, chatId: string): Promise<void> {
  const link = await getTelegramLinkByChatId(chatId);
  const kb = new InlineKeyboard()
    .text('📋 Мои заказы', 'orders:list:0')
    .text('🛒 Корзина', 'cart:view')
    .row()
    .text('📦 Мои объявления', 'mylist:0')
    .text('📊 Остатки', 'mylist:stock')
    .row()
    .text('❤️ Избранное', 'fav:list:0')
    .text('💬 Чаты', 'chats:list:0')
    .row()
    .text(link ? '🔗 Аккаунт привязан' : '🔗 Привязать аккаунт', 'auth:menu');

  const webAppUrl = buildBotBackendHttpsUrl('/tg-app');
  if (webAppUrl) {
    kb.webApp('📱 MyBazar App', webAppUrl);
  }
  kb.row().text('🏠 Главное меню', 'menu:home');

  const text = link
    ? [
        '👤 <b>Личный кабинет MyBazar</b>',
        '',
        `✅ Профиль: <b>${escapeHtml(link.displayName || 'Пользователь MyBazar')}</b>`,
        `🆔 UID: <code>${escapeHtml(link.uid)}</code>`,
        '🔔 Push-уведомления (заказы, чаты, модерация): <b>ВКЛЮЧЕНЫ</b>',
        '',
        'Выберите нужный раздел:',
      ].join('\n')
    : [
        '👤 <b>Личный кабинет MyBazar</b>',
        '',
        '⚠️ Аккаунт MyBazar ещё не привязан к Telegram.',
        'Нажмите <b>«🔗 Привязать аккаунт»</b> или откройте <b>«📱 MyBazar App»</b> для входа в 1 клик.',
      ].join('\n');

  await safeEditOrReply(ctx, text, {parse_mode: 'HTML', reply_markup: kb});
}

async function showMyListingDetail(
  ctx: Context,
  chatId: string,
  productId: string,
): Promise<void> {
  const link = await requireLinkedAccount(ctx, chatId);
  if (!link) return;

  const listings = await listSellerProducts(link.uid).catch((): FirestoreProduct[] => []);
  const product = listings.find((p) => p.id === productId) || (await getProductById(productId));
  if (!product || product.sellerUid !== link.uid) {
    const kb = new InlineKeyboard()
      .text('◀️ Назад к объявлениям', 'mylist:0')
      .text('🏠 Главное меню', 'menu:home');
    await safeEditOrReply(ctx, '❌ Объявление не найдено или было удалено.', {reply_markup: kb});
    return;
  }

  const st = listingStatusBadge(product);
  const lines = [
    `📦 <b>${escapeHtml(product.title)}</b>`,
    '',
    `Статус: ${st.icon} <b>${st.label}</b>`,
    `💰 Цена: <b>${formatUzs(product.price)}</b>`,
    `📂 Категория: ${escapeHtml(product.categoryName)}`,
    `📦 Остаток: ${product.stock} шт.`,
  ];

  if (product.status === 'unpublished') {
    lines.push(
      '',
      `🔴 <b>Причина снятия администратором:</b>\n${escapeHtml(product.unpublishReason || 'Не указана')}`,
    );
  }

  const kb = new InlineKeyboard();
  addUrlButton(kb, '✏️ Редактировать на сайте', '/my-listings');
  if (product.is_active && product.status !== 'unpublished') {
    addUrlButton(kb, '🌐 Открыть на сайте', `/product/${product.id}`);
  }
  kb.row().text('◀️ Назад', 'mylist:0').text('🏠 Главное меню', 'menu:home');

  await safeEditOrReply(ctx, lines.join('\n'), {parse_mode: 'HTML', reply_markup: kb});
}

async function showFavorites(ctx: Context, chatId: string, page = 0): Promise<void> {
  const link = await requireLinkedAccount(ctx, chatId);
  if (!link) return;

  const favIds = await getUserFavoriteProductIds(link.uid);
  const kb = new InlineKeyboard();

  if (favIds.length === 0) {
    kb.text('🛍 Перейти в каталог', 'cat:menu').row();
    addUrlButton(kb, '🌐 Избранное на сайте', '/favorites');
    kb.row().text('🏠 Главное меню', 'menu:home');
    const emptyText = '❤️ <b>Избранное</b>\n\nУ вас пока нет сохранённых товаров.';
    await safeEditOrReply(ctx, emptyText, {parse_mode: 'HTML', reply_markup: kb});
    return;
  }

  const totalPages = Math.max(1, Math.ceil(favIds.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  lastBackByChat.set(chatId, `fav:list:${safePage}`);
  lastFavPageByChat.set(chatId, safePage);
  const sliceIds = favIds.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const loaded = await Promise.all(sliceIds.map((id) => getProductById(id).catch(() => null)));

  const lines = [`❤️ <b>Избранное (${favIds.length})</b>`, ''];
  sliceIds.forEach((pid, idx) => {
    const num = safePage * PAGE_SIZE + idx + 1;
    const p = loaded[idx];
    if (!p || !isProductAvailableForSale(p)) {
      lines.push(`${num}. ❌ <i>Товар продан или недоступен</i>`);
      kb.text(`🗑 Убрать #${num}`, encodeCallbackId('fd', pid)).row();
    } else {
      lines.push(`${num}. <b>${escapeHtml(p.title)}</b> — <b>${formatUzs(p.price)}</b>`);
      kb.text(`🔍 ${p.title.slice(0, 20)}`, encodeCallbackId('pr', p.id))
        .text('🛒 В корзину', encodeCallbackId('ca', p.id))
        .text('💔', encodeCallbackId('fd', p.id))
        .row();
    }
  });

  if (totalPages > 1) {
    if (safePage > 0) kb.text('⬅️', `fav:list:${safePage - 1}`);
    kb.text(`${safePage + 1}/${totalPages}`, 'noop');
    if (safePage < totalPages - 1) kb.text('➡️', `fav:list:${safePage + 1}`);
    kb.row();
  }

  addUrlButton(kb, '🌐 Избранное на сайте', '/favorites');
  kb.row().text('🏠 Главное меню', 'menu:home');

  await safeEditOrReply(ctx, lines.join('\n'), {parse_mode: 'HTML', reply_markup: kb});
}

async function showCart(ctx: Context, chatId: string): Promise<void> {
  const link = await requireLinkedAccount(ctx, chatId);
  if (!link) return;

  lastBackByChat.set(chatId, 'cart:view');
  const entries = await getUserCart(link.uid);
  const kb = new InlineKeyboard();

  if (entries.length === 0) {
    kb.text('🛍 Перейти в каталог', 'cat:menu').row();
    addUrlButton(kb, '🌐 Корзина на сайте', '/cart');
    kb.row().text('🏠 Главное меню', 'menu:home');
    const emptyText = '🛒 <b>Ваша корзина пуста</b>\n\nДобавляйте товары на сайте или прямо здесь в каталоге!';
    await safeEditOrReply(ctx, emptyText, {parse_mode: 'HTML', reply_markup: kb});
    return;
  }

  const products = await Promise.all(entries.map((e) => getProductById(e.productId).catch(() => null)));
  let subtotal = 0;
  let availableCount = 0;
  const lines = ['🛒 <b>Ваша корзина</b>', ''];

  entries.forEach((entry, idx) => {
    const num = idx + 1;
    const p = products[idx];
    if (!p || !isProductAvailableForSale(p)) {
      lines.push(`${num}. ⚠️ <i>${escapeHtml(p?.title || entry.productId)} — продан или недоступен</i>`);
      kb.text(`🗑 Удалить #${num}`, encodeCallbackId('crrm', entry.productId)).row();
    } else {
      const qty = Math.min(entry.quantity, p.stock);
      const lineTotal = Math.round(p.price * qty);
      subtotal += lineTotal;
      availableCount += 1;
      lines.push(
        `${num}. <b>${escapeHtml(p.title)}</b>\n` +
          `   ${formatUzs(p.price)} × ${qty} = <b>${formatUzs(lineTotal)}</b>`,
      );
      kb.text(`➖`, encodeCallbackId('crdec', p.id))
        .text(`${qty} шт.`, encodeCallbackId('pr', p.id))
        .text(`➕`, encodeCallbackId('crinc', p.id))
        .text(`🗑`, encodeCallbackId('crrm', p.id))
        .row();
    }
  });

  const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD || subtotal === 0 ? 0 : STANDARD_DELIVERY_FEE;
  const total = subtotal + deliveryFee;

  lines.push(
    '',
    `Подытог: ${formatUzs(subtotal)}`,
    `Доставка: ${deliveryFee === 0 ? 'Бесплатно' : formatUzs(deliveryFee)}`,
    `💰 <b>Итого: ${formatUzs(total)}</b>`,
  );

  if (availableCount > 0) {
    kb.text('⚡ Быстрый заказ', 'checkout:start').row();
  }
  addUrlButton(kb, '🌐 Перейти к оформлению (/checkout)', '/checkout');
  kb.row()
    .text('🧹 Очистить корзину', 'cart:clear')
    .row()
    .text('◀️ Назад в каталог', 'cat:menu')
    .text('🏠 Главное меню', 'menu:home');

  await safeEditOrReply(ctx, lines.join('\n'), {parse_mode: 'HTML', reply_markup: kb});
}

// --- Push Notification Formatters & Senders ---

function formatOrderSummaryLines(order: FirestoreOrder): string[] {
  const paymentLabel =
    order.paymentMethod === 'card' ? 'Банковская карта' : 'Наличные при получении';
  const itemLines = order.items.map(
    (it, i) => `${i + 1}. ${escapeHtml(it.title)} × ${it.quantity} — ${formatUzs(it.lineTotal)}`,
  );
  return [
    `📦 Заказ: <code>${escapeHtml(order.orderNumber)}</code>`,
    `👤 Получатель: ${escapeHtml(order.fullName)}`,
    `📍 Адрес: ${escapeHtml(order.city)}, ${escapeHtml(order.address)}`,
    `💳 Оплата: ${paymentLabel}`,
    '',
    '<b>Состав:</b>',
    ...itemLines,
    '',
    `💰 <b>Сумма: ${formatUzs(order.total)}</b>`,
  ];
}

export class MyBazarTelegramService {
  public readonly bot: Bot | null;
  private webhookHandler: ((req: Request, res: Response) => Promise<void>) | null = null;

  constructor() {
    const {token, webhookSecret} = getEnvConfig();
    if (!token) {
      console.warn('Telegram-бот отключён: нет TELEGRAM_BOT_TOKEN');
      this.bot = null;
      return;
    }

    if (!webhookSecret) {
      console.warn('Telegram webhook не настроен: нет WEBHOOK_SECRET');
    }
    if (!hasServiceAccount()) {
      console.warn(
        'Firebase Service Account не настроен: привязка аккаунтов и приватные функции БД требуют FIREBASE_SERVICE_ACCOUNT_JSON',
      );
    }

    this.bot = new Bot(token);
    this.registerHandlers(this.bot);
    const adapter = webhookCallback(this.bot, 'express', {onTimeout: 'return'});
    this.webhookHandler = async (req, res) => {
      await adapter(req, res);
    };
  }

  async initWebhook(): Promise<void> {
    if (!this.bot) return;
    const {publicUrl, webhookSecret} = getEnvConfig();
    const tasks: Array<Promise<unknown>> = [
      this.bot.init().catch(() => {}),
      this.bot.api
        .setMyCommands([{command: 'start', description: 'Главное меню и привязка аккаунта'}])
        .catch(() => {}),
    ];

    if (publicUrl && webhookSecret) {
      const target = `${publicUrl}/telegram/webhook`;
      tasks.push(
        this.bot.api
          .setWebhook(target, {
            secret_token: webhookSecret,
            allowed_updates: ['message', 'edited_message', 'callback_query'],
          })
          .then(() => console.log(`Telegram webhook set: ${target}`))
          .catch((err) => console.error('Failed to set Telegram webhook:', sanitizeLogText(err))),
      );
    }

    await Promise.all(tasks);
  }

  async handleWebhookRequest(req: Request, res: Response): Promise<void> {
    const {webhookSecret} = getEnvConfig();
    const headerSecret = req.header('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!webhookSecret || !timingSafeEqualStr(headerSecret, webhookSecret)) {
      res.status(401).json({error: 'Unauthorized'});
      return;
    }

    if (!this.webhookHandler) {
      res.status(200).json({ok: true});
      return;
    }

    try {
      await this.webhookHandler(req, res);
      if (!res.headersSent) {
        res.status(200).json({ok: true});
      }
    } catch (err) {
      console.error('Telegram webhook handler error:', sanitizeLogText(err));
      if (!res.headersSent) {
        res.status(200).json({ok: true});
      }
    }
  }

  private registerHandlers(bot: Bot): void {
    bot.catch((err) => {
      console.error('Telegram bot error:', sanitizeLogText(err.error));
    });

    bot.command('start', async (ctx) => {
      const chatId = String(ctx.chat.id);
      clearChatState(chatId);
      const payload = typeof ctx.match === 'string' ? ctx.match.trim() : '';

      if (payload.startsWith('link_')) {
        const token = payload.slice(5).trim();
        const consumed = await consumeWebLinkTokenOrCode(token);
        if (!consumed) {
          await ctx.reply(
            '⚠️ Ссылка для привязки устарела или уже использована. Запросите новую в личном кабинете на сайте (/my-listings).',
          );
          await sendMainMenu(ctx, chatId);
          return;
        }

        const profile = await getUserProfile(consumed.uid).catch(() => ({displayName: undefined}));
        await saveTelegramLink({
          chatId,
          uid: consumed.uid,
          telegramUsername: ctx.from?.username,
          telegramFirstName: ctx.from?.first_name,
          displayName: consumed.displayName || profile.displayName || ctx.from?.first_name,
          linkedAt: new Date().toISOString(),
        });

        await sendMainMenu(ctx, chatId, '✅ <b>Аккаунт MyBazar успешно привязан!</b>');
        return;
      }

      await sendMainMenu(ctx, chatId);
    });

    bot.on('callback_query:data', async (ctx) => {
      const chatId = String(ctx.chat?.id || ctx.from.id);
      const data = ctx.callbackQuery.data;
      const waitToastPromise =
        data === 'noop'
          ? ctx.answerCallbackQuery().catch(() => {})
          : ctx
              .answerCallbackQuery({text: '⏳ Пожалуйста, подождите...'})
              .catch(() => {});

      try {
        if (data === 'noop') return;

        if (data === 'menu:home') {
          await sendMainMenu(ctx, chatId);
          return;
        }

        if (data === 'auth:menu') {
          await showAuthMenu(ctx, chatId);
          return;
        }

        if (data === 'auth:enter_code') {
          setChatState(chatId, {step: 'awaiting_link_code'});
          const kb = new InlineKeyboard()
            .text('◀️ Назад', 'auth:menu')
            .text('🏠 Главное меню', 'menu:home');
          await safeEditOrReply(
            ctx,
            '🔑 <b>Введите 6-значный код подтверждения</b>\n\nОтправьте в этот чат код, сгенерированный на сайте в разделе <b>Мои объявления</b> (/my-listings).',
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (data === 'auth:unlink') {
          await removeTelegramLinkByChatId(chatId);
          await sendMainMenu(ctx, chatId, '🔓 <b>Аккаунт отвязан.</b>');
          return;
        }

        if (data === 'cat:menu') {
          clearChatState(chatId);
          await showCategoryMenu(ctx);
          return;
        }

        if (data.startsWith('cat:all:')) {
          const page = Number(data.slice('cat:all:'.length) || 0);
          const allProducts = await listActiveCatalogProducts(200);
          await showProductList(ctx, chatId, {
            title: `🛍 <b>Все активные товары</b> (${allProducts.length})`,
            products: allProducts,
            page,
            pagePrefix: 'cat:all',
            backCallback: 'cat:menu',
            backLabel: '◀️ Категории',
          });
          return;
        }

        if (data.startsWith('cat:list:')) {
          const parts = data.split(':');
          const categoryId = parts[2] || 'other';
          const page = Number(parts[3] || 0);
          const catMeta = DEFAULT_CATEGORIES.find((c) => c.id === categoryId);
          const allProducts = await listActiveCatalogProducts(200);
          const filtered = allProducts.filter((p) => p.categoryId === categoryId);
          await showProductList(ctx, chatId, {
            title: `📂 <b>Категория: ${escapeHtml(catMeta?.name || categoryId)}</b> (${filtered.length})`,
            products: filtered,
            page,
            pagePrefix: `cat:list:${categoryId}`,
            backCallback: 'cat:menu',
            backLabel: '◀️ Категории',
          });
          return;
        }

        if (data === 'search:prompt') {
          setChatState(chatId, {step: 'awaiting_search_query'});
          const kb = new InlineKeyboard().text('🏠 Главное меню', 'menu:home');
          await safeEditOrReply(
            ctx,
            '🔍 <b>Поиск товаров</b>\n\nНапишите ключевое слово (название, описание или категорию товара), и я сразу найду подходящие предложения.',
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (data.startsWith('search:page:')) {
          const page = Number(data.slice('search:page:'.length) || 0);
          const queryText = lastSearchQueryByChat.get(chatId) || '';
          if (!queryText) {
            await showCategoryMenu(ctx);
            return;
          }
          const qLower = queryText.toLowerCase();
          const allProducts = await listActiveCatalogProducts(200);
          const matches = allProducts.filter(
            (p) =>
              p.title.toLowerCase().includes(qLower) ||
              p.description.toLowerCase().includes(qLower) ||
              p.categoryName.toLowerCase().includes(qLower),
          );
          await showProductList(ctx, chatId, {
            title: `🔍 <b>Результаты поиска: «${escapeHtml(queryText)}»</b> (${matches.length})`,
            products: matches,
            page,
            pagePrefix: 'search:page',
            backCallback: 'cat:menu',
            backLabel: '🛍 Каталог',
          });
          return;
        }

        if (data.startsWith('pr:') || data.startsWith('prod:')) {
          let productId = '';
          let backCallback: string | undefined;
          if (data.startsWith('pr:')) {
            productId = decodeCallbackId('pr', data.slice(3));
          } else {
            const firstSep = data.indexOf(':');
            const secondSep = data.indexOf(':', firstSep + 1);
            productId = secondSep > 0 ? data.slice(firstSep + 1, secondSep) : data.slice(5);
            backCallback = secondSep > 0 ? data.slice(secondSep + 1) : undefined;
          }
          await showProductCard(ctx, chatId, productId, backCallback);
          return;
        }

        if (data === 'mylist:stock') {
          await showSellerStockCheck(ctx, chatId);
          return;
        }

        if (data.startsWith('mylist:')) {
          const page = Number(data.split(':')[1] || 0);
          await showMyListings(ctx, chatId, page);
          return;
        }

        if (data.startsWith('ml:') || data.startsWith('mylisting:view:')) {
          const productId = data.startsWith('ml:')
            ? decodeCallbackId('ml', data.slice(3))
            : data.slice('mylisting:view:'.length);
          await showMyListingDetail(ctx, chatId, productId);
          return;
        }

        if (data.startsWith('fav:list:')) {
          const page = Number(data.split(':')[2] || 0);
          await showFavorites(ctx, chatId, page);
          return;
        }

        if (data.startsWith('ft:') || data.startsWith('fav:toggle:')) {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          let productId = '';
          let backTarget: string | undefined;
          if (data.startsWith('ft:')) {
            productId = decodeCallbackId('ft', data.slice(3));
          } else {
            const rest = data.slice('fav:toggle:'.length);
            const sep = rest.indexOf(':');
            productId = sep > 0 ? rest.slice(0, sep) : rest;
            backTarget = sep > 0 ? rest.slice(sep + 1) : undefined;
          }
          const added = await toggleUserFavorite(link.uid, productId);
          await ctx.reply(added ? '❤️ Товар добавлен в избранное.' : '💔 Товар удалён из избранного.');
          await showProductCard(ctx, chatId, productId, backTarget);
          return;
        }

        if (data.startsWith('fd:') || data.startsWith('fav:del:')) {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          let productId = '';
          let page = lastFavPageByChat.get(chatId) || 0;
          if (data.startsWith('fd:')) {
            productId = decodeCallbackId('fd', data.slice(3));
          } else {
            const parts = data.split(':');
            productId = parts[2] || '';
            page = Number(parts[3] || 0);
          }
          if (productId) {
            await toggleUserFavorite(link.uid, productId);
          }
          await showFavorites(ctx, chatId, page);
          return;
        }

        if (data === 'cart:view') {
          clearChatState(chatId);
          await showCart(ctx, chatId);
          return;
        }

        if (data.startsWith('ca:') || data.startsWith('cart:add:')) {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          let productId = '';
          if (data.startsWith('ca:')) {
            productId = decodeCallbackId('ca', data.slice(3));
          } else {
            const rest = data.slice('cart:add:'.length);
            const sep = rest.indexOf(':');
            productId = sep > 0 ? rest.slice(0, sep) : rest;
          }

          const product = await getProductById(productId);
          if (!product || !isProductAvailableForSale(product)) {
            await ctx.reply('⚠️ Товар уже продан или недоступен для добавления в корзину.');
            return;
          }

          const current = await getUserCart(link.uid);
          const existing = current.find((i) => i.productId === productId);
          if (existing) {
            if (existing.quantity < product.stock) {
              existing.quantity += 1;
            }
          } else {
            current.push({productId, quantity: 1});
          }
          await saveUserCart(link.uid, current);
          const kb = new InlineKeyboard()
            .text('🛒 Открыть корзину', 'cart:view')
            .text('🏠 Главное меню', 'menu:home');
          await ctx.reply(`✅ Товар «${product.title}» добавлен в корзину.`, {reply_markup: kb});
          return;
        }

        if (
          data.startsWith('crinc:') ||
          data.startsWith('crdec:') ||
          data.startsWith('crrm:') ||
          data.startsWith('cart:inc:') ||
          data.startsWith('cart:dec:') ||
          data.startsWith('cart:rm:')
        ) {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;

          let action: 'inc' | 'dec' | 'rm' = 'rm';
          let productId = '';
          if (data.startsWith('crinc:')) {
            action = 'inc';
            productId = decodeCallbackId('crinc', data.slice('crinc:'.length));
          } else if (data.startsWith('crdec:')) {
            action = 'dec';
            productId = decodeCallbackId('crdec', data.slice('crdec:'.length));
          } else if (data.startsWith('crrm:')) {
            action = 'rm';
            productId = decodeCallbackId('crrm', data.slice('crrm:'.length));
          } else {
            const parts = data.split(':');
            action = (parts[1] as 'inc' | 'dec' | 'rm') || 'rm';
            productId = parts[2] || '';
          }

          const current = await getUserCart(link.uid);
          const item = current.find((i) => i.productId === productId);
          if (action === 'rm') {
            await saveUserCart(
              link.uid,
              current.filter((i) => i.productId !== productId),
            );
          } else if (item && action === 'inc') {
            const prod = await getProductById(productId);
            if (prod && item.quantity < prod.stock) {
              item.quantity += 1;
              await saveUserCart(link.uid, current);
            }
          } else if (item && action === 'dec') {
            if (item.quantity > 1) {
              item.quantity -= 1;
              await saveUserCart(link.uid, current);
            } else {
              await saveUserCart(
                link.uid,
                current.filter((i) => i.productId !== productId),
              );
            }
          }
          await showCart(ctx, chatId);
          return;
        }

        if (data === 'cart:clear') {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          await saveUserCart(link.uid, []);
          await showCart(ctx, chatId);
          return;
        }

        if (data === 'checkout:start') {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          const entries = await getUserCart(link.uid);
          if (entries.length === 0) {
            await showCart(ctx, chatId);
            return;
          }
          if (!hasServiceAccount()) {
            const kb = new InlineKeyboard();
            addUrlButton(kb, '🌐 Оформить заказ на сайте (/checkout)', '/checkout');
            kb.row().text('◀️ Назад в корзину', 'cart:view').text('🏠 Главное меню', 'menu:home');
            await safeEditOrReply(
              ctx,
              '🛒 <b>Корзина синхронизирована!</b>\n\nДля прямого создания заказа из Telegram требуется настройка ключа Firebase Admin (<code>FIREBASE_SERVICE_ACCOUNT_JSON</code>) на сервере.\n\nНажмите кнопку ниже — ваш заказ уже ждёт оформления на сайте:',
              {parse_mode: 'HTML', reply_markup: kb},
            );
            return;
          }
          setChatState(chatId, {step: 'checkout_name'});
          const kb = new InlineKeyboard();
          if (link.displayName) {
            kb.text(`Использовать: ${link.displayName}`, `checkout:name_use`).row();
          }
          kb.text('◀️ Назад в корзину', 'cart:view').text('🏠 Главное меню', 'menu:home');
          await safeEditOrReply(
            ctx,
            '⚡ <b>Быстрый заказ (шаг 1/5)</b>\n\nВведите ваше <b>имя и фамилию</b>:',
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (data === 'checkout:name_use') {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          const name = link.displayName || 'Покупатель';
          setChatState(chatId, {step: 'checkout_phone', fullName: name});
          const kb = new InlineKeyboard()
            .text('◀️ Назад в корзину', 'cart:view')
            .text('🏠 Главное меню', 'menu:home');
          await safeEditOrReply(
            ctx,
            `⚡ <b>Быстрый заказ (шаг 2/5)</b>\n\nПолучатель: <b>${escapeHtml(name)}</b>\nВведите ваш <b>номер телефона</b> (например, +998901234567):`,
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (data.startsWith('checkout:city:')) {
          const st = getChatState(chatId);
          if (!st || st.step !== 'checkout_city') return;
          const city = data.slice('checkout:city:'.length);
          setChatState(chatId, {
            step: 'checkout_address',
            fullName: st.fullName,
            phone: st.phone,
            city,
          });
          const kb = new InlineKeyboard()
            .text('◀️ Назад в корзину', 'cart:view')
            .text('🏠 Главное меню', 'menu:home');
          await safeEditOrReply(
            ctx,
            `⚡ <b>Быстрый заказ (шаг 4/5)</b>\n\nГород: <b>${escapeHtml(city)}</b>\nВведите <b>адрес доставки</b> (улица, дом, ориентир):`,
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (data === 'checkout:pay:cash' || data === 'checkout:pay:card') {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          const st = getChatState(chatId);
          if (!st || st.step !== 'checkout_payment' || !st.fullName || !st.phone || !st.city || !st.address) {
            await showCart(ctx, chatId);
            return;
          }
          const paymentMethod = data === 'checkout:pay:card' ? 'card' : 'cash';
          clearChatState(chatId);

          try {
            const {order, sellerIdsByProduct} = await createOrderFromTelegramCart({
              uid: link.uid,
              fullName: st.fullName,
              phone: st.phone,
              city: st.city,
              address: st.address,
              paymentMethod,
            });

            await this.sendOrderNotifications(order, sellerIdsByProduct);

            const kb = new InlineKeyboard();
            addUrlButton(kb, '🌐 Перейти на сайт', '/');
            kb.row().text('🏠 Главное меню', 'menu:home');
            await safeEditOrReply(
              ctx,
              `✅ <b>Заказ успешно оформлен!</b>\n\n${formatOrderSummaryLines(order).join('\n')}`,
              {parse_mode: 'HTML', reply_markup: kb},
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : '';
            const friendly = msg.includes(':')
              ? msg.split(':').slice(1).join(':')
              : 'Не удалось оформить заказ. Попробуйте оформить на сайте (/checkout).';
            const kb = new InlineKeyboard();
            addUrlButton(kb, '🌐 Оформить на сайте (/checkout)', '/checkout');
            kb.row()
              .text('🛒 Вернуться в корзину', 'cart:view')
              .text('🏠 Главное меню', 'menu:home');
            await safeEditOrReply(ctx, `⚠️ ${escapeHtml(friendly)}`, {
              parse_mode: 'HTML',
              reply_markup: kb,
            });
          }
          return;
        }

        if (data === 'profile:menu') {
          await showProfileMenu(ctx, chatId);
          return;
        }

        if (data.startsWith('orders:list:')) {
          const page = Number(data.slice('orders:list:'.length) || 0);
          await showOrdersList(ctx, chatId, page);
          return;
        }

        if (data.startsWith('ov:')) {
          const ordNum = decodeCallbackId('ov', data.slice(3));
          await showOrderDetail(ctx, chatId, ordNum);
          return;
        }

        if (data.startsWith('chats:list:')) {
          const page = Number(data.slice('chats:list:'.length) || 0);
          await showChatsList(ctx, chatId, page);
          return;
        }

        if (data.startsWith('cs:')) {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          const productId = decodeCallbackId('cs', data.slice(3));
          const product = await getProductById(productId);
          if (!product || !product.sellerUid) {
            await ctx.reply('⚠️ Не удалось определить продавца для этого товара.');
            return;
          }
          const directChatId = buildDirectChatId(link.uid, product.sellerUid);
          setChatState(chatId, {
            step: 'awaiting_new_chat',
            chatId: directChatId,
            productId: product.id,
            productTitle: product.title,
            sellerUid: product.sellerUid,
            sellerName: product.sellerName,
          });
          const kb = new InlineKeyboard();
          addUrlButton(
            kb,
            '🌐 Открыть чат на сайте',
            `/chat?sellerUid=${encodeURIComponent(product.sellerUid)}&productId=${encodeURIComponent(product.id)}`,
          );
          kb.row().text('🏠 Главное меню', 'menu:home');
          await ctx.reply(
            `💬 <b>Сообщение продавцу (${escapeHtml(product.sellerName)})</b>\nТовар: <i>${escapeHtml(product.title)}</i>\n\nНапишите ваш вопрос — продавец получит мгновенное уведомление:`,
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (data.startsWith('cr:') || data.startsWith('chat:reply:')) {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          const targetChatId = data.startsWith('cr:')
            ? decodeCallbackId('cr', data.slice(3))
            : data.slice('chat:reply:'.length);
          setChatState(chatId, {step: 'awaiting_chat_reply', chatId: targetChatId});
          const kb = new InlineKeyboard().text('🏠 Главное меню', 'menu:home');
          await ctx.reply(
            '💬 <b>Введите текст ответа:</b>\nВаше следующее сообщение будет отправлено собеседнику в чат MyBazar.',
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }
      } catch (err) {
        console.error('Telegram callback error:', sanitizeLogText(err));
        const kb = new InlineKeyboard().text('🏠 Главное меню', 'menu:home');
        await ctx
          .reply('⚠️ Произошла временная ошибка при обработке кнопки. Попробуйте ещё раз.', {
            reply_markup: kb,
          })
          .catch(() => {});
      } finally {
        await waitToastPromise;
      }
    });

    bot.on('message:text', async (ctx) => {
      const chatId = String(ctx.chat.id);
      const text = ctx.message.text.trim();

      try {
        if (text.startsWith('/')) {
          const kb = new InlineKeyboard().text('🏠 Главное меню', 'menu:home');
          await ctx.reply('Неизвестная команда. Используйте /start или кнопки меню ниже.', {
            reply_markup: kb,
          });
          return;
        }

        const st = getChatState(chatId);
        if (st?.step === 'awaiting_link_code') {
          const consumed = await consumeWebLinkTokenOrCode(text);
          if (!consumed) {
            const kb = new InlineKeyboard()
              .text('◀️ Назад', 'auth:menu')
              .text('🏠 Главное меню', 'menu:home');
            await ctx.reply(
              '❌ Неверный или просроченный код подтверждения. Сгенерируйте новый код на сайте (/my-listings) и отправьте его сюда.',
              {reply_markup: kb},
            );
            return;
          }
          clearChatState(chatId);
          const profile = await getUserProfile(consumed.uid).catch(() => ({displayName: undefined}));
          await saveTelegramLink({
            chatId,
            uid: consumed.uid,
            telegramUsername: ctx.from?.username,
            telegramFirstName: ctx.from?.first_name,
            displayName: consumed.displayName || profile.displayName || ctx.from?.first_name,
            linkedAt: new Date().toISOString(),
          });
          await sendMainMenu(ctx, chatId, '✅ <b>Аккаунт MyBazar успешно привязан!</b>');
          return;
        }

        if (st?.step === 'awaiting_chat_reply' || st?.step === 'awaiting_new_chat') {
          const link = await requireLinkedAccount(ctx, chatId);
          if (!link) return;
          clearChatState(chatId);
          const sent = await appendChatReplyFromTelegram({
            chatId: st.chatId,
            senderUid: link.uid,
            text,
            fallbackProduct:
              st.step === 'awaiting_new_chat'
                ? {
                    productId: st.productId,
                    productTitle: st.productTitle,
                    sellerUid: st.sellerUid,
                    sellerName: st.sellerName,
                    senderName: link.displayName || ctx.from?.first_name,
                  }
                : undefined,
          });
          if (!sent) {
            await ctx.reply('⚠️ Не удалось отправить сообщение в этот чат.');
            return;
          }
          const kb = new InlineKeyboard();
          addUrlButton(kb, '🌐 Открыть чат на сайте', `/chat?chatId=${encodeURIComponent(st.chatId)}`);
          kb.row().text('💬 Все чаты', 'chats:list:0').text('🏠 Главное меню', 'menu:home');
          await ctx.reply(
            sent.storedInFirestore
              ? '✅ Сообщение отправлено и сохранено в чат MyBazar.'
              : '✅ Уведомление с вашим вопросом отправлено продавцу в Telegram!',
            {reply_markup: kb},
          );
          if (sent.recipientUid && sent.recipientUid !== link.uid) {
            await this.sendChatNotification({
              chatId: st.chatId,
              recipientUid: sent.recipientUid,
              senderName: sent.senderName,
              productTitle: sent.productTitle,
              messageText: text,
            });
          }
          return;
        }

        if (st?.step === 'checkout_name') {
          if (text.length < 2 || text.length > 100) {
            await ctx.reply('⚠️ Укажите корректное имя и фамилию (от 2 до 100 символов).');
            return;
          }
          setChatState(chatId, {step: 'checkout_phone', fullName: text});
          const kb = new InlineKeyboard()
            .text('◀️ Назад в корзину', 'cart:view')
            .text('🏠 Главное меню', 'menu:home');
          await ctx.reply(
            '⚡ <b>Быстрый заказ (шаг 2/5)</b>\n\nВведите ваш <b>номер телефона</b> (например, +998901234567):',
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (st?.step === 'checkout_phone') {
          const digits = text.replace(/\D/g, '');
          if (digits.length < 7 || digits.length > 18) {
            await ctx.reply('⚠️ Укажите корректный номер телефона.');
            return;
          }
          setChatState(chatId, {step: 'checkout_city', fullName: st.fullName, phone: text});
          const kb = new InlineKeyboard();
          CITIES.forEach((city, idx) => {
            kb.text(city, `checkout:city:${city}`);
            if (idx % 2 === 1) kb.row();
          });
          kb.row().text('◀️ Назад в корзину', 'cart:view').text('🏠 Главное меню', 'menu:home');
          await ctx.reply(
            '⚡ <b>Быстрый заказ (шаг 3/5)</b>\n\nВыберите <b>город</b> кнопкой ниже или напишите его в чат:',
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (st?.step === 'checkout_city') {
          if (text.length < 2 || text.length > 80) {
            await ctx.reply('⚠️ Укажите корректное название города.');
            return;
          }
          setChatState(chatId, {
            step: 'checkout_address',
            fullName: st.fullName,
            phone: st.phone,
            city: text,
          });
          const kb = new InlineKeyboard()
            .text('◀️ Назад в корзину', 'cart:view')
            .text('🏠 Главное меню', 'menu:home');
          await ctx.reply(
            '⚡ <b>Быстрый заказ (шаг 4/5)</b>\n\nВведите <b>адрес доставки</b> (улица, дом, квартира):',
            {parse_mode: 'HTML', reply_markup: kb},
          );
          return;
        }

        if (st?.step === 'checkout_address') {
          if (text.length < 4 || text.length > 250) {
            await ctx.reply('⚠️ Укажите полный адрес доставки (от 4 символов).');
            return;
          }
          setChatState(chatId, {
            step: 'checkout_payment',
            fullName: st.fullName,
            phone: st.phone,
            city: st.city,
            address: text,
          });
          const kb = new InlineKeyboard()
            .text('💵 Наличные', 'checkout:pay:cash')
            .text('💳 Банковская карта', 'checkout:pay:card')
            .row()
            .text('◀️ Назад в корзину', 'cart:view')
            .text('🏠 Главное меню', 'menu:home');
          await ctx.reply('⚡ <b>Быстрый заказ (шаг 5/5)</b>\n\nВыберите способ оплаты:', {
            parse_mode: 'HTML',
            reply_markup: kb,
          });
          return;
        }

        // Default plain-text behavior: keyword search in catalog (title + description + category)
        clearChatState(chatId);
        lastSearchQueryByChat.set(chatId, text);
        const qLower = text.toLowerCase();
        const allProducts = await listActiveCatalogProducts(200);
        const matches = allProducts.filter(
          (p) =>
            p.title.toLowerCase().includes(qLower) ||
            p.description.toLowerCase().includes(qLower) ||
            p.categoryName.toLowerCase().includes(qLower),
        );

        await showProductList(ctx, chatId, {
          title: `🔍 <b>Результаты поиска: «${escapeHtml(text)}»</b> (${matches.length})`,
          products: matches,
          page: 0,
          pagePrefix: 'search:page',
          backCallback: 'cat:menu',
          backLabel: '🛍 Каталог',
        });
      } catch (err) {
        console.error('Telegram message error:', sanitizeLogText(err));
        const kb = new InlineKeyboard().text('🏠 Главное меню', 'menu:home');
        await ctx
          .reply('⚠️ Не удалось обработать запрос. Попробуйте ещё раз.', {reply_markup: kb})
          .catch(() => {});
      }
    });
  }

  // --- Event push notifications ---

  async sendWelcomeAfterWebLink(chatId: string, displayName?: string): Promise<void> {
    if (!this.bot) return;
    const link = await getTelegramLinkByChatId(chatId);
    const kb = buildMainMenuKeyboard(link);
    const namePart = displayName ? `, <b>${escapeHtml(displayName)}</b>` : '';
    await this.bot.api
      .sendMessage(
        chatId,
        `✅ Аккаунт MyBazar успешно привязан${namePart}!\n\nТеперь вы будете получать уведомления о заказах, сообщениях в чате и модерации объявлений.`,
        {parse_mode: 'HTML', reply_markup: kb},
      )
      .catch((err) => console.error('Telegram link welcome error:', sanitizeLogText(err)));
  }

  async sendChatNotification(params: {
    chatId: string;
    recipientUid: string;
    senderName: string;
    productTitle: string;
    messageText: string;
    messageId?: string;
  }): Promise<boolean> {
    if (!this.bot) return false;
    if (params.messageId && !trackEventKey(`chat:${params.messageId}`)) {
      return true;
    }

    const link = await getTelegramLinkByUid(params.recipientUid);
    if (!link) return false;

    const kb = new InlineKeyboard().text('💬 Ответить', encodeCallbackId('cr', params.chatId));
    addUrlButton(kb, '🌐 Открыть чат', `/chat?chatId=${encodeURIComponent(params.chatId)}`);
    kb.row().text('🏠 Главное меню', 'menu:home');

    const text = [
      '💬 <b>Новое сообщение в чате MyBazar</b>',
      '',
      `👤 От: <b>${escapeHtml(params.senderName)}</b>`,
      `📦 Товар: ${escapeHtml(params.productTitle)}`,
      '',
      `«${escapeHtml(params.messageText.slice(0, 600))}»`,
    ].join('\n');

    try {
      await this.bot.api.sendMessage(link.chatId, text, {
        parse_mode: 'HTML',
        reply_markup: kb,
        link_preview_options: {is_disabled: true},
      });
      return true;
    } catch (err) {
      console.error('Telegram chat push error:', sanitizeLogText(err));
      return false;
    }
  }

  async sendModerationNotification(params: {
    productId: string;
    sellerUid: string;
    title: string;
    action: 'approve' | 'unpublish' | 'restore' | 'reject' | 'archive';
    reason?: string;
  }): Promise<boolean> {
    if (!this.bot) return false;
    const link = await getTelegramLinkByUid(params.sellerUid);
    if (!link) return false;

    let text = '';
    const kb = new InlineKeyboard();

    if (params.action === 'approve' || params.action === 'restore') {
      text = [
        '🟢 <b>Ваше объявление одобрено и опубликовано!</b>',
        '',
        `📦 Товар: <b>${escapeHtml(params.title)}</b>`,
        'Статус: 🟢 Опубликовано (на витрине)',
      ].join('\n');
      addUrlButton(kb, '🌐 Открыть на сайте', `/product/${params.productId}`);
      kb.row().text('📦 Мои объявления', 'mylist:0').text('📊 Остатки', 'mylist:stock');
    } else if (params.action === 'archive') {
      text = [
        '🗃 <b>Ваше объявление перенесено в архив</b>',
        '',
        `📦 Товар: <b>${escapeHtml(params.title)}</b>`,
        params.reason ? `Причина: ${escapeHtml(params.reason)}` : 'Причина: истёк срок размещения или нулевой остаток.',
      ].join('\n');
      addUrlButton(kb, '✏️ Продлить на сайте', '/my-listings');
      kb.row().text('📊 Остатки', 'mylist:stock').text('🏠 Главное меню', 'menu:home');
    } else if (params.action === 'unpublish') {
      text = [
        '🔴 <b>Объявление снято администратором</b>',
        '',
        `📦 Товар: <b>${escapeHtml(params.title)}</b>`,
        'Статус: 🔴 Снято администратором',
        `❗ Причина: ${escapeHtml(params.reason || 'Не указана')}`,
      ].join('\n');
      addUrlButton(kb, '✏️ Исправить на сайте', '/my-listings');
      kb.row().text('📦 Мои объявления', 'mylist:0').text('🏠 Главное меню', 'menu:home');
    } else {
      text = [
        '🔴 <b>Объявление отклонено при модерации</b>',
        '',
        `📦 Товар: <b>${escapeHtml(params.title)}</b>`,
        params.reason ? `Причина: ${escapeHtml(params.reason)}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      addUrlButton(kb, '➕ Подать новое объявление', '/sell');
      kb.row().text('🏠 Главное меню', 'menu:home');
    }

    try {
      await this.bot.api.sendMessage(link.chatId, text, {
        parse_mode: 'HTML',
        reply_markup: kb,
        link_preview_options: {is_disabled: true},
      });
      return true;
    } catch (err) {
      console.error('Telegram moderation push error:', sanitizeLogText(err));
      return false;
    }
  }

  async sendOrderNotifications(
    order: FirestoreOrder,
    sellerUidByProductId?: Map<string, string>,
    lookupToken?: string,
  ): Promise<{buyerNotified: boolean; sellersNotified: number; sellersWithoutLink: string[]}> {
    if (!this.bot) {
      return {buyerNotified: false, sellersNotified: 0, sellersWithoutLink: []};
    }
    if (!trackEventKey(`order:${order.orderNumber}`)) {
      return {buyerNotified: false, sellersNotified: 0, sellersWithoutLink: []};
    }

    let buyerNotified = false;
    let sellersNotified = 0;
    const sellersWithoutLink: string[] = [];

    // 1. Notify buyer about order & status
    if (order.buyerUid) {
      const buyerLink = await getTelegramLinkByUid(order.buyerUid);
      if (buyerLink) {
        const kb = new InlineKeyboard();
        addUrlButton(kb, '💬 Чаты с продавцами', '/chat');
        kb.row().text('🏠 Главное меню', 'menu:home');

        const buyerText = [
          '✅ <b>Ваш заказ подтверждён!</b>',
          'Статус: 🟢 Подтверждён',
          '',
          ...formatOrderSummaryLines(order),
        ].join('\n');

        await this.bot.api
          .sendMessage(buyerLink.chatId, buyerText, {
            parse_mode: 'HTML',
            reply_markup: kb,
            link_preview_options: {is_disabled: true},
          })
          .then(() => {
            buyerNotified = true;
          })
          .catch((err) => console.error('Telegram buyer push error:', sanitizeLogText(err)));
      }
    }

    // 2. Group items by seller & notify each seller
    const itemsBySeller = new Map<
      string,
      Array<{title: string; quantity: number; lineTotal: number}>
    >();

    for (const item of order.items) {
      let sellerUid = sellerUidByProductId?.get(item.productId) || '';
      if (!sellerUid && item.productId) {
        const prod = await getProductById(item.productId, lookupToken).catch(() => null);
        sellerUid = prod?.sellerUid || findSellerUidInSnapshots(item.productId) || '';
      }
      if (!sellerUid) continue;
      const list = itemsBySeller.get(sellerUid) || [];
      list.push(item);
      itemsBySeller.set(sellerUid, list);
    }

    for (const [sellerUid, sellerItems] of itemsBySeller.entries()) {
      const sellerLink = await getTelegramLinkByUid(sellerUid);
      if (!sellerLink) {
        sellersWithoutLink.push(sellerUid);
        continue;
      }

      const sellerTotal = sellerItems.reduce((s, it) => s + it.lineTotal, 0);
      const paymentLabel =
        order.paymentMethod === 'card' ? 'Банковская карта' : 'Наличные при получении';

      const kb = new InlineKeyboard();
      const chatId = order.buyerUid ? buildDirectChatId(order.buyerUid, sellerUid) : '';
      if (chatId) {
        kb.text('💬 Ответить покупателю', encodeCallbackId('cr', chatId));
        addUrlButton(kb, '🌐 Чат на сайте', `/chat?chatId=${encodeURIComponent(chatId)}`);
      } else {
        addUrlButton(kb, '💬 Открыть чат с покупателем', '/chat');
      }
      kb.row().text('📦 Мои объявления', 'mylist:0').text('🏠 Главное меню', 'menu:home');

      const sellerText = [
        '🛍 <b>У вас купили товар! Новый заказ</b>',
        '',
        `📦 Заказ: <code>${escapeHtml(order.orderNumber)}</code>`,
        `👤 Покупатель: ${escapeHtml(order.fullName)}`,
        `📞 Телефон: ${escapeHtml(order.phone)}`,
        `📍 Город/адрес: ${escapeHtml(order.city)}, ${escapeHtml(order.address)}`,
        `💳 Оплата: ${paymentLabel}`,
        '',
        '<b>Купленные товары:</b>',
        ...sellerItems.map(
          (it, idx) => `${idx + 1}. ${escapeHtml(it.title)} × ${it.quantity} — ${formatUzs(it.lineTotal)}`,
        ),
        '',
        `💰 <b>Сумма по вашим товарам: ${formatUzs(sellerTotal)}</b>`,
      ].join('\n');

      await this.bot.api
        .sendMessage(sellerLink.chatId, sellerText, {
          parse_mode: 'HTML',
          reply_markup: kb,
          link_preview_options: {is_disabled: true},
        })
        .then(() => {
          sellersNotified += 1;
        })
        .catch((err) => console.error('Telegram seller push error:', sanitizeLogText(err)));
    }

    return {buyerNotified, sellersNotified, sellersWithoutLink};
  }

  async sendOrderStatusNotification(params: {
    orderNumber: string;
    buyerUid: string;
    statusText: string;
  }): Promise<boolean> {
    if (!this.bot) return false;
    const link = await getTelegramLinkByUid(params.buyerUid);
    if (!link) return false;

    const kb = new InlineKeyboard();
    addUrlButton(kb, '🌐 Открыть сайт', '/');
    kb.row().text('🏠 Главное меню', 'menu:home');

    const text = [
      '📦 <b>Обновление статуса заказа</b>',
      '',
      `Заказ: <code>${escapeHtml(params.orderNumber)}</code>`,
      `Новый статус: <b>${escapeHtml(params.statusText)}</b>`,
    ].join('\n');

    try {
      await this.bot.api.sendMessage(link.chatId, text, {
        parse_mode: 'HTML',
        reply_markup: kb,
      });
      return true;
    } catch (err) {
      console.error('Telegram order status push error:', sanitizeLogText(err));
      return false;
    }
  }
}
