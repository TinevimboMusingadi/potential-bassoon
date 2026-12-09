"use client";
/**
 * The one event store (PLAN-PRODUCT §6). Every screen renders from here: chat, cards, wallet,
 * ghost cursor, theatre, orders. Events from the WS (or the mock) are reduced by `apply()`.
 *
 *   import { useRealtime } from "@/realtime/store";
 *   const wallet = useRealtime((s) => s.wallet);
 *   const neg = useRealtime(selectActiveNegotiation);
 *
 * Local-only actions (optimistic user messages, approval decisions) are prefixed `local*`.
 */
import { create } from "zustand";
import type { ProductCard } from "@/api/types";
import type { EventData, NegotiationShop, NetMode, Order, RealtimeEvent } from "./events";

export type ChatRole = "user" | "customer_agent" | "store_agent";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  agent_id?: string;
  text: string;
  streaming: boolean;
  /** chat (typed) · voice (push-to-talk) · live (Gemini Live transcript) */
  mode?: "chat" | "voice" | "live";
  device?: string;
  voice_id?: string;
  ts: string;
  /** optimistic local echo waiting for the server's `message.user` */
  pending?: boolean;
  /** typed while offline, waiting in the outbox */
  queued?: boolean;
  /** instruction routed to a live negotiation */
  toNegotiation?: string;
  /** "owner": said by the shop's human owner (they joined the negotiation) */
  by?: string;
  /** display name for `by` lines, e.g. "Tendai's owner (Rudo)" */
  speaker?: string;
  /** the user pressed Stop while this reply was streaming */
  stopped?: boolean;
};

export type ThreadItemKind =
  | "message"
  | "search"
  | "activity"
  | "negotiation"
  | "approval"
  | "booking"
  | "order"
  | "exchange";
export type ThreadItem = { key: string; kind: ThreadItemKind; ref: string; ts: string };

export type SearchResult = EventData<"search.results"> & { id: string; ts: string };
export type UiAction = EventData<"ui.action"> & { id: number; ts: string };

export type NegotiationMove = EventData<"negotiation.move"> & { ts: string };
export type Negotiation = {
  id: string;
  product: ProductCard;
  shop: NegotiationShop;
  max_budget: number;
  moves: NegotiationMove[];
  human: NegotiationHuman[];
  status: "live" | "settled" | "walked";
  /** the customer pressed Stop */
  stopped?: boolean;
  final_price?: number;
  saved?: number;
  extras?: string[];
  escrow?: { escrow_id: string; amount: number; status: "locked" | "released" | "refunded" };
  started_at: string;
};

export type NegotiationHuman = {
  instruction: string;
  new_max_budget?: number;
  /** customer (you) or the shop's human owner */
  by: "customer" | "owner";
  mode?: "say" | "instruct";
  owner_name?: string;
  agent_name?: string;
  gifts?: string[];
  ts: string;
};

/** "Tendai's owner (Rudo)" */
export const ownerLabel = (h: Pick<NegotiationHuman, "owner_name" | "agent_name">, agent?: string) => {
  const a = h.agent_name || agent || "The shop";
  return h.owner_name && !/owner$/i.test(h.owner_name) ? `${a}'s owner (${h.owner_name})` : `${a}'s owner`;
};

export type Approval = EventData<"approval.requested"> & {
  key: string;
  status: "pending" | "submitting" | "approved" | "rejected";
  ts: string;
};
export type Booking = EventData<"booking.created"> & { ts: string };
export type ExchangeOrder = EventData<"exchange.status"> & { ts: string };
export type AgentFuel = EventData<"agent.fuel"> & { ts: string };
export type ConnectionStatus = "idle" | "connecting" | "open" | "reconnecting" | "closed";

