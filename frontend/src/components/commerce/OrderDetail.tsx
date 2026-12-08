"use client";
import { ArrowLeft, ScanLine } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { isRealCommerce, useCommerceReady, useOrder } from "@/commerce/hooks";
import { useCommerce } from "@/commerce/store";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { formatAit } from "@/lib/utils";
import { OrderStatusBadge, Skeleton, orderTotal, timeAgo } from "./bits";
import { FulfilmentPicker } from "./FulfilmentPicker";
import { HandoverQR } from "./HandoverQR";
import { OrderTimeline } from "./OrderTimeline";

/** /orders/[id]: product summary, fulfilment, timeline and the handover QR (phone-first). */
export function OrderDetail({ id }: { id: string }) {
  const ready = useCommerceReady();
  const { order, loading, error, lastHandover, setFulfilment, cancelOrder, simulateScan } = useOrder(id);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const shop = useCommerce((s) => s.shops.find((x) => x.slug === order?.shop.slug));
  // Celebrate only if the handover happens while this page is open (or within the last few seconds).
  const mountedAt = useRef(Date.now());
  const celebrate = !!lastHandover && Date.parse(lastHandover.at) > mountedAt.current - 8000;
  const [scanning, setScanning] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (celebrate) document.getElementById("handover")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [celebrate]);

  if (!ready || loading) return <OrderDetailSkeleton />;
  if (!order)
    return (
      <div className="mx-auto max-w-[640px] px-5 py-16">
        <EmptyState
          title="Order not found"
          body={
            isRealCommerce && error
              ? `${error}. Sign in with the account that placed it.`
              : "It may belong to another account, or the demo was reset."
          }
          action={
            <Button asChild variant="secondary">
              <Link href="/orders">Your orders</Link>
            </Button>
          }
        />
      </div>
    );

  const active = ["placed", "ready_for_pickup", "out_for_delivery"].includes(order.status);
  const sealed = order.status === "handed_over";
  const showPass = active || sealed;

  return (
    <div className="mx-auto max-w-[1120px] px-5 pb-36 pt-6 md:px-8 md:pt-10" data-agent-id={`order-${order.id}`}>
      <Link href="/orders" className="group inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg" data-agent-id="back-orders">
        <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" />
        Orders
      </Link>

      {/* Phone: header, summary, pass, fulfilment, progress. Desktop: pass pinned on the right. */}
      <div className="mt-6 grid items-start gap-6 md:grid-cols-12 md:gap-x-10">
          <header className="order-1 md:order-none md:col-span-7 md:col-start-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <OrderStatusBadge status={order.status} />
              <span className="tabular text-[12px] text-muted">
                {order.id} · {timeAgo(order.created_at)}
              </span>
            </div>
            <h1 className="mt-4 text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] text-fg md:text-[36px]">
              {order.product.title}
            </h1>
            <p className="mt-1 text-[15px] text-muted">
              {order.shop.name}
              {order.size ? ` · Size ${order.size}` : ""}
            </p>
          </header>

          <section className="flex gap-4 order-2 rounded-[var(--radius-card)] md:order-none md:col-span-7 md:col-start-1 border border-border bg-surface p-4 shadow-card">
            <Link href={`/product/${order.product.id}`} className="shrink-0" data-agent-id={`order-product-${order.product.id}`}>
              <MediaFrame
                src={order.product.thumb_url || order.product.image_url}
                alt={order.product.title}
                category={order.product.category}
                tint={shop?.theme_color}
                sizes="96px"
                className="aspect-[4/5] w-[84px] rounded-xl md:w-[96px]"
              />
            </Link>
            <dl className="grid flex-1 grid-cols-2 content-center gap-x-4 gap-y-3 text-[13px]">
              <div>
                <dt className="text-muted">Deal price</dt>
                <dd className="tabular text-[17px] font-medium text-fg">
                  {formatAit(order.price)} <span className="text-[12px] text-muted">AIT</span>
                </dd>
              </div>
              {order.list_price && order.saved ? (
                <div>
                  <dt className="text-muted">Your agent saved</dt>
                  <dd className="tabular text-[17px] font-medium text-success">{formatAit(order.saved)} AIT</dd>
                </div>
              ) : null}
              {order.list_price ? (
                <div>
                  <dt className="text-muted">List price</dt>
                  <dd className="tabular text-fg line-through decoration-[var(--text-muted)]">{formatAit(order.list_price)}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-muted">Total</dt>
                <dd className="tabular text-fg">{formatAit(orderTotal(order))} AIT</dd>
              </div>
            </dl>
          </section>

          <section className="order-4 rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-card md:order-none md:col-span-7 md:col-start-1 md:p-6">
            <h2 className="mb-4 text-sm font-medium text-fg">How you&rsquo;ll get it</h2>
            {order.status === "cancelled" || order.status === "refunded" ? (
              <p className="text-[13px] text-muted">This order was cancelled. Nothing to collect.</p>
            ) : (
              <FulfilmentPicker key={`${order.fulfilment}-${order.status}`} order={order} onSave={(f) => setFulfilment(order.id, f)} />
            )}
          </section>

          <section className="order-5 rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-card md:order-none md:col-span-7 md:col-start-1 md:p-6">
            <h2 className="mb-5 text-sm font-medium text-fg">Progress</h2>
            <OrderTimeline order={order} />
          </section>

        <div className="order-3 md:order-none md:col-span-5 md:col-start-8 md:row-span-4 md:row-start-1 md:self-stretch" id="handover">
          <div className="md:sticky md:top-24">
            {showPass ? (
              <HandoverQR
                order={order}
                sealed={sealed}
                celebrate={celebrate}
                shopAvatar={shop?.agent_avatar_url || shop?.logo_url}
                shopTint={shop?.theme_color}
              />
            ) : (
              <div className="rounded-[22px] border border-dashed border-border-strong p-8 text-center">
                <p className="font-display text-[32px] text-fg">Refunded</p>
                <p className="mt-2 text-sm text-muted">{formatAit(order.price)} AIT is back in your wallet.</p>
                <Button asChild variant="secondary" className="mt-5">
                  <Link href="/wallet" data-agent-id="order-open-wallet">
                    Open wallet
                  </Link>
                </Button>
              </div>
            )}

            {active && (
              <div className="mt-4 flex items-center justify-between px-1">
                <Button
                  variant="link"
                  className="text-[13px] text-muted"
                  disabled={cancelling}
                  data-agent-id="order-cancel"
                  onClick={async () => {
                    if (!window.confirm(`Cancel this order? ${order.price} AIT goes back to your wallet.`)) return;
                    setCancelling(true);
                    await cancelOrder(order.id);
                    setCancelling(false);
                  }}
                >
                  {cancelling ? "Cancelling…" : "Cancel order"}
                </Button>
                {/* Hidden dev control: simulates the shop scanning this QR (no second device needed). */}
                <button
                  type="button"
                  data-agent-id="dev-simulate-scan"
                  title="Dev: simulate the shop scanning this QR"
                  disabled={scanning}
                  onClick={async () => {
                    setScanning(true);
                    setScanNote(null);
                    const r = await simulateScan(order.id);
                    if (!r.ok) setScanNote(r.message);
                    setScanning(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] text-muted opacity-25 transition-opacity hover:opacity-100 focus-visible:opacity-100"
                >
                  <ScanLine className="size-3" />
                  {scanning ? "Scanning…" : "Simulate scan"}
                </button>
              </div>
            )}
            {scanNote && <p className="mt-1 px-1 text-right text-[11px] text-muted">{scanNote}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function OrderDetailSkeleton() {
  return (
    <div className="mx-auto max-w-[1120px] px-5 pb-36 pt-6 md:px-8 md:pt-10" aria-busy>
      <Skeleton className="h-4 w-20" />
      <div className="mt-6 grid gap-6 md:grid-cols-12 md:gap-10">
        <div className="flex flex-col gap-6 md:col-span-7">
          <Skeleton className="h-24" />
          <Skeleton className="h-32" />
          <Skeleton className="h-48" />
        </div>
        <Skeleton className="h-[560px] md:col-span-5" />
      </div>
    </div>
  );
}
