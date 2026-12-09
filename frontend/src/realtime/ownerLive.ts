"use client";
/**
 * The shop owner's live view of their agent's negotiations (the other human joins).
 *
 *   const live = useOwnerLive();              // opens the shop room socket + GET /owner/negotiations?status=live
 *   await ownerIntervene(id, "throw in free hemming");          // to my agent (clamped by the engine)
 *   await ownerIntervene(id, "Mhoro! Rudo here.", "say");       // straight to the customer
 *
 * The shop room never carries the customer's budget, their private instructions, or the floor.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { apiUrl } from "@/api/config";
import type { ProductCard } from "@/api/types";
import { openOwnerSocket } from "@/commerce/real/ownerSocket";
import { getOwnerAuth } from "@/commerce/real/http";

export type OwnerMove = { seq: number; actor: "buyer" | "seller"; move: string; amount: number | null; text: string; ts?: string };
export type OwnerHuman = { by: "owner"; mode: "say" | "instruct"; instruction: string; owner_name?: string; gifts?: string[]; hold?: boolean; ts: string };
export type OwnerNegotiation = {
  id: string;
  status: string;
  running: boolean;
  customer_name: string;
  product: ProductCard | null;
  shop: { id: string; slug: string; name: string; agent_name: string; theme_color?: string | null };
  moves: OwnerMove[];
  human: OwnerHuman[];
  final_price?: number | null;
  extras?: string[];
  stopped?: boolean;
  created_at?: string;
};

type State = {
  negotiations: Record<string, OwnerNegotiation>;
  order: string[];
  loaded: boolean;
  error: string | null;
};

export const useOwnerLiveStore = create<State>()(() => ({ negotiations: {}, order: [], loaded: false, error: null }));

const put = (n: OwnerNegotiation) =>
  useOwnerLiveStore.setState((s) => ({
    negotiations: { ...s.negotiations, [n.id]: n },
    order: s.order.includes(n.id) ? s.order : [n.id, ...s.order],
  }));

function headers(): Record<string, string> {
  const a = getOwnerAuth();
  return a ? { Authorization: `Bearer ${a.token}` } : {};
}

/** The REST rows carry naive UTC timestamps; events carry "Z". Normalise so the timeline sorts right. */
const utc = (ts?: string) => (ts && !/[zZ]|[+-]\d\d:?\d\d$/.test(ts) ? `${ts}Z` : ts);

export async function loadOwnerNegotiations() {
  try {
    const [live, recent] = await Promise.all(
      ["?status=live", "?limit=6"].map((q) =>
        fetch(`${apiUrl}/owner/negotiations${q}`, { headers: headers(), cache: "no-store" }).then((r) =>
          r.ok ? (r.json() as Promise<OwnerNegotiation[]>) : [],
        ),
      ),
    );
    const prev = useOwnerLiveStore.getState().negotiations;
    const all = [...live, ...recent.filter((x) => !live.some((l) => l.id === x.id))];
    const map: Record<string, OwnerNegotiation> = {};
    for (const n of all)
      map[n.id] = { ...n, created_at: utc(n.created_at), human: prev[n.id]?.human ?? [], moves: (n.moves ?? []).map((m) => ({ ...m, ts: utc(m.ts) })) };
    useOwnerLiveStore.setState({ negotiations: { ...prev, ...map }, order: all.map((n) => n.id), loaded: true, error: null });
  } catch {
    useOwnerLiveStore.setState({ loaded: true, error: "Couldn't load live negotiations" });
  }
}

type Ev = { id: number; type: string; ts: string; data: Record<string, unknown> };

function onEvent(ev: Ev) {
  const d = ev.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const id = String(d.negotiation_id ?? "");
  if (!id || !ev.type.startsWith("negotiation.")) return;
  const s = useOwnerLiveStore.getState();
  const n = s.negotiations[id];
  switch (ev.type) {
    case "negotiation.started":
      put({
        id,
        status: "open",
        running: true,
        customer_name: d.customer_name ?? "A customer",
        product: d.product ?? null,
        shop: d.shop,
        moves: [],
        human: [],
        created_at: ev.ts,
      });
      return;
    case "negotiation.move":
      if (!n) return void loadOwnerNegotiations();
      if (n.moves.some((m) => m.seq === d.seq)) return;
      put({ ...n, moves: [...n.moves, { seq: d.seq, actor: d.actor, move: d.move, amount: d.amount ?? null, text: d.text ?? "", ts: ev.ts }] });
      return;
    case "negotiation.human":
      if (!n || d.by !== "owner") return;
      put({
        ...n,
        human: [
          ...n.human,
          { by: "owner", mode: d.mode === "say" ? "say" : "instruct", instruction: d.instruction ?? "", owner_name: d.owner_name, gifts: d.gifts, hold: d.hold, ts: ev.ts },
        ],
      });
      return;
    case "negotiation.settled":
      if (!n) return;
      put({ ...n, status: d.status, running: false, final_price: d.final_price ?? null, extras: d.extras, stopped: !!d.stopped || n.stopped });
      return;
    case "negotiation.ended":
      if (!n) return;
      put({ ...n, status: d.status ?? n.status, running: false, stopped: n.stopped || d.reason === "stopped_by_customer" });
      return;
  }
}

/** Mount on the owner's Live tab (real backend only). */
export function useOwnerLive(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    void loadOwnerNegotiations();
    const close = openOwnerSocket((e) => onEvent(e as unknown as Ev));
    const poll = setInterval(() => void loadOwnerNegotiations(), 30_000);
    return () => {
      close();
      clearInterval(poll);
    };
  }, [enabled]);
}

export class OwnerLiveError extends Error {}

/** POST /owner/negotiations/{id}/human {text, mode}. */
export async function ownerIntervene(id: string, text: string, mode: "instruct" | "say" = "instruct") {
  const res = await fetch(`${apiUrl}/owner/negotiations/${encodeURIComponent(id)}/human`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers() },
    body: JSON.stringify({ text, mode }),
  });
  const j = (await res.json().catch(() => null)) as { error?: { message?: string } } & Record<string, unknown>;
  if (!res.ok) throw new OwnerLiveError(j?.error?.message ?? "Couldn't reach the negotiation");
  return j as { ok: boolean; hold_applied: boolean; gifts: string[]; close: boolean; owner_name: string };
}
