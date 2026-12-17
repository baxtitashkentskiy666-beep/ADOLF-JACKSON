import {Timestamp, type DocumentData} from 'firebase/firestore';
import {DEFAULT_CATEGORIES} from '../constants/categories';
import type {Product} from '../types/marketplace';

export const LISTING_LIFETIME_DAYS = 14;
export const LISTING_LIFETIME_MS = LISTING_LIFETIME_DAYS * 24 * 60 * 60 * 1000;

function parseIsoOrTimestamp(val: unknown): string | undefined {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && !Number.isNaN(Date.parse(val))) {
    return val;
  }
  return undefined;
}

export function create14DayExpiryDate(): Date {
  return new Date(Date.now() + LISTING_LIFETIME_MS);
}

export function normalizeProductCategory(
  rawId: unknown,
  rawName: unknown,
): {categoryId: string; categoryName: string} {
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

export function isProductExpired(product: Pick<Product, 'expiresAt' | 'createdAt'>): boolean {
  const expIso = product.expiresAt;
  if (expIso) {
    const ms = Date.parse(expIso);
    return Number.isFinite(ms) && ms <= Date.now();
  }
  if (product.createdAt) {
    const createdMs = Date.parse(product.createdAt);
    if (Number.isFinite(createdMs)) {
      return createdMs + LISTING_LIFETIME_MS <= Date.now();
    }
  }
  return false;
}

export function getRemainingListingDays(
  product: Pick<Product, 'expiresAt' | 'createdAt'>,
): number {
  let expMs: number | null = null;
  if (product.expiresAt) {
    const parsed = Date.parse(product.expiresAt);
    if (Number.isFinite(parsed)) expMs = parsed;
  } else if (product.createdAt) {
    const createdMs = Date.parse(product.createdAt);
    if (Number.isFinite(createdMs)) expMs = createdMs + LISTING_LIFETIME_MS;
  }
  if (expMs === null) return LISTING_LIFETIME_DAYS;
  const diff = expMs - Date.now();
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function mapFirestoreProduct(id: string, data: DocumentData): Product {
  const createdAtIso = parseIsoOrTimestamp(data.createdAt);
  let expiresAtIso = parseIsoOrTimestamp(data.expiresAt);
  if (!expiresAtIso && createdAtIso) {
    const createdMs = Date.parse(createdAtIso);
    if (Number.isFinite(createdMs)) {
      expiresAtIso = new Date(createdMs + LISTING_LIFETIME_MS).toISOString();
    }
  }

  const normalizedCat = normalizeProductCategory(data.categoryId, data.categoryName);

  const rawImg =
    (typeof data.thumb === 'string' && data.thumb.trim()) ||
    (Array.isArray(data.photos) && typeof data.photos[0] === 'string' && data.photos[0].trim()) ||
    (typeof data.imageUrl === 'string' ? data.imageUrl : undefined);

  const photosList = Array.isArray(data.photos)
    ? data.photos.filter((p): p is string => typeof p === 'string' && Boolean(p.trim()))
    : undefined;

  const rawStatus =
    data.status === 'pending' || data.status === 'active' || data.status === 'unpublished'
      ? data.status
      : undefined;
  const unpublishReason =
    typeof data.unpublishReason === 'string' && data.unpublishReason.trim()
      ? data.unpublishReason.trim()
      : undefined;
  const unpublishedAtIso = parseIsoOrTimestamp(data.unpublishedAt);
  const unpublishedBy =
    typeof data.unpublishedBy === 'string' && data.unpublishedBy.trim()
      ? data.unpublishedBy.trim()
      : undefined;

  return {
    id: typeof data.id === 'string' ? data.id : id,
    title: typeof data.title === 'string' ? data.title : '',
    price: typeof data.price === 'number' ? data.price : 0,
    oldPrice: typeof data.oldPrice === 'number' ? data.oldPrice : undefined,
    currency: 'UZS',
    categoryId: normalizedCat.categoryId,
    categoryName: normalizedCat.categoryName,
    imageUrl: rawImg,
    thumb: typeof data.thumb === 'string' ? data.thumb : undefined,
    photos: photosList,
    description: typeof data.description === 'string' ? data.description : '',
    sellerName: typeof data.sellerName === 'string' ? data.sellerName : '',
    sellerUid: typeof data.sellerUid === 'string' ? data.sellerUid : undefined,
    stock: typeof data.stock === 'number' ? data.stock : 1,
    condition: data.condition === 'used' ? 'used' : 'new',
    deliveryText: typeof data.deliveryText === 'string' ? data.deliveryText : undefined,
    createdAt: createdAtIso,
    expiresAt: expiresAtIso,
    is_active: typeof data.is_active === 'boolean' ? data.is_active : true,
    status: rawStatus,
    unpublishReason,
    unpublishedAt: unpublishedAtIso,
    unpublishedBy,
    hasSellerPhone: Boolean(data.hasSellerPhone),
  };
}

export function slugifyCategoryId(input: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
    з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
    ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  const translit = input
    .trim()
    .toLowerCase()
    .split('')
    .map((ch) => map[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return translit.slice(0, 60) || `cat-${Date.now()}`;
}
