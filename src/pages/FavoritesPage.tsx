import {doc, getDoc} from 'firebase/firestore';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {EmptyState} from '../components/EmptyState';
import {SlidingValue} from '../components/MotionPrimitives';
import {ProductCard} from '../components/ProductCard';
import {ProductCardSkeleton} from '../components/Skeletons';
import {useAuth} from '../context/AuthContext';
import {useFavorites} from '../context/FavoritesContext';
import {db} from '../firebase';
import {fadeIn} from '../lib/motion';
import type {Product} from '../types/marketplace';
import {pluralizeProducts} from '../utils/format';
import {isProductExpired, mapFirestoreProduct} from '../utils/firestoreProducts';

export function FavoritesPage() {
  const {user, authReady, openAuthModal} = useAuth();
  const {favoriteIds, loadingFavorites} = useFavorites();
  const shouldReduceMotion = useReducedMotion();

  const [productMap, setProductMap] = useState<Record<string, Product>>({});
  const productMapRef = useRef<Record<string, Product>>({});
  productMapRef.current = productMap;

  const [loadingProducts, setLoadingProducts] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMissingProducts = useCallback(async (ids: string[]) => {
    const missing = ids.filter((pid) => !productMapRef.current[pid]);
    if (missing.length === 0) {
      setLoadingProducts(false);
      return;
    }

    setLoadingProducts(true);
    setError(null);
    try {
      const results = await Promise.allSettled(
        missing.slice(0, 60).map(async (pid) => {
          const snap = await getDoc(doc(db, 'products', pid));
          if (!snap.exists()) return null;
          const mapped = mapFirestoreProduct(snap.id, snap.data());
          if (
            mapped.is_active === false ||
            mapped.status === 'unpublished' ||
            isProductExpired(mapped)
          ) {
            return null;
          }
          return mapped;
        }),
      );

      setProductMap((prev) => {
        const next = {...prev};
        for (const res of results) {
          if (res.status === 'fulfilled' && res.value) {
            next[res.value.id] = res.value;
          }
        }
        return next;
      });
    } catch {
      setError('Не удалось загрузить избранные товары.');
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setLoadingProducts(false);
      return;
    }
    if (favoriteIds.length === 0) {
      setLoadingProducts(false);
      return;
    }
    void loadMissingProducts(favoriteIds);
  }, [authReady, user, favoriteIds, loadMissingProducts]);

  const visibleProducts = useMemo(() => {
    return favoriteIds
      .map((id) => productMap[id])
      .filter((item): item is Product => Boolean(item));
  }, [favoriteIds, productMap]);

  const isLoading = !authReady || loadingFavorites || (loadingProducts && visibleProducts.length === 0);

  return (
    <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-3">
            <span>Избранное</span>
            {user && !isLoading && (
              <span className="text-lg sm:text-xl font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                <SlidingValue value={visibleProducts.length} />
              </span>
            )}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 tabular-nums">
            {!user && authReady
              ? 'Войдите, чтобы просматривать сохранённые товары'
              : isLoading
                ? 'Загрузка списка...'
                : visibleProducts.length > 0
                  ? `Сохранено: ${pluralizeProducts(visibleProducts.length)}`
                  : 'Список сохранённых товаров пуст'}
          </p>
        </div>

        {visibleProducts.length > 0 && (
          <Link
            to="/catalog"
            className="text-sm font-semibold text-[var(--brand)] hover:opacity-80 whitespace-nowrap shrink-0 transition-opacity link-underline-grow"
          >
            Перейти в каталог
          </Link>
        )}
      </div>

      <div className="mt-8">
        <AnimatePresence mode="wait" initial={false}>
          {!authReady || isLoading ? (
            <motion.div
              key="favorites-skeleton"
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <ProductCardSkeleton count={4} />
            </motion.div>
          ) : !user ? (
            <motion.div
              key="favorites-guest"
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <EmptyState
                icon="heart"
                title="Пока ничего нет"
                description="Войдите в свой аккаунт, чтобы сохранять понравившиеся товары в избранное."
                actionLabel="Войти"
                onAction={() => openAuthModal('login')}
                secondaryAction={
                  <Link
                    to="/catalog"
                    className="inline-flex items-center justify-center rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-6 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    Перейти в каталог
                  </Link>
                }
              />
            </motion.div>
          ) : error ? (
            <motion.div
              key="favorites-error"
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <EmptyState
                icon="box"
                title="Не удалось загрузить избранное"
                description={error}
                actionLabel="Повторить"
                onAction={() => void loadMissingProducts(favoriteIds)}
              />
            </motion.div>
          ) : visibleProducts.length === 0 ? (
            <motion.div
              key="favorites-empty"
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <EmptyState
                icon="heart"
                title="Пока ничего нет"
                description="Нажимайте на сердечко на карточках товаров или на странице товара, чтобы быстро возвращаться к ним позже."
                actionLabel="Перейти в каталог"
                actionTo="/catalog"
              />
            </motion.div>
          ) : (
            <motion.div
              key="favorites-grid"
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <motion.div
                layout={!shouldReduceMotion}
                className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5"
              >
                <AnimatePresence mode="popLayout">
                  {visibleProducts.map((product) => (
                    <motion.div
                      key={product.id}
                      layout={!shouldReduceMotion}
                      initial={shouldReduceMotion ? false : {opacity: 0, scale: 0.96}}
                      animate={{opacity: 1, scale: 1}}
                      exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, scale: 0.82}}
                      transition={{duration: 0.22, ease: [0.22, 1, 0.36, 1]}}
                      className="h-full"
                    >
                      <ProductCard product={product} />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
