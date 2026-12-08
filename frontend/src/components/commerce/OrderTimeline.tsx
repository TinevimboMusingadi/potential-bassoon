"use client";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import type { Order, OrderStatus } from "@/commerce/types";
import { cn } from "@/lib/utils";
import { formatDateTime } from "./bits";
import s from "./commerce.module.css";

type Step = { status: OrderStatus; label: string; hint: string };

function stepsFor(order: Order): Step[] {
  if (order.status === "cancelled" || order.status === "refunded") {
    return [
      { status: "placed", label: "Placed", hint: "Deal settled, tokens held in escrow" },
      { status: "cancelled", label: "Cancelled", hint: "Before handover" },
      { status: "refunded", label: "Refunded", hint: "Escrow returned to your wallet" },
    ];
  }
  const middle: Step =
    order.fulfilment === "delivery"
      ? { status: "out_for_delivery", label: "Out for delivery", hint: "A rider is bringing it to you" }
      : order.fulfilment === "pickup"
        ? { status: "ready_for_pickup", label: "Ready for pickup", hint: `At ${order.shop.name}` }
        : { status: "ready_for_pickup", label: "Ready or on its way", hint: "Choose pickup or delivery" };
  return [
    { status: "placed", label: "Placed", hint: "Deal settled, tokens held in escrow" },
    middle,
    { status: "handed_over", label: "Handed over", hint: "Scan the QR, escrow releases to the shop" },
  ];
}

function reachedIndex(order: Order, steps: Step[]) {
  const st = order.status;
  if (st === "handed_over" || st === "refunded") return steps.length - 1;
  if (st === "cancelled") return 1;
  if (st === "ready_for_pickup" || st === "out_for_delivery") return 1;
  return 0;
}

/** placed → ready_for_pickup / out_for_delivery → handed_over, with animated step lighting. */
export function OrderTimeline({ order, compact }: { order: Order; compact?: boolean }) {
  const steps = stepsFor(order);
  const reached = reachedIndex(order, steps);
  const done = order.status === "handed_over";
  const cancelled = order.status === "cancelled" || order.status === "refunded";
  const entryFor = (st: OrderStatus) => [...order.timeline].reverse().find((t) => t.status === st);

  return (
    <ol className="relative flex flex-col" aria-label="Order progress" data-agent-id="order-timeline">
      {steps.map((step, i) => {
        const isReached = i <= reached;
        const isCurrent = i === reached && !done && !cancelled;
        const entry = isReached ? entryFor(step.status) : undefined;
        const last = i === steps.length - 1;
        const green = done && isReached;
        return (
          <li key={step.status + i} className={cn("relative flex gap-4", !last && (compact ? "pb-5" : "pb-7"))}>
            {!last && (
              <span aria-hidden className="absolute left-[11px] top-7 bottom-1 w-[2px] overflow-hidden rounded-full bg-border">
                <motion.span
                  className={cn("absolute inset-0 origin-top", green ? "bg-success" : "bg-fg")}
                  initial={false}
                  animate={{ scaleY: i < reached ? 1 : 0 }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1], delay: 0.1 }}
                />
              </span>
            )}
            <motion.span
              className={cn(
                "relative z-[1] mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-500",
                green
                  ? "border-success bg-success text-white"
                  : isCurrent
                    ? cn("border-[var(--glow-a)] bg-surface", s.pulseDot)
                    : isReached
                      ? "border-fg bg-fg text-bg"
                      : "border-border-strong bg-surface",
              )}
              initial={false}
              animate={{ scale: isCurrent ? 1.05 : 1 }}
            >
              {isReached && !isCurrent ? (
                <Check className="size-3.5" strokeWidth={3} />
              ) : isCurrent ? (
                <span className="size-2 rounded-full bg-[var(--glow-a)]" />
              ) : null}
            </motion.span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <p className={cn("text-[15px] font-medium", isReached ? "text-fg" : "text-muted")}>{step.label}</p>
                {entry && <time className="tabular shrink-0 text-[12px] text-muted">{formatDateTime(entry.ts)}</time>}
              </div>
              <p className="mt-0.5 text-[13px] leading-snug text-muted">{entry?.note ?? step.hint}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
