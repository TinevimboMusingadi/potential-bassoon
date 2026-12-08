"use client";
import { motion } from "framer-motion";
import { Loader2, PackageCheck, ScanLine, Store, Truck } from "lucide-react";
import { useState } from "react";
import type { Order, OrderStatus } from "@/commerce/types";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { formatSlot, timeAgo } from "@/components/commerce/bits";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";

const COLUMNS: { key: string; title: string; statuses: OrderStatus[] }[] = [
  { key: "new", title: "New", statuses: ["placed"] },
  { key: "ready", title: "Ready", statuses: ["ready_for_pickup"] },
  { key: "out", title: "Out for delivery", statuses: ["out_for_delivery"] },
  { key: "done", title: "Done", statuses: ["handed_over", "cancelled", "refunded"] },
];

/** Orders queue grouped by status, with Mark ready / Out for delivery / Scan QR. */
export function OrdersKanban({
  orders,
  onStatus,
  onScan,
  justHandedOver,
}: {
  orders: Order[];
  onStatus: (id: string, s: "ready_for_pickup" | "out_for_delivery") => Promise<unknown>;
  onScan: () => void;
  justHandedOver?: string | null;
}) {
  return (
    <div className="-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 no-scrollbar md:mx-0 md:grid md:grid-cols-4 md:overflow-visible md:px-0" data-agent-id="owner-kanban">
      {COLUMNS.map((col) => {
        const items = orders.filter((o) => col.statuses.includes(o.status));
        return (
          <section key={col.key} className="flex w-[82vw] max-w-[320px] shrink-0 snap-start flex-col rounded-[var(--radius-card)] bg-surface-2/60 p-2 md:w-auto md:max-w-none" aria-label={col.title} data-agent-id={`kanban-${col.key}`}>
            <header className="flex items-center justify-between px-2 pb-2 pt-1.5">
              <h3 className="text-[13px] font-semibold text-fg">{col.title}</h3>
              <span className="tabular rounded-full bg-surface px-2 py-0.5 text-[11px] text-muted">{items.length}</span>
            </header>
            <div className="flex flex-col gap-2">
              {items.length === 0 && <p className="rounded-xl border border-dashed border-border-strong px-3 py-6 text-center text-[12px] text-muted">Nothing here</p>}
              {items.map((o) => (
                <KanbanCard key={o.id} order={o} onStatus={onStatus} onScan={onScan} flash={justHandedOver === o.id} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function KanbanCard({
  order: o,
  onStatus,
  onScan,
  flash,
}: {
  order: Order;
  onStatus: (id: string, s: "ready_for_pickup" | "out_for_delivery") => Promise<unknown>;
  onScan: () => void;
  flash: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const act = async (s: "ready_for_pickup" | "out_for_delivery") => {
    setBusy(s);
    setErr(null);
    try {
      await onStatus(o.id, s);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't update the order");
    } finally {
      setBusy(null);
    }
  };
  const done = o.status === "handed_over" || o.status === "cancelled" || o.status === "refunded";
  return (
    <motion.article
      layout
      layoutId={`kanban-${o.id}`}
      transition={{ type: "spring", stiffness: 400, damping: 40 }}
      className={cn(
        "rounded-xl border bg-surface p-3 shadow-card",
        flash ? "border-success ring-2 ring-[color-mix(in_oklab,var(--success)_30%,transparent)]" : "border-border",
        done && !flash && "opacity-80",
      )}
      data-agent-id={`owner-order-${o.id}`}
    >
      <div className="flex gap-3">
        <MediaFrame src={o.product.thumb_url} alt="" category={o.product.category} sizes="48px" className="aspect-[4/5] w-11 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-fg">{o.product.title}</p>
          <p className="truncate text-[12px] text-muted">
            {o.customer?.name ?? "Customer"}
            {o.size ? ` · ${o.size}` : ""}
          </p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="tabular text-[13px] font-medium text-fg">{formatAit(o.price)} AIT</span>
            <span className="text-[11px] text-muted">{timeAgo(o.created_at)}</span>
          </div>
        </div>
      </div>
      <p className="mt-2.5 flex items-center gap-1.5 truncate text-[11px] text-muted">
        {o.fulfilment === "delivery" ? <Truck className="size-3 shrink-0" /> : <Store className="size-3 shrink-0" />}
        {o.fulfilment === "delivery"
          ? `${o.address ?? "Delivery"}${o.slot_at ? ` · ${formatSlot(o.slot_at)}` : ""}`
          : o.fulfilment === "pickup" || done
            ? "Pickup at the shop"
            : "Customer hasn't chosen yet"}
      </p>
      {o.status === "handed_over" && (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-success">
          <PackageCheck className="size-3" /> Handed over · escrow released
        </p>
      )}
      {(o.status === "cancelled" || o.status === "refunded") && <p className="mt-2 text-[11px] text-muted">Cancelled · refunded to customer</p>}

      {!done && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {o.status === "placed" && o.fulfilment !== "delivery" && (
            <Button size="sm" variant="secondary" className="h-8 flex-1" disabled={!!busy} onClick={() => act("ready_for_pickup")} data-agent-id={`mark-ready-${o.id}`}>
              {busy === "ready_for_pickup" && <Loader2 className="animate-spin" />}
              Mark ready
            </Button>
          )}
          {o.status === "placed" && o.fulfilment !== "pickup" && (
            <Button size="sm" variant="secondary" className="h-8 flex-1" disabled={!!busy} onClick={() => act("out_for_delivery")} data-agent-id={`mark-out-${o.id}`}>
              {busy === "out_for_delivery" && <Loader2 className="animate-spin" />}
              Out for delivery
            </Button>
          )}
          {(o.status === "ready_for_pickup" || o.status === "out_for_delivery") && (
            <Button size="sm" className="h-8 flex-1" onClick={onScan} data-agent-id={`scan-${o.id}`}>
              <ScanLine /> Scan QR
            </Button>
          )}
        </div>
      )}
      {err && (
        <p role="alert" className="mt-2 text-[11px] text-danger">
          {err}
        </p>
      )}
    </motion.article>
  );
}
