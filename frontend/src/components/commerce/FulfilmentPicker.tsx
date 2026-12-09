"use client";
import { Check, Loader2, MapPin, Store, Truck } from "lucide-react";
import { useMemo, useState } from "react";
import { isMockApi } from "@/api/config";
import { DELIVERY_FEE } from "@/commerce/seed-state";
import type { Fulfilment, Order } from "@/commerce/types";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import { formatSlot } from "./bits";

const REAL_DEFAULT_DELIVERY_FEE = 20;

const SHOP_ADDRESS: Record<string, string> = {
  "harare-tailoring": "Shop 12, Fife Avenue Shopping Centre, Harare",
  "sable-and-steel": "Sam Levy's Village, Borrowdale",
  "kopje-kicks": "Kopje Plaza, Jason Moyo Ave, Harare",
  "zuva-atelier": "Arundel Village, Mt Pleasant",
  "mbare-leather": "Mbare Musika, Stall 48",
  "avenues-tech": "First Street Mall, Harare",
  "pulse-wearables": "Fife Street, Bulawayo",
  "borrowdale-motors": "Borrowdale Road, Harare",
  "highfield-fabrics": "Machipisa Shopping Centre, Highfield",
  "kumusha-home": "Herbert Chitepo Street, Mutare",
  "ruva-hair-beauty": "Avondale Shopping Centre, Harare",
};

function upcomingSlots(now = new Date()) {
  const out: { iso: string; label: string; day: string }[] = [];
  const base = new Date(now);
  base.setMinutes(0, 0, 0);
  for (let d = 0; d < 2; d++) {
    for (const h of [10, 13, 16, 18]) {
      const t = new Date(base);
      t.setDate(base.getDate() + d);
      t.setHours(h);
      if (t.getTime() - now.getTime() < 60 * 60_000) continue;
      out.push({
        iso: t.toISOString(),
        day: d === 0 ? "Today" : "Tomorrow",
        label: `${String(h).padStart(2, "0")}:00–${String(h + 1).padStart(2, "0")}:00`,
      });
    }
  }
  return out.slice(0, 6);
}

