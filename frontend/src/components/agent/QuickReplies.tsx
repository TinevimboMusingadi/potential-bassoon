"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { sendUserText } from "@/realtime/actions";
import { selectLiveNegotiation, selectPendingApproval, useRealtime } from "@/realtime/store";

export const STARTERS = [
  "I need a suit and a watch for a wedding, budget 900",
  "Find me sneakers under 150",
  "Exchange my savings for a Caimex plan",
];

/** Context-aware suggestions: they double as the typed fallback for every step of the stage demo. */
export function useQuickReplies(contextualOnly = false): string[] {
  const live = useRealtime(selectLiveNegotiation);
  const pending = useRealtime(selectPendingApproval);
  const empty = useRealtime((s) => s.thread.length === 0);
  const lastAgent = useRealtime((s) => {
    for (let i = s.thread.length - 1; i >= 0; i--) {
      const t = s.thread[i];
      if (t.kind !== "message") continue;
      const m = s.messages[t.ref];
      if (m?.role === "customer_agent" && !m.streaming) return m.text;
      if (m?.role === "user") return "";
    }
    return "";
  });
  const hasOrders = useRealtime((s) => Object.keys(s.orders).length > 0);
  const hasExchange = useRealtime((s) => Object.keys(s.exchanges).length > 0);

  return useMemo(() => {
    if (empty) return STARTERS;
    if (pending) return ["Approve", "Reject"];
    if (live) {
      const target = live.product.id === "ht-p01" ? 320 : Math.round((live.max_budget * 0.92) / 5) * 5;
      return live.human.length ? ["Walk away"] : [`Don't go above ${target} and ask for a free ${live.shop.slug === "harare-tailoring" ? "tie" : "strap"}`, "Walk away"];
    }
    if (/shall i get the silver automatic|watch\?/i.test(lastAgent)) return ["Yes, get the watch", "Not now"];
    if (/want me to negotiate/i.test(lastAgent)) return ["Yes, negotiate it"];
    if (contextualOnly) return [];
    if (hasOrders && !hasExchange) return ["Exchange my savings for a Caimex plan", "What's my balance?"];
    return ["What's my balance?", "Find me a leather bag"];
  }, [empty, pending, live, lastAgent, hasOrders, hasExchange, contextualOnly]);
}

export function QuickReplies({ mode, className, contextualOnly }: { mode: "chat" | "voice"; className?: string; contextualOnly?: boolean }) {
  const replies = useQuickReplies(contextualOnly);
  if (!replies.length) return null;
  return (
    <div className={cn("no-scrollbar flex gap-2 overflow-x-auto", className)} aria-label="Suggestions">
      <AnimatePresence mode="popLayout" initial={false}>
        {replies.map((r) => (
          <motion.button
            key={r}
            type="button"
            layout
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            onClick={() => void sendUserText(r, mode)}
            data-agent-id={`quick-${r.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`}
            className="h-8 shrink-0 whitespace-nowrap rounded-full border border-border bg-surface px-3.5 text-[13px] text-fg transition-colors hover:border-border-strong hover:bg-surface-2"
          >
            {r}
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}
