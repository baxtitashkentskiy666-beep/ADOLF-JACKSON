import {Check, ChevronDown} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  SPRINGS,
  dropdownScaleIn,
  hoverButton,
  stagger,
  staggerListItem,
  tapScale,
  useCanHover,
} from '../lib/motion';
import {useEscapeKey} from '../lib/useOverlayLock';
import {OverlayPortal} from './OverlayPortal';

export interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
  variant?: 'pill' | 'field' | 'inline';
  align?: 'left' | 'right';
  valid?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  menuClassName?: string;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  width?: number;
  maxWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function CustomSelect({
  id,
  value,
  onChange,
  options,
  ariaLabel,
  variant = 'pill',
  align = 'left',
  valid = false,
  onOpenChange,
  className = '',
  menuClassName = '',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const canHover = useCanHover();

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0];

  const closeMenu = useCallback(() => setOpen(false), []);
  useEscapeKey(open, closeMenu);

  const updateCoords = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 8;

    const spaceBelow = vh - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const placement: 'bottom' | 'top' =
      spaceBelow < 180 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const availableY = placement === 'top' ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(108, Math.min(256, availableY - 12));

    const maxWidth =
      variant === 'field' ? Math.max(120, vw - margin * 2) : Math.min(280, vw - margin * 2);
    const width = variant === 'field' ? Math.min(rect.width, maxWidth) : undefined;
    const measuredW =
      width ?? Math.min(maxWidth, Math.max(rect.width, menuRef.current?.offsetWidth ?? 180));

    let left = align === 'right' ? rect.right - measuredW : rect.left;
    left = Math.max(margin, Math.min(left, vw - measuredW - margin));

    setCoords({
      top: placement === 'bottom' ? rect.bottom + gap : undefined,
      bottom: placement === 'top' ? vh - rect.top + gap : undefined,
      left,
      width,
      maxWidth,
      maxHeight,
      placement,
    });
  }, [align, variant]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  useEffect(() => {
    onOpenChange?.(open);
    if (open) {
      setFocusedIndex(selectedIndex >= 0 ? selectedIndex : 0);
    }
  }, [open, selectedIndex, onOpenChange]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updateCoords();
    const onViewportChange = () => updateCoords();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updateCoords, options.length]);

  const selectOption = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % Math.max(options.length, 1));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev - 1 + options.length) % Math.max(options.length, 1));
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const chosen = options[focusedIndex];
      if (chosen) {
        selectOption(chosen.value);
      }
    }
  };

  const triggerStyles =
    variant === 'pill'
      ? `inline-flex items-center justify-between gap-2.5 rounded-full border bg-white dark:bg-[#111827] px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap ${
          open
            ? 'border-[var(--brand)] ring-2 ring-[var(--brand)]/15'
            : 'border-slate-300 dark:border-slate-700 [@media(hover:hover)]:hover:border-slate-400 dark:[@media(hover:hover)]:hover:border-slate-600 [@media(hover:hover)]:hover:bg-slate-50/70 dark:[@media(hover:hover)]:hover:bg-slate-800'
        }`
      : variant === 'inline'
        ? `inline-flex items-center justify-between gap-2 rounded-full px-3 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap max-w-[200px] ${
            open
              ? 'text-[var(--brand)] bg-[var(--brand-soft)]'
              : 'text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-white [@media(hover:hover)]:hover:bg-slate-100/70 dark:[@media(hover:hover)]:hover:bg-slate-800'
          }`
        : `w-full inline-flex items-center justify-between gap-2.5 rounded-xl border bg-white dark:bg-[#0F172A] px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 transition-colors cursor-pointer ${
            open
              ? 'border-[var(--brand)] ring-2 ring-[var(--brand)]/15'
              : valid
                ? 'border-emerald-500/80 [@media(hover:hover)]:hover:border-emerald-600'
                : 'border-slate-300 dark:border-slate-700 [@media(hover:hover)]:hover:border-slate-400 dark:[@media(hover:hover)]:hover:border-slate-600'
          }`;

  return (
    <div ref={rootRef} className={`relative ${variant === 'field' ? 'w-full' : ''} ${className}`}>
      <motion.button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        whileHover={hoverButton(canHover)}
        whileTap={tapScale}
        transition={SPRINGS.snappy}
        className={triggerStyles}
      >
        <span className="truncate">{selectedOption?.label ?? ''}</span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {valid && <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
          <motion.span
            animate={{rotate: open ? 180 : 0}}
            transition={SPRINGS.snappy}
            className="inline-flex items-center justify-center"
          >
            <ChevronDown
              className={`w-4 h-4 transition-colors ${
                open ? 'text-[var(--brand)]' : 'text-slate-500 dark:text-slate-400'
              }`}
              aria-hidden="true"
            />
          </motion.span>
        </span>
      </motion.button>

      <OverlayPortal>
        <AnimatePresence>
          {open && (
            <motion.div
              ref={menuRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              variants={dropdownScaleIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              style={{
                position: 'fixed',
                top: coords?.top,
                bottom: coords?.bottom,
                left: coords?.left ?? 8,
                width: coords?.width,
                maxWidth: coords?.maxWidth ?? 'calc(100vw - 1rem)',
                transformOrigin: coords?.placement === 'top' ? 'bottom' : 'top',
              }}
              className={`z-[var(--z-popover)] rounded-2xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#111827] p-1.5 shadow-xl shadow-slate-900/10 dark:shadow-black/40 ${
                variant === 'field' ? '' : 'w-max'
              } ${menuClassName}`}
            >
              <motion.div
                variants={stagger(0.03)}
                initial="hidden"
                animate="visible"
                style={{maxHeight: coords?.maxHeight ?? 256}}
                className="overflow-y-auto overscroll-contain space-y-0.5"
              >
                {options.map((option, index) => {
                  const isSelected = option.value === value;
                  const isFocused = index === focusedIndex;
                  return (
                    <motion.button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      variants={index < 12 ? staggerListItem : undefined}
                      onMouseEnter={() => setFocusedIndex(index)}
                      onClick={() => selectOption(option.value)}
                      whileTap={tapScale}
                      className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                          : isFocused
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                            : 'text-slate-700 dark:text-slate-300 [@media(hover:hover)]:hover:bg-slate-100 dark:[@media(hover:hover)]:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate">{option.label}</span>
                      {isSelected && (
                        <Check className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                      )}
                    </motion.button>
                  );
                })}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </OverlayPortal>
    </div>
  );
}
