"use client";
import { motion } from "framer-motion";
import { Mic } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatAit } from "@/lib/utils";
import { selectLiveNegotiation, selectPendingApproval, useRealtime } from "@/realtime/store";
import { Orb } from "@/visuals/Orb";

/** Floating glass dock: the always-available door to your agent. Reflects live agent activity. */
export function AgentDock() {
  const pathname = usePathname();
  const live = useRealtime(selectLiveNegotiation);
  const pending = useRealtime(selectPendingApproval);
  if (pathname.startsWith("/agent") || pathname.startsWith("/design")) return null;
  const label = pending
    ? `Approve ${formatAit(pending.amount)} AIT`
    : live
      ? `Negotiating with ${live.shop.agent_name}…`
      : "Talk to your agent";
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 400, damping: 40, delay: 0.25 }}
      className="pointer-events-none fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 flex justify-center px-4"
    >
      <Link
        href="/agent"
        data-agent-id="agent-dock"
        className={`glass group pointer-events-auto flex items-center gap-3 rounded-full border py-2 pl-2 pr-2 shadow-pop transition-transform duration-200 hover:-translate-y-0.5 ${live || pending ? "ai-ring" : "border-border"}`}
      >
        <Orb size={36} tint={live && !pending ? live.shop.theme_color : undefined} />
        <span className="pr-1 text-sm font-medium tracking-[-0.01em] text-fg" aria-live="polite">
          {label}
        </span>
        <span className="grid size-9 place-items-center rounded-full bg-accent text-accent-fg transition-transform group-hover:scale-105">
          <Mic className="size-4" strokeWidth={2} />
        </span>
      </Link>
    </motion.div>
  );
}
