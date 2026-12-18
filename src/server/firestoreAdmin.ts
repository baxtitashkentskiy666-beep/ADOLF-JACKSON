import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT} from 'jose';
import {DEFAULT_CATEGORIES} from '../constants/categories';

export interface FirebaseAppletConfig {
  projectId: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

export interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  project_id?: string;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export interface FirestoreProduct {
  id: string;
  title: string;
  price: number;
  oldPrice?: number;
  currency: string;
  categoryId: string;
  categoryName: string;
  imageUrl?: string;
  thumb?: string;
  description: string;
  sellerName: string;
  sellerUid: string;
  stock: number;
  condition?: 'new' | 'used';
  deliveryText?: string;
  is_active: boolean;
  status?: 'pending' | 'active' | 'unpublished' | 'archived';
  unpublishReason?: string;
  createdAt?: string;
  expiresAt?: string;
}

export interface TelegramChatPreview {
  id: string;
  buyerUid: string;
  buyerName: string;
  sellerUid: string;
  sellerName: string;
  lastProductId: string;
  lastProductTitle: string;
  lastMessage: string;
  lastMessageAt: string;
}

export interface FirestoreOrderItem {
  productId: string;
  title: string;
  price: number;
  quantity: number;
  lineTotal: number;
}

export interface FirestoreOrder {
  id: string;
  orderNumber: string;
  buyerUid: string;
  fullName: string;
  phone: string;
  city: string;
  address: string;
  paymentMethod: 'cash' | 'card' | string;
  comment?: string;
  items: FirestoreOrderItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: string;
  createdAt?: string;
}

export interface TelegramLinkRecord {
  chatId: string;
  uid: string;
  telegramUsername?: string;
  telegramFirstName?: string;
  displayName?: string;
  linkedAt: string;
}

export interface TelegramCartEntry {
  productId: string;
  quantity: number;
}

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  ),
);

function loadFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  return JSON.parse(raw) as FirebaseAppletConfig;
}

function loadServiceAccountCredentials(): ServiceAccountCredentials | null {
  const rawJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const rawB64 = String(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '').trim();
  const rawPath = String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();

  let jsonText = rawJson;
  if (!jsonText && rawB64) {
    jsonText = Buffer.from(rawB64, 'base64').toString('utf8');
  }
  if (!jsonText && rawPath && fs.existsSync(rawPath)) {
    jsonText = fs.readFileSync(rawPath, 'utf8');
  }
  if (!jsonText) {
    return null;
  }

  try {
    const parsed = JSON.parse(jsonText) as Partial<ServiceAccountCredentials>;
    if (
      typeof parsed.client_email === 'string' &&
      typeof parsed.private_key === 'string' &&
      parsed.client_email.trim() &&
      parsed.private_key.includes('BEGIN PRIVATE KEY')
    ) {
      return {
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        project_id: typeof parsed.project_id === 'string' ? parsed.project_id.trim() : undefined,
      };
    }
  } catch (err) {
    console.error(
      'Invalid FIREBASE_SERVICE_ACCOUNT_JSON:',
      err instanceof Error ? err.message : String(err),
    );
  }
  return null;
}

export const firebaseConfig = loadFirebaseConfig();
const DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';
export const FIRESTORE_DOCUMENTS_URL = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  firebaseConfig.projectId,
)}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;

const serviceAccount = loadServiceAccountCredentials();
let cachedGoogleToken: {token: string; expiresAtMs: number} | null = null;

export function hasServiceAccount(): boolean {
  return serviceAccount !== null;
}

export async function getAdminAccessToken(): Promise<string | null> {
  if (!serviceAccount) {
    return null;
  }

  const nowMs = Date.now();
  if (cachedGoogleToken && cachedGoogleToken.expiresAtMs - 300_000 > nowMs) {
    return cachedGoogleToken.token;
  }

  const privateKey = await importPKCS8(serviceAccount.private_key, 'RS256');
  const assertion = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/datastore',
  })
    .setProtectedHeader({alg: 'RS256', typ: 'JWT'})
    .setIssuer(serviceAccount.client_email)
    .setSubject(serviceAccount.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey);

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google OAuth2 failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {access_token?: string; expires_in?: number};
  if (!data.access_token) {
    throw new Error('Google OAuth2 response missing access_token');
  }

  cachedGoogleToken = {
    token: data.access_token,
    expiresAtMs: nowMs + (Number(data.expires_in) || 3600) * 1000,
  };
  return cachedGoogleToken.token;
}

export async function verifyFirebaseIdToken(
  idToken: string,
): Promise<VerifiedFirebaseUser | null> {
  if (!idToken || typeof idToken !== 'string') return null;

  try {
    const {payload} = await jwtVerify(idToken.trim(), FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      audience: firebaseConfig.projectId,
      algorithms: ['RS256'],
    });

    if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
      return null;
    }
    if (
      typeof payload.auth_time === 'number' &&
      payload.auth_time > Math.floor(Date.now() / 1000) + 300
    ) {
      return null;
    }

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return null;
  }
}

export type FirestoreRawValue =
  | {stringValue: string}
  | {integerValue: string}
  | {doubleValue: number}
  | {booleanValue: boolean}
  | {timestampValue: string}
  | {nullValue: null}
  | {arrayValue: {values?: FirestoreRawValue[]}}
  | {mapValue: {fields?: Record<string, FirestoreRawValue>}};

export function parseFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const obj = val as Record<string, unknown>;
  if ('stringValue' in obj) return obj.stringValue;
  if ('integerValue' in obj) return Number(obj.integerValue);
  if ('doubleValue' in obj) return Number(obj.doubleValue);
  if ('booleanValue' in obj) return Boolean(obj.booleanValue);
  if ('timestampValue' in obj) return obj.timestampValue;
  if ('nullValue' in obj) return null;
  if ('arrayValue' in obj) {
    const arr = obj.arrayValue as {values?: unknown[]} | undefined;
    return (arr?.values || []).map((item) => parseFirestoreValue(item));
  }
  if ('mapValue' in obj) {
    const map = obj.mapValue as {fields?: Record<string, unknown>} | undefined;
    return parseFirestoreFields(map?.fields);
  }
  return undefined;
}

export function parseFirestoreFields(
  fields: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!fields) return result;
  for (const [key, val] of Object.entries(fields)) {
    result[key] = parseFirestoreValue(val);
  }
  return result;
}

export function toFirestoreValue(val: unknown): FirestoreRawValue {
  if (val === null || val === undefined) {
    return {nullValue: null};
  }
  if (val instanceof Date) {
    return {timestampValue: val.toISOString()};
  }
  if (typeof val === 'string') {
    return {stringValue: val};
  }
  if (typeof val === 'boolean') {
    return {booleanValue: val};
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return {integerValue: String(val)};
    }
    return {doubleValue: val};
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    return {
      mapValue: {
        fields: toFirestoreFields(val as Record<string, unknown>),
      },
    };
  }
  return {stringValue: String(val)};
}

export function toFirestoreFields(
  obj: Record<string, unknown>,
): Record<string, FirestoreRawValue> {
  const fields: Record<string, FirestoreRawValue> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    fields[key] = toFirestoreValue(val);
  }
  return fields;
}

