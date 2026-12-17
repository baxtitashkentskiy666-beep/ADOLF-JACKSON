import {useEffect, useState} from 'react';
import type {Transition, Variants} from 'motion/react';

export const EASE_SMOOTH = [0.22, 1, 0.36, 1] as const;

export const SPRINGS = {
  snappy: {type: 'spring', stiffness: 460, damping: 24} satisfies Transition,
  bouncy: {type: 'spring', stiffness: 480, damping: 16} satisfies Transition,
  gentle: {type: 'spring', stiffness: 400, damping: 25} satisfies Transition,
  stiff: {type: 'spring', stiffness: 500, damping: 20} satisfies Transition,
} as const;

export const VIEWPORT_ONCE = {
  once: true,
  amount: 0.12,
} as const;

export const fadeUp: Variants = {
  hidden: {opacity: 0, y: 24},
  visible: {
    opacity: 1,
    y: 0,
    transition: {duration: 0.34, ease: EASE_SMOOTH},
  },
};

export const fadeUpCompact: Variants = {
  hidden: {opacity: 0, y: 12},
  visible: {
    opacity: 1,
    y: 0,
    transition: {duration: 0.26, ease: EASE_SMOOTH},
  },
};

export const fadeIn: Variants = {
  hidden: {opacity: 0},
  visible: {
    opacity: 1,
    transition: {duration: 0.22, ease: 'easeOut'},
  },
  exit: {
    opacity: 0,
    transition: {duration: 0.16, ease: 'easeIn'},
  },
};

export const scaleIn: Variants = {
  hidden: {opacity: 0, scale: 0.95, y: 8},
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {duration: 0.22, ease: EASE_SMOOTH},
  },
  exit: {
    opacity: 0,
    scale: 0.95,
    y: 6,
    transition: {duration: 0.16, ease: 'easeIn'},
  },
};

export const chipScaleIn: Variants = {
  hidden: {opacity: 0, scale: 0.8},
  visible: {
    opacity: 1,
    scale: 1,
    transition: SPRINGS.snappy,
  },
  exit: {
    opacity: 0,
    scale: 0.8,
    transition: {duration: 0.15, ease: 'easeIn'},
  },
};

export const dropdownScaleIn: Variants = {
  hidden: {opacity: 0, scale: 0.96, y: -8},
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {duration: 0.18, ease: EASE_SMOOTH},
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: -8,
    transition: {duration: 0.14, ease: 'easeIn'},
  },
};

export const stagger = (staggerChildren = 0.05, delayChildren = 0): Variants => ({
  hidden: {},
  visible: {
    transition: {
      staggerChildren,
      delayChildren,
    },
  },
});

export const staggerItem: Variants = {
  hidden: {opacity: 0, y: 16},
  visible: {
    opacity: 1,
    y: 0,
    transition: {duration: 0.28, ease: EASE_SMOOTH},
  },
};

export const staggerListItem: Variants = {
  hidden: {opacity: 0, x: -6},
  visible: {
    opacity: 1,
    x: 0,
    transition: {duration: 0.18, ease: EASE_SMOOTH},
  },
};

export const shakeX = {
  x: [0, -7, 7, -5, 5, -2, 2, 0],
  transition: {duration: 0.35, ease: 'easeInOut' as const},
};

export const tapScale = {
  scale: 0.97,
} as const;

export const tapScaleCompact = {
  scale: 0.9,
} as const;

export const hoverButton = (canHover: boolean) =>
  canHover ? ({scale: 1.02} as const) : undefined;

export const hoverCard = (canHover: boolean) =>
  canHover ? ({y: -4} as const) : undefined;

export const hoverChip = (canHover: boolean) =>
  canHover ? ({y: -2} as const) : undefined;

export const hoverSlideRight = (canHover: boolean, px = 4) =>
  canHover ? ({x: px} as const) : undefined;

export function useCanHover(): boolean {
  const [canHover, setCanHover] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const onChange = () => setCanHover(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return canHover;
}

export const modalFormScaleIn: Variants = {
  hidden: {opacity: 0, scale: 0.97},
  visible: {
    opacity: 1,
    scale: 1,
    transition: {duration: 0.24, ease: EASE_SMOOTH},
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    transition: {duration: 0.16, ease: 'easeIn'},
  },
};

export const tabSlideX = (direction: 1 | -1): Variants => ({
  hidden: {opacity: 0, x: direction * 16},
  visible: {
    opacity: 1,
    x: 0,
    transition: {duration: 0.22, ease: EASE_SMOOTH},
  },
  exit: {
    opacity: 0,
    x: direction * -16,
    transition: {duration: 0.16, ease: 'easeIn'},
  },
});

export const slideOverRight: Variants = {
  hidden: {x: '100%'},
  visible: {
    x: 0,
    transition: {duration: 0.28, ease: EASE_SMOOTH},
  },
  exit: {
    x: '100%',
    transition: {duration: 0.22, ease: 'easeIn'},
  },
};

export const slideFromSide = (from: 'left' | 'right'): Variants => ({
  hidden: {opacity: 0, x: from === 'left' ? -24 : 24},
  visible: {
    opacity: 1,
    x: 0,
    transition: {duration: 0.34, ease: EASE_SMOOTH},
  },
});

export const topBannerSlide: Variants = {
  hidden: {y: '-100%', opacity: 0},
  visible: {
    y: 0,
    opacity: 1,
    transition: SPRINGS.snappy,
  },
  exit: {
    y: '-100%',
    opacity: 0,
    transition: {duration: 0.2, ease: 'easeIn'},
  },
};

export const tooltipReveal: Variants = {
  hidden: {opacity: 0, y: 4},
  visible: {
    opacity: 1,
    y: 0,
    transition: {duration: 0.16, delay: 0.3, ease: EASE_SMOOTH},
  },
  exit: {
    opacity: 0,
    y: 2,
    transition: {duration: 0.1, ease: 'easeIn'},
  },
};

export const faqExpand: Variants = {
  collapsed: {height: 0, opacity: 0},
  expanded: {
    height: 'auto',
    opacity: 1,
    transition: {duration: 0.26, ease: EASE_SMOOTH},
  },
};

