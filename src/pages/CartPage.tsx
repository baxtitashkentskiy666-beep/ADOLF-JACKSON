import {doc, getDoc} from 'firebase/firestore';
import {AlertCircle, ArrowRight, Minus, Package, Plus, Trash2} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {EmptyState} from '../components/EmptyState';
import {FadeImage, MotionButton, SlidingValue} from '../components/MotionPrimitives';
import {useCart} from '../context/CartContext';
import {db} from '../firebase';
import {
  EASE_SMOOTH,
  SPRINGS,
  hoverButton,
  shakeX,
  stagger,
  staggerItem,
  tapScale,
  tapScaleCompact,
  useCanHover,
} from '../lib/motion';
import {formatUzs, pluralizeProducts, sanitizeImageUrl} from '../utils/format';
import {isProductExpired, mapFirestoreProduct} from '../utils/firestoreProducts';

const FREE_DELIVERY_THRESHOLD = 500_000;
const STANDARD_DELIVERY_FEE = 35_000;

export function CartPage() {
  const {items, totalCount, subtotal, updateQuantity, removeItem, clearCart} = useCart();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();
  const [qtyDirections, setQtyDirections] = useState<Record<string, 'up' | 'down'>>({});
  const [pulseTicks, setPulseTicks] = useState<Record<string, number>>({});
  const [limitShakeTicks, setLimitShakeTicks] = useState<Record<string, number>>({});
  const [totalFlashTick, setTotalFlashTick] = useState(0);
  const [isClearing, setIsClearing] = useState(false);
  const [unavailableIds, setUnavailableIds] = useState<Record<string, boolean>>({});

  const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_FEE;
  const total = subtotal + deliveryFee;
  const freeDeliveryRatio = Math.min(1, subtotal / FREE_DELIVERY_THRESHOLD);
  const prevTotalRef = useRef<number | null>(null);
  const clearTimerRef = useRef<number | null>(null);
  const itemsKey = items.map((entry) => entry.product.id).join(',');

  useEffect(() => {
    if (items.length === 0) {
      setUnavailableIds({});
      return;
    }

    let cancelled = false;
    const verifyAvailability = async () => {
      const uniqueIds = Array.from(new Set(items.map((entry) => entry.product.id)));
      const nextUnavailable: Record<string, boolean> = {};

      await Promise.all(
        uniqueIds.map(async (pid) => {
          try {
            const snap = await getDoc(doc(db, 'products', pid));
            if (!snap.exists()) {
              nextUnavailable[pid] = true;
              return;
            }
            const mapped = mapFirestoreProduct(snap.id, snap.data());
            if (
              mapped.is_active === false ||
              mapped.status === 'unpublished' ||
              isProductExpired(mapped) ||
              mapped.stock <= 0
            ) {
              nextUnavailable[pid] = true;
            }
          } catch (err) {
            const errCode =
              typeof err === 'object' && err !== null && 'code' in err
                ? String((err as {code?: unknown}).code ?? '')
                : '';
            if (errCode.includes('permission-denied')) {
              nextUnavailable[pid] = true;
            }
          }
        }),
      );

      if (!cancelled) {
        setUnavailableIds(nextUnavailable);
      }
    };

    void verifyAvailability();
    return () => {
      cancelled = true;
    };
  }, [itemsKey]);

  useEffect(() => {
    if (prevTotalRef.current !== null && prevTotalRef.current !== total) {
      setTotalFlashTick((n) => n + 1);
    }
    prevTotalRef.current = total;
  }, [total]);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
    };
  }, []);

  const bumpPulse = (key: string) => {
    setPulseTicks((prev) => ({...prev, [key]: (prev[key] ?? 0) + 1}));
  };

  const handleClearCartAnimated = () => {
    if (shouldReduceMotion || items.length === 0) {
      clearCart();
      return;
    }
    setIsClearing(true);
    const delay = Math.min(260, 90 + items.length * 32);
    if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
    clearTimerRef.current = window.setTimeout(() => {
      clearCart();
      setIsClearing(false);
      clearTimerRef.current = null;
    }, delay);
  };

  if (items.length === 0) {
    return (
      <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-12">
        <EmptyState
          icon="cart"
          title="Ваша корзина пока пуста"
          description="Добавляйте товары из каталога MyBazar, чтобы сравнить стоимость в сумах и оформить доставку."
          actionLabel="Перейти в каталог"
          actionTo="/catalog"
        />
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
            Корзина
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 tabular-nums">
            {pluralizeProducts(totalCount)} на сумму <SlidingValue value={formatUzs(subtotal)} />
          </p>
        </div>

        <MotionButton
          type="button"
          disabled={isClearing}
          onClick={handleClearCartAnimated}
          className="text-sm font-medium text-slate-500 dark:text-slate-400 [@media(hover:hover)]:hover:text-red-600 dark:[@media(hover:hover)]:hover:text-red-400 transition-colors cursor-pointer disabled:opacity-50"
        >
          Очистить корзину
        </MotionButton>
      </div>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Itemized list (#68 slide right, #99 stagger entrance, #104 cascade clear) */}
        <motion.div
          layout={!shouldReduceMotion}
          variants={stagger(0.05)}
          initial="hidden"
          animate="visible"
          className="lg:col-span-8 space-y-4 overflow-x-clip px-2 -mx-2 py-1.5 -my-1.5"
        >
          <AnimatePresence mode="popLayout">
            {items.map(({product, quantity}, idx) => {
              const safeImg = sanitizeImageUrl(product.thumb || product.imageUrl || product.photos?.[0]);
              const dir = qtyDirections[product.id] ?? 'up';
              const isUnavailable = Boolean(unavailableIds[product.id]);
              const atLimit = isUnavailable || quantity >= product.stock;
              const shakeCount = limitShakeTicks[product.id] ?? 0;
              const minusPulse = pulseTicks[`${product.id}-minus`] ?? 0;
              const plusPulse = pulseTicks[`${product.id}-plus`] ?? 0;

              return (
                <motion.div
                  key={product.id}
                  layout={!shouldReduceMotion}
                  variants={idx < 12 ? staggerItem : undefined}
                  animate={
                    isClearing && !shouldReduceMotion
                      ? {
                          opacity: 0,
                          x: 72,
                          transition: {
                            duration: 0.2,
                            delay: Math.min(idx, 6) * 0.035,
                            ease: EASE_SMOOTH,
                          },
                        }
                      : {opacity: 1, x: 0, y: 0}
                  }
                  exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, x: 72}}
                  transition={{duration: 0.25, ease: EASE_SMOOTH}}
                  className={`season-card card-focus-shell group relative cursor-pointer flex flex-col sm:flex-row items-start sm:items-center gap-4 rounded-2xl border p-4 transition-colors [@media(hover:hover)]:hover:border-slate-300 dark:[@media(hover:hover)]:hover:border-slate-700 ${
                    isUnavailable ? 'border-red-300 dark:border-red-900/70 bg-red-50/30 dark:bg-red-950/15' : ''
                  }`}
                >
                  <div className="w-24 h-20 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                    {safeImg ? (
                      <FadeImage
                        src={safeImg}
                        alt={product.title}
                        referrerPolicy="no-referrer"
                        fallback={<Package className="w-6 h-6 text-slate-400" aria-hidden="true" />}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-6 h-6 text-slate-400" aria-hidden="true" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{product.categoryName}</p>
                    <Link
                      to={`/product/${encodeURIComponent(product.id)}`}
                      className="card-stretched-link mt-0.5 font-display text-base font-semibold text-slate-900 dark:text-slate-100 [@media(hover:hover)]:hover:text-[var(--brand)] [@media(hover:hover)]:group-hover:text-[var(--brand)] line-clamp-2 transition-colors after:absolute after:inset-0 after:z-[1] after:content-[''] after:rounded-2xl"
                    >
                      {product.title}
                    </Link>
                    {isUnavailable ? (
                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Объявление недоступно</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatUzs(product.price)} за шт.
                        <span className="text-xs text-slate-400 dark:text-slate-500 ml-2">
                          (осталось {Math.max(0, product.stock)} шт.)
                        </span>
                      </p>
                    )}
                  </div>

                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="relative z-10 w-full sm:w-auto flex items-center justify-between sm:justify-end gap-4 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800"
                  >
                    <motion.div
                      key={`qty-group-${shakeCount}`}
                      animate={shakeCount > 0 && !shouldReduceMotion ? shakeX : undefined}
                      className="inline-flex items-center rounded-full border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-1"
                    >
                      <motion.button
                        type="button"
                        onClick={() => {
                          bumpPulse(`${product.id}-minus`);
                          setQtyDirections((prev) => ({...prev, [product.id]: 'down'}));
                          updateQuantity(product.id, quantity - 1);
                        }}
                        whileTap={tapScaleCompact}
                        transition={SPRINGS.snappy}
                        aria-label="Уменьшить количество"
                        className="relative w-7 h-7 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:bg-white dark:[@media(hover:hover)]:hover:bg-slate-700 cursor-pointer"
                      >
                        {minusPulse > 0 && !shouldReduceMotion && (
                          <motion.span
                            key={minusPulse}
                            aria-hidden="true"
                            initial={{scale: 0.75, opacity: 0.55}}
                            animate={{scale: 1.5, opacity: 0}}
                            transition={{duration: 0.3, ease: 'easeOut'}}
                            className="pointer-events-none absolute inset-0 rounded-full border border-[var(--brand)]"
                          />
                        )}
                        <Minus className="w-3.5 h-3.5" />
                      </motion.button>
                      <span className="w-8 text-center text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        <SlidingValue value={quantity} direction={dir} />
                      </span>
                      <motion.button
                        type="button"
                        aria-disabled={atLimit}
                        onClick={() => {
                          if (atLimit) {
                            setLimitShakeTicks((prev) => ({
                              ...prev,
                              [product.id]: (prev[product.id] ?? 0) + 1,
                            }));
                            return;
                          }
                          bumpPulse(`${product.id}-plus`);
                          setQtyDirections((prev) => ({...prev, [product.id]: 'up'}));
                          updateQuantity(product.id, quantity + 1);
                        }}
                        whileTap={!atLimit ? tapScaleCompact : undefined}
                        transition={SPRINGS.snappy}
                        aria-label="Увеличить количество"
                        className={`relative w-7 h-7 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:bg-white dark:[@media(hover:hover)]:hover:bg-slate-700 cursor-pointer ${
                          atLimit ? 'opacity-40' : ''
                        }`}
                      >
                        {plusPulse > 0 && !shouldReduceMotion && (
                          <motion.span
                            key={plusPulse}
                            aria-hidden="true"
                            initial={{scale: 0.75, opacity: 0.55}}
                            animate={{scale: 1.5, opacity: 0}}
                            transition={{duration: 0.3, ease: 'easeOut'}}
                            className="pointer-events-none absolute inset-0 rounded-full border border-[var(--brand)]"
                          />
                        )}
                        <Plus className="w-3.5 h-3.5" />
                      </motion.button>
                    </motion.div>

                    <div className="text-right min-w-[110px]">
                      <p className="font-display text-base font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                        <SlidingValue value={formatUzs(product.price * quantity)} direction={dir} />
                      </p>
                    </div>

                    <MotionButton
                      type="button"
                      onClick={() => removeItem(product.id)}
                      aria-label={`Удалить ${product.title}`}
                      className="p-2 rounded-full text-slate-400 [@media(hover:hover)]:hover:text-red-600 dark:[@media(hover:hover)]:hover:text-red-400 [@media(hover:hover)]:hover:bg-red-50 dark:[@media(hover:hover)]:hover:bg-red-950/40 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </MotionButton>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>

        {/* Summary (#69 sliding total price + #102 flash on total change + #103 delivery scaleX bar) */}
        <aside className="season-card max-lg:relative overflow-hidden lg:col-span-4 lg:sticky lg:top-[var(--sticky-top,6rem)] transition-[top] duration-300 ease-out rounded-3xl border p-6 space-y-5">
          {totalFlashTick > 0 && !shouldReduceMotion && (
            <motion.div
              key={totalFlashTick}
              aria-hidden="true"
              initial={{opacity: 0}}
              animate={{opacity: [0, 0.75, 0]}}
              transition={{duration: 0.4, ease: 'easeOut'}}
              className="pointer-events-none absolute inset-0 bg-[var(--brand-soft)]"
            />
          )}

          <div className="relative z-10 space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Итого по заказу
            </h2>

            <div className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>Товары ({totalCount})</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  <SlidingValue value={formatUzs(subtotal)} />
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>Доставка</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {deliveryFee === 0 ? 'Бесплатно' : formatUzs(deliveryFee)}
                </span>
              </div>
              <div className="pt-1 space-y-1.5">
                {deliveryFee > 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Бесплатная доставка при заказе от {formatUzs(FREE_DELIVERY_THRESHOLD)}.
                  </p>
                ) : (
                  <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Бесплатная доставка активирована
                  </p>
                )}
                <div
                  aria-hidden="true"
                  className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                >
                  <motion.div
                    initial={false}
                    animate={{scaleX: freeDeliveryRatio}}
                    transition={{duration: 0.32, ease: EASE_SMOOTH}}
                    style={{transformOrigin: 'left'}}
                    className={`h-full w-full rounded-full transition-colors ${
                      deliveryFee === 0 ? 'bg-emerald-500' : 'bg-[var(--brand)]'
                    }`}
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 flex items-baseline justify-between">
              <span className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                К оплате
              </span>
              <span className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                <SlidingValue value={formatUzs(total)} />
              </span>
            </div>

            {items.some((entry) => unavailableIds[entry.product.id]) ? (
              <div className="space-y-3">
                <p
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 leading-relaxed"
                >
                  Некоторые товары в корзине больше не доступны. Удалите их, чтобы перейти к оформлению заказа.
                </p>
                <button
                  type="button"
                  disabled
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-semibold text-sm py-3.5 px-6 cursor-not-allowed whitespace-nowrap"
                >
                  <span>Оформление недоступно</span>
                </button>
              </div>
            ) : (
              <motion.div
                whileHover={hoverButton(canHover)}
                whileTap={tapScale}
                transition={SPRINGS.snappy}
              >
                <Link
                  to="/checkout"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm py-3.5 px-6 transition-colors whitespace-nowrap"
                >
                  <span>Перейти к оформлению</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </motion.div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