function docNameToId(name: string | undefined): string {
  if (!name) return '';
  const parts = name.split('/');
  return parts[parts.length - 1] || '';
}

async function firestoreFetch(
  relativePath: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<globalThis.Response> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  return fetch(`${FIRESTORE_DOCUMENTS_URL}${relativePath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

export async function getFirestoreDoc(
  docPath: string,
  overrideToken?: string | null,
): Promise<{status: number; id: string; data?: Record<string, unknown>}> {
  const token = overrideToken !== undefined ? overrideToken : await getAdminAccessToken();
  const cleanPath = docPath.startsWith('/') ? docPath : `/${docPath}`;
  const res = await firestoreFetch(cleanPath, {token});
  if (!res.ok) {
    return {status: res.status, id: docNameToId(cleanPath)};
  }
  const json = (await res.json()) as {name?: string; fields?: Record<string, unknown>};
  return {
    status: 200,
    id: docNameToId(json.name) || docNameToId(cleanPath),
    data: parseFirestoreFields(json.fields),
  };
}

export async function setFirestoreDoc(
  docPath: string,
  data: Record<string, unknown>,
  overrideToken?: string | null,
): Promise<boolean> {
  const token = overrideToken !== undefined ? overrideToken : await getAdminAccessToken();
  if (!token) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured');
  }
  const cleanPath = docPath.startsWith('/') ? docPath : `/${docPath}`;
  const res = await firestoreFetch(cleanPath, {
    method: 'PATCH',
    token,
    body: {fields: toFirestoreFields(data)},
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore set ${cleanPath} failed (${res.status}): ${txt.slice(0, 200)}`);
  }
  return true;
}

export async function deleteFirestoreDoc(
  docPath: string,
  overrideToken?: string | null,
): Promise<boolean> {
  const token = overrideToken !== undefined ? overrideToken : await getAdminAccessToken();
  if (!token) return false;
  const cleanPath = docPath.startsWith('/') ? docPath : `/${docPath}`;
  const res = await firestoreFetch(cleanPath, {
    method: 'DELETE',
    token,
  });
  return res.ok || res.status === 404;
}

