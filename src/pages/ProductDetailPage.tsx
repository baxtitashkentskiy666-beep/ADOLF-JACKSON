import {collection, doc, getDoc, getDocs, limit, query, where} from 'firebase/firestore';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  MessageCircle,
  Minus,
  Package,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
} from 'lucide-react';
import {AnimatePresence, motion, useInView, useReducedMotion} from 'motion/react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {Link, useNavigate, useParams} from 'react-router-dom';
import {EmptyState} from '../components/EmptyState';
import {FavoriteButton} from '../components/FavoriteButton';
import {
  FadeImage,
  MotionButton,
  ReadingProgressBar,
  SlidingValue,
  WordRevealHeading,
} from '../components/MotionPrimitives';
import {ProductCard} from '../components/ProductCard';
import {ProductDetailSkeleton} from '../components/Skeletons';
import {useAuth} from '../context/AuthContext';
import {useCart} from '../context/CartContext';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {
  EASE_SMOOTH,
  SPRINGS,
  VIEWPORT_ONCE,
  fadeIn,
  hoverButton,
  shakeX,
  stagger,
  staggerItem,
  staggerListItem,
  tapScale,
  tapScaleCompact,
  useCanHover,
} from '../lib/motion';
import type {Product} from '../types/marketplace';
import {formatUzs, sanitizeImageUrl} from '../utils/format';
import {getRemainingListingDays, isProductExpired, mapFirestoreProduct} from '../utils/firestoreProducts';

