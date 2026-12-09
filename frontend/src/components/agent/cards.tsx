"use client";
import { motion } from "framer-motion";
import { ArrowUpRight, CalendarDays, Check, Coins, Handshake, LoaderCircle, Lock, Package, Smartphone, X } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { apiUrl, isMockApi } from "@/api/config";
import { ProductCard } from "@/components/catalogue/ProductCard";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import { decide, haggle } from "@/realtime/actions";
import type { Order } from "@/realtime/events";
import { selectLiveNegotiation, useRealtime, type Approval, type Booking, type ExchangeOrder, type SearchResult } from "@/realtime/store";
import { useSettings } from "@/stores/settings";

const shell = "rounded-[var(--radius-card)] border border-border bg-surface shadow-card";

/* ---------------------------------------------------------------------------------------------- */
export function SearchResultsCard({ result }: { result: SearchResult }) {
  const low = useSettings((s) => s.lowData);
  return (
    <div>
      <p className="mb-2 px-1 text-[12px] text-muted">
        {result.products.length} results · <span className="text-fg">“{result.query}”</span>
      </p>
      <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 sm:-mx-1 sm:px-1 sm:[mask-image:linear-gradient(to_right,black_88%,transparent)]">
        {result.products.map((p, i) => (
          <motion.div
            key={p.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: low ? 0 : i * 0.03 }}
            className="w-[150px] shrink-0 snap-start sm:w-[168px]"
          >
            <ProductCard product={p} lowData={low} />
            <HaggleButton product={p} />
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function HaggleButton({ product }: { product: SearchResult["products"][number] }) {
  const live = useRealtime(selectLiveNegotiation);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mine = live?.product.id === product.id;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="mt-2 h-8 w-full text-[12.5px]"
        disabled={busy || !!live}
        data-agent-id={`haggle-${product.id}`}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            await haggle(product);
          } catch (e) {
            setErr((e as Error).message || "Couldn't start");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <LoaderCircle className="animate-spin" /> : <Handshake />}
        {mine ? "Haggling…" : "Haggle for me"}
      </Button>
      {err && <p className="mt-1 text-[11px] text-danger">{err}</p>}
    </>
  );
}

/* ---------------------------------------------------------------------------------------------- */
export function ApprovalCard({ approval: a }: { approval: Approval }) {
  const busy = a.status === "submitting";
  const done = a.status === "approved" || a.status === "rejected";
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      data-agent-id={`approval-${a.ref_id}`}
      className={cn(shell, "overflow-hidden", a.status === "pending" && "ai-ring")}
    >
      <div className="flex items-start gap-3 p-4">
        <span
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-full",
            a.status === "approved"
              ? "bg-[color-mix(in_oklab,var(--success)_14%,transparent)] text-success"
              : "bg-surface-2 text-fg",
          )}
        >
          {a.status === "approved" ? <Check className="size-5" /> : a.kind === "exchange" ? <Coins className="size-5" /> : <Lock className="size-[18px]" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{a.kind === "exchange" ? "Approve exchange" : a.kind === "agent" ? "Approve agent purchase" : "Approve payment"}</p>
          <p className="mt-1 text-[14px] leading-snug text-fg">{a.summary}</p>
          <p className="mt-1 text-[12px] text-muted">
            {a.kind === "escrow"
              ? "Held in escrow. The shop is paid only when you receive it."
              : a.kind === "agent"
                ? "Nothing moves until you approve. The agent installs for your concierge."
                : "Tokens are held until the purchase completes."}
          </p>
        </div>
        <p className="tabular shrink-0 text-[18px] font-medium text-fg">
          {formatAit(a.amount)}
          <span className="ml-1 text-[12px] text-muted">AIT</span>
        </p>
      </div>
      {done ? (
        <div
          className={cn(
            "flex items-center gap-2 border-t border-border px-4 py-3 text-[13px] font-medium",
            a.status === "approved" ? "text-success" : "text-muted",
          )}
        >
          {a.status === "approved" ? <Check className="size-4" /> : <X className="size-4" />}
          {a.status === "approved" ? "Approved" : "Rejected"}
        </div>
      ) : (
        <div className="flex items-center gap-2 border-t border-border px-4 py-3">
          <Button
            size="sm"
            className="flex-1"
            disabled={busy}
            onClick={() => void decide(a, "approve")}
            data-agent-id={`approve-${a.ref_id}`}
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
            Approve {formatAit(a.amount)}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void decide(a, "reject")} data-agent-id={`reject-${a.ref_id}`}>
            Reject
          </Button>
        </div>
      )}
      {a.status === "pending" && (
        <p className="-mt-1 px-4 pb-3 text-[11px] text-muted">
          Or just say <span className="font-medium text-fg">“approve”</span>
        </p>
      )}
    </motion.div>
  );
}

