/**
 * WebSocket event contract (agentcom/contracts/events.md v0.1) as zod schemas.
 * Every event is `{id, type, room, ts, data}`; `data` is validated per `type`.
 * Schemas accept what the deployed backend really sends (looseObject + tolerant optionals): extra keys
 * are kept, nullable extras don't fail. Unknown event *types* are still ignored (returns null).
 */
import { z } from "zod";
import { ProductCardSchema } from "@/api/types";

const int = z.number().int();

// ---- tolerance helpers -------------------------------------------------------------------------
// The backend adds fields over time (audio_url, source, mode "live", extras…). Every object here is
// `looseObject` (unknown keys are kept, never rejected) and optional extras default instead of failing,
// so an additive backend change never silently drops an event.
const str = z.string();
/** null/undefined → "" */
const strish = z.string().nullish().transform((v) => v ?? "");
/** null → undefined (keeps `field?: T` types) */
const opt = <T extends z.ZodTypeAny>(t: T) =>
  t
    .nullish()
    .transform((v) => (v ?? undefined) as z.infer<T> | undefined)
    .optional();
const stripNulls = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== null))
    : v;
/** ProductCard as the backend sends it (nullable optional fields, extra keys). */
export const EventProductSchema = z.preprocess(stripNulls, ProductCardSchema.loose());

// ---- shared shapes ---------------------------------------------------------------------------
export const OrderStatusSchema = z.enum([
  "placed",
  "ready_for_pickup",
  "out_for_delivery",
  "handed_over",
  "cancelled",
  "refunded",
]);
/** api.md `Order` */
export const OrderSchema = z.looseObject({
  id: str,
  shop: z.looseObject({ slug: str, name: str }),
  product: EventProductSchema,
  size: z.string().nullish(),
  price: int,
  fulfilment: z.enum(["pickup", "delivery"]).nullable().catch(null),
  delivery_fee: int.nullish().transform((v) => v ?? 0),
  address: z.string().nullish(),
  slot_at: z.string().nullish(),
  status: OrderStatusSchema,
  created_at: strish,
});
export type Order = z.infer<typeof OrderSchema>;

export const NegotiationShopSchema = z.looseObject({
  id: str,
  slug: str,
  name: str,
  agent_name: str,
  voice_id: strish,
  theme_color: z.string().nullish().transform((v) => v ?? "#8B6CFF"),
});
export type NegotiationShop = z.infer<typeof NegotiationShopSchema>;

export const MoveKindSchema = z.enum(["OPEN", "ASK", "OFFER", "COUNTER", "ACCEPT", "WALK", "ASK_HUMAN"]);
export type MoveKind = z.infer<typeof MoveKindSchema>;

const role = z.enum(["customer_agent", "store_agent"]).catch("customer_agent");
export const NetModeSchema = z.enum(["normal", "low", "offline"]);
export type NetMode = z.infer<typeof NetModeSchema>;
/** chat (typed) · voice (push-to-talk / negotiation instruction) · live (Gemini Live transcript) */
const msgMode = z.enum(["chat", "voice", "live"]).catch("chat");

export const UiActionKindSchema = z.enum([
  "navigate",
  "scroll_to",
  "highlight",
  "click",
  "open_stage",
  "show_compare",
  // D-026: the agent uses real app features
  "type",
  "submit",
  "set_filter",
  "select",
  "open_negotiation",
]);
export type UiActionKind = z.infer<typeof UiActionKindSchema>;

