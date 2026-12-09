/**
 * Builds the realistic demo world from the server seed: orders on real products, a hash-chained
 * ledger, shop wallets, agent fuel and earnings. Pure function of (seed, now).
 */
import type { ProductCard } from "@/api/types";
import { appendEntry } from "./ledger";
import type {
  AgentFuel,
  CommerceSeed,
  Earnings,
  ExchangePlan,
  LedgerEntry,
  Order,
  OrderStatus,
  TimelineEntry,
} from "./types";

/** 1 AIT = US$0.01; exchange spread 5% (PLAN §11.3) */
export const AIT_USD = 0.01;
export const EXCHANGE_SPREAD = 0.05;
export const aitCostFor = (usd: number) => Math.ceil((usd / AIT_USD) * (1 + EXCHANGE_SPREAD));

export const EXCHANGE_PLANS: ExchangePlan[] = [
  {
    slug: "starter",
    name: "Starter",
    price_usd: "5.00",
    period: "month",
    is_package: false,
    ait_cost: aitCostFor(5),
    credits_granted_usd: "5.00",
    blurb: "Your own Caimex AI account, enough for everyday chat and voice.",
    features: ["$5 of AI credit each month", "Chat, voice and image models", "Sign in by phone, no email"],
  },
  {
    slug: "pro",
    name: "Pro",
    price_usd: "20.00",
    period: "month",
    is_package: false,
    ait_cost: aitCostFor(20),
    credits_granted_usd: "22.00",
    blurb: "For builders and shops running their own agents all day.",
    features: ["$22 of AI credit each month", "Frontier models + realtime voice", "Priority routing"],
  },
  {
    slug: "credit-10",
    name: "Credit pack",
    price_usd: "10.00",
    period: null,
    is_package: true,
    ait_cost: aitCostFor(10),
    credits_granted_usd: "10.00",
    blurb: "A one-off top-up. Works on any plan, buy as many as you like.",
    features: ["$10 of AI credit, no expiry", "Stacks on an active plan", "No subscription"],
  },
];

export const DELIVERY_FEE: Record<string, number> = {
  "harare-tailoring": 25,
  "sable-and-steel": 30,
  "kopje-kicks": 15,
  "zuva-atelier": 20,
  "mbare-leather": 15,
};

export const ME_ROOM = (id: string) => `user:${id}`;

const ago = (now: number, min: number) => new Date(now - min * 60_000).toISOString();
const ahead = (now: number, min: number) => new Date(now + min * 60_000).toISOString();

function token(seed: string) {
  // Deterministic for the seeded world, random-looking. Real tokens are random + hashed server-side.
  let h = 2166136261;
  const out: string[] = [];
  for (let i = 0; i < 22; i++) {
    h ^= seed.charCodeAt(i % seed.length) + i * 31;
    h = Math.imul(h, 16777619) >>> 0;
    out.push("ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"[h % 57]);
  }
  return out.join("");
}

export function handoverFor(orderId: string, code6: string) {
  return { qr_payload: `musika://handover/${orderId}.${token(orderId)}`, code6 };
}

type OrderSpec = {
  id: string;
  product: string;
  size?: string;
  price: number;
  status: OrderStatus;
  fulfilment: Order["fulfilment"];
  createdMin: number;
  code6: string;
  customer: { id: string; name: string; phone?: string };
  address?: string;
  slotInMin?: number;
  rider?: string;
  steps?: { status: OrderStatus; min: number; actor: TimelineEntry["actor"]; note: string }[];
};

function buildOrder(spec: OrderSpec, products: Record<string, ProductCard>, now: number): Order | null {
  const p = products[spec.product];
  if (!p) return null;
  const slug = p.shop_slug ?? p.shop_id;
  const timeline: TimelineEntry[] = [
    {
      status: "placed",
      actor: "system",
      note: `Deal settled at ${spec.price} AIT · held in escrow`,
      ts: ago(now, spec.createdMin),
    },
    ...(spec.steps ?? []).map((s) => ({ status: s.status, actor: s.actor, note: s.note, ts: ago(now, s.min) })),
  ];
  return {
    id: spec.id,
    shop: { slug, name: p.shop_name ?? slug },
    product: p,
    size: spec.size,
    price: spec.price,
    fulfilment: spec.fulfilment,
    delivery_fee: DELIVERY_FEE[slug] ?? 20,
    address: spec.address,
    slot_at: spec.slotInMin !== undefined ? ahead(now, spec.slotInMin) : undefined,
    status: spec.status,
    created_at: ago(now, spec.createdMin),
    timeline,
    handover: ["placed", "ready_for_pickup", "out_for_delivery"].includes(spec.status)
      ? handoverFor(spec.id, spec.code6)
      : undefined,
    customer: spec.customer,
    list_price: p.price,
    saved: Math.max(0, p.price - spec.price),
    rider: spec.rider,
  };
}

