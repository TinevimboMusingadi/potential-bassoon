"use client";
import { useMemo } from "react";
import { type Negotiation, selectActiveNegotiation, useRealtime } from "@/realtime/store";
import { NegotiationTheatre } from "../theatre/NegotiationTheatre";
import type { NegotiationActor, NegotiationInfo, NegotiationMove } from "../theatre/types";

/** Store negotiation (events.md shapes, already merged) → theatre props. */
export function theatrePropsFrom(n: Negotiation) {
  const negotiation: NegotiationInfo = {
    negotiation_id: n.id,
    product: n.product,
    shop: n.shop,
    max_budget: n.max_budget,
    final_price: n.final_price,
    saved: n.saved,
  };
  const moves: NegotiationMove[] = n.moves.map((m) => ({
    negotiation_id: m.negotiation_id,
    seq: m.seq,
    actor: m.actor,
    move: m.move,
    amount: m.amount ?? null,
    text: m.text,
    voice_id: m.voice_id,
  }));
  return { negotiation, moves, rules: n.human.map((h) => h.instruction), status: n.status };
}

export type LiveNegotiationTheatreProps = {
  /** Default: the active negotiation in the realtime store. */
  negotiationId?: string;
  /** The move being spoken right now (audio-synced). Default: the latest. */
  activeSeq?: number | null;
  speaking?: NegotiationActor | null;
  level?: number | { current: number };
  theme?: "light" | "dark";
  height?: number;
  className?: string;
  onSettledAnimationDone?: () => void;
};

/**
 * The Negotiation Theatre on real `negotiation.*` events: two orbs, price thread, gap meter,
 * rule chips (negotiation.human), the settle burst ("Deal. 360 tokens · saved 90") and walk-away.
 * Renders nothing until a negotiation exists.
 */
export function LiveNegotiationTheatre({ negotiationId, ...rest }: LiveNegotiationTheatreProps) {
  const n = useRealtime((s) => (negotiationId ? s.negotiations[negotiationId] : selectActiveNegotiation(s)));
  const props = useMemo(() => (n ? theatrePropsFrom(n) : null), [n]);
  if (!props) return null;
  return <NegotiationTheatre {...props} {...rest} />;
}
