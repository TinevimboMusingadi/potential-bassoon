"use client";
import { motion } from "framer-motion";
import { AlertTriangle, Fuel, Loader2 } from "lucide-react";
import { useState } from "react";
import { isMockApi } from "@/api/config";
import type { AgentFuel } from "@/commerce/types";
import s from "@/components/commerce/commerce.module.css";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";

const REFUEL_AIT = 100;
/** 1 AIT = $0.01; the real rail keeps a 5% exchange spread (backend NOTES-RAIL: usd = ait × 0.01 × 0.95). */
const REFUEL_USD_PER_AIT = isMockApi ? 0.01 : 0.0095;

/**
 * Agent fuel gauge (PLAN §11c): the sales agent's own Caimex key budget.
 * "$1.84 left of $2.00", can_spend, low-fuel warning under 20 %, Refuel spends shop AIT.
 */
export function FuelGauge({
  fuel,
  agentName,
  balance,
  onRefuel,
  compact,
}: {
  fuel: AgentFuel;
  agentName: string;
  balance: number;
  onRefuel?: (ait: number) => Promise<unknown>;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const budget = parseFloat(fuel.budget_usd);
  const left = parseFloat(fuel.remaining_usd ?? "0");
  const pct = budget > 0 ? Math.max(0, Math.min(1, left / budget)) : 0;
  const low = pct < 0.2;

  if (compact) {
    return (
      <div className="flex items-center gap-2.5" title={`${agentName}'s fuel: $${left.toFixed(2)} left of $${budget.toFixed(2)}`}>
        <Fuel className={cn("size-3.5", low ? "text-danger" : "text-muted")} strokeWidth={1.75} />
        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2">
          <motion.div className={cn("h-full rounded-full", low ? s.fuelLow : s.fuelFill)} initial={false} animate={{ width: `${pct * 100}%` }} />
        </div>
        <span className="tabular text-[12px] text-muted">${left.toFixed(2)}</span>
      </div>
    );
  }

  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card" data-agent-id="agent-fuel">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="eyebrow">{agentName}&rsquo;s fuel</p>
          <p className="tabular mt-3 text-[32px] font-medium leading-none tracking-[-0.02em] text-fg" aria-live="polite">
            ${left.toFixed(2)}
          </p>
          <p className="mt-1.5 text-[13px] text-muted">
            left of <span className="tabular">${budget.toFixed(2)}</span> this month
          </p>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium",
            fuel.can_spend
              ? "bg-[color-mix(in_oklab,var(--success)_12%,transparent)] text-success"
              : "bg-[color-mix(in_oklab,var(--danger)_12%,transparent)] text-danger",
          )}
        >
          <span className={cn("size-1.5 rounded-full", fuel.can_spend ? "bg-success" : "bg-danger")} />
          {fuel.can_spend ? "can_spend" : "out of fuel"}
        </span>
      </div>

      <div className="relative mt-5 h-3 overflow-hidden rounded-full bg-surface-2" role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={left} aria-label="Agent fuel">
        <motion.div
          className={cn("h-full rounded-full", low ? s.fuelLow : s.fuelFill)}
          initial={false}
          animate={{ width: `${pct * 100}%` }}
          transition={{ type: "spring", stiffness: 120, damping: 22 }}
        />
        {/* 20 % threshold tick */}
        <span aria-hidden className="absolute inset-y-0 left-[20%] w-px bg-[var(--bg)] opacity-80" />
      </div>
      <div className="tabular mt-2 flex justify-between text-[11px] text-muted">
        <span>$0</span>
        <span>low &lt; 20%</span>
        <span>${budget.toFixed(2)}</span>
      </div>

      {low && (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] px-3 py-2.5 text-[13px] text-danger" role="status">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          {fuel.can_spend ? `Low fuel. ${agentName} will stop negotiating when it runs out.` : `${agentName} is out of fuel and can't negotiate. Refuel to bring it back.`}
        </p>
      )}

      <p className="mt-4 text-[13px] leading-relaxed text-muted">
        {agentName} runs on its own Caimex key. Every reply it speaks is paid from this budget.
        {fuel.cost_usd_last && <span className="tabular"> Last call ${fuel.cost_usd_last}.</span>}
      </p>

      {onRefuel && (
        <Button
          className="mt-5 w-full"
          variant={low ? "primary" : "secondary"}
          disabled={busy || balance < REFUEL_AIT}
          data-agent-id="refuel"
          onClick={async () => {
            setBusy(true);
            await onRefuel(REFUEL_AIT);
            setBusy(false);
          }}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Fuel />}
          {busy ? "Raising key budget…" : `Refuel ${formatAit(REFUEL_AIT)} AIT · +$${(REFUEL_AIT * REFUEL_USD_PER_AIT).toFixed(2)}`}
        </Button>
      )}
    </section>
  );
}
