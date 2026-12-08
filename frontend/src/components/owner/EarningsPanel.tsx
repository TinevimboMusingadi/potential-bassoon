"use client";
import { ArrowLeftRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useOwner } from "@/commerce/hooks";
import { Odometer } from "@/components/commerce/Odometer";
import { Button } from "@/components/ui/button";
import { formatAit } from "@/lib/utils";
import { FuelGauge } from "./FuelGauge";
import { SalesChart } from "./SalesChart";

/** Earnings: balance odometer, KPIs, daily sales, agent fuel + refuel, exchange to a Caimex plan. */
export function EarningsPanel() {
  const o = useOwner();
  if (!o.session || !o.earnings) return null;
  const e = o.earnings;
  const week = e.by_day.slice(-7).reduce((a, d) => a + d.ait, 0);
  const prevWeek = e.by_day.slice(-14, -7).reduce((a, d) => a + d.ait, 0);
  const delta = prevWeek ? ((week - prevWeek) / prevWeek) * 100 : 0;
  const slug = o.session.shop.slug;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card lg:col-span-2" data-agent-id="owner-balance">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow">Shop balance</p>
              <Odometer value={o.balance} className="mt-3 text-[48px] font-medium tracking-[-0.03em] text-fg md:text-[60px]" />
              <p className="tabular mt-2 text-[13px] text-muted">≈ US${(o.balance * 0.01).toFixed(2)} · after 3% commission</p>
            </div>
            <Button asChild variant="secondary">
              <Link href="/exchange?from=shop" data-agent-id="owner-exchange">
                <ArrowLeftRight /> Exchange earnings → Caimex plan
              </Link>
            </Button>
          </div>
          <dl className="mt-8 grid grid-cols-2 gap-6 border-t border-border pt-6 sm:grid-cols-4">
            <Kpi label="Deals" value={String(e.deals)} />
            <Kpi label="Avg discount" value={`${e.avg_discount_pct.toFixed(1)}%`} />
            <Kpi label="Conversion" value={e.conversion_pct != null ? `${e.conversion_pct}%` : "—"} hint="chats → deals" />
            <Kpi
              label="Last 7 days"
              value={formatAit(week)}
              hint={
                <span className="inline-flex items-center gap-0.5">
                  <ArrowUpRight className="size-3" style={{ transform: delta < 0 ? "rotate(90deg)" : undefined }} />
                  {Math.abs(delta).toFixed(0)}% vs prior
                </span>
              }
            />
          </dl>
        </section>
        {o.fuel && (
          <div className="flex flex-col gap-2">
            <FuelGauge fuel={o.fuel} agentName={o.session.agent.name} balance={o.balance} onRefuel={(ait) => o.refuel(slug, ait)} />
            {o.lastError && (
              <p role="alert" className="px-1 text-[12px] text-danger" data-agent-id="owner-refuel-error">
                {o.lastError}
              </p>
            )}
          </div>
        )}
      </div>

      <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card">
        <div className="mb-4 flex items-baseline justify-between">
          <div>
            <p className="eyebrow">Sales</p>
            <h3 className="mt-1 text-[18px] font-semibold tracking-[-0.02em] text-fg">AIT settled per day</h3>
          </div>
          <span className="text-[12px] text-muted">14 days</span>
        </div>
        <SalesChart data={e.by_day} />
      </section>
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="tabular mt-1 text-[22px] font-medium tracking-[-0.02em] text-fg">{value}</dd>
      {hint && <dd className="mt-0.5 text-[11px] text-muted">{hint}</dd>}
    </div>
  );
}
