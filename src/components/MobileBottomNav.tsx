import {Heart, Home, Info, LayoutGrid, ShoppingBag} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useState} from 'react';
import {NavLink} from 'react-router-dom';
import {useCart} from '../context/CartContext';
import {useFavorites} from '../context/FavoritesContext';
import {EASE_SMOOTH, SPRINGS} from '../lib/motion';

export function MobileBottomNav() {
  const {totalCount, cartPulseTick} = useCart();
  const {favoritesCount} = useFavorites();
  const shouldReduceMotion = useReducedMotion();

  const [prevCount, setPrevCount] = useState(totalCount);
  const [countDir, setCountDir] = useState<1 | -1>(1);
  const [countSeq, setCountSeq] = useState(0);

  if (totalCount !== prevCount) {
    setCountDir(totalCount > prevCount ? 1 : -1);
    setPrevCount(totalCount);
    setCountSeq((s) => s + 1);
  }

  return (
    <nav
      aria-label="Нижняя навигация"
      className="md:hidden fixed bottom-0 inset-x-0 z-[var(--z-header)] h-16 season-header-scrolled border-t grid grid-cols-5 pr-[var(--scrollbar-compensation,0px)]"
    >
      <NavLink
        to="/"
        end
        className={({isActive}) =>
          `relative flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium transition-colors active:scale-[0.95] ${
            isActive
              ? 'text-[var(--brand)]'
              : 'text-slate-500 dark:text-slate-400'
          }`
        }
      >
        {({isActive}) => (
          <>
            {isActive && (
              <motion.span
                layoutId="mobile-bottom-active-bar"
                transition={SPRINGS.snappy}
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[var(--brand)]"
              />
            )}
            <Home className="w-5 h-5" aria-hidden="true" />
            <span>Главная</span>
          </>
        )}
      </NavLink>

      <NavLink
        to="/catalog"
        className={({isActive}) =>
          `relative flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium transition-colors active:scale-[0.95] ${
            isActive
              ? 'text-[var(--brand)]'
              : 'text-slate-500 dark:text-slate-400'
          }`
        }
      >
        {({isActive}) => (
          <>
            {isActive && (
              <motion.span
                layoutId="mobile-bottom-active-bar"
                transition={SPRINGS.snappy}
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[var(--brand)]"
              />
            )}
            <LayoutGrid className="w-5 h-5" aria-hidden="true" />
            <span>Товары</span>
          </>
        )}
      </NavLink>

      <NavLink
        to="/favorites"
        className={({isActive}) =>
          `relative flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium transition-colors active:scale-[0.95] ${
            isActive
              ? 'text-[var(--brand)]'
              : 'text-slate-500 dark:text-slate-400'
          }`
        }
      >
        {({isActive}) => (
          <>
            {isActive && (
              <motion.span
                layoutId="mobile-bottom-active-bar"
                transition={SPRINGS.snappy}
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[var(--brand)]"
              />
            )}
            <div className="relative">
              <Heart className="w-5 h-5" aria-hidden="true" />
              {favoritesCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {favoritesCount > 99 ? '99+' : favoritesCount}
                </span>
              )}
            </div>
            <span>Избранное</span>
          </>
        )}
      </NavLink>

      <NavLink
        to="/cart"
        data-cart-target="true"
        className={({isActive}) =>
          `relative flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium transition-colors active:scale-[0.95] ${
            isActive
              ? 'text-[var(--brand)]'
              : 'text-slate-500 dark:text-slate-400'
          }`
        }
      >
        {({isActive}) => (
          <>
            {isActive && (
              <motion.span
                layoutId="mobile-bottom-active-bar"
                transition={SPRINGS.snappy}
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[var(--brand)]"
              />
            )}
            <div className="relative">
              <motion.span
                key={`m-cart-${cartPulseTick}`}
                initial={false}
                animate={
                  cartPulseTick > 0 && !shouldReduceMotion
                    ? {rotate: [0, -14, 12, -8, 4, 0], scale: [1, 1.15, 1]}
                    : undefined
                }
                transition={{duration: 0.42, ease: 'easeOut'}}
                className="inline-flex"
              >
                <ShoppingBag className="w-5 h-5" aria-hidden="true" />
              </motion.span>
              <AnimatePresence initial={false}>
                {totalCount > 0 && (
                  <motion.span
                    key="mobile-cart-badge"
                    initial={shouldReduceMotion ? {opacity: 0} : {scale: 0, opacity: 0}}
                    animate={{scale: 1, opacity: 1}}
                    exit={shouldReduceMotion ? {opacity: 0} : {scale: 0, opacity: 0}}
                    transition={shouldReduceMotion ? {duration: 0} : SPRINGS.bouncy}
                    className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-solid)] text-white text-[10px] font-bold flex items-center justify-center tabular-nums overflow-hidden"
                  >
                    <AnimatePresence mode="popLayout" initial={false} custom={countDir}>
                      <motion.span
                        key={countSeq}
                        custom={countDir}
                        variants={{
                          enter: (dir: 1 | -1) =>
                            shouldReduceMotion
                              ? {opacity: 0}
                              : {y: dir > 0 ? 7 : -7, scale: 0.85, opacity: 0},
                          center: {y: 0, scale: 1, opacity: 1},
                          exit: (dir: 1 | -1) =>
                            shouldReduceMotion
                              ? {opacity: 0}
                              : {y: dir > 0 ? -7 : 7, scale: 0.85, opacity: 0},
                        }}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        transition={
                          shouldReduceMotion ? {duration: 0} : {duration: 0.18, ease: EASE_SMOOTH}
                        }
                        className="inline-block leading-none"
                      >
                        {totalCount > 99 ? '99+' : totalCount}
                      </motion.span>
                    </AnimatePresence>
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
            <span>Корзина</span>
          </>
        )}
      </NavLink>

      <NavLink
        to="/about"
        className={({isActive}) =>
          `relative flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium transition-colors active:scale-[0.95] ${
            isActive
              ? 'text-[var(--brand)]'
              : 'text-slate-500 dark:text-slate-400'
          }`
        }
      >
        {({isActive}) => (
          <>
            {isActive && (
              <motion.span
                layoutId="mobile-bottom-active-bar"
                transition={SPRINGS.snappy}
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[var(--brand)]"
              />
            )}
            <Info className="w-5 h-5" aria-hidden="true" />
            <span>О нас</span>
          </>
        )}
      </NavLink>
    </nav>
  );
}
