import {
  collection,
  deleteField,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Ban,
  CalendarClock,
  Check,
  Clock,
  Copy,
  ImagePlus,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {AnimatePresence, motion, useInView, useReducedMotion} from 'motion/react';
import {useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {CustomSelect} from '../components/CustomSelect';
import {EmptyState} from '../components/EmptyState';
import {FadeImage, MotionButton, ShimmerBlock} from '../components/MotionPrimitives';
import {OverlayPortal} from '../components/OverlayPortal';
import {useAuth} from '../context/AuthContext';
import {useCatalog} from '../context/CatalogContext';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {
  SPRINGS,
  fadeIn,
  fadeUpCompact,
  hoverButton,
  scaleIn,
  shakeX,
  slideOverRight,
  stagger,
  staggerItem,
  tapScale,
  useCanHover,
} from '../lib/motion';
import {useEscapeKey, useScrollLock} from '../lib/useOverlayLock';
import type {Product} from '../types/marketplace';
import {botApiUrl} from '../utils/botApi';
import {formatUzs, sanitizeImageUrl} from '../utils/format';
import {
  create14DayExpiryDate,
  getRemainingListingDays,
  isProductExpired,
  mapFirestoreProduct,
} from '../utils/firestoreProducts';
import {processProductPhotoFile} from '../utils/productPhotos';

const HIGHLIGHT_LISTING_KEY = 'mybazar_highlighted_listing_id';
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTOS_COUNT = 5;

interface EditPhotoEntry {
  key: string;
  file: File;
  previewUrl: string;
}

/* Pulsing amber dot on moderation badge gated by viewport visibility (#98) */
function ModerationPulseDot({pulse = true}: {pulse?: boolean}) {
  const shouldReduceMotion = useReducedMotion();
  const dotRef = useRef<HTMLSpanElement>(null);
  const inView = useInView(dotRef, {amount: 0.2});

  return (
    <span ref={dotRef} className="relative inline-flex w-2 h-2 shrink-0" aria-hidden="true">
      {pulse && !shouldReduceMotion && inView && (
        <motion.span
          animate={{scale: [1, 1.85], opacity: [0.65, 0]}}
          transition={{duration: 1.5, repeat: Infinity, ease: 'easeOut'}}
          className="absolute inset-0 rounded-full bg-amber-500"
        />
      )}
      <span className="relative w-2 h-2 rounded-full bg-amber-500" />
    </span>
  );
}

export function MyListingsPage() {
  const {user, authReady, authBusy, openAuthModal} = useAuth();
  const {categories} = useCatalog();
  const [searchParams, setSearchParams] = useSearchParams();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();

  const [tgLinked, setTgLinked] = useState(false);
  const [tgUsername, setTgUsername] = useState<string | null>(null);
  const [tgCode, setTgCode] = useState<string | null>(null);
  const [tgDeepLink, setTgDeepLink] = useState<string | null>(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgNotice, setTgNotice] = useState<string | null>(null);
  const [tgError, setTgError] = useState<string | null>(null);
  const [tgCodeCopied, setTgCodeCopied] = useState(false);

  const [listings, setListings] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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

  // Edit modal/panel state
  const [editingItem, setEditingItem] = useState<Product | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editCondition, setEditCondition] = useState<'new' | 'used'>('new');
  const [editStock, setEditStock] = useState('1');
  const [editDescription, setEditDescription] = useState('');
  const [editPhotoEntries, setEditPhotoEntries] = useState<EditPhotoEntry[]>([]);
  const [editPhotoError, setEditPhotoError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editShakeTick, setEditShakeTick] = useState(0);

  const savingEditRef = useRef(false);
  const editPhotoEntriesRef = useRef<EditPhotoEntry[]>([]);

  useEffect(() => {
    editPhotoEntriesRef.current = editPhotoEntries;
  }, [editPhotoEntries]);

  useEffect(() => {
    return () => {
      for (const entry of editPhotoEntriesRef.current) {
        URL.revokeObjectURL(entry.previewUrl);
      }
    };
  }, []);

  const loadTelegramStatus = useCallback(async () => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(botApiUrl('/api/bot/link-status'), {
        headers: {Authorization: `Bearer ${idToken}`},
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        linked?: boolean;
        telegramUsername?: string | null;
      };
      setTgLinked(Boolean(data.linked));
      setTgUsername(data.telegramUsername || null);
    } catch {
      // Non-blocking
    }
  }, [user]);

  useEffect(() => {
    if (!authReady || !user) return;
    const tgToken = searchParams.get('tg_link');
    if (tgToken) {
      setTgBusy(true);
      setTgError(null);
      void (async () => {
        try {
          const idToken = await user.getIdToken();
          const res = await fetch(botApiUrl('/api/bot/complete-link'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              token: tgToken,
              displayName: user.displayName || user.email?.split('@')[0] || undefined,
            }),
          });
          if (res.ok) {
            setTgLinked(true);
            setTgNotice('Telegram-бот успешно привязан к вашему аккаунту!');
          } else {
            setTgError('Ссылка для привязки устарела. Получите новую ниже.');
          }
        } catch {
          setTgError('Не удалось завершить привязку Telegram.');
        } finally {
          const next = new URLSearchParams(searchParams);
          next.delete('tg_link');
          setSearchParams(next, {replace: true});
          setTgBusy(false);
          void loadTelegramStatus();
        }
      })();
      return;
    }
    void loadTelegramStatus();
  }, [authReady, user, searchParams, setSearchParams, loadTelegramStatus]);

  const handleGenerateTelegramCode = async () => {
    if (!user || tgBusy) return;
    setTgBusy(true);
    setTgError(null);
    setTgNotice(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(botApiUrl('/api/bot/link-code'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          displayName: user.displayName || user.email?.split('@')[0] || undefined,
        }),
      });
      if (!res.ok) {
        throw new Error('Failed');
      }
      const data = (await res.json()) as {
        code?: string;
        deepLink?: string | null;
      };
      setTgCode(data.code || null);
      setTgDeepLink(data.deepLink || null);
    } catch {
      setTgError('Не удалось сгенерировать код. Попробуйте ещё раз.');
    } finally {
      setTgBusy(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    if (!user || tgBusy) return;
    setTgBusy(true);
    setTgError(null);
    setTgNotice(null);
    try {
      const idToken = await user.getIdToken();
      await fetch(botApiUrl('/api/bot/link'), {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${idToken}`},
      });
      setTgLinked(false);
      setTgUsername(null);
      setTgCode(null);
      setTgDeepLink(null);
      setTgNotice('Telegram-бот отвязан от аккаунта.');
    } catch {
      setTgError('Не удалось отвязать Telegram.');
    } finally {
      setTgBusy(false);
    }
  };

  const handleCopyTgCode = () => {
    if (!tgCode) return;
    void navigator.clipboard?.writeText(tgCode);
    setTgCodeCopied(true);
    window.setTimeout(() => setTgCodeCopied(false), 2000);
  };

  const clearEditPhotos = useCallback(() => {
    for (const entry of editPhotoEntriesRef.current) {
      URL.revokeObjectURL(entry.previewUrl);
    }
    setEditPhotoEntries([]);
    setEditPhotoError(null);
  }, []);

  const closeEditDrawer = useCallback(() => {
    if (savingEditRef.current) return;
    clearEditPhotos();
    setEditingItem(null);
  }, [clearEditPhotos]);

  useScrollLock(Boolean(editingItem));
  useEscapeKey(Boolean(editingItem), closeEditDrawer);

  useEffect(() => {
    if (!highlightedId) return;
    const timer = window.setTimeout(() => setHighlightedId(null), 1300);
    return () => window.clearTimeout(timer);
  }, [highlightedId]);

  const loadMyListings = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    const path = 'products';
    try {
      const q = query(
        collection(db, path),
        where('sellerUid', '==', user.uid),
        limit(50),
      );
      const snap = await getDocs(q);
      const loaded = snap.docs
        .map((docSnap) => mapFirestoreProduct(docSnap.id, docSnap.data()))
        .sort((a, b) => {
          const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
          const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
          return tB - tA;
        });
      setListings(loaded);
      void (async () => {
        try {
          const idToken = await user.getIdToken();
          await fetch(botApiUrl('/api/bot/seller-listings'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              products: loaded.map((p) => ({
                id: p.id,
                title: p.title,
                price: p.price,
                categoryId: p.categoryId,
                categoryName: p.categoryName,
                imageUrl: p.imageUrl,
                description: p.description,
                sellerName: p.sellerName,
                stock: p.stock,
                condition: p.condition,
                is_active: p.is_active,
                status: p.status,
                unpublishReason: p.unpublishReason,
                createdAt: p.createdAt,
                expiresAt: p.expiresAt,
              })),
            }),
          });
        } catch {
          // Non-blocking seller listings snapshot sync for Telegram bot
        }
      })();
    } catch (err) {
      setError('Не удалось загрузить ваши объявления');
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Error surfaced cleanly via error state
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user) {
      void loadMyListings();
    } else if (authReady && !user) {
      setLoading(false);
    }
  }, [authReady, user, loadMyListings]);

  const startEditing = (item: Product) => {
    if (item.status === 'unpublished') return;
    clearEditPhotos();
    setEditingItem(item);
    setEditTitle(item.title);
    setEditCategory(item.categoryId || categories[0]?.id || 'other');
    setEditPrice(String(item.price));
    setEditCondition(item.condition === 'used' ? 'used' : 'new');
    setEditStock(String(Math.max(0, item.stock)));
    setEditDescription(item.description);
    setEditError(null);
  };

  const handleEditPhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    setEditPhotoError(null);
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const incoming = Array.from(files).slice(0, MAX_PHOTOS_COUNT);
    for (const file of incoming) {
      if (!file.type.startsWith('image/')) {
        setEditPhotoError('Можно загрузить только файл изображения (JPG, PNG, WEBP, GIF).');
        e.target.value = '';
        return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        setEditPhotoError('Размер изображения превышает 5 МБ. Выберите файл поменьше.');
        e.target.value = '';
        return;
      }
    }

    clearEditPhotos();
    const nextEntries: EditPhotoEntry[] = incoming.map((file) => ({
      key: `${file.name}-${file.size}-${crypto.randomUUID()}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setEditPhotoEntries(nextEntries);
    e.target.value = '';
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem || !user || editingItem.status === 'unpublished' || savingEditRef.current) {
      return;
    }
    setEditError(null);
    setEditPhotoError(null);

    const trimmedTitle = editTitle.trim();
    const trimmedDesc = editDescription.trim();
    const numericPrice = Number(editPrice.replace(/\s+/g, ''));
    const numericStock = Math.floor(Number(editStock));

    if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
      setEditError('Название должно содержать от 3 до 120 символов.');
      setEditShakeTick((n) => n + 1);
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0 || numericPrice > 1_000_000_000_000) {
      setEditError('Укажите корректную цену в сумах.');
      setEditShakeTick((n) => n + 1);
      return;
    }
    if (!Number.isFinite(numericStock) || numericStock < 0 || numericStock > 100_000) {
      setEditError('Укажите количество от 0 до 100 000 шт.');
      setEditShakeTick((n) => n + 1);
      return;
    }
    if (trimmedDesc.length < 10 || trimmedDesc.length > 3000) {
      setEditError('Описание должно содержать от 10 до 3000 символов.');
      setEditShakeTick((n) => n + 1);
      return;
    }

    const matchedCat =
      categories.find((c) => c.id === editCategory || c.slug === editCategory) ??
      categories[categories.length - 1];

    savingEditRef.current = true;
    setSavingEdit(true);
    const productId = editingItem.id;
    const productPath = `products/${productId}`;

    try {
      const processedPhotos =
        editPhotoEntries.length > 0
          ? await Promise.all(editPhotoEntries.map((entry) => processProductPhotoFile(entry.file)))
          : null;

      const batch = writeBatch(db);
      const productRef = doc(db, 'products', productId);

      if (processedPhotos && processedPhotos.length > 0) {
        const existingPhotosSnap = await getDocs(
          query(collection(db, 'products', productId, 'photos'), limit(25)),
        );
        const nextIds = new Set(processedPhotos.map((_, idx) => `photo-${idx}`));
        for (const existingDoc of existingPhotosSnap.docs) {
          if (!nextIds.has(existingDoc.id)) {
            batch.delete(existingDoc.ref);
          }
        }

        processedPhotos.forEach((photo, idx) => {
          const photoId = `photo-${idx}`;
          batch.set(doc(db, 'products', productId, 'photos', photoId), {
            id: photoId,
            url: photo.full,
            order: idx,
            sellerUid: user.uid,
            createdAt: serverTimestamp(),
          });
        });
      }

      batch.update(productRef, {
        title: trimmedTitle,
        price: Math.round(numericPrice),
        categoryId: matchedCat.id,
        categoryName: matchedCat.name,
        condition: editCondition,
        stock: numericStock,
        description: trimmedDesc,
        ...(processedPhotos && processedPhotos.length > 0
          ? {
              thumb: processedPhotos[0].thumb,
              ...(editingItem.imageUrl ? {imageUrl: deleteField()} : {}),
            }
          : {}),
      });

      await batch.commit();

      const nextThumb =
        processedPhotos && processedPhotos.length > 0
          ? processedPhotos[0].thumb
          : editingItem.thumb;

      setListings((prev) =>
        prev.map((p) =>
          p.id === productId
            ? {
                ...p,
                title: trimmedTitle,
                price: Math.round(numericPrice),
                categoryId: matchedCat.id,
                categoryName: matchedCat.name,
                condition: editCondition,
                stock: numericStock,
                description: trimmedDesc,
                ...(processedPhotos && processedPhotos.length > 0
                  ? {
                      thumb: nextThumb,
                      imageUrl: nextThumb,
                    }
                  : {}),
              }
            : p,
        ),
      );
      setHighlightedId(productId);
      clearEditPhotos();
      setEditingItem(null);
    } catch (err) {
      setEditError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Не удалось сохранить изменения.',
      );
      setEditShakeTick((n) => n + 1);
      try {
        handleFirestoreError(err, OperationType.UPDATE, productPath);
      } catch {
        // Error surfaced cleanly via editError
      }
    } finally {
      savingEditRef.current = false;
      setSavingEdit(false);
    }
  };

  const handleExtend14Days = async (item: Product) => {
    if (!user || item.status === 'unpublished') return;
    setBusyId(item.id);
    setError(null);
    const nextExpiry = create14DayExpiryDate();
    const productPath = `products/${item.id}`;
    try {
      await updateDoc(doc(db, 'products', item.id), {
        expiresAt: Timestamp.fromDate(nextExpiry),
      });
      setListings((prev) =>
        prev.map((p) =>
          p.id === item.id ? {...p, expiresAt: nextExpiry.toISOString()} : p,
        ),
      );
    } catch (err) {
      setError('Не удалось продлить срок объявления');
      try {
        handleFirestoreError(err, OperationType.UPDATE, productPath);
      } catch {
        // Surfaced via error state
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (item: Product) => {
    if (!user || !item.is_active || item.status === 'unpublished') return;
    setBusyId(item.id);
    setError(null);
    const productPath = `products/${item.id}`;
    try {
      await updateDoc(doc(db, 'products', item.id), {
        is_active: false,
        status: 'pending',
      });
      setListings((prev) =>
        prev.map((p) => (p.id === item.id ? {...p, is_active: false, status: 'pending'} : p)),
      );
    } catch (err) {
      setError('Не удалось снять объявление с публикации');
      try {
        handleFirestoreError(err, OperationType.UPDATE, productPath);
      } catch {
        // Surfaced via error state
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: Product) => {
    if (!user) return;
    setBusyId(item.id);
    setError(null);
    const productPath = `products/${item.id}`;
    try {
      const batch = writeBatch(db);
      try {
        const photosSnap = await getDocs(
          query(collection(db, 'products', item.id, 'photos'), limit(25)),
        );
        for (const photoDoc of photosSnap.docs) {
          batch.delete(photoDoc.ref);
        }
      } catch {
        // Ignore if photos subcollection is empty or absent
      }
      batch.delete(doc(db, 'products', item.id, 'private', 'contact'));
      batch.delete(doc(db, 'products', item.id));
      await batch.commit();
      setListings((prev) => prev.filter((p) => p.id !== item.id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError('Не удалось удалить объявление');
      try {
        handleFirestoreError(err, OperationType.DELETE, productPath);
      } catch {
        // Surfaced via error state
      }
    } finally {
      setBusyId(null);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-10">
        <ShimmerBlock className="h-52 rounded-3xl border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg w-full mx-auto px-4 sm:px-6 py-12">
        <motion.div
          variants={scaleIn}
          initial="hidden"
          animate="visible"
          className="season-card rounded-3xl border p-8 text-center space-y-5"
        >
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
            <UserPlus className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-50">
            Мои объявления
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Войдите в свой аккаунт, чтобы просматривать, редактировать, продлевать и удалять
            свои объявления.
            {searchParams.get('tg_link')
              ? ' После входа ваш Telegram автоматически привяжется к аккаунту.'
              : ''}
          </p>
          <MotionButton
            type="button"
            disabled={authBusy}
            onClick={() => openAuthModal('login')}
            className="w-full rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white font-semibold text-sm py-3.5 px-6 transition-colors cursor-pointer"
          >
            Войти или зарегистрироваться
          </MotionButton>
        </motion.div>
      </div>
    );
  }

  const editPreviewSrc =
    editPhotoEntries[0]?.previewUrl ??
    (editingItem ? sanitizeImageUrl(editingItem.thumb || editingItem.imageUrl) : null);

  return (
    <motion.div
      variants={fadeUpCompact}
      initial="hidden"
      animate="visible"
      className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
            Мои объявления
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Управляйте вашими товарами — каждое объявление действует 14 дней с возможностью
            продления.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <MotionButton
            type="button"
            onClick={() => void loadMyListings()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:border-[var(--brand)]/40 hover:bg-[var(--brand-soft)] px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-[var(--brand)] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[var(--brand)]' : ''}`} />
            <span>Обновить</span>
          </MotionButton>

          <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
            <Link
              to="/sell"
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm px-5 py-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Подать объявление</span>
            </Link>
          </motion.div>
        </div>
      </div>

      {/* Telegram Bot Linking Card */}
      <div
        id="telegram-link"
        className="season-card rounded-2xl border p-4 sm:p-5 flex flex-col gap-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Send className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Telegram-бот MyBazar
              </h2>
              {tgLinked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <Check className="w-3 h-3" aria-hidden="true" />
                  Привязан{tgUsername ? ` (@${tgUsername})` : ''}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Получайте мгновенные уведомления о заказах, сообщениях в чате, модерации
              объявлений и синхронизируйте корзину с избранным.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {tgLinked ? (
              <MotionButton
                type="button"
                disabled={tgBusy}
                onClick={() => void handleUnlinkTelegram()}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Отвязать Telegram
              </MotionButton>
            ) : (
              <MotionButton
                type="button"
                disabled={tgBusy}
                onClick={() => void handleGenerateTelegramCode()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white font-semibold text-xs px-4 py-2 transition-colors cursor-pointer"
              >
                {tgBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Привязать Telegram</span>
              </MotionButton>
            )}
          </div>
        </div>

        {tgNotice && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {tgNotice}
          </div>
        )}
        {tgError && (
          <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {tgError}
          </div>
        )}

        {tgCode && !tgLinked && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div>
                Одноразовый код (действует 10 минут):{' '}
                <strong className="font-mono text-sm text-slate-900 dark:text-slate-100">
                  {tgCode}
                </strong>
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                Отправьте этот код боту в Telegram или откройте ссылку в один клик.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyTgCode}
                className="inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tgCodeCopied ? 'Скопировано' : 'Копировать код'}</span>
              </button>
              {tgDeepLink && (
                <a
                  href={tgDeepLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] text-white px-3.5 py-1.5 text-xs font-semibold"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Открыть бота</span>
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            variants={fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            role="alert"
            className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="space-y-4">
          {Array.from({length: 3}).map((_, idx) => (
            <ShimmerBlock
              key={idx}
              className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800"
            />
          ))}
        </div>
      ) : listings.length === 0 ? (
        <EmptyState
          icon="box"
          title="У вас пока нет объявлений"
          description="Разместите свой первый товар на MyBazar — после быстрой проверки он появится в общем списке на 14 дней."
          actionLabel="Подать объявление"
          actionTo="/sell"
        />
      ) : (
        <motion.div
          variants={stagger(0.05)}
          initial="hidden"
          animate="visible"
          className="space-y-4"
        >
          <AnimatePresence mode="popLayout">
            {listings.map((item, idx) => {
              const safeImg = sanitizeImageUrl(item.thumb || item.imageUrl);
              const expired = isProductExpired(item);
              const remainingDays = getRemainingListingDays(item);
              const isBusy = busyId === item.id;
              const expiryFormatted = item.expiresAt
                ? new Date(item.expiresAt).toLocaleDateString('ru-RU')
                : null;

              const isUnpublished = item.status === 'unpublished';
              const isHighlighted = highlightedId === item.id;

              return (
                <motion.article
                  key={item.id}
                  layout
                  variants={idx < 12 ? staggerItem : undefined}
                  exit={{opacity: 0, x: 48, transition: {duration: 0.2}}}
                  className={`season-card card-focus-shell group relative cursor-pointer rounded-2xl border p-4 sm:p-5 flex flex-col lg:flex-row gap-5 items-start transition-colors duration-300 [@media(hover:hover)]:hover:border-slate-300 dark:[@media(hover:hover)]:hover:border-slate-700 ${
                    isHighlighted
                      ? 'border-[var(--brand)] ring-4 ring-[var(--brand)]/20'
                      : ''
                  }`}
                >
                  <div className="w-full lg:w-44 aspect-[4/3] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                    {safeImg ? (
                      <FadeImage
                        src={safeImg}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        fallback={<Package className="w-8 h-8 text-slate-400" aria-hidden="true" />}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-8 h-8 text-slate-400" aria-hidden="true" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {isUnpublished ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-red-600 dark:text-red-400 transition-colors">
                          <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Снято</span>
                        </span>
                      ) : !item.is_active ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400 transition-colors">
                          <ModerationPulseDot pulse={idx < 2} />
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>На проверке модератором</span>
                        </span>
                      ) : expired ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-400 transition-colors">
                          <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Срок 14 дней истёк</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 transition-colors">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Опубликовано · осталось {remainingDays} дн.</span>
                        </span>
                      )}
                      {expiryFormatted && !isUnpublished && (
                        <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                          до {expiryFormatted}
                        </span>
                      )}
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">{item.categoryName}</span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {item.condition === 'new' ? 'Новый' : 'Б/у'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`font-medium ${
                          item.stock > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {item.stock > 0 ? `Остаток: ${item.stock} шт.` : 'Распродано'}
                      </span>
                    </div>

                    <Link
                      to={`/product/${encodeURIComponent(item.id)}`}
                      className="card-stretched-link block font-display text-lg font-bold text-slate-900 dark:text-slate-100 [@media(hover:hover)]:hover:text-[var(--brand)] [@media(hover:hover)]:group-hover:text-[var(--brand)] transition-colors truncate after:absolute after:inset-0 after:z-[1] after:content-[''] after:rounded-2xl"
                    >
                      {item.title}
                    </Link>

                    <p className="font-display text-xl font-extrabold text-[var(--brand)] tabular-nums">
                      {formatUzs(item.price)}
                    </p>

                    <p className="text-sm text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                      {item.description}
                    </p>

                    {isUnpublished && (
                      <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 px-3.5 py-2 text-xs sm:text-sm text-red-700 dark:text-red-300">
                        <span className="font-semibold">Причина: </span>
                        <span>{item.unpublishReason || 'Снято администратором'}</span>
                      </div>
                    )}
                  </div>

                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="relative z-10 w-full lg:w-auto flex flex-wrap lg:flex-col gap-2 shrink-0 pt-2 lg:pt-0"
                  >
                    {!isUnpublished && (
                      <>
                        <MotionButton
                          type="button"
                          disabled={isBusy}
                          onClick={() => startEditing(item)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[var(--brand)]/50 hover:bg-[var(--brand-soft)] px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:text-[var(--brand)] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Редактировать</span>
                        </MotionButton>

                        <MotionButton
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleExtend14Days(item)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--brand-soft)] hover:bg-[var(--brand-solid)] text-[var(--brand)] hover:text-white px-4 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Продлить 14 дн.</span>
                        </MotionButton>

                        {item.is_active && (
                          <MotionButton
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleActive(item)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <span>Снять с показа</span>
                          </MotionButton>
                        )}
                      </>
                    )}

                    {confirmDeleteId === item.id ? (
                      <div className="flex items-center gap-1.5">
                        <MotionButton
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(item)}
                          className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-red-600 hover:bg-red-700 text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Подтвердить
                        </MotionButton>
                        <MotionButton
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          aria-label="Отмена удаления"
                          className="p-2 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </MotionButton>
                      </div>
                    ) : (
                      <MotionButton
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 px-4 py-2 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Удалить</span>
                      </MotionButton>
                    )}
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}

      {/* Edit Listing Right Slide-Over Panel (#117) */}
      <OverlayPortal>
        <AnimatePresence>
          {editingItem && (
            <div key="edit-listing-portal" className="contents">
              <motion.div
                variants={fadeIn}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="fixed inset-0 z-[var(--z-backdrop)] bg-slate-900/45 dark:bg-black/65 backdrop-blur-sm touch-none"
                onClick={closeEditDrawer}
              />
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-labelledby="edit-listing-title"
                variants={shouldReduceMotion ? fadeIn : slideOverRight}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="fixed inset-y-0 right-0 z-[var(--z-overlay)] w-full max-w-lg h-[100dvh] max-h-[100dvh] border-l border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl flex flex-col overflow-hidden"
              >
                <div className="shrink-0 flex items-center justify-between px-5 sm:px-7 py-4 border-b border-slate-100 dark:border-slate-800">
                  <h2
                    id="edit-listing-title"
                    className="font-display text-lg font-extrabold text-slate-900 dark:text-slate-50"
                  >
                    Редактировать объявление
                  </h2>
                  <MotionButton
                    type="button"
                    disabled={savingEdit}
                    onClick={closeEditDrawer}
                    aria-label="Закрыть окно редактирования"
                    className="p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-5 h-5" />
                  </MotionButton>
                </div>

                <motion.form
                  key={editShakeTick}
                  animate={editShakeTick > 0 ? shakeX : undefined}
                  onSubmit={handleSaveEdit}
                  className="flex-1 min-h-0 flex flex-col"
                >
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-7 py-5 space-y-4">
                <div>
                  <label
                    htmlFor="edit-title"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Название
                  </label>
                  <input
                    id="edit-title"
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Фотография товара
                  </span>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 flex items-center gap-3.5">
                    <div className="w-20 h-16 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                      {editPreviewSrc ? (
                        <FadeImage
                          src={editPreviewSrc}
                          alt={editTitle || editingItem.title}
                          referrerPolicy="no-referrer"
                          fallback={<Package className="w-6 h-6 text-slate-400" aria-hidden="true" />}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package className="w-6 h-6 text-slate-400" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                        {editPhotoEntries.length > 0
                          ? editPhotoEntries.length > 1
                            ? `Выбрано фото: ${editPhotoEntries.length}`
                            : editPhotoEntries[0].file.name
                          : 'Текущее фото'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor="edit-photo-input"
                          className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:border-[var(--brand)] hover:text-[var(--brand)] px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Заменить фото</span>
                          <input
                            id="edit-photo-input"
                            type="file"
                            accept="image/*"
                            multiple
                            disabled={savingEdit}
                            onChange={handleEditPhotoChange}
                            className="sr-only"
                          />
                        </label>
                        {editPhotoEntries.length > 0 && (
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={clearEditPhotos}
                            className="text-xs font-medium text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer disabled:opacity-50"
                          >
                            Сбросить
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {editPhotoError && (
                    <p role="alert" className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                      {editPhotoError}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="edit-category"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Категория
                    </label>
                    <CustomSelect
                      id="edit-category"
                      value={editCategory}
                      onChange={setEditCategory}
                      ariaLabel="Категория"
                      variant="field"
                      options={categories.map((c) => ({
                        value: c.id,
                        label: c.name,
                      }))}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-price"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Цена, сум (шаг 1 000)
                    </label>
                    <input
                      id="edit-price"
                      type="number"
                      required
                      min={1000}
                      step={1000}
                      inputMode="numeric"
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {(['new', 'used'] as const).map((cond) => {
                    const active = editCondition === cond;
                    return (
                      <MotionButton
                        key={cond}
                        type="button"
                        whileHover={undefined}
                        onClick={() => setEditCondition(cond)}
                        className={`relative rounded-xl border px-3 py-2 text-sm font-semibold transition-colors cursor-pointer overflow-hidden ${
                          active
                            ? 'border-[var(--brand)] text-[var(--brand)]'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="edit-condition-pill"
                            transition={SPRINGS.snappy}
                            className="absolute inset-0 bg-[var(--brand-soft)]"
                          />
                        )}
                        <span className="relative z-10">{cond === 'new' ? 'Новый' : 'Б/у'}</span>
                      </MotionButton>
                    );
                  })}
                </div>

                <div>
                  <label
                    htmlFor="edit-stock"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Количество, шт. (0 — распродано)
                  </label>
                  <input
                    id="edit-stock"
                    type="number"
                    required
                    min={0}
                    max={100000}
                    step={1}
                    inputMode="numeric"
                    value={editStock}
                    onChange={(e) => setEditStock(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-description"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Описание
                  </label>
                  <textarea
                    id="edit-description"
                    required
                    minLength={10}
                    maxLength={3000}
                    rows={4}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15"
                  />
                </div>

                <AnimatePresence>
                  {editError && (
                    <motion.p
                      variants={fadeIn}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      role="alert"
                      className="text-xs font-medium text-red-600 dark:text-red-400"
                    >
                      {editError}
                    </motion.p>
                  )}
                </AnimatePresence>

                  </div>

                  <div className="shrink-0 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-[#111827] px-5 sm:px-7 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] flex items-center justify-end gap-2.5">
                    <MotionButton
                      type="button"
                      disabled={savingEdit}
                      onClick={closeEditDrawer}
                      className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                    >
                      Отмена
                    </MotionButton>
                    <MotionButton
                      type="submit"
                      disabled={savingEdit}
                      className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white px-6 py-2.5 text-sm font-semibold cursor-pointer"
                    >
                      {savingEdit && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                      <span>{savingEdit ? 'Сохранение...' : 'Сохранить'}</span>
                    </MotionButton>
                  </div>
                </motion.form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </OverlayPortal>
    </motion.div>
  );
}