export type RealtimeState = {
  connection: ConnectionStatus;
  transport: "mock" | "ws" | null;
  lastEventId: number;
  conversationId: string | null;

  thread: ThreadItem[];
  messages: Record<string, ChatMessage>;
  searches: Record<string, SearchResult>;
  uiActions: UiAction[];
  /** most recent ui.action, for the ghost cursor */
  lastUiAction: UiAction | null;

  negotiations: Record<string, Negotiation>;
  activeNegotiationId: string | null;

  wallet: { balance: number; held: number } | null;
  escrows: Record<string, { escrow_id: string; negotiation_id?: string; amount: number; status: "locked" | "released" | "refunded"; ledger_n?: number }>;
  approvals: Record<string, Approval>;
  /** generic map for the orders/owner screens (keyed by order id) */
  orders: Record<string, Order>;
  handovers: Record<string, EventData<"handover.completed">>;
  bookings: Record<string, Booking>;
  exchanges: Record<string, ExchangeOrder>;
  payments: EventData<"payment.paid">[];
  caimexAccount: EventData<"caimex.account"> | null;
  fuel: Record<string, AgentFuel>;
  presence: EventData<"presence">["devices"];
  /** net.mode per device, as fanned out by the server */
  netModes: Record<string, NetMode>;
  lastError: EventData<"error"> | null;

  apply: (ev: RealtimeEvent) => void;
  applyMany: (evs: RealtimeEvent[]) => void;
  setConnection: (c: ConnectionStatus, transport?: "mock" | "ws") => void;
  localUserMessage: (m: { text: string; mode: "chat" | "voice" | "live"; queued?: boolean; toNegotiation?: string }) => string;
  localPatch: (localId: string, patch: Partial<ChatMessage>) => void;
  localApproval: (key: string, status: Approval["status"]) => void;
  /** Stop: close a streaming agent bubble right away (the server's message.done confirms it) */
  localStopStreaming: () => void;
  /** Stop: mark a negotiation as stopped locally (the server's negotiation.ended confirms it) */
  localStopNegotiation: (id: string) => void;
  /** GET /approvals?status=pending on load: show the Approve card again after a reload */
  hydrateApprovals: (list: { kind: string; ref_id: string; amount: number; summary: string; created_at?: string }[]) => void;
  reset: () => void;
  /** "New chat": clear the thread (messages, searches, negotiations) but keep wallet/orders/connection.
   *  Chat events at or before the current event id are ignored from now on (also after a reload). */
  newChat: () => void;
};

type Data = Omit<
  RealtimeState,
  | "apply"
  | "applyMany"
  | "setConnection"
  | "localUserMessage"
  | "localPatch"
  | "localApproval"
  | "localStopStreaming"
  | "localStopNegotiation"
  | "hydrateApprovals"
  | "reset"
  | "newChat"
>;

const initial = (): Data => ({
  connection: "idle",
  transport: null,
  lastEventId: 0,
  conversationId: null,
  thread: [],
  messages: {},
  searches: {},
  uiActions: [],
  lastUiAction: null,
  negotiations: {},
  activeNegotiationId: null,
  wallet: null,
  escrows: {},
  approvals: {},
  orders: {},
  handovers: {},
  bookings: {},
  exchanges: {},
  payments: [],
  caimexAccount: null,
  fuel: {},
  presence: [],
  netModes: {},
  lastError: null,
});

let localSeq = 0;
const now = () => new Date().toISOString();
export const approvalKey = (kind: string, ref: string) => `${kind}:${ref}`;
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

type Draft = Data;

function pushItem(d: Draft, kind: ThreadItemKind, ref: string, ts: string) {
  const key = `${kind}:${ref}`;
  if (d.thread.some((t) => t.key === key)) return;
  d.thread = [...d.thread, { key, kind, ref, ts }];
}

