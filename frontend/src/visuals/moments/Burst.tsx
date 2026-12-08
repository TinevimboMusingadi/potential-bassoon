"use client";
import { AnimatePresence, motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { GLOW, type Palette } from "../color";

/**
 * Gradient radial burst (§2.5 deal settled). Plays once every time `trigger` changes to a truthy value.
 * Position it yourself: it fills its (relative) parent and centres on it, overflowing by design.
 */
export function Burst({
  trigger,
  palette = GLOW,
  size = 520,
  rays = 14,
  className,
}: {
  trigger: number | string | null | undefined | false;
  palette?: Palette;
  size?: number;
  rays?: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-0 grid place-items-center overflow-visible", className)}
    >
      <AnimatePresence>
        {trigger ? (
          <motion.div
            key={String(trigger)}
            className="absolute"
            style={{ width: size, height: size }}
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.6, ease: "easeIn", delay: 0.4 }}
          >
            {/* bloom disc */}
            <motion.div
              className="absolute inset-0 rounded-full"
              style={{
                background: `radial-gradient(closest-side, #fff 0%, ${palette[0]} 18%, ${palette[1]} 42%, ${palette[2]} 64%, transparent 100%)`,
                filter: "blur(6px)",
                mixBlendMode: "screen",
              }}
              initial={{ scale: 0.05, opacity: 1 }}
              animate={{ scale: 1, opacity: 0 }}
              transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
            />
            {/* shockwave ring */}
            <motion.div
              className="absolute inset-0 rounded-full"
              style={{
                border: `2px solid ${palette[0]}`,
                boxShadow: `0 0 40px ${palette[1]}, inset 0 0 40px ${palette[2]}`,
              }}
              initial={{ scale: 0.1, opacity: 0.9 }}
              animate={{ scale: 1.15, opacity: 0 }}
              transition={{ duration: 1.3, ease: [0.16, 1, 0.3, 1], delay: 0.05 }}
            />
            {/* rays */}
            {Array.from({ length: rays }, (_, i) => {
              const a = (i / rays) * 360 + (i % 2 ? 7 : -4);
              const long = i % 3 === 0;
              return (
                <motion.span
                  key={i}
                  className="absolute left-1/2 top-1/2 origin-left rounded-full"
                  style={{
                    width: size * (long ? 0.46 : 0.34),
                    height: long ? 2 : 1.5,
                    rotate: a,
                    background: `linear-gradient(90deg, transparent, ${palette[i % 3]} 40%, transparent)`,
                  }}
                  initial={{ scaleX: 0, opacity: 0 }}
                  animate={{ scaleX: [0, 1, 1.15], opacity: [0, 1, 0] }}
                  transition={{ duration: 1.1, ease: "easeOut", delay: 0.06 + (i % 4) * 0.03 }}
                />
              );
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
