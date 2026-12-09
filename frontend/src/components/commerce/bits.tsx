"use client";
import type * as React from "react";
import { Badge } from "@/components/ui/badge";
import type { Order, OrderStatus } from "@/commerce/types";
import { cn } from "@/lib/utils";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: "Placed",
  ready_for_pickup: "Ready for pickup",
  out_for_delivery: "Out for delivery",
  handed_over: "Handed over",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

export function OrderStatusBadge({ status, className }: { status: OrderStatus; className?: string }) {
  const variant =
    status === "handed_over" ? "success" : status === "cancelled" || status === "refunded" ? "muted" : "outline";
  return (
    <Badge variant={variant} className={className}>
      {(status === "ready_for_pickup" || status === "out_for_delivery" || status === "placed") && (
        <span
          aria-hidden
          className={cn("size-1.5 rounded-full", status === "placed" ? "bg-muted" : "bg-[var(--glow-a)]")}
        />
      )}
      {STATUS_LABEL[status]}
    </Badge>
  );
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function timeAgo(iso: string, now = Date.now()) {
  const s = Math.round((Date.parse(iso) - now) / 1000);
  const a = Math.abs(s);
  if (a < 45) return "just now";
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
  return rtf.format(Math.round(s / 86400), "day");
}

export function formatSlot(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const t = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${day}, ${t}`;
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function formatDateTime(iso: string) {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · ${formatTime(iso)}`;
}

export const orderTotal = (o: Order) => o.price + (o.fulfilment === "delivery" ? o.delivery_fee : 0);

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("shimmer rounded-[var(--radius-card)] bg-surface-2", className)} />;
}

export function PageIntro({
  eyebrow,
  title,
  children,
  className,
  aside,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  aside?: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-6 md:flex-row md:items-end md:justify-between", className)}>
      <div>
        {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
        <h1 className="font-display text-[44px] text-fg md:text-[60px]">{title}</h1>
        {children && <div className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted">{children}</div>}
      </div>
      {aside}
    </div>
  );
}

/** Mono label/value stat */
export function Stat({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <span className="eyebrow">{label}</span>
      <span className="text-fg">{children}</span>
    </div>
  );
}
