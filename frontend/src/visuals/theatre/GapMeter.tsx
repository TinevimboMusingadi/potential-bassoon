"use client";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

const spring = { type: "spring", stiffness: 120, damping: 20 } as const;

/** Slim bar: buyer's offer vs seller's ask on the [floor, list] range; the gap shrinks each round. */
export function GapMeter({
  offer,
  ask,
  list,
  floor,
  maxBudget,
  buyerColor,
  sellerColor,
  className,
}: {
  offer: number | null;
  ask: number;
  list: number;
  floor: number;
  maxBudget?: number;
  buyerColor: string;
  sellerColor: string;
  className?: string;
}) {
  const span = Math.max(1, list - floor);
  const pct = (v: number) => `${Math.min(100, Math.max(0, ((v - floor) / span) * 100))}%`;
  const o = offer ?? floor;
  const gap = Math.max(0, ask - o);
  return (
    <div className={cn("w-full", className)}>
      <div className="mb-2 flex items-baseline justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full" style={{ background: buyerColor }} />
          Offer <span className="tabular text-fg">{offer ?? "—"}</span>
        </span>
        <span>
          Gap <span className="tabular text-fg">{offer == null ? "—" : gap}</span>
        </span>
        <span className="flex items-center gap-1.5">
          Ask <span className="tabular text-fg">{ask}</span>
          <span className="size-1.5 rounded-full" style={{ background: sellerColor }} />
        </span>
      </div>
      <div className="relative h-[6px] rounded-full bg-[color-mix(in_oklab,var(--text)_9%,transparent)]">
        {offer != null && (
          <motion.div
            className="absolute inset-y-0 rounded-full"
            style={{
              background: `linear-gradient(90deg, ${buyerColor}, ${sellerColor})`,
              boxShadow: `0 0 14px -2px ${sellerColor}`,
            }}
            initial={false}
            animate={{ left: pct(o), right: `calc(100% - ${pct(ask)})` }}
            transition={spring}
          />
        )}
        {maxBudget != null && (
          <motion.div
            className="absolute -top-[5px] h-4 w-px bg-[var(--text)] opacity-50"
            initial={false}
            animate={{ left: pct(maxBudget) }}
            transition={spring}
            title={`Your max ${maxBudget}`}
          />
        )}
        {offer != null && (
          <motion.span
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--bg)]"
            style={{ background: buyerColor }}
            initial={false}
            animate={{ left: pct(o) }}
            transition={spring}
          />
        )}
        <motion.span
          className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--bg)]"
          style={{ background: sellerColor }}
          initial={false}
          animate={{ left: pct(ask) }}
          transition={spring}
        />
      </div>
      <div className="tabular mt-1.5 flex justify-between text-[10px] text-muted">
        <span>{floor}</span>
        {maxBudget != null && <span>max {maxBudget}</span>}
        <span>list {list}</span>
      </div>
    </div>
  );
}
