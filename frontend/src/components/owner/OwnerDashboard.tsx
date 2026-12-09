"use client";
import { AnimatePresence, motion } from "framer-motion";
import { BarChart3, Check, LayoutGrid, LogOut, Radio, RotateCcw, ScanLine, Sparkles } from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { isRealCommerce, useCommerceReady, useOwner } from "@/commerce/hooks";
import { RETIRED_CODES } from "@/commerce/store";
import { Skeleton } from "@/components/commerce/bits";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";
import { AgentStudio } from "./AgentStudio";
import { EarningsPanel } from "./EarningsPanel";
import { FuelGauge } from "./FuelGauge";
import { LivePanel } from "./LivePanel";
import { OrdersKanban } from "./OrdersKanban";
import { OwnerLogin } from "./OwnerLogin";
import { QRScanner } from "./QRScanner";

export type OwnerTab = "live" | "orders" | "studio" | "earnings";
const TABS: { key: OwnerTab; label: string; icon: typeof Radio }[] = [
  { key: "live", label: "Live", icon: Radio },
  { key: "orders", label: "Orders", icon: LayoutGrid },
  { key: "studio", label: "Agent studio", icon: Sparkles },
  { key: "earnings", label: "Earnings", icon: BarChart3 },
];

/** /owner: login gate + OwnerShell (sidebar on laptop, tab bar on phone). */
export function OwnerDashboard({ initialTab = "orders", liveSlot }: { initialTab?: OwnerTab; liveSlot?: React.ReactNode }) {
  const ready = useCommerceReady();
  const o = useOwner();
  const [tab, setTabState] = useState<OwnerTab>(initialTab);
  const [scanOpen, setScanOpen] = useState(false);
  const mountedAt = useRef(Date.now());
  const [toast, setToast] = useState<{ id: string; amount: number } | null>(null);

  const setTab = (t: OwnerTab) => {
    setTabState(t);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url);
  };

  // Celebrate handovers that arrive from elsewhere (customer tab "simulate scan", realtime).
  const lh = o.lastHandover;
  useEffect(() => {
    if (!lh || scanOpen || Date.parse(lh.at) < mountedAt.current) return;
    setToast({ id: lh.order_id, amount: lh.amount });
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [lh, scanOpen]);

  const demoCodes = useMemo(() => {
    if (!o.session) return [];
    // Real mode: the owner never sees customers' codes (the server only gives them to the customer).
    if (isRealCommerce) return [];
    const mine = o.shopOrders.filter((x) => x.handover).map((x) => ({ label: `${x.customer?.name} · ${x.product.title}`, code: x.handover!.code6 }));
    const other = Object.values(o.orders).find((x) => x.handover && x.shop.slug !== o.session!.shop.slug);
    const used = Object.entries(RETIRED_CODES).find(([, id]) => o.orders[id]?.status === "handed_over");
    return [
      ...mine,
      ...(other ? [{ label: `Wrong shop · ${other.shop.name}`, code: other.handover!.code6 }] : []),
      ...(used ? [{ label: "Already used", code: used[0] }] : []),
    ];
  }, [o.session, o.shopOrders, o.orders]);

  if (!ready)
    return (
      <div className="mx-auto max-w-[1440px] px-5 py-10 md:px-8">
        <Skeleton className="h-[640px]" />
      </div>
    );
  if (!o.session) return <OwnerLogin />;

  const { shop, agent } = o.session;
  const counts = {
    orders: o.shopOrders.filter((x) => ["placed", "ready_for_pickup", "out_for_delivery"].includes(x.status)).length,
  };

  return (
    <div className="mx-auto flex max-w-[1440px] gap-8 px-5 pb-36 pt-6 md:px-8 lg:pt-8" data-agent-id="owner-dashboard">
      {/* sidebar */}
      <aside className="sticky top-24 hidden h-[calc(100dvh-8rem)] w-[232px] shrink-0 flex-col lg:flex" aria-label="Owner navigation">
        <div className="flex items-center gap-3 px-2">
          <span className="relative size-10 shrink-0 overflow-hidden rounded-full" style={{ boxShadow: `0 0 0 1.5px ${shop.theme_color}` }}>
            {shop.agent_avatar_url ? <Image src={shop.agent_avatar_url} alt="" fill sizes="40px" className="object-cover" /> : <Orb size={40} tint={shop.theme_color} still />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold text-fg">{shop.name}</p>
            <p className="truncate text-[12px] text-muted">Owner · agent {agent.name}</p>
          </div>
        </div>
        <nav className="mt-8 flex flex-col gap-0.5">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              aria-current={tab === t.key ? "page" : undefined}
              data-agent-id={`owner-tab-${t.key}`}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] transition-colors",
                tab === t.key ? "bg-surface-2 font-medium text-fg" : "text-muted hover:bg-surface-2/60 hover:text-fg",
              )}
            >
              <t.icon className="size-4" strokeWidth={1.75} />
              <span className="flex-1">{t.label}</span>
              {t.key === "live" && <span className="size-1.5 animate-pulse rounded-full bg-[var(--glow-b)]" />}
              {t.key === "orders" && counts.orders > 0 && <span className="tabular text-[11px] text-muted">{counts.orders}</span>}
            </button>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-4 border-t border-border px-2 pt-5">
          {o.fuel && (
            <button type="button" onClick={() => setTab("earnings")} className="text-left" aria-label="Agent fuel, open earnings">
              <p className="eyebrow mb-2">{agent.name}&rsquo;s fuel</p>
              <FuelGauge fuel={o.fuel} agentName={agent.name} balance={o.balance} compact />
            </button>
          )}
          <div>
            <p className="eyebrow mb-1">Balance</p>
            <p className="tabular text-[15px] font-medium text-fg">{formatAit(o.balance)} AIT</p>
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => o.setSession(null)} data-agent-id="owner-logout">
              <LogOut /> Sign out
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={o.resetDemo}
              title={isRealCommerce ? "Reload from the server" : "Reset the demo data"}
              data-agent-id="owner-reset-demo"
              className="text-muted"
            >
              <RotateCcw /> {isRealCommerce ? "Refresh" : "Reset"}
            </Button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow lg:hidden">{shop.name}</p>
            <h1 className="mt-1 font-display text-[40px] leading-none text-fg md:text-[52px] lg:mt-0">{TABS.find((t) => t.key === tab)?.label}</h1>
          </div>
          <Button size="lg" onClick={() => setScanOpen(true)} data-agent-id="owner-scan">
            <ScanLine /> Scan QR
          </Button>
        </header>

        {/* phone/tablet tabs */}
        <nav className="-mx-5 mt-5 flex gap-1 overflow-x-auto px-5 no-scrollbar lg:hidden" aria-label="Owner sections">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              aria-current={tab === t.key ? "page" : undefined}
              data-agent-id={`owner-tab-${t.key}-mobile`}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
                tab === t.key ? "border-accent bg-accent text-accent-fg" : "border-border bg-surface text-fg",
              )}
            >
              <t.icon className="size-3.5" />
              {t.label}
            </button>
          ))}
        </nav>

        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="mt-6 lg:mt-8">
          {tab === "live" && <LivePanel theatre={liveSlot} />}
          {tab === "orders" && (
            <OrdersKanban orders={o.shopOrders} onStatus={o.setStatus} onScan={() => setScanOpen(true)} justHandedOver={toast?.id ?? null} />
          )}
          {tab === "studio" && <AgentStudio />}
          {tab === "earnings" && <EarningsPanel />}
        </motion.div>
      </div>

      <QRScanner open={scanOpen} onOpenChange={setScanOpen} onCode={(raw) => o.handover(raw, shop.slug)} demoCodes={demoCodes} />

      <AnimatePresence>
        {toast && (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8 }}
            className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-border bg-surface py-2 pl-2 pr-5 shadow-pop"
            data-agent-id="owner-handover-toast"
          >
            <span className="grid size-9 place-items-center rounded-full bg-success text-white">
              <Check className="size-4" strokeWidth={3} />
            </span>
            <span className="text-[14px] font-medium text-fg">Handed over</span>
            <span className="tabular text-[14px] font-medium text-success">+{formatAit(toast.amount)} AIT</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
