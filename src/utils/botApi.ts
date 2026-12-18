export const DEFAULT_BOT_API_ORIGIN = 'https://telegram-sales-bot-production-b902202f.up.railway.app';

/**
 * Resolves the Express backend API URL so the frontend works both when served
 * directly from Railway (same-origin) and when deployed statically on Vercel.
 */
export function botApiUrl(apiPath: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (typeof window === 'undefined') {
    return cleanPath;
  }

  const envBase = (import.meta.env.VITE_BOT_API_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (envBase) {
    return `${envBase}${cleanPath}`;
  }

  const host = window.location.hostname.toLowerCase();
  if (host.endsWith('.railway.app') || host === 'localhost' || host === '127.0.0.1') {
    return cleanPath;
  }

  return `${DEFAULT_BOT_API_ORIGIN}${cleanPath}`;
}