/** Pickup at the shop vs delivery (address + slot, flat AIT fee per shop). POST /orders/{id}/fulfilment */
export function FulfilmentPicker({
  order,
  onSave,
}: {
  order: Order;
  onSave: (f: { mode: Fulfilment; address?: string; slot_at?: string }) => Promise<unknown>;
}) {
  const locked = order.status !== "placed";
  const [editing, setEditing] = useState(order.fulfilment === null);
  const [mode, setMode] = useState<Fulfilment>(order.fulfilment ?? "pickup");
  const [address, setAddress] = useState(order.address ?? "14 Fife Ave, Avondale, Harare");
  const slots = useMemo(() => upcomingSlots(), []);
  const [slot, setSlot] = useState<string | null>(order.slot_at ?? null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Real API: delivery_fee is 0 until delivery is chosen; show the shop's flat fee up front.
  // (the backend's Shop.delivery_fee_ait defaults to 20 for every seeded shop).
  const fee = order.delivery_fee || (isMockApi ? DELIVERY_FEE[order.shop.slug] : REAL_DEFAULT_DELIVERY_FEE) || 0;
  const shopAddress = SHOP_ADDRESS[order.shop.slug] ?? order.shop.name;

  if ((!editing && order.fulfilment) || locked) {
    return (
      <div className="flex items-start gap-4" data-agent-id="fulfilment-summary">
        <span className="grid size-10 shrink-0 place-items-center rounded-full border border-border bg-surface-2">
          {order.fulfilment === "delivery" ? <Truck className="size-4" strokeWidth={1.75} /> : <Store className="size-4" strokeWidth={1.75} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium text-fg">
            {order.fulfilment === "delivery" ? "Delivery" : order.fulfilment === "pickup" ? "Pickup at the shop" : "Handed over at the shop"}
          </p>
          <p className="mt-0.5 text-[13px] text-muted">
            {order.fulfilment === "delivery"
              ? `${order.address ?? ""}${order.slot_at ? ` · ${formatSlot(order.slot_at)}` : ""}`
              : shopAddress}
          </p>
          {order.rider && order.status === "out_for_delivery" && (
            <p className="mt-1 text-[13px] text-fg">Rider: {order.rider}</p>
          )}
        </div>
        {!locked && (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)} data-agent-id="fulfilment-change">
            Change
          </Button>
        )}
      </div>
    );
  }

  const canSave = mode === "pickup" || (address.trim().length > 4 && !!slot);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!canSave) return;
        setSaving(true);
        setErr(null);
        try {
          await onSave({ mode, address: mode === "delivery" ? address.trim() : undefined, slot_at: mode === "delivery" ? (slot ?? undefined) : undefined });
          setEditing(false);
        } catch (e2) {
          setErr(e2 instanceof Error ? e2.message : "Couldn't save. Try again.");
        } finally {
          setSaving(false);
        }
      }}
    >
      <div role="radiogroup" aria-label="How do you want it?" className="grid grid-cols-2 gap-3">
        {(
          [
            { v: "pickup", icon: Store, title: "Pickup", sub: "Free · at the shop" },
            { v: "delivery", icon: Truck, title: "Delivery", sub: `+${formatAit(fee)} AIT · Harare` },
          ] as const
        ).map((o) => {
          const on = mode === o.v;
          return (
            <button
              key={o.v}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setMode(o.v)}
              data-agent-id={`fulfilment-${o.v}`}
              className={cn(
                "relative flex flex-col items-start gap-3 rounded-2xl border p-4 text-left transition-colors duration-150",
                on ? "border-fg bg-surface" : "border-border bg-surface hover:border-border-strong",
              )}
            >
              <o.icon className="size-5 text-fg" strokeWidth={1.6} />
              <span>
                <span className="block text-[15px] font-medium text-fg">{o.title}</span>
                <span className="block text-[12px] text-muted">{o.sub}</span>
              </span>
              {on && (
                <span className="absolute right-3 top-3 grid size-5 place-items-center rounded-full bg-accent text-accent-fg">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {mode === "pickup" ? (
        <p className="flex items-start gap-2 text-[13px] text-muted">
          <MapPin className="mt-0.5 size-3.5 shrink-0" />
          {shopAddress}. Open Mon–Sat, 08:30–17:30.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-fg">Address</span>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              autoComplete="street-address"
              data-agent-id="delivery-address"
              className="h-12 rounded-xl border border-border bg-surface px-4 text-[15px] text-fg outline-none transition-colors placeholder:text-muted focus:border-fg"
              placeholder="Street, suburb"
            />
          </label>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-fg">Delivery slot</legend>
            <div role="radiogroup" aria-label="Delivery slot" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {slots.map((sl, i) => {
                const on = slot === sl.iso;
                return (
                  <button
                    key={sl.iso}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setSlot(sl.iso)}
                    data-agent-id={`delivery-slot-${i}`}
                    className={cn(
                      "flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-colors",
                      on ? "border-accent bg-accent text-accent-fg" : "border-border bg-surface text-fg hover:border-border-strong",
                    )}
                  >
                    <span className={cn("text-[11px]", on ? "opacity-70" : "text-muted")}>{sl.day}</span>
                    <span className="tabular text-[13px] font-medium">{sl.label}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>
      )}

      {err && (
        <p role="alert" className="text-[13px] text-danger">
          {err}
        </p>
      )}
      <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
        <div>
          <p className="text-[12px] text-muted">Total</p>
          <p className="tabular text-[17px] font-medium text-fg">
            {formatAit(order.price + (mode === "delivery" ? fee : 0))} <span className="text-[13px] text-muted">AIT</span>
          </p>
        </div>
        <div className="flex gap-2">
          {order.fulfilment && (
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={!canSave || saving} data-agent-id="fulfilment-confirm">
            {saving ? <Loader2 className="animate-spin" /> : <Check />}
            {saving ? "Saving" : "Confirm"}
          </Button>
        </div>
      </div>
    </form>
  );
}
