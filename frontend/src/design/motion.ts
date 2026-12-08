import type { Transition, Variants } from "framer-motion";

/** §2.5 motion language */
export const spring: Transition = { type: "spring", stiffness: 400, damping: 40 };
export const page: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { ...spring, opacity: { duration: 0.18 } } },
};
export const STAGGER = 0.03; // 30 ms between cards

export const staggerContainer: Variants = {
  initial: {},
  animate: { transition: { staggerChildren: STAGGER } },
};
export const rise: Variants = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { ...spring, opacity: { duration: 0.24 } } },
};
