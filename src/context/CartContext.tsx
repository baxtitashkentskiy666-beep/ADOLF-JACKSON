import {Package} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {OverlayPortal} from '../components/OverlayPortal';
import type {CartItem, Product} from '../types/marketplace';
import {botApiUrl} from '../utils/botApi';
import {sanitizeImageUrl} from '../utils/format';
import {useAuth} from './AuthContext';

interface FlyingCartItem {
  id: string;
  productId?: string;
  imageUrl?: string;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  endX: number;
  endY: number;
}

interface CartContextValue {
  items: CartItem[];
  totalCount: number;
  subtotal: number;
  lastAddedTitle: string | null;
  cartPulseTick: number;
  isInCart: (productId: string) => boolean;
  toggleItem: (product: Product, quantity?: number) => 'added' | 'removed' | 'noop';
  addItem: (product: Product, quantity?: number) => void;
  flyToCart: (imageUrl?: string | null, sourceEl?: HTMLElement | null, productId?: string) => void;
  dismissAddedToast: () => void;
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
}

const STORAGE_KEY = 'mybazar_cart_v1';

const CartContext = createContext<CartContextValue | null>(null);

function loadStoredCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is CartItem =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        Boolean(entry.product) &&
        typeof entry.product.id === 'string' &&
        typeof entry.quantity === 'number' &&
        entry.quantity > 0,
    );
  } catch {
    return [];
  }
}

function findVisibleCartTargetRect(): DOMRect | null {
  if (typeof document === 'undefined') return null;
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('[data-cart-target="true"]'),
  );
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return rect;
    }
  }
  return null;
}

