"use client";
import { motion } from "framer-motion";
import { Clock, Mic, MousePointer2, Zap } from "lucide-react";
import { memo, useEffect, useMemo, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useRealtime, type ChatMessage, type ThreadItem } from "@/realtime/store";
import { useSettings } from "@/stores/settings";
import { Orb } from "@/visuals/Orb";
import { ApprovalCard, BookingCard, ExchangeCard, OrderCard, SearchResultsCard } from "./cards";
import { OfferCard } from "./OfferCard";

const rise = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 } };

function UserBubble({ m }: { m: ChatMessage }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <div
        className={cn(
          "max-w-[85%] whitespace-pre-wrap rounded-[20px] rounded-br-md bg-accent px-4 py-2.5 text-[15px] leading-snug text-accent-fg",
          m.queued && "opacity-60",
        )}
      >
        {m.text}
      </div>
      <p className="flex items-center gap-1.5 pr-1 text-[11px] text-muted">
        {m.mode === "voice" && (
          <span className="inline-flex items-center gap-1" aria-label="Spoken">
            <Mic className="size-3" /> Voice
          </span>
        )}
        {m.toNegotiation && (
          <span className="inline-flex items-center gap-1">
            <Zap className="size-3" /> Instruction to the negotiation
          </span>
        )}
        {m.queued && (
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3" /> Queued · sends when you&rsquo;re online
          </span>
        )}
      </p>
    </div>
  );
}

function AgentBubble({ m, tint, name }: { m: ChatMessage; tint?: string; name: string }) {
  const low = useSettings((s) => s.lowData);
  return (
    <div className="flex items-start gap-2.5">
      <Orb size={26} tint={tint} still={!m.streaming || low} className="mt-0.5" />
      <div className="min-w-0 max-w-[85%]">
        <p className="mb-1 text-[11px] font-medium text-muted">{name}</p>
        <div className="whitespace-pre-wrap rounded-[20px] rounded-tl-md border border-border bg-surface px-4 py-2.5 text-[15px] leading-snug text-fg">
          {m.text}
          {m.streaming && (
            <span aria-hidden className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse rounded-full bg-[var(--glow-b)]" />
          )}
        </div>
      </div>
    </div>
  );
}

function Activity({ ids }: { ids: string[] }) {
  const actions = useRealtime((s) => s.uiActions);
  const items = ids.map((id) => actions.find((a) => String(a.id) === id)).filter((a) => !!a);
  if (!items.length) return null;
  return (
    <ul className="flex flex-col gap-1 pl-9" aria-label="Agent activity">
      {items.map((a) => (
        <motion.li key={a.id} {...rise} className="flex items-center gap-2 text-[12px] text-muted">
          <MousePointer2 className="size-3 shrink-0 text-[var(--glow-c)]" />
          <span className="truncate">{a.say}</span>
        </motion.li>
      ))}
    </ul>
  );
}

const Item = memo(function Item({ item }: { item: ThreadItem }) {
  const msg = useRealtime((s) => (item.kind === "message" ? s.messages[item.ref] : undefined));
  const search = useRealtime((s) => (item.kind === "search" ? s.searches[item.ref] : undefined));
  const neg = useRealtime((s) => (item.kind === "negotiation" ? s.negotiations[item.ref] : undefined));
  const approval = useRealtime((s) => (item.kind === "approval" ? s.approvals[item.ref] : undefined));
  const booking = useRealtime((s) => (item.kind === "booking" ? s.bookings[item.ref] : undefined));
  const order = useRealtime((s) => (item.kind === "order" ? s.orders[item.ref] : undefined));
  const exchange = useRealtime((s) => (item.kind === "exchange" ? s.exchanges[item.ref] : undefined));
  const shopName = useRealtime((s) => {
    if (msg?.role !== "store_agent") return undefined;
    return Object.values(s.negotiations).find((n) => (msg.agent_id ?? "").includes(n.shop.slug))?.shop;
  });

  let body: ReactNode = null;
  if (msg) {
    body =
      msg.role === "user" ? (
        <UserBubble m={msg} />
      ) : (
        <AgentBubble m={msg} tint={shopName?.theme_color} name={msg.role === "customer_agent" ? "Your agent" : (shopName?.agent_name ?? "Shop agent")} />
      );
  } else if (search) body = <SearchResultsCard result={search} />;
  else if (neg) body = <OfferCard negotiation={neg} />;
  else if (approval) body = <ApprovalCard approval={approval} />;
  else if (booking) body = <BookingCard booking={booking} />;
  else if (order) body = <OrderCard order={order} />;
  else if (exchange) body = <ExchangeCard exchange={exchange} />;
  if (!body) return null;
  return (
    <motion.div {...rise} transition={{ type: "spring", stiffness: 400, damping: 40 }} className={cn(item.kind !== "message" && "pl-0 sm:pl-9")}>
      {body}
    </motion.div>
  );
});

/** The single conversation: messages, agent activity and inline cards, in event order. */
export function Thread({ className }: { className?: string }) {
  const thread = useRealtime((s) => s.thread);
  const lastText = useRealtime((s) => {
    const last = s.thread[s.thread.length - 1];
    return last?.kind === "message" ? (s.messages[last.ref]?.text.length ?? 0) : 0;
  });
  const negMoves = useRealtime((s) => (s.activeNegotiationId ? s.negotiations[s.activeNegotiationId]?.moves.length : 0));
  const endRef = useRef<HTMLDivElement>(null);

  // Group consecutive activity lines.
  const groups = useMemo(() => {
    const out: ({ kind: "item"; item: ThreadItem } | { kind: "activity"; key: string; ids: string[] })[] = [];
    for (const it of thread) {
      const prev = out[out.length - 1];
      if (it.kind === "activity") {
        if (prev?.kind === "activity") prev.ids.push(it.ref);
        else out.push({ kind: "activity", key: it.key, ids: [it.ref] });
      } else out.push({ kind: "item", item: it });
    }
    return out;
  }, [thread]);

  // Follow the conversation, unless the reader has scrolled up to look at something.
  const lastIsUser = useRealtime((s) => {
    const last = s.thread[s.thread.length - 1];
    return last?.kind === "message" && s.messages[last.ref]?.role === "user";
  });
  useEffect(() => {
    const end = endRef.current;
    const box = end?.closest<HTMLElement>("[data-thread-scroll]");
    if (!end || !box) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 280;
    if (nearBottom || lastIsUser) box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
  }, [thread.length, lastText, negMoves, lastIsUser]);

  return (
    <div className={cn("flex flex-col gap-5", className)} role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation">
      {groups.map((g) => (g.kind === "activity" ? <Activity key={g.key} ids={g.ids} /> : <Item key={g.item.key} item={g.item} />))}
      <div ref={endRef} className="h-px" />
    </div>
  );
}
