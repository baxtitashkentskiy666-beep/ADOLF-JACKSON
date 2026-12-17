import {ArrowUp} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useEffect, useState, type MouseEvent} from 'react';
import {Link, useLocation} from 'react-router-dom';
import {
  SPRINGS,
  VIEWPORT_ONCE,
  hoverButton,
  hoverSlideRight,
  stagger,
  staggerItem,
  tapScale,
  useCanHover,
} from '../lib/motion';
import {useTheme} from '../context/ThemeContext';
import {MyBazarLogo} from './Logo';
import {MotionTooltip} from './MotionPrimitives';

export function Footer() {
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();
  const {siteStyle} = useTheme();
  const location = useLocation();
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 400);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({top: 0, behavior: shouldReduceMotion ? 'auto' : 'smooth'});
  };

  const handleFooterLogoClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (location.pathname === '/' && !location.search && !location.hash) {
      e.preventDefault();
      window.scrollTo({top: 0, behavior: shouldReduceMotion ? 'auto' : 'smooth'});
    }
  };

  return (
    <>
      <footer className="relative z-[var(--z-content)] overflow-hidden border-t season-footer mt-16 pb-24 md:pb-12">
        <div className="relative z-[1] max-w-[1280px] mx-auto px-4 sm:px-6 py-12">
          <motion.div
            variants={stagger(0.08)}
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT_ONCE}
            className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12"
          >
            <motion.div variants={staggerItem} className="md:col-span-5 space-y-3">
              <Link
                to="/"
                onClick={handleFooterLogoClick}
                aria-label="MyBazar, на главную"
                className="inline-flex rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0F172A]"
              >
                <MyBazarLogo />
              </Link>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm leading-relaxed">
                Современный маркетплейс MyBazar для ежедневных и крупных покупок по всему
                Узбекистану. Прозрачные цены в сумах и удобный заказ онлайн.
              </p>
            </motion.div>

            <motion.div variants={staggerItem} className="md:col-span-2 space-y-3">
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Покупателям
              </h4>
              <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
                {[
                  {to: '/catalog', label: 'Каталог товаров'},
                  {to: '/cart', label: 'Корзина'},
                  {to: '/checkout', label: 'Оформление заказа'},
                ].map((item) => (
                  <motion.li
                    key={item.to}
                    whileHover={hoverSlideRight(canHover, 4)}
                    transition={SPRINGS.snappy}
                  >
                    <Link
                      to={item.to}
                      className="inline-block [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors link-underline-grow"
                    >
                      {item.label}
                    </Link>
                  </motion.li>
                ))}
              </ul>
            </motion.div>

            <motion.div variants={staggerItem} className="md:col-span-2 space-y-3">
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Площадка
              </h4>
              <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
                {[
                  {to: '/about', label: 'О магазине MyBazar'},
                  {to: '/about#delivery', label: 'Доставка и оплата'},
                  {to: '/about#protection', label: 'Гарантия защиты'},
                ].map((item) => (
                  <motion.li
                    key={item.to}
                    whileHover={hoverSlideRight(canHover, 4)}
                    transition={SPRINGS.snappy}
                  >
                    <Link
                      to={item.to}
                      className="inline-block [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors link-underline-grow"
                    >
                      {item.label}
                    </Link>
                  </motion.li>
                ))}
              </ul>
            </motion.div>

            <motion.div variants={staggerItem} className="md:col-span-3 space-y-3">
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Поддержка
              </h4>
              <div className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
                <p>Ташкент, ул. Амира Темура, 108</p>
                <p className="tabular-nums">+998 (71) 200-45-90</p>
                <p>support@mybazar.uz</p>
              </div>
            </motion.div>
          </motion.div>

          <div className="mt-10 pt-6 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
            <p>© 2026 MyBazar. Все права защищены.</p>
            <p>Валюта витрины: узбекский сум (UZS)</p>
          </div>
        </div>

        {/* Winter Snowdrift SVG at Footer Base */}
        {siteStyle === 'winter' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 sm:h-12 overflow-hidden select-none"
          >
            <svg
              viewBox="0 0 1440 48"
              preserveAspectRatio="none"
              className="w-full h-full"
              fill="none"
            >
              <path
                d="M0 28 C180 10 360 38 560 20 C760 4 980 34 1180 16 C1310 6 1390 18 1440 24 L1440 48 L0 48 Z"
                className="fill-sky-200/85 dark:fill-sky-400/20"
              />
              <path
                d="M0 35 C240 18 460 42 720 25 C980 12 1220 39 1440 27 L1440 48 L0 48 Z"
                className="fill-white dark:fill-sky-100/28"
              />
              <path
                d="M0 35 C240 18 460 42 720 25 C980 12 1220 39 1440 27"
                stroke="#7DD3FC"
                strokeOpacity="0.65"
                strokeWidth="1.5"
              />
            </svg>
          </div>
        )}
      </footer>

      {/* Scroll to Top Button (#70) with Tooltip (#128) */}
      <AnimatePresence>
        {showScrollTop && (
          <div className="fixed bottom-20 md:bottom-6 right-4 z-[var(--z-season-front)]">
            <MotionTooltip content="Наверх" position="top">
              <motion.button
                type="button"
                onClick={scrollToTop}
                aria-label="Наверх"
                initial={{opacity: 0, scale: 0.7}}
                animate={{opacity: 1, scale: 1}}
                exit={{opacity: 0, scale: 0.7}}
                whileHover={hoverButton(canHover)}
                whileTap={tapScale}
                transition={SPRINGS.snappy}
                className="w-11 h-11 rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white shadow-lg shadow-slate-900/20 flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
              >
                <ArrowUp className="w-5 h-5" aria-hidden="true" />
              </motion.button>
            </MotionTooltip>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
