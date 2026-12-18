import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, {type Request, type Response} from 'express';
import {
  createWebLinkSession,
  consumeBotAuthToken,
  findOrderByNumber,
  getFirestoreDoc,
  getProductById,
  getTelegramLinkByChatId,
  getTelegramLinkByUid,
  getUserCart,
  getUserFavoriteProductIds,
  hasServiceAccount,
  invalidateProductCache,
  isCallerAdmin,
  isProductAvailableForSale,
  listActiveCatalogProducts,
  listBuyerOrders,
  listRecentOrdersForMonitor,
  listSellerProducts,
  listUserChats,
  recordChatPreview,
  removeTelegramLinkByUid,
  saveOrderRecord,
  saveSellerListingsSnapshot,
  saveTelegramLink,
  saveUserCart,
  saveUserChatsSnapshot,
  setUserFavoriteProductIds,
  verifyFirebaseIdToken,
  warmCatalogCache,
  type VerifiedFirebaseUser,
} from './src/server/firestoreAdmin';
import {
  MyBazarTelegramService,
  sanitizeLogText,
  validateTelegramWebAppInitData,
} from './src/server/telegramBot';

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  !process.env.NODE_ENV ||
  process.env.NODE_ENV !== 'development';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const userRateMap = new Map<string, number[]>();

function allowUserRequest(uid: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (userRateMap.get(uid) || []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    userRateMap.set(uid, recent);
    return false;
  }
  recent.push(now);
  userRateMap.set(uid, recent);
  return true;
}

