import {doc, serverTimestamp, Timestamp, writeBatch} from 'firebase/firestore';
import {Check, ImagePlus, Loader2, Trash2, UserPlus} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent} from 'react';
import {Link} from 'react-router-dom';
import {CustomSelect} from '../components/CustomSelect';
import {
  MotionButton,
  ShimmerBlock,
  SlidingValue,
  SvgCheckmark,
} from '../components/MotionPrimitives';
import {useAuth} from '../context/AuthContext';
import {useCatalog} from '../context/CatalogContext';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {
  EASE_SMOOTH,
  SPRINGS,
  fadeIn,
  fadeUpCompact,
  hoverButton,
  scaleIn,
  shakeX,
  tapScale,
  useCanHover,
} from '../lib/motion';
import {formatUzs} from '../utils/format';
import {create14DayExpiryDate, normalizeProductCategory} from '../utils/firestoreProducts';
import {processProductPhotoFile} from '../utils/productPhotos';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTOS_COUNT = 5;
const HIGHLIGHT_LISTING_KEY = 'mybazar_highlighted_listing_id';

interface SelectedPhotoEntry {
  key: string;
  file: File;
  previewUrl: string;
}

const PUBLISH_CONFETTI = [
  {x: -64, y: -58, r: -45, color: '#0064D2'},
  {x: -44, y: -82, r: 30, color: '#10B981'},
  {x: -18, y: -90, r: -25, color: '#F59E0B'},
  {x: 16, y: -92, r: 40, color: '#3B82F6'},
  {x: 48, y: -78, r: -35, color: '#EC4899'},
  {x: 68, y: -52, r: 50, color: '#10B981'},
  {x: -76, y: -22, r: 20, color: '#F59E0B'},
  {x: 78, y: -18, r: -40, color: '#0064D2'},
  {x: -52, y: 24, r: 35, color: '#EC4899'},
  {x: 54, y: 26, r: -30, color: '#3B82F6'},
  {x: -24, y: -44, r: 65, color: '#8B5CF6'},
  {x: 28, y: -46, r: -60, color: '#F59E0B'},
];

