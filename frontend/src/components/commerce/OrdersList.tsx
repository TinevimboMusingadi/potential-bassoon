"use client";
import { ChevronRight, QrCode } from "lucide-react";
import Link from "next/link";
import { isRealCommerce, useCommerceReady, useOrders } from "@/commerce/hooks";
import { useCommerce } from "@/commerce/store";
import type { Order } from "@/commerce/types";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { Stagger, StaggerItem } from "@/components/motion/Stagger";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { formatAit } from "@/lib/utils";
import { OrderStatusBadge, PageIntro, Skeleton, formatSlot, timeAgo } from "./bits";
import { SignInNote } from "./WalletView";

const isActive = (o: Order) => ["placed", "ready_for_pickup", "out_for_delivery"].includes(o.status);

function nextStep(o: Order) {
  if (o.status === "placed" && !o.fulfilment) return "Choose pickup or delivery";
  if (o.status === "placed") return o.fulfilment === "delivery" ? "Being prepared for delivery" : "Being prepared for pickup";
  if (o.status === "ready_for_pickup") return "Ready. Show your QR at the counter";
  if (o.status === "out_for_delivery") return o.slot_at ? `Arriving ${formatSlot(o.slot_at)}` : "On its way";
  if (o.status === "handed_over") return `Handed over ${timeAgo(o.timeline.at(-1)?.ts ?? o.created_at)}`;
  return `${formatAit(o.price)} AIT refunded`;
}

function OrderRow({ order, active }: { order: Order; active: boolean }) {
  return (
    <Link
      href={`/orders/${order.id}`}
      data-agent-id={`order-${order.id}`}
      className="group flex items-center gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-3 pr-4 shadow-card transition-colors hover:border-border-strong md:p-4"
    >
      <MediaFrame
        src={order.product.thumb_url || order.product.image_url}
        alt={order.product.title}
        category={order.product.category}
        sizes="88px"
        className="aspect-[4/5] w-[72px] shrink-0 rounded-xl md:w-[88px]"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="mt-2 truncate text-[15px] font-medium text-fg">{order.product.title}</p>
        <p className="truncate text-[13px] text-muted">
          {order.shop.name}
          {order.size ? ` · ${order.size}` : ""}
        </p>
        <p className="mt-1 truncate text-[13px] text-fg">{nextStep(order)}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <span className="tabular text-[15px] font-medium text-fg">
          {formatAit(order.price)}
          <span className="ml-1 text-[11px] text-muted">AIT</span>
        </span>
        {active ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-1 text-[11px] text-fg">
            <QrCode className="size-3" /> Pass
          </span>
        ) : (
          <ChevronRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5" />
        )}
      </div>
    </Link>
  );
}

export function OrdersList() {
  const ready = useCommerceReady();
  const orders = useOrders();
  const active = orders.filter(isActive);
  const past = orders.filter((o) => !isActive(o));
  const authState = useCommerce((s) => s.customerAuth);
  return (
    <div className="mx-auto max-w-[760px] px-5 pb-36 pt-10 md:px-8 md:pt-16">
      <PageIntro eyebrow="Orders" title="Your orders">
        Every deal your agent closes lands here, held in escrow until you get it.
      </PageIntro>

      {ready && isRealCommerce && authState !== "ok" && <SignInNote expired={authState === "expired"} />}

      {!ready ? (
        <div className="mt-10 flex flex-col gap-3" aria-busy>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[112px]" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          className="mt-10"
          title="No orders yet"
          body="Ask your agent to find something and negotiate. Deals show up here."
          action={
            <Button asChild variant="agent">
              <Link href="/agent">Talk to your agent</Link>
            </Button>
          }
        />
      ) : (
        <>
          {active.length > 0 && (
            <section className="mt-10">
              <h2 className="eyebrow mb-3">In progress · {active.length}</h2>
              <Stagger as="ul" className="flex flex-col gap-3">
                {active.map((o) => (
                  <StaggerItem as="li" key={o.id}>
                    <OrderRow order={o} active />
                  </StaggerItem>
                ))}
              </Stagger>
            </section>
          )}
          {past.length > 0 && (
            <section className="mt-10">
              <h2 className="eyebrow mb-3">Past</h2>
              <ul className="flex flex-col gap-3">
                {past.map((o) => (
                  <li key={o.id}>
                    <OrderRow order={o} active={false} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
