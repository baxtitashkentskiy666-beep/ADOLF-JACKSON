import {
  ArrowUpRight,
  CheckCircle2,
  Heart,
  Link2,
  Loader2,
  MessageCircle,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  User,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {useAuth} from '../context/AuthContext';
import {useCart} from '../context/CartContext';
import {useFavorites} from '../context/FavoritesContext';
import type {Product} from '../types/marketplace';
import {botApiUrl, DEFAULT_BOT_API_ORIGIN} from '../utils/botApi';
import {formatUzs, sanitizeImageUrl} from '../utils/format';

function getSiteBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return DEFAULT_BOT_API_ORIGIN;
}

type AppTab = 'catalog' | 'orders' | 'cart' | 'chats' | 'profile';

interface WebAppTelegramUser {
  id: string;
  firstName?: string;
  lastName?: string;
  username?: string;
}

interface VerifiedOrder {
  id: string;
  orderNumber: string;
  total: number;
  status: string;
  createdAt?: string;
  items: Array<{productId: string; title: string; quantity: number; lineTotal: number}>;
}

interface VerifiedChat {
  id: string;
  buyerUid: string;
  buyerName: string;
  sellerUid: string;
  sellerName: string;
  lastProductTitle: string;
  lastMessage: string;
}

interface VerifiedPayload {
  telegramUser?: WebAppTelegramUser;
  linked: boolean;
  profile?: {uid: string; displayName: string; linkedAt: string};
  catalog: Product[];
  orders: VerifiedOrder[];
  chats: VerifiedChat[];
  listings: Product[];
  favorites: string[];
  cart: Array<{productId: string; quantity: number}>;
}

interface TelegramWindowApi {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
}

function getTelegramWebApp(): TelegramWindowApi | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {Telegram?: {WebApp?: TelegramWindowApi}};
  return w.Telegram?.WebApp ?? null;
}

function statusPill(item: Product): {text: string; cls: string} {
  if (item.status === 'unpublished') {
    return {
      text: 'Снято с публикации',
      cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    };
  }
  const expired = item.expiresAt ? Date.parse(item.expiresAt) <= Date.now() : false;
  if ((item.status as string) === 'archived' || expired || (item.is_active && item.stock <= 0)) {
    return {
      text: 'В архиве',
      cls: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
    };
  }
  if (item.is_active) {
    return {
      text: 'Опубликовано',
      cls: 'bg-teal-500/20 text-teal-300 border-teal-400/40',
    };
  }
  return {
    text: 'На модерации',
    cls: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
  };
}

