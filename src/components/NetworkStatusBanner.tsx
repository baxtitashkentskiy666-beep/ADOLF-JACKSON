import {WifiOff} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useEffect, useState} from 'react';
import {topBannerSlide} from '../lib/motion';
import {OverlayPortal} from './OverlayPortal';

export function NetworkStatusBanner() {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  useEffect(() => {
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);

    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  return (
    <OverlayPortal>
      <AnimatePresence>
        {isOffline && (
          <motion.div
            role="status"
            aria-live="assertive"
            variants={topBannerSlide}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed top-0 inset-x-0 z-[var(--z-toast)] flex justify-center px-4 pt-2 pointer-events-none"
          >
            <div className="inline-flex items-center gap-2 rounded-full bg-slate-900 dark:bg-red-950 text-white border border-slate-700 dark:border-red-800 px-4 py-1.5 text-xs font-semibold shadow-lg pointer-events-auto">
              <WifiOff className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
              <span>Нет соединения</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </OverlayPortal>
  );
}