export function SellPage() {
  const {user, authReady, authBusy, openAuthModal} = useAuth();
  const {categories} = useCatalog();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();

  const [title, setTitle] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('1');
  const [condition, setCondition] = useState<'new' | 'used'>('new');
  const [sellerName, setSellerName] = useState('');
  const [sellerPhone, setSellerPhone] = useState('');

  const [photoEntries, setPhotoEntries] = useState<SelectedPhotoEntry[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [publishBurst, setPublishBurst] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [shakeTick, setShakeTick] = useState(0);

  const burstTimerRef = useRef<number | null>(null);
  const submittingRef = useRef(false);
  const pendingProductIdRef = useRef<string | null>(null);
  const photoEntriesRef = useRef<SelectedPhotoEntry[]>([]);

  useEffect(() => {
    photoEntriesRef.current = photoEntries;
  }, [photoEntries]);

  useEffect(() => {
    if (user?.displayName && !sellerName) {
      setSellerName(user.displayName);
    }
  }, [user, sellerName]);

  useEffect(() => {
    if (categories.length > 0 && !selectedCategory) {
      setSelectedCategory(categories[0].slug || categories[0].id);
    }
  }, [categories, selectedCategory]);

  useEffect(() => {
    return () => {
      for (const entry of photoEntriesRef.current) {
        URL.revokeObjectURL(entry.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!submitting) {
      setUploadProgress(0);
      return;
    }
    setUploadProgress(18);
    const id = window.setInterval(() => {
      setUploadProgress((prev) => (prev < 88 ? Math.min(88, prev + 11) : prev));
    }, 150);
    return () => window.clearInterval(id);
  }, [submitting]);

  const triggerShake = () => setShakeTick((n) => n + 1);

  const applyPhotoFiles = (fileList: FileList | null | undefined, append = false): boolean => {
    if (!fileList || fileList.length === 0) return false;

    const incomingFiles = Array.from(fileList);
    for (const file of incomingFiles) {
      if (!file.type.startsWith('image/')) {
        setPhotoError('Можно загрузить только файл изображения (JPG, PNG, WEBP, GIF).');
        triggerShake();
        return false;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        setPhotoError('Размер изображения превышает 5 МБ. Выберите файл поменьше.');
        triggerShake();
        return false;
      }
    }

    const baseList = append ? photoEntriesRef.current : [];
    const availableSlots = MAX_PHOTOS_COUNT - baseList.length;
    if (availableSlots <= 0) {
      setPhotoError(`Можно прикрепить не более ${MAX_PHOTOS_COUNT} фотографий.`);
      triggerShake();
      return false;
    }

    const accepted = incomingFiles.slice(0, availableSlots);
    const nextAdded: SelectedPhotoEntry[] = accepted.map((file) => ({
      key: `${file.name}-${file.size}-${crypto.randomUUID()}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));

    if (!append) {
      for (const prev of photoEntriesRef.current) {
        URL.revokeObjectURL(prev.previewUrl);
      }
    }

    setPhotoError(null);
    setPhotoEntries([...baseList, ...nextAdded]);
    if (incomingFiles.length > availableSlots) {
      setPhotoError(`Добавлены первые ${availableSlots} фото (максимум ${MAX_PHOTOS_COUNT}).`);
    }
    return true;
  };

  const handlePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const append = photoEntriesRef.current.length > 0;
    if (!applyPhotoFiles(e.target.files, append)) {
      e.target.value = '';
    } else {
      e.target.value = '';
    }
  };

  const handlePhotoDragOver = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingPhoto) setIsDraggingPhoto(true);
  };

  const handlePhotoDragLeave = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPhoto(false);
  };

  const handlePhotoDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPhoto(false);
    applyPhotoFiles(e.dataTransfer.files, false);
  };

  const removePhotoAt = (key: string) => {
    setPhotoEntries((prev) => {
      const target = prev.find((item) => item.key === key);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.key !== key);
    });
    setPhotoError(null);
  };

  const clearPhotos = () => {
    for (const entry of photoEntriesRef.current) {
      URL.revokeObjectURL(entry.previewUrl);
    }
    setPhotoEntries([]);
    setPhotoError(null);
  };

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setPrice('');
    setStock('1');
    setCondition('new');
    setSellerPhone('');
    clearPhotos();
    pendingProductIdRef.current = null;
    submittingRef.current = false;
    setSubmitError(null);
    setPublishBurst(false);
    setSubmittedSuccess(false);
  };

  const titleValid = title.trim().length >= 3 && title.trim().length <= 120;
  const numericPriceCheck = Number(price.replace(/\s+/g, ''));
  const priceValid =
    price.trim().length > 0 &&
    Number.isFinite(numericPriceCheck) &&
    numericPriceCheck >= 1000 &&
    numericPriceCheck <= 1_000_000_000_000;
  const numericStockCheck = Number(stock);
  const stockValid =
    Number.isInteger(numericStockCheck) && numericStockCheck >= 1 && numericStockCheck <= 100_000;
  const descValid = description.trim().length >= 10 && description.trim().length <= 3000;
  const sellerNameValid = sellerName.trim().length >= 2 && sellerName.trim().length <= 80;
  const sellerDigits = sellerPhone.trim().replace(/\D/g, '');
  const sellerPhoneValid =
    sellerDigits.length >= 7 && sellerDigits.length <= 18 && sellerPhone.trim().length <= 30;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || submittingRef.current || publishBurst || submittedSuccess) return;
    setSubmitError(null);
    setPhotoError(null);

    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const trimmedSellerName = sellerName.trim();
    const trimmedSellerPhone = sellerPhone.trim();

    if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
      setSubmitError('Название должно содержать от 3 до 120 символов.');
      triggerShake();
      return;
    }

    const rawCategory = selectedCategory || categories[0]?.slug || categories[0]?.id || '';
    if (!rawCategory) {
      setSubmitError('Выберите категорию товара из списка.');
      triggerShake();
      return;
    }

    if (trimmedDescription.length < 10 || trimmedDescription.length > 3000) {
      setSubmitError('Описание должно содержать от 10 до 3000 символов.');
      triggerShake();
      return;
    }

    const numericPrice = Number(price.replace(/\s+/g, ''));
    if (!Number.isFinite(numericPrice) || numericPrice <= 0 || numericPrice > 1_000_000_000_000) {
      setSubmitError('Укажите корректную цену в сумах.');
      triggerShake();
      return;
    }

    const numericStock = Math.floor(Number(stock));
    if (!Number.isFinite(numericStock) || numericStock < 1 || numericStock > 100_000) {
      setSubmitError('Укажите количество товара от 1 до 100 000 шт.');
      triggerShake();
      return;
    }

    if (trimmedSellerName.length < 2 || trimmedSellerName.length > 80) {
      setSubmitError('Укажите имя продавца (от 2 символов).');
      triggerShake();
      return;
    }

    const digitsOnly = trimmedSellerPhone.replace(/\D/g, '');
    if (digitsOnly.length < 7 || digitsOnly.length > 18 || trimmedSellerPhone.length > 30) {
      setSubmitError('Укажите корректный номер телефона продавца.');
      triggerShake();
      return;
    }

    if (photoEntries.length === 0) {
      setPhotoError('Прикрепите фотографию товара (до 5 МБ).');
      triggerShake();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const processedPhotos = await Promise.all(
        photoEntries.map((entry) => processProductPhotoFile(entry.file)),
      );

      const normalizedCat = normalizeProductCategory(rawCategory, rawCategory);
      const categoryId = normalizedCat.categoryId;
      const categoryName = normalizedCat.categoryName;

      const productId = pendingProductIdRef.current ?? `item-${crypto.randomUUID()}`;
      pendingProductIdRef.current = productId;

      const batch = writeBatch(db);
      const productRef = doc(db, 'products', productId);
      const contactRef = doc(db, 'products', productId, 'private', 'contact');

      batch.set(productRef, {
        id: productId,
        title: trimmedTitle,
        price: Math.round(numericPrice),
        currency: 'UZS',
        categoryId,
        categoryName,
        thumb: processedPhotos[0].thumb,
        description: trimmedDescription,
        sellerName: trimmedSellerName,
        sellerUid: user.uid,
        stock: numericStock,
        condition,
        deliveryText: 'Доставка по согласованию с продавцом',
        is_active: false,
        status: 'pending',
        hasSellerPhone: true,
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromDate(create14DayExpiryDate()),
      });

      batch.set(contactRef, {
        sellerUid: user.uid,
        sellerName: trimmedSellerName,
        seller_phone: trimmedSellerPhone,
        createdAt: serverTimestamp(),
      });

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

      try {
        await batch.commit();
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.CREATE, `products/${productId}`);
        } catch {
          // Structured error logged for diagnostics; keep user-facing message friendly
        }
        throw new Error('Не удалось сохранить объявление. Попробуйте ещё раз.');
      }

      pendingProductIdRef.current = null;
      setUploadProgress(100);
      try {
        window.sessionStorage.setItem(HIGHLIGHT_LISTING_KEY, productId);
      } catch {
        // Ignore restricted sessionStorage
      }
      setSubmitting(false);
      submittingRef.current = false;
      setPublishBurst(true);
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
      }
      burstTimerRef.current = window.setTimeout(() => {
        setPublishBurst(false);
        setSubmittedSuccess(true);
        clearPhotos();
        burstTimerRef.current = null;
      }, shouldReduceMotion ? 160 : 720);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Ошибка при отправке объявления',
      );
      triggerShake();
      setSubmitting(false);
      submittingRef.current = false;
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 py-12">
        <ShimmerBlock className="h-64 rounded-3xl border border-slate-200 dark:border-slate-800" />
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
            Войдите, чтобы подать объявление
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Зарегистрируйтесь с никнеймом и паролем или войдите через Google — это защищает
            площадку от спама.
          </p>
          <MotionButton
            type="button"
            disabled={authBusy}
            onClick={() => openAuthModal('register')}
            className="w-full rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white font-semibold text-sm py-3.5 px-6 transition-colors cursor-pointer"
          >
            Регистрация / Войти
          </MotionButton>
        </motion.div>
      </div>
    );
  }

  if (submittedSuccess) {
    return (
      <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 py-12">
        <motion.div
          variants={scaleIn}
          initial="hidden"
          animate="visible"
          className="season-card rounded-3xl border p-8 sm:p-10 text-center space-y-5"
        >
          <div className="flex items-center justify-center gap-3">
            <motion.div
              initial={{scale: 0.7, opacity: 0}}
              animate={{scale: 1, opacity: 1}}
              transition={SPRINGS.bouncy}
              className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center"
            >
              <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                <motion.path
                  d="M5 13l4 4L19 7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{pathLength: 0, opacity: 0}}
                  animate={{pathLength: 1, opacity: 1}}
                  transition={{duration: 0.35, delay: 0.1, ease: EASE_SMOOTH}}
                />
              </svg>
            </motion.div>

            {/* Moderation Clock SVG with smoothly rotating hand (#92) */}
            <div className="w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <line x1="12" y1="12" x2="12" y2="7.5" strokeLinecap="round" />
                <motion.line
                  x1="12"
                  y1="12"
                  x2="15.5"
                  y2="12"
                  strokeLinecap="round"
                  style={{originX: '12px', originY: '12px'}}
                  animate={shouldReduceMotion ? undefined : {rotate: 360}}
                  transition={{duration: 6, repeat: Infinity, ease: 'linear'}}
                />
              </svg>
            </div>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
            Объявление отправлено на проверку
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto">
            После одобрения модератором ваш товар появится в MyBazar с ценой в сумах.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
              <Link
                to="/"
                className="inline-block rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm px-7 py-3 transition-colors"
              >
                На главную
              </Link>
            </motion.div>
            <MotionButton
              type="button"
              onClick={resetForm}
              className="rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-sm px-6 py-3 transition-colors cursor-pointer"
            >
              Подать ещё одно
            </MotionButton>
          </div>
        </motion.div>
      </div>
    );
  }

  const primaryPhoto = photoEntries[0];

  return (
    <motion.div
      variants={fadeUpCompact}
      initial="hidden"
      animate="visible"
      className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10"
    >
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
          Подать объявление
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          Заполните информацию о товаре — объявление поступит в Firestore на проверку перед
          публикацией в каталоге.
        </p>
      </div>

      <motion.form
        key={shakeTick}
        animate={shakeTick > 0 ? shakeX : undefined}
        onSubmit={handleSubmit}
        className="mt-8 space-y-6"
      >
        <div className="season-card rounded-3xl border p-6 sm:p-8 space-y-5">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            О товаре
          </h2>

          <div>
            <label
              htmlFor="sell-title"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Название товара
            </label>
            <div className="relative">
              <input
                id="sell-title"
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Например: Смартфон, кофеварка или велосипед"
                className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 transition-colors ${
                  titleValid
                    ? 'border-emerald-500/80 focus:border-emerald-600'
                    : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                }`}
              />
              {titleValid && (
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                  <SvgCheckmark />
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="sell-category"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Категория
              </label>
              <CustomSelect
                id="sell-category"
                value={selectedCategory || (categories[0]?.slug ?? categories[0]?.id ?? '')}
                onChange={setSelectedCategory}
                ariaLabel="Категория"
                variant="field"
                options={categories.map((cat) => ({
                  value: cat.slug || cat.id,
                  label: cat.name,
                }))}
              />
            </div>

            <div>
              <label
                htmlFor="sell-price"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Цена, сум (шаг 1 000)
              </label>
              <div className="relative">
                <input
                  id="sell-price"
                  type="number"
                  required
                  min={1000}
                  step={1000}
                  inputMode="numeric"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="Например: 850000"
                  className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-16 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 tabular-nums transition-colors ${
                    priceValid
                      ? 'border-emerald-500/80 focus:border-emerald-600'
                      : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                  }`}
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-none">
                  <motion.span
                    key={price ? 'has-price' : 'no-price'}
                    animate={
                      !shouldReduceMotion && price.length > 0
                        ? {scale: [1, 1.14, 1]}
                        : {scale: 1}
                    }
                    transition={{duration: 0.28, ease: 'easeOut'}}
                    className="text-xs font-medium text-slate-400 dark:text-slate-500"
                  >
                    сум
                  </motion.span>
                  {priceValid && <SvgCheckmark />}
                </div>
              </div>
              {priceValid && (
                <motion.p
                  key={numericPriceCheck}
                  initial={shouldReduceMotion ? false : {opacity: 0, y: -2}}
                  animate={{opacity: 1, y: 0}}
                  transition={{duration: 0.16}}
                  className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums"
                >
                  {formatUzs(numericPriceCheck)}
                </motion.p>
              )}
            </div>

            <div>
              <label
                htmlFor="sell-stock"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Количество, шт.
              </label>
              <div className="relative">
                <input
                  id="sell-stock"
                  type="number"
                  required
                  min={1}
                  max={100000}
                  step={1}
                  inputMode="numeric"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  placeholder="1"
                  className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 tabular-nums transition-colors ${
                    stockValid
                      ? 'border-emerald-500/80 focus:border-emerald-600'
                      : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                  }`}
                />
                {stockValid && (
                  <Check
                    className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              Состояние
            </span>
            <div className="grid grid-cols-2 gap-3">
              {(['new', 'used'] as const).map((cond) => {
                const active = condition === cond;
                return (
                  <MotionButton
                    key={cond}
                    type="button"
                    whileHover={undefined}
                    onClick={() => setCondition(cond)}
                    className={`relative rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer overflow-hidden ${
                      active
                        ? 'border-[var(--brand)] text-[var(--brand)]'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="sell-condition-pill"
                        transition={SPRINGS.snappy}
                        className="absolute inset-0 bg-[var(--brand-soft)]"
                      />
                    )}
                    <span className="relative z-10">{cond === 'new' ? 'Новый' : 'Б/у'}</span>
                  </MotionButton>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="sell-description"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Описание
            </label>
            <div className="relative">
              <textarea
                id="sell-description"
                required
                minLength={10}
                maxLength={3000}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Опишите состояние, комплектацию, характеристики и условия передачи товара"
                className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 transition-colors ${
                  descValid
                    ? 'border-emerald-500/80 focus:border-emerald-600'
                    : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                }`}
              />
              {descValid && (
                <span className="absolute right-3.5 top-3.5 pointer-events-none">
                  <SvgCheckmark />
                </span>
              )}
            </div>
            {/* Description character counter (#88) */}
            <div className="mt-1.5 flex items-center justify-end text-xs tabular-nums">
              <span
                className={`inline-flex items-center gap-1 transition-colors duration-200 ${
                  description.length >= 2700
                    ? 'font-semibold text-red-600 dark:text-red-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                <SlidingValue value={description.length} />
                <span>/ 3000</span>
              </span>
            </div>
          </div>

          <motion.div layout={!shouldReduceMotion}>
            <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Фотография товара (до 5 МБ)
            </span>

            <AnimatePresence mode="wait" initial={false}>
              {primaryPhoto ? (
                <motion.div
                  key="photo-preview"
                  layout={!shouldReduceMotion}
                  initial={shouldReduceMotion ? {opacity: 0} : {opacity: 0, scale: 0.8}}
                  animate={{opacity: 1, scale: 1}}
                  exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, scale: 0.8}}
                  transition={SPRINGS.snappy}
                  className="relative rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 space-y-3"
                >
                  <div className="flex items-center gap-4">
                    <div className="relative w-24 h-24 shrink-0">
                      <img
                        src={primaryPhoto.previewUrl}
                        alt="Предпросмотр фото товара"
                        className="w-24 h-24 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
                      />
                      {/* Circular SVG Upload Progress Ring (#87) */}
                      <AnimatePresence>
                        {submitting && (
                          <motion.div
                            initial={{opacity: 0}}
                            animate={{opacity: 1}}
                            exit={{opacity: 0}}
                            className="absolute inset-0 rounded-xl bg-slate-900/55 flex items-center justify-center"
                          >
                            <svg viewBox="0 0 44 44" className="w-11 h-11 -rotate-90" aria-hidden="true">
                              <circle
                                cx="22"
                                cy="22"
                                r="17"
                                fill="none"
                                stroke="rgba(255,255,255,0.28)"
                                strokeWidth="3.5"
                              />
                              <motion.circle
                                cx="22"
                                cy="22"
                                r="17"
                                fill="none"
                                stroke="#FFFFFF"
                                strokeWidth="3.5"
                                strokeLinecap="round"
                                initial={{pathLength: 0.12}}
                                animate={{pathLength: Math.max(0.12, uploadProgress / 100)}}
                                transition={{duration: 0.25, ease: 'easeOut'}}
                              />
                            </svg>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {photoEntries.length > 1
                          ? `${primaryPhoto.file.name} (+ ещё ${photoEntries.length - 1})`
                          : primaryPhoto.file.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {(primaryPhoto.file.size / (1024 * 1024)).toFixed(2)} МБ
                      </p>
                    </div>
                    {photoEntries.length < MAX_PHOTOS_COUNT && (
                      <label
                        htmlFor="sell-photo-add"
                        className="inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[var(--brand)] hover:text-[var(--brand)] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                      >
                        <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Добавить</span>
                        <input
                          id="sell-photo-add"
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={submitting}
                          onChange={handlePhotoChange}
                          className="sr-only"
                        />
                      </label>
                    )}
                    <MotionButton
                      type="button"
                      disabled={submitting}
                      onClick={clearPhotos}
                      aria-label="Удалить фото"
                      className="p-2 rounded-full text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </MotionButton>
                  </div>

                  {photoEntries.length > 1 && (
                    <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-800">
                      {photoEntries.map((entry, idx) => (
                        <div key={entry.key} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                          <img
                            src={entry.previewUrl}
                            alt={`Фото ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => removePhotoAt(entry.key)}
                            aria-label={`Удалить фото ${idx + 1}`}
                            className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-900/70 text-white flex items-center justify-center hover:bg-red-600 transition-colors cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              ) : (
                <motion.label
                  key="photo-dropzone"
                  layout={!shouldReduceMotion}
                  htmlFor="sell-photo"
                  onDragEnter={handlePhotoDragOver}
                  onDragOver={handlePhotoDragOver}
                  onDragLeave={handlePhotoDragLeave}
                  onDrop={handlePhotoDrop}
                  initial={shouldReduceMotion ? {opacity: 0} : {opacity: 0, scale: 0.96}}
                  animate={{
                    opacity: 1,
                    scale: isDraggingPhoto && !shouldReduceMotion ? 1.02 : 1,
                  }}
                  exit={{opacity: 0, scale: 0.96}}
                  transition={SPRINGS.snappy}
                  className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center cursor-pointer transition-colors ${
                    isDraggingPhoto
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)]/70'
                      : 'border-slate-300 dark:border-slate-700 hover:border-[var(--brand)] bg-slate-50/70 dark:bg-slate-900/50'
                  }`}
                >
                  <ImagePlus className="w-8 h-8 text-[var(--brand)] mb-2" aria-hidden="true" />
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {isDraggingPhoto ? 'Отпустите изображение для загрузки' : 'Выберите изображение'}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Только изображения JPG, PNG, WEBP или GIF размером до 5 МБ
                  </span>
                  <input
                    id="sell-photo"
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handlePhotoChange}
                    className="sr-only"
                  />
                </motion.label>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {photoError && (
                <motion.p
                  variants={fadeIn}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  role="alert"
                  className="mt-2 text-xs font-medium text-red-600 dark:text-red-400"
                >
                  {photoError}
                </motion.p>
              )}
            </AnimatePresence>
          </motion.div>
        </div>

        <div className="season-card rounded-3xl border p-6 sm:p-8 space-y-5">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            Контакты продавца
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Номер телефона сохраняется в закрытом разделе и доступен только модераторам.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="sell-seller-name"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Имя продавца
              </label>
              <div className="relative">
                <input
                  id="sell-seller-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={sellerName}
                  onChange={(e) => setSellerName(e.target.value)}
                  placeholder="Как к вам обращаться"
                  className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 transition-colors ${
                    sellerNameValid
                      ? 'border-emerald-500/80 focus:border-emerald-600'
                      : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                  }`}
                />
                {sellerNameValid && (
                  <Check
                    className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="sell-seller-phone"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Телефон продавца
              </label>
              <div className="relative">
                <input
                  id="sell-seller-phone"
                  type="tel"
                  required
                  minLength={7}
                  maxLength={30}
                  value={sellerPhone}
                  onChange={(e) => setSellerPhone(e.target.value)}
                  placeholder="+998 90 123 45 67"
                  className={`w-full rounded-xl border bg-white dark:bg-[#0F172A] pl-4 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 tabular-nums transition-colors ${
                    sellerPhoneValid
                      ? 'border-emerald-500/80 focus:border-emerald-600'
                      : 'border-slate-300 dark:border-slate-700 focus:border-[var(--brand)]'
                  }`}
                />
                {sellerPhoneValid && (
                  <Check
                    className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence>
          {submitError && (
            <motion.div
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              role="alert"
              className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {submitError}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
            <Link
              to="/"
              className="inline-block rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-sm px-6 py-3 transition-colors"
            >
              Отмена
            </Link>
          </motion.div>
          <div className="relative">
            {publishBurst && !shouldReduceMotion && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
              >
                {PUBLISH_CONFETTI.map((p, i) => (
                  <motion.span
                    key={i}
                    initial={{x: 0, y: 0, scale: 0.4, opacity: 1, rotate: 0}}
                    animate={{x: p.x, y: p.y, scale: [1, 1, 0.7], opacity: 0, rotate: p.r}}
                    transition={{duration: 0.75, ease: 'easeOut'}}
                    style={{backgroundColor: p.color}}
                    className="absolute w-2 h-2 rounded-xs"
                  />
                ))}
              </div>
            )}
            <MotionButton
              type="submit"
              disabled={submitting || publishBurst}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-80 text-white font-semibold text-sm px-8 py-3 transition-colors cursor-pointer"
            >
              {publishBurst ? (
                <Check className="w-4 h-4 text-emerald-200" aria-hidden="true" />
              ) : (
                submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              )}
              <span>
                {publishBurst ? 'Опубликовано' : submitting ? 'Отправка...' : 'Отправить на проверку'}
              </span>
            </MotionButton>
          </div>
        </div>
      </motion.form>
    </motion.div>
  );
}
