import {doc, getDoc, runTransaction, serverTimestamp} from 'firebase/firestore';
import {
  AlertCircle,
  CreditCard,
  Loader2,
  MessageCircle,
  UserPlus,
  Wallet,
} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {Link} from 'react-router-dom';
import {CelebrationConfetti} from '../components/CelebrationConfetti';
import {CustomSelect} from '../components/CustomSelect';
import {EmptyState} from '../components/EmptyState';
import {
  CopyButton,
  MotionButton,
  SlidingValue,
  SvgCheckmark,
} from '../components/MotionPrimitives';
import {OverlayPortal} from '../components/OverlayPortal';
import {useAuth} from '../context/AuthContext';
import {useCart} from '../context/CartContext';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {
  EASE_SMOOTH,
  SPRINGS,
  fadeIn,
  hoverButton,
  scaleIn,
  shakeX,
  tapScale,
  useCanHover,
} from '../lib/motion';
import {useScrollLock} from '../lib/useOverlayLock';
import type {OrderRecord, PaymentMethod} from '../types/marketplace';
import {botApiUrl} from '../utils/botApi';
import {sendOrderChatNotifications, type OrderSellerItemInput} from '../utils/chat';
import {formatUzs} from '../utils/format';
import {isProductExpired, mapFirestoreProduct} from '../utils/firestoreProducts';

const CITIES = [
  'Ташкент',
  'Самарканд',
  'Бухара',
  'Наманган',
  'Андижан',
  'Фергана',
  'Нукус',
  'Навои',
  'Карши',
  'Ургенч',
];

const FREE_DELIVERY_THRESHOLD = 500_000;
const STANDARD_DELIVERY_FEE = 35_000;

