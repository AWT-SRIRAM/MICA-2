import type { Transition, Variants } from 'motion/react';

/** OriginOS 7 / iOS 26-inspired spring presets for MICA-2 */
export const MICA_SPRINGS = {
  /** Snappy dock pill & tab liquid morph (slight organic bounce) */
  liquidPill: { type: 'spring', stiffness: 420, damping: 30, mass: 0.85 } as Transition,
  /** Mini-player <-> Full-player & Settings panel expansion */
  sheetExpand: { type: 'spring', stiffness: 340, damping: 32, mass: 0.95 } as Transition,
  /** Tactile press compression on buttons and track cards */
  press: { type: 'spring', stiffness: 520, damping: 28, mass: 0.6 } as Transition,
  /** 3-dots / Subtitle / Sound overflow menu container (silky iOS 26 / OriginOS 7 elastic bounce) */
  popover: { type: 'spring', stiffness: 390, damping: 24, mass: 0.68 } as Transition,
  /** Snappy submenu slide transition inside video player popovers */
  submenu: { type: 'spring', stiffness: 420, damping: 30, mass: 0.62 } as Transition,
};

/** Staggered menu container + item variants (3-dots & context menus) */
export const menuContainerVariants: Variants = {
  hidden: { opacity: 0, scale: 0.92, y: -6 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      ...MICA_SPRINGS.popover,
      staggerChildren: 0.035,
      delayChildren: 0.02,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.94,
    y: -4,
    transition: { duration: 0.14, ease: [0.32, 0.72, 0, 1] },
  },
};

export const menuItemVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: MICA_SPRINGS.press,
  },
};
