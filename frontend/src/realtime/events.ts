/**
 * WebSocket event contract (agentcom/contracts/events.md v0.1) as zod schemas.
 * Every event is `{id, type, room, ts, data}`; `data` is validated per `type`.
 * Shapes here must match the contract exactly; do not add fields without a contract change.
 */
import { z } from "zod";
import { ProductCardSchema } from "@/api/types";

const int = z.number().int();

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
export const OrderSchema = z.object({
  id: z.string(),
  shop: z.object({ slug: z.string(), name: z.string() }),
  product: ProductCardSchema,
  size: z.string().nullish(),
  price: int,
  fulfilment: z.enum(["pickup", "delivery"]).nullable(),
  delivery_fee: int,
  address: z.string().nullish(),
  slot_at: z.string().nullish(),
  status: OrderStatusSchema,
  created_at: z.string(),
});
export type Order = z.infer<typeof OrderSchema>;

export const NegotiationShopSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  agent_name: z.string(),
  voice_id: z.string(),
  theme_color: z.string(),
});
export type NegotiationShop = z.infer<typeof NegotiationShopSchema>;

export const MoveKindSchema = z.enum(["OPEN", "ASK", "OFFER", "COUNTER", "ACCEPT", "WALK", "ASK_HUMAN"]);
export type MoveKind = z.infer<typeof MoveKindSchema>;

const role = z.enum(["customer_agent", "store_agent"]);
const device = z.enum(["phone", "stage", "laptop"]);
export const NetModeSchema = z.enum(["normal", "low", "offline"]);
export type NetMode = z.infer<typeof NetModeSchema>;

// ---- data schemas per event type -----------------------------------------------------------
export const EventDataSchemas = {
  // Conversation
  "message.delta": z.object({
    conversation_id: z.string(),
    message_id: z.string(),
    role,
    agent_id: z.string(),
    text_delta: z.string(),
  }),
  "message.done": z.object({
    conversation_id: z.string(),
    message_id: z.string(),
    role,
    agent_id: z.string(),
    text: z.string(),
    voice_id: z.string().optional(),
  }),
  "message.user": z.object({
    conversation_id: z.string(),
    message_id: z.string(),
    text: z.string(),
    mode: z.enum(["chat", "voice"]),
    device: z.string(),
  }),
  "search.results": z.object({ query: z.string(), products: z.array(ProductCardSchema) }),

  // Computer use
  "ui.action": z.object({
    action: z.enum(["navigate", "scroll_to", "highlight", "click", "open_stage", "show_compare"]),
    target: z.string(),
    path: z.string().optional(),
    say: z.string().optional(),
    ms: z.number().optional(),
  }),

  // Negotiation
  "negotiation.started": z.object({
    negotiation_id: z.string(),
    product: ProductCardSchema,
    shop: NegotiationShopSchema,
    max_budget: int,
  }),
  "negotiation.move": z.object({
    negotiation_id: z.string(),
    seq: int,
    actor: z.enum(["buyer", "seller"]),
    move: MoveKindSchema,
    amount: int.nullable(),
    text: z.string(),
    voice_id: z.string(),
  }),
  "negotiation.human": z.object({
    negotiation_id: z.string(),
    instruction: z.string(),
    new_max_budget: int.optional(),
  }),
  "negotiation.settled": z.object({
    negotiation_id: z.string(),
    status: z.enum(["settled", "walked"]),
    final_price: int.optional(),
    saved: int.optional(),
  }),

  // Money
  "wallet.updated": z.object({ balance: int, held: int }),
  "escrow.locked": z.object({ escrow_id: z.string(), negotiation_id: z.string(), amount: int }),
  "escrow.released": z.object({ escrow_id: z.string(), amount: int, ledger_n: int }),
  "escrow.refunded": z.object({ escrow_id: z.string(), amount: int, ledger_n: int }),
  "approval.requested": z.object({
    kind: z.enum(["escrow", "exchange"]),
    ref_id: z.string(),
    amount: int,
    summary: z.string(),
  }),
  "order.updated": z.object({ order: OrderSchema }),
  "handover.completed": z.object({ order_id: z.string(), amount: int, shop_id: z.string(), ledger_n: int }),
  "agent.fuel": z.object({
    agent_type: z.enum(["sales", "customer"]),
    agent_ref: z.string(),
    remaining_usd: z.string().nullable(),
    can_spend: z.boolean(),
    cost_usd_last: z.string().optional(),
  }),
  "booking.created": z.object({
    booking_id: z.string(),
    ref: z.string(),
    shop_name: z.string(),
    starts_at: z.string(),
    kind: z.string(),
  }),
  "payment.paid": z.object({ invoice_id: z.string(), usd: z.string(), ait: int }),
  "exchange.status": z.object({
    order_id: z.string(),
    plan: z.object({ slug: z.string(), name: z.string(), price_usd: z.string() }),
    ait_cost: int,
    status: z.enum(["quoted", "held", "purchasing", "completed", "failed", "refunded"]),
    error: z.string().optional(),
  }),
  "caimex.account": z.object({
    status: z.enum(["created", "pending_sign_in", "active", "exists_elsewhere"]),
    credentials_sent: z.boolean(),
  }),

  // System
  presence: z.object({ devices: z.array(z.object({ id: z.string(), label: device })) }),
  "net.mode": z.object({ mode: NetModeSchema, device: z.string() }),
  error: z.object({ code: z.string(), message: z.string(), retry: z.boolean().optional() }),
} as const;

export type EventType = keyof typeof EventDataSchemas;
export type EventData<T extends EventType> = z.infer<(typeof EventDataSchemas)[T]>;

export const EnvelopeSchema = z.object({
  id: int,
  type: z.string(),
  room: z.string(),
  ts: z.string(),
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
