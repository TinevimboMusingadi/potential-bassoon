"use client";
import { cn, formatAit } from "@/lib/utils";

/**
 * Rolling-digit balance (§2.5 "number roll"). Each digit is a 0–9 strip translated with a CSS
 * transition, so reduced-motion (global CSS) turns it into an instant swap.
 */
export function Odometer({
  value,
  className,
  unit = "AIT",
  unitClassName,
  prefix,
  format = formatAit,
}: {
  value: number;
  className?: string;
  unit?: string | null;
  unitClassName?: string;
  prefix?: string;
  format?: (n: number) => string;
}) {
  const text = format(value);
  const chars = text.split("");
  let digitIndexFromRight = chars.filter((c) => /\d/.test(c)).length;
  return (
    <span className={cn("tabular inline-flex items-baseline whitespace-nowrap", className)} aria-label={`${prefix ?? ""}${text}${unit ? ` ${unit}` : ""}`}>
      <span aria-hidden className="inline-flex overflow-hidden leading-none" style={{ height: "1em", lineHeight: 1 }}>
        {prefix && <span>{prefix}</span>}
        {chars.map((c, i) => {
          if (!/\d/.test(c))
            return (
              <span key={`s${i}`} className={cn("block h-[1em] leading-none", c === "," || c === "." ? "px-[0.02em] font-sans" : "w-[0.62em] text-center")}>
                {c}
              </span>
            );
          const d = Number(c);
          // Key by position from the right so the ones column stays the ones column as numbers grow.
          const key = `d${digitIndexFromRight--}`;
          return (
            <span key={key} className="relative inline-block w-[0.62em] text-center" style={{ height: "1em" }}>
              <span
                className="absolute inset-x-0 top-0 flex flex-col transition-transform duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ transform: `translateY(${-d}em)` }}
              >
                {Array.from({ length: 10 }, (_, n) => (
                  <span key={n} className="block h-[1em] leading-none">
                    {n}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
      {unit && <span className={cn("ml-[0.25em] text-[0.36em] font-medium tracking-normal text-muted", unitClassName)}>{unit}</span>}
    </span>
  );
}