export function CartProvider({children}: {children: ReactNode}) {
  const {user} = useAuth();
  const [items, setItems] = useState<CartItem[]>(() => loadStoredCart());
  const itemsRef = useState<{current: CartItem[]}>(() => ({current: []}))[0];
  itemsRef.current = items;
  const syncedUidRef = useRef<string | null>(null);

  const [lastAddedTitle, setLastAddedTitle] = useState<string | null>(null);
  const [cartPulseTick, setCartPulseTick] = useState(0);
  const [flyingItems, setFlyingItems] = useState<FlyingCartItem[]>([]);
  const shouldReduceMotion = useReducedMotion();

  const flyTimersRef = useState<{
    pulseByProduct: Map<string, number>;
    allTimers: Set<number>;
  }>(() => ({
    pulseByProduct: new Map(),
    allTimers: new Set(),
  }))[0];

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [items]);

  useEffect(() => {
    if (!user) {
      syncedUidRef.current = null;
      return;
    }

    let cancelled = false;
    const uid = user.uid;

    const pullRemoteCart = async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(botApiUrl('/api/bot/cart'), {
          headers: {Authorization: `Bearer ${idToken}`},
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {items?: CartItem[]};
        const remote = Array.isArray(data.items) ? data.items : [];
        if (remote.length > 0 && !cancelled) {
          setItems((prev) => {
            const next = [...prev];
            for (const rItem of remote) {
              if (!next.some((it) => it.product.id === rItem.product.id)) {
                next.push(rItem);
              }
            }
            return next;
          });
        }
      } catch {
        // Non-blocking sync
      } finally {
        if (!cancelled) {
          syncedUidRef.current = uid;
        }
      }
    };

    void pullRemoteCart();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || syncedUidRef.current !== user.uid) return;

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const idToken = await user.getIdToken();
          await fetch(botApiUrl('/api/bot/cart'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              items: items.map((entry) => ({
                productId: entry.product.id,
                quantity: entry.quantity,
              })),
            }),
          });
        } catch {
          // Non-blocking sync
        }
      })();
    }, 350);

    return () => window.clearTimeout(timer);
  }, [user, items]);

  useEffect(() => {
    return () => {
      flyTimersRef.allTimers.forEach((timerId) => window.clearTimeout(timerId));
      flyTimersRef.allTimers.clear();
      flyTimersRef.pulseByProduct.clear();
    };
  }, [flyTimersRef]);

  useEffect(() => {
    if (!lastAddedTitle) return;
    const timer = window.setTimeout(() => setLastAddedTitle(null), 2800);
    return () => window.clearTimeout(timer);
  }, [lastAddedTitle]);

  const dismissAddedToast = useCallback(() => {
    setLastAddedTitle(null);
  }, []);

  const cancelFlyForProduct = useCallback(
    (productId: string) => {
      const pendingPulse = flyTimersRef.pulseByProduct.get(productId);
      if (pendingPulse !== undefined) {
        window.clearTimeout(pendingPulse);
        flyTimersRef.allTimers.delete(pendingPulse);
        flyTimersRef.pulseByProduct.delete(productId);
      }
      setFlyingItems((prev) => prev.filter((item) => item.productId !== productId));
    },
    [flyTimersRef],
  );

  const flyToCart = useCallback(
    (imageUrl?: string | null, sourceEl?: HTMLElement | null, productId?: string) => {
      if (shouldReduceMotion || !sourceEl) {
        return;
      }

      const startRect = sourceEl.getBoundingClientRect();
      const targetRect = findVisibleCartTargetRect();
      if (!targetRect || startRect.width <= 0 || startRect.height <= 0) {
        return;
      }

      const id = `fly-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const safeImg = imageUrl ? sanitizeImageUrl(imageUrl) ?? undefined : undefined;
      const startW = Math.min(startRect.width, 84);
      const startH = Math.min(startRect.height, 68);
      const startX = startRect.left + startRect.width / 2 - startW / 2;
      const startY = startRect.top + startRect.height / 2 - startH / 2;
      const endX = targetRect.left + targetRect.width / 2 - startW / 2;
      const endY = targetRect.top + targetRect.height / 2 - startH / 2;

      setFlyingItems((prev) => [
        ...prev.slice(-3),
        {id, productId, imageUrl: safeImg, startX, startY, startW, startH, endX, endY},
      ]);

      if (productId) {
        const existingPulse = flyTimersRef.pulseByProduct.get(productId);
        if (existingPulse !== undefined) {
          window.clearTimeout(existingPulse);
          flyTimersRef.allTimers.delete(existingPulse);
        }
      }

      const pulseTimer = window.setTimeout(() => {
        flyTimersRef.allTimers.delete(pulseTimer);
        if (productId) {
          flyTimersRef.pulseByProduct.delete(productId);
          if (!itemsRef.current.some((entry) => entry.product.id === productId)) {
            return;
          }
        }
        setCartPulseTick((prev) => prev + 1);
      }, 540);
      flyTimersRef.allTimers.add(pulseTimer);
      if (productId) {
        flyTimersRef.pulseByProduct.set(productId, pulseTimer);
      }

      const cleanupTimer = window.setTimeout(() => {
        flyTimersRef.allTimers.delete(cleanupTimer);
        setFlyingItems((prev) => prev.filter((item) => item.id !== id));
      }, 650);
      flyTimersRef.allTimers.add(cleanupTimer);
    },
    [flyTimersRef, itemsRef, shouldReduceMotion],
  );

  const inCartIdSet = useMemo(() => new Set(items.map((item) => item.product.id)), [items]);

  const isInCart = useCallback(
    (productId: string) => inCartIdSet.has(productId),
    [inCartIdSet],
  );

  const toggleItem = useCallback(
    (product: Product, quantity = 1): 'added' | 'removed' | 'noop' => {
      const current = itemsRef.current;
      const existing = current.find((item) => item.product.id === product.id);
      if (existing) {
        const next = current.filter((item) => item.product.id !== product.id);
        itemsRef.current = next;
        setItems(next);
        cancelFlyForProduct(product.id);
        setLastAddedTitle((prevTitle) => (prevTitle === product.title ? null : prevTitle));
        setCartPulseTick((prev) => prev + 1);
        return 'removed';
      }

      const maxStock = Math.max(0, Math.floor(product.stock));
      const qty = Math.floor(quantity);
      if (qty < 1 || maxStock <= 0) {
        return 'noop';
      }

      const next = [...current, {product, quantity: Math.min(qty, maxStock)}];
      itemsRef.current = next;
      setItems(next);
      setLastAddedTitle(product.title);
      setCartPulseTick((prev) => prev + 1);
      return 'added';
    },
    [cancelFlyForProduct, itemsRef],
  );

  const addItem = useCallback(
    (product: Product, quantity = 1) => {
      const current = itemsRef.current;
      if (current.some((item) => item.product.id === product.id)) {
        return;
      }
      const maxStock = Math.max(0, Math.floor(product.stock));
      const qty = Math.floor(quantity);
      if (qty < 1 || maxStock <= 0) return;

      const next = [...current, {product, quantity: Math.min(qty, maxStock)}];
      itemsRef.current = next;
      setItems(next);
      setLastAddedTitle(product.title);
      setCartPulseTick((prev) => prev + 1);
    },
    [itemsRef],
  );

  const updateQuantity = useCallback(
    (productId: string, quantity: number) => {
      if (quantity <= 0) {
        const next = itemsRef.current.filter((item) => item.product.id !== productId);
        itemsRef.current = next;
        setItems(next);
        cancelFlyForProduct(productId);
        return;
      }
      const next = itemsRef.current.map((item) => {
        if (item.product.id !== productId) return item;
        const maxStock = Math.max(0, Math.floor(item.product.stock));
        if (maxStock <= 0) return item;
        return {
          ...item,
          quantity: Math.min(quantity, maxStock),
        };
      });
      itemsRef.current = next;
      setItems(next);
    },
    [cancelFlyForProduct, itemsRef],
  );

  const removeItem = useCallback(
    (productId: string) => {
      const next = itemsRef.current.filter((item) => item.product.id !== productId);
      itemsRef.current = next;
      setItems(next);
      cancelFlyForProduct(productId);
    },
    [cancelFlyForProduct, itemsRef],
  );

  const clearCart = useCallback(() => {
    itemsRef.current = [];
    setItems([]);
    setLastAddedTitle(null);
    setFlyingItems([]);
    flyTimersRef.allTimers.forEach((timerId) => window.clearTimeout(timerId));
    flyTimersRef.allTimers.clear();
    flyTimersRef.pulseByProduct.clear();
  }, [flyTimersRef, itemsRef]);

  const totalCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items],
  );

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    [items],
  );

  const value = useMemo(
    () => ({
      items,
      totalCount,
      subtotal,
      lastAddedTitle,
      cartPulseTick,
      isInCart,
      toggleItem,
      addItem,
      flyToCart,
      dismissAddedToast,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [
      items,
      totalCount,
      subtotal,
      lastAddedTitle,
      cartPulseTick,
      isInCart,
      toggleItem,
      addItem,
      flyToCart,
      dismissAddedToast,
      updateQuantity,
      removeItem,
      clearCart,
    ],
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      <OverlayPortal>
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[var(--z-popover)] overflow-hidden"
        >
        <AnimatePresence>
          {flyingItems.map((fly) => {
            const dx = fly.endX - fly.startX;
            const dy = fly.endY - fly.startY;
            const midX = dx * 0.45;
            const arcY = Math.min(0, dy) - 56;
            return (
              <motion.div
                key={fly.id}
                initial={{x: 0, y: 0, scale: 1, opacity: 0.96}}
                animate={{
                  x: [0, midX, dx],
                  y: [0, arcY, dy],
                  scale: [1, 0.65, 0.16],
                  opacity: [0.98, 0.92, 0.15],
                }}
                exit={{opacity: 0}}
                transition={{
                  duration: 0.6,
                  times: [0, 0.45, 1],
                  ease: [0.22, 1, 0.36, 1],
                }}
                style={{
                  position: 'fixed',
                  left: fly.startX,
                  top: fly.startY,
                  width: fly.startW,
                  height: fly.startH,
                }}
                className="rounded-xl overflow-hidden shadow-lg border border-[var(--brand)]/40 bg-white dark:bg-slate-800 flex items-center justify-center"
              >
                {fly.imageUrl ? (
                  <img
                    src={fly.imageUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Package className="w-6 h-6 text-[var(--brand)]" />
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
        </div>
      </OverlayPortal>
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider');
  }
  return ctx;
}
