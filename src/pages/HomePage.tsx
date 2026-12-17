import {collection, getDocs, limit, query, where} from 'firebase/firestore';
import {
  ArrowRight,
  Baby,
  Car,
  Dumbbell,
  Layers,
  Package,
  RefreshCw,
  ShieldCheck,
  Shirt,
  Smartphone,
  Sofa,
  Sparkles,
  Truck,
  Tv,
  Wallet,
} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion, useScroll, useTransform} from 'motion/react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {EmptyState} from '../components/EmptyState';
import {
  FadeImage,
  MotionButton,
  ReadingProgressBar,
  WordRevealHeading,
} from '../components/MotionPrimitives';
import {ProductCard} from '../components/ProductCard';
import {ProductCardSkeleton} from '../components/Skeletons';
import {DEFAULT_CATEGORIES, type MarketplaceCategoryMeta} from '../constants/categories';
import {useCatalog} from '../context/CatalogContext';
import {useTheme, type SiteStyle} from '../context/ThemeContext';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {
  EASE_SMOOTH,
  SPRINGS,
  VIEWPORT_ONCE,
  fadeUp,
  hoverButton,
  hoverCard,
  hoverSlideRight,
  stagger,
  staggerItem,
  tapScale,
  useCanHover,
} from '../lib/motion';
import type {Product} from '../types/marketplace';
import {isProductExpired, mapFirestoreProduct} from '../utils/firestoreProducts';

function renderCategoryIcon(iconKey?: MarketplaceCategoryMeta['iconKey']) {
  const cls = 'w-5 h-5 shrink-0';
  switch (iconKey) {
    case 'electronics':
      return <Smartphone className={cls} aria-hidden="true" />;
    case 'kids':
      return <Baby className={cls} aria-hidden="true" />;
    case 'fashion':
      return <Shirt className={cls} aria-hidden="true" />;
    case 'home':
      return <Sofa className={cls} aria-hidden="true" />;
    case 'appliances':
      return <Tv className={cls} aria-hidden="true" />;
    case 'beauty':
      return <Sparkles className={cls} aria-hidden="true" />;
    case 'sports':
      return <Dumbbell className={cls} aria-hidden="true" />;
    case 'auto':
      return <Car className={cls} aria-hidden="true" />;
    case 'other':
      return <Package className={cls} aria-hidden="true" />;
    default:
      return <Layers className={cls} aria-hidden="true" />;
  }
}

const HERO_KICKER: Record<SiteStyle, string> = {
  default: 'Маркетплейс Узбекистана',
  winter: 'Зимний сезон на MyBazar',
  halloween: 'Хэллоуин на MyBazar',
  summer: 'Летняя коллекция MyBazar',
  spring: 'Весеннее обновление MyBazar',
};

const HERO_WORDS = 'Всё нужное для дома и жизни на MyBazar'.split(' ');

interface HeroMediaConfig {
  src: string;
  alt: string;
  filterClass: string;
  nightOverlay: boolean;
}