// ---- data schemas per event type -----------------------------------------------------------
export const EventDataSchemas = {
  // Conversation
  "message.delta": z.looseObject({
    conversation_id: str,
    message_id: str,
    role,
    agent_id: strish,
    text_delta: strish,
  }),
  "message.done": z.looseObject({
    conversation_id: str,
    message_id: str,
    role,
    agent_id: strish,
    text: strish,
    voice_id: opt(z.string()),
    mode: opt(msgMode),
    /** "owner": a line from the shop's human owner, joining the negotiation */
    by: opt(z.string()),
    /** display name for `by` lines, e.g. "Tendai's owner (Rudo)" */
    speaker: opt(z.string()),
    /** the customer pressed Stop: this is the partial reply */
    stopped: opt(z.boolean()),
  }),
  "message.user": z.looseObject({
    conversation_id: str,
    message_id: str,
    text: str,
    mode: msgMode,
    device: z.string().nullish().transform((v) => v ?? "phone"),
  }),
  "search.results": z.looseObject({ query: strish, products: z.array(EventProductSchema) }),

  // Computer use
  "ui.action": z.looseObject({
    action: UiActionKindSchema,
    target: strish,
    path: opt(z.string()),
    say: opt(z.string()),
    ms: opt(z.number()),
    /** `type`: text typed into the target input */
    text: opt(z.string()),
    /** `set_filter`: value for the target control */
    value: opt(z.union([z.string(), z.number()])),
    /** which brain emitted it (caimex chat / gemini live) */
    source: opt(z.string()),
  }),

  // Negotiation
  "negotiation.started": z.looseObject({
    negotiation_id: str,
    product: EventProductSchema,
    shop: NegotiationShopSchema,
    max_budget: int,
  }),
  "negotiation.move": z.looseObject({
    negotiation_id: str,
    seq: int,
    actor: z.enum(["buyer", "seller"]),
    move: MoveKindSchema,
    amount: int.nullish().transform((v) => v ?? null),
    text: strish,
    voice_id: strish,
    /** server-synthesised speech: play `${apiUrl}${audio_url}`, then send tts.done */
    audio_url: opt(z.string()),
  }),
  "negotiation.human": z.looseObject({
    negotiation_id: str,
    instruction: strish,
    new_max_budget: opt(int),
    walk: opt(z.boolean()),
    /** customer (default) or the shop's owner */
    by: opt(z.enum(["customer", "owner"]).catch("customer")),
    /** owner: "say" = said to the customer · "instruct" = told their own agent (summary only) */
    mode: opt(z.enum(["say", "instruct"]).catch("instruct")),
    owner_name: opt(z.string()),
    agent_name: opt(z.string()),
    gifts: opt(z.array(z.string())),
    close: opt(z.boolean()),
  }),
  "negotiation.settled": z.looseObject({
    negotiation_id: str,
    status: z.enum(["settled", "walked"]),
    final_price: opt(int),
    saved: opt(int),
    extras: opt(z.array(z.string())),
    stopped: opt(z.boolean()),
  }),
  "negotiation.ended": z.looseObject({
    negotiation_id: str,
    status: z.enum(["settled", "walked"]).catch("walked"),
    reason: opt(z.string()),
  }),

  // Money
  "wallet.updated": z.looseObject({ balance: int, held: int.nullish().transform((v) => v ?? 0) }),
  "escrow.locked": z.looseObject({ escrow_id: str, negotiation_id: strish, amount: int }),
  "escrow.released": z.looseObject({ escrow_id: str, amount: int, ledger_n: opt(int) }),
  "escrow.refunded": z.looseObject({ escrow_id: str, amount: int, ledger_n: opt(int) }),
  "approval.requested": z.looseObject({
    /** escrow (a deal) · exchange (AIT → Caimex) · agent (Agent Store purchase, POST /approvals/agent/{ref}) */
    kind: z.enum(["escrow", "exchange", "agent"]),
    ref_id: str,
    amount: int,
    summary: strish,
  }),
  "order.updated": z.looseObject({ order: OrderSchema }),
  "handover.completed": z.looseObject({ order_id: str, amount: int, shop_id: strish, ledger_n: opt(int) }),
  "agent.fuel": z.looseObject({
    agent_type: z.enum(["sales", "customer"]).catch("customer"),
    agent_ref: str,
    remaining_usd: z.string().nullable().catch(null),
    can_spend: z.boolean().catch(true),
    cost_usd_last: opt(z.string()),
  }),
  "booking.created": z.looseObject({
    booking_id: str,
    ref: strish,
    shop_name: strish,
    starts_at: str,
    kind: strish,
  }),
  "payment.paid": z.looseObject({ invoice_id: str, usd: z.union([z.string(), z.number()]).transform(String), ait: int }),
  "exchange.status": z.looseObject({
    order_id: str,
    /** plan | refuel | … (RAIL) */
    kind: opt(z.string()),
    plan: z.looseObject({ slug: str, name: str, price_usd: z.union([z.string(), z.number()]).transform(String).nullish() }).nullish().transform((v) => v ?? null),
    ait_cost: int,
    usd: opt(z.union([z.string(), z.number()]).transform(String)),
    agent_ref: opt(z.string()),
    status: z.string(),
    error: opt(z.string()),
  }),
  "caimex.account": z.looseObject({
    status: z.enum(["created", "pending_sign_in", "active", "exists_elsewhere"]),
    credentials_sent: z.boolean().catch(false),
  }),

  // Agent Store (backend/NOTES-AGENTSTORE.md): accepted so they reach listeners; loose on purpose
  "agentstore.purchased": z.looseObject({ purchase_id: strish, slug: strish, name: strish, amount: int.nullish() }),
  "agentstore.sale": z.looseObject({}),
  "agentstore.activated": z.looseObject({ slug: z.string().nullish() }),

  // System
  presence: z.looseObject({ devices: z.array(z.looseObject({ id: str, label: strish })) }),
  "net.mode": z.looseObject({ mode: NetModeSchema, device: strish }),
  error: z.looseObject({ code: strish, message: strish, retry: opt(z.boolean()) }),
} as const;

export type EventType = keyof typeof EventDataSchemas;
export type EventData<T extends EventType> = z.infer<(typeof EventDataSchemas)[T]>;

/** `id` is null for ephemeral events (presence): mapped to -1. `ts` null → now. */
export const EnvelopeSchema = z.object({
  id: int.nullish().transform((v) => v ?? -1),
  type: z.string(),
  room: strish,
  ts: z.string().nullish().transform((v) => v ?? new Date().toISOString()),
  data: z.unknown(),
});

/** A validated event: discriminated on `type`, with `data` typed per event. */
export type RealtimeEvent = {
  [K in EventType]: { id: number; type: K; room: string; ts: string; data: EventData<K> };
}[EventType];

export type EventOf<T extends EventType> = Extract<RealtimeEvent, { type: T }>;

export const isEventType = (t: string): t is EventType => Object.prototype.hasOwnProperty.call(EventDataSchemas, t);

/** Parse an untrusted envelope. Returns null (and warns in dev) for unknown or malformed events. */
export function parseEvent(raw: unknown): RealtimeEvent | null {
  const env = EnvelopeSchema.safeParse(raw);
  if (!env.success || !isEventType(env.data.type)) return null;
  const data = EventDataSchemas[env.data.type].safeParse(env.data.data);
  if (!data.success) {
    if (process.env.NODE_ENV !== "production") console.warn("[realtime] bad event", env.data.type, data.error.issues);
    return null;
  }
  return { ...env.data, data: data.data } as RealtimeEvent;
}

// ---- client -> server messages -------------------------------------------------------------
export type ClientMessage =
  | { type: "ping" }
  | { type: "tts.done"; negotiation_id: string; seq: number }
  | { type: "net.mode"; mode: NetMode }
  | { type: "hello"; device: "phone" | "stage" };
