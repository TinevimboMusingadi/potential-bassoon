"use client";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";

export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "negotiating" | "success" | "error" | "offline";

/**
 * The agent's body with state + audio level. Today it dresses the CSS `<Orb>`; when the WebGL Orb
 * lands (src/visuals, same props: state, level, hue, size) swap the inner element for
 * `<Orb state={state} level={level} hue={hue} size={size} />` and keep this wrapper's API.
 */
export function AgentOrb({
  state,
  level = 0,
  hue,
  size = 200,
  still,
  className,
}: {
  state: OrbState;
  /** 0..1 audio level (mic while listening, playback while speaking) */
  level?: number;
  /** a shop's theme colour while its agent speaks; default Musika Glow */
  hue?: string;
  size?: number;
  still?: boolean;
  className?: string;
}) {
  const reduce = useReducedMotion() || still;
  const grey = state === "offline" || state === "error";
  const base = state === "listening" ? 1.1 : state === "speaking" ? 1.03 : state === "success" ? 1.06 : 1;
  const scale = reduce ? 1 : base + level * (state === "listening" ? 0.16 : 0.12);
  // Cool shift while listening, warm while speaking (§3.1), grey when offline.
  const filter = grey
    ? "grayscale(1) brightness(0.9)"
    : state === "listening"
      ? "hue-rotate(-38deg) saturate(1.1)"
      : state === "speaking"
        ? "hue-rotate(14deg) saturate(1.1)"
        : state === "success"
          ? "saturate(1.25) brightness(1.08)"
          : "none";

  return (
    <div
      className={cn("relative grid place-items-center", className)}
      style={{ width: size * 1.5, height: size * 1.5 }}
      data-orb-state={state}
      aria-hidden
    >
      {/* level ring while listening */}
      {state === "listening" && !reduce && (
        <motion.span
          className="absolute rounded-full border-2"
          style={{ width: size * 1.18, height: size * 1.18, borderColor: "color-mix(in oklab, var(--glow-c) 55%, transparent)" }}
          animate={{ scale: 1 + level * 0.22, opacity: 0.35 + level * 0.6 }}
          transition={{ type: "spring", stiffness: 300, damping: 24 }}
        />
      )}
      {/* green-gold flash on a deal */}
      {state === "success" && !reduce && (
        <motion.span
          className="absolute rounded-full"
          style={{ width: size, height: size, boxShadow: "0 0 0 2px color-mix(in oklab, var(--success) 70%, transparent), 0 0 60px 10px color-mix(in oklab, #F5C451 45%, transparent)" }}
          initial={{ scale: 0.9, opacity: 0.9 }}
          animate={{ scale: 1.45, opacity: 0 }}
          transition={{ duration: 1.2, ease: "easeOut" }}
        />
      )}
      {/* orbiting particles while thinking */}
      {(state === "thinking" || state === "negotiating") && !reduce && (
        <motion.span
          className="absolute"
          style={{ width: size * 1.3, height: size * 1.3 }}
          animate={{ rotate: 360 }}
          transition={{ duration: state === "thinking" ? 2.4 : 5, ease: "linear", repeat: Infinity }}
        >
          {[0, 120, 240].map((d) => (
            <span
              key={d}
              className="absolute left-1/2 top-0 size-1.5 -translate-x-1/2 rounded-full bg-[var(--glow-c)] opacity-80 shadow-[0_0_10px_var(--glow-b)]"
              style={{ transform: `rotate(${d}deg)`, transformOrigin: `50% ${size * 0.65}px` }}
            />
          ))}
        </motion.span>
      )}
      <motion.div
        animate={{ scale, filter }}
        transition={{ type: "spring", stiffness: 260, damping: 22, mass: 0.6 }}
        className={cn("flex", grey && !reduce && "animate-pulse")}
      >
        <Orb size={size} tint={hue} still={reduce} />
      </motion.div>
    </div>
  );
}
