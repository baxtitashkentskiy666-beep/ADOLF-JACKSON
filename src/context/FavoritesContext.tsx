import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import {AlertCircle, X} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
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
import {db} from '../firebase';
import {SPRINGS} from '../lib/motion';
import {botApiUrl} from '../utils/botApi';
import {useAuth} from './AuthContext';

interface FavoritesContextValue {
  favoriteIds: string[];
  favoritesCount: number;
  loadingFavorites: boolean;
  favoriteError: string | null;
  isFavorite: (productId: string) => boolean;
  toggleFavorite: (productId: string) => Promise<void>;
  refreshFavorites: () => Promise<void>;
  clearFavoriteError: () => void;
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

function parseCreatedMs(val: unknown): number {
  if (val instanceof Timestamp) {
    return val.toMillis();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function FavoritesProvider({children}: {children: ReactNode}) {
  const {user, authReady, authBusy, authModalOpen, openAuthModal} = useAuth();
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [loadingFavorites, setLoadingFavorites] = useState<boolean>(false);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);

  const favoriteIdsRef = useRef<string[]>([]);
  favoriteIdsRef.current = favoriteIds;

  const pendingProductIdRef = useRef<string | null>(null);
  const errorTimerRef = useRef<number | null>(null);

  const showError = useCallback((message: string) => {
    setFavoriteError(message);
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
    }
    errorTimerRef.current = window.setTimeout(() => {
      setFavoriteError(null);
      errorTimerRef.current = null;
    }, 4500);
  }, []);

  const clearFavoriteError = useCallback(() => {
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
    setFavoriteError(null);
  }, []);

  useEffect(() => {
    return () => {
      if (errorTimerRef.current !== null) {
        window.clearTimeout(errorTimerRef.current);
      }
    };
  }, []);

  // Clear pending favorite if user dismissed the login modal without signing in
  useEffect(() => {
    if (user || authModalOpen || authBusy || !pendingProductIdRef.current) return;
    const timer = window.setTimeout(() => {
      if (!pendingProductIdRef.current) return;
      pendingProductIdRef.current = null;
    }, 500);
    return () => window.clearTimeout(timer);
  }, [user, authModalOpen, authBusy]);

  const addFavoriteRemote = useCallback(async (uid: string, productId: string) => {
    await setDoc(doc(db, 'users', uid, 'favorites', productId), {
      userId: uid,
      productId,
      createdAt: serverTimestamp(),
    });
  }, []);

  const removeFavoriteRemote = useCallback(async (uid: string, productId: string) => {
    await deleteDoc(doc(db, 'users', uid, 'favorites', productId));
  }, []);

  const loadFavorites = useCallback(async () => {
    if (!user) {
      setFavoriteIds([]);
      favoriteIdsRef.current = [];
      setLoadingFavorites(false);
      return;
    }

    setLoadingFavorites(true);
    try {
      const q = query(
        collection(db, 'users', user.uid, 'favorites'),
        where('userId', '==', user.uid),
        limit(200),
      );
      const snap = await getDocs(q);
      const entries = snap.docs
        .map((docSnap) => {
          const data = docSnap.data();
          const pid =
            typeof data.productId === 'string' && data.productId.trim()
              ? data.productId
              : docSnap.id;
          return {
            productId: pid,
            createdMs: parseCreatedMs(data.createdAt),
          };
        })
        .sort((a, b) => b.createdMs - a.createdMs);

      let loadedIds = entries.map((item) => item.productId);

      // Apply queued favorite immediately after signing in
      const pendingId = pendingProductIdRef.current;
      if (pendingId) {
        pendingProductIdRef.current = null;
        if (!loadedIds.includes(pendingId)) {
          loadedIds = [pendingId, ...loadedIds];
          setFavoriteIds(loadedIds);
          favoriteIdsRef.current = loadedIds;
          try {
            await addFavoriteRemote(user.uid, pendingId);
          } catch {
            const rolledBack = loadedIds.filter((id) => id !== pendingId);
            setFavoriteIds(rolledBack);
            favoriteIdsRef.current = rolledBack;
            showError('Не удалось добавить товар в «Избранное». Попробуйте ещё раз.');
          }
          return;
        }
      }

      setFavoriteIds(loadedIds);
      favoriteIdsRef.current = loadedIds;

      // Best-effort bidirectional sync with Telegram companion bot
      void (async () => {
        try {
          const idToken = await user.getIdToken();
          const res = await fetch(botApiUrl('/api/bot/favorites'), {
            headers: {Authorization: `Bearer ${idToken}`},
          });
          if (res.ok) {
            const botData = (await res.json()) as {productIds?: string[]};
            const botIds = Array.isArray(botData.productIds) ? botData.productIds : [];
            const missingInFirestore = botIds.filter((id) => !loadedIds.includes(id));
            if (missingInFirestore.length > 0) {
              const merged = [...missingInFirestore, ...loadedIds];
              setFavoriteIds(merged);
              favoriteIdsRef.current = merged;
              await Promise.all(
                missingInFirestore.map((pid) => addFavoriteRemote(user.uid, pid).catch(() => {})),
              );
              loadedIds = merged;
            }
          }
          await fetch(botApiUrl('/api/bot/favorites'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({productIds: loadedIds}),
          });
        } catch {
          // Non-blocking bot sync
        }
      })();
    } catch {
      showError('Не удалось загрузить список избранных товаров.');
    } finally {
      setLoadingFavorites(false);
    }
  }, [user, addFavoriteRemote, showError]);

  useEffect(() => {
    if (!authReady) return;
    void loadFavorites();
  }, [authReady, loadFavorites]);

  const toggleFavorite = useCallback(
    async (productId: string) => {
      if (!productId) return;

      if (!user) {
        pendingProductIdRef.current = productId;
        openAuthModal('login');
        return;
      }

      const wasFavorited = favoriteIdsRef.current.includes(productId);
      const optimisticIds = wasFavorited
        ? favoriteIdsRef.current.filter((id) => id !== productId)
        : [productId, ...favoriteIdsRef.current];

      clearFavoriteError();
      setFavoriteIds(optimisticIds);
      favoriteIdsRef.current = optimisticIds;

      try {
        if (wasFavorited) {
          await removeFavoriteRemote(user.uid, productId);
        } else {
          await addFavoriteRemote(user.uid, productId);
        }
        void (async () => {
          try {
            const idToken = await user.getIdToken();
            await fetch(botApiUrl('/api/bot/favorites'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({productIds: optimisticIds}),
            });
          } catch {
            // Non-blocking bot sync
          }
        })();
      } catch {
        // Roll back optimistic state on server failure
        setFavoriteIds((current) => {
          const reverted = wasFavorited
            ? current.includes(productId)
              ? current
              : [productId, ...current]
            : current.filter((id) => id !== productId);
          favoriteIdsRef.current = reverted;
          return reverted;
        });
        showError(
          wasFavorited
            ? 'Не удалось удалить товар из «Избранного». Попробуйте снова.'
            : 'Не удалось сохранить товар в «Избранное». Попробуйте снова.',
        );
      }
    },
    [
      user,
      openAuthModal,
      clearFavoriteError,
      addFavoriteRemote,
      removeFavoriteRemote,
      showError,
    ],
  );

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const isFavorite = useCallback(
    (productId: string) => favoriteSet.has(productId),
    [favoriteSet],
  );

  const value = useMemo(
    () => ({
      favoriteIds,
      favoritesCount: favoriteIds.length,
      loadingFavorites,
      favoriteError,
      isFavorite,
      toggleFavorite,
      refreshFavorites: loadFavorites,
      clearFavoriteError,
    }),
    [
      favoriteIds,
      loadingFavorites,
      favoriteError,
      isFavorite,
      toggleFavorite,
      loadFavorites,
      clearFavoriteError,
    ],
  );

  return (
    <FavoritesContext.Provider value={value}>
      {children}
      <OverlayPortal>
        <AnimatePresence>
          {favoriteError && (
            <motion.div
              key={favoriteError}
              role="alert"
              aria-live="assertive"
              initial={{opacity: 0, x: 44, y: -10, scale: 0.95}}
              animate={{opacity: 1, x: 0, y: 0, scale: 1}}
              exit={{opacity: 0, x: 32, scale: 0.95}}
              transition={SPRINGS.snappy}
              className="fixed top-[var(--toast-top,5rem)] right-4 z-[var(--z-toast)] max-w-sm w-[calc(100vw-2rem)] rounded-2xl border border-red-200 dark:border-red-900/70 bg-white dark:bg-[#111827] px-4 py-3 shadow-xl flex items-start gap-3 overflow-hidden transition-[top] duration-300 ease-out"
            >
              <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 leading-snug">
                {favoriteError}
              </p>
              <button
                type="button"
                onClick={clearFavoriteError}
                aria-label="Закрыть уведомление об ошибке"
                className="p-1 rounded-full text-slate-400 [@media(hover:hover)]:hover:text-slate-700 dark:[@media(hover:hover)]:hover:text-slate-200 [@media(hover:hover)]:hover:bg-slate-100 dark:[@media(hover:hover)]:hover:bg-slate-800 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <motion.div
                initial={{scaleX: 1}}
                animate={{scaleX: 0}}
                transition={{duration: 4.5, ease: 'linear'}}
                style={{transformOrigin: 'left'}}
                className="absolute bottom-0 inset-x-0 h-[3px] bg-red-500"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </OverlayPortal>
    </FavoritesContext.Provider>
  );
}

export function useFavorites(): FavoritesContextValue {
  const ctx = useContext(FavoritesContext);
  if (!ctx) {
    throw new Error('useFavorites must be used within FavoritesProvider');
  }
  return ctx;
}
