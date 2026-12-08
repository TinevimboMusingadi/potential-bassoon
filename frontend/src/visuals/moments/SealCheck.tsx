"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect } from "react";
import { cn } from "@/lib/utils";

/**
 * Handover seal (§3.4). While unsealed, the frame slowly traces the Musika Glow around `children` (the QR).
 * When `sealed` flips true, the QR collapses into a green ✓ with a soft ring.
 */
export function SealCheck({
  sealed,
  children,
  size = 220,
  label,
  onSealed,
  className,
}: {
  sealed: boolean;
  children?: React.ReactNode;
  size?: number;
  label?: string;
  onSealed?: () => void;
  className?: string;
}) {
  useEffect(() => {
    if (!sealed || !onSealed) return;
    const t = setTimeout(onSealed, 1100);
    return () => clearTimeout(t);
  }, [sealed, onSealed]);

  return (
    <div className="inline-flex flex-col items-center gap-4">
      <div
        className={cn(
          "relative grid place-items-center rounded-[22px] transition-[border-color,box-shadow] duration-500",
          sealed ? "border-2 border-[color-mix(in_oklab,var(--success)_60%,transparent)] bg-surface" : "seal-frame",
          className,
        )}
        style={{
          width: size,
          height: size,
          boxShadow: sealed ? "0 0 0 6px color-mix(in oklab, var(--success) 10%, transparent)" : undefined,
        }}
      >
        <AnimatePresence initial={false} mode="popLayout">
          {!sealed ? (
            <motion.div
              key="qr"
              className="grid place-items-center"
              exit={{ scale: 0.15, rotate: 14, opacity: 0, filter: "blur(6px)" }}
              transition={{ duration: 0.45, ease: [0.7, 0, 0.84, 0] }}
            >
              {children}
            </motion.div>
          ) : (
            <motion.div
              key="check"
              className="relative grid place-items-center"
              initial={{ scale: 0.2, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 420, damping: 22, delay: 0.38 }}
            >
              <motion.span
                aria-hidden
                className="absolute rounded-full"
                style={{ width: size * 0.5, height: size * 0.5, border: "2px solid var(--success)" }}
                initial={{ scale: 0.8, opacity: 0.8 }}
                animate={{ scale: 1.7, opacity: 0 }}
                transition={{ duration: 1.1, delay: 0.5, ease: "easeOut" }}
              />
              <span
                className="grid place-items-center rounded-full"
                style={{
                  width: size * 0.42,
                  height: size * 0.42,
                  background: "var(--success)",
                  boxShadow: "0 12px 40px -10px color-mix(in oklab, var(--success) 70%, transparent)",
                }}
              >
                <svg viewBox="0 0 24 24" width={size * 0.22} height={size * 0.22} fill="none" aria-hidden>
                  <motion.path
                    d="M5 12.5l4.5 4.5L19 7.5"
                    stroke="white"
                    strokeWidth={2.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.45, delay: 0.62, ease: [0.65, 0, 0.35, 1] }}
                  />
                </svg>
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {label && (
        <motion.span
          className="h-5 whitespace-nowrap text-sm font-medium text-fg"
          initial={false}
          animate={{ opacity: sealed ? 1 : 0, y: sealed ? 0 : 6 }}
          transition={{ delay: sealed ? 0.9 : 0 }}
        >
          {label}
        </motion.span>
      )}
    </div>
  );
}
