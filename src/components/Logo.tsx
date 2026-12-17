import {motion} from 'motion/react';
import {SPRINGS, useCanHover} from '../lib/motion';

export function MyBazarLogo({className = ''}: {className?: string}) {
  const canHover = useCanHover();

  return (
    <motion.span
      initial={false}
      whileHover={canHover ? 'hover' : undefined}
      whileTap={{scale: 0.95}}
      transition={SPRINGS.snappy}
      className={`inline-flex items-center gap-1.5 sm:gap-2.5 whitespace-nowrap shrink-0 select-none ${className}`}
    >
      <motion.svg
        width="34"
        height="34"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        variants={{
          hover: {rotate: -8, scale: 1.05},
        }}
        transition={SPRINGS.snappy}
        className="w-7 h-7 sm:w-[34px] sm:h-[34px] shrink-0"
      >
        {/* Bag body */}
        <rect x="4" y="10.5" width="28" height="22" rx="6.5" fill="var(--brand, #0064D2)" />
        {/* Dark/light rounded handle rising over the top edge */}
        <path
          d="M12.5 13.5V9.5C12.5 6.46243 14.9624 4 18 4C21.0376 4 23.5 6.46243 23.5 9.5V13.5"
          className="stroke-[#111827] dark:stroke-slate-100"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        {/* Bold white M inside the bag */}
        <path
          d="M11.6 25.8V17.4L18 22.3L24.4 17.4V25.8"
          stroke="white"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </motion.svg>
      <span className="font-display text-[17px] min-[360px]:text-[19px] sm:text-[26px] font-bold tracking-tight leading-none">
        <span className="text-[#111827] dark:text-slate-50">My</span>
        <span className="text-[var(--brand)]">Bazar</span>
      </span>
    </motion.span>
  );
}