export function ProductDetailPage() {
  const {id} = useParams<{id: string}>();
  const navigate = useNavigate();
  const {user, authReady, isAdmin, openAuthModal} = useAuth();
  const {isInCart, toggleItem, addItem, flyToCart} = useCart();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();

  const [product, setProduct] = useState<Product | null>(null);
  const [fullPhotos, setFullPhotos] = useState<string[] | null>(null);
  const [related, setRelated] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});
  const [quantity, setQuantity] = useState(1);
  const [qtyDirection, setQtyDirection] = useState<'up' | 'down'>('up');
  const [qtyPulse, setQtyPulse] = useState<{minus: number; plus: number}>({minus: 0, plus: 0});
  const [limitShakeTick, setLimitShakeTick] = useState(0);

  const mainGalleryRef = useRef<HTMLDivElement>(null);
  const chatBtnRef = useRef<HTMLDivElement>(null);
  const chatInView = useInView(chatBtnRef, {amount: 0.3});

  const loadProduct = useCallback(async () => {
    if (!id || !authReady) return;
    setLoading(true);
    setNotFound(false);
    setUnavailable(false);
    setError(null);
    setFullPhotos(null);
    setActiveImageIdx(0);
    setFailedImages({});
    setQuantity(1);

    const docPath = `products/${id}`;
    try {
      const snap = await getDoc(doc(db, 'products', id));
      if (!snap.exists()) {
        setNotFound(true);
        setProduct(null);
        return;
      }

      const loadedProduct = mapFirestoreProduct(snap.id, snap.data());
      const isPubliclyVisible =
        loadedProduct.is_active !== false &&
        loadedProduct.status !== 'unpublished' &&
        !isProductExpired(loadedProduct);

      if (!isPubliclyVisible && !isAdmin) {
        setUnavailable(true);
        setProduct(null);
        return;
      }

      setProduct(loadedProduct);

      const loadPhotosPromise = getDocs(
        query(collection(db, 'products', id, 'photos'), limit(25)),
      )
        .then((photosSnap) => {
          const orderedUrls = photosSnap.docs
            .map((pDoc) => {
              const pData = pDoc.data();
              return {
                order: typeof pData.order === 'number' ? pData.order : Number.MAX_SAFE_INTEGER,
                url: sanitizeImageUrl(typeof pData.url === 'string' ? pData.url : undefined),
              };
            })
            .filter((entry): entry is {order: number; url: string} => Boolean(entry.url))
            .sort((a, b) => a.order - b.order)
            .map((entry) => entry.url);
          setFullPhotos(orderedUrls);
          setActiveImageIdx(0);
          setFailedImages({});
        })
        .catch(() => {
          setFullPhotos([]);
        });

      const loadRelatedPromise = getDocs(
        query(
          collection(db, 'products'),
          where('is_active', '==', true),
          limit(24),
        ),
      )
        .then((relatedSnap) => {
          const rel = relatedSnap.docs
            .map((d) => mapFirestoreProduct(d.id, d.data()))
            .filter(
              (p) =>
                p.id !== loadedProduct.id &&
                p.categoryId === loadedProduct.categoryId &&
                p.is_active !== false &&
                p.status !== 'unpublished' &&
                !isProductExpired(p),
            )
            .slice(0, 4);
          setRelated(rel);
        })
        .catch(() => {
          setRelated([]);
        });

      void Promise.all([loadPhotosPromise, loadRelatedPromise]);
    } catch (err) {
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as {code?: unknown}).code ?? '')
          : '';
      if (errCode.includes('permission-denied')) {
        setUnavailable(true);
        setProduct(null);
        return;
      }
      setError('Не удалось загрузить информацию о товаре');
      try {
        handleFirestoreError(err, OperationType.GET, docPath);
      } catch {
        // Error surfaced gracefully via error state
      }
    } finally {
      setLoading(false);
    }
  }, [id, authReady, isAdmin]);

  useEffect(() => {
    void loadProduct();
  }, [loadProduct]);

  if (loading || notFound || unavailable || !product || error) {
    return (
      <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <motion.div
            key="detail-skeleton"
            variants={fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8"
          >
            <ProductDetailSkeleton />
          </motion.div>
        ) : error ? (
          <motion.div
            key="detail-error"
            variants={fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-12"
          >
            <EmptyState
              icon="box"
              title="Не удалось загрузить товар"
              description={error}
              actionLabel="Повторить"
              onAction={() => void loadProduct()}
            />
          </motion.div>
        ) : unavailable ? (
          <motion.div
            key="detail-unavailable"
            variants={fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-12"
          >
            <EmptyState
              icon="box"
              title="Объявление недоступно"
              description="Это объявление было снято с публикации или временно недоступно."
              actionLabel="Вернуться в каталог"
              actionTo="/catalog"
            />
          </motion.div>
        ) : (
          <motion.div
            key="detail-notfound"
            variants={fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-12"
          >
            <EmptyState
              icon="box"
              title="Товар не найден"
              description="Запрошенный товар отсутствует в базе данных или ещё не прошёл проверку."
              actionLabel="Вернуться в каталог"
              actionTo="/catalog"
            />
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  const fallbackGalleryRaw = [
    ...(Array.isArray(product.photos) && product.photos.length > 0
      ? product.photos
      : product.thumb
        ? [product.thumb]
        : product.imageUrl
          ? [product.imageUrl]
          : []),
    ...(Array.isArray(product.gallery) ? product.gallery : []),
  ];
  const galleryRaw =
    fullPhotos && fullPhotos.length > 0
      ? [...fullPhotos, ...(Array.isArray(product.gallery) ? product.gallery : [])]
      : fallbackGalleryRaw;
  const uniqueImages = Array.from(
    new Set(galleryRaw.map((u) => sanitizeImageUrl(u)).filter((u): u is string => Boolean(u))),
  );
  const currentImg = uniqueImages[activeImageIdx] ?? uniqueImages[0];
  const inStock = product.stock > 0;
  const inCart = isInCart(product.id);

  const handleAddToCart = () => {
    if (!inStock) return;
    const result = toggleItem(product, quantity);
    if (result === 'added') {
      flyToCart(currentImg, mainGalleryRef.current, product.id);
    }
  };

  const handleBuyNow = () => {
    if (!inStock) return;
    if (!inCart) {
      addItem(product, quantity);
    }
    navigate('/cart');
  };

  const handleMessageSeller = () => {
    if (!product.sellerUid) return;
    if (!user) {
      openAuthModal('login');
      return;
    }
    const params = new URLSearchParams({
      sellerUid: product.sellerUid,
      sellerName: product.sellerName,
      productId: product.id,
      productTitle: product.title,
    });
    navigate(`/chat?${params.toString()}`);
  };

  return (
    <motion.div
      variants={fadeIn}
      initial="hidden"
      animate="visible"
      className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8"
    >
      <ReadingProgressBar />
      {/* Breadcrumbs (#126 stagger left-to-right + #134 link underline grow) */}
      <motion.nav
        aria-label="Навигация"
        variants={stagger(0.05)}
        initial="hidden"
        animate="visible"
        className="mb-6 flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400"
      >
        <motion.span variants={staggerListItem}>
          <Link
            to="/"
            className="[@media(hover:hover)]:hover:text-[var(--brand)] transition-colors link-underline-grow"
          >
            Главная
          </Link>
        </motion.span>
        <motion.span variants={staggerListItem} aria-hidden="true">
          /
        </motion.span>
        <motion.span variants={staggerListItem}>
          <Link
            to={`/catalog?category=${encodeURIComponent(product.categoryId)}`}
            className="[@media(hover:hover)]:hover:text-[var(--brand)] transition-colors link-underline-grow"
          >
            {product.categoryName}
          </Link>
        </motion.span>
        <motion.span variants={staggerListItem} aria-hidden="true">
          /
        </motion.span>
        <motion.span
          variants={staggerListItem}
          className="text-slate-900 dark:text-slate-100 font-medium truncate max-w-[240px] sm:max-w-md"
        >
          {product.title}
        </motion.span>
      </motion.nav>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Sticky Gallery Left (#53 crossfade + #54 thumbnails) */}
        <div className="lg:col-span-7 lg:sticky lg:top-[var(--sticky-top,6rem)] transition-[top] duration-300 ease-out space-y-4">
          <div
            ref={mainGalleryRef}
            className="aspect-[4/3] w-full rounded-3xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 overflow-hidden flex items-center justify-center relative"
          >
            <AnimatePresence mode="wait" initial={false}>
              {currentImg && !failedImages[activeImageIdx] ? (
                <motion.div
                  key={`${currentImg}-${activeImageIdx}`}
                  initial={shouldReduceMotion ? {opacity: 0} : {opacity: 0, x: 12}}
                  animate={{opacity: 1, x: 0}}
                  exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, x: -12}}
                  transition={{duration: 0.22, ease: EASE_SMOOTH}}
                  className="w-full h-full"
                >
                  <FadeImage
                    src={currentImg}
                    alt={product.title}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({...prev, [activeImageIdx]: true}))
                    }
                    className="w-full h-full object-cover"
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="fallback"
                  initial={{opacity: 0}}
                  animate={{opacity: 1}}
                  className="flex flex-col items-center justify-center gap-3 text-slate-400 p-8"
                >
                  <Package className="w-14 h-14 stroke-[1.4]" aria-hidden="true" />
                  <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                    Изображение товара
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {uniqueImages.length > 1 && (
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-3">
              {uniqueImages.map((img, idx) => (
                <motion.button
                  key={img}
                  type="button"
                  onClick={() => setActiveImageIdx(idx)}
                  whileHover={canHover ? {scale: 1.05} : undefined}
                  whileTap={{scale: 0.96}}
                  transition={SPRINGS.snappy}
                  className={`aspect-[4/3] rounded-xl overflow-hidden border-2 bg-slate-50 dark:bg-slate-800 flex items-center justify-center transition-all cursor-pointer ${
                    idx === activeImageIdx
                      ? 'border-[var(--brand)] ring-2 ring-[var(--brand)]/40 ring-offset-2 dark:ring-offset-[#0B1120]'
                      : 'border-slate-200 dark:border-slate-700 [@media(hover:hover)]:hover:border-slate-300 dark:[@media(hover:hover)]:hover:border-slate-600'
                  }`}
                >
                  <FadeImage
                    src={img}
                    alt={`${product.title} — фото ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    fallback={<Package className="w-6 h-6 text-slate-400" aria-hidden="true" />}
                    className="w-full h-full object-cover"
                  />
                </motion.button>
              ))}
            </div>
          )}
        </div>

        {/* Contiguous Purchase Module Right (#55 staggered blocks + #56 quantity) */}
        <motion.div
          variants={stagger(0.06)}
          initial="hidden"
          animate="visible"
          className="lg:col-span-5 space-y-6"
        >
          <div className="season-card rounded-3xl border p-6 sm:p-7 space-y-5">
            <motion.div variants={staggerItem} className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{product.categoryName}</span>
                {product.condition && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{product.condition === 'new' ? 'Новый товар' : 'Б/у'}</span>
                  </>
                )}
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 leading-tight text-balance">
                {product.title}
              </h1>
            </motion.div>

            <motion.div variants={staggerItem} className="space-y-2">
              <div className="flex items-baseline gap-3">
                <span className="font-display text-3xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                  {formatUzs(product.price)}
                </span>
                {product.oldPrice && product.oldPrice > product.price && (
                  <span className="text-base text-slate-400 dark:text-slate-500 line-through tabular-nums">
                    {formatUzs(product.oldPrice)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-sm">
                <span
                  className={
                    inStock
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      : 'text-red-600 dark:text-red-400 font-semibold'
                  }
                >
                  {inStock ? `В наличии: ${product.stock} шт.` : 'Распродано'}
                </span>
              </div>
            </motion.div>

            {/* Quantity & Buy Actions */}
            <motion.div variants={staggerItem} className="pt-2 space-y-3">
              {inStock && (
                <div className="flex items-center gap-4">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Количество:
                  </span>
                  <motion.div
                    key={`detail-qty-${limitShakeTick}`}
                    animate={limitShakeTick > 0 && !shouldReduceMotion ? shakeX : undefined}
                    className="inline-flex items-center rounded-full border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-1"
                  >
                    <motion.button
                      type="button"
                      onClick={() => {
                        if (quantity <= 1) return;
                        setQtyPulse((p) => ({...p, minus: p.minus + 1}));
                        setQtyDirection('down');
                        setQuantity((q) => Math.max(1, q - 1));
                      }}
                      disabled={quantity <= 1}
                      whileHover={quantity > 1 && canHover ? {scale: 1.05} : undefined}
                      whileTap={quantity > 1 ? tapScaleCompact : undefined}
                      transition={SPRINGS.snappy}
                      aria-label="Уменьшить количество"
                      className="relative w-8 h-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:bg-white dark:[@media(hover:hover)]:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      {qtyPulse.minus > 0 && !shouldReduceMotion && (
                        <motion.span
                          key={qtyPulse.minus}
                          aria-hidden="true"
                          initial={{scale: 0.75, opacity: 0.55}}
                          animate={{scale: 1.45, opacity: 0}}
                          transition={{duration: 0.3, ease: 'easeOut'}}
                          className="pointer-events-none absolute inset-0 rounded-full border border-[var(--brand)]"
                        />
                      )}
                      <Minus className="w-4 h-4" />
                    </motion.button>
                    <span className="w-10 text-center text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      <SlidingValue value={quantity} direction={qtyDirection} />
                    </span>
                    <motion.button
                      type="button"
                      aria-disabled={quantity >= product.stock}
                      onClick={() => {
                        if (quantity >= product.stock) {
                          setLimitShakeTick((n) => n + 1);
                          return;
                        }
                        setQtyPulse((p) => ({...p, plus: p.plus + 1}));
                        setQtyDirection('up');
                        setQuantity((q) => Math.min(Math.max(product.stock, 1), q + 1));
                      }}
                      whileHover={quantity < product.stock && canHover ? {scale: 1.05} : undefined}
                      whileTap={quantity < product.stock ? tapScaleCompact : undefined}
                      transition={SPRINGS.snappy}
                      aria-label="Увеличить количество"
                      className={`relative w-8 h-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:bg-white dark:[@media(hover:hover)]:hover:bg-slate-700 cursor-pointer ${
                        quantity >= product.stock ? 'opacity-40' : ''
                      }`}
                    >
                      {qtyPulse.plus > 0 && !shouldReduceMotion && (
                        <motion.span
                          key={qtyPulse.plus}
                          aria-hidden="true"
                          initial={{scale: 0.75, opacity: 0.55}}
                          animate={{scale: 1.45, opacity: 0}}
                          transition={{duration: 0.3, ease: 'easeOut'}}
                          className="pointer-events-none absolute inset-0 rounded-full border border-[var(--brand)]"
                        />
                      )}
                      <Plus className="w-4 h-4" />
                    </motion.button>
                  </motion.div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <MotionButton
                  type="button"
                  onClick={handleAddToCart}
                  disabled={!inStock}
                  aria-pressed={inStock ? inCart : undefined}
                  whileTap={inStock && !shouldReduceMotion ? tapScale : undefined}
                  className={`flex-1 min-w-[164px] inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                    !inStock
                      ? 'bg-red-600 text-white cursor-not-allowed'
                      : inCart
                        ? 'bg-emerald-600 [@media(hover:hover)]:hover:bg-emerald-700 text-white cursor-pointer'
                        : 'bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white cursor-pointer'
                  }`}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {!inStock ? (
                      <span key="soldout">Распродано</span>
                    ) : inCart ? (
                      <motion.span
                        key="in-cart"
                        initial={shouldReduceMotion ? {opacity: 0} : {scale: 0.88, opacity: 0}}
                        animate={{scale: 1, opacity: 1}}
                        exit={shouldReduceMotion ? {opacity: 0} : {scale: 0.88, opacity: 0}}
                        transition={{duration: shouldReduceMotion ? 0 : 0.14, ease: EASE_SMOOTH}}
                        className="inline-flex items-center justify-center gap-2 min-w-[106px]"
                      >
                        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>В корзине</span>
                      </motion.span>
                    ) : (
                      <motion.span
                        key="add"
                        initial={shouldReduceMotion ? {opacity: 0} : {scale: 0.9, opacity: 0}}
                        animate={{scale: 1, opacity: 1}}
                        exit={shouldReduceMotion ? {opacity: 0} : {scale: 0.9, opacity: 0}}
                        transition={{duration: shouldReduceMotion ? 0 : 0.14, ease: EASE_SMOOTH}}
                        className="inline-flex items-center justify-center gap-2 min-w-[106px]"
                      >
                        <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>В корзину</span>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </MotionButton>

                {inStock && (
                  <MotionButton
                    type="button"
                    onClick={handleBuyNow}
                    className="shrink-0 rounded-full border border-[var(--brand)] bg-white dark:bg-transparent [@media(hover:hover)]:hover:bg-[var(--brand-soft)] text-[var(--brand)] font-semibold text-sm px-6 py-3.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Купить сейчас
                  </MotionButton>
                )}
              </div>

              <FavoriteButton
                productId={product.id}
                productTitle={product.title}
                variant="detail"
                className="w-full"
              />
            </motion.div>

            <motion.div
              variants={staggerItem}
              className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-400"
            >
              <div className="flex items-center justify-between gap-2.5 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <Store className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                  <span>
                    Продавец:{' '}
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {product.sellerName}
                    </strong>
                  </span>
                </div>
                {product.sellerUid && (
                  <div ref={chatBtnRef}>
                    <MotionButton
                      type="button"
                      onClick={handleMessageSeller}
                      animate={
                        !shouldReduceMotion && chatInView
                          ? {scale: [1, 1.035, 1]}
                          : {scale: 1}
                      }
                      transition={{
                        duration: 0.75,
                        repeat: Infinity,
                        repeatDelay: 4.25,
                        ease: 'easeInOut',
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 [@media(hover:hover)]:hover:border-[var(--brand)] [@media(hover:hover)]:hover:text-[var(--brand)] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Написать продавцу</span>
                    </MotionButton>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <Truck className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>{product.deliveryText || 'Доставка по Ташкенту и регионам Узбекистана'}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>Защита сделки и проверка товара при получении</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CalendarClock className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  Срок объявления: осталось {getRemainingListingDays(product)} дн. из 14
                </span>
              </div>
            </motion.div>
          </div>

          <motion.div variants={staggerItem}>
            <Link
              to="/catalog"
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 [@media(hover:hover)]:hover:text-[var(--brand)] link-underline-grow"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Вернуться в каталог</span>
            </Link>
          </motion.div>
        </motion.div>
      </div>

      {/* Description & Specs (#55 scroll cascade + #133 word reveal headings) */}
      <motion.section
        variants={stagger(0.08)}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-8"
      >
        <motion.div variants={staggerItem} className="lg:col-span-7 space-y-3">
          <WordRevealHeading
            text="Описание"
            className="font-display text-xl font-bold text-slate-900 dark:text-slate-100"
          />
          <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
            {product.description}
          </p>
        </motion.div>

        {Array.isArray(product.specs) && product.specs.length > 0 && (
          <motion.div variants={staggerItem} className="lg:col-span-5 space-y-3">
            <WordRevealHeading
              text="Характеристики"
              className="font-display text-xl font-bold text-slate-900 dark:text-slate-100"
            />
            <dl className="season-card divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border">
              {product.specs.map((spec, idx) => (
                <div key={idx} className="px-4 py-3 flex items-center justify-between gap-4 text-sm">
                  <dt className="text-slate-500 dark:text-slate-400">{spec.label}</dt>
                  <dd className="font-medium text-slate-900 dark:text-slate-100 text-right">
                    {spec.value}
                  </dd>
                </div>
              ))}
            </dl>
          </motion.div>
        )}
      </motion.section>

      {/* Related Products */}
      {related.length > 0 && (
        <motion.section
          variants={stagger(0.05)}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_ONCE}
          className="mt-14"
        >
          <WordRevealHeading
            text="Похожие товары"
            className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 mb-6"
          />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-5">
            {related.map((item) => (
              <motion.div key={item.id} variants={staggerItem} className="h-full">
                <ProductCard product={item} />
              </motion.div>
            ))}
          </div>
        </motion.section>
      )}
    </motion.div>
  );
}
