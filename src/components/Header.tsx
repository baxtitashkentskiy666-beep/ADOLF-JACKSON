import {
  ChevronDown,
  CreditCard,
  Heart,
  Home,
  Info,
  LayoutGrid,
  Loader2,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  Search,
  Shield,
  ShoppingBag,
  Sun,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {Link, NavLink, useLocation, useNavigate, useSearchParams} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';
import {useCart} from '../context/CartContext';
import {useCatalog} from '../context/CatalogContext';
import {useFavorites} from '../context/FavoritesContext';
import {useTheme} from '../context/ThemeContext';
import {
  EASE_SMOOTH,
  SPRINGS,
  dropdownScaleIn,
  fadeIn,
  hoverButton,
  hoverSlideRight,
  stagger,
  staggerListItem,
  tapScale,
  useCanHover,
} from '../lib/motion';
import {useEscapeKey, useScrollLock} from '../lib/useOverlayLock';
import {CustomSelect} from './CustomSelect';
import {MyBazarLogo} from './Logo';
import {MotionTooltip} from './MotionPrimitives';
import {OverlayPortal} from './OverlayPortal';

const SEARCH_HINTS = [
  'Поиск товаров на MyBazar...',
  'Смартфоны и электроника...',
  'Детские товары и игрушки...',
  'Мебель и товары для дома...',
];

const GARLAND_BULB_PALETTE = [
  {glass: '#EF4444', core: '#FCA5A5', glow: 'rgba(239, 68, 68, 0.72)'},
  {glass: '#F59E0B', core: '#FEF08A', glow: 'rgba(245, 158, 11, 0.78)'},
  {glass: '#10B981', core: '#A7F3D0', glow: 'rgba(16, 185, 129, 0.68)'},
  {glass: '#0EA5E9', core: '#BAE6FD', glow: 'rgba(14, 165, 233, 0.72)'},
  {glass: '#F97316', core: '#FED7AA', glow: 'rgba(249, 115, 22, 0.72)'},
];

const GARLAND_BULBS = Array.from({length: 6}, (_, swagIdx) => {
  const x0 = swagIdx * 240;
  return [0.22, 0.5, 0.78].map((t, posIdx) => {
    const idx = swagIdx * 3 + posIdx;
    const x = x0 + t * 240;
    const y = (1 - t) * (1 - t) * 1 + 2 * t * (1 - t) * 27 + t * t * 1;
    const palette = GARLAND_BULB_PALETTE[(idx + swagIdx) % GARLAND_BULB_PALETTE.length];
    return {
      idx,
      posIdx,
      leftPct: (x / 1440) * 100,
      topPx: y,
      palette,
      duration: `${(2.4 + ((idx * 7) % 13) * 0.14).toFixed(2)}s`,
      delay: `-${(((idx * 5) % 11) * 0.31).toFixed(2)}s`,
    };
  });
}).flat();

export function Header() {
  const {categories} = useCatalog();
  const {totalCount, lastAddedTitle, cartPulseTick, dismissAddedToast} = useCart();
  const [prevCount, setPrevCount] = useState(totalCount);
  const [countDir, setCountDir] = useState<1 | -1>(1);
  const [countSeq, setCountSeq] = useState(0);

  if (totalCount !== prevCount) {
    setCountDir(totalCount > prevCount ? 1 : -1);
    setPrevCount(totalCount);
    setCountSeq((s) => s + 1);
  }

  const {favoritesCount} = useFavorites();
  const {user, authBusy, isOwner, isAdmin, welcomeName, dismissWelcome, openAuthModal, signOutUser} =
    useAuth();
  const {colorMode, setColorMode, siteStyle} = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const canHover = useCanHover();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [query, setQuery] = useState(() => searchParams.get('q') ?? '');
  const [selectedCategory, setSelectedCategory] = useState(
    () => searchParams.get('category') ?? 'all',
  );
  const [scrolled, setScrolled] = useState(false);
  const [scrollHidden, setScrollHidden] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [hintIndex, setHintIndex] = useState(0);
  const [navHovered, setNavHovered] = useState<string | null>(null);
  const [sellHovered, setSellHovered] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [categorySelectOpen, setCategorySelectOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [profileMenuCoords, setProfileMenuCoords] = useState<{
    top: number;
    right: number;
    maxWidth: number;
    maxHeight: number;
  } | null>(null);

  const profileWrapperRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const searchTimerRef = useRef<number | null>(null);
  const scrolledRef = useRef(false);
  const scrollHiddenRef = useRef(false);
  const lastScrollYRef = useRef(typeof window !== 'undefined' ? Math.max(0, window.scrollY || 0) : 0);
  const rafIdRef = useRef<number | null>(null);

  const closeProfileMenu = useCallback(() => setProfileMenuOpen(false), []);
  const closeMobileDrawer = useCallback(() => setMobileDrawerOpen(false), []);
  useScrollLock(mobileDrawerOpen);
  useEscapeKey(profileMenuOpen, closeProfileMenu);
  useEscapeKey(mobileDrawerOpen, closeMobileDrawer);

  const forceVisible =
    profileMenuOpen || categorySelectOpen || mobileDrawerOpen || searchFocused;
  const headerVisible = forceVisible || !scrollHidden;

  useEffect(() => {
    const root = document.documentElement;
    if (headerVisible) {
      root.classList.remove('header-hidden');
    } else {
      root.classList.add('header-hidden');
    }
    return () => {
      root.classList.remove('header-hidden');
    };
  }, [headerVisible]);

  useEffect(() => {
    const updateFromScroll = () => {
      rafIdRef.current = null;
      const y = Math.max(0, window.scrollY || 0);

      const isScrolled = y > 8;
      if (isScrolled !== scrolledRef.current) {
        scrolledRef.current = isScrolled;
        setScrolled(isScrolled);
      }

      if (y < 80) {
        if (scrollHiddenRef.current) {
          scrollHiddenRef.current = false;
          setScrollHidden(false);
        }
        lastScrollYRef.current = y;
        return;
      }

      const delta = y - lastScrollYRef.current;
      if (delta > 8) {
        if (!scrollHiddenRef.current) {
          scrollHiddenRef.current = true;
          setScrollHidden(true);
        }
        lastScrollYRef.current = y;
      } else if (delta < -8) {
        if (scrollHiddenRef.current) {
          scrollHiddenRef.current = false;
          setScrollHidden(false);
        }
        lastScrollYRef.current = y;
      } else if (scrollHiddenRef.current && y > lastScrollYRef.current) {
        lastScrollYRef.current = y;
      } else if (!scrollHiddenRef.current && y < lastScrollYRef.current) {
        lastScrollYRef.current = y;
      }
    };

    const onScroll = () => {
      if (rafIdRef.current !== null) return;
      rafIdRef.current = window.requestAnimationFrame(updateFromScroll);
    };

    updateFromScroll();
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (query.length > 0) return;
    const interval = window.setInterval(() => {
      setHintIndex((prev) => (prev + 1) % SEARCH_HINTS.length);
    }, 3000);
    return () => window.clearInterval(interval);
  }, [query]);

  const openProfileMenu = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setProfileMenuOpen(true);
  };

  const scheduleCloseProfileMenu = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setProfileMenuOpen(false);
      closeTimerRef.current = null;
    }, 150);
  };

  useEffect(() => {
    if (location.pathname === '/catalog') {
      setQuery(searchParams.get('q') ?? '');
      setSelectedCategory(searchParams.get('category') ?? 'all');
    }
    setProfileMenuOpen(false);
    setCategorySelectOpen(false);
    setMobileDrawerOpen(false);
    scrollHiddenRef.current = false;
    setScrollHidden(false);
    lastScrollYRef.current = 0;
    window.scrollTo({top: 0, behavior: 'auto'});
  }, [location.pathname, searchParams]);

  const updateProfileMenuCoords = useCallback(() => {
    const trigger = profileWrapperRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const top = Math.max(margin, rect.bottom);
    const maxWidth = Math.min(272, vw - margin * 2);
    const right = Math.max(margin, Math.min(vw - rect.right, vw - maxWidth - margin));
    const maxHeight = Math.max(180, vh - top - margin * 2);
    setProfileMenuCoords({top, right, maxWidth, maxHeight});
  }, []);

  useLayoutEffect(() => {
    if (!profileMenuOpen) {
      setProfileMenuCoords(null);
      return;
    }
    updateProfileMenuCoords();
    const onViewportChange = () => updateProfileMenuCoords();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [profileMenuOpen, updateProfileMenuCoords]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        profileWrapperRef.current &&
        !profileWrapperRef.current.contains(target) &&
        (!profileMenuRef.current || !profileMenuRef.current.contains(target))
      ) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
    };
  }, []);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setIsSearching(true);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
    }
    searchTimerRef.current = window.setTimeout(() => {
      setIsSearching(false);
      searchTimerRef.current = null;
    }, 450);

    const params = new URLSearchParams();
    if (query.trim()) {
      params.set('q', query.trim());
    }
    if (selectedCategory && selectedCategory !== 'all') {
      params.set('category', selectedCategory);
    }
    const qs = params.toString();
    navigate(qs ? `/catalog?${qs}` : '/catalog');
  };

  const handleLogoClick = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    setProfileMenuOpen(false);
    setCategorySelectOpen(false);
    setMobileDrawerOpen(false);
    scrollHiddenRef.current = false;
    setScrollHidden(false);

    if (location.pathname === '/' && !location.search && !location.hash) {
      e.preventDefault();
      window.scrollTo({top: 0, behavior: shouldReduceMotion ? 'auto' : 'smooth'});
    }
  };

  return (
    <>
      <motion.header
        initial={shouldReduceMotion ? false : {y: -18, opacity: 0}}
        animate={{
          y: headerVisible ? '0%' : '-100%',
          opacity: headerVisible ? 1 : 0,
        }}
        transition={shouldReduceMotion ? {duration: 0} : {duration: 0.28, ease: EASE_SMOOTH}}
        onFocusCapture={() => {
          if (scrollHiddenRef.current) {
            scrollHiddenRef.current = false;
            setScrollHidden(false);
          }
        }}
        className={`sticky top-0 z-[var(--z-header)] border-b ${
          headerVisible ? 'pointer-events-auto' : 'pointer-events-none'
        } ${
          scrolled
            ? 'season-header-scrolled shadow-md shadow-slate-900/5 dark:shadow-black/30'
            : 'season-header'
        }`}
      >
        {/* Uneven Snow Caps on Header (top cornice + bottom ledge) */}
        {siteStyle === 'winter' && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-x-0 top-0 h-3 sm:h-3.5 overflow-hidden z-[1]"
            >
              <svg
                viewBox="0 0 1440 16"
                preserveAspectRatio="none"
                className="w-full h-full"
                fill="none"
              >
                <path
                  d="M0 0 L1440 0 L1440 7 C1390 13 1345 4 1285 9 C1225 14 1175 5 1110 8 C1045 12 990 15 920 8 C860 3 800 13 735 10 C675 7 625 4 560 11 C495 16 440 6 375 9 C310 13 255 5 190 10 C125 14 65 6 0 10 Z"
                  className="fill-white/95 dark:fill-sky-100/85"
                />
                <path
                  d="M0 10 C65 6 125 14 190 10 C255 5 310 13 375 9 C440 6 495 16 560 11 C625 4 675 7 735 10 C800 13 860 3 920 8 C990 15 1045 12 1110 8 C1175 5 1225 14 1285 9 C1345 4 1390 13 1440 7"
                  stroke="#7DD3FC"
                  strokeOpacity="0.65"
                  strokeWidth="1.4"
                />
              </svg>
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-x-0 bottom-0 h-2.5 overflow-hidden z-[1]"
            >
              <svg
                viewBox="0 0 1440 12"
                preserveAspectRatio="none"
                className="w-full h-full"
                fill="none"
              >
                <path
                  d="M0 12 L0 6 C55 2 115 9 180 5 C245 1 305 8 370 4 C435 1 495 9 565 5 C635 1 695 8 765 5 C835 2 895 9 965 4 C1035 0 1095 8 1165 5 C1235 2 1295 8 1365 4 C1400 2 1422 4 1440 6 L1440 12 Z"
                  className="fill-white/90 dark:fill-sky-200/30"
                />
                <path
                  d="M0 6 C55 2 115 9 180 5 C245 1 305 8 370 4 C435 1 495 9 565 5 C635 1 695 8 765 5 C835 2 895 9 965 4 C1035 0 1095 8 1165 5 C1235 2 1295 8 1365 4 C1400 2 1422 4 1440 6"
                  stroke="#BAE6FD"
                  strokeOpacity="0.8"
                  strokeWidth="1.1"
                />
              </svg>
            </div>
          </>
        )}

        {/* Unified Top Navbar with Integrated Search */}
        <div className="relative z-[2] max-w-[1280px] mx-auto px-2.5 sm:px-6 h-16 md:h-[68px] flex items-center justify-between gap-1.5 sm:gap-3 lg:gap-5">
          <div className="flex items-center gap-4 lg:gap-5 shrink-0">
            <Link
              to="/"
              onClick={handleLogoClick}
              aria-label="MyBazar, на главную"
              className="inline-flex rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0F172A] shrink-0"
            >
              <MyBazarLogo />
            </Link>

          <nav
            aria-label="Основная навигация"
            className="hidden md:flex items-center gap-4 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <NavLink
              to="/catalog"
              onMouseEnter={() => canHover && setNavHovered('catalog')}
              onMouseLeave={() => setNavHovered(null)}
              className={({isActive}) =>
                `relative whitespace-nowrap shrink-0 py-1.5 transition-colors ${
                  isActive
                    ? 'text-[var(--brand)] font-semibold'
                    : '[@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-white'
                }`
              }
            >
              {({isActive}) => (
                <>
                  <span>Товары</span>
                  {isActive && (
                    <motion.span
                      layoutId="header-nav-active-underline"
                      transition={SPRINGS.snappy}
                      className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[var(--brand)]"
                    />
                  )}
                  {!isActive && (
                    <motion.span
                      aria-hidden="true"
                      initial={false}
                      animate={{scaleX: navHovered === 'catalog' ? 1 : 0}}
                      transition={{duration: 0.2, ease: EASE_SMOOTH}}
                      style={{transformOrigin: 'center'}}
                      className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[var(--brand)]"
                    />
                  )}
                </>
              )}
            </NavLink>
          </nav>
        </div>

        {/* Integrated Search Bar (Desktop / Tablet Navbar) */}
        <motion.form
          onSubmit={handleSearch}
          role="search"
          aria-label="Поиск по каталогу MyBazar"
          animate={shouldReduceMotion ? undefined : {scale: searchFocused ? 1.01 : 1}}
          transition={SPRINGS.snappy}
          className={`hidden md:flex flex-1 min-w-0 max-w-xl items-center rounded-full border bg-slate-50/70 dark:bg-[#111827] p-1 pl-3.5 transition-all ${
            searchFocused
              ? 'bg-white dark:bg-[#111827] border-[var(--brand)] ring-4 ring-[var(--brand)]/15'
              : 'border-slate-300 dark:border-slate-700'
          }`}
        >
          <motion.span
            animate={shouldReduceMotion ? undefined : {x: searchFocused ? 2 : 0}}
            transition={SPRINGS.snappy}
            className={`shrink-0 mr-2 inline-flex items-center justify-center transition-colors ${
              searchFocused || isSearching
                ? 'text-[var(--brand)]'
                : 'text-slate-400'
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              {isSearching ? (
                <motion.span
                  key="spinner"
                  initial={{opacity: 0, scale: 0.7}}
                  animate={{opacity: 1, scale: 1}}
                  exit={{opacity: 0, scale: 0.7}}
                  transition={{duration: 0.15}}
                  className="inline-flex"
                >
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                </motion.span>
              ) : (
                <motion.span
                  key="loupe"
                  initial={{opacity: 0, scale: 0.8}}
                  animate={{opacity: 1, scale: 1}}
                  exit={{opacity: 0, scale: 0.8}}
                  transition={{duration: 0.15}}
                  className="inline-flex"
                >
                  <Search className="w-4 h-4" aria-hidden="true" />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.span>

          <div className="relative flex-1 min-w-0">
            <input
              type="search"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => {
                setSearchFocused(false);
                lastScrollYRef.current = Math.max(0, window.scrollY || 0);
              }}
              onChange={(e) => setQuery(e.target.value)}
              placeholder=""
              aria-label="Поисковый запрос"
              className="w-full min-w-0 bg-transparent py-1 text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
            />
            {query.length === 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 right-2 flex items-center overflow-hidden"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={hintIndex}
                    initial={shouldReduceMotion ? {opacity: 0} : {y: 12, opacity: 0}}
                    animate={{y: 0, opacity: 1}}
                    exit={shouldReduceMotion ? {opacity: 0} : {y: -12, opacity: 0}}
                    transition={{duration: 0.24, ease: EASE_SMOOTH}}
                    className="text-sm text-slate-400 dark:text-slate-500 truncate block w-full"
                  >
                    {SEARCH_HINTS[hintIndex]}
                  </motion.span>
                </AnimatePresence>
              </div>
            )}
          </div>

          <div className="hidden xl:flex items-center border-l border-slate-200 dark:border-slate-700 pl-2 pr-1 shrink-0">
            <CustomSelect
              value={selectedCategory}
              onChange={setSelectedCategory}
              onOpenChange={setCategorySelectOpen}
              ariaLabel="Выбор категории"
              variant="inline"
              align="right"
              options={[
                {value: 'all', label: 'Все категории'},
                ...categories.map((cat) => ({
                  value: cat.slug || cat.id,
                  label: cat.name,
                })),
              ]}
            />
          </div>

          <motion.button
            type="submit"
            whileHover={canHover ? {scale: 1.03} : undefined}
            whileTap={tapScale}
            transition={SPRINGS.snappy}
            className="rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-xs lg:text-sm px-4 lg:px-5 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Найти
          </motion.button>
        </motion.form>

        <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
          {/* Registration / Profile */}
          {!user ? (
            <motion.button
              type="button"
              disabled={authBusy}
              onClick={() => openAuthModal('register')}
              whileHover={hoverButton(canHover)}
              whileTap={tapScale}
              transition={SPRINGS.snappy}
              className="inline-flex items-center gap-1 sm:gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 px-2 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <UserPlus className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
              <span className="xl:hidden">Войти</span>
              <span className="hidden xl:inline">Регистрация / Войти</span>
            </motion.button>
          ) : (
            <div
              ref={profileWrapperRef}
              className="relative"
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') openProfileMenu();
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse') scheduleCloseProfileMenu();
              }}
            >
              <motion.button
                type="button"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                whileHover={hoverButton(canHover)}
                whileTap={tapScale}
                transition={SPRINGS.snappy}
                className="inline-flex items-center gap-1 sm:gap-1.5 rounded-full [@media(hover:hover)]:hover:bg-slate-100 dark:[@media(hover:hover)]:hover:bg-slate-800 px-1.5 sm:px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
              >
                <motion.span
                  key={user.uid}
                  initial={shouldReduceMotion ? false : {scale: 0.6, opacity: 0}}
                  animate={{scale: 1, opacity: 1}}
                  transition={SPRINGS.bouncy}
                  className="inline-flex shrink-0"
                >
                  <User className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" aria-hidden="true" />
                </motion.span>
                <span className="hidden xl:inline">Ваш профиль</span>
                <span className="hidden min-[380px]:inline xl:hidden">Профиль</span>
                <AnimatePresence>
                  {favoritesCount > 0 && (
                    <motion.span
                      key={favoritesCount}
                      initial={shouldReduceMotion ? {opacity: 0} : {scale: 0.55, y: -3, opacity: 0}}
                      animate={shouldReduceMotion ? {opacity: 1} : {scale: 1, y: 0, opacity: 1}}
                      exit={{scale: 0.6, opacity: 0}}
                      transition={
                        shouldReduceMotion
                          ? {duration: 0.15}
                          : {type: 'spring', stiffness: 520, damping: 14}
                      }
                      aria-label={`Избранных товаров: ${favoritesCount}`}
                      title={`Избранное: ${favoritesCount}`}
                      className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold tabular-nums leading-none"
                    >
                      {favoritesCount > 99 ? '99+' : favoritesCount}
                    </motion.span>
                  )}
                </AnimatePresence>
                <motion.span
                  animate={{rotate: profileMenuOpen ? 180 : 0}}
                  transition={SPRINGS.snappy}
                  className="inline-flex"
                >
                  <ChevronDown
                    className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0"
                    aria-hidden="true"
                  />
                </motion.span>
              </motion.button>

              <OverlayPortal>
                <AnimatePresence>
                  {profileMenuOpen && (
                    <motion.div
                      ref={profileMenuRef}
                      variants={dropdownScaleIn}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      onPointerEnter={(e) => {
                        if (e.pointerType === 'mouse') openProfileMenu();
                      }}
                      onPointerLeave={(e) => {
                        if (e.pointerType === 'mouse') scheduleCloseProfileMenu();
                      }}
                      style={{
                        position: 'fixed',
                        top: profileMenuCoords?.top ?? 64,
                        right: profileMenuCoords?.right ?? 8,
                        transformOrigin: 'top right',
                      }}
                      className="z-[var(--z-popover)] pt-2"
                    >
                      <div
                        role="menu"
                        aria-label="Меню профиля"
                        style={{
                          width: profileMenuCoords?.maxWidth ?? 272,
                          maxHeight: profileMenuCoords?.maxHeight,
                        }}
                        className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-xl overflow-y-auto overscroll-contain"
                      >
                      {/* MyBazar Profile Header with Hover Ring Avatar */}
                      <div className="px-4 py-4 bg-gradient-to-r from-[var(--brand-soft)] to-white dark:to-[#111827] border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
                        <motion.div
                          whileHover={canHover ? {scale: 1.05} : undefined}
                          transition={SPRINGS.snappy}
                          className="rounded-full ring-2 ring-[var(--brand)]/20 [@media(hover:hover)]:hover:ring-4 [@media(hover:hover)]:hover:ring-[var(--brand)]/40 transition-shadow shrink-0"
                        >
                          {user.photoURL ? (
                            <img
                              src={user.photoURL}
                              alt={user.displayName || 'Профиль'}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-full object-cover"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-white dark:bg-slate-800 flex items-center justify-center text-[var(--brand)]">
                              <User className="w-5 h-5" aria-hidden="true" />
                            </div>
                          )}
                        </motion.div>
                        <div className="min-w-0">
                          <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                            {user.displayName || 'Пользователь'}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {isOwner ? 'Владелец · ' : isAdmin ? 'Админ · ' : ''}
                            {user.email}
                          </p>
                        </div>
                      </div>

                      {/* Essential Profile Section */}
                      <div className="px-3 pt-3 pb-2">
                        <p className="px-2 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-1">
                          Ваш профиль
                        </p>
                        <motion.div
                          variants={stagger(0.03)}
                          initial="hidden"
                          animate="visible"
                          className="flex flex-col text-sm text-slate-800 dark:text-slate-200"
                        >
                          <motion.div
                            variants={staggerListItem}
                            whileHover={hoverSlideRight(canHover, 4)}
                            whileTap={tapScale}
                            transition={SPRINGS.snappy}
                          >
                            <Link
                              to="/my-listings"
                              role="menuitem"
                              onClick={() => setProfileMenuOpen(false)}
                              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors"
                            >
                              <ShoppingBag className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                              <span>Объявления</span>
                            </Link>
                          </motion.div>
                          <motion.div
                            variants={staggerListItem}
                            whileHover={hoverSlideRight(canHover, 4)}
                            whileTap={tapScale}
                            transition={SPRINGS.snappy}
                          >
                            <Link
                              to="/chat"
                              role="menuitem"
                              onClick={() => setProfileMenuOpen(false)}
                              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors"
                            >
                              <MessageCircle className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                              <span>Чат</span>
                            </Link>
                          </motion.div>
                          <motion.div
                            variants={staggerListItem}
                            whileHover={hoverSlideRight(canHover, 4)}
                            whileTap={tapScale}
                            transition={SPRINGS.snappy}
                          >
                            <Link
                              to="/checkout"
                              role="menuitem"
                              onClick={() => setProfileMenuOpen(false)}
                              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors"
                            >
                              <CreditCard className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                              <span>Платежи и заказы</span>
                            </Link>
                          </motion.div>
                          {isAdmin && (
                            <motion.div
                              variants={staggerListItem}
                              whileHover={hoverSlideRight(canHover, 4)}
                              whileTap={tapScale}
                              transition={SPRINGS.snappy}
                            >
                              <Link
                                to="/admin"
                                role="menuitem"
                                onClick={() => setProfileMenuOpen(false)}
                                className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors"
                              >
                                <Shield className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                                <span>Админ-панель</span>
                              </Link>
                            </motion.div>
                          )}
                        </motion.div>
                      </div>

                      {/* Favorites Section */}
                      <div className="px-3 pt-1 pb-2 border-t border-slate-100 dark:border-slate-800">
                        <p className="px-2 pt-2 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-1">
                          Избранные:
                        </p>
                        <motion.div
                          variants={stagger(0.03, 0.08)}
                          initial="hidden"
                          animate="visible"
                          className="flex flex-col text-sm text-slate-800 dark:text-slate-200"
                        >
                          <motion.div
                            variants={staggerListItem}
                            whileHover={hoverSlideRight(canHover, 4)}
                            whileTap={tapScale}
                            transition={SPRINGS.snappy}
                          >
                            <Link
                              to="/favorites"
                              role="menuitem"
                              onClick={() => setProfileMenuOpen(false)}
                              className="flex items-center justify-between rounded-xl px-2.5 py-2 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors"
                            >
                              <span className="inline-flex items-center gap-2.5">
                                <Heart className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                                <span>Объявления</span>
                              </span>
                              <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-2 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-[var(--brand)] tabular-nums">
                                {favoritesCount}
                              </span>
                            </Link>
                          </motion.div>
                          <motion.div
                            variants={staggerListItem}
                            whileHover={hoverSlideRight(canHover, 4)}
                            whileTap={tapScale}
                            transition={SPRINGS.snappy}
                          >
                            <Link
                              to="/catalog"
                              role="menuitem"
                              onClick={() => setProfileMenuOpen(false)}
                              className="flex items-center justify-between rounded-xl px-2.5 py-2 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors"
                            >
                              <span className="inline-flex items-center gap-2.5">
                                <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                <span>Поиски</span>
                              </span>
                              <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-2 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                                {categories.length}
                              </span>
                            </Link>
                          </motion.div>
                        </motion.div>
                      </div>

                      {/* Day / Night Mode Switch with layoutId */}
                      <div className="px-3 py-2.5 border-t border-slate-100 dark:border-slate-800">
                        <p className="px-2 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-1.5">
                          Режим экрана
                        </p>
                        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1">
                          <motion.button
                            type="button"
                            role="menuitemradio"
                            aria-checked={colorMode === 'light'}
                            onClick={() => setColorMode('light')}
                            whileTap={tapScale}
                            className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                              colorMode === 'light'
                                ? 'text-slate-900'
                                : 'text-slate-600 dark:text-slate-400 [@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-slate-200'
                            }`}
                          >
                            {colorMode === 'light' && (
                              <motion.span
                                layoutId="header-color-mode-pill"
                                transition={SPRINGS.snappy}
                                className="absolute inset-0 rounded-lg bg-white shadow-xs"
                              />
                            )}
                            <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0 relative z-10" aria-hidden="true" />
                            <span className="relative z-10">Дневной</span>
                          </motion.button>
                          <motion.button
                            type="button"
                            role="menuitemradio"
                            aria-checked={colorMode === 'dark'}
                            onClick={() => setColorMode('dark')}
                            whileTap={tapScale}
                            className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                              colorMode === 'dark'
                                ? 'text-white'
                                : 'text-slate-600 dark:text-slate-400 [@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-slate-200'
                            }`}
                          >
                            {colorMode === 'dark' && (
                              <motion.span
                                layoutId="header-color-mode-pill"
                                transition={SPRINGS.snappy}
                                className="absolute inset-0 rounded-lg bg-slate-900 shadow-xs"
                              />
                            )}
                            <Moon className="w-3.5 h-3.5 text-sky-400 shrink-0 relative z-10" aria-hidden="true" />
                            <span className="relative z-10">Ночной</span>
                          </motion.button>
                        </div>
                      </div>

                      {/* Sign Out */}
                      <div className="border-t border-slate-100 dark:border-slate-800 px-3 py-2">
                        <motion.button
                          type="button"
                          role="menuitem"
                          whileHover={hoverSlideRight(canHover, 4)}
                          whileTap={tapScale}
                          onClick={() => {
                            setProfileMenuOpen(false);
                            void signOutUser();
                          }}
                          className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-slate-700 dark:text-slate-300 [@media(hover:hover)]:hover:bg-red-50 dark:[@media(hover:hover)]:hover:bg-red-950/50 [@media(hover:hover)]:hover:text-red-600 dark:[@media(hover:hover)]:hover:text-red-400 transition-colors cursor-pointer"
                        >
                          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Выйти</span>
                        </motion.button>
                      </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </OverlayPortal>
            </div>
          )}

          {/* Cart Button with Wobble (#16) & Bounce Counter (#17) & Fly Target (#43) & Tooltip (#128) */}
          <MotionTooltip content="Открыть корзину" position="bottom">
            <motion.div
              whileHover={hoverButton(canHover)}
              whileTap={tapScale}
              transition={SPRINGS.snappy}
              className="shrink-0"
            >
              <Link
                to="/cart"
                data-cart-target="true"
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 [@media(hover:hover)]:hover:bg-slate-200/80 dark:[@media(hover:hover)]:hover:bg-slate-700 px-2 sm:px-2.5 lg:px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <motion.span
                  key={`cart-wobble-${cartPulseTick}`}
                  initial={false}
                  animate={
                    cartPulseTick > 0 && !shouldReduceMotion
                      ? {rotate: [0, -14, 12, -8, 4, 0], scale: [1, 1.15, 1]}
                      : undefined
                  }
                  transition={{duration: 0.42, ease: 'easeOut'}}
                  className="inline-flex"
                >
                  <ShoppingBag className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                </motion.span>
                <span className="hidden lg:inline">Корзина</span>
                <span className="relative inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-[var(--brand)] text-white text-xs font-bold tabular-nums overflow-hidden">
                  <AnimatePresence mode="popLayout" initial={false} custom={countDir}>
                    <motion.span
                      key={countSeq}
                      custom={countDir}
                      variants={{
                        enter: (dir: 1 | -1) =>
                          shouldReduceMotion
                            ? {opacity: 0}
                            : {y: dir > 0 ? 8 : -8, scale: 0.85, opacity: 0},
                        center: {y: 0, scale: 1, opacity: 1},
                        exit: (dir: 1 | -1) =>
                          shouldReduceMotion
                            ? {opacity: 0}
                            : {y: dir > 0 ? -8 : 8, scale: 0.85, opacity: 0},
                      }}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={
                        shouldReduceMotion ? {duration: 0} : {duration: 0.18, ease: EASE_SMOOTH}
                      }
                      className="inline-block leading-none"
                    >
                      {totalCount}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </Link>
            </motion.div>
          </MotionTooltip>

          {/* Direct Header Action: Подать объявление with 90-deg rotating Plus (#15) & Tooltip (#128) */}
          <MotionTooltip content="Разместить товар" position="bottom">
            <motion.div
              whileHover={hoverButton(canHover)}
              whileTap={tapScale}
              transition={SPRINGS.snappy}
              onHoverStart={() => canHover && setSellHovered(true)}
              onHoverEnd={() => setSellHovered(false)}
              className="shrink-0"
            >
              <Link
                to="/sell"
                aria-label="Подать объявление"
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-xs sm:text-sm px-2 py-1.5 min-[360px]:px-2.5 sm:px-3 lg:px-4 min-[360px]:py-2 transition-colors whitespace-nowrap shrink-0"
              >
                <motion.span
                  animate={shouldReduceMotion ? undefined : {rotate: sellHovered ? 90 : 0}}
                  transition={SPRINGS.snappy}
                  className="inline-flex shrink-0"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                </motion.span>
                <span className="hidden min-[380px]:inline lg:hidden">Подать</span>
                <span className="hidden lg:inline">Подать объявление</span>
              </Link>
            </motion.div>
          </MotionTooltip>

          {/* Mobile Burger Button (#21 morph to X) */}
          <motion.button
            type="button"
            onClick={() => setMobileDrawerOpen((prev) => !prev)}
            aria-label={mobileDrawerOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={mobileDrawerOpen}
            whileTap={tapScale}
            className="md:hidden w-8 h-8 min-[360px]:w-9 min-[360px]:h-9 rounded-full flex flex-col items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 shrink-0 cursor-pointer"
          >
            <motion.span
              animate={mobileDrawerOpen ? {rotate: 45, y: 7} : {rotate: 0, y: 0}}
              transition={SPRINGS.snappy}
              className="w-4 h-0.5 rounded-full bg-current block"
            />
            <motion.span
              animate={mobileDrawerOpen ? {opacity: 0, scaleX: 0} : {opacity: 1, scaleX: 1}}
              transition={{duration: 0.15}}
              className="w-4 h-0.5 rounded-full bg-current block"
            />
            <motion.span
              animate={mobileDrawerOpen ? {rotate: -45, y: -7} : {rotate: 0, y: 0}}
              transition={SPRINGS.snappy}
              className="w-4 h-0.5 rounded-full bg-current block"
            />
          </motion.button>
        </div>
      </div>

      {/* Mobile-only Compact Search Bar */}
      <div className="relative z-[2] md:hidden max-w-[1280px] mx-auto px-3 pb-3 pt-0.5">
        <motion.form
          onSubmit={handleSearch}
          role="search"
          aria-label="Поиск по каталогу MyBazar"
          animate={shouldReduceMotion ? undefined : {scale: searchFocused ? 1.01 : 1}}
          transition={SPRINGS.snappy}
          className={`flex items-center gap-1 rounded-full border bg-slate-50/70 dark:bg-[#111827] p-1 pl-3 transition-all ${
            searchFocused
              ? 'bg-white dark:bg-[#111827] border-[var(--brand)] ring-4 ring-[var(--brand)]/15'
              : 'border-slate-300 dark:border-slate-700'
          }`}
        >
          <motion.span
            animate={shouldReduceMotion ? undefined : {x: searchFocused ? 2 : 0}}
            transition={SPRINGS.snappy}
            className={`shrink-0 mr-1 inline-flex transition-colors ${
              searchFocused || isSearching ? 'text-[var(--brand)]' : 'text-slate-400'
            }`}
          >
            {isSearching ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="w-4 h-4" aria-hidden="true" />
            )}
          </motion.span>
          <div className="relative flex-1 min-w-0">
            <input
              type="search"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => {
                setSearchFocused(false);
                lastScrollYRef.current = Math.max(0, window.scrollY || 0);
              }}
              onChange={(e) => setQuery(e.target.value)}
              placeholder=""
              aria-label="Поисковый запрос"
              className="w-full min-w-0 bg-transparent py-1.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
            />
            {query.length === 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 right-1 flex items-center overflow-hidden"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={`m-${hintIndex}`}
                    initial={shouldReduceMotion ? {opacity: 0} : {y: 12, opacity: 0}}
                    animate={{y: 0, opacity: 1}}
                    exit={shouldReduceMotion ? {opacity: 0} : {y: -12, opacity: 0}}
                    transition={{duration: 0.24, ease: EASE_SMOOTH}}
                    className="text-sm text-slate-400 dark:text-slate-500 truncate block w-full"
                  >
                    {SEARCH_HINTS[hintIndex]}
                  </motion.span>
                </AnimatePresence>
              </div>
            )}
          </div>
          <motion.button
            type="submit"
            whileTap={tapScale}
            transition={SPRINGS.snappy}
            className="rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-xs px-4 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Найти
          </motion.button>
        </motion.form>
      </div>

        {/* Winter Festive Garland: Curved Edge-to-Edge Wire & Large Multi-Colored Bulbs with Sockets */}
        <AnimatePresence>
          {siteStyle === 'winter' && (
            <motion.div
              aria-hidden="true"
              initial={{opacity: 0}}
              animate={{opacity: 1}}
              exit={{opacity: 0}}
              transition={{duration: 0.45}}
              className="pointer-events-none select-none absolute left-0 right-0 top-full overflow-visible"
            >
              {/* Curved Wire + Exact-Attached Glowing Bulbs */}
              <div className="relative w-full h-[48px]">
                <svg
                  viewBox="0 0 1440 48"
                  preserveAspectRatio="none"
                  className="w-full h-[48px] block"
                  fill="none"
                >
                  <path
                    d="M0 1 Q120 27 240 1 Q360 27 480 1 Q600 27 720 1 Q840 27 960 1 Q1080 27 1200 1 Q1320 27 1440 1"
                    stroke="#0F172A"
                    strokeOpacity="0.85"
                    strokeWidth="2.6"
                  />
                  <path
                    d="M0 1.9 Q120 27.9 240 1.9 Q360 27.9 480 1.9 Q600 27.9 720 1.9 Q840 27.9 960 1.9 Q1080 27.9 1200 1.9 Q1320 27.9 1440 1.9"
                    stroke="#14532D"
                    strokeOpacity="0.65"
                    strokeWidth="1.4"
                  />
                </svg>

                {GARLAND_BULBS.map((bulb) => (
                  <div
                    key={bulb.idx}
                    style={{
                      left: `${bulb.leftPct}%`,
                      top: `${bulb.topPx - 2}px`,
                    }}
                    className={`absolute -translate-x-1/2 ${
                      bulb.posIdx === 1 ? 'hidden sm:block' : ''
                    }`}
                  >
                    <svg
                      width="28"
                      height="42"
                      viewBox="0 0 28 42"
                      fill="none"
                      className={`w-[22px] h-[34px] sm:w-[28px] sm:h-[42px] overflow-visible ${
                        shouldReduceMotion ? 'opacity-90' : 'winter-garland-bulb'
                      }`}
                      style={{
                        animationDuration: bulb.duration,
                        animationDelay: bulb.delay,
                        filter: `drop-shadow(0 4px 8px ${bulb.palette.glow})`,
                      }}
                    >
                      <defs>
                        <radialGradient id={`gbulb-halo-${bulb.idx}`} cx="50%" cy="56%" r="50%">
                          <stop offset="0%" stopColor={bulb.palette.core} stopOpacity="0.85" />
                          <stop offset="45%" stopColor={bulb.palette.glass} stopOpacity="0.42" />
                          <stop offset="100%" stopColor={bulb.palette.glass} stopOpacity="0" />
                        </radialGradient>
                        <radialGradient id={`gbulb-glass-${bulb.idx}`} cx="38%" cy="34%" r="68%">
                          <stop offset="0%" stopColor="#FFFFFF" />
                          <stop offset="28%" stopColor={bulb.palette.core} />
                          <stop offset="85%" stopColor={bulb.palette.glass} />
                          <stop offset="100%" stopColor={bulb.palette.glass} />
                        </radialGradient>
                      </defs>

                      {/* Outer radial light halo */}
                      <circle cx="14" cy="24" r="15" fill={`url(#gbulb-halo-${bulb.idx})`} />

                      {/* Ribbed socket & brass collar attached directly to wire */}
                      <rect x="12" y="0" width="4" height="3.5" rx="1.2" fill="#0F172A" />
                      <rect x="9.5" y="3" width="9" height="6.5" rx="1.8" fill="#1E293B" />
                      <line x1="10.2" y1="5.3" x2="17.8" y2="5.3" stroke="#475569" strokeWidth="1" />
                      <rect x="9.8" y="8.8" width="8.4" height="2.4" rx="0.8" fill="#D97706" />

                      {/* Large teardrop glass bulb */}
                      <path
                        d="M14 11 C19 11 21.5 16.5 21.5 21.2 C21.5 26.5 18 30.8 14 30.8 C10 30.8 6.5 26.5 6.5 21.2 C6.5 16.5 9 11 14 11 Z"
                        fill={`url(#gbulb-glass-${bulb.idx})`}
                      />
                      {/* Specular glass reflection */}
                      <path
                        d="M10.5 16.2 C9.4 18.2 9.4 21 10.4 23.2"
                        stroke="#FFFFFF"
                        strokeOpacity="0.82"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.header>

      {/* Mobile Slide-Out Menu Drawer (#22 & #23) */}
      <OverlayPortal>
        <AnimatePresence>
          {mobileDrawerOpen && (
            <div key="mobile-drawer-portal" className="contents md:hidden">
              <motion.div
                variants={fadeIn}
                initial="hidden"
                animate="visible"
                exit="exit"
                onClick={() => setMobileDrawerOpen(false)}
                className="fixed inset-0 z-[var(--z-backdrop)] md:hidden bg-slate-900/45 dark:bg-black/65 backdrop-blur-xs touch-none"
              />
              <motion.nav
                aria-label="Мобильное меню"
                initial={shouldReduceMotion ? {opacity: 0} : {x: '100%'}}
                animate={shouldReduceMotion ? {opacity: 1} : {x: 0}}
                exit={shouldReduceMotion ? {opacity: 0} : {x: '100%'}}
                transition={{duration: 0.26, ease: EASE_SMOOTH}}
                className="fixed inset-y-0 right-0 z-[var(--z-overlay)] md:hidden w-72 max-w-[85vw] h-[100dvh] max-h-[100dvh] bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
              >
                <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <Link
                    to="/"
                    onClick={handleLogoClick}
                    aria-label="MyBazar, на главную"
                    className="inline-flex rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111827]"
                  >
                    <MyBazarLogo />
                  </Link>
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(false)}
                    aria-label="Закрыть меню"
                    className="p-2 -mr-2 rounded-full text-slate-500 dark:text-slate-400 active:bg-slate-100 dark:active:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
                  <motion.div
                    variants={stagger(0.04, 0.06)}
                    initial="hidden"
                    animate="visible"
                    className="flex flex-col gap-1 text-sm font-semibold text-slate-800 dark:text-slate-100"
                  >
                    {[
                      {to: '/', label: 'Главная', icon: Home},
                      {to: '/catalog', label: 'Товары', icon: LayoutGrid},
                      {to: '/favorites', label: 'Избранное', icon: Heart, badge: favoritesCount},
                      {to: '/chat', label: 'Чат', icon: MessageCircle},
                      {to: '/cart', label: 'Корзина', icon: ShoppingBag, badge: totalCount},
                      {to: '/sell', label: 'Подать объявление', icon: Plus},
                      {to: '/about', label: 'О магазине', icon: Info},
                    ].map((item) => {
                      const Icon = item.icon;
                      return (
                        <motion.div
                          key={item.to}
                          variants={staggerListItem}
                          whileTap={tapScale}
                        >
                          <Link
                            to={item.to}
                            onClick={() => setMobileDrawerOpen(false)}
                            className="flex items-center justify-between rounded-xl px-3 py-2.5 active:bg-[var(--brand-soft)] active:text-[var(--brand)] transition-colors"
                          >
                            <span className="inline-flex items-center gap-3">
                              <Icon className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                              <span>{item.label}</span>
                            </span>
                            {typeof item.badge === 'number' && item.badge > 0 && (
                              <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] text-xs font-bold flex items-center justify-center tabular-nums">
                                {item.badge}
                              </span>
                            )}
                          </Link>
                        </motion.div>
                      );
                    })}
                  </motion.div>
                </div>

                <div className="shrink-0 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                    <button
                      type="button"
                      onClick={() => setColorMode('light')}
                      className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                        colorMode === 'light'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5 text-amber-500" />
                      <span>Дневной</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setColorMode('dark')}
                      className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                        colorMode === 'dark'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5 text-sky-400" />
                      <span>Ночной</span>
                    </button>
                  </div>
                </div>
              </motion.nav>
            </div>
          )}
        </AnimatePresence>
      </OverlayPortal>

      {/* Spring Cart Toast Notification with Bottom Timer Bar (#62) */}
      <OverlayPortal>
        <AnimatePresence>
          {lastAddedTitle && (
            <motion.div
              key={lastAddedTitle}
              role="status"
              aria-live="polite"
              initial={shouldReduceMotion ? {opacity: 0} : {opacity: 0, x: 44, y: -12, scale: 0.95}}
              animate={{opacity: 1, x: 0, y: 0, scale: 1}}
              exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, x: 32, scale: 0.94}}
              transition={SPRINGS.snappy}
              className="fixed top-[var(--toast-top,5rem)] right-4 z-[var(--z-toast)] max-w-xs w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-4 py-3 shadow-xl overflow-hidden transition-[top] duration-300 ease-out"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--brand)]">Добавлено в корзину</p>
                  <p className="text-sm text-slate-800 dark:text-slate-100 truncate">
                    {lastAddedTitle}
                  </p>
                </div>
                <Link
                  to="/cart"
                  onClick={dismissAddedToast}
                  className="rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                >
                  Открыть
                </Link>
              </div>
              <motion.div
                initial={{scaleX: 1}}
                animate={{scaleX: 0}}
                transition={{duration: 2.8, ease: 'linear'}}
                style={{transformOrigin: 'left'}}
                className="absolute bottom-0 inset-x-0 h-[3px] bg-[var(--brand)]"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </OverlayPortal>
      {/* Welcome Toast after Auth (#78) */}
      <OverlayPortal>
        <AnimatePresence>
          {welcomeName && (
            <motion.div
              key={`welcome-${welcomeName}`}
              role="status"
              aria-live="polite"
              onClick={dismissWelcome}
              initial={shouldReduceMotion ? {opacity: 0} : {opacity: 0, x: 44, y: -12, scale: 0.95}}
              animate={{opacity: 1, x: 0, y: 0, scale: 1}}
              exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, x: 32, scale: 0.94}}
              transition={SPRINGS.snappy}
              className={`fixed right-4 z-[var(--z-toast)] max-w-xs w-[calc(100vw-2rem)] rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-[#111827] px-4 py-3 shadow-xl overflow-hidden cursor-pointer transition-[top] duration-300 ease-out ${
                lastAddedTitle
                  ? 'top-[var(--welcome-toast-top,9.5rem)]'
                  : 'top-[var(--toast-top,5rem)]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    Добро пожаловать
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    Здравствуйте, {welcomeName}!
                  </p>
                </div>
              </div>
              <motion.div
                initial={{scaleX: 1}}
                animate={{scaleX: 0}}
                transition={{duration: 3.2, ease: 'linear'}}
                style={{transformOrigin: 'left'}}
                className="absolute bottom-0 inset-x-0 h-[3px] bg-emerald-500"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </OverlayPortal>
    </>
  );
}
