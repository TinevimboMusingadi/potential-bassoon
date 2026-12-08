"use client";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { GLOW, type Palette } from "../color";
import { usePrefersReducedMotion } from "../env";

export type FlightEnd = string | HTMLElement | { current: HTMLElement | null } | null | undefined;

/** Resolve a `data-agent-id`, an element, or a ref to an element. */
export function resolveEl(end: FlightEnd): HTMLElement | null {
  if (!end) return null;
  if (typeof end === "string") return document.querySelector<HTMLElement>(`[data-agent-id="${CSS.escape(end)}"]`);
  if (end instanceof HTMLElement) return end;
  return end.current;
}

type Flight = { id: number; from: DOMRect; to: DOMRect };

/**
 * Token chips fly between two elements on an arc (escrow lock, handover stream, §3.4).
 * Plays every time `trigger` changes to a truthy value. `from`/`to` are data-agent-ids, elements or refs.
 */
export function TokenFlight({
  from,
  to,
  amount,
  trigger,
  count = 7,
  palette = GLOW,
  duration = 900,
  onArrive,
  onDone,
}: {
  from: FlightEnd;
  to: FlightEnd;
  amount?: number;
  trigger: number | string | null | undefined | false;
  count?: number;
  palette?: Palette;
  duration?: number;
  /** first chip lands */
  onArrive?: () => void;
  /** last chip lands */
  onDone?: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const [flight, setFlight] = useState<Flight | null>(null);

  useEffect(() => {
    if (!trigger) return;
    const a = resolveEl(from);
    const b = resolveEl(to);
    if (!a || !b) return;
    if (reduced) {
      onArrive?.();
      onDone?.();
      return;
    }
    setFlight({ id: Date.now(), from: a.getBoundingClientRect(), to: b.getBoundingClientRect() });
    const total = duration + (count - 1) * 70;
    const t1 = setTimeout(() => onArrive?.(), duration);
    const t2 = setTimeout(() => {
      onDone?.();
      setFlight(null);
    }, total + 120);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);

  if (!flight || typeof document === "undefined") return null;
  const ax = flight.from.left + flight.from.width / 2;
  const ay = flight.from.top + flight.from.height / 2;
  const bx = flight.to.left + flight.to.width / 2;
  const by = flight.to.top + flight.to.height / 2;
  const dist = Math.hypot(bx - ax, by - ay);
  const lift = Math.min(160, 40 + dist * 0.28);

  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[70]">
      {Array.from({ length: count }, (_, i) => {
        // quadratic bezier sampled into keyframes; each chip gets its own lateral wobble
        const side = (i % 2 ? 1 : -1) * (8 + i * 3);
        const cx = (ax + bx) / 2 + side;
        const cy = Math.min(ay, by) - lift - i * 4;
        const xs: number[] = [];
        const ys: number[] = [];
        for (let s = 0; s <= 12; s++) {
          const t = s / 12;
          const u = 1 - t;
          xs.push(u * u * ax + 2 * u * t * cx + t * t * bx);
          ys.push(u * u * ay + 2 * u * t * cy + t * t * by);
        }
        const lead = i === 0 && amount != null;
        return (
          <motion.div
            key={`${flight.id}-${i}`}
            className="absolute left-0 top-0"
            initial={{ x: ax, y: ay, scale: 0.4, opacity: 0 }}
            animate={{ x: xs, y: ys, scale: [0.4, 1.05, 1, 0.9, 0.5], opacity: [0, 1, 1, 1, 0] }}
            transition={{ duration: duration / 1000, delay: i * 0.07, ease: [0.45, 0, 0.2, 1] }}
          >
            {lead ? (
              <span
                className="tabular -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold text-white"
                style={{
                  background: `linear-gradient(120deg, ${palette[0]}, ${palette[1]}, ${palette[2]})`,
                  boxShadow: `0 6px 24px -6px ${palette[1]}`,
                }}
              >
                <Coin size={12} palette={palette} ring />
                {amount} AIT
              </span>
            ) : (
              <span className="block -translate-x-1/2 -translate-y-1/2">
                <Coin size={14 - (i % 3) * 2} palette={palette} />
              </span>
            )}
          </motion.div>
        );
      })}
    </div>,
    document.body,
  );
}

/** A tiny AIT token coin. */
export function Coin({ size = 14, palette = GLOW, ring }: { size?: number; palette?: Palette; ring?: boolean }) {
  return (
    <span
      className="inline-block rounded-full"
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 32% 30%, #fff 0 12%, ${palette[0]} 30%, ${palette[1]} 62%, ${palette[2]} 100%)`,
        boxShadow: ring
          ? "inset 0 0 0 1.5px rgb(255 255 255 / 0.7)"
          : `0 0 10px ${palette[1]}, inset 0 0 0 1px rgb(255 255 255 / 0.5)`,
      }}
    />
  );
}
