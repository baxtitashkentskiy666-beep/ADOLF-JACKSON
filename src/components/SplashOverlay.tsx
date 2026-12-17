import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useEffect, useState} from 'react';
import {EASE_SMOOTH, SPRINGS} from '../lib/motion';
import {MyBazarLogo} from './Logo';
import {OverlayPortal} from './OverlayPortal';

const SPLASH_KEY = 'mybazar_splash_seen';

export function SplashOverlay() {
  const shouldReduceMotion = useReducedMotion();
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      if (window.sessionStorage.getItem(SPLASH_KEY) === '1') {
        return false;
      }
      window.sessionStorage.setItem(SPLASH_KEY, '1');
      return true;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!visible) return;
    if (shouldReduceMotion) {
      setVisible(false);
      return;
    }

    let cancelled = false;
    const minWait = window.setTimeout(() => {
      if (!cancelled && document.readyState === 'complete') {
        setVisible(false);
      }
    }, 360);

    const maxWait = window.setTimeout(() => {
      if (!cancelled) {
        setVisible(false);
      }
    }, 780);

    const onLoad = () => {
      window.setTimeout(() => {
        if (!cancelled) setVisible(false);
      }, 180);
    };

    if (document.readyState !== 'complete') {
      window.addEventListener('load', onLoad, {once: true});
    }

    return () => {
      cancelled = true;
      window.clearTimeout(minWait);
      window.clearTimeout(maxWait);
      window.removeEventListener('load', onLoad);
    };
  }, [visible, shouldReduceMotion]);

  return (
    <OverlayPortal>
      <AnimatePresence>
        {visible && (
          <motion.div
            aria-hidden="true"
            initial={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.24, ease: EASE_SMOOTH}}
            className="fixed inset-0 z-[var(--z-splash)] flex items-center justify-center bg-white dark:bg-[#0B1120] pointer-events-none"
          >
            <motion.div
              initial={{scale: 0.9, opacity: 0}}
              animate={{scale: 1, opacity: 1}}
              exit={{scale: 1.04, opacity: 0}}
              transition={SPRINGS.snappy}
            >
              <MyBazarLogo />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </OverlayPortal>
  );
}
