"use client";
import { Check, Loader2 } from "lucide-react";
import type { ExchangePlan } from "@/commerce/types";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";

/** Caimex Builder plan (GET /exchange/plans item) as an editorial card. */
export function PlanCard({
  plan,
  featured,
  busy,
  disabled,
  onSelect,
}: {
  plan: ExchangePlan;
  featured?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <article
      className={cn(
        "relative flex flex-col rounded-[20px] border bg-surface p-6 shadow-card md:p-7",
        featured ? "ai-ring border-transparent" : "border-border",
      )}
      data-agent-id={`plan-${plan.slug}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">{plan.is_package ? "One-off package" : `Caimex Builder · ${plan.period === "year" ? "yearly" : "monthly"}`}</p>
          <h3 className="mt-3 font-display text-[40px] leading-none text-fg">{plan.name}</h3>
        </div>
        {featured && (
          <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-fg">Popular</span>
        )}
      </div>
      <p className="mt-4 text-[14px] leading-relaxed text-muted">{plan.blurb}</p>

      <div className="mt-6 flex items-baseline gap-2">
        <span className="tabular text-[34px] font-medium tracking-[-0.03em] text-fg">{formatAit(plan.ait_cost)}</span>
        <span className="text-[13px] text-muted">AIT</span>
      </div>
      <p className="tabular mt-1 text-[12px] text-muted">
        US${plan.price_usd}
        {plan.period ? ` / ${plan.period}` : " once"} · incl. 5% exchange
      </p>

      <ul className="mt-6 flex flex-col gap-2.5 border-t border-border pt-5">
        {plan.features?.map((f) => (
          <li key={f} className="flex gap-2.5 text-[14px] text-fg">
            <Check className="mt-[3px] size-3.5 shrink-0 text-muted" strokeWidth={2} />
            {f}
          </li>
        ))}
      </ul>

      <Button
        className="mt-7 w-full"
        variant={featured ? "primary" : "secondary"}
        onClick={onSelect}
        disabled={disabled || busy}
        data-agent-id={`exchange-plan-${plan.slug}`}
      >
        {busy && <Loader2 className="animate-spin" />}
        {busy ? "Getting quote" : `Get ${plan.name}`}
      </Button>
    </article>
  );
}