function WinterFirTree({
  x,
  y,
  scale = 1,
  isDark,
  tone = 'mid',
}: {
  x: number;
  y: number;
  scale?: number;
  isDark: boolean;
  tone?: 'far' | 'mid' | 'near';
}) {
  const leafDark =
    tone === 'far'
      ? isDark
        ? '#0F3848'
        : '#1E5B68'
      : tone === 'mid'
        ? isDark
          ? '#064E3B'
          : '#065F46'
        : isDark
          ? '#064032'
          : '#047857';
  const leafMid =
    tone === 'far'
      ? isDark
        ? '#164E63'
        : '#2B6E7D'
      : tone === 'mid'
        ? isDark
          ? '#065F46'
          : '#047857'
        : isDark
          ? '#047857'
          : '#059669';
  const snowColor = isDark ? '#DCEEFB' : '#FFFFFF';
  const snowShade = isDark ? '#93C5FD' : '#CFE9FC';

  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      {/* Trunk */}
      <rect x="-4" y="-10" width="8" height="16" rx="2" fill={isDark ? '#2A1B12' : '#451A03'} />

      {/* Tier 1 (Bottom widest) */}
      <path d="M-36 -6 L0 -42 L36 -6 Q18 -2 0 -4 Q-18 -2 -36 -6 Z" fill={leafDark} />
      <path d="M-29 -12 Q-12 -18 0 -38 Q12 -18 29 -12 Q12 -17 0 -13 Q-12 -17 -29 -12 Z" fill={snowShade} opacity="0.55" />

      {/* Tier 2 */}
      <path d="M-30 -24 L0 -62 L30 -24 Q14 -20 0 -22 Q-14 -20 -30 -24 Z" fill={leafMid} />
      <path
        d="M-23 -32 Q-9 -40 0 -62 Q9 -40 23 -32 C15 -35 8 -31 0 -34 C-8 -31 -15 -35 -23 -32 Z"
        fill={snowColor}
        opacity="0.92"
      />

      {/* Tier 3 */}
      <path d="M-23 -45 L0 -80 L23 -45 Q10 -41 0 -43 Q-10 -41 -23 -45 Z" fill={leafDark} />
      <path
        d="M-16 -53 Q-6 -62 0 -80 Q6 -62 16 -53 C10 -56 5 -52 0 -55 C-5 -52 -10 -56 -16 -53 Z"
        fill={snowColor}
        opacity="0.96"
      />

      {/* Top Crown */}
      <path d="M-14 -67 L0 -96 L14 -67 Q6 -64 0 -66 Q-6 -64 -14 -67 Z" fill={leafMid} />
      <path
        d="M-10 -75 Q-4 -84 0 -96 Q4 -84 10 -75 C6 -78 2 -76 0 -77 C-2 -76 -6 -78 -10 -75 Z"
        fill={snowColor}
      />
    </g>
  );
}