export function buildInitialState(seed: CommerceSeed, now = Date.now()) {
  const me = seed.me;
  const C = (name: string, phone?: string) => ({ id: `u_${name.split(" ")[0].toLowerCase()}`, name, phone });
  const specs: OrderSpec[] = [
    // ── the demo order ──
    {
      id: "ord_7Q2K",
      product: "ht-p01",
      size: "40R",
      price: 320,
      status: "placed",
      fulfilment: null,
      createdMin: 4,
      code6: "428913",
      customer: me,
    },
    {
      id: "ord_5MX1",
      product: "ss-p02",
      price: 455,
      status: "out_for_delivery",
      fulfilment: "delivery",
      createdMin: 60 * 26,
      code6: "730245",
      customer: me,
      address: "14 Fife Ave, Avondale, Harare",
      slotInMin: 35,
      rider: "Tapiwa · Honda Ace",
      steps: [{ status: "out_for_delivery", min: 22, actor: "shop", note: "Rider Tapiwa is on the way" }],
    },
    {
      id: "ord_3KD8",
      product: "kk-p01",
      size: "UK 9",
      price: 168,
      status: "handed_over",
      fulfilment: "pickup",
      createdMin: 60 * 76,
      code6: "115870",
      customer: me,
      steps: [
        { status: "ready_for_pickup", min: 60 * 74, actor: "shop", note: "Ready at the counter, Kopje" },
        { status: "handed_over", min: 60 * 71, actor: "shop", note: "QR scanned · 168 AIT released to the shop" },
      ],
    },
    {
      id: "ord_1VR6",
      product: "za-p02",
      size: "M",
      price: 290,
      status: "refunded",
      fulfilment: "delivery",
      createdMin: 60 * 24 * 6,
      code6: "602118",
      customer: me,
      address: "14 Fife Ave, Avondale, Harare",
      steps: [
        { status: "cancelled", min: 60 * 24 * 6 - 40, actor: "customer", note: "Cancelled before dispatch" },
        { status: "refunded", min: 60 * 24 * 6 - 39, actor: "system", note: "290 AIT returned to your wallet" },
      ],
    },
    // ── other Harare Tailoring customers (owner kanban) ──
    {
      id: "ord_8NB4",
      product: "ht-p02",
      size: "42R",
      price: 498,
      status: "placed",
      fulfilment: "pickup",
      createdMin: 18,
      code6: "381604",
      customer: C("Farai Moyo", "+263 71 220 9184"),
    },
    {
      id: "ord_2HT9",
      product: "ht-p04",
      size: "40R",
      price: 330,
      status: "ready_for_pickup",
      fulfilment: "pickup",
      createdMin: 60 * 3,
      code6: "954027",
      customer: C("Rudo Chikore", "+263 78 553 0021"),
      steps: [{ status: "ready_for_pickup", min: 75, actor: "shop", note: "Pressed and bagged" }],
    },
    {
      id: "ord_6PL3",
      product: "ht-p03",
      size: "44R",
      price: 560,
      status: "out_for_delivery",
      fulfilment: "delivery",
      createdMin: 60 * 5,
      code6: "207733",
      customer: C("Kudakwashe Ncube", "+263 77 901 4410"),
      address: "3 Lezard Ave, Milton Park",
      slotInMin: 50,
      rider: "Tafadzwa · Yamaha",
      steps: [{ status: "out_for_delivery", min: 30, actor: "shop", note: "Rider Tafadzwa collected it" }],
    },
    {
      id: "ord_9WQ5",
      product: "ht-p05",
      size: "42R",
      price: 405,
      status: "handed_over",
      fulfilment: "pickup",
      createdMin: 60 * 28,
      code6: "640512",
      customer: C("Nyasha Dube"),
      steps: [
        { status: "ready_for_pickup", min: 60 * 27, actor: "shop", note: "Ready at the counter" },
        { status: "handed_over", min: 60 * 25, actor: "shop", note: "QR scanned · 405 AIT released" },
      ],
    },
    {
      id: "ord_4CZ7",
      product: "ht-p06",
      size: "40R",
      price: 470,
      status: "handed_over",
      fulfilment: "delivery",
      createdMin: 60 * 50,
      code6: "318866",
      customer: C("Tatenda Gumbo"),
      address: "22 Enterprise Rd, Highlands",
      steps: [
        { status: "out_for_delivery", min: 60 * 48, actor: "shop", note: "Rider assigned" },
        { status: "handed_over", min: 60 * 47, actor: "rider", note: "QR scanned at the door" },
      ],
    },
  ];
  const orders: Record<string, Order> = {};
  for (const s of specs) {
    const o = buildOrder(s, seed.products, now);
    if (o) orders[o.id] = o;
  }

  // ── ledger (one public chain) ──
  const ledger: LedgerEntry[] = [];
  const push = (e: Parameters<typeof appendEntry>[1]) => ledger.push(appendEntry(ledger, e));
  const meAcct = `user:${me.id}`;
  push({ type: "MINT", from: "musika:treasury", to: meAcct, amount: 1000, memo: "Welcome grant", ts: ago(now, 60 * 24 * 9) });
  push({ type: "MINT", from: "paynow:MP-58213", to: meAcct, amount: 1000, memo: "EcoCash top-up $10.00", ts: ago(now, 60 * 24 * 8) });
  push({ type: "ESCROW_LOCK", from: meAcct, to: "escrow:ord_1VR6", amount: 290, memo: "Emerald Satin Midi · Zuva Atelier", ts: ago(now, 60 * 24 * 6) });
  push({ type: "ESCROW_REFUND", from: "escrow:ord_1VR6", to: meAcct, amount: 290, memo: "Order cancelled", ts: ago(now, 60 * 24 * 6 - 39) });
  push({ type: "ESCROW_LOCK", from: meAcct, to: "escrow:ord_3KD8", amount: 168, memo: "Cloud White Leather Low · Kopje Kicks", ts: ago(now, 60 * 76) });
  push({ type: "ESCROW_RELEASE", from: "escrow:ord_3KD8", to: "shop:kopje-kicks", amount: 168, memo: "Handover QR scanned", ts: ago(now, 60 * 71) });
  push({ type: "COMMISSION", from: "shop:kopje-kicks", to: "musika:treasury", amount: 5, memo: "3% deal commission", ts: ago(now, 60 * 71) });
  push({ type: "ESCROW_LOCK", from: meAcct, to: "escrow:ord_5MX1", amount: 455, memo: "Gold Dress Watch · Sable & Steel", ts: ago(now, 60 * 26) });
  push({ type: "AGENT_COMPUTE", from: meAcct, to: "caimex:compute", amount: 2, memo: "Concierge · 14 calls", ts: ago(now, 60 * 2) });
  push({ type: "ESCROW_LOCK", from: meAcct, to: "escrow:ord_7Q2K", amount: 320, memo: "Navy Slim-Fit Two-Piece · Harare Tailoring", ts: ago(now, 4) });
  push({ type: "AGENT_COMPUTE", from: meAcct, to: "caimex:compute", amount: 1, memo: "Concierge · negotiation, 9 moves", ts: ago(now, 3) });

  const wallet = { balance: 2000 - 168 - 455 - 320 - 3, held: 455 + 320 };

  // ── shops ──
  const shopBalances: Record<string, number> = {};
  for (const s of seed.shops) shopBalances[s.slug] = 4000 + ((s.slug.length * 1373) % 5000);
  shopBalances["harare-tailoring"] = 12480;

  const fuel: Record<string, AgentFuel> = {};
  for (const s of seed.shops) {
    fuel[`sales:${s.slug}`] = {
      agent_type: "sales",
      agent_ref: s.slug,
      budget_usd: "2.00",
      remaining_usd: s.slug === "harare-tailoring" ? "1.84" : (1.2 + (s.slug.length % 7) / 10).toFixed(2),
      can_spend: true,
    };
  }
  fuel[`customer:${me.id}`] = { agent_type: "customer", agent_ref: me.id, budget_usd: "1.00", remaining_usd: "0.72", can_spend: true };

  // 14 days of sales for each shop (deterministic, gently rising, weekend bumps)
  const earnings: Record<string, Earnings> = {};
  for (const s of seed.shops) {
    const by_day: Earnings["by_day"] = [];
    let seedN = s.slug.length * 97;
    for (let d = 13; d >= 0; d--) {
      seedN = (seedN * 9301 + 49297) % 233280;
      const date = new Date(now - d * 86_400_000);
      const weekend = date.getDay() === 5 || date.getDay() === 6 ? 1.45 : 1;
      const trend = 1 + (13 - d) * 0.045;
      const ait = Math.round((520 + (seedN / 233280) * 640) * weekend * trend);
      by_day.push({ date: date.toISOString().slice(0, 10), ait });
    }
    earnings[s.slug] = { balance: shopBalances[s.slug], deals: 38 + (s.slug.length % 9), avg_discount_pct: 14.2, conversion_pct: 31, by_day };
  }
  earnings["harare-tailoring"] = { ...earnings["harare-tailoring"], deals: 47, avg_discount_pct: 16.8, conversion_pct: 34 };

  return { orders, ledger, wallet, shopBalances, fuel, earnings };
}
