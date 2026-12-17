export function formatUzs(amount: number): string {
  const safeValue = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${new Intl.NumberFormat('ru-RU').format(safeValue)} сум`;
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeImageUrl(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    SAFE_DATA_IMAGE_RE.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

export function pluralizeProducts(count: number): string {
  const abs = Math.abs(count) % 100;
  const mod10 = abs % 10;
  if (abs > 10 && abs < 20) return `${count} товаров`;
  if (mod10 > 1 && mod10 < 5) return `${count} товара`;
  if (mod10 === 1) return `${count} товар`;
  return `${count} товаров`;
}
