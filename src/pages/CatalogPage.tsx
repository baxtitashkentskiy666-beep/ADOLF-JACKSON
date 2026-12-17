import {collection, getDocs, limit, query, where} from 'firebase/firestore';
import {Check, RefreshCw, SlidersHorizontal, X} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {useSearchParams} from 'react-router-dom';
import {CustomSelect} from '../components/CustomSelect';
import {EmptyState} from '../components/EmptyState';
import {
  MotionButton,
  ReadingProgressBar,
  ShimmerBlock,
  SlidingValue,
} from '../components/MotionPrimitives';
import {OverlayPortal} from '../components/OverlayPortal';
import {ProductCard} from '../components/ProductCard';
import {ProductCardSkeleton} from '../components/Skeletons';
import {useCatalog} from '../context/CatalogContext';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {
  EASE_SMOOTH,
  SPRINGS,
  chipScaleIn,
  fadeIn,
  hoverChip,
  stagger,
  staggerItem,
  tapScale,
  useCanHover,
} from '../lib/motion';
import {useEscapeKey, useScrollLock} from '../lib/useOverlayLock';
import type {Product, ProductSortOption} from '../types/marketplace';
import {formatUzs, pluralizeProducts} from '../utils/format';
import {isProductExpired, mapFirestoreProduct} from '../utils/firestoreProducts';

const PAGE_SIZE = 12;
const HIGHLIGHT_LISTING_KEY = 'mybazar_highlighted_listing_id';

