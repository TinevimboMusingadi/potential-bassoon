"use client";
import { motion } from "framer-motion";
import { Check, X } from "lucide-react";
import type { ExchangeStatus } from "@/commerce/types";
import { cn } from "@/lib/utils";
import s from "./commerce.module.css";

const HAPPY: { status: ExchangeStatus; label: string; hint: string }[] = [
  { status: "quoted", label: "Quoted", hint: "Price locked for 10 minutes" },
  { status: "held", label: "Held", hint: "Your AIT is locked, not spent" },
  { status: "purchasing", label: "Purchasing", hint: "Buying the plan on Caimex" },
  { status: "completed", label: "Active", hint: "Plan live on your Caimex account" },
];
const SAD: typeof HAPPY = [
  { status: "quoted", label: "Quoted", hint: "Price locked for 10 minutes" },
  { status: "held", label: "Held", hint: "Your AIT is locked" },
  { status: "failed", label: "Failed", hint: "Caimex couldn't complete it" },
  { status: "refunded", label: "Refunded", hint: "AIT unlocked, nothing charged" },
];

/** quoted → held → purchasing → completed  /  failed → refunded (PLAN §11.3 C) */
export function ExchangeStepper({ status }: { status: ExchangeStatus }) {
  const failed = status === "failed" || status === "refunded";
  const steps = failed ? SAD : HAPPY;
  const idx = steps.findIndex((x) => x.status === status);
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label="Exchange status" data-agent-id="exchange-stepper">
      {steps.map((step, i) => {
        const done = i < idx || (i === idx && (status === "completed" || status === "refunded"));
        const current = i === idx && !done;
        const bad = failed && i >= 2;
        return (
          <li key={step.status} className="flex flex-col gap-2.5" aria-current={current ? "step" : undefined}>
            <div className="relative h-1 overflow-hidden rounded-full bg-surface-2">
              <motion.div
                className={cn(
                  "absolute inset-0 origin-left rounded-full",
                  bad ? (step.status === "failed" ? "bg-danger" : "bg-fg") : status === "completed" ? "bg-success" : "bg-glow",
                )}
                initial={false}
                animate={{ scaleX: done ? 1 : current ? 0.5 : 0 }}
                transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  "grid size-4 shrink-0 place-items-center rounded-full",
                  done && !bad && "bg-fg text-bg",
                  done && status === "completed" && "bg-success text-white",
                  done && bad && step.status === "failed" && "bg-danger text-white",
                  done && bad && step.status === "refunded" && "bg-fg text-bg",
                  current && cn("bg-[var(--glow-a)]", s.pulseDot),
                  !done && !current && "border border-border-strong",
                )}
              >
                {done && (step.status === "failed" ? <X className="size-2.5" strokeWidth={3.5} /> : <Check className="size-2.5" strokeWidth={3.5} />)}
              </span>
              <span className={cn("truncate text-[13px] font-medium", done || current ? "text-fg" : "text-muted")}>{step.label}</span>
            </div>
            <span className="hidden text-[12px] leading-snug text-muted sm:block">{step.hint}</span>
          </li>
        );
      })}
    </ol>
  );
}