async function authenticateFirebaseRequest(
  req: Request,
  res: Response,
): Promise<{user: VerifiedFirebaseUser; idToken: string} | null> {
  const authHeader = req.header('authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    res.status(401).json({error: 'Unauthorized'});
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  const user = await verifyFirebaseIdToken(idToken);
  if (!user) {
    res.status(401).json({error: 'Unauthorized'});
    return null;
  }
  if (!allowUserRequest(user.uid)) {
    res.status(429).json({error: 'Too many requests'});
    return null;
  }
  return {user, idToken};
}

let cachedBotUsername: string | null = null;

async function resolveBotUsername(telegram: MyBazarTelegramService): Promise<string | null> {
  if (cachedBotUsername) return cachedBotUsername;
  const fromEnv = String(process.env.TELEGRAM_BOT_USERNAME || '')
    .trim()
    .replace(/^@/, '');
  if (fromEnv) {
    cachedBotUsername = fromEnv;
    return cachedBotUsername;
  }
  if (!telegram.bot) return null;
  try {
    const me = await telegram.bot.api.getMe();
    if (me.username) {
      cachedBotUsername = me.username;
      return cachedBotUsername;
    }
  } catch {
    // Ignore transient Telegram error
  }
  return null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const origin = req.header('origin') || '';
    const allowed =
      origin === 'https://mybazar-uz.vercel.app' ||
      origin === 'https://mybazaraistudio.vercel.app' ||
      origin.endsWith('.vercel.app') ||
      origin.endsWith('.railway.app') ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({limit: '100kb'}));

  const telegram = new MyBazarTelegramService();

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  app.get('/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  app.post('/telegram/webhook', async (req, res) => {
    await telegram.handleWebhookRequest(req, res);
  });

  // --- Account linking ---

  app.get('/api/bot/link-status', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    try {
      const link = await getTelegramLinkByUid(auth.user.uid);
      return res.json({
        linked: Boolean(link),
        telegramUsername: link?.telegramUsername || null,
        telegramFirstName: link?.telegramFirstName || null,
        linkedAt: link?.linkedAt || null,
        botEnabled: Boolean(telegram.bot),
      });
    } catch (err) {
      console.error('Bot link-status error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to load Telegram link status'});
    }
  });

  app.post('/api/bot/link-code', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    try {
      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 100) : '';
      const session = await createWebLinkSession({
        uid: auth.user.uid,
        displayName: displayName || auth.user.email?.split('@')[0],
      });
      const botUsername = await resolveBotUsername(telegram);
      const deepLink = botUsername
        ? `https://t.me/${botUsername}?start=link_${session.token}`
        : null;

      return res.json({
        code: session.code,
        deepLink,
        botUsername,
        expiresInSeconds: session.expiresInSeconds,
      });
    } catch (err) {
      console.error('Bot link-code error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to generate link code'});
    }
  });

  app.post('/api/bot/complete-link', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) {
      return res.status(400).json({error: 'Missing token'});
    }

    try {
      const consumed = await consumeBotAuthToken(token);
      if (!consumed) {
        return res.status(400).json({error: 'Link expired or invalid'});
      }

      const displayName =
        typeof req.body?.displayName === 'string' && req.body.displayName.trim()
          ? req.body.displayName.trim().slice(0, 100)
          : auth.user.email?.split('@')[0] || consumed.telegramFirstName;

      await saveTelegramLink({
        chatId: consumed.chatId,
        uid: auth.user.uid,
        telegramUsername: consumed.telegramUsername,
        telegramFirstName: consumed.telegramFirstName,
        displayName,
        linkedAt: new Date().toISOString(),
      });

      await telegram.sendWelcomeAfterWebLink(consumed.chatId, displayName);
      return res.json({linked: true});
    } catch (err) {
      console.error('Bot complete-link error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to link Telegram account'});
    }
  });

  app.delete('/api/bot/link', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    try {
      await removeTelegramLinkByUid(auth.user.uid);
      return res.json({linked: false});
    } catch (err) {
      console.error('Bot unlink error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to unlink Telegram'});
    }
  });

  // --- Cart sync ---

  app.get('/api/bot/cart', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    try {
      const entries = await getUserCart(auth.user.uid);
      const products = await Promise.all(
        entries.map((e) => getProductById(e.productId).catch(() => null)),
      );
      const hydrated = entries
        .map((entry, idx) => {
          const prod = products[idx];
          if (!prod || !isProductAvailableForSale(prod)) return null;
          return {
            product: prod,
            quantity: Math.min(entry.quantity, prod.stock),
          };
        })
        .filter(Boolean);

      return res.json({items: hydrated});
    } catch (err) {
      console.error('Bot cart GET error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to load synced cart'});
    }
  });

  app.post('/api/bot/cart', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const rawItems: unknown[] | null = Array.isArray(req.body?.items)
      ? (req.body.items as unknown[])
      : null;
    if (!rawItems) {
      return res.status(400).json({error: 'Invalid items'});
    }

    try {
      const clean = rawItems
        .filter(
          (it: unknown): it is {productId: string; quantity: number} =>
            Boolean(it) &&
            typeof it === 'object' &&
            typeof (it as {productId?: unknown}).productId === 'string' &&
            Number((it as {quantity?: unknown}).quantity) > 0,
        )
        .slice(0, 50)
        .map((it: {productId: string; quantity: number}) => ({
          productId: it.productId.trim(),
          quantity: Math.floor(Number(it.quantity)),
        }));

      await saveUserCart(auth.user.uid, clean);
      return res.json({ok: true});
    } catch (err) {
      console.error('Bot cart POST error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to sync cart'});
    }
  });

  // --- Favorites & Seller listings sync ---

  app.get('/api/bot/favorites', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    try {
      const productIds = await getUserFavoriteProductIds(auth.user.uid);
      return res.json({productIds});
    } catch (err) {
      console.error('Bot favorites GET error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to load synced favorites'});
    }
  });

  app.post('/api/bot/favorites', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const rawIds = Array.isArray(req.body?.productIds) ? (req.body.productIds as unknown[]) : null;
    if (!rawIds) {
      return res.status(400).json({error: 'Invalid productIds'});
    }

    try {
      const clean = rawIds
        .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
        .slice(0, 200)
        .map((id) => id.trim());
      await setUserFavoriteProductIds(auth.user.uid, clean);
      return res.json({ok: true});
    } catch (err) {
      console.error('Bot favorites POST error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to sync favorites'});
    }
  });

  app.post('/api/bot/seller-listings', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const rawProducts = Array.isArray(req.body?.products)
      ? (req.body.products as Array<Record<string, unknown>>)
      : null;
    if (!rawProducts) {
      return res.status(400).json({error: 'Invalid products'});
    }

    try {
      const clean = rawProducts
        .filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && p.id.trim())
        .slice(0, 100)
        .map((p) => ({
          id: String(p.id).trim(),
          title: typeof p.title === 'string' ? p.title.slice(0, 120) : '',
          price: Number(p.price) || 0,
          currency: 'UZS',
          categoryId: typeof p.categoryId === 'string' ? p.categoryId : 'other',
          categoryName: typeof p.categoryName === 'string' ? p.categoryName : 'Прочее',
          imageUrl:
            typeof p.imageUrl === 'string' && p.imageUrl.startsWith('https://')
              ? p.imageUrl.slice(0, 500)
              : undefined,
          description: typeof p.description === 'string' ? p.description.slice(0, 3000) : '',
          sellerName: typeof p.sellerName === 'string' ? p.sellerName.slice(0, 80) : 'Продавец',
          sellerUid: auth.user.uid,
          stock: Number(p.stock ?? 0),
          condition: p.condition === 'used' ? ('used' as const) : ('new' as const),
          is_active: Boolean(p.is_active),
          status:
            p.status === 'pending' || p.status === 'active' || p.status === 'unpublished'
              ? (p.status as 'pending' | 'active' | 'unpublished')
              : undefined,
          unpublishReason:
            typeof p.unpublishReason === 'string' && p.unpublishReason.trim()
              ? p.unpublishReason.trim().slice(0, 500)
              : undefined,
          createdAt: typeof p.createdAt === 'string' ? p.createdAt : undefined,
          expiresAt: typeof p.expiresAt === 'string' ? p.expiresAt : undefined,
        }));

      await saveSellerListingsSnapshot(auth.user.uid, clean);
      return res.json({ok: true});
    } catch (err) {
      console.error('Bot seller-listings POST error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to sync seller listings'});
    }
  });

  app.post('/api/bot/chats-sync', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const rawChats = Array.isArray(req.body?.chats)
      ? (req.body.chats as Array<Record<string, unknown>>)
      : null;
    if (!rawChats) {
      return res.status(400).json({error: 'Invalid chats'});
    }

    try {
      const clean = rawChats
        .filter((c) => c && typeof c === 'object' && typeof c.id === 'string' && c.id.trim())
        .slice(0, 40)
        .map((c) => ({
          id: String(c.id).trim().slice(0, 128),
          buyerUid: typeof c.buyerUid === 'string' ? c.buyerUid : '',
          buyerName: typeof c.buyerName === 'string' ? c.buyerName.slice(0, 100) : 'Покупатель',
          sellerUid: typeof c.sellerUid === 'string' ? c.sellerUid : '',
          sellerName: typeof c.sellerName === 'string' ? c.sellerName.slice(0, 100) : 'Продавец',
          lastProductId: typeof c.lastProductId === 'string' ? c.lastProductId : '',
          lastProductTitle:
            typeof c.lastProductTitle === 'string' ? c.lastProductTitle.slice(0, 140) : 'Товар',
          lastMessage: typeof c.lastMessage === 'string' ? c.lastMessage.slice(0, 600) : '',
          lastMessageAt:
            typeof c.lastMessageAt === 'string' ? c.lastMessageAt : new Date().toISOString(),
        }));
      saveUserChatsSnapshot(auth.user.uid, clean);
      return res.json({ok: true});
    } catch (err) {
      console.error('Bot chats-sync error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to sync chats'});
    }
  });

  // --- Telegram Web App (Mini App) endpoints with HMAC-SHA256 initData validation ---

  app.post('/api/bot/webapp/verify', async (req, res) => {
    const initData = typeof req.body?.initData === 'string' ? req.body.initData : '';
    const verified = validateTelegramWebAppInitData(initData);
    if (!verified.valid) {
      return res.status(401).json({error: verified.error});
    }

    try {
      const link = await getTelegramLinkByChatId(verified.user.id);
      const catalog = await listActiveCatalogProducts(50).catch(() => []);
      if (!link) {
        return res.json({
          telegramUser: verified.user,
          linked: false,
          catalog,
          orders: [],
          chats: [],
          listings: [],
          favorites: [],
          cart: [],
        });
      }

      const [orders, chats, listings, favorites, cart] = await Promise.all([
        listBuyerOrders(link.uid),
        listUserChats(link.uid),
        listSellerProducts(link.uid),
        getUserFavoriteProductIds(link.uid),
        getUserCart(link.uid),
      ]);

      return res.json({
        telegramUser: verified.user,
        linked: true,
        profile: {
          uid: link.uid,
          displayName: link.displayName || verified.user.firstName || 'Пользователь MyBazar',
          linkedAt: link.linkedAt,
        },
        catalog,
        orders,
        chats,
        listings,
        favorites,
        cart,
      });
    } catch (err) {
      console.error('WebApp verify error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to verify WebApp session'});
    }
  });

  app.post('/api/bot/webapp/link', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const initData = typeof req.body?.initData === 'string' ? req.body.initData : '';
    const verified = validateTelegramWebAppInitData(initData);
    if (!verified.valid) {
      return res.status(401).json({error: verified.error});
    }

    try {
      const displayName =
        typeof req.body?.displayName === 'string' && req.body.displayName.trim()
          ? req.body.displayName.trim().slice(0, 100)
          : auth.user.email?.split('@')[0] || verified.user.firstName || 'Пользователь';

      await saveTelegramLink({
        chatId: verified.user.id,
        uid: auth.user.uid,
        telegramUsername: verified.user.username,
        telegramFirstName: verified.user.firstName,
        displayName,
        linkedAt: new Date().toISOString(),
      });

      await telegram.sendWelcomeAfterWebLink(verified.user.id, displayName);
      return res.json({linked: true, uid: auth.user.uid, chatId: verified.user.id});
    } catch (err) {
      console.error('WebApp link error:', sanitizeLogText(err));
      return res.status(500).json({error: 'Failed to link WebApp account'});
    }
  });

  // --- Event push notifications ---

  app.post('/api/bot/events/chat', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const chatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';
    const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId.trim() : '';
    if (!chatId || !/^[a-zA-Z0-9_-]{1,128}$/.test(chatId)) {
      return res.status(400).json({error: 'Invalid chatId'});
    }
    if (!messageId || !/^[a-zA-Z0-9_-]{1,128}$/.test(messageId)) {
      return res.status(400).json({error: 'Invalid messageId'});
    }

    try {
      const [chatDoc, msgDoc] = await Promise.all([
        getFirestoreDoc(`chats/${encodeURIComponent(chatId)}`, auth.idToken),
        getFirestoreDoc(
          `chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`,
          auth.idToken,
        ),
      ]);

      if (chatDoc.status !== 200 || !chatDoc.data || msgDoc.status !== 200 || !msgDoc.data) {
        return res.status(404).json({error: 'Chat or message not found'});
      }

      const participants = Array.isArray(chatDoc.data.participants)
        ? (chatDoc.data.participants as string[])
        : [];
      if (!participants.includes(auth.user.uid) || msgDoc.data.senderUid !== auth.user.uid) {
        return res.status(403).json({error: 'Forbidden'});
      }

      const buyerUid =
        typeof chatDoc.data.buyerUid === 'string' ? chatDoc.data.buyerUid : '';
      const sellerUid =
        typeof chatDoc.data.sellerUid === 'string' ? chatDoc.data.sellerUid : '';
      const recipientUid = auth.user.uid === buyerUid ? sellerUid : buyerUid;

      recordChatPreview({
        id: chatId,
        buyerUid,
        buyerName:
          typeof chatDoc.data.buyerName === 'string' ? chatDoc.data.buyerName : 'Покупатель',
        sellerUid,
        sellerName:
          typeof chatDoc.data.sellerName === 'string' ? chatDoc.data.sellerName : 'Продавец',
        lastProductId:
          typeof chatDoc.data.lastProductId === 'string' ? chatDoc.data.lastProductId : '',
        lastProductTitle:
          typeof chatDoc.data.lastProductTitle === 'string'
            ? chatDoc.data.lastProductTitle
            : 'Товар',
        lastMessage: typeof msgDoc.data.text === 'string' ? msgDoc.data.text.slice(0, 600) : '',
        lastMessageAt: new Date().toISOString(),
      });

      if (!recipientUid || recipientUid === auth.user.uid) {
        return res.json({ok: true, notified: false});
      }

      const sent = await telegram.sendChatNotification({
        chatId,
        recipientUid,
        senderName:
          typeof msgDoc.data.senderName === 'string' ? msgDoc.data.senderName : 'Пользователь',
        productTitle:
          typeof chatDoc.data.lastProductTitle === 'string'
            ? chatDoc.data.lastProductTitle
            : 'Товар',
        messageText: typeof msgDoc.data.text === 'string' ? msgDoc.data.text : '',
        messageId,
      });

      return res.json({ok: true, notified: sent});
    } catch (err) {
      console.error('Chat event error:', sanitizeLogText(err));
      return res.json({ok: true, notified: false});
    }
  });

  app.post('/api/bot/events/moderation', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    const action = req.body?.action;
    if (
      !productId ||
      !['approve', 'unpublish', 'restore', 'reject', 'archive'].includes(String(action))
    ) {
      return res.status(400).json({error: 'Invalid moderation payload'});
    }

    try {
      const admin = await isCallerAdmin(auth.user, auth.idToken);
      if (!admin) {
        return res.status(403).json({error: 'Forbidden'});
      }

      invalidateProductCache(productId);
      const prod = await getProductById(productId, auth.idToken).catch(() => null);
      const sellerUid =
        prod?.sellerUid ||
        (typeof req.body?.sellerUid === 'string' ? req.body.sellerUid.trim() : '');
      const title =
        prod?.title ||
        (typeof req.body?.title === 'string' ? req.body.title.trim() : 'Объявление');
      const reason =
        prod?.unpublishReason ||
        (typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined);

      if (!sellerUid) {
        return res.json({ok: true, notified: false});
      }

      const sent = await telegram.sendModerationNotification({
        productId,
        sellerUid,
        title,
        action: action as 'approve' | 'unpublish' | 'restore' | 'reject' | 'archive',
        reason,
      });

      return res.json({ok: true, notified: sent});
    } catch (err) {
      console.error('Moderation event error:', sanitizeLogText(err));
      return res.json({ok: true, notified: false});
    }
  });

  app.post('/api/bot/events/order', async (req, res) => {
    const auth = await authenticateFirebaseRequest(req, res);
    if (!auth) return;

    const orderNumber =
      typeof req.body?.orderNumber === 'string' ? req.body.orderNumber.trim() : '';
    const rawOrderId =
      typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const orderId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawOrderId) ? rawOrderId : undefined;
    if (!orderNumber || orderNumber.length > 32) {
      return res.status(400).json({error: 'Invalid orderNumber'});
    }

    try {
      const result = await findOrderByNumber(orderNumber, auth.user.uid, auth.idToken, orderId);
      if (result.status !== 200 || !result.order) {
        return res.status(404).json({error: 'Order not found'});
      }

      if (result.order.buyerUid !== auth.user.uid) {
        const admin = await isCallerAdmin(auth.user, auth.idToken);
        if (!admin) {
          return res.status(403).json({error: 'Forbidden'});
        }
      }

      saveOrderRecord(result.order);
      const report = await telegram.sendOrderNotifications(result.order, undefined, auth.idToken);
      invalidateProductCache();
      console.log(
        `Order notification processed (${result.order.orderNumber}): buyerNotified=${report.buyerNotified}, sellersNotified=${report.sellersNotified}, unlinkedSellers=${report.sellersWithoutLink.length}`,
      );
      return res.json({
        ok: true,
        notified: report.buyerNotified || report.sellersNotified > 0,
        sellersNotified: report.sellersNotified,
      });
    } catch (err) {
      console.error('Order event error:', sanitizeLogText(err));
      return res.json({ok: true, notified: false});
    }
  });

  // Legacy disk upload paths are deprecated; return clean 404 so stale listing URLs fall back cleanly
  app.get('/uploads/*', (_req, res) => {
    res.status(404).send('Not found');
  });

  if (!IS_PRODUCTION) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({error: 'Not found'});
      }
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Приложение ещё не собрано');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MyBazar server running on http://0.0.0.0:${PORT}`);
    void telegram.initWebhook();
    void resolveBotUsername(telegram);
    void warmCatalogCache();

    if (telegram.bot && hasServiceAccount()) {
      const startedAtMs = Date.now() - 10_000;
      setInterval(() => {
        void (async () => {
          try {
            const recent = await listRecentOrdersForMonitor(15);
            for (const ord of recent) {
              const createdMs = ord.createdAt ? Date.parse(ord.createdAt) : 0;
              if (createdMs && createdMs >= startedAtMs) {
                await telegram.sendOrderNotifications(ord);
              }
            }
          } catch {
            // Non-blocking order monitor
          }
        })();
      }, 20_000);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start MyBazar server:', sanitizeLogText(err));
  process.exit(1);
});