export function CatalogPage() {
  const {categories, categoriesLoading} = useCatalog();
  const [searchParams, setSearchParams] = useSearchParams();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();

  const q = searchParams.get('q') ?? '';
  const category = searchParams.get('category') ?? 'all';
  const sort = (searchParams.get('sort') as ProductSortOption) || 'newest';
  const minPriceParam = searchParams.get('minPrice') ?? '';
  const maxPriceParam = searchParams.get('maxPrice') ?? '';
  const inStockParam = searchParams.get('inStock') === 'true';

  const [minPriceInput, setMinPriceInput] = useState(minPriceParam);
  const [maxPriceInput, setMaxPriceInput] = useState(maxPriceParam);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const val = window.sessionStorage.getItem(HIGHLIGHT_LISTING_KEY);
      if (val) window.sessionStorage.removeItem(HIGHLIGHT_LISTING_KEY);
      return val;
    } catch {
      return null;
    }
  });

  useScrollLock(mobileFiltersOpen);
  useEscapeKey(mobileFiltersOpen, () => setMobileFiltersOpen(false));

  useEffect(() => {
    if (!highlightedId) return;
    const timer = window.setTimeout(() => setHighlightedId(null), 1300);
    return () => window.clearTimeout(timer);
  }, [highlightedId]);

  useEffect(() => {
    setMinPriceInput(minPriceParam);
    setMaxPriceInput(maxPriceParam);
  }, [minPriceParam, maxPriceParam]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [q, category, minPriceParam, maxPriceParam, inStockParam, sort]);

  const fetchCatalog = useCallback(async (manualRefresh = false) => {
    if (manualRefresh) {
      setIsRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    const path = 'products';
    const startedAt = Date.now();
    try {
      const firestoreQuery = query(
        collection(db, path),
        where('is_active', '==', true),
        limit(100),
      );
      const snap = await getDocs(firestoreQuery);
      const loaded = snap.docs
        .map((docSnap) => mapFirestoreProduct(docSnap.id, docSnap.data()))
        .filter(
          (item) =>
            item.is_active !== false &&
            item.status !== 'unpublished' &&
            !isProductExpired(item),
        );
      if (manualRefresh) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < 360) {
          await new Promise((resolve) => setTimeout(resolve, 360 - elapsed));
        }
      }
      setAllProducts(loaded);
      setRefreshTick((prev) => prev + 1);
    } catch (err) {
      setError('Не удалось загрузить товары');
      setAllProducts([]);
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Error surfaced gracefully via error state
      }
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchCatalog(false);
  }, [fetchCatalog]);

  const products = useMemo(() => {
    let items = [...allProducts];

    if (category && category !== 'all') {
      const target = category.trim().toLowerCase();
      const matchedCat = categories.find(
        (c) => c.id.toLowerCase() === target || c.slug.toLowerCase() === target,
      );
      items = items.filter((p) => {
        const pid = p.categoryId.toLowerCase();
        if (matchedCat) {
          return (
            pid === matchedCat.id.toLowerCase() || pid === matchedCat.slug.toLowerCase()
          );
        }
        return pid === target;
      });
    }

    if (q.trim().length > 0) {
      const needle = q.trim().toLowerCase();
      items = items.filter(
        (p) =>
          p.title.toLowerCase().includes(needle) ||
          p.description.toLowerCase().includes(needle) ||
          p.categoryName.toLowerCase().includes(needle) ||
          p.sellerName.toLowerCase().includes(needle),
      );
    }

    const minVal = minPriceParam ? Number(minPriceParam) : undefined;
    if (minVal !== undefined && Number.isFinite(minVal) && minVal >= 0) {
      items = items.filter((p) => p.price >= minVal);
    }

    const maxVal = maxPriceParam ? Number(maxPriceParam) : undefined;
    if (maxVal !== undefined && Number.isFinite(maxVal) && maxVal >= 0) {
      items = items.filter((p) => p.price <= maxVal);
    }

    if (inStockParam) {
      items = items.filter((p) => p.stock > 0);
    }

    switch (sort) {
      case 'price_asc':
        items.sort((a, b) => a.price - b.price);
        break;
      case 'price_desc':
        items.sort((a, b) => b.price - a.price);
        break;
      case 'popular':
        items.sort((a, b) => (b.sellerRating ?? 0) - (a.sellerRating ?? 0));
        break;
      case 'newest':
      default:
        items.sort((a, b) => {
          const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
          const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
          return tB - tA;
        });
        break;
    }

    return items;
  }, [allProducts, categories, category, q, minPriceParam, maxPriceParam, inStockParam, sort]);

  const visibleProducts = useMemo(
    () => products.slice(0, visibleLimit),
    [products, visibleLimit],
  );
  const hasMore = products.length > visibleLimit;

  const updateParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setSearchParams(next);
  };

  const applyPriceFilter = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams(searchParams);
    if (minPriceInput.trim()) next.set('minPrice', minPriceInput.trim());
    else next.delete('minPrice');
    if (maxPriceInput.trim()) next.set('maxPrice', maxPriceInput.trim());
    else next.delete('maxPrice');
    setSearchParams(next);
    setMobileFiltersOpen(false);
  };

  const resetFilters = () => {
    setMinPriceInput('');
    setMaxPriceInput('');
    setSearchParams({});
    setMobileFiltersOpen(false);
  };

  const hasActiveFilters = Boolean(
    q || (category && category !== 'all') || minPriceParam || maxPriceParam || inStockParam,
  );

  const activeCategoryName =
    category && category !== 'all'
      ? categories.find((c) => c.slug === category || c.id === category)?.name ?? category
      : 'Все товары';

  const activeChips = useMemo(() => {
    const chips: Array<{key: string; label: string; onRemove: () => void}> = [];
    if (q.trim()) {
      chips.push({
        key: `q-${q}`,
        label: `Поиск: ${q}`,
        onRemove: () => updateParam('q', null),
      });
    }
    if (category && category !== 'all') {
      chips.push({
        key: `cat-${category}`,
        label: activeCategoryName,
        onRemove: () => updateParam('category', null),
      });
    }
    if (minPriceParam) {
      chips.push({
        key: `min-${minPriceParam}`,
        label: `От ${formatUzs(Number(minPriceParam))}`,
        onRemove: () => {
          setMinPriceInput('');
          updateParam('minPrice', null);
        },
      });
    }
    if (maxPriceParam) {
      chips.push({
        key: `max-${maxPriceParam}`,
        label: `До ${formatUzs(Number(maxPriceParam))}`,
        onRemove: () => {
          setMaxPriceInput('');
          updateParam('maxPrice', null);
        },
      });
    }
    if (inStockParam) {
      chips.push({
        key: 'inStock',
        label: 'Только в наличии',
        onRemove: () => updateParam('inStock', null),
      });
    }
    return chips;
  }, [q, category, activeCategoryName, minPriceParam, maxPriceParam, inStockParam]);

  const renderFilterPanelContent = (layoutScope: 'desktop' | 'mobile') => (
    <div className="space-y-6">
      <div>
        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
          Категории
        </h3>
        {categoriesLoading ? (
          <div className="space-y-2" aria-hidden="true">
            {Array.from({length: 5}).map((_, i) => (
              <ShimmerBlock key={i} className="h-4 w-3/4 rounded" />
            ))}
          </div>
        ) : (
          <ul className="space-y-1 text-sm">
            <li>
              <motion.button
                type="button"
                whileHover={hoverChip(canHover)}
                whileTap={tapScale}
                transition={SPRINGS.snappy}
                onClick={() => {
                  updateParam('category', null);
                  setMobileFiltersOpen(false);
                }}
                className={`relative w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded-xl transition-colors cursor-pointer ${
                  category === 'all'
                    ? 'text-[var(--brand)] font-semibold'
                    : 'text-slate-700 dark:text-slate-300 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 [@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-white'
                }`}
              >
                {category === 'all' && (
                  <motion.span
                    layoutId={`catalog-active-category-${layoutScope}`}
                    transition={SPRINGS.snappy}
                    className="absolute inset-0 rounded-xl bg-[var(--brand-soft)]"
                  />
                )}
                <span className="relative z-10">Все категории</span>
                {category === 'all' && (
                  <Check className="w-4 h-4 text-[var(--brand)] shrink-0 relative z-10" aria-hidden="true" />
                )}
              </motion.button>
            </li>
            {categories.map((cat) => {
              const catKey = cat.slug || cat.id;
              const selected = category === catKey;
              return (
                <li key={cat.id}>
                  <motion.button
                    type="button"
                    whileHover={hoverChip(canHover)}
                    whileTap={tapScale}
                    transition={SPRINGS.snappy}
                    onClick={() => {
                      updateParam('category', catKey);
                      setMobileFiltersOpen(false);
                    }}
                    className={`relative w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded-xl transition-colors cursor-pointer ${
                      selected
                        ? 'text-[var(--brand)] font-semibold'
                        : 'text-slate-700 dark:text-slate-300 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 [@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-white'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId={`catalog-active-category-${layoutScope}`}
                        transition={SPRINGS.snappy}
                        className="absolute inset-0 rounded-xl bg-[var(--brand-soft)]"
                      />
                    )}
                    <span className="truncate relative z-10">{cat.name}</span>
                    {selected && (
                      <Check className="w-4 h-4 text-[var(--brand)] shrink-0 relative z-10" aria-hidden="true" />
                    )}
                  </motion.button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-slate-100 dark:border-slate-800 pt-5">
        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
          Цена, сум
        </h3>
        <form onSubmit={applyPriceFilter} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="number"
              min="0"
              step={1000}
              inputMode="numeric"
              value={minPriceInput}
              onChange={(e) => setMinPriceInput(e.target.value)}
              placeholder="От"
              aria-label="Минимальная цена в сумах"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0F172A] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[var(--brand)] focus:bg-white dark:focus:bg-[#0F172A] focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-all tabular-nums"
            />
            <input
              type="number"
              min="0"
              step={1000}
              inputMode="numeric"
              value={maxPriceInput}
              onChange={(e) => setMaxPriceInput(e.target.value)}
              placeholder="До"
              aria-label="Максимальная цена в сумах"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0F172A] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[var(--brand)] focus:bg-white dark:focus:bg-[#0F172A] focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-all tabular-nums"
            />
          </div>
          <MotionButton
            type="submit"
            className="w-full rounded-full bg-[var(--brand-soft)] [@media(hover:hover)]:hover:bg-[var(--brand-solid)] text-[var(--brand)] [@media(hover:hover)]:hover:text-white text-xs sm:text-sm font-semibold py-2.5 transition-colors cursor-pointer"
          >
            Применить цену
          </MotionButton>
        </form>
      </div>

      {/* Animated SVG pathLength Checkbox (#47) */}
      <div className="border-t border-slate-100 dark:border-slate-800 pt-5">
        <label className="flex items-center gap-3 rounded-xl px-3 py-2.5 bg-slate-50/70 dark:bg-slate-800/60 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none transition-colors">
          <input
            type="checkbox"
            checked={inStockParam}
            onChange={(e) => updateParam('inStock', e.target.checked ? 'true' : null)}
            className="sr-only"
          />
          <span
            aria-hidden="true"
            className={`w-4.5 h-4.5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
              inStockParam
                ? 'bg-[var(--brand-solid)] border-[var(--brand-solid)] text-white'
                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
            }`}
          >
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none">
              <motion.path
                d="M2.5 7.5L5.5 10.5L11.5 3.5"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={false}
                animate={{pathLength: inStockParam ? 1 : 0, opacity: inStockParam ? 1 : 0}}
                transition={{duration: 0.2, ease: 'easeOut'}}
              />
            </svg>
          </span>
          <span>Только в наличии</span>
        </label>
      </div>

      {hasActiveFilters && (
        <div className="border-t border-slate-100 dark:border-slate-800 pt-5">
          <MotionButton
            type="button"
            onClick={resetFilters}
            className="w-full rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold py-2.5 transition-colors cursor-pointer"
          >
            Сбросить все фильтры
          </MotionButton>
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
      <ReadingProgressBar />
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
            {q ? `Поиск: «${q}»` : activeCategoryName}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 tabular-nums flex items-center gap-1.5">
            {loading ? (
              <span>Загрузка каталога...</span>
            ) : (
              <>
                <span>Найдено:</span>
                <SlidingValue value={pluralizeProducts(products.length)} />
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <MotionButton
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden inline-flex items-center gap-2 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            <span>Фильтры</span>
          </MotionButton>

          <MotionButton
            type="button"
            disabled={isRefreshing || loading}
            onClick={() => void fetchCatalog(true)}
            aria-label="Обновить список товаров"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] [@media(hover:hover)]:hover:border-[var(--brand)]/40 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[var(--brand)]' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Обновить</span>
          </MotionButton>

          <CustomSelect
            value={sort}
            onChange={(nextSort) => updateParam('sort', nextSort)}
            ariaLabel="Сортировка товаров"
            variant="pill"
            align="right"
            options={[
              {value: 'newest', label: 'Сначала новые'},
              {value: 'price_asc', label: 'Сначала дешевле'},
              {value: 'price_desc', label: 'Сначала дороже'},
              {value: 'popular', label: 'По популярности'},
            ]}
          />
        </div>
      </div>

      {/* Selected Filter Chips (#48 AnimatePresence scale 0.8 -> 1) */}
      <AnimatePresence>
        {activeChips.length > 0 && (
          <motion.div
            initial={{opacity: 0, y: -6}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -6}}
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            <AnimatePresence mode="popLayout">
              {activeChips.map((chip) => (
                <motion.button
                  key={chip.key}
                  type="button"
                  layout={!shouldReduceMotion}
                  variants={chipScaleIn}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  whileHover={hoverChip(canHover)}
                  whileTap={tapScale}
                  onClick={chip.onRemove}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <span>{chip.label}</span>
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </motion.button>
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block lg:col-span-3">
          <div className="season-card sticky top-[var(--sticky-top,6rem)] transition-[top] duration-300 ease-out rounded-3xl border p-5 shadow-xs">
            {renderFilterPanelContent('desktop')}
          </div>
        </aside>

        {/* Product Grid (#34, #49 layout on sort, #50 show more cascade, #135 crossfade, #137 new item ring) */}
        <div className="lg:col-span-9 space-y-6">
          <AnimatePresence mode="wait" initial={false}>
            {loading || isRefreshing ? (
              <motion.div
                key="cat-skeleton"
                initial={{opacity: 0}}
                animate={{opacity: 1}}
                exit={{opacity: 0}}
                transition={{duration: 0.18}}
              >
                <ProductCardSkeleton count={8} />
              </motion.div>
            ) : error ? (
              <motion.div
                key={`cat-err-${refreshTick}`}
                initial={{opacity: 0}}
                animate={{opacity: 1}}
                exit={{opacity: 0}}
                transition={{duration: 0.2}}
              >
                <EmptyState
                  icon="box"
                  title="Не удалось загрузить товары"
                  description={error}
                  actionLabel="Повторить"
                  onAction={() => void fetchCatalog(true)}
                />
              </motion.div>
            ) : visibleProducts.length > 0 ? (
              <motion.div
                key={`cat-grid-${refreshTick}`}
                initial={{opacity: 0}}
                animate={{opacity: 1}}
                exit={{opacity: 0}}
                transition={{duration: 0.18}}
                className="space-y-6"
              >
                <motion.div
                  layout={!shouldReduceMotion}
                  variants={stagger(0.05)}
                  initial="hidden"
                  animate="visible"
                  className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5"
                >
                  {visibleProducts.map((product, idx) => {
                    const isHighlighted = highlightedId === product.id;
                    return (
                      <motion.div
                        key={product.id}
                        layout={!shouldReduceMotion}
                        variants={idx % PAGE_SIZE < 12 ? staggerItem : undefined}
                        initial="hidden"
                        animate="visible"
                        transition={SPRINGS.gentle}
                        className={`h-full rounded-2xl transition-shadow duration-300 ${
                          isHighlighted ? 'ring-4 ring-[var(--brand)]/25' : ''
                        }`}
                      >
                        <ProductCard product={product} />
                      </motion.div>
                    );
                  })}
                </motion.div>

                {hasMore && (
                  <div className="flex justify-center pt-2">
                    <MotionButton
                      type="button"
                      onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                      className="rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] [@media(hover:hover)]:hover:border-[var(--brand)] [@media(hover:hover)]:hover:text-[var(--brand)] px-7 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                    >
                      Показать ещё
                    </MotionButton>
                  </div>
                )}
              </motion.div>
            ) : hasActiveFilters ? (
              <motion.div
                key={`cat-nofilter-${refreshTick}`}
                initial={{opacity: 0}}
                animate={{opacity: 1}}
                exit={{opacity: 0}}
                transition={{duration: 0.2}}
              >
                <EmptyState
                  icon="search"
                  title="По вашему запросу товары не найдены"
                  description="Попробуйте изменить поисковый запрос, выбрать другую категорию или сбросить фильтры по цене."
                  actionLabel="Сбросить фильтры"
                  onAction={resetFilters}
                />
              </motion.div>
            ) : (
              <motion.div
                key={`cat-empty-${refreshTick}`}
                initial={{opacity: 0}}
                animate={{opacity: 1}}
                exit={{opacity: 0}}
                transition={{duration: 0.2}}
              >
                <EmptyState
                  icon="box"
                  title="Товаров пока нет"
                  description="В базе данных ещё нет одобренных товаров. Данные появятся здесь сразу после наполнения и проверки."
                  actionLabel="Обновить витрину"
                  onAction={() => void fetchCatalog(true)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Mobile Filters Bottom Sheet Drawer (#46 slides up from bottom) */}
      <OverlayPortal>
        <AnimatePresence>
          {mobileFiltersOpen && (
            <div key="mobile-filters-portal" className="contents lg:hidden">
              <motion.div
                variants={fadeIn}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="fixed inset-0 z-[var(--z-backdrop)] lg:hidden bg-slate-900/45 dark:bg-black/65 backdrop-blur-xs touch-none"
                onClick={() => setMobileFiltersOpen(false)}
              />
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-labelledby="mobile-filters-title"
                initial={shouldReduceMotion ? {opacity: 0} : {y: '100%'}}
                animate={shouldReduceMotion ? {opacity: 1} : {y: 0}}
                exit={shouldReduceMotion ? {opacity: 0} : {y: '100%'}}
                transition={{duration: 0.28, ease: EASE_SMOOTH}}
                className="fixed inset-x-0 bottom-0 z-[var(--z-overlay)] lg:hidden w-full max-h-[calc(100dvh-1rem)] rounded-t-3xl bg-white dark:bg-[#111827] border-t border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
              >
                <div className="shrink-0 px-5 pt-4 pb-3.5 border-b border-slate-200 dark:border-slate-800">
                  <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-3.5" />
                  <div className="flex items-center justify-between">
                    <h2
                      id="mobile-filters-title"
                      className="font-display text-lg font-bold text-slate-900 dark:text-slate-100"
                    >
                      Фильтры
                    </h2>
                    <MotionButton
                      type="button"
                      onClick={() => setMobileFiltersOpen(false)}
                      aria-label="Закрыть фильтры"
                      className="p-2 rounded-full [@media(hover:hover)]:hover:bg-slate-100 dark:[@media(hover:hover)]:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </MotionButton>
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
                  {renderFilterPanelContent('mobile')}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </OverlayPortal>
    </div>
  );
}