function WinterHeroLandscape({isDark}: {isDark: boolean}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none w-full h-full relative overflow-hidden"
    >
      <svg
        viewBox="0 0 640 420"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
        fill="none"
      >
        <defs>
          <linearGradient id="wh-sky" x1="0" y1="0" x2="0" y2="1">
            {isDark ? (
              <>
                <stop offset="0%" stopColor="#061224" />
                <stop offset="55%" stopColor="#0E2544" />
                <stop offset="100%" stopColor="#1B3D66" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#B8E3FB" />
                <stop offset="52%" stopColor="#DDF1FD" />
                <stop offset="100%" stopColor="#F5FAFF" />
              </>
            )}
          </linearGradient>
          <radialGradient id="wh-celestial" cx="50%" cy="50%" r="50%">
            {isDark ? (
              <>
                <stop offset="0%" stopColor="#FEF9C3" stopOpacity="0.95" />
                <stop offset="35%" stopColor="#BAE6FD" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
                <stop offset="40%" stopColor="#E0F2FE" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#BAE6FD" stopOpacity="0" />
              </>
            )}
          </radialGradient>
          <linearGradient id="wh-hill-far" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={isDark ? '#1D3A5C' : '#A9D5F7'} />
            <stop offset="100%" stopColor={isDark ? '#132843' : '#CFE9FC'} />
          </linearGradient>
          <linearGradient id="wh-hill-mid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={isDark ? '#274B73' : '#E2F2FE'} />
            <stop offset="100%" stopColor={isDark ? '#16304E' : '#C4E3FA'} />
          </linearGradient>
          <linearGradient id="wh-drift-front" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={isDark ? '#DCEEFB' : '#FFFFFF'} />
            <stop offset="100%" stopColor={isDark ? '#93C5FD' : '#D8EEFD'} />
          </linearGradient>
        </defs>

        {/* Sky */}
        <rect width="640" height="420" fill="url(#wh-sky)" />

        {/* Celestial Glow (Moon at night / Crisp winter sun in day) */}
        <circle cx="490" cy="84" r="96" fill="url(#wh-celestial)" />
        {isDark ? (
          <>
            <circle cx="490" cy="84" r="24" fill="#FEF9C3" />
            <circle cx="498" cy="79" r="21" fill="#0B1F3A" opacity="0.22" />
            {/* Twinkling stars */}
            <g fill="#E0F2FE">
              <circle cx="110" cy="54" r="1.8" opacity="0.85" />
              <circle cx="185" cy="88" r="1.4" opacity="0.65" />
              <circle cx="265" cy="44" r="2.1" opacity="0.9" />
              <circle cx="332" cy="76" r="1.5" opacity="0.7" />
              <circle cx="404" cy="38" r="1.7" opacity="0.85" />
              <circle cx="568" cy="52" r="1.8" opacity="0.8" />
              <circle cx="595" cy="122" r="1.4" opacity="0.6" />
              <circle cx="145" cy="134" r="1.2" opacity="0.55" />
            </g>
          </>
        ) : (
          <>
            <circle cx="490" cy="84" r="28" fill="#FFFFFF" opacity="0.9" />
            {/* Soft winter clouds */}
            <path
              d="M90 88 C115 74 152 74 176 86 C198 78 228 84 242 96 L78 96 Z"
              fill="#FFFFFF"
              opacity="0.55"
            />
            <path
              d="M310 66 C332 54 366 56 386 68 C406 60 432 66 444 76 L298 76 Z"
              fill="#FFFFFF"
              opacity="0.45"
            />
          </>
        )}

        {/* Far Rolling Hills */}
        <path
          d="M0 245 Q130 165 275 225 T540 198 L640 220 L640 420 L0 420 Z"
          fill="url(#wh-hill-far)"
        />

        {/* Far Spruce Silhouettes */}
        <WinterFirTree x={115} y={222} scale={0.58} isDark={isDark} tone="far" />
        <WinterFirTree x={165} y={214} scale={0.72} isDark={isDark} tone="far" />
        <WinterFirTree x={215} y={228} scale={0.55} isDark={isDark} tone="far" />
        <WinterFirTree x={445} y={212} scale={0.62} isDark={isDark} tone="far" />
        <WinterFirTree x={495} y={205} scale={0.75} isDark={isDark} tone="far" />

        {/* Mid Rolling Snow Hills */}
        <path
          d="M0 285 Q140 220 310 278 T640 248 L640 420 L0 420 Z"
          fill="url(#wh-hill-mid)"
        />
        <path
          d="M0 285 Q140 220 310 278 T640 248"
          stroke={isDark ? '#7DD3FC' : '#FFFFFF'}
          strokeOpacity={isDark ? 0.35 : 0.85}
          strokeWidth="2.5"
        />

        {/* Midground & Foreground Snow-Capped Fir Trees */}
        <WinterFirTree x={75} y={292} scale={0.85} isDark={isDark} tone="mid" />
        <WinterFirTree x={275} y={288} scale={0.96} isDark={isDark} tone="mid" />
        <WinterFirTree x={342} y={302} scale={1.15} isDark={isDark} tone="near" />
        <WinterFirTree x={552} y={276} scale={1.08} isDark={isDark} tone="mid" />
        <WinterFirTree x={602} y={310} scale={1.26} isDark={isDark} tone="near" />

        {/* Layered Foreground Snowdrifts */}
        <path
          d="M0 335 C110 292 225 352 360 314 C485 278 575 322 640 296 L640 420 L0 420 Z"
          fill={isDark ? '#1E3A5F' : '#E0F2FE'}
        />
        <path
          d="M0 368 C135 318 250 388 395 344 C505 310 580 356 640 336 L640 420 L0 420 Z"
          fill="url(#wh-drift-front)"
        />
        <path
          d="M0 368 C135 318 250 388 395 344 C505 310 580 356 640 336"
          stroke={isDark ? '#BAE6FD' : '#FFFFFF'}
          strokeWidth="2.5"
        />

        {/* Soft Blue Snowdrift Shadow Curves & Frost Sparkles */}
        <path
          d="M65 392 C170 364 265 402 380 376 C495 350 565 384 630 372"
          stroke={isDark ? '#60A5FA' : '#93C5FD'}
          strokeOpacity="0.45"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <g fill="#FFFFFF" opacity={isDark ? 0.78 : 0.92}>
          <circle cx="156" cy="356" r="2.2" />
          <circle cx="318" cy="368" r="2.6" />
          <circle cx="468" cy="336" r="2.2" />
          <circle cx="542" cy="358" r="1.8" />
        </g>
      </svg>
    </div>
  );
}