export async function runFirestoreQuery(
  structuredQuery: Record<string, unknown>,
  overrideToken?: string | null,
  parentPath = '',
): Promise<Array<{id: string; data: Record<string, unknown>}>> {
  const token = overrideToken !== undefined ? overrideToken : await getAdminAccessToken();
  const suffix = parentPath ? `${parentPath.startsWith('/') ? parentPath : `/${parentPath}`}:runQuery` : ':runQuery';
  const res = await firestoreFetch(suffix, {
    method: 'POST',
    token,
    body: {structuredQuery},
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Firestore query failed (${res.status}): ${txt.slice(0, 200)}`);
  }
  const rows = (await res.json()) as Array<{
    document?: {name?: string; fields?: Record<string, unknown>};
  }>;
  return rows
    .filter((r) => r.document?.fields)
    .map((r) => ({
      id: docNameToId(r.document?.name),
      data: parseFirestoreFields(r.document?.fields),
    }));
}

const LISTING_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;

function normalizeCategory(rawId: unknown, rawName: unknown): {categoryId: string; categoryName: string} {
  const idStr = typeof rawId === 'string' ? rawId.trim().toLowerCase() : '';
  const nameStr = typeof rawName === 'string' ? rawName.trim().toLowerCase() : '';
  const matched = DEFAULT_CATEGORIES.find(
    (c) =>
      c.id.toLowerCase() === idStr ||
      c.slug.toLowerCase() === idStr ||
      c.name.toLowerCase() === nameStr,
  );
  if (matched) {
    return {categoryId: matched.id, categoryName: matched.name};
  }
  return {categoryId: 'other', categoryName: 'Прочее'};
}

export function mapProductDoc(id: string, raw: Record<string, unknown>): FirestoreProduct {
  const rawImg =
    (typeof raw.thumb === 'string' && raw.thumb.trim()) ||
    (typeof raw.imageUrl === 'string' && raw.imageUrl.trim()) ||
    undefined;

  const status =
    raw.status === 'pending' ||
    raw.status === 'active' ||
    raw.status === 'unpublished' ||
    raw.status === 'archived'
      ? raw.status
      : undefined;

  const {categoryId, categoryName} = normalizeCategory(raw.categoryId, raw.categoryName);
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : undefined;
  let expiresAt = typeof raw.expiresAt === 'string' ? raw.expiresAt : undefined;
  if (!expiresAt && createdAt) {
    const createdMs = Date.parse(createdAt);
    if (Number.isFinite(createdMs)) {
      expiresAt = new Date(createdMs + LISTING_LIFETIME_MS).toISOString();
    }
  }

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : id,
    title: typeof raw.title === 'string' ? raw.title : '',
    price: Number(raw.price) || 0,
    oldPrice: typeof raw.oldPrice === 'number' ? raw.oldPrice : undefined,
    currency: typeof raw.currency === 'string' ? raw.currency : 'UZS',
    categoryId,
    categoryName,
    imageUrl: rawImg,
    thumb: typeof raw.thumb === 'string' ? raw.thumb : undefined,
    description: typeof raw.description === 'string' ? raw.description : '',
    sellerName: typeof raw.sellerName === 'string' ? raw.sellerName : 'Продавец',
    sellerUid: typeof raw.sellerUid === 'string' ? raw.sellerUid : '',
    stock: Number(raw.stock ?? 0),
    condition: raw.condition === 'used' ? 'used' : 'new',
    deliveryText: typeof raw.deliveryText === 'string' ? raw.deliveryText : undefined,
    is_active: typeof raw.is_active === 'boolean' ? raw.is_active : true,
    status,
    unpublishReason:
      typeof raw.unpublishReason === 'string' && raw.unpublishReason.trim()
        ? raw.unpublishReason.trim()
        : undefined,
    createdAt,
    expiresAt,
  };
}

export function isProductAvailableForSale(p: FirestoreProduct): boolean {
  if (!p.is_active || p.status === 'unpublished' || p.status === 'pending') {
    return false;
  }
  if (p.stock <= 0) {
    return false;
  }
  if (p.expiresAt) {
    const expMs = Date.parse(p.expiresAt);
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      return false;
    }
  }
  return true;
}

// --- Public catalog queries with fast in-memory TTL + stale-while-revalidate caches ---

const CATALOG_CACHE_FRESH_MS = 30_000;
const CATALOG_CACHE_STALE_MS = 180_000;
const PRODUCT_CACHE_FRESH_MS = 30_000;
const PHOTO_URL_CACHE_MS = 10 * 60_000;

let catalogCache: {items: FirestoreProduct[]; fetchedAtMs: number} | null = null;
let catalogInflight: Promise<FirestoreProduct[]> | null = null;
const productByIdCache = new Map<string, {product: FirestoreProduct; fetchedAtMs: number}>();
const primaryPhotoCache = new Map<string, {url: string | null; fetchedAtMs: number}>();

export function invalidateProductCache(productId?: string): void {
  catalogCache = null;
  if (productId) {
    productByIdCache.delete(productId);
  } else {
    productByIdCache.clear();
  }
}

async function fetchActiveCatalogFromFirestore(limitCount = 200): Promise<FirestoreProduct[]> {
  const rows = await runFirestoreQuery({
    from: [{collectionId: 'products'}],
    where: {
      fieldFilter: {
        field: {fieldPath: 'is_active'},
        op: 'EQUAL',
        value: {booleanValue: true},
      },
    },
    limit: Math.max(limitCount, 200),
  });

  const now = Date.now();
  const active = rows
    .map((r) => mapProductDoc(r.id, r.data))
    .filter((p) => isProductAvailableForSale(p));

  catalogCache = {items: active, fetchedAtMs: now};
  for (const prod of active) {
    productByIdCache.set(prod.id, {product: prod, fetchedAtMs: now});
  }
  return active;
}

function refreshCatalogInBackground(limitCount = 200): Promise<FirestoreProduct[]> {
  if (!catalogInflight) {
    catalogInflight = fetchActiveCatalogFromFirestore(limitCount).finally(() => {
      catalogInflight = null;
    });
  }
  return catalogInflight;
}

export async function warmCatalogCache(): Promise<void> {
  await listActiveCatalogProducts(200).catch(() => []);
}

export async function listActiveCatalogProducts(limitCount = 150): Promise<FirestoreProduct[]> {
  const now = Date.now();
  if (catalogCache) {
    const age = now - catalogCache.fetchedAtMs;
    if (age < CATALOG_CACHE_FRESH_MS) {
      return catalogCache.items.slice(0, limitCount);
    }
    if (age < CATALOG_CACHE_STALE_MS) {
      void refreshCatalogInBackground(Math.max(limitCount, 200)).catch(() => {});
      return catalogCache.items.slice(0, limitCount);
    }
  }

  const fresh = await refreshCatalogInBackground(Math.max(limitCount, 200));
  return fresh.slice(0, limitCount);
}

export async function getProductById(
  productId: string,
  overrideToken?: string | null,
): Promise<FirestoreProduct | null> {
  if (!overrideToken) {
    const cached = productByIdCache.get(productId);
    if (cached && Date.now() - cached.fetchedAtMs < PRODUCT_CACHE_FRESH_MS) {
      return cached.product;
    }
  }
  const res = await getFirestoreDoc(`products/${encodeURIComponent(productId)}`, overrideToken);
  if (res.status !== 200 || !res.data) return null;
  const mapped = mapProductDoc(res.id, res.data);
  if (!overrideToken) {
    productByIdCache.set(productId, {product: mapped, fetchedAtMs: Date.now()});
  }
  return mapped;
}

export async function getProductPrimaryPhoto(
  productId: string,
  overrideToken?: string | null,
): Promise<string | null> {
  if (!overrideToken) {
    const cached = primaryPhotoCache.get(productId);
    if (cached && Date.now() - cached.fetchedAtMs < PHOTO_URL_CACHE_MS) {
      return cached.url;
    }
  }
  const docRes = await getFirestoreDoc(
    `products/${encodeURIComponent(productId)}/photos/photo-0`,
    overrideToken,
  );
  const url =
    docRes.status === 200 && typeof docRes.data?.url === 'string' && docRes.data.url.trim()
      ? docRes.data.url.trim()
      : null;
  if (!overrideToken) {
    primaryPhotoCache.set(productId, {url, fetchedAtMs: Date.now()});
  }
  return url;
}

export function findSellerUidInSnapshots(productId: string): string {
  for (const [sellerUid, list] of memorySellerListings.entries()) {
    if (list.some((p) => p.id === productId)) {
      return sellerUid;
    }
  }
  return '';
}

export async function saveSellerListingsSnapshot(
  sellerUid: string,
  products: FirestoreProduct[],
): Promise<void> {
  const clean = products
    .filter((p) => p && typeof p.id === 'string' && p.id.trim())
    .slice(0, 100)
    .map((p) => ({
      ...p,
      sellerUid,
      thumb: undefined, // Keep snapshot compact; photos are fetched directly if needed
      imageUrl: p.imageUrl && p.imageUrl.startsWith('https://') ? p.imageUrl : undefined,
    }));
  memorySellerListings.set(sellerUid, clean);
  persistBotState();
}

export async function listSellerProducts(sellerUid: string): Promise<FirestoreProduct[]> {
  if (!hasServiceAccount()) {
    const [activeAll, snapshot] = await Promise.all([
      listActiveCatalogProducts(200).catch((): FirestoreProduct[] => []),
      Promise.resolve(memorySellerListings.get(sellerUid) || []),
    ]);
    const mergedById = new Map<string, FirestoreProduct>();
    for (const p of snapshot) {
      mergedById.set(p.id, p);
    }
    for (const p of activeAll) {
      if (p.sellerUid === sellerUid) {
        mergedById.set(p.id, p);
      }
    }
    return Array.from(mergedById.values()).sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      return tb - ta;
    });
  }
  const rows = await runFirestoreQuery({
    from: [{collectionId: 'products'}],
    where: {
      fieldFilter: {
        field: {fieldPath: 'sellerUid'},
        op: 'EQUAL',
        value: {stringValue: sellerUid},
      },
    },
    limit: 100,
  });
  return rows
    .map((r) => mapProductDoc(r.id, r.data))
    .sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      return tb - ta;
    });
}

// --- User Telegram linking (Firestore backed when service account is available, plus persistent volume/memory fallback) ---

const BOT_STATE_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || path.resolve(process.cwd(), 'data');
const BOT_STATE_FILE = path.join(BOT_STATE_DIR, 'telegram-bot-state.json');

interface PersistedBotState {
  links: TelegramLinkRecord[];
  carts: Array<{uid: string; items: TelegramCartEntry[]}>;
  favorites?: Array<{uid: string; productIds: string[]}>;
  sellerListings?: Array<{uid: string; products: FirestoreProduct[]}>;
  ordersByBuyer?: Array<{uid: string; orders: FirestoreOrder[]}>;
  chatsByUser?: Array<{uid: string; chats: TelegramChatPreview[]}>;
  shortRefs?: Array<{key: string; val: string}>;
}

const memoryLinksByChat = new Map<string, TelegramLinkRecord>();
const memoryLinksByUid = new Map<string, TelegramLinkRecord>();
const memoryCarts = new Map<string, TelegramCartEntry[]>();
const memoryFavorites = new Map<string, string[]>();
const memorySellerListings = new Map<string, FirestoreProduct[]>();
const memoryOrdersByBuyer = new Map<string, FirestoreOrder[]>();
const memoryChatsByUser = new Map<string, TelegramChatPreview[]>();
const memoryShortRefs = new Map<string, string>();
const memoryCodes = new Map<
  string,
  {
    code: string;
    token: string;
    uid?: string;
    chatId?: string;
    displayName?: string;
    telegramUsername?: string;
    telegramFirstName?: string;
    expiresAtMs: number;
  }
>();

function loadPersistedBotState(): void {
  try {
    if (!fs.existsSync(BOT_STATE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(BOT_STATE_FILE, 'utf8')) as Partial<PersistedBotState>;
    if (Array.isArray(raw.links)) {
      for (const link of raw.links) {
        if (link && typeof link.chatId === 'string' && typeof link.uid === 'string') {
          memoryLinksByChat.set(link.chatId, link);
          memoryLinksByUid.set(link.uid, link);
        }
      }
    }
    if (Array.isArray(raw.carts)) {
      for (const c of raw.carts) {
        if (c && typeof c.uid === 'string' && Array.isArray(c.items)) {
          memoryCarts.set(c.uid, c.items);
        }
      }
    }
    if (Array.isArray(raw.favorites)) {
      for (const f of raw.favorites) {
        if (f && typeof f.uid === 'string' && Array.isArray(f.productIds)) {
          memoryFavorites.set(
            f.uid,
            f.productIds.filter((id): id is string => typeof id === 'string' && Boolean(id)),
          );
        }
      }
    }
    if (Array.isArray(raw.sellerListings)) {
      for (const sl of raw.sellerListings) {
        if (sl && typeof sl.uid === 'string' && Array.isArray(sl.products)) {
          memorySellerListings.set(sl.uid, sl.products);
        }
      }
    }
    if (Array.isArray(raw.shortRefs)) {
      for (const r of raw.shortRefs) {
        if (r && typeof r.key === 'string' && typeof r.val === 'string') {
          memoryShortRefs.set(r.key, r.val);
        }
      }
    }
    if (Array.isArray(raw.ordersByBuyer)) {
      for (const ob of raw.ordersByBuyer) {
        if (ob && typeof ob.uid === 'string' && Array.isArray(ob.orders)) {
          memoryOrdersByBuyer.set(ob.uid, ob.orders);
        }
      }
    }
    if (Array.isArray(raw.chatsByUser)) {
      for (const cu of raw.chatsByUser) {
        if (cu && typeof cu.uid === 'string' && Array.isArray(cu.chats)) {
          memoryChatsByUser.set(cu.uid, cu.chats);
        }
      }
    }
  } catch {
    // Ignore unreadable fallback state
  }
}

function persistBotState(): void {
  try {
    fs.mkdirSync(BOT_STATE_DIR, {recursive: true});
    const recentRefs = Array.from(memoryShortRefs.entries()).slice(-1000);
    const payload: PersistedBotState = {
      links: Array.from(memoryLinksByChat.values()),
      carts: Array.from(memoryCarts.entries()).map(([uid, items]) => ({uid, items})),
      favorites: Array.from(memoryFavorites.entries()).map(([uid, productIds]) => ({uid, productIds})),
      sellerListings: Array.from(memorySellerListings.entries()).map(([uid, products]) => ({
        uid,
        products,
      })),
      ordersByBuyer: Array.from(memoryOrdersByBuyer.entries()).map(([uid, orders]) => ({
        uid,
        orders: orders.slice(0, 30),
      })),
      chatsByUser: Array.from(memoryChatsByUser.entries()).map(([uid, chats]) => ({
        uid,
        chats: chats.slice(0, 40),
      })),
      shortRefs: recentRefs.map(([key, val]) => ({key, val})),
    };
    fs.writeFileSync(BOT_STATE_FILE, JSON.stringify(payload), 'utf8');
  } catch {
    // Ignore disk write issues in read-only environments
  }
}

export function getCachedPhotoFileId(cacheKey: string): string | null {
  return memoryShortRefs.get(`tgfid:${cacheKey}`) || null;
}

export function setCachedPhotoFileId(cacheKey: string, fileId: string): void {
  if (!cacheKey || !fileId) return;
  const fullKey = `tgfid:${cacheKey}`;
  if (memoryShortRefs.get(fullKey) !== fileId) {
    memoryShortRefs.set(fullKey, fileId);
    persistBotState();
  }
}

export function registerShortRef(prefix: string, value: string): string {
  const hash = crypto.createHash('sha1').update(`${prefix}:${value}`).digest('base64url').slice(0, 12);
  const key = `${prefix}:${hash}`;
  if (memoryShortRefs.get(key) !== value) {
    memoryShortRefs.set(key, value);
    persistBotState();
  }
  return key;
}

export function resolveShortRef(key: string): string | null {
  return memoryShortRefs.get(key) || null;
}

loadPersistedBotState();

export async function getTelegramLinkByChatId(
  chatId: string,
): Promise<TelegramLinkRecord | null> {
  const key = String(chatId).trim();
  if (hasServiceAccount()) {
    const res = await getFirestoreDoc(`telegram_links/${encodeURIComponent(key)}`);
    if (res.status === 200 && res.data && typeof res.data.uid === 'string') {
      const record: TelegramLinkRecord = {
        chatId: key,
        uid: res.data.uid,
        telegramUsername:
          typeof res.data.telegramUsername === 'string' ? res.data.telegramUsername : undefined,
        telegramFirstName:
          typeof res.data.telegramFirstName === 'string' ? res.data.telegramFirstName : undefined,
        displayName: typeof res.data.displayName === 'string' ? res.data.displayName : undefined,
        linkedAt:
          typeof res.data.linkedAt === 'string' ? res.data.linkedAt : new Date().toISOString(),
      };
      memoryLinksByChat.set(key, record);
      memoryLinksByUid.set(record.uid, record);
      return record;
    }
    return null;
  }
  return memoryLinksByChat.get(key) || null;
}

export async function getTelegramLinkByUid(uid: string): Promise<TelegramLinkRecord | null> {
  const key = uid.trim();
  if (hasServiceAccount()) {
    const res = await getFirestoreDoc(`telegram_user_links/${encodeURIComponent(key)}`);
    if (res.status === 200 && res.data && typeof res.data.chatId === 'string') {
      const record: TelegramLinkRecord = {
        chatId: res.data.chatId,
        uid: key,
        telegramUsername:
          typeof res.data.telegramUsername === 'string' ? res.data.telegramUsername : undefined,
        telegramFirstName:
          typeof res.data.telegramFirstName === 'string' ? res.data.telegramFirstName : undefined,
        displayName: typeof res.data.displayName === 'string' ? res.data.displayName : undefined,
        linkedAt:
          typeof res.data.linkedAt === 'string' ? res.data.linkedAt : new Date().toISOString(),
      };
      memoryLinksByChat.set(record.chatId, record);
      memoryLinksByUid.set(key, record);
      return record;
    }
    return null;
  }
  return memoryLinksByUid.get(key) || null;
}

export async function saveTelegramLink(record: TelegramLinkRecord): Promise<void> {
  const previousForChat = await getTelegramLinkByChatId(record.chatId);
  if (previousForChat && previousForChat.uid !== record.uid) {
    memoryLinksByUid.delete(previousForChat.uid);
    if (hasServiceAccount()) {
      await deleteFirestoreDoc(`telegram_user_links/${encodeURIComponent(previousForChat.uid)}`).catch(
        () => {},
      );
    }
  }
  const previousForUid = await getTelegramLinkByUid(record.uid);
  if (previousForUid && previousForUid.chatId !== record.chatId) {
    memoryLinksByChat.delete(previousForUid.chatId);
    if (hasServiceAccount()) {
      await deleteFirestoreDoc(`telegram_links/${encodeURIComponent(previousForUid.chatId)}`).catch(
        () => {},
      );
    }
  }

  memoryLinksByChat.set(record.chatId, record);
  memoryLinksByUid.set(record.uid, record);
  persistBotState();

  if (hasServiceAccount()) {
    const payload = {
      chatId: record.chatId,
      uid: record.uid,
      telegramUsername: record.telegramUsername || '',
      telegramFirstName: record.telegramFirstName || '',
      displayName: record.displayName || '',
      linkedAt: record.linkedAt,
    };
    await Promise.all([
      setFirestoreDoc(`telegram_links/${encodeURIComponent(record.chatId)}`, payload),
      setFirestoreDoc(`telegram_user_links/${encodeURIComponent(record.uid)}`, payload),
    ]);
  }
}

export async function removeTelegramLinkByUid(uid: string): Promise<void> {
  const existing = await getTelegramLinkByUid(uid);
  memoryLinksByUid.delete(uid);
  if (existing) {
    memoryLinksByChat.delete(existing.chatId);
  }
  persistBotState();
  if (hasServiceAccount()) {
    await deleteFirestoreDoc(`telegram_user_links/${encodeURIComponent(uid)}`);
    if (existing) {
      await deleteFirestoreDoc(`telegram_links/${encodeURIComponent(existing.chatId)}`);
    }
  }
}

export async function removeTelegramLinkByChatId(chatId: string): Promise<void> {
  const existing = await getTelegramLinkByChatId(chatId);
  memoryLinksByChat.delete(chatId);
  if (existing) {
    memoryLinksByUid.delete(existing.uid);
  }
  persistBotState();
  if (hasServiceAccount()) {
    await deleteFirestoreDoc(`telegram_links/${encodeURIComponent(chatId)}`);
    if (existing) {
      await deleteFirestoreDoc(`telegram_user_links/${encodeURIComponent(existing.uid)}`);
    }
  }
}

// --- One-time codes & deep link tokens ---

export async function createWebLinkSession(params: {
  uid: string;
  displayName?: string;
}): Promise<{code: string; token: string; expiresInSeconds: number}> {
  const code = String(crypto.randomInt(100000, 999999));
  const token = crypto.randomBytes(18).toString('base64url');
  const expiresAtMs = Date.now() + 10 * 60_000;

  const docData = {
    direction: 'web_to_tg',
    code,
    token,
    uid: params.uid,
    displayName: params.displayName || '',
    expiresAtMs,
    createdAt: new Date().toISOString(),
  };

  memoryCodes.set(`code:${code}`, {...docData, expiresAtMs});
  memoryCodes.set(`token:${token}`, {...docData, expiresAtMs});

  if (hasServiceAccount()) {
    await Promise.all([
      setFirestoreDoc(`telegram_link_tokens/code_${code}`, docData),
      setFirestoreDoc(`telegram_link_tokens/tok_${token}`, docData),
    ]);
  }

  return {code, token, expiresInSeconds: 600};
}

export async function createBotAuthToken(params: {
  chatId: string;
  telegramUsername?: string;
  telegramFirstName?: string;
}): Promise<{token: string; expiresInSeconds: number}> {
  const token = crypto.randomBytes(18).toString('base64url');
  const code = token;
  const expiresAtMs = Date.now() + 10 * 60_000;

  const docData = {
    direction: 'tg_to_web',
    code,
    token,
    chatId: params.chatId,
    telegramUsername: params.telegramUsername || '',
    telegramFirstName: params.telegramFirstName || '',
    expiresAtMs,
    createdAt: new Date().toISOString(),
  };

  memoryCodes.set(`tg_tok:${token}`, docData);
  if (hasServiceAccount()) {
    await setFirestoreDoc(`telegram_link_tokens/tgtok_${token}`, docData);
  }

  return {token, expiresInSeconds: 600};
}

export async function consumeWebLinkTokenOrCode(
  input: string,
): Promise<{uid: string; displayName?: string} | null> {
  const clean = input.trim();
  if (!clean) return null;

  const memToken = memoryCodes.get(`token:${clean}`);
  const memCode = memoryCodes.get(`code:${clean}`);
  const foundMem = memToken || memCode;

  if (foundMem && foundMem.uid) {
    if (foundMem.expiresAtMs < Date.now()) {
      memoryCodes.delete(`token:${foundMem.token}`);
      memoryCodes.delete(`code:${foundMem.code}`);
      return null;
    }
    memoryCodes.delete(`token:${foundMem.token}`);
    memoryCodes.delete(`code:${foundMem.code}`);
    if (hasServiceAccount()) {
      await Promise.all([
        deleteFirestoreDoc(`telegram_link_tokens/code_${foundMem.code}`),
        deleteFirestoreDoc(`telegram_link_tokens/tok_${foundMem.token}`),
      ]).catch(() => {});
    }
    return {uid: foundMem.uid, displayName: foundMem.displayName};
  }

  if (hasServiceAccount()) {
    const isNumericCode = /^\d{6}$/.test(clean);
    const docId = isNumericCode ? `code_${clean}` : `tok_${clean}`;
    const res = await getFirestoreDoc(`telegram_link_tokens/${encodeURIComponent(docId)}`);
    if (res.status === 200 && res.data && typeof res.data.uid === 'string') {
      const exp = Number(res.data.expiresAtMs || 0);
      const code = typeof res.data.code === 'string' ? res.data.code : '';
      const token = typeof res.data.token === 'string' ? res.data.token : '';
      await Promise.all([
        code ? deleteFirestoreDoc(`telegram_link_tokens/code_${code}`) : Promise.resolve(true),
        token ? deleteFirestoreDoc(`telegram_link_tokens/tok_${token}`) : Promise.resolve(true),
      ]).catch(() => {});
      if (exp < Date.now()) {
        return null;
      }
      return {
        uid: res.data.uid,
        displayName: typeof res.data.displayName === 'string' ? res.data.displayName : undefined,
      };
    }
  }

  return null;
}

export async function consumeBotAuthToken(token: string): Promise<{
  chatId: string;
  telegramUsername?: string;
  telegramFirstName?: string;
} | null> {
  const clean = token.trim();
  if (!clean) return null;

  const mem = memoryCodes.get(`tg_tok:${clean}`);
  if (mem && mem.chatId) {
    memoryCodes.delete(`tg_tok:${clean}`);
    if (hasServiceAccount()) {
      await deleteFirestoreDoc(`telegram_link_tokens/tgtok_${encodeURIComponent(clean)}`).catch(
        () => {},
      );
    }
    if (mem.expiresAtMs < Date.now()) return null;
    return {
      chatId: mem.chatId,
      telegramUsername: mem.telegramUsername,
      telegramFirstName: mem.telegramFirstName,
    };
  }

  if (hasServiceAccount()) {
    const res = await getFirestoreDoc(`telegram_link_tokens/tgtok_${encodeURIComponent(clean)}`);
    if (res.status === 200 && res.data && typeof res.data.chatId === 'string') {
      await deleteFirestoreDoc(`telegram_link_tokens/tgtok_${encodeURIComponent(clean)}`).catch(
        () => {},
      );
      if (Number(res.data.expiresAtMs || 0) < Date.now()) return null;
      return {
        chatId: res.data.chatId,
        telegramUsername:
          typeof res.data.telegramUsername === 'string' ? res.data.telegramUsername : undefined,
        telegramFirstName:
          typeof res.data.telegramFirstName === 'string' ? res.data.telegramFirstName : undefined,
      };
    }
  }

  return null;
}

// --- Favorites & Cart synchronization ---

export async function getUserFavoriteProductIds(uid: string): Promise<string[]> {
  if (!hasServiceAccount()) {
    return memoryFavorites.get(uid) || [];
  }
  const rows = await runFirestoreQuery(
    {
      from: [{collectionId: 'favorites'}],
      limit: 100,
    },
    undefined,
    `users/${encodeURIComponent(uid)}`,
  );
  const ids = rows
    .map((r) => (typeof r.data.productId === 'string' && r.data.productId ? r.data.productId : r.id))
    .filter(Boolean);
  memoryFavorites.set(uid, ids);
  return ids;
}

export async function setUserFavoriteProductIds(uid: string, productIds: string[]): Promise<void> {
  const clean = Array.from(
    new Set(productIds.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim())),
  ).slice(0, 200);
  memoryFavorites.set(uid, clean);
  persistBotState();
}

export async function toggleUserFavorite(uid: string, productId: string): Promise<boolean> {
  if (!hasServiceAccount()) {
    const current = memoryFavorites.get(uid) || [];
    const exists = current.includes(productId);
    const next = exists ? current.filter((id) => id !== productId) : [productId, ...current];
    memoryFavorites.set(uid, next);
    persistBotState();
    return !exists;
  }
  const docPath = `users/${encodeURIComponent(uid)}/favorites/${encodeURIComponent(productId)}`;
  const existing = await getFirestoreDoc(docPath);
  if (existing.status === 200) {
    await deleteFirestoreDoc(docPath);
    return false;
  }
  await setFirestoreDoc(docPath, {
    userId: uid,
    productId,
    createdAt: new Date(),
  });
  return true;
}

export async function getUserCart(uid: string): Promise<TelegramCartEntry[]> {
  if (hasServiceAccount()) {
    const res = await getFirestoreDoc(`telegram_carts/${encodeURIComponent(uid)}`);
    if (res.status === 200 && Array.isArray(res.data?.items)) {
      const parsed = (res.data.items as Array<Record<string, unknown>>)
        .filter((it) => typeof it?.productId === 'string' && Number(it?.quantity) > 0)
        .map((it) => ({
          productId: String(it.productId),
          quantity: Math.floor(Number(it.quantity)),
        }));
      memoryCarts.set(uid, parsed);
      return parsed;
    }
    return [];
  }
  return memoryCarts.get(uid) || [];
}

export async function saveUserCart(uid: string, items: TelegramCartEntry[]): Promise<void> {
  const clean = items
    .filter((i) => i.productId && i.quantity > 0)
    .slice(0, 50)
    .map((i) => ({productId: i.productId, quantity: Math.floor(i.quantity)}));

  memoryCarts.set(uid, clean);
  persistBotState();
  if (hasServiceAccount()) {
    await setFirestoreDoc(`telegram_carts/${encodeURIComponent(uid)}`, {
      uid,
      items: clean,
      updatedAt: new Date().toISOString(),
    });
  }
}

// --- Orders, Chats, and Admins ---

export async function getUserProfile(uid: string): Promise<{displayName?: string}> {
  const res = await getFirestoreDoc(`users/${encodeURIComponent(uid)}`);
  if (res.status === 200 && typeof res.data?.displayName === 'string') {
    return {displayName: res.data.displayName};
  }
  return {};
}

export async function isCallerAdmin(user: VerifiedFirebaseUser, idToken: string): Promise<boolean> {
  if (!user.emailVerified || !user.email) return false;
  if (user.email.trim().toLowerCase() === 'artemmakima@gmail.com') return true;
  const adminId = user.email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  const res = await getFirestoreDoc(`admins/${encodeURIComponent(adminId)}`, idToken);
  return res.status === 200;
}

export function mapOrderDoc(id: string, data: Record<string, unknown>): FirestoreOrder {
  const rawItems = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
  return {
    id,
    orderNumber: typeof data.orderNumber === 'string' ? data.orderNumber : id,
    buyerUid: typeof data.buyerUid === 'string' ? data.buyerUid : '',
    fullName: typeof data.fullName === 'string' ? data.fullName : '',
    phone: typeof data.phone === 'string' ? data.phone : '',
    city: typeof data.city === 'string' ? data.city : '',
    address: typeof data.address === 'string' ? data.address : '',
    paymentMethod: typeof data.paymentMethod === 'string' ? data.paymentMethod : 'cash',
    comment: typeof data.comment === 'string' ? data.comment : undefined,
    items: rawItems.map((it) => ({
      productId: typeof it.productId === 'string' ? it.productId : '',
      title: typeof it.title === 'string' ? it.title : 'Товар',
      price: Number(it.price) || 0,
      quantity: Number(it.quantity) || 1,
      lineTotal: Number(it.lineTotal) || 0,
    })),
    subtotal: Number(data.subtotal) || 0,
    deliveryFee: Number(data.deliveryFee) || 0,
    total: Number(data.total) || 0,
    status: typeof data.status === 'string' ? data.status : 'confirmed',
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
  };
}

export async function findOrderByNumber(
  orderNumber: string,
  uid: string,
  userToken?: string,
  orderId?: string,
): Promise<{status: number; order?: FirestoreOrder}> {
  // Prefer admin token when service account is configured; otherwise fall back to caller's Firebase ID token
  const token = (await getAdminAccessToken()) || userToken || null;

  if (orderId) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const byId = await getFirestoreDoc(`orders/${encodeURIComponent(orderId)}`, token);
      if (byId.status === 200 && byId.data) {
        const mapped = mapOrderDoc(byId.id, byId.data);
        if (!orderNumber || mapped.orderNumber === orderNumber) {
          saveOrderRecord(mapped);
          return {status: 200, order: mapped};
        }
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }

  const direct = await getFirestoreDoc(`orders/${encodeURIComponent(orderNumber)}`, token);
  if (direct.status === 200 && direct.data) {
    return {status: 200, order: mapOrderDoc(direct.id, direct.data)};
  }

  const byBuyer = await runFirestoreQuery(
    {
      from: [{collectionId: 'orders'}],
      where: {
        fieldFilter: {
          field: {fieldPath: 'buyerUid'},
          op: 'EQUAL',
          value: {stringValue: uid},
        },
      },
    },
    token,
  );
  const foundOwn = byBuyer.find((d) => d.data.orderNumber === orderNumber);
  if (foundOwn) {
    return {status: 200, order: mapOrderDoc(foundOwn.id, foundOwn.data)};
  }

  if (token) {
    try {
      const byNum = await runFirestoreQuery(
        {
          from: [{collectionId: 'orders'}],
          where: {
            fieldFilter: {
              field: {fieldPath: 'orderNumber'},
              op: 'EQUAL',
              value: {stringValue: orderNumber},
            },
          },
          limit: 1,
        },
        token,
      );
      if (byNum[0]) {
        return {status: 200, order: mapOrderDoc(byNum[0].id, byNum[0].data)};
      }
    } catch {
      // Ignore if caller lacks admin list permission
    }
  }

  return {status: 404};
}

export async function listRecentOrdersForMonitor(limitCount = 15): Promise<FirestoreOrder[]> {
  if (!hasServiceAccount()) {
    return [];
  }
  const rows = await runFirestoreQuery({
    from: [{collectionId: 'orders'}],
    orderBy: [{field: {fieldPath: 'createdAt'}, direction: 'DESCENDING'}],
    limit: limitCount,
  });
  return rows.map((r) => mapOrderDoc(r.id, r.data));
}

export async function createOrderFromTelegramCart(params: {
  uid: string;
  fullName: string;
  phone: string;
  city: string;
  address: string;
  paymentMethod: 'cash' | 'card';
}): Promise<{order: FirestoreOrder; sellerIdsByProduct: Map<string, string>}> {
  const cartEntries = await getUserCart(params.uid);
  if (cartEntries.length === 0) {
    throw new Error('EMPTY_CART:Ваша корзина пуста.');
  }

  const resolvedProducts: Array<{product: FirestoreProduct; quantity: number}> = [];
  for (const entry of cartEntries) {
    const product = await getProductById(entry.productId);
    if (!product || !isProductAvailableForSale(product)) {
      throw new Error(
        `UNAVAILABLE:Товар «${product?.title || entry.productId}» уже продан или недоступен.`,
      );
    }
    if (product.stock < entry.quantity) {
      throw new Error(
        `STOCK:Товара «${product.title}» осталось только ${product.stock} шт.`,
      );
    }
    resolvedProducts.push({product, quantity: entry.quantity});
  }

  const orderId = `ord-${crypto.randomUUID()}`;
  const orderNumber = `MB-${crypto.randomInt(100000, 999999)}`;
  const items: FirestoreOrderItem[] = resolvedProducts.map(({product, quantity}) => ({
    productId: product.id,
    title: product.title.slice(0, 120),
    price: Math.round(product.price),
    quantity,
    lineTotal: Math.round(product.price * quantity),
  }));

  const subtotal = items.reduce((sum, it) => sum + it.lineTotal, 0);
  const deliveryFee = subtotal >= 500_000 ? 0 : 35_000;
  const total = subtotal + deliveryFee;

  const sellerIdsByProduct = new Map<string, string>();
  for (const {product} of resolvedProducts) {
    if (product.sellerUid) {
      sellerIdsByProduct.set(product.id, product.sellerUid);
    }
  }

  const token = await getAdminAccessToken();
  if (!token) {
    throw new Error('SERVICE_ACCOUNT_REQUIRED');
  }

  // Decrement stock & create order in Firestore
  await Promise.all(
    resolvedProducts.map(({product, quantity}) =>
      firestoreFetch(`/products/${encodeURIComponent(product.id)}?updateMask.fieldPaths=stock`, {
        method: 'PATCH',
        token,
        body: {
          fields: toFirestoreFields({
            stock: Math.max(0, product.stock - quantity),
          }),
        },
      }),
    ),
  );

  const now = new Date();
  await setFirestoreDoc(
    `orders/${orderId}`,
    {
      orderNumber,
      buyerUid: params.uid,
      fullName: params.fullName.slice(0, 100),
      phone: params.phone.slice(0, 30),
      city: params.city.slice(0, 80),
      address: params.address.slice(0, 250),
      paymentMethod: params.paymentMethod,
      items,
      subtotal,
      deliveryFee,
      total,
      status: 'confirmed',
      createdAt: now,
    },
    token,
  );

  await saveUserCart(params.uid, []);

  const builtOrder: FirestoreOrder = {
    id: orderId,
    orderNumber,
    buyerUid: params.uid,
    fullName: params.fullName,
    phone: params.phone,
    city: params.city,
    address: params.address,
    paymentMethod: params.paymentMethod,
    items,
    subtotal,
    deliveryFee,
    total,
    status: 'confirmed',
    createdAt: now.toISOString(),
  };
  saveOrderRecord(builtOrder);

  return {
    order: builtOrder,
    sellerIdsByProduct,
  };
}

export function saveOrderRecord(order: FirestoreOrder): void {
  if (!order.buyerUid) return;
  const list = memoryOrdersByBuyer.get(order.buyerUid) || [];
  const next = [order, ...list.filter((o) => o.orderNumber !== order.orderNumber)].slice(0, 30);
  memoryOrdersByBuyer.set(order.buyerUid, next);
  persistBotState();
}

export async function listBuyerOrders(uid: string): Promise<FirestoreOrder[]> {
  if (hasServiceAccount()) {
    try {
      const rows = await runFirestoreQuery({
        from: [{collectionId: 'orders'}],
        where: {
          fieldFilter: {
            field: {fieldPath: 'buyerUid'},
            op: 'EQUAL',
            value: {stringValue: uid},
          },
        },
        limit: 30,
      });
      const mapped = rows
        .map((r) => mapOrderDoc(r.id, r.data))
        .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
      if (mapped.length > 0) {
        memoryOrdersByBuyer.set(uid, mapped);
        persistBotState();
      }
      return mapped;
    } catch {
      // Fallback to persisted state
    }
  }
  return memoryOrdersByBuyer.get(uid) || [];
}

export function recordChatPreview(chat: TelegramChatPreview): void {
  const uids = Array.from(new Set([chat.buyerUid, chat.sellerUid].filter(Boolean)));
  for (const uid of uids) {
    const existing = memoryChatsByUser.get(uid) || [];
    const next = [chat, ...existing.filter((c) => c.id !== chat.id)]
      .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt))
      .slice(0, 40);
    memoryChatsByUser.set(uid, next);
  }
  persistBotState();
}

export function saveUserChatsSnapshot(uid: string, chats: TelegramChatPreview[]): void {
  const clean = chats
    .filter((c) => c && typeof c.id === 'string' && c.id.trim())
    .slice(0, 40);
  memoryChatsByUser.set(uid, clean);
  persistBotState();
}

export async function listUserChats(uid: string): Promise<TelegramChatPreview[]> {
  if (hasServiceAccount()) {
    try {
      const rows = await runFirestoreQuery({
        from: [{collectionId: 'chats'}],
        where: {
          fieldFilter: {
            field: {fieldPath: 'participants'},
            op: 'ARRAY_CONTAINS',
            value: {stringValue: uid},
          },
        },
        limit: 30,
      });
      const mapped: TelegramChatPreview[] = rows
        .map((r) => ({
          id: typeof r.data.id === 'string' ? r.data.id : r.id,
          buyerUid: typeof r.data.buyerUid === 'string' ? r.data.buyerUid : '',
          buyerName: typeof r.data.buyerName === 'string' ? r.data.buyerName : 'Покупатель',
          sellerUid: typeof r.data.sellerUid === 'string' ? r.data.sellerUid : '',
          sellerName: typeof r.data.sellerName === 'string' ? r.data.sellerName : 'Продавец',
          lastProductId: typeof r.data.lastProductId === 'string' ? r.data.lastProductId : '',
          lastProductTitle:
            typeof r.data.lastProductTitle === 'string' ? r.data.lastProductTitle : 'Товар',
          lastMessage: typeof r.data.lastMessage === 'string' ? r.data.lastMessage : '',
          lastMessageAt:
            typeof r.data.lastMessageAt === 'string'
              ? r.data.lastMessageAt
              : new Date().toISOString(),
        }))
        .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));
      if (mapped.length > 0) {
        memoryChatsByUser.set(uid, mapped);
        persistBotState();
      }
      return mapped;
    } catch {
      // Fallback to cached snapshots
    }
  }
  return memoryChatsByUser.get(uid) || [];
}

export async function appendChatReplyFromTelegram(params: {
  chatId: string;
  senderUid: string;
  text: string;
  fallbackProduct?: {productId: string; productTitle: string; sellerUid: string; sellerName: string; senderName?: string};
}): Promise<{
  recipientUid: string;
  senderName: string;
  productTitle: string;
  storedInFirestore: boolean;
} | null> {
  const cleanText = params.text.trim().slice(0, 1500);
  if (!cleanText) return null;
  const now = new Date();
  const token = await getAdminAccessToken();

  if (token) {
    const chatRes = await getFirestoreDoc(`chats/${encodeURIComponent(params.chatId)}`, token);
    if (chatRes.status === 200 && chatRes.data) {
      const chat = chatRes.data;
      const participants = Array.isArray(chat.participants) ? (chat.participants as string[]) : [];
      if (!participants.includes(params.senderUid)) return null;

      const buyerUid = typeof chat.buyerUid === 'string' ? chat.buyerUid : '';
      const sellerUid = typeof chat.sellerUid === 'string' ? chat.sellerUid : '';
      const buyerName = typeof chat.buyerName === 'string' ? chat.buyerName : 'Покупатель';
      const sellerName = typeof chat.sellerName === 'string' ? chat.sellerName : 'Продавец';
      const productTitle = typeof chat.lastProductTitle === 'string' ? chat.lastProductTitle : 'Товар';
      const productId = typeof chat.lastProductId === 'string' ? chat.lastProductId : '';

      const isBuyer = params.senderUid === buyerUid;
      const senderName = isBuyer ? buyerName : sellerName;
      const recipientUid = isBuyer ? sellerUid : buyerUid;

      const messageId = `msg-${crypto.randomUUID()}`;
      await setFirestoreDoc(
        `chats/${encodeURIComponent(params.chatId)}/messages/${encodeURIComponent(messageId)}`,
        {
          id: messageId,
          senderUid: params.senderUid,
          senderName,
          text: cleanText,
          type: 'text',
          createdAt: now,
        },
        token,
      );

      await firestoreFetch(
        `/chats/${encodeURIComponent(params.chatId)}?updateMask.fieldPaths=lastMessage&updateMask.fieldPaths=lastMessageAt&updateMask.fieldPaths=updatedAt`,
        {
          method: 'PATCH',
          token,
          body: {
            fields: toFirestoreFields({
              lastMessage: cleanText.slice(0, 600),
              lastMessageAt: now,
              updatedAt: now,
            }),
          },
        },
      );

      recordChatPreview({
        id: params.chatId,
        buyerUid,
        buyerName,
        sellerUid,
        sellerName,
        lastProductId: productId,
        lastProductTitle: productTitle,
        lastMessage: cleanText.slice(0, 600),
        lastMessageAt: now.toISOString(),
      });

      return {recipientUid, senderName, productTitle, storedInFirestore: true};
    }

    if (params.fallbackProduct) {
      const fb = params.fallbackProduct;
      const buyerName = (fb.senderName || 'Покупатель').slice(0, 100);
      const sellerName = (fb.sellerName || 'Продавец').slice(0, 100);
      const productTitle = (fb.productTitle || 'Товар').slice(0, 140);
      const participants =
        params.senderUid === fb.sellerUid
          ? [params.senderUid]
          : [params.senderUid, fb.sellerUid];
      const messageId = `msg-${crypto.randomUUID()}`;

      await setFirestoreDoc(
        `chats/${encodeURIComponent(params.chatId)}`,
        {
          id: params.chatId,
          participants,
          buyerUid: params.senderUid,
          buyerName,
          sellerUid: fb.sellerUid,
          sellerName,
          lastProductId: fb.productId,
          lastProductTitle: productTitle,
          lastMessage: cleanText.slice(0, 600),
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        },
        token,
      );

      await setFirestoreDoc(
        `chats/${encodeURIComponent(params.chatId)}/messages/${encodeURIComponent(messageId)}`,
        {
          id: messageId,
          senderUid: params.senderUid,
          senderName: buyerName,
          text: cleanText,
          type: 'text',
          createdAt: now,
        },
        token,
      );

      recordChatPreview({
        id: params.chatId,
        buyerUid: params.senderUid,
        buyerName,
        sellerUid: fb.sellerUid,
        sellerName,
        lastProductId: fb.productId,
        lastProductTitle: productTitle,
        lastMessage: cleanText.slice(0, 600),
        lastMessageAt: now.toISOString(),
      });

      return {recipientUid: fb.sellerUid, senderName: buyerName, productTitle, storedInFirestore: true};
    }
    return null;
  }

  // Fallback without service account: route via cached chat previews / direct seller lookup
  const cached = (memoryChatsByUser.get(params.senderUid) || []).find(
    (c) => c.id === params.chatId,
  );
  if (cached) {
    const isBuyer = params.senderUid === cached.buyerUid;
    const senderName = isBuyer ? cached.buyerName : cached.sellerName;
    const recipientUid = isBuyer ? cached.sellerUid : cached.buyerUid;
    recordChatPreview({
      ...cached,
      lastMessage: cleanText.slice(0, 600),
      lastMessageAt: now.toISOString(),
    });
    return {
      recipientUid,
      senderName,
      productTitle: cached.lastProductTitle,
      storedInFirestore: false,
    };
  }
  if (params.fallbackProduct) {
    const fb = params.fallbackProduct;
    const buyerName = (fb.senderName || 'Покупатель').slice(0, 100);
    recordChatPreview({
      id: params.chatId,
      buyerUid: params.senderUid,
      buyerName,
      sellerUid: fb.sellerUid,
      sellerName: fb.sellerName || 'Продавец',
      lastProductId: fb.productId,
      lastProductTitle: fb.productTitle || 'Товар',
      lastMessage: cleanText.slice(0, 600),
      lastMessageAt: now.toISOString(),
    });
    return {
      recipientUid: fb.sellerUid,
      senderName: buyerName,
      productTitle: fb.productTitle,
      storedInFirestore: false,
    };
  }
  return null;
}