/** Pure-ish reducer over a shallow draft (we copy the touched collections). */
function reduce(d: Draft, ev: RealtimeEvent) {
  const ts = ev.ts;
  switch (ev.type) {
    case "message.delta": {
      const x = ev.data;
      d.conversationId ??= x.conversation_id;
      const prev = d.messages[x.message_id];
      d.messages = {
        ...d.messages,
        [x.message_id]: prev
          ? { ...prev, text: prev.text + x.text_delta }
          : { id: x.message_id, role: x.role, agent_id: x.agent_id, text: x.text_delta, streaming: true, ts },
      };
      pushItem(d, "message", x.message_id, ts);
      break;
    }
    case "message.done": {
      const x = ev.data;
      d.conversationId ??= x.conversation_id;
      const prev = d.messages[x.message_id];
      d.messages = {
        ...d.messages,
        [x.message_id]: {
          ...(prev ?? { id: x.message_id, ts }),
          role: x.role,
          agent_id: x.agent_id,
          text: x.text,
          voice_id: x.voice_id,
          mode: x.mode ?? prev?.mode,
          by: x.by ?? prev?.by,
          speaker: x.speaker ?? prev?.speaker,
          stopped: x.stopped ?? prev?.stopped,
          streaming: false,
        },
      };
      pushItem(d, "message", x.message_id, ts);
      break;
    }
    case "message.user": {
      const x = ev.data;
      d.conversationId ??= x.conversation_id;
      // Replace the optimistic local echo with the same text, if any.
      const local = Object.values(d.messages).find(
        (m) => m.role === "user" && m.id.startsWith("local-") && (m.pending || m.queued) && norm(m.text) === norm(x.text),
      );
      const msg: ChatMessage = {
        id: x.message_id,
        role: "user",
        text: x.text,
        streaming: false,
        mode: x.mode,
        device: x.device,
        ts: local?.ts ?? ts,
        toNegotiation: local?.toNegotiation,
      };
      const messages = { ...d.messages };
      if (local) {
        delete messages[local.id];
        d.thread = d.thread.map((t) =>
          t.key === `message:${local.id}` ? { ...t, key: `message:${x.message_id}`, ref: x.message_id } : t,
        );
      }
      messages[x.message_id] = msg;
      d.messages = messages;
      pushItem(d, "message", x.message_id, msg.ts);
      break;
    }
    case "search.results": {
      const id = `s${ev.id}`;
      d.searches = { ...d.searches, [id]: { ...ev.data, id, ts } };
      pushItem(d, "search", id, ts);
      break;
    }
    case "ui.action": {
      const a: UiAction = { ...ev.data, id: ev.id, ts };
      d.uiActions = [...d.uiActions.slice(-49), a];
      d.lastUiAction = a;
      // Mock lines carry `say`; real backend actions carry `source` (caimex / gemini): show both.
      if (a.say || a.source) pushItem(d, "activity", String(ev.id), ts);
      break;
    }
    case "negotiation.started": {
      const x = ev.data;
      d.negotiations = {
        ...d.negotiations,
        [x.negotiation_id]: {
          id: x.negotiation_id,
          product: x.product,
          shop: x.shop,
          max_budget: x.max_budget,
          moves: [],
          human: [],
          status: "live",
          started_at: ts,
        },
      };
      d.activeNegotiationId = x.negotiation_id;
      pushItem(d, "negotiation", x.negotiation_id, ts);
      break;
    }
    case "negotiation.move": {
      const x = ev.data;
      const n = d.negotiations[x.negotiation_id];
      if (!n || n.moves.some((m) => m.seq === x.seq)) break;
      d.negotiations = { ...d.negotiations, [n.id]: { ...n, moves: [...n.moves, { ...x, ts }] } };
      break;
    }
    case "negotiation.human": {
      const x = ev.data;
      const n = d.negotiations[x.negotiation_id];
      if (!n) break;
      d.negotiations = {
        ...d.negotiations,
        [n.id]: {
          ...n,
          max_budget: x.new_max_budget ?? n.max_budget,
          human: [
            ...n.human,
            {
              instruction: x.instruction,
              new_max_budget: x.new_max_budget,
              by: x.by === "owner" ? "owner" : "customer",
              mode: x.mode,
              owner_name: x.owner_name,
              agent_name: x.agent_name,
              gifts: x.gifts,
              ts,
            },
          ],
        },
      };
      break;
    }
    case "negotiation.settled": {
      const x = ev.data;
      const n = d.negotiations[x.negotiation_id];
      if (!n) break;
      d.negotiations = {
        ...d.negotiations,
        [n.id]: { ...n, status: x.status, final_price: x.final_price, saved: x.saved, extras: x.extras, stopped: x.stopped || n.stopped },
      };
      break;
    }
    case "negotiation.ended": {
      const x = ev.data;
      const n = d.negotiations[x.negotiation_id];
      if (!n) break;
      d.negotiations = {
        ...d.negotiations,
        [n.id]: { ...n, status: x.status, stopped: n.stopped || x.reason === "stopped_by_customer" },
      };
      break;
    }
    case "wallet.updated":
      d.wallet = { balance: ev.data.balance, held: ev.data.held };
      break;
    case "escrow.locked": {
      const x = ev.data;
      d.escrows = { ...d.escrows, [x.escrow_id]: { ...x, status: "locked" } };
      const n = d.negotiations[x.negotiation_id];
      if (n)
        d.negotiations = {
          ...d.negotiations,
          [n.id]: { ...n, escrow: { escrow_id: x.escrow_id, amount: x.amount, status: "locked" } },
        };
      break;
    }
    case "escrow.released":
    case "escrow.refunded": {
      const x = ev.data;
      const status = ev.type === "escrow.released" ? "released" : "refunded";
      const prev = d.escrows[x.escrow_id];
      d.escrows = { ...d.escrows, [x.escrow_id]: { ...prev, ...x, status } };
      if (prev?.negotiation_id) {
        const n = d.negotiations[prev.negotiation_id];
        if (n?.escrow)
          d.negotiations = { ...d.negotiations, [n.id]: { ...n, escrow: { ...n.escrow, status } } };
      }
      break;
    }
    case "approval.requested": {
      const key = approvalKey(ev.data.kind, ev.data.ref_id);
      const prev = d.approvals[key];
      d.approvals = { ...d.approvals, [key]: { ...ev.data, key, status: prev?.status ?? "pending", ts } };
      pushItem(d, "approval", key, ts);
      break;
    }
    case "order.updated": {
      const o = ev.data.order;
      const isNew = !d.orders[o.id];
      d.orders = { ...d.orders, [o.id]: o };
      // An order means its escrow approval was granted (possibly on another device).
      for (const a of Object.values(d.approvals)) {
        if (a.kind === "escrow" && a.status !== "approved" && a.amount === o.price && a.summary.includes(o.product.title))
          d.approvals = { ...d.approvals, [a.key]: { ...a, status: "approved" } };
      }
      if (isNew) pushItem(d, "order", o.id, ts);
      break;
    }
    case "handover.completed":
      d.handovers = { ...d.handovers, [ev.data.order_id]: ev.data };
      break;
    case "booking.created":
      d.bookings = { ...d.bookings, [ev.data.booking_id]: { ...ev.data, ts } };
      pushItem(d, "booking", ev.data.booking_id, ts);
      break;
    case "exchange.status": {
      const x = ev.data;
      d.exchanges = { ...d.exchanges, [x.order_id]: { ...x, ts } };
      pushItem(d, "exchange", x.order_id, ts);
      if (!["quoted", "approval", "held"].includes(x.status)) {
        const key = approvalKey("exchange", x.order_id);
        const a = d.approvals[key];
        if (a && a.status !== "approved") d.approvals = { ...d.approvals, [key]: { ...a, status: "approved" } };
      }
      break;
    }
    case "payment.paid":
      d.payments = [...d.payments, ev.data];
      break;
    case "caimex.account":
      d.caimexAccount = ev.data;
      break;
    case "agent.fuel":
      d.fuel = { ...d.fuel, [ev.data.agent_ref]: { ...ev.data, ts } };
      break;
    case "presence":
      d.presence = ev.data.devices;
      break;
    case "net.mode":
      d.netModes = { ...d.netModes, [ev.data.device]: ev.data.mode };
      break;
    case "error":
      d.lastError = ev.data;
      break;
  }
}

