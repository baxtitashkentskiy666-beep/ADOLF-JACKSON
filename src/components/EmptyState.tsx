import {motion, useInView, useReducedMotion} from 'motion/react';
import {useRef, type ReactNode} from 'react';
import {Link} from 'react-router-dom';
import {SPRINGS, fadeUpCompact, hoverButton, tapScale, useCanHover} from '../lib/motion';
import {MotionButton} from './MotionPrimitives';

interface EmptyStateProps {
  icon?: 'box' | 'search' | 'cart' | 'category' | 'heart';
  title: string;
  description: string;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
  secondaryAction?: ReactNode;
  compact?: boolean;
}

function EmptyGlyph({icon}: {icon: NonNullable<EmptyStateProps['icon']>}) {
  if (icon === 'heart') {
    return (
      <svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
        <circle cx="28" cy="28" r="28" fill="var(--brand-soft, #EFF6FF)" />
        <path
          d="M28 38.5C28 38.5 17.5 31.8 17.5 24.4C17.5 21.1 20.1 18.5 23.3 18.5C25.3 18.5 27.1 19.5 28 21.1C28.9 19.5 30.7 18.5 32.7 18.5C35.9 18.5 38.5 21.1 38.5 24.4C38.5 31.8 28 38.5 28 38.5Z"
          stroke="var(--brand, #0064D2)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (icon === 'search') {
    return (
      <svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
        <circle cx="28" cy="28" r="28" fill="var(--brand-soft, #EFF6FF)" />
        <circle cx="25.5" cy="25.5" r="9.5" stroke="var(--brand, #0064D2)" strokeWidth="2.2" />
        <path
          d="M32.5 32.5L38.5 38.5"
          stroke="var(--brand, #0064D2)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (icon === 'cart') {
    return (
      <svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
        <circle cx="28" cy="28" r="28" fill="var(--brand-soft, #EFF6FF)" />
        <path
          d="M16 19H19.5L22.2 32.2C22.4 33.2 23.3 34 24.4 34H36.8C37.8 34 38.7 33.3 39 32.3L41 24H20.5"
          stroke="var(--brand, #0064D2)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="25" cy="39" r="2" fill="var(--brand, #0064D2)" />
        <circle cx="36" cy="39" r="2" fill="var(--brand, #0064D2)" />
      </svg>
    );
  }
  if (icon === 'category') {
    return (
      <svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
        <circle cx="28" cy="28" r="28" fill="var(--brand-soft, #EFF6FF)" />
        <rect
          x="17"
          y="17"
          width="9"
          height="9"
          rx="2.5"
          stroke="var(--brand, #0064D2)"
          strokeWidth="2.2"
        />
        <rect
          x="30"
          y="17"
          width="9"
          height="9"
          rx="2.5"
          stroke="var(--brand, #0064D2)"
          strokeWidth="2.2"
        />
        <rect
          x="17"
          y="30"
          width="9"
          height="9"
          rx="2.5"
          stroke="var(--brand, #0064D2)"
          strokeWidth="2.2"
        />
        <circle cx="34.5" cy="34.5" r="4.5" stroke="var(--brand, #0064D2)" strokeWidth="2.2" />
      </svg>
    );
  }
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
      <circle cx="28" cy="28" r="28" fill="var(--brand-soft, #EFF6FF)" />
      <path
        d="M17 22L28 16L39 22V34L28 40L17 34V22Z"
        stroke="var(--brand, #0064D2)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M17 22L28 28L39 22"
        stroke="var(--brand, #0064D2)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M28 28V40" stroke="var(--brand, #0064D2)" strokeWidth="2.2" />
    </svg>
  );
}

export function EmptyState({
  icon = 'box',
  title,
  description,
  actionLabel,
  actionTo,
  onAction,
  secondaryAction,
  compact = false,
}: EmptyStateProps) {
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const isInView = useInView(rootRef, {amount: 0.2});

  const glyphAnimate =
    shouldReduceMotion || !isInView
      ? undefined
      : icon === 'search'
        ? {rotate: [-5, 5, -3, 3, 0], y: [0, -3, 0]}
        : icon === 'heart'
          ? {scale: [1, 1.08, 1]}
          : {y: [0, -6, 0]};

  const glyphTransition =
    icon === 'search'
      ? {duration: 2.8, repeat: Infinity, repeatDelay: 1, ease: 'easeInOut' as const}
      : icon === 'heart'
        ? {duration: 2.2, repeat: Infinity, repeatDelay: 0.6, ease: 'easeInOut' as const}
        : {duration: 2.8, repeat: Infinity, ease: 'easeInOut' as const};

  return (
    <motion.div
      ref={rootRef}
      variants={fadeUpCompact}
      initial="hidden"
      animate="visible"
      className={`season-card flex flex-col items-center justify-center text-center rounded-2xl border ${
        compact ? 'px-5 py-9' : 'px-6 py-14 sm:py-16'
      }`}
    >
      <motion.div
        animate={glyphAnimate}
        transition={glyphTransition}
        className="mb-4"
      >
        <EmptyGlyph icon={icon} />
      </motion.div>
      <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 text-balance max-w-md">
        {title}
      </h3>
      <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
        {description}
      </p>
      {(actionLabel || secondaryAction) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {actionLabel && actionTo && (
            <motion.div
              whileHover={hoverButton(canHover)}
              whileTap={tapScale}
              transition={SPRINGS.snappy}
            >
              <Link
                to={actionTo}
                className="inline-flex items-center justify-center rounded-full bg-[var(--brand-solid)] px-6 py-2.5 text-sm font-semibold text-white [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] transition-colors whitespace-nowrap shrink-0"
              >
                {actionLabel}
              </Link>
            </motion.div>
          )}
          {actionLabel && !actionTo && onAction && (
            <MotionButton
              type="button"
              onClick={onAction}
              className="inline-flex items-center justify-center rounded-full bg-[var(--brand-solid)] px-6 py-2.5 text-sm font-semibold text-white [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {actionLabel}
            </MotionButton>
          )}
          {secondaryAction}
        </div>
      )}
    </motion.div>
  );
}
