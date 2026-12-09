/**
 * Commerce contract shapes (agentcom/contracts/api.md "Orders & owner", "Payments & exchange";
 * events.md "Money"). Kept as plain TS types so the realtime store (src/realtime/**) can feed the
 * same objects in later. Fields marked "additive" are UI extras not yet in contract v0.1.
 */
import type { ProductCard } from "@/api/types";

export type OrderStatus =
  | "placed"
  | "ready_for_pickup"
  | "out_for_delivery"
  | "handed_over"
  | "cancelled"
  | "refunded";

export type Fulfilment = "pickup" | "delivery";

export type TimelineEntry = {
  status: OrderStatus;
  actor: "customer" | "shop" | "rider" | "system";
  note: string;
  ts: string;
};

export type Handover = { qr_payload: string; code6: string; expires_at?: string | null };

/** api.md `Order` (+ timeline/handover from GET /orders/{id}) */
export type Order = {
  id: string;
  shop: { slug: string; name: string };
  product: ProductCard;
  size?: string;
  price: number;
  fulfilment: Fulfilment | null;
  delivery_fee: number;
  address?: string;
  slot_at?: string;
  status: OrderStatus;
  created_at: string;
  timeline: TimelineEntry[];
  /** Only for the order's customer, only before handover. */
  handover?: Handover;
  // additive
  customer?: { id: string; name: string; phone?: string };
  list_price?: number;
  saved?: number;
  rider?: string;
  ledger_n?: number;
};

export type LedgerType =
  | "MINT"
  | "TRANSFER"
  | "ESCROW_LOCK"
  | "ESCROW_RELEASE"
  | "ESCROW_REFUND"
  | "EXCHANGE_HOLD"
  | "EXCHANGE_BURN"
  | "EXCHANGE_REFUND"
  | "AGENT_COMPUTE"
  | "REFUEL"
  | "COMMISSION"
  // real backend (backend/app/money/ledger.py TYPES)
  | "PROMO"
  | "DELIVERY_FEE"
  | "EXCHANGE_SPREAD"
  | "FUEL_BURN"
  | "CASHOUT_BURN"
  | "ADJUST";

/** api.md GET /ledger item */
export type LedgerEntry = {
  n: number;
  ts: string;
  type: LedgerType;
  from: string;
  to: string;
  amount: number;
  memo: string;
  hash: string;
  prev: string;
};

export type Wallet = { balance: number; held: number };

export type ExchangePlan = {
  slug: string;
  name: string;
  price_usd: string;
  period: "month" | "year" | null;
  is_package: boolean;
  ait_cost: number;
  // additive
  credits_granted_usd?: string;
  blurb?: string;
  features?: string[];
};

export type ExchangeQuote = {
  quote_id: string;
  plan: string;
  ait_cost: number;
  price_usd: string;
  expires_at: string;
};

export type ExchangeStatus = "quoted" | "held" | "purchasing" | "completed" | "failed" | "refunded";

/** events.md `exchange.status` */
export type ExchangeOrder = {
  order_id: string;
  plan: { slug: string; name: string; price_usd: string };
  ait_cost: number;
  status: ExchangeStatus;
  error?: string;
  // additive
  wallet: "customer" | "shop";
  updated_at: string;
};

/** events.md `agent.fuel` */
export type AgentFuel = {
  agent_type: "sales" | "customer";
  agent_ref: string;
  remaining_usd: string | null;
  can_spend: boolean;
  cost_usd_last?: string;
  // additive
  budget_usd: string;
};

export type AgentStyle = "firm" | "friendly" | "flexible";

/** api.md GET/PUT /owner/agent */
export type OwnerAgent = {
  name: string;
  persona: string;
  greeting: string;
  style: AgentStyle;
  voice_id: string;
};

/** Owner-only product row (PUT /owner/products/{id} {floor_price, stock}). Never sent to customers. */
export type OwnerProduct = {
  id: string;
  title: string;
  price: number;
  floor_price: number;
  stock: number;
  thumb_url: string;
  category?: string;
};

/** api.md GET /owner/earnings (+ additive conversion) */
export type Earnings = {
  balance: number;
  deals: number;
  avg_discount_pct: number;
  by_day: { date: string; ait: number }[];
  conversion_pct?: number;
};

export type OwnerShop = {
  id: string;
  slug: string;
  name: string;
  theme_color: string;
  agent_name: string;
  agent_title?: string;
  agent_avatar_url?: string;
  logo_url?: string;
};

export type CaimexAccountStatus = "created" | "pending_sign_in" | "active" | "exists_elsewhere" | "queued";

export type CaimexAccount = { status: CaimexAccountStatus; credentials_sent: boolean | null };

export type TopupStatus = "idle" | "pending" | "paid" | "failed";

/** events.md envelope */
export type CommerceEvent<T = unknown> = { id: number; type: string; room: string; ts: string; data: T };

/** What the server passes to the client to seed the mock store (real products from data/shops). */
export type CommerceSeed = {
  me: { id: string; name: string; phone: string };
  products: Record<string, ProductCard>;
  shops: OwnerShop[];
};
