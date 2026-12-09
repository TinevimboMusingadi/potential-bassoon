"use client";
import { AnimatePresence, motion } from "framer-motion";
import { cn, formatAit } from "@/lib/utils";

/** Odometer-style number: the old value rolls up and out, the new one rolls in (§2.5). */
export function RollingNumber({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("tabular relative inline-flex overflow-hidden align-bottom", className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={{ y: "70%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-70%", opacity: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className="inline-block"
        >
          {formatAit(value)}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