/* ---------------------------------------------------------------------------------------------- */
function icsHref(b: Booking) {
  if (!isMockApi) return `${apiUrl}/bookings/${encodeURIComponent(b.ref)}.ics`;
  const dt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const start = new Date(b.starts_at);
  const end = new Date(start.getTime() + 20 * 60_000);
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//musika AI//EN",
    "BEGIN:VEVENT",
    `UID:${b.booking_id}@musika.ai`,
    `DTSTAMP:${dt(new Date())}`,
    `DTSTART:${dt(start)}`,
    `DTEND:${dt(end)}`,
    `SUMMARY:${b.kind.replace(/_/g, " ")} · ${b.shop_name}`,
    `DESCRIPTION:Booking ${b.ref}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
}

export function BookingCard({ booking: b }: { booking: Booking }) {
  const d = new Date(b.starts_at);
  const day = d.toLocaleDateString("en-US", { weekday: "short" });
  const date = d.getDate();
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const kind = b.kind.replace(/_/g, " ");
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn(shell, "flex items-center gap-4 p-4")} data-agent-id={`booking-${b.ref}`}>
      <div className="flex w-14 shrink-0 flex-col items-center overflow-hidden rounded-xl border border-border">
        <span className="w-full bg-accent py-0.5 text-center text-[10px] font-semibold uppercase tracking-wider text-accent-fg">{day}</span>
        <span className="tabular py-1 text-[22px] font-medium leading-tight text-fg">{date}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="eyebrow">Booked</p>
        <p className="mt-0.5 truncate text-[14px] font-medium capitalize text-fg">
          {kind} · {time}
        </p>
        <p className="truncate text-[12px] text-muted">
          {b.shop_name} · Ref <span className="tabular">{b.ref}</span>
        </p>
      </div>
      <a
        href={icsHref(b)}
        download={`${b.ref}.ics`}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-border text-fg hover:bg-surface-2"
        aria-label="Add to calendar"
      >
        <CalendarDays className="size-4" />
      </a>
    </motion.div>
  );
}

/* ---------------------------------------------------------------------------------------------- */
export function OrderCard({ order: o }: { order: Order }) {
  const label: Record<Order["status"], string> = {
    placed: "Order placed",
    ready_for_pickup: "Ready for pickup",
    out_for_delivery: "Out for delivery",
    handed_over: "Handed over",
    cancelled: "Cancelled",
    refunded: "Refunded",
  };
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <Link
        href={`/orders/${encodeURIComponent(o.id)}`}
        data-agent-id={`order-${o.id}`}
        className={cn(shell, "group flex items-center gap-3 p-3 pr-4 transition-colors hover:bg-surface-2")}
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--success)_14%,transparent)] text-success">
          <Package className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-fg">{label[o.status]}</p>
          <p className="truncate text-[12px] text-muted">
            {o.product.title}
            {o.size ? ` · ${o.size}` : ""} · {o.shop.name}
          </p>
        </div>
        <span className="tabular text-[14px] text-fg">{formatAit(o.price)}</span>
        <ArrowUpRight className="size-4 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </Link>
    </motion.div>
  );
}

/* ---------------------------------------------------------------------------------------------- */
const EX_STEPS = ["quoted", "held", "purchasing", "completed"] as const;

/** Placeholder until the full Exchange screen (P12) lands; mirrors `exchange.status`. */
export function ExchangeCard({ exchange: x }: { exchange: ExchangeOrder }) {
  const failed = x.status === "failed" || x.status === "refunded";
  const idx = EX_STEPS.indexOf(x.status as (typeof EX_STEPS)[number]);
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn(shell, "overflow-hidden")} data-agent-id={`exchange-${x.order_id}`}>
      <div className="flex items-center gap-3 p-4">
        <span className="bg-glow grid size-10 shrink-0 place-items-center rounded-full text-white">
          <Smartphone className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Token exchange</p>
          <p className="truncate text-[14px] font-medium text-fg">{x.plan?.name ?? (x.kind === "refuel" ? "Agent refuel" : "Caimex plan")}</p>
          <p className="text-[12px] text-muted">${x.plan?.price_usd ?? x.usd ?? "–"} value</p>
        </div>
        <p className="tabular text-[18px] font-medium text-fg">
          {formatAit(x.ait_cost)}
          <span className="ml-1 text-[12px] text-muted">AIT</span>
        </p>
      </div>
      <ol className="grid grid-cols-4 gap-1 px-4 pb-4" aria-label="Exchange status">
        {EX_STEPS.map((s, i) => {
          const on = !failed && idx >= i;
          const now = !failed && idx === i && s !== "completed";
          return (
            <li key={s} className="flex flex-col gap-1.5">
              <span className={cn("h-1 rounded-full", on ? (s === "completed" ? "bg-success" : "bg-glow") : "bg-surface-2", now && "animate-pulse")} />
              <span className={cn("text-[11px] capitalize", on ? "text-fg" : "text-muted")}>{s === "completed" ? "Active" : s}</span>
            </li>
          );
        })}
      </ol>
      {failed && <p className="border-t border-border px-4 py-2.5 text-[12px] text-danger">{x.error ?? "Not completed. Tokens returned."}</p>}
    </motion.div>
  );
}