export function CheckoutPage() {
  const {user, authBusy, openAuthModal} = useAuth();
  const {items, subtotal, clearCart} = useCart();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Ташкент');
  const [address, setAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [comment, setComment] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorShakeTick, setErrorShakeTick] = useState(0);
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(null);
  const [orderChatId, setOrderChatId] = useState<string | null>(null);
  const [unavailableItems, setUnavailableItems] = useState<Array<{id: string; title: string}>>([]);
  const soundRef = useRef<HTMLAudioElement | null>(null);
  const itemsKey = items.map((entry) => entry.product.id).join(',');

  useEffect(() => {
    const audio = new Audio('/assets/aistudio/applepay__1__44425ec6.mp3');
    audio.preload = 'auto';
    soundRef.current = audio;
  }, []);

  useEffect(() => {
    if (user?.displayName && !fullName) {
      setFullName(user.displayName);
    }
  }, [user, fullName]);

  useEffect(() => {
    if (items.length === 0 || confirmedOrder) {
      setUnavailableItems([]);
      return;
    }

    let cancelled = false;
    const verifyCartItems = async () => {
      const blocked: Array<{id: string; title: string}> = [];
      await Promise.all(
        items.map(async ({product}) => {
          try {
            const snap = await getDoc(doc(db, 'products', product.id));
            if (!snap.exists()) {
              blocked.push({id: product.id, title: product.title});
              return;
            }
            const mapped = mapFirestoreProduct(snap.id, snap.data());
            if (
              mapped.is_active === false ||
              mapped.status === 'unpublished' ||
              isProductExpired(mapped) ||
              mapped.stock <= 0
            ) {
              blocked.push({id: product.id, title: product.title});
            }
          } catch (err) {
            const errCode =
              typeof err === 'object' && err !== null && 'code' in err
                ? String((err as {code?: unknown}).code ?? '')
                : '';
            if (errCode.includes('permission-denied')) {
              blocked.push({id: product.id, title: product.title});
            }
          }
        }),
      );

      if (!cancelled) {
        setUnavailableItems(blocked);
      }
    };

    void verifyCartItems();
    return () => {
      cancelled = true;
    };
  }, [itemsKey, confirmedOrder]);

  const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_FEE;
  const total = subtotal + deliveryFee;

  const trimmedNameVal = fullName.trim();
  const fullNameValid = trimmedNameVal.length >= 2 && trimmedNameVal.length <= 100;
  const trimmedPhoneVal = phone.trim();
  const phoneDigits = trimmedPhoneVal.replace(/\D/g, '');
  const phoneValid =
    phoneDigits.length >= 7 && phoneDigits.length <= 18 && trimmedPhoneVal.length <= 30;
  const cityValid = city.trim().length >= 2;
  const addressValid = address.trim().length >= 4 && address.trim().length <= 250;

  const completedSteps =
    (fullNameValid ? 1 : 0) +
    (phoneValid ? 1 : 0) +
    (cityValid ? 1 : 0) +
    (addressValid ? 1 : 0) +
    1;
  const completionRatio = Math.min(1, completedSteps / 5);

  if (confirmedOrder) {
    return (
      <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-12">
        <div className="relative">
          <CelebrationConfetti />
        </div>
        <div className="min-h-[60vh] w-full flex items-center justify-center">
          <motion.div
            variants={scaleIn}
            initial="hidden"
            animate="visible"
            className="season-card w-full max-w-2xl rounded-3xl border p-7 sm:p-10 text-center space-y-5 relative overflow-hidden shadow-2xl shadow-slate-900/10 dark:shadow-black/50"
          >
            {/* Animated Success Ring (#66) & PathLength Checkmark (#65) */}
            <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
              {!shouldReduceMotion && (
                <motion.span
                  aria-hidden="true"
                  initial={{scale: 0.85, opacity: 0.75}}
                  animate={{scale: 1.65, opacity: 0}}
                  transition={{duration: 1.15, repeat: 2, repeatDelay: 0.25, ease: 'easeOut'}}
                  className="absolute inset-0 rounded-full border-2 border-emerald-400/70 bg-emerald-400/20"
                />
              )}
              <motion.div
                initial={shouldReduceMotion ? false : {scale: 0.5, opacity: 0}}
                animate={{scale: 1, opacity: 1}}
                transition={SPRINGS.bouncy}
                className="relative w-24 h-24 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-500/15"
              >
                <svg width="52" height="52" viewBox="0 0 52 52" fill="none" aria-hidden="true">
                  <motion.circle
                    cx="26"
                    cy="26"
                    r="21"
                    stroke="currentColor"
                    strokeWidth="2.8"
                    initial={shouldReduceMotion ? false : {pathLength: 0}}
                    animate={{pathLength: 1}}
                    transition={{duration: 0.42, ease: 'easeOut'}}
                  />
                  <motion.path
                    d="M16.5 26.5L23 33L36 19.5"
                    stroke="currentColor"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={shouldReduceMotion ? false : {pathLength: 0}}
                    animate={{pathLength: 1}}
                    transition={{duration: 0.36, delay: 0.22, ease: 'easeOut'}}
                  />
                </svg>
              </motion.div>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 flex flex-wrap items-center justify-center gap-2">
              <span>Заказ</span>
              <span className="inline-flex items-center tabular-nums">
                {confirmedOrder.orderNumber.split('').map((ch, idx) => (
                  <motion.span
                    key={`${ch}-${idx}`}
                    initial={shouldReduceMotion ? false : {opacity: 0, y: 4}}
                    animate={{opacity: 1, y: 0}}
                    transition={{duration: 0.14, delay: 0.18 + idx * 0.04, ease: EASE_SMOOTH}}
                    className="inline-block"
                  >
                    {ch}
                  </motion.span>
                ))}
              </span>
              <CopyButton value={confirmedOrder.orderNumber} label="Скопировать номер заказа" />
              <span>подтверждён</span>
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Спасибо, {confirmedOrder.fullName}! Мы приняли ваш заказ и скоро свяжемся по
              номеру{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {confirmedOrder.phone}
              </span>{' '}
              для подтверждения доставки в город {confirmedOrder.city}.
            </p>

            <div className="rounded-2xl bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 text-left space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Способ оплаты</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {confirmedOrder.paymentMethod === 'cash'
                    ? 'Наличными при получении'
                    : 'Банковской картой'}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Адрес доставки</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 text-right max-w-[60%]">
                  {confirmedOrder.city}, {confirmedOrder.address}
                </span>
              </div>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 flex justify-between text-base font-bold text-slate-900 dark:text-slate-50">
                <span>Итого к оплате</span>
                <span className="tabular-nums">{formatUzs(confirmedOrder.total)}</span>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
                <Link
                  to={orderChatId ? `/chat?chatId=${encodeURIComponent(orderChatId)}` : '/chat'}
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm px-7 py-3 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  <span>Открыть чат с продавцом</span>
                </Link>
              </motion.div>
              <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
                <Link
                  to="/catalog"
                  className="inline-block rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-sm px-6 py-3 transition-colors"
                >
                  Продолжить покупки
                </Link>
              </motion.div>
              <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
                <Link
                  to="/"
                  className="inline-block rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-sm px-6 py-3 transition-colors"
                >
                  На главную
                </Link>
              </motion.div>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-12">
        <div className="w-full">
          <EmptyState
            icon="cart"
            title="Для оформления заказа добавьте товары в корзину"
            description="Ваша корзина сейчас пуста. Выберите нужные позиции в каталоге MyBazar."
            actionLabel="Перейти в каталог"
            actionTo="/catalog"
          />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex-1 flex items-center justify-center max-w-lg w-full mx-auto px-4 sm:px-6 py-12">
        <div className="season-card w-full rounded-3xl border p-8 text-center space-y-5">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
            <UserPlus className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-50">
            Вход и регистрация для заказа
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Зарегистрируйтесь с никнеймом и паролем или войдите через Google, чтобы оформить
            доставку и защитить данные вашего заказа.
          </p>
          <MotionButton
            type="button"
            disabled={authBusy}
            onClick={() => openAuthModal('register')}
            className="w-full rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white font-semibold text-sm py-3.5 px-6 transition-colors cursor-pointer"
          >
            Регистрация / Войти
          </MotionButton>
        </div>
      </div>
    );
  }

  const triggerError = (msg: string) => {
    setError(msg);
    setErrorShakeTick((prev) => prev + 1);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    const trimmedAddress = address.trim();
    const trimmedComment = comment.trim();

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      triggerError('Укажите корректное имя и фамилию');
      return;
    }
    if (trimmedPhone.length < 7 || trimmedPhone.length > 30) {
      triggerError('Укажите корректный номер телефона');
      return;
    }
    if (trimmedAddress.length < 4 || trimmedAddress.length > 250) {
      triggerError('Укажите полный адрес доставки');
      return;
    }

    setSubmitting(true);
    const audio = soundRef.current ?? new Audio('/assets/aistudio/applepay__1__44425ec6.mp3');
    soundRef.current = audio;
    try {
      audio.muted = true;
      void audio
        .play()
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = false;
        })
        .catch(() => {
          audio.muted = false;
        });
    } catch {
      audio.muted = false;
    }

    const orderId = `ord-${crypto.randomUUID()}`;
    const orderNumber = `MB-${Math.floor(100000 + Math.random() * 900000)}`;
    const orderItems = items.map(({product, quantity}) => ({
      productId: product.id,
      title: product.title.slice(0, 120),
      price: Math.round(product.price),
      quantity,
      lineTotal: Math.round(product.price * quantity),
    }));

    const docPath = `orders/${orderId}`;
    let sellerItemsForChat: OrderSellerItemInput[] = [];
    try {
      await runTransaction(db, async (tx) => {
        sellerItemsForChat = [];
        const productSnapshots = await Promise.all(
          items.map(async (cartItem) => {
            const prodRef = doc(db, 'products', cartItem.product.id);
            try {
              const snap = await tx.get(prodRef);
              return {cartItem, prodRef, snap};
            } catch (err) {
              const errCode =
                typeof err === 'object' && err !== null && 'code' in err
                  ? String((err as {code?: unknown}).code ?? '')
                  : '';
              if (errCode.includes('permission-denied')) {
                throw new Error(
                  `STOCK_ERR:Объявление «${cartItem.product.title}» недоступно для оформления.`,
                );
              }
              throw err;
            }
          }),
        );

        for (const {cartItem, snap} of productSnapshots) {
          if (!snap.exists()) {
            throw new Error(`STOCK_ERR:Товар «${cartItem.product.title}» больше не доступен.`);
          }
          const data = snap.data();
          const mapped = mapFirestoreProduct(snap.id, data);
          if (
            mapped.is_active === false ||
            mapped.status === 'unpublished' ||
            isProductExpired(mapped)
          ) {
            throw new Error(
              `STOCK_ERR:Объявление «${cartItem.product.title}» недоступно для оформления.`,
            );
          }
          const currentStock = typeof data.stock === 'number' ? data.stock : 0;
          if (currentStock <= 0) {
            throw new Error(`STOCK_ERR:Товар «${cartItem.product.title}» уже распродан.`);
          }
          if (currentStock < cartItem.quantity) {
            throw new Error(
              `STOCK_ERR:Товара «${cartItem.product.title}» осталось только ${currentStock} шт.`,
            );
          }

          sellerItemsForChat.push({
            productId: cartItem.product.id,
            title: cartItem.product.title,
            price: Math.round(cartItem.product.price),
            quantity: cartItem.quantity,
            sellerUid:
              typeof data.sellerUid === 'string' && data.sellerUid.trim()
                ? data.sellerUid.trim()
                : cartItem.product.sellerUid,
            sellerName:
              typeof data.sellerName === 'string' && data.sellerName.trim()
                ? data.sellerName.trim()
                : cartItem.product.sellerName,
          });
        }

        for (const {cartItem, prodRef, snap} of productSnapshots) {
          const currentStock = Number(snap.data()?.stock ?? 0);
          tx.update(prodRef, {
            stock: Math.max(0, currentStock - cartItem.quantity),
          });
        }

        tx.set(doc(db, 'orders', orderId), {
          orderNumber,
          buyerUid: user.uid,
          fullName: trimmedName,
          phone: trimmedPhone,
          city: city.trim(),
          address: trimmedAddress,
          paymentMethod,
          ...(trimmedComment ? {comment: trimmedComment.slice(0, 500)} : {}),
          items: orderItems,
          subtotal: Math.round(subtotal),
          deliveryFee: Math.round(deliveryFee),
          total: Math.round(total),
          status: 'confirmed',
          createdAt: serverTimestamp(),
        });
      });

      void (async () => {
        try {
          const idToken = await user.getIdToken();
          const sendEvent = () =>
            fetch(botApiUrl('/api/bot/events/order'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({orderId, orderNumber}),
            });
          const resp = await sendEvent();
          if (!resp.ok) {
            await new Promise((r) => setTimeout(r, 700));
            await sendEvent().catch(() => {});
          }
        } catch {
          // Non-blocking
        }
      })();

      try {
        const chatIds = await sendOrderChatNotifications({
          buyerUid: user.uid,
          buyerName: trimmedName || user.displayName || 'Покупатель',
          orderNumber,
          paymentMethod,
          items: sellerItemsForChat,
        });
        if (chatIds[0]) {
          setOrderChatId(chatIds[0]);
        }
      } catch {
        // Non-blocking
      }

      try {
        audio.muted = false;
        audio.currentTime = 0;
        void audio.play().catch(() => {});
      } catch {
        // Ignore browser audio errors
      }

      setConfirmedOrder({
        id: orderId,
        orderNumber,
        buyerUid: user.uid,
        fullName: trimmedName,
        phone: trimmedPhone,
        city: city.trim(),
        address: trimmedAddress,
        paymentMethod,
        comment: trimmedComment || undefined,
        items: orderItems,
        subtotal: Math.round(subtotal),
        deliveryFee: Math.round(deliveryFee),
        total: Math.round(total),
        status: 'confirmed',
        createdAt: new Date().toISOString(),
      });
      clearCart();
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('STOCK_ERR:')) {
        triggerError(err.message.replace('STOCK_ERR:', ''));
      } else {
        triggerError('Не удалось оформить заказ. Проверьте заполненные поля и попробуйте снова.');
        try {
          handleFirestoreError(err, OperationType.CREATE, docPath);
        } catch {
          // Error surfaced gracefully via error state
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
            Оформление заказа
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Заполните контактные данные и выберите удобный способ оплаты в сумах.
          </p>
        </div>

        {/* Checkout Progress Bar (#67 scaleX fill) */}
        <div
          aria-hidden="true"
          className="h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
        >
          <motion.div
            initial={false}
            animate={{scaleX: completionRatio}}
            transition={{duration: 0.3, ease: EASE_SMOOTH}}
            style={{transformOrigin: 'left'}}
            className="h-full w-full rounded-full bg-[var(--brand)]"
          />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <motion.div
          key={`checkout-shake-${errorShakeTick}`}
          animate={errorShakeTick > 0 && !shouldReduceMotion ? shakeX : undefined}
          className="lg:col-span-7 space-y-6"
        >
          <div className="season-card rounded-3xl border p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Получатель и адрес доставки
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="fullName"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Имя и фамилия
                </label>
                <div className="relative">
                  <input
                    id="fullName"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Например: Алишер Каримов"
                    className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-all ${
                      fullNameValid
                        ? 'border-emerald-500/80 focus:border-emerald-600'
                        : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                    }`}
                  />
                  {fullNameValid && (
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                      <SvgCheckmark />
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="phone"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Телефон
                </label>
                <div className="relative">
                  <input
                    id="phone"
                    type="tel"
                    required
                    minLength={7}
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+998 90 123 45 67"
                    className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none tabular-nums transition-all duration-200 ${
                      phoneValid
                        ? 'border-emerald-500 ring-4 ring-emerald-500/15 focus:border-emerald-600 focus:ring-emerald-500/25'
                        : 'border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-[var(--brand)]/20 focus:border-[var(--brand)]'
                    }`}
                  />
                  {phoneValid && (
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                      <SvgCheckmark />
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="city"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Город
                </label>
                <CustomSelect
                  id="city"
                  value={city}
                  onChange={setCity}
                  ariaLabel="Город"
                  variant="field"
                  valid={cityValid}
                  options={CITIES.map((c) => ({value: c, label: c}))}
                />
              </div>

              <div>
                <label
                  htmlFor="address"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Улица, дом, квартира
                </label>
                <div className="relative">
                  <input
                    id="address"
                    type="text"
                    required
                    minLength={4}
                    maxLength={250}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Ул. Навои, д. 14, кв. 8"
                    className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-all ${
                      addressValid
                        ? 'border-emerald-500/80 focus:border-emerald-600'
                        : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                    }`}
                  />
                  {addressValid && (
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                      <SvgCheckmark />
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="comment"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Комментарий для курьера (необязательно)
              </label>
              <textarea
                id="comment"
                rows={2}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Подъезд, ориентир или удобное время доставки"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-all"
              />
            </div>
          </div>

          {/* Payment Method Selector (#61 layoutId indicator) */}
          <div className="season-card rounded-3xl border p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Способ оплаты
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MotionButton
                type="button"
                animate={!shouldReduceMotion ? {y: paymentMethod === 'cash' ? -2 : 0} : undefined}
                onClick={() => setPaymentMethod('cash')}
                className={`relative flex items-center gap-3 rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                  paymentMethod === 'cash'
                    ? 'border-[var(--brand)]'
                    : 'border-slate-200 dark:border-slate-700 [@media(hover:hover)]:hover:border-slate-300 dark:[@media(hover:hover)]:hover:border-slate-600'
                }`}
              >
                {paymentMethod === 'cash' && (
                  <motion.span
                    layoutId="checkout-payment-bg"
                    transition={SPRINGS.snappy}
                    className="absolute inset-0 rounded-2xl bg-[var(--brand-soft)]"
                  />
                )}
                <span
                  aria-hidden="true"
                  className={`relative z-10 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                    paymentMethod === 'cash'
                      ? 'border-[var(--brand)]'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {paymentMethod === 'cash' && (
                    <motion.span
                      initial={shouldReduceMotion ? false : {scale: 0}}
                      animate={{scale: 1}}
                      transition={SPRINGS.bouncy}
                      className="w-2 h-2 rounded-full bg-[var(--brand)]"
                    />
                  )}
                </span>
                <Wallet className="w-5 h-5 text-[var(--brand)] shrink-0 relative z-10" aria-hidden="true" />
                <div className="relative z-10">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    При получении
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Наличными курьеру</p>
                </div>
              </MotionButton>

              <MotionButton
                type="button"
                animate={!shouldReduceMotion ? {y: paymentMethod === 'card' ? -2 : 0} : undefined}
                onClick={() => setPaymentMethod('card')}
                className={`relative flex items-center gap-3 rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                  paymentMethod === 'card'
                    ? 'border-[var(--brand)]'
                    : 'border-slate-200 dark:border-slate-700 [@media(hover:hover)]:hover:border-slate-300 dark:[@media(hover:hover)]:hover:border-slate-600'
                }`}
              >
                {paymentMethod === 'card' && (
                  <motion.span
                    layoutId="checkout-payment-bg"
                    transition={SPRINGS.snappy}
                    className="absolute inset-0 rounded-2xl bg-[var(--brand-soft)]"
                  />
                )}
                <span
                  aria-hidden="true"
                  className={`relative z-10 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                    paymentMethod === 'card'
                      ? 'border-[var(--brand)]'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {paymentMethod === 'card' && (
                    <motion.span
                      initial={shouldReduceMotion ? false : {scale: 0}}
                      animate={{scale: 1}}
                      transition={SPRINGS.bouncy}
                      className="w-2 h-2 rounded-full bg-[var(--brand)]"
                    />
                  )}
                </span>
                <CreditCard className="w-5 h-5 text-[var(--brand)] shrink-0 relative z-10" aria-hidden="true" />
                <div className="relative z-10">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Картой онлайн
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Uzcard, Humo, Visa</p>
                </div>
              </MotionButton>
            </div>
          </div>

          <AnimatePresence>
            {error && (
              <motion.div
                role="alert"
                initial={{opacity: 0, y: -6}}
                animate={{opacity: 1, y: 0}}
                exit={{opacity: 0, y: -4}}
                transition={{duration: 0.2}}
                className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Order Summary Sidebar */}
        <aside className="season-card lg:col-span-5 lg:sticky lg:top-[var(--sticky-top,6rem)] transition-[top] duration-300 ease-out rounded-3xl border p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            Состав заказа
          </h2>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto pr-1">
            {items.map(({product, quantity}) => (
              <li key={product.id} className="py-3 flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-slate-100 line-clamp-1">
                    {product.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {quantity} × {formatUzs(product.price)}
                  </p>
                </div>
                <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                  {formatUzs(product.price * quantity)}
                </span>
              </li>
            ))}
          </ul>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2 text-sm">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Товары</span>
              <span className="tabular-nums">{formatUzs(subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Доставка</span>
              <span className="tabular-nums">
                {deliveryFee === 0 ? 'Бесплатно' : formatUzs(deliveryFee)}
              </span>
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Итого
              </span>
              <span className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                <SlidingValue value={formatUzs(total)} />
              </span>
            </div>
          </div>

          {unavailableItems.length > 0 && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs text-red-700 dark:text-red-300 space-y-2"
            >
              <div className="flex items-start gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Недоступные объявления ({unavailableItems.map((u) => `«${u.title}»`).join(', ')}). Удалите их в корзине перед оформлением заказа.
                </span>
              </div>
              <Link
                to="/cart"
                className="inline-block font-semibold underline hover:no-underline"
              >
                Перейти в корзину
              </Link>
            </div>
          )}

          <MotionButton
            type="submit"
            disabled={submitting || unavailableItems.length > 0}
            className="relative overflow-hidden w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm py-3.5 px-6 transition-colors cursor-pointer"
          >
            {submitting && !shouldReduceMotion && (
              <motion.span
                aria-hidden="true"
                initial={{scaleX: 0}}
                animate={{scaleX: 0.92}}
                transition={{duration: 1.4, ease: EASE_SMOOTH}}
                style={{transformOrigin: 'left'}}
                className="pointer-events-none absolute inset-0 bg-white/20"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-2">
              {submitting && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
              <span>
                {unavailableItems.length > 0
                  ? 'Оформление недоступно'
                  : submitting
                    ? 'Оформляем заказ...'
                    : 'Подтвердить заказ'}
              </span>
            </span>
          </MotionButton>
        </aside>
      </form>
    </div>
  );
}