function getHeroMedia(siteStyle: SiteStyle, colorMode: 'light' | 'dark'): HeroMediaConfig {
  const isDark = colorMode === 'dark';

  switch (siteStyle) {
    case 'halloween':
      return {
        src: '/src/assets/images/hero_halloween_1796892502308.jpg',
        alt: 'Хэллоуинская витрина MyBazar с тыквами, сладостями и паутиной',
        filterClass: isDark ? 'brightness-[0.82] contrast-110 saturate-110' : 'brightness-105 saturate-105',
        nightOverlay: isDark,
      };

    case 'summer':
      return {
        src: '/src/assets/images/hero_summer_1796892500653.jpg',
        alt: 'Летний пляж MyBazar со спасательным кругом, сёрфом, скейтом и посылками',
        filterClass: isDark ? 'brightness-[0.62] contrast-110 saturate-90' : '',
        nightOverlay: isDark,
      };

    case 'spring':
      return {
        src: '/src/assets/images/hero_spring_1796892501463.jpg',
        alt: 'Весенняя витрина MyBazar с цветущей сакурой и подарками',
        filterClass: isDark ? 'brightness-[0.68] contrast-110 saturate-110' : '',
        nightOverlay: isDark,
      };

    case 'default':
    default:
      return isDark
        ? {
            src: '/src/assets/images/hero_default_dark_1796892498605.jpg',
            alt: 'Ночная витрина посылок и заказов маркетплейса MyBazar',
            filterClass: '',
            nightOverlay: false,
          }
        : {
            src: '/src/assets/images/hero_mybazar_banner_1796885948174.jpg',
            alt: 'Посылки и заказы маркетплейса MyBazar',
            filterClass: '',
            nightOverlay: false,
          };
  }
}

