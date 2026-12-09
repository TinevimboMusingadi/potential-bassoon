"use client";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Mic, MonitorSmartphone } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { PairPanel } from "@/app/pair/PairPanel";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { formatAit } from "@/lib/utils";
import { selectActiveNegotiation, selectPendingApproval, useRealtime } from "@/realtime/store";
import { useHydrated } from "@/visuals/env";
import { useGhostStatus } from "@/visuals/ghost/ghost";
import { LiveNegotiationTheatre } from "@/visuals/live/LiveTheatre";
import { AgentOrb } from "@/visuals/orb/AgentOrb";

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 719px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

/** How long a finished negotiation stays on screen (settle burst / walk-away). */
const LINGER_MS = 9000;

/**
 * Floating glass dock: the always-available door to your agent. Reflects live agent activity:
 * the ghost cursor driving (thinking orb), a live negotiation (compact Negotiation Theatre above the pill),
 * a pending approval. Also the "Pair a screen" entry for the projector (/pair).
 */
export function AgentDock() {
  const pathname = usePathname();
  // Live state comes from the realtime store, which may fill before this hydrates (#418).
  const hydrated = useHydrated();
  const storeNego = useRealtime(selectActiveNegotiation);
  const storePending = useRealtime(selectPendingApproval);
  const storeDriving = useGhostStatus((s) => s.running);
  const nego = hydrated ? storeNego : undefined;
  const pending = hydrated ? storePending : undefined;
  const driving = hydrated && storeDriving;
  const narrow = useNarrow();
  const live = nego?.status === "live" ? nego : undefined;

  // Show the theatre while live, and for a beat after it settles.
  const [lingering, setLingering] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<string | null>(null);
  useEffect(() => {
    if (!nego || nego.status === "live") return;
    setLingering(nego.id);
    const t = setTimeout(() => setLingering(null), LINGER_MS);
    return () => clearTimeout(t);
  }, [nego?.id, nego?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (pathname.startsWith("/agent") || pathname.startsWith("/design")) return null;
  const showTheatre = !!nego && (nego.status === "live" || lingering === nego.id);
  const open = showTheatre && collapsed !== nego?.id;

  const label = pending
    ? `Approve ${formatAit(pending.amount)} AIT`
    : live
      ? `Negotiating with ${live.shop.agent_name}…`
      : driving
        ? "Your agent is browsing…"
        : "Talk to your agent";
  const orbState = live ? "speaking" : pending ? "listening" : driving ? "thinking" : "idle";

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 400, damping: 40, delay: 0.25 }}
      className="pointer-events-none fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-3 px-4"
    >
      <AnimatePresence>
        {open && nego && (
          <motion.div
            key={nego.id}
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            data-agent-id="dock-theatre"
            className="glass no-scrollbar pointer-events-auto relative max-h-[calc(100dvh-150px)] w-[min(900px,calc(100vw-32px))] overflow-y-auto overflow-x-hidden rounded-[28px] border border-border shadow-pop"
          >
            <button
              type="button"
              onClick={() => setCollapsed(nego.id)}
              aria-label="Hide the negotiation"
              className="sticky float-right right-3 top-3 z-10 -mb-8 mr-3 mt-3 grid size-8 place-items-center rounded-full border border-border bg-surface text-muted hover:text-fg"
            >
              <ChevronDown className="size-4" />
            </button>
            <LiveNegotiationTheatre negotiationId={nego.id} height={narrow ? undefined : 500} />
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex items-center gap-2">
        <Link
          href="/agent"
          data-agent-id="agent-dock"
          onClick={(e) => {
            // While a negotiation is live but hidden, the first tap brings the theatre back.
            if (showTheatre && !open && nego) {
              e.preventDefault();
              setCollapsed(null);
            }
          }}
          className={`glass group pointer-events-auto flex items-center gap-3 rounded-full border py-2 pl-2 pr-2 shadow-pop transition-transform duration-200 hover:-translate-y-0.5 ${live || pending || driving ? "ai-ring" : "border-border"}`}
        >
          <AgentOrb size={36} state={orbState} hue={live && !pending ? live.shop.theme_color : undefined} aria-label="" />
          <span className="pr-1 text-sm font-medium tracking-[-0.01em] text-fg" aria-live="polite">
            {label}
          </span>
          <span className="grid size-9 place-items-center rounded-full bg-accent text-accent-fg transition-transform group-hover:scale-105">
            <Mic className="size-4" strokeWidth={2} />
          </span>
        </Link>
        <Sheet>
          <SheetTrigger
            data-agent-id="pair-screen"
            aria-label="Pair a screen (show the agent on a projector)"
            title="Pair a screen"
            className="glass pointer-events-auto grid size-[52px] place-items-center rounded-full border border-border text-muted shadow-pop transition-colors hover:text-fg"
          >
            <MonitorSmartphone className="size-[18px]" strokeWidth={1.75} />
          </SheetTrigger>
          <SheetContent side="bottom" title="Pair a screen" className="mx-auto w-full max-w-[640px] sm:bottom-4 sm:rounded-[24px] sm:border">
            <div className="no-scrollbar overflow-y-auto px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-2">
              <h2 className="mb-6 font-display text-[32px] leading-[1.05] text-fg">Show your agent on the big screen.</h2>
              <PairPanel compact />
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </motion.div>
  );
}