export function TelegramWebAppPage() {
  const {user, openAuthModal} = useAuth();
  const {items: localCart, addItem, subtotal: localSubtotal, clearCart} = useCart();
  const {favoriteIds} = useFavorites();
  const siteBaseUrl = getSiteBaseUrl();

  const [tab, setTab] = useState<AppTab>('catalog');
  const [initData, setInitData] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [data, setData] = useState<VerifiedPayload | null>(null);

  const loadSession = useCallback(async (rawInitData: string) => {
    setLoading(true);
    setError(null);
    try {
      if (!rawInitData) {
        setData(null);
        setLoading(false);
        return;
      }
      const res = await fetch(botApiUrl('/api/bot/webapp/verify'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({initData: rawInitData}),
      });
      if (!res.ok) {
        throw new Error('Не удалось подтвердить подпись Telegram WebApp initData.');
      }
      const json = (await res.json()) as VerifiedPayload;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки Telegram WebApp');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const applySdk = () => {
      const wa = getTelegramWebApp();
      if (!wa) return false;
      wa.ready?.();
      wa.expand?.();
      try {
        wa.setHeaderColor?.('#071226');
        wa.setBackgroundColor?.('#071226');
      } catch {
        // Older Telegram Desktop versions ignore color setters
      }
      const raw = wa.initData || '';
      setInitData(raw);
      void loadSession(raw);
      return true;
    };

    if (applySdk()) return;

    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    script.async = true;
    script.onload = () => {
      if (!applySdk()) {
        setLoading(false);
      }
    };
    script.onerror = () => setLoading(false);
    document.head.appendChild(script);
    return () => {
      script.remove();
    };
  }, [loadSession]);

  const handleLinkInWebApp = async () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!initData) {
      setError('Откройте этот экран через кнопку «📱 MyBazar App» в Telegram-боте.');
      return;
    }

    setLinking(true);
    setError(null);
    setNotice(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(botApiUrl('/api/bot/webapp/link'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          initData,
          displayName: user.displayName || user.email?.split('@')[0] || undefined,
        }),
      });
      if (!res.ok) {
        throw new Error('Не удалось завершить привязку Telegram.');
      }
      setNotice('Аккаунт MyBazar успешно привязан через Telegram WebApp!');
      await loadSession(initData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка привязки аккаунта');
    } finally {
      setLinking(false);
    }
  };

  const catalog = data?.catalog || [];
  const orders = data?.orders || [];
  const chats = data?.chats || [];
  const listings = data?.listings || [];
  const linked = Boolean(data?.linked);

  const navItems: Array<{id: AppTab; label: string; icon: typeof ShoppingBag}> = [
    {id: 'catalog', label: 'Каталог', icon: ShoppingBag},
    {id: 'orders', label: 'Заказы', icon: Package},
    {id: 'cart', label: 'Корзина', icon: ShoppingCart},
    {id: 'chats', label: 'Чаты', icon: MessageCircle},
    {id: 'profile', label: 'Кабинет', icon: User},
  ];

  return (
    <div className="min-h-screen bg-[#071226] text-slate-100 pb-24">
      {/* Brand Header in Deep Navy & Teal */}
      <header className="sticky top-0 z-20 border-b border-teal-500/20 bg-[#0B1933]/95 backdrop-blur-md px-4 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#14B8A6] to-[#0D9488] text-[#04101E] font-extrabold flex items-center justify-center shadow-lg shadow-teal-500/25">
              MB
            </div>
            <div>
              <h1 className="text-sm font-extrabold tracking-tight text-white">
                MyBazar <span className="text-[#2DD4BF]">App</span>
              </h1>
              <p className="text-[11px] text-slate-300/80 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-[#2DD4BF]" />
                {linked
                  ? `${data?.profile?.displayName || 'Аккаунт привязан'}`
                  : data?.telegramUser?.firstName
                    ? `Telegram: ${data.telegramUser.firstName}`
                    : 'Telegram WebApp компаньон'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadSession(initData)}
            className="p-2 rounded-xl border border-teal-500/25 bg-[#102347] text-[#2DD4BF] hover:bg-[#162F5E] transition-colors cursor-pointer"
            aria-label="Обновить данные"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-4 space-y-4">
        {!initData && !loading && (
          <div className="rounded-2xl border border-teal-500/30 bg-[#0F1F3D] p-4 space-y-2">
            <p className="text-xs text-teal-200 leading-relaxed">
              Этот экран работает с криптографической авторизацией <code className="text-[#2DD4BF]">Telegram.WebApp.initData</code>. Откройте его через кнопку <b>«📱 MyBazar App»</b> внутри бота <b>@trikodbot</b>.
            </p>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {notice && (
          <div className="rounded-2xl border border-teal-400/40 bg-teal-950/50 px-4 py-3 text-xs text-teal-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#2DD4BF] shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-16 text-teal-300 gap-2 text-sm">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>⏳ Пожалуйста, подождите...</span>
          </div>
        ) : (
          <>
            {tab === 'catalog' && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-white">🛍 Каталог товаров</h2>
                  <span className="text-xs text-[#2DD4BF]">{catalog.length} активных</span>
                </div>
                {catalog.length === 0 ? (
                  <div className="rounded-2xl border border-slate-700/60 bg-[#0F1F3D] p-5 text-center text-sm text-slate-300">
                    Каталог загружается через бота — откройте «🛍 Каталог» в меню чата.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {catalog.map((p) => {
                      const img = sanitizeImageUrl(p.thumb || p.imageUrl);
                      return (
                        <div
                          key={p.id}
                          className="rounded-2xl border border-teal-500/20 bg-[#0F1F3D] p-3 flex gap-3 items-center"
                        >
                          {img ? (
                            <img
                              src={img}
                              alt={p.title}
                              className="w-16 h-16 rounded-xl object-cover bg-[#071226] shrink-0"
                            />
                          ) : (
                            <div className="w-16 h-16 rounded-xl bg-[#071226] flex items-center justify-center text-teal-400 shrink-0">
                              <ShoppingBag className="w-6 h-6" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <a
                              href={`${siteBaseUrl}/product/${p.id}`}
                              className="block text-sm font-bold text-white hover:text-[#2DD4BF] transition-colors truncate"
                            >
                              {p.title}
                            </a>
                            <p className="text-xs text-[#2DD4BF] font-semibold mt-0.5">
                              {formatUzs(p.price)}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {p.categoryName} • Остаток: {p.stock} шт.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              addItem(p, 1);
                              setNotice(`«${p.title}» добавлен в корзину`);
                            }}
                            className="px-3 py-2 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#04101E] text-xs font-bold shrink-0 cursor-pointer"
                          >
                            В корзину
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {tab === 'orders' && (
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white">📋 Мои заказы</h2>
                {orders.length === 0 ? (
                  <div className="rounded-2xl border border-teal-500/20 bg-[#0F1F3D] p-5 text-sm text-slate-300">
                    Заказов пока нет. Оформите покупку в корзине, и статус мгновенно появится здесь и в Telegram.
                  </div>
                ) : (
                  orders.map((ord) => (
                    <div
                      key={ord.orderNumber}
                      className="rounded-2xl border border-teal-500/20 bg-[#0F1F3D] p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-sm font-bold text-white">
                          {ord.orderNumber}
                        </span>
                        <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-teal-500/20 text-[#2DD4BF] border border-teal-400/30 font-semibold">
                          {ord.status === 'confirmed' ? 'Подтверждён' : ord.status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300 space-y-1">
                        {ord.items.map((it, idx) => (
                          <p key={`${it.productId}-${idx}`}>
                            • {it.title} × {it.quantity} — {formatUzs(it.lineTotal)}
                          </p>
                        ))}
                      </div>
                      <div className="pt-2 border-t border-slate-700/60 flex justify-between text-sm font-bold text-[#2DD4BF]">
                        <span>Итого</span>
                        <span>{formatUzs(ord.total)}</span>
                      </div>
                    </div>
                  ))
                )}
              </section>
            )}

            {tab === 'cart' && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-white">🛒 Корзина</h2>
                  {localCart.length > 0 && (
                    <button
                      type="button"
                      onClick={clearCart}
                      className="text-xs text-rose-300 hover:underline cursor-pointer"
                    >
                      Очистить
                    </button>
                  )}
                </div>
                {localCart.length === 0 ? (
                  <div className="rounded-2xl border border-teal-500/20 bg-[#0F1F3D] p-5 text-sm text-slate-300">
                    Корзина пуста. Добавьте товары из раздела «Каталог».
                  </div>
                ) : (
                  <div className="rounded-2xl border border-teal-500/20 bg-[#0F1F3D] p-4 space-y-3">
                    {localCart.map((entry) => (
                      <div
                        key={entry.product.id}
                        className="flex justify-between text-xs border-b border-slate-700/50 pb-2"
                      >
                        <span className="text-white font-medium">
                          {entry.product.title} × {entry.quantity}
                        </span>
                        <span className="text-[#2DD4BF] font-semibold">
                          {formatUzs(entry.product.price * entry.quantity)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between text-sm font-bold text-white">
                      <span>Подытог</span>
                      <span className="text-[#2DD4BF]">{formatUzs(localSubtotal)}</span>
                    </div>
                    <a
                      href={`${siteBaseUrl}/checkout`}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#04101E] font-bold text-sm py-3 transition-colors"
                    >
                      <span>Перейти к оформлению</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </a>
                  </div>
                )}
              </section>
            )}

            {tab === 'chats' && (
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white">💬 Связь с продавцами</h2>
                {chats.length === 0 ? (
                  <div className="rounded-2xl border border-teal-500/20 bg-[#0F1F3D] p-5 text-sm text-slate-300">
                    Активных диалогов пока нет. Вы можете написать продавцу прямо из карточки товара в боте или на сайте.
                  </div>
                ) : (
                  chats.map((ch) => (
                    <a
                      key={ch.id}
                      href={`${siteBaseUrl}/chat?chatId=${encodeURIComponent(ch.id)}`}
                      className="block rounded-2xl border border-teal-500/20 bg-[#0F1F3D] hover:border-teal-400/50 p-4 space-y-1 transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-white">
                          {ch.sellerName} / {ch.buyerName}
                        </span>
                        <ArrowUpRight className="w-4 h-4 text-[#2DD4BF]" />
                      </div>
                      <p className="text-xs text-[#2DD4BF]">{ch.lastProductTitle}</p>
                      <p className="text-xs text-slate-300 truncate">{ch.lastMessage}</p>
                    </a>
                  ))
                )}
              </section>
            )}

            {tab === 'profile' && (
              <section className="space-y-4">
                <div className="rounded-2xl border border-teal-500/25 bg-gradient-to-br from-[#0F2447] to-[#0B1830] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-white">👤 Личный кабинет</h2>
                    <span className="text-xs text-[#2DD4BF] flex items-center gap-1">
                      <Heart className="w-3.5 h-3.5" />
                      Избранное: {Math.max(favoriteIds.length, data?.favorites?.length || 0)}
                    </span>
                  </div>

                  {linked ? (
                    <div className="rounded-xl border border-teal-400/30 bg-teal-500/10 p-3 text-xs text-teal-100 space-y-1">
                      <p className="font-bold text-[#2DD4BF]">
                        ✅ Telegram привязан к аккаунту MyBazar
                      </p>
                      <p>Профиль: {data?.profile?.displayName}</p>
                      <p className="font-mono text-[11px] text-slate-300">
                        UID: {data?.profile?.uid}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={linking}
                        onClick={() => void handleLinkInWebApp()}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#04101E] font-bold text-sm py-3 cursor-pointer disabled:opacity-60"
                      >
                        {linking ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Link2 className="w-4 h-4" />
                        )}
                        <span>
                          {user
                            ? 'Привязать этот аккаунт к Telegram'
                            : 'Войти и привязать аккаунт MyBazar'}
                        </span>
                      </button>
                      <a
                        href={`${siteBaseUrl}/my-listings`}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-500/30 bg-[#102347] hover:bg-[#162F5E] text-[#2DD4BF] font-semibold text-xs py-2.5 transition-colors"
                      >
                        <span>Открыть /my-listings на сайте</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-sm font-bold text-white">
                    📦 Мои объявления и остатки ({listings.length})
                  </h3>
                  {listings.length === 0 ? (
                    <div className="rounded-2xl border border-teal-500/20 bg-[#0F1F3D] p-4 text-xs text-slate-300">
                      Объявлений пока нет или требуется привязка аккаунта.
                    </div>
                  ) : (
                    listings.map((item) => {
                      const pill = statusPill(item);
                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl border border-teal-500/20 bg-[#0F1F3D] p-3.5 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-bold text-white">{item.title}</p>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full border shrink-0 font-semibold ${pill.cls}`}
                            >
                              {pill.text}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-slate-300">
                            <span className="text-[#2DD4BF] font-semibold">
                              {formatUzs(item.price)}
                            </span>
                            <span>
                              Остаток:{' '}
                              <b className={item.stock <= 0 ? 'text-rose-300' : 'text-white'}>
                                {item.stock} шт.
                              </b>
                            </span>
                          </div>
                          {item.unpublishReason && (
                            <p className="text-[11px] text-rose-300">
                              Причина: {item.unpublishReason}
                            </p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {/* Fixed Bottom Navigation mirroring website sections */}
      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-teal-500/25 bg-[#0B1933]/95 backdrop-blur-md">
        <div className="max-w-xl mx-auto grid grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex flex-col items-center justify-center py-2.5 gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-[#2DD4BF]' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