export function HomePage() {
  const {categories} = useCatalog();
  const {siteStyle, colorMode} = useTheme();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();
  const heroMedia = getHeroMedia(siteStyle, colorMode);
  const heroRef = useRef<HTMLElement>(null);
  const {scrollYProgress: heroScrollProgress} = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const heroImageParallaxY = useTransform(heroScrollProgress, [0, 1], ['0%', '8%']);

  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [hoveredLink, setHoveredLink] = useState<'cats' | 'products' | null>(null);

  const categoryCards = useMemo(() => {
    const metaMap = new Map(
      DEFAULT_CATEGORIES.map((c) => [(c.slug || c.id).toLowerCase(), c]),
    );
    return categories.slice(0, 9).map((cat) => {
      const meta = metaMap.get((cat.slug || cat.id).toLowerCase());
      return {
        ...cat,
        subtitle: meta?.subtitle ?? 'Выбрать товары раздела',
        iconKey: meta?.iconKey,
      };
    });
  }, [categories]);

  const loadProducts = useCallback(async (manualRefresh = false) => {
    if (manualRefresh) {
      setIsRefreshing(true);
    } else {
      setLoadingProducts(true);
    }
    setProductsError(null);
    const path = 'products';
    const startedAt = Date.now();
    try {
      const q = query(
        collection(db, path),
        where('is_active', '==', true),
        limit(24),
      );
      const snap = await getDocs(q);
      const loaded = snap.docs
        .map((docSnap) => mapFirestoreProduct(docSnap.id, docSnap.data()))
        .filter(
          (item) =>
            item.is_active !== false &&
            item.status !== 'unpublished' &&
            !isProductExpired(item),
        )
        .sort((a, b) => {
          const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
          const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
          return tB - tA;
        })
        .slice(0, 12);
      if (manualRefresh) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < 380) {
          await new Promise((resolve) => setTimeout(resolve, 380 - elapsed));
        }
      }
      setProducts(loaded);
      setRefreshTick((prev) => prev + 1);
    } catch (err) {
      setProductsError('Не удалось загрузить товары из базы данных');
      setProducts([]);
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Error surfaced gracefully via productsError state
      }
    } finally {
      setLoadingProducts(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts(false);
  }, [loadProducts]);

  return (
    <div className="space-y-12 sm:space-y-16">
      <ReadingProgressBar />
      {/* Large Hero Banner (#26-#28 + #132 parallax) */}
      <motion.section
        ref={heroRef}
        initial={shouldReduceMotion ? false : {opacity: 0, y: 14}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.35, ease: EASE_SMOOTH}}
        className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-6"
      >
        <div className="relative overflow-hidden rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-[var(--hero-bg)] min-h-[300px] sm:min-h-[360px] lg:min-h-[410px] grid grid-cols-1 lg:grid-cols-12 items-stretch transition-colors">
          {/* Uneven Snow Cap on Top Edge of Hero Banner */}
          {siteStyle === 'winter' && (
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-x-0 top-0 h-7 sm:h-9 z-20 overflow-hidden"
            >
              <svg
                viewBox="0 0 1280 38"
                preserveAspectRatio="none"
                className="w-full h-full drop-shadow-[0_3px_6px_rgba(3,105,161,0.16)]"
                fill="none"
              >
                <path
                  d="M0 0 L1280 0 L1280 18 C1225 28 1170 10 1110 22 C1045 34 990 12 925 20 C855 29 795 36 725 18 C655 6 595 28 530 22 C465 16 410 8 345 24 C275 38 215 14 150 22 C90 29 45 12 0 20 Z"
                  className="fill-white dark:fill-sky-100/90"
                />
                <path
                  d="M0 20 C45 12 90 29 150 22 C215 14 275 38 345 24 C410 8 465 16 530 22 C595 28 655 6 725 18 C795 36 855 29 925 20 C990 12 1045 34 1110 22 C1170 10 1225 28 1280 18"
                  stroke="#7DD3FC"
                  strokeOpacity="0.82"
                  strokeWidth="2.2"
                />
              </svg>
            </div>
          )}

          <div className="lg:col-span-6 p-6 sm:p-10 lg:p-12 flex flex-col justify-center relative z-10">
            <motion.p
              initial={shouldReduceMotion ? false : {opacity: 0, y: 8}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.25, ease: EASE_SMOOTH}}
              className="text-xs sm:text-sm font-semibold text-[var(--brand)] tracking-wide"
            >
              {HERO_KICKER[siteStyle]}
            </motion.p>

            {/* Word-by-word Hero Headline (#27) */}
            <h1 className="mt-2.5 font-display text-3xl sm:text-4xl lg:text-[44px] font-extrabold text-slate-900 dark:text-slate-50 leading-[1.12] text-balance">
              {HERO_WORDS.map((word, idx) => (
                <motion.span
                  key={`${word}-${idx}`}
                  initial={shouldReduceMotion ? false : {opacity: 0, y: 12}}
                  animate={{opacity: 1, y: 0}}
                  transition={{
                    duration: 0.26,
                    delay: idx * 0.04,
                    ease: EASE_SMOOTH,
                  }}
                  className="inline-block mr-[0.26em] last:mr-0"
                >
                  {word}
                </motion.span>
              ))}
            </h1>

            <motion.p
              initial={shouldReduceMotion ? false : {opacity: 0, y: 10}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.3, delay: 0.22, ease: EASE_SMOOTH}}
              className="mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-lg leading-relaxed"
            >
              Тысячи предложений от проверенных продавцов, честные цены в сумах и быстрая
              доставка в любой регион.
            </motion.p>

            <motion.div
              initial={shouldReduceMotion ? false : {opacity: 0, y: 10}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.3, delay: 0.28, ease: EASE_SMOOTH}}
              className="mt-7 flex flex-wrap items-center gap-3"
            >
              <motion.div
                whileHover={hoverButton(canHover)}
                whileTap={tapScale}
                transition={SPRINGS.snappy}
              >
                <Link
                  to="/catalog"
                  className="hero-cta-pulse inline-flex items-center gap-2 rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm sm:text-[15px] px-7 py-3 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Смотреть товары</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </motion.div>

              <motion.div
                whileHover={hoverButton(canHover)}
                whileTap={tapScale}
                transition={SPRINGS.snappy}
              >
                <Link
                  to="/about"
                  className="inline-flex items-center justify-center rounded-full bg-white dark:bg-slate-900/90 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-sm sm:text-[15px] px-6 py-3 transition-colors whitespace-nowrap shrink-0"
                >
                  О магазине
                </Link>
              </motion.div>
            </motion.div>
          </div>

          <div className="lg:col-span-6 relative min-h-[210px] lg:min-h-full overflow-hidden">
            {siteStyle === 'winter' ? (
              <div className="w-full h-full min-h-[220px] lg:absolute lg:inset-0">
                <WinterHeroLandscape isDark={colorMode === 'dark'} />
              </div>
            ) : (
              <>
                <motion.div
                  style={shouldReduceMotion ? undefined : {y: heroImageParallaxY}}
                  className="w-full h-full lg:absolute lg:inset-0 scale-[1.06]"
                >
                  <motion.div
                    animate={shouldReduceMotion ? undefined : {scale: [1, 1.03, 1]}}
                    transition={{duration: 12, repeat: Infinity, ease: 'easeInOut'}}
                    className="w-full h-full"
                  >
                    <FadeImage
                      key={`${siteStyle}-${colorMode}`}
                      src={heroMedia.src}
                      alt={heroMedia.alt}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover object-center ${heroMedia.filterClass}`}
                    />
                  </motion.div>
                </motion.div>
                {heroMedia.nightOverlay && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-tr from-[#0B1120]/55 via-[#0F172A]/25 to-indigo-950/35 pointer-events-none"
                  >
                    <span className="absolute top-5 right-7 w-7 h-7 rounded-full bg-amber-100/80 shadow-[0_0_24px_rgba(254,243,199,0.7)]" />
                    <span className="absolute top-12 right-24 w-1.5 h-1.5 rounded-full bg-white/80" />
                    <span className="absolute top-7 right-40 w-1 h-1 rounded-full bg-white/70" />
                  </div>
                )}
              </>
            )}
            <div
              aria-hidden="true"
              className="hidden lg:block absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[var(--hero-bg)] to-transparent pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="lg:hidden absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-[var(--hero-bg)] to-transparent pointer-events-none"
            />
          </div>
        </div>
      </motion.section>

      {/* Clickable Category Cards (#29-#32) */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="max-w-[1280px] mx-auto px-4 sm:px-6"
      >
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <WordRevealHeading
              text="Категории"
              className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50"
            />
            <motion.div
              initial={shouldReduceMotion ? false : {scaleX: 0}}
              whileInView={{scaleX: 1}}
              viewport={VIEWPORT_ONCE}
              transition={{duration: 0.35, ease: EASE_SMOOTH}}
              style={{transformOrigin: 'left'}}
              className="h-[2px] w-12 rounded-full bg-[var(--brand)] mt-1.5"
            />
          </div>
          <Link
            to="/catalog"
            onMouseEnter={() => canHover && setHoveredLink('cats')}
            onMouseLeave={() => setHoveredLink(null)}
            className="text-sm font-semibold text-[var(--brand)] [@media(hover:hover)]:hover:opacity-80 whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-opacity link-underline-grow"
          >
            <span>Все товары</span>
            <motion.span
              animate={shouldReduceMotion ? undefined : {x: hoveredLink === 'cats' ? 4 : 0}}
              transition={SPRINGS.snappy}
              className="inline-flex"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </motion.span>
          </Link>
        </div>

        <motion.div
          variants={stagger(0.05)}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_ONCE}
          className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4"
        >
          {categoryCards.map((cat) => (
            <motion.div
              key={cat.id}
              variants={staggerItem}
              whileHover={canHover ? 'hover' : undefined}
              whileTap={{scale: 0.98}}
              transition={SPRINGS.snappy}
              className="h-full"
            >
              <Link
                to={`/catalog?category=${encodeURIComponent(cat.slug || cat.id)}`}
                className="season-card group flex h-full items-start gap-3.5 rounded-2xl border p-4 transition-all duration-200 [@media(hover:hover)]:hover:border-[var(--brand)]/50 [@media(hover:hover)]:hover:bg-[var(--brand-soft)]/50 [@media(hover:hover)]:hover:shadow-md"
              >
                <motion.div
                  variants={{
                    hover: {scale: 1.12},
                  }}
                  transition={SPRINGS.snappy}
                  className="w-11 h-11 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0 transition-colors duration-200 [@media(hover:hover)]:group-hover:bg-[var(--brand-solid)] [@media(hover:hover)]:group-hover:text-white"
                >
                  {renderCategoryIcon(cat.iconKey)}
                </motion.div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <h3 className="font-display text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100 [@media(hover:hover)]:group-hover:text-[var(--brand)] transition-colors truncate">
                      {cat.name}
                    </h3>
                    <ArrowRight
                      className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 [@media(hover:hover)]:group-hover:text-[var(--brand)] [@media(hover:hover)]:group-hover:translate-x-1 transition-all shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {cat.subtitle}
                  </p>
                </div>
              </Link>
            </motion.div>
          ))}
        </motion.div>
      </motion.section>

      {/* Product Cards Grid (#29-#31, #34) */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="max-w-[1280px] mx-auto px-4 sm:px-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <WordRevealHeading
              text="Товары на витрине"
              className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50"
            />
            <motion.div
              initial={shouldReduceMotion ? false : {scaleX: 0}}
              whileInView={{scaleX: 1}}
              viewport={VIEWPORT_ONCE}
              transition={{duration: 0.35, ease: EASE_SMOOTH}}
              style={{transformOrigin: 'left'}}
              className="h-[2px] w-12 rounded-full bg-[var(--brand)] mt-1.5"
            />
          </div>
          <div className="flex items-center gap-3">
            <MotionButton
              type="button"
              disabled={isRefreshing || loadingProducts}
              onClick={() => void loadProducts(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] [@media(hover:hover)]:hover:border-[var(--brand)]/40 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 transition-transform ${
                  isRefreshing ? 'animate-spin text-[var(--brand)]' : ''
                }`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Обновление...' : 'Обновить витрину'}</span>
            </MotionButton>
            <Link
              to="/catalog"
              onMouseEnter={() => canHover && setHoveredLink('products')}
              onMouseLeave={() => setHoveredLink(null)}
              className="text-sm font-semibold text-[var(--brand)] [@media(hover:hover)]:hover:opacity-80 whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-opacity link-underline-grow"
            >
              <span>Все товары</span>
              <motion.span
                animate={shouldReduceMotion ? undefined : {x: hoveredLink === 'products' ? 4 : 0}}
                transition={SPRINGS.snappy}
                className="inline-flex"
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </motion.span>
            </Link>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {loadingProducts || isRefreshing ? (
            <motion.div
              key="home-skeleton"
              initial={{opacity: 0}}
              animate={{opacity: 1}}
              exit={{opacity: 0}}
              transition={{duration: 0.18}}
            >
              <ProductCardSkeleton count={8} />
            </motion.div>
          ) : productsError ? (
            <motion.div
              key={`err-${refreshTick}`}
              initial={{opacity: 0}}
              animate={{opacity: 1}}
              exit={{opacity: 0}}
              transition={{duration: 0.2}}
            >
              <EmptyState
                icon="box"
                title="Не удалось загрузить товары"
                description={productsError}
                actionLabel="Повторить попытку"
                onAction={() => void loadProducts(true)}
              />
            </motion.div>
          ) : products.length > 0 ? (
            <motion.div
              key={`grid-${refreshTick}`}
              variants={stagger(0.05)}
              initial="hidden"
              animate="visible"
              exit={{opacity: 0, transition: {duration: 0.15}}}
              className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5"
            >
              {products.map((product, idx) => (
                <motion.div
                  key={product.id}
                  variants={idx < 12 ? staggerItem : undefined}
                  className="h-full"
                >
                  <ProductCard product={product} />
                </motion.div>
              ))}
            </motion.div>
          ) : (
            <motion.div
              key={`empty-${refreshTick}`}
              initial={{opacity: 0}}
              animate={{opacity: 1}}
              exit={{opacity: 0}}
              transition={{duration: 0.2}}
            >
              <EmptyState
                icon="box"
                title="В базе данных пока нет товаров"
                description="Витрина MyBazar готова к работе. Как только товары будут добавлены в базу данных, они сразу отобразятся в этой сетке с ценами в сумах."
                actionLabel="Обновить витрину"
                onAction={() => void loadProducts(true)}
                secondaryAction={
                  <Link
                    to="/catalog"
                    className="inline-flex items-center justify-center rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-6 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    Перейти к товарам
                  </Link>
                }
              />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>

      {/* Clean Marketplace Advantages (#29 + #124 hover bounce on icon boxes) */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="max-w-[1280px] mx-auto px-4 sm:px-6"
      >
        <div className="season-card grid grid-cols-1 md:grid-cols-3 gap-5 rounded-3xl border p-6 sm:p-8">
          <motion.div
            whileHover={canHover ? 'hover' : undefined}
            className="flex items-start gap-4"
          >
            <motion.div
              variants={{hover: {y: -4, scale: 1.08}}}
              transition={SPRINGS.bouncy}
              className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-[var(--brand)]"
            >
              <Truck className="w-5 h-5" aria-hidden="true" />
            </motion.div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Доставка по Узбекистану
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Курьерская доставка по Ташкенту и отправка заказов во все области страны.
              </p>
            </div>
          </motion.div>

          <motion.div
            whileHover={canHover ? 'hover' : undefined}
            className="flex items-start gap-4"
          >
            <motion.div
              variants={{hover: {y: -4, scale: 1.08}}}
              transition={SPRINGS.bouncy}
              className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-[var(--brand)]"
            >
              <Wallet className="w-5 h-5" aria-hidden="true" />
            </motion.div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Удобная оплата в сумах
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Фиксированные цены в национальной валюте — оплачивайте картой или при получении.
              </p>
            </div>
          </motion.div>

          <motion.div
            whileHover={canHover ? 'hover' : undefined}
            className="flex items-start gap-4"
          >
            <motion.div
              variants={{hover: {y: -4, scale: 1.08}}}
              transition={SPRINGS.bouncy}
              className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-[var(--brand)]"
            >
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </motion.div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Защита покупателя
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Проверка продавцов и поддержка на каждом этапе от оформления до вручения.
              </p>
            </div>
          </motion.div>
        </div>
      </motion.section>
    </div>
  );
}
