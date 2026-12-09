"use client";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Gift, Lock, ShieldCheck, Square, UserRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { cn, formatAit } from "@/lib/utils";
import { stopNegotiating } from "@/realtime/actions";
import { negotiationPrices, ownerLabel, useRealtime, type Negotiation, type NegotiationHuman, type NegotiationMove } from "@/realtime/store";
import { useSettings } from "@/stores/settings";
import { Orb } from "@/visuals/Orb";
import { RollingNumber } from "./RollingNumber";

const MOVE_LABEL: Record<NegotiationMove["move"], string> = {
  OPEN: "Opens",
  ASK: "Asks",
  OFFER: "Offers",
  COUNTER: "Counters",
  ACCEPT: "Accepts",
  WALK: "Walks",
  ASK_HUMAN: "Asks you",
};

function ruleChips(n: Negotiation) {
  const chips: string[] = [];
  for (const h of n.human) {
    if (h.by === "owner") {
      for (const g of h.gifts ?? []) chips.push(g.charAt(0).toUpperCase() + g.slice(1));
      continue;
    }
    if (h.new_max_budget) chips.push(`Max ${formatAit(h.new_max_budget)}`);
    const perk = h.instruction.match(/free\s+([a-z-]+(?:\s+[a-z-]+)?)/i)?.[1];
    if (perk) chips.push(`Free ${perk.replace(/^(a|an|the)\s+/i, "")}`);
    if (!h.new_max_budget && !perk) chips.push(h.instruction.length > 32 ? `${h.instruction.slice(0, 30)}…` : h.instruction);
  }
  return [...new Set(chips)];
}

export type TimelineItem = { kind: "move"; m: NegotiationMove } | { kind: "human"; h: NegotiationHuman; i: number };

/** The spoken moves with the humans' interventions (you, the shop owner) in time order. */
export function negotiationTimeline(n: Negotiation): TimelineItem[] {
  const items: TimelineItem[] = [
    ...n.moves.map((m) => ({ kind: "move" as const, m })),
    ...n.human.map((h, i) => ({ kind: "human" as const, h, i })),
  ];
  const t = (x: TimelineItem) => Date.parse(x.kind === "move" ? x.m.ts : x.h.ts) || 0;
  return items.sort((a, b) => t(a) - t(b) || (a.kind === "move" && b.kind === "move" ? a.m.seq - b.m.seq : 0));
}

/** One human line in the negotiation: "Tendai's owner (Rudo) says: …" or your own instruction. */
export function HumanLine({ h, agentName, tint }: { h: NegotiationHuman; agentName: string; tint?: string }) {
  const owner = h.by === "owner";
  return (
    <div className={cn("flex gap-2.5", !owner && "flex-row-reverse text-right")} data-human-line={h.by}>
      <span
        aria-hidden
        className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-surface-2 text-fg"
        style={owner ? { boxShadow: `0 0 0 1px ${tint}` } : undefined}
      >
        <UserRound className="size-2.5" />
      </span>
      <div className="min-w-0 max-w-[85%]">
        <p className="text-[11px] text-muted">
          {owner ? `${ownerLabel(h, agentName)} ${h.mode === "say" ? "says" : "stepped in"}` : "You told your agent"}
        </p>
        <p className={cn("mt-0.5 text-[13px] leading-snug", owner && h.mode !== "say" ? "italic text-muted" : "text-fg")}>
          {owner && h.mode === "say" ? `“${h.instruction}”` : h.instruction}
        </p>
      </div>
    </div>
  );
}

