import {Heart} from 'lucide-react';
import {AnimatePresence, motion, useAnimate, useReducedMotion} from 'motion/react';
import {useEffect, useRef, useState, type MouseEvent} from 'react';
import {useFavorites} from '../context/FavoritesContext';

interface FavoriteButtonProps {
  productId: string;
  productTitle?: string;
  variant?: 'card' | 'detail';
  className?: string;
}

const SPARK_ANGLES = [0, 60, 120, 180, 240, 300];

export function FavoriteButton({
  productId,
  productTitle,
  variant = 'card',
  className = '',
}: FavoriteButtonProps) {
  const {isFavorite, toggleFavorite} = useFavorites();
  const liked = isFavorite(productId);
  const shouldReduceMotion = useReducedMotion();

  const [heartScope, animateHeart] = useAnimate<HTMLSpanElement>();
  const [burstId, setBurstId] = useState(0);
  const prevLikedRef = useRef(liked);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      prevLikedRef.current = liked;
      return;
    }

    if (prevLikedRef.current === liked) {
      return;
    }

    const becameLiked = !prevLikedRef.current && liked;
    prevLikedRef.current = liked;

    if (shouldReduceMotion) {
      return;
    }

    let cancelled = false;

    if (becameLiked) {
      setBurstId((prev) => prev + 1);
      const runLikeSequence = async () => {
        if (!heartScope.current || cancelled) return;
        await animateHeart(
          heartScope.current,
          {scale: 0.8},
          {duration: 0.08, ease: 'easeOut'},
        );
        if (!heartScope.current || cancelled) return;
        await animateHeart(
          heartScope.current,
          {scale: 1.3},
          {type: 'spring', stiffness: 500, damping: 15},
        );
        if (!heartScope.current || cancelled) return;
        await animateHeart(
          heartScope.current,
          {scale: 1},
          {type: 'spring', stiffness: 500, damping: 15},
        );
      };
      void runLikeSequence();
    } else {
      const runUnlikeSequence = async () => {
        if (!heartScope.current || cancelled) return;
        await animateHeart(
          heartScope.current,
          {scale: 0.84},
          {duration: 0.1, ease: 'easeOut'},
        );
        if (!heartScope.current || cancelled) return;
        await animateHeart(
          heartScope.current,
          {scale: 1},
          {type: 'spring', stiffness: 420, damping: 22},
        );
      };
      void runUnlikeSequence();
    }

    return () => {
      cancelled = true;
    };
  }, [liked, shouldReduceMotion, animateHeart, heartScope]);

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    void toggleFavorite(productId);
  };

  const label = liked
    ? `Убрать${productTitle ? ` «${productTitle}»` : ''} из избранного`
    : `Добавить${productTitle ? ` «${productTitle}»` : ''} в избранное`;

  const sparkRadius = variant === 'detail' ? 21 : 17;

  const heartElement = (
    <span className="relative inline-flex items-center justify-center">
      {!shouldReduceMotion && (
        <AnimatePresence>
          {burstId > 0 && (
            <span
              key={burstId}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              {SPARK_ANGLES.map((deg, idx) => {
                const rad = (deg * Math.PI) / 180;
                const tx = Math.cos(rad) * sparkRadius;
                const ty = Math.sin(rad) * sparkRadius;
                return (
                  <motion.span
                    key={deg}
                    initial={{x: 0, y: 0, scale: 0.5, opacity: 1}}
                    animate={{x: tx, y: ty, scale: 0, opacity: 0}}
                    exit={{opacity: 0}}
                    transition={{duration: 0.5, ease: 'easeOut'}}
                    className={`absolute w-1.5 h-1.5 rounded-full ${
                      idx % 2 === 0 ? 'bg-red-500' : 'bg-rose-400'
                    }`}
                  />
                );
              })}
            </span>
          )}
        </AnimatePresence>
      )}

      <motion.span ref={heartScope} className="inline-flex items-center justify-center">
        <Heart
          className={`w-[18px] h-[18px] transition-colors duration-200 ${
            liked
              ? 'text-red-500 fill-red-500'
              : 'text-slate-500 dark:text-slate-300 fill-transparent'
          }`}
          aria-hidden="true"
        />
      </motion.span>
    </span>
  );

  if (variant === 'detail') {
    return (
      <motion.button
        type="button"
        onClick={handleClick}
        aria-pressed={liked}
        aria-label={label}
        whileTap={shouldReduceMotion ? undefined : {scale: 0.97}}
        className={`inline-flex items-center justify-center gap-2 rounded-full border px-5 py-3.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
          liked
            ? 'border-red-200 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/35 text-red-600 dark:text-red-400 hover:bg-red-100/80 dark:hover:bg-red-950/55'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
        } ${className}`}
      >
        {heartElement}
        <span>{liked ? 'В избранном' : 'В избранное'}</span>
      </motion.button>
    );
  }

  return (
    <motion.button
      type="button"
      onClick={handleClick}
      aria-pressed={liked}
      aria-label={label}
      whileTap={shouldReduceMotion ? undefined : {scale: 0.97}}
      className={`w-9 h-9 rounded-full bg-white/90 dark:bg-slate-900/90 backdrop-blur-xs border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex items-center justify-center transition-colors hover:bg-white dark:hover:bg-slate-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${className}`}
    >
      {heartElement}
    </motion.button>
  );
}
