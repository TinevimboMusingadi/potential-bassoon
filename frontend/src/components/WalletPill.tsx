"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Lock } from "lucide-react";
import { RollingNumber } from "@/components/agent/RollingNumber";
import { cn, formatAit } from "@/lib/utils";
import { useNetMonitor } from "@/net/network";
import { useRealtimeBoot } from "@/realtime/connection";
import { useRealtime } from "@/realtime/store";

/**
 * Wallet balance from the event store (`wallet.updated`); shows escrow held when non-zero.
 * Lives in the header on every page, so it also boots the realtime connection + net monitor.
 * Ghost-cursor target: `wallet`.
 */
export function WalletPill({ balance: fallback = 1000, className }: { balance?: number; className?: string }) {
  useRealtimeBoot("phone");
  useNetMonitor();
  const wallet = useRealtime((s) => s.wallet);
  const balance = wallet?.balance ?? fallback;
  const held = wallet?.held ?? 0;
  return (
    <div
      data-agent-id="wallet"
      aria-label={`Wallet balance ${formatAit(balance)} AIT${held ? `, ${formatAit(held)} held in escrow` : ""}`}
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-full border border-border bg-surface pl-2 pr-3.5 text-[13px] text-fg",
        className,
      )}
    >
      <span
        aria-hidden
        className="grid size-5 place-items-center rounded-full bg-accent text-[9px] font-bold tracking-tight text-accent-fg"
      >
        AI
      </span>
      <RollingNumber value={balance} className="font-medium" />
      <span className="text-muted">AIT</span>
      <AnimatePresence initial={false}>
        {held > 0 && (
          <motion.span
            key="held"
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: "auto" }}
            exit={{ opacity: 0, width: 0 }}
            className="hidden items-center gap-1 overflow-hidden border-l border-border pl-2 text-muted sm:inline-flex"
            aria-hidden
          >
            <Lock className="size-3" />
            <span className="tabular whitespace-nowrap">{formatAit(held)}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