/** Compact live negotiation: price, gap meter, rule chips, outcome + the spoken moves. */
export function OfferCard({ negotiation: n, compact }: { negotiation: Negotiation; compact?: boolean }) {
  const low = useSettings((s) => s.lowData);
  const { list, ask, offer, gap } = negotiationPrices(n);
  const live = n.status === "live";
  const settled = n.status === "settled";
  const chips = ruleChips(n);
  const tint = n.shop.theme_color;
  const [showAll, setShowAll] = useState(false);
  const timeline = negotiationTimeline(n);
  const moves = showAll || compact ? timeline : timeline.slice(-5);
  const hidden = timeline.length - moves.length;
  // Gap meter scale: from 55% of list to list.
  const lo = Math.round(list * 0.55);
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - lo) / (list - lo)) * 100));
  const escrow = useRealtime((s) => (n.escrow ? s.escrows[n.escrow.escrow_id] : undefined));

  return (
    <div
      data-agent-id={`offer-${n.id}`}
      className={cn(
        "overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card",
        live ? "ai-ring" : "border border-border",
      )}
    >
      {/* header */}
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Orb size={22} tint={tint} still={!live || low} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-fg">
            {n.shop.agent_name} <span className="text-muted">· {n.shop.name}</span>
          </p>
        </div>
        {live ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-fg">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-[var(--glow-b)] opacity-70" />
              <span className="relative inline-flex size-1.5 rounded-full bg-[var(--glow-b)]" />
            </span>
            Live
          </span>
        ) : settled ? (
          <span className="rounded-full bg-[color-mix(in_oklab,var(--success)_12%,transparent)] px-2.5 py-1 text-[11px] font-medium text-success">
            Deal
          </span>
        ) : (
          <span className="rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted">{n.stopped ? "Stopped" : "No deal"}</span>
        )}
      </div>

      {/* product + price */}
      <div className="flex gap-4 p-4">
        <MediaFrame
          src={low ? n.product.thumb_url || n.product.image_url : n.product.image_url}
          alt={n.product.title}
          category={n.product.category}
          tint={tint}
          sizes="72px"
          className="aspect-[4/5] w-[60px] shrink-0 rounded-lg sm:w-[72px]"
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="line-clamp-2 text-[14px] font-medium leading-snug text-fg">{n.product.title}</p>
          <p className="mt-0.5 text-[12px] text-muted">
            List <span className="tabular line-through decoration-[color-mix(in_oklab,var(--text-muted)_60%,transparent)]">{formatAit(list)}</span> · Your cap{" "}
            <span className="tabular text-fg">{formatAit(n.max_budget)}</span>
          </p>
          {settled && n.final_price !== undefined ? (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-auto pt-2">
              <p className="font-display text-[30px] leading-none text-fg">
                Deal. <span className="tabular text-[24px]">{formatAit(n.final_price)}</span>
                <span className="ml-1 text-[14px] text-muted">AIT</span>
              </p>
              {!!n.saved && <p className="mt-1 text-[13px] font-medium text-success">You saved {formatAit(n.saved)}</p>}
            </motion.div>
          ) : (
            <div className="mt-auto flex items-end justify-between gap-2 pt-2">
              <div>
                <p className="eyebrow !text-[10px]">Ask</p>
                <RollingNumber value={ask} className="text-[22px] font-medium leading-tight text-fg" />
              </div>
              <div className="text-right">
                <p className="eyebrow !text-[10px]">Your offer</p>
                {offer != null ? (
                  <RollingNumber value={offer} className="text-[22px] font-medium leading-tight text-glow" />
                ) : (
                  <span className="tabular text-[22px] leading-tight text-muted">—</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* gap meter */}
      {live && (
        <div className="px-4 pb-3">
          <div className="relative h-1.5 rounded-full bg-surface-2" role="img" aria-label={`Gap ${gap ?? "unknown"} AIT`}>
            {offer != null && (
              <motion.div
                className="bg-glow absolute inset-y-0 rounded-full"
                animate={{ left: `${pct(offer)}%`, width: `${Math.max(1.5, pct(ask) - pct(offer))}%` }}
                transition={{ type: "spring", stiffness: 200, damping: 30 }}
              />
            )}
            <span
              className="absolute -top-1 h-3.5 w-px bg-fg/60"
              style={{ left: `${pct(n.max_budget)}%` }}
              title={`Your cap ${n.max_budget}`}
            />
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-muted">
            <span>{gap != null ? `Gap ${formatAit(gap)}` : "Opening…"}</span>
            <span>Cap {formatAit(n.max_budget)}</span>
          </div>
        </div>
      )}

      {/* human rule chips */}
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 pb-3">
          {chips.map((c) => (
            <motion.span
              key={c}
              initial={{ opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className="ai-ring inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-fg"
            >
              {/free/i.test(c) && <Gift className="size-3" />}
              {c}
            </motion.span>
          ))}
        </div>
      )}

      {/* moves */}
      {!compact && timeline.length > 0 && (
        <div className="border-t border-border bg-[color-mix(in_oklab,var(--surface-2)_45%,transparent)] px-4 py-3">
          {hidden > 0 && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="mb-2 text-[12px] font-medium text-muted underline-offset-4 hover:text-fg hover:underline"
            >
              Show {hidden} earlier {hidden === 1 ? "move" : "moves"}
            </button>
          )}
          <ol className="flex flex-col gap-2.5" aria-label="Negotiation moves">
            <AnimatePresence initial={false}>
              {moves.map((it) =>
                it.kind === "human" ? (
                  <motion.li key={`h${it.i}`} layout={!low} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                    <HumanLine h={it.h} agentName={n.shop.agent_name} tint={tint} />
                  </motion.li>
                ) : (
                <motion.li
                  key={it.m.seq}
                  layout={!low}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn("flex gap-2.5", it.m.actor === "buyer" && "flex-row-reverse text-right")}
                >
                  <span
                    aria-hidden
                    className={cn("mt-1 size-2 shrink-0 rounded-full", it.m.actor === "buyer" && "bg-agent-you")}
                    style={it.m.actor === "seller" ? { background: tint } : undefined}
                  />
                  <div className="min-w-0 max-w-[85%]">
                    <p className="text-[11px] text-muted">
                      {it.m.actor === "buyer" ? "Your agent" : n.shop.agent_name} · {MOVE_LABEL[it.m.move]}
                      {it.m.amount != null && <span className="tabular ml-1 font-medium text-fg">{formatAit(it.m.amount)}</span>}
                    </p>
                    <p className="mt-0.5 text-[13px] leading-snug text-fg">{it.m.text}</p>
                  </div>
                </motion.li>
                ),
              )}
            </AnimatePresence>
          </ol>
        </div>
      )}

      {/* footer */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border px-4 py-2.5">
        {escrow ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
            {escrow.status === "locked" ? <Lock className="size-3.5" /> : <ShieldCheck className="size-3.5 text-success" />}
            {escrow.status === "locked"
              ? `${formatAit(escrow.amount)} locked in escrow`
              : escrow.status === "released"
                ? "Released to the shop"
                : "Refunded"}
          </span>
        ) : (
          <span className="whitespace-nowrap text-[12px] text-muted">
            {live ? `${n.moves.length} ${n.moves.length === 1 ? "move" : "moves"}` : n.status === "walked" ? "Tokens safe" : "Settled"}
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
        {live ? (
          <button
            type="button"
            onClick={() => void stopNegotiating(n.id)}
            data-agent-id={`stop-negotiation-${n.id}`}
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface px-3 text-[12px] font-medium text-fg transition-colors hover:border-border-strong hover:bg-surface-2"
          >
            <Square className="size-3 fill-current" /> Stop negotiating
          </button>
        ) : null}
        <Link
          href={`/stage?negotiation=${encodeURIComponent(n.id)}`}
          data-agent-id={`watch-stage-${n.id}`}
          className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium text-fg underline-offset-4 hover:underline"
        >
          {live ? "Stage" : "Watch on stage"} <ArrowUpRight className="size-3.5" />
        </Link>
        </div>
      </div>
    </div>
  );
}
