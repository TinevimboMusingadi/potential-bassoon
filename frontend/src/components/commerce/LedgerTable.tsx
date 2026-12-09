"use client";
import { ArrowRight } from "lucide-react";
import { shortHash } from "@/commerce/ledger";
import type { LedgerEntry, LedgerType } from "@/commerce/types";
import { cn, formatAit } from "@/lib/utils";
import { formatDateTime } from "./bits";

export const LEDGER_LABEL: Record<LedgerType, string> = {
  MINT: "Mint",
  TRANSFER: "Transfer",
  ESCROW_LOCK: "Escrow lock",
  ESCROW_RELEASE: "Escrow release",
  ESCROW_REFUND: "Refund",
  EXCHANGE_HOLD: "Exchange hold",
  EXCHANGE_BURN: "Exchange burn",
  EXCHANGE_REFUND: "Exchange refund",
  AGENT_COMPUTE: "Agent compute",
  REFUEL: "Refuel",
  COMMISSION: "Commission",
  PROMO: "Welcome grant",
  DELIVERY_FEE: "Delivery fee",
  EXCHANGE_SPREAD: "Exchange fee",
  FUEL_BURN: "Agent fuel",
  CASHOUT_BURN: "Cash-out",
  ADJUST: "Adjustment",
};

const acct = (a: string, me: string) =>
  a === me
    ? "you"
    : a === `escrow:${me.replace(/^user:/, "")}`
      ? "escrow (yours)"
      : a.replace(/^user:/, "").replace(/^shop:/, "").replace(/^platform:/, "musika ").replace(/:exchange_hold$/, " · exchange hold");

function signed(e: LedgerEntry, me: string) {
  if (e.to === me && e.from !== me) return { sign: "+", tone: "text-success" };
  if (e.from === me && e.to !== me) return { sign: "−", tone: "text-fg" };
  return { sign: "", tone: "text-muted" };
}

/** GET /ledger rendered as a premium mono table (desktop) / stacked rows (phone). Newest first. */
export function LedgerTable({
  ledger,
  me,
  highlight,
  className,
}: {
  ledger: LedgerEntry[];
  me: string;
  /** n of the entry currently being verified (sweep) */
  highlight?: number | null;
  className?: string;
}) {
  const rows = [...ledger].reverse();
  return (
    <div className={cn("overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-card", className)}>
      {/* desktop table */}
      <table className="hidden w-full border-collapse text-left text-[13px] md:table" data-agent-id="ledger-table">
        <thead>
          <tr className="border-b border-border">
            {["n", "Type", "From → to", "Amount", "Memo", "Hash", "Prev"].map((h, i) => (
              <th
                key={h}
                scope="col"
                className={cn("eyebrow px-4 py-3 font-medium first:pl-6 last:pr-6", i === 3 && "text-right")}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const s = signed(e, me);
            return (
              <tr
                key={e.n}
                className={cn(
                  "border-b border-border transition-colors duration-300 last:border-0",
                  highlight === e.n && "bg-[color-mix(in_oklab,var(--success)_10%,transparent)]",
                )}
              >
                <td className="tabular py-3.5 pl-6 pr-4 text-muted">{e.n}</td>
                <td className="px-4 py-3.5">
                  <span className="whitespace-nowrap font-medium text-fg">{LEDGER_LABEL[e.type]}</span>
                  <span className="block text-[11px] text-muted">{formatDateTime(e.ts)}</span>
                </td>
                <td className="px-4 py-3.5">
                  <span className="tabular inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-muted">
                    <span className={cn(e.from === me && "text-fg")}>{acct(e.from, me)}</span>
                    <ArrowRight className="size-3 shrink-0" />
                    <span className={cn(e.to === me && "text-fg")}>{acct(e.to, me)}</span>
                  </span>
                </td>
                <td className={cn("tabular whitespace-nowrap px-4 py-3.5 text-right text-[14px] font-medium", s.tone)}>
                  {s.sign}
                  {formatAit(e.amount)}
                </td>
                <td className="max-w-[260px] truncate px-4 py-3.5 text-muted" title={e.memo}>
                  {e.memo}
                </td>
                <td className="tabular px-4 py-3.5 text-[12px] text-fg" title={e.hash}>
                  {shortHash(e.hash)}
                </td>
                <td className="tabular py-3.5 pl-4 pr-6 text-[12px] text-muted" title={e.prev}>
                  {shortHash(e.prev)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* phone rows */}
      <ul className="divide-y divide-border md:hidden">
        {rows.map((e) => {
          const s = signed(e, me);
          return (
            <li
              key={e.n}
              className={cn(
                "flex flex-col gap-1.5 px-4 py-3.5 transition-colors duration-300",
                highlight === e.n && "bg-[color-mix(in_oklab,var(--success)_10%,transparent)]",
              )}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="tabular text-[12px] text-muted">#{e.n}</span>
                  <span className="truncate text-[14px] font-medium text-fg">{LEDGER_LABEL[e.type]}</span>
                </span>
                <span className={cn("tabular shrink-0 text-[15px] font-medium", s.tone)}>
                  {s.sign}
                  {formatAit(e.amount)}
                </span>
              </div>
              <p className="truncate text-[13px] text-muted">{e.memo}</p>
              <div className="tabular flex items-center justify-between gap-3 text-[11px] text-muted">
                <span className="inline-flex min-w-0 items-center gap-1 truncate">
                  {acct(e.from, me)} <ArrowRight className="size-3 shrink-0" /> {acct(e.to, me)}
                </span>
                <span className="shrink-0">
                  {shortHash(e.prev).slice(0, 6)} → <span className="text-fg">{shortHash(e.hash)}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