const CHAT_FLOOR_KEY = "musika-chat-floor";
const CHAT_TYPES = new Set<string>(["message.delta", "message.done", "message.user", "search.results", "ui.action",
  "negotiation.started", "negotiation.move", "negotiation.human", "negotiation.settled", "negotiation.ended", "negotiation.walkaway"]);
function chatFloor(): number {
  if (typeof window === "undefined") return 0;
  try {
    return Number(localStorage.getItem(CHAT_FLOOR_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

export const useRealtime = create<RealtimeState>()((set, get) => ({
  ...initial(),

  apply: (ev) => get().applyMany([ev]),

  applyMany: (evs) =>
    set((s) => {
      const d: Draft = { ...s };
      for (const ev of evs) {
        if (ev.id >= 0) {
          if (ev.id <= d.lastEventId) continue; // replay/dup guard
          d.lastEventId = ev.id;
        } // id < 0: ephemeral (presence), never persisted or replayed
        if (ev.id >= 0 && ev.id <= chatFloor() && CHAT_TYPES.has(ev.type)) continue; // before "New chat"
        reduce(d, ev);
      }
      return d;
    }),

  setConnection: (connection, transport) => set((s) => ({ connection, transport: transport ?? s.transport })),

  localUserMessage: ({ text, mode, queued, toNegotiation }) => {
    const id = `local-${Date.now().toString(36)}-${++localSeq}`;
    const ts = now();
    set((s) => ({
      messages: {
        ...s.messages,
        [id]: { id, role: "user", text, mode, streaming: false, ts, pending: !queued, queued, toNegotiation },
      },
      thread: [...s.thread, { key: `message:${id}`, kind: "message", ref: id, ts }],
    }));
    return id;
  },

  localPatch: (localId, patch) =>
    set((s) => {
      const m = s.messages[localId];
      return m ? { messages: { ...s.messages, [localId]: { ...m, ...patch } } } : s;
    }),

  localApproval: (key, status) =>
    set((s) => {
      const a = s.approvals[key];
      return a ? { approvals: { ...s.approvals, [key]: { ...a, status } } } : s;
    }),

  localStopStreaming: () =>
    set((s) => {
      const streaming = Object.values(s.messages).filter((m) => m.streaming);
      if (!streaming.length) return s;
      const messages = { ...s.messages };
      for (const m of streaming) messages[m.id] = { ...m, streaming: false, stopped: true };
      return { messages };
    }),

  localStopNegotiation: (id) =>
    set((s) => {
      const n = s.negotiations[id];
      return n && n.status === "live" ? { negotiations: { ...s.negotiations, [id]: { ...n, status: "walked", stopped: true } } } : s;
    }),

  hydrateApprovals: (list) =>
    set((s) => {
      let approvals = s.approvals;
      let thread = s.thread;
      for (const a of list) {
        if (a.kind !== "escrow" && a.kind !== "exchange" && a.kind !== "agent") continue;
        const key = approvalKey(a.kind, a.ref_id);
        if (approvals[key]) continue;
        const ts = a.created_at && !Number.isNaN(Date.parse(a.created_at)) ? new Date(a.created_at).toISOString() : now();
        approvals = { ...approvals, [key]: { kind: a.kind as Approval["kind"], ref_id: a.ref_id, amount: a.amount, summary: a.summary ?? "", key, status: "pending", ts } };
        if (!thread.some((t) => t.key === `approval:${key}`)) thread = [...thread, { key: `approval:${key}`, kind: "approval", ref: key, ts }];
      }
      return approvals === s.approvals ? s : { approvals, thread };
    }),

  reset: () => set({ ...initial() }),

  newChat: () =>
    set((s) => {
      try {
        localStorage.setItem(CHAT_FLOOR_KEY, String(s.lastEventId));
      } catch {}
      return {
        conversationId: null,
        thread: [],
        messages: {},
        searches: {},
        uiActions: [],
        lastUiAction: null,
        negotiations: {},
        activeNegotiationId: null,
      };
    }),
}));

// ---- selectors ---------------------------------------------------------------------------------
export const selectActiveNegotiation = (s: RealtimeState) =>
  s.activeNegotiationId ? s.negotiations[s.activeNegotiationId] : undefined;

export const selectLiveNegotiation = (s: RealtimeState) => {
  const n = selectActiveNegotiation(s);
  return n && n.status === "live" ? n : undefined;
};

export const selectPendingApproval = (s: RealtimeState) => {
  const pending = Object.values(s.approvals).filter((a) => a.status === "pending");
  return pending.length ? pending[pending.length - 1] : undefined;
};

/** Current ask (last seller amount) and offer (last buyer amount) of a negotiation. */
export function negotiationPrices(n: Negotiation) {
  let ask: number | null = null;
  let offer: number | null = null;
  for (const m of n.moves) {
    if (m.amount == null) continue;
    if (m.actor === "seller") ask = m.amount;
    else offer = m.amount;
  }
  const list = n.product.price;
  return { list, ask: ask ?? list, offer, gap: offer != null ? Math.max(0, (ask ?? list) - offer) : null };
}
