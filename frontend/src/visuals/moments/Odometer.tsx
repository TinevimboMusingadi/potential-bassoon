"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "../env";

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const DIGITS = "0123456789";

/**
 * Rolling tabular digits (§2.5 price change). Each digit is a 0–9 reel that slides to its value;
 * columns are keyed from the right so 450 → 1,200 rolls naturally.
 */
export function Odometer({
  value,
  format = (n) => fmt.format(Math.round(n)),
  duration = 900,
  className,
  digitClassName,
  "aria-label": ariaLabel,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
  digitClassName?: string;
  "aria-label"?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const text = format(value);
  const chars = text.split("");
  const n = chars.length;
  return (
    <span
      className={cn("tabular inline-flex items-baseline leading-none", className)}
      aria-label={ariaLabel ?? text}
      role="text"
    >
      {chars.map((ch, i) => {
        const fromRight = n - i;
        const d = DIGITS.indexOf(ch);
        if (d < 0)
          return (
            <span key={`s${fromRight}`} aria-hidden className="inline-block">
              {ch}
            </span>
          );
        return (
          <Reel
            key={`d${fromRight}`}
            digit={d}
            delay={(fromRight - 1) * 45}
            duration={reduced ? 0 : duration}
            className={digitClassName}
          />
        );
      })}
    </span>
  );
}

function Reel({
  digit,
  delay,
  duration,
  className,
}: {
  digit: number;
  delay: number;
  duration: number;
  className?: string;
}) {
  // mount at 0 then roll to the digit, so new columns roll in too
  const [shown, setShown] = useState(duration ? 0 : digit);
  const first = useRef(true);
  useEffect(() => {
    if (first.current && duration) {
      first.current = false;
      const r = requestAnimationFrame(() => setShown(digit));
      return () => cancelAnimationFrame(r);
    }
    setShown(digit);
  }, [digit, duration]);
  return (
    <span
      aria-hidden
      className={cn("relative inline-block h-[1em] overflow-hidden", className)}
      style={{ width: "1ch" }}
    >
      <span
        className="absolute left-0 top-0 flex flex-col"
        style={{
          transform: `translateY(${-shown}em)`,
          transition: duration ? `transform ${duration}ms cubic-bezier(0.16, 1, 0.3, 1) ${delay}ms` : "none",
        }}
      >
        {DIGITS.split("").map((d) => (
          <span key={d} className="block h-[1em] leading-none">
            {d}
          </span>
        ))}
      </span>
    </span>
  );
}

/** Counts from `from` to `value` with an ease-out (e.g. "You saved 130"). Starts when `start` is true. */
export function CountUp({
  value,
  from = 0,
  duration = 1100,
  start = true,
  className,
  format = (n) => fmt.format(Math.round(n)),
}: {
  value: number;
  from?: number;
  duration?: number;
  start?: boolean;
  className?: string;
  format?: (n: number) => string;
}) {
  const reduced = usePrefersReducedMotion();
  const [v, setV] = useState(from);
  useEffect(() => {
    if (!start) {
      setV(from);
      return;
    }
    if (reduced) {
      setV(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      setV(from + (value - from) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, from, duration, start, reduced]);
  return <span className={cn("tabular", className)}>{format(v)}</span>;
}
