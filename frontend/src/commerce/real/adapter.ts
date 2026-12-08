"use client";
/**
 * Real-API adapter for the commerce store (NEXT_PUBLIC_MOCK_API=0).
 *
 * It implements the same actions as the mock in ../store.ts, but every action is a REST call to the
 * FastAPI backend (contracts/api.md; exact shapes from backend/app/money/*). Responses are normalised
 * into the existing UI types and written into the same zustand store, so the components do not change.
 * Live updates: `applyRealEvent()` is fed by FE-AGENT's customer socket (onRealtimeEvent) and by our
 * own owner socket for `shop:{id}` (./ownerSocket.ts); most events simply trigger a refetch.
 *
 * Money rules: nothing here moves money on its own. Every money call is a direct human tap
 * (approve, hand over, refuel, top up) and the server's state machines do the work.
 */
import type { ProductCard } from "@/api/types";
import { EXCHANGE_PLANS } from "../seed-state";
import type {
  AgentFuel,
  CaimexAccount,
  CommerceEvent,
  Earnings,
  ExchangeOrder,
  ExchangePlan,
  ExchangeStatus,
  LedgerEntry,
  Order,
  OwnerAgent,
  OwnerProduct,
  OwnerShop,
  Wallet,
} from "../types";
import type { CommerceState, HandoverResult } from "../store";
import { call, CommerceApiError, getCustomer, getOwnerAuth, setOwnerAuth, type OwnerAuth, type Who } from "./http";

type Set = (partial: Partial<CommerceState>) => void;
type Get = () => CommerceState;

// ── raw backend shapes ────────────────────────────────────────────────────────────────────────
type RawOrder = {
  id: string;
  shop: { slug: string; name: string };
  product: ProductCard | null;
  size: string | null;
  price: number;
  fulfilment: "pickup" | "delivery" | null;
  delivery_fee: number;
  address: string | null;
  slot_at: string | null;
  status: Order["status"];
  created_at: string;
  timeline?: Order["timeline"] | { status: Order["status"]; actor: string; note: string; ts: string }[];
  handover?: { qr_payload: string; code6: string; expires_at?: string | null };
};
type RawLedger = Omit<LedgerEntry, "type"> & { type: string; debit?: string; credit?: string };
type RawFuel = AgentFuel & { spent_usd?: string };
type RawExchange = {
  order_id: string;
  kind?: string;
  status: string;
  plan?: { slug: string; name: string; price_usd: string } | null;
  ait_cost: number;
  usd?: string;
  error?: string | null;
  account?: "shop" | "wallet";
};

const OPEN = new Set(["placed", "ready_for_pickup", "out_for_delivery"]);
const nowIso = () => new Date().toISOString();

function placeholderProduct(raw: RawOrder): ProductCard {
  return { id: "", shop_id: raw.shop.slug, title: "Your item", price: raw.price, image_url: "", thumb_url: "", shop_name: raw.shop.name };
}

const ACTOR: Record<string, Order["timeline"][number]["actor"]> = {
  customer: "customer",
  owner: "shop",
  shop: "shop",
  admin: "shop",
  rider: "rider",
  system: "system",
};

/** Backend Order (+ timeline/handover from GET /orders/{id}) → UI Order. */
export function normalizeOrder(raw: RawOrder, prev?: Order, customer?: Order["customer"]): Order {
  const product = raw.product ?? prev?.product ?? placeholderProduct(raw);
  const detailed = Array.isArray(raw.timeline);
  const open = OPEN.has(raw.status);
  const listPrice = raw.product ? raw.product.price : prev?.list_price;
  return {
    ...prev,
    id: raw.id,
    shop: raw.shop,
    product,
    size: raw.size ?? undefined,
    price: raw.price,
    fulfilment: raw.fulfilment,
    delivery_fee: raw.delivery_fee ?? 0,
    address: raw.address ?? undefined,
    slot_at: raw.slot_at ?? undefined,
    status: raw.status,
    created_at: raw.created_at,
    timeline: detailed
      ? raw.timeline!.map((t) => ({ status: t.status, actor: ACTOR[t.actor] ?? "system", note: t.note, ts: t.ts }))
      : (prev?.timeline ?? []),
    handover: detailed ? raw.handover : open ? prev?.handover : undefined,
    list_price: listPrice,
    saved: listPrice && listPrice > raw.price ? listPrice - raw.price : undefined,
    customer: customer ?? prev?.customer,
  };
}

/** Ledger accounts: `user:{id}:wallet` → `user:{id}`, `shop:{id}:wallet` → `shop:{id}` (what LedgerTable expects). */
function normAcct(a: string) {
  return a
    .replace(/^(user|shop):([^:]+):wallet:exchange_hold$/, "exchange hold")
    .replace(/^(user|shop):([^:]+):wallet$/, "$1:$2").replace(/^user:([^:]+):held$/, "escrow:$1");
}
function normalizeLedger(rows: RawLedger[]): LedgerEntry[] {
  // GET /ledger is newest first; the UI keeps the chain order (oldest first).
  return rows
    .map((e) => ({ ...e, type: e.type as LedgerEntry["type"], from: normAcct(e.from ?? e.debit ?? ""), to: normAcct(e.to ?? e.credit ?? "") }))
    .sort((a, b) => a.n - b.n);
}

function mapExchangeStatus(s: string): ExchangeStatus {
  if (s === "approval" || s === "quoted") return "quoted";
  if (s === "rejected" || s === "expired") return "failed";
  return s as ExchangeStatus;
}

function mergePlans(raw: Omit<ExchangePlan, "blurb" | "features">[]): ExchangePlan[] {
  return raw.map((p) => {
    const extra = EXCHANGE_PLANS.find((x) => x.slug === p.slug);
    return {
      ...p,
      blurb:
        extra?.blurb ??
        (p.is_package ? "A one-off top-up of Caimex AI credit." : `A Caimex ${p.name} plan on your own account, signed in with your phone.`),
      features: extra?.features ?? [`US$${p.price_usd}${p.period ? ` / ${p.period}` : ""}`, "Bought with AIT, no card needed", "Lives on your own Caimex account"],
    };
  });
}

const HANDOVER_MESSAGES: Record<string, { code: Exclude<HandoverResult, { ok: true }>["code"]; message: string }> = {
  used: { code: "used", message: "This code was already used. The order was handed over." },
  wrong_shop: { code: "wrong_shop", message: "This order belongs to another shop, not yours." },
  cancelled: { code: "cancelled", message: "This order was cancelled and refunded. Don't hand it over." },
  expired: { code: "expired", message: "This handover code has expired. The customer was refunded automatically." },
  bad_token: { code: "invalid", message: "That code doesn't match this order. Check the digits and try again." },
  not_found: { code: "invalid", message: "We don't recognise this order. Check the code and try again." },
};

function handoverError(e: unknown): HandoverResult {
  if (e instanceof CommerceApiError) {
    const m = HANDOVER_MESSAGES[e.code];
    if (m) return { ok: false, ...m };
    if (e.status === 401 || e.status === 403) return { ok: false, code: "invalid", message: "Your owner session expired. Sign in again." };
    return { ok: false, code: "invalid", message: e.message };
  }
  return { ok: false, code: "invalid", message: "Something went wrong. Try again." };
}

/** Parse a scanned/typed handover string: full QR payload, `<id>.<token>`, or a 6-digit code. */
export function parseHandover(raw: string): { orderId: string | null; token: string } {
  const t = raw.trim();
  const body = t.startsWith("musika://handover/") ? t.slice("musika://handover/".length) : t;
  const dot = body.indexOf(".");
  if (dot > 0) return { orderId: body.slice(0, dot), token: t };
  const digits = t.replace(/\D/g, "");
  return { orderId: null, token: digits.length === 6 ? digits : t };
}

/** The chart wants a continuous 14-day series; the server only returns days with credits. */
function padDays(rows: { date: string; ait: number }[], days = 14) {
  const by = new Map(rows.map((r) => [r.date, r.ait]));
  const out: { date: string; ait: number }[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i)).toISOString().slice(0, 10);
    out.push({ date: d, ait: by.get(d) ?? 0 });
  }
  return out;
}

// ── the adapter ──────────────────────────────────────────────────────────────────────────────
export function createRealActions(set: Set, get: Get) {
  let exchangePoll: ReturnType<typeof setInterval> | null = null;
  let topupPoll: ReturnType<typeof setInterval> | null = null;
  let exchangeWho: Who = "customer";

  const ownerSlug = () => get().owner?.shop.slug ?? getOwnerAuth()?.shop.slug ?? null;

  const putOrder = (raw: RawOrder, who: Who) => {
    const prev = get().orders[raw.id];
    const me = getCustomer();
    const customer = who === "customer" && me ? { id: me.id, name: me.name, phone: me.phone } : undefined;
    const next = normalizeOrder(raw, prev, customer);
    set({ orders: { ...get().orders, [raw.id]: next } });
    return next;
  };

  // ── loaders ────────────────────────────────────────────────────────────────────────────────
  const loadWallet = async () => {
    const w = await call<Wallet>("/wallet");
    set({ wallet: { balance: w.balance, held: w.held } });
  };
  const loadLedger = async () => {
    const rows = await call<RawLedger[]>("/ledger?limit=100");
    set({ ledger: normalizeLedger(rows) });
  };
  const loadOrders = async () => {
    const rows = await call<RawOrder[]>("/orders");
    for (const r of rows) putOrder(r, "customer");
  };
  const loadOrder = async (id: string, who?: Who) => {
    const w: Who = who ?? (getCustomer() ? "customer" : "owner");
    try {
      const r = await call<RawOrder>(`/orders/${encodeURIComponent(id)}`, { who: w });
      return putOrder(r, w);
    } catch (e) {
      // A customer tab can't see shop orders and vice versa; try the other identity once.
      if (!who && e instanceof CommerceApiError && e.status === 404 && w === "customer" && getOwnerAuth()) {
        return loadOrder(id, "owner");
      }
      throw e;
    }
  };
  const loadCustomerFuel = async () => {
    const me = getCustomer();
    if (!me) return;
    const f = await call<RawFuel>(`/agents/fuel?agent_type=customer&agent_ref=${encodeURIComponent(me.id)}`);
    set({ fuel: { ...get().fuel, [`customer:${me.id}`]: f } });
  };
  const loadPlans = async () => {
    const raw = await call<Omit<ExchangePlan, "blurb" | "features">[]>("/exchange/plans");
    set({ plans: mergePlans(raw) });
  };

  const loadOwnerOrders = async () => {
    const rows = await call<RawOrder[]>("/owner/orders", { who: "owner" });
    for (const r of rows) putOrder(r, "owner");
  };
  const loadEarnings = async () => {
    const slug = ownerSlug();
    if (!slug) return;
    const e = await call<Earnings & { shop: string }>("/owner/earnings", { who: "owner" });
    set({
      earnings: { ...get().earnings, [slug]: { balance: e.balance, deals: e.deals, avg_discount_pct: e.avg_discount_pct, by_day: padDays(e.by_day) } },
      shopBalances: { ...get().shopBalances, [slug]: e.balance },
    });
  };
  const loadOwnerFuel = async () => {
    const slug = ownerSlug();
    if (!slug) return;
    const f = await call<RawFuel>(`/agents/fuel?agent_type=sales&agent_ref=${encodeURIComponent(slug)}`, { who: "owner" });
    set({ fuel: { ...get().fuel, [`sales:${slug}`]: f } });
  };
  const loadOwnerLedger = async () => {
    const rows = await call<RawLedger[]>("/ledger?limit=100", { who: "owner" });
    set({ ownerLedger: normalizeLedger(rows) });
  };
  const loadOwnerSession = async (auth: OwnerAuth) => {
    const [agent, products] = await Promise.all([
      call<OwnerAgent & { title?: string }>("/owner/agent", { who: "owner" }),
      call<(ProductCard & { list_price: number; floor_price: number; stock: number })[]>("/owner/products", { who: "owner" }),
    ]);
    const known = get().shops.find((s) => s.slug === auth.shop.slug);
    const shop: OwnerShop = known ?? {
      id: auth.shop.id,
      slug: auth.shop.slug,
      name: auth.shop.name,
      theme_color: "#7C3AED",
      agent_name: agent.name,
    };
    const ownerProducts: OwnerProduct[] = products.map((p) => ({
      id: p.id,
      title: p.title,
      price: p.list_price ?? p.price,
      floor_price: p.floor_price,
      stock: p.stock,
      thumb_url: p.thumb_url,
      category: p.category,
    }));
    set({
      owner: {
        shop,
        agent: { name: agent.name, persona: agent.persona ?? "", greeting: agent.greeting ?? "", style: agent.style, voice_id: agent.voice_id ?? "" },
        products: ownerProducts,
        since: get().owner?.since ?? nowIso(),
      },
    });
  };

  const settle = (ps: Promise<unknown>[]) => Promise.allSettled(ps);

  /** Everything a customer page needs. Silently skips when nobody is signed in. */
  const bootCustomer = async () => {
    if (!getCustomer()) return;
    const res = await settle([loadWallet(), loadLedger(), loadOrders(), loadCustomerFuel()]);
    const unauthorized = res.some((r) => r.status === "rejected" && r.reason instanceof CommerceApiError && r.reason.status === 401);
    set({ customerAuth: unauthorized ? "expired" : "ok" });
  };
  const bootOwner = async () => {
    const auth = getOwnerAuth();
    if (!auth) {
      set({ owner: null });
      return;
    }
    try {
      await loadOwnerSession(auth);
    } catch (e) {
      if (e instanceof CommerceApiError && (e.status === 401 || e.status === 403)) {
        setOwnerAuth(null);
        set({ owner: null });
        return;
      }
      throw e;
    }
    await settle([loadOwnerOrders(), loadEarnings(), loadOwnerFuel(), loadOwnerLedger()]);
  };

  // ── exchange status polling (fallback for exchange.status; the shop wallet has no customer socket) ──
  const stopExchangePoll = () => {
    if (exchangePoll) clearInterval(exchangePoll);
    exchangePoll = null;
  };
  const applyExchange = (r: RawExchange) => {
    const cur = get().exchange.order;
    if (!cur || cur.order_id !== r.order_id) return;
    const status = mapExchangeStatus(r.status);
    const next: ExchangeOrder = {
      ...cur,
      status,
      error: r.error ?? (r.status === "rejected" ? "You declined this exchange." : r.status === "expired" ? "The quote expired." : undefined),
      plan: r.plan ? { ...cur.plan, ...r.plan, name: r.plan.name || cur.plan.name } : cur.plan,
      ait_cost: r.ait_cost ?? cur.ait_cost,
      updated_at: nowIso(),
    };
    set({ exchange: { ...get().exchange, order: next } });
    // `failed` is followed by `refunded`, so keep polling through it.
    if (status === "completed" || status === "refunded" || r.status === "rejected" || r.status === "expired") {
      stopExchangePoll();
      void refreshBalances();
    }
  };
  const pollExchange = (id: string) => {
    stopExchangePoll();
    let n = 0;
    exchangePoll = setInterval(async () => {
      if (++n > 120) return stopExchangePoll();
      try {
        applyExchange(await call<RawExchange>(`/exchange/orders/${encodeURIComponent(id)}`, { who: exchangeWho }));
      } catch {
        /* keep polling */
      }
    }, 1500);
  };

  const refreshBalances = async () => {
    const ps: Promise<unknown>[] = [];
    if (getCustomer()) ps.push(loadWallet(), loadLedger());
    if (getOwnerAuth()) ps.push(loadEarnings(), loadOwnerLedger(), loadOwnerFuel());
    await settle(ps);
  };

  // ── events (customer socket via onRealtimeEvent, owner socket via ./ownerSocket) ──────────────
  const applyRealEvent = (e: CommerceEvent, source: Who) => {
    const d = (e.data ?? {}) as Record<string, unknown>;
    switch (e.type) {
      case "order.updated": {
        const raw = d.order as RawOrder | undefined;
        if (!raw?.id) break;
        putOrder(raw, source);
        void loadOrder(raw.id, source).catch(() => undefined);
        if (source === "owner") void loadEarnings().catch(() => undefined);
        break;
      }
      case "wallet.updated":
        if (source === "customer" && typeof d.balance === "number") {
          set({ wallet: { balance: d.balance as number, held: (d.held as number) ?? 0 } });
          void loadLedger().catch(() => undefined);
        }
        break;
      case "handover.completed": {
        const at = e.ts || nowIso();
        set({
          lastHandover: {
            order_id: String(d.order_id),
            amount: Number(d.amount ?? 0),
            shop_id: String(d.shop_id ?? ""),
            ledger_n: Number(d.ledger_n ?? 0),
            at,
          },
        });
        void loadOrder(String(d.order_id), source).catch(() => undefined);
        void refreshBalances();
        break;
      }
      case "escrow.released":
      case "escrow.refunded":
        void refreshBalances();
        break;
      case "agent.fuel":
        if (d.agent_type === "sales") void loadOwnerFuel().catch(() => undefined);
        else void loadCustomerFuel().catch(() => undefined);
        break;
      case "exchange.status":
        applyExchange(d as unknown as RawExchange);
        break;
      case "payment.paid": {
        const t = get().onboarding.topup;
        if (t.invoice_id && t.invoice_id === d.invoice_id) {
          set({ onboarding: { ...get().onboarding, topup: { ...t, status: "paid" } } });
          if (topupPoll) clearInterval(topupPoll);
          topupPoll = null;
        }
        void refreshBalances();
        break;
      }
      case "caimex.account":
        set({ onboarding: { ...get().onboarding, caimex: d as unknown as CaimexAccount } });
        break;
    }
  };

  // ── actions (same signatures as the mock) ─────────────────────────────────────────────────
  const actions: Partial<CommerceState> = {
    seed: (seed) => {
      const me = getCustomer();
      set({
        seeded: true,
        products: { ...get().products, ...seed.products },
        shops: seed.shops,
        me: me ? { id: me.id, name: me.name, phone: me.phone } : { id: "u_guest", name: "Guest", phone: "" },
      });
    },
    resume: () => undefined,
    resetDemo: () => {
      void bootCustomer();
      void bootOwner();
    },
    applyEvent: (e) => applyRealEvent(e, "customer"),

    setFulfilment: async (id, f) => {
      const raw = await call<RawOrder>(`/orders/${encodeURIComponent(id)}/fulfilment`, {
        body: { mode: f.mode, address: f.mode === "delivery" ? f.address : undefined, slot_at: f.slot_at || undefined },
      });
      putOrder(raw, "customer");
      void loadOrder(id, "customer").catch(() => undefined);
      void loadWallet().catch(() => undefined);
      return get().orders[id] ?? null;
    },

    cancelOrder: async (id) => {
      try {
        const raw = await call<RawOrder>(`/orders/${encodeURIComponent(id)}/cancel`, { body: {} });
        putOrder(raw, "customer");
        await settle([loadOrder(id, "customer"), loadWallet(), loadLedger()]);
        return get().orders[id] ?? null;
      } catch {
        return null;
      }
    },

    simulateScan: async (orderId) => {
      // Dev helper on the customer page: only works if this browser also holds an owner session for that shop.
      const o = get().orders[orderId];
      const auth = getOwnerAuth();
      if (!o?.handover) return { ok: false, code: "invalid", message: "No live handover code on this order." };
      if (!auth || auth.shop.slug !== o.shop.slug)
        return { ok: false, code: "wrong_shop", message: `Sign in as ${o.shop.name} on /owner in this browser to simulate the scan.` };
      return handoverOne(orderId, o.handover.qr_payload);
    },

    setOwnerSession: (s) => {
      if (!s) {
        setOwnerAuth(null);
        stopOwnerSocket?.();
      }
      set({ owner: s });
    },

    ownerSetStatus: async (id, status) => {
      const raw = await call<RawOrder>(`/owner/orders/${encodeURIComponent(id)}/status`, { body: { status }, who: "owner" });
      return putOrder(raw, "owner");
    },

    handover: async (rawInput) => {
      const { orderId, token } = parseHandover(rawInput);
      if (orderId) return handoverOne(orderId, token);
      if (!/^\d{6}$/.test(token))
        return { ok: false, code: "invalid", message: "Enter the 6-digit code from the customer's phone, or scan their QR." };
      // A bare 6-digit code doesn't say which order it is: try the shop's open orders (same-shop only, server-checked).
      await loadOwnerOrders().catch(() => undefined);
      const slug = ownerSlug();
      const all = Object.values(get().orders).filter((o) => o.shop.slug === slug);
      const open = all.filter((o) => OPEN.has(o.status));
      for (const o of open) {
        const r = await handoverOne(o.id, token);
        if (r.ok || r.message !== HANDOVER_MESSAGES.bad_token.message) return r;
      }
      // Not an open order: is it the code of one that's already closed? Give the precise reason.
      return {
        ok: false,
        code: "invalid",
        message: open.length
          ? "That code doesn't match any open order at your shop. It may already be used, or the order was cancelled. Scan the QR for the exact reason."
          : "No open orders at your shop are waiting for this code. It may already be used, or the order was cancelled.",
      };
    },

    saveAgent: async (agent) => {
      const a = await call<OwnerAgent>("/owner/agent", {
        method: "PUT",
        who: "owner",
        body: { name: agent.name, persona: agent.persona, greeting: agent.greeting, style: agent.style, voice_id: agent.voice_id },
      });
      const s = get().owner;
      // Keep exactly the OwnerAgent keys (the server adds `title`), so the studio form sees "not dirty".
      if (s)
        set({
          owner: {
            ...s,
            agent: { name: a.name, persona: a.persona ?? "", greeting: a.greeting ?? "", style: a.style, voice_id: a.voice_id ?? "" },
          },
        });
    },

    saveProduct: async (id, patch) => {
      await call(`/owner/products/${encodeURIComponent(id)}`, { method: "PUT", who: "owner", body: patch });
      const s = get().owner;
      if (s) set({ owner: { ...s, products: s.products.map((p) => (p.id === id ? { ...p, ...patch } : p)) } });
    },

    refuel: async (slug, ait) => {
      set({ lastError: null });
      try {
        const r = await call<{ fuel?: RawFuel; status?: string }>(`/agents/sales/${encodeURIComponent(slug)}/refuel`, {
          body: { ait },
          who: "owner",
        });
        if (r.fuel) set({ fuel: { ...get().fuel, [`sales:${slug}`]: r.fuel } });
        await settle([loadOwnerFuel(), loadEarnings(), loadOwnerLedger()]);
        return get().fuel[`sales:${slug}`] ?? null;
      } catch (e) {
        set({ lastError: e instanceof Error ? e.message : "Refuel failed" });
        return null;
      }
    },

    burnFuel: () => undefined,

    quote: async (planSlug, wallet = "customer") => {
      exchangeWho = wallet === "shop" ? "owner" : "customer";
      stopExchangePoll();
      const q = await call<{ quote_id: string; ait_cost: number; usd: string; price_usd?: string | null; plan: string | null; expires_at: string }>(
        "/exchange/quote",
        { body: { kind: "plan", plan: planSlug }, who: exchangeWho },
      );
      const ord = await call<RawExchange>("/exchange/orders", { body: { quote_id: q.quote_id }, who: exchangeWho });
      const plan = get().plans.find((p) => p.slug === planSlug) ?? EXCHANGE_PLANS.find((p) => p.slug === planSlug);
      const price = q.price_usd ?? plan?.price_usd ?? q.usd;
      set({
        exchange: {
          ...get().exchange,
          quote: { quote_id: q.quote_id, plan: planSlug, ait_cost: q.ait_cost, price_usd: price, expires_at: q.expires_at },
          order: {
            order_id: ord.order_id ?? q.quote_id,
            plan: { slug: planSlug, name: ord.plan?.name ?? plan?.name ?? planSlug, price_usd: price },
            ait_cost: q.ait_cost,
            status: mapExchangeStatus(ord.status),
            wallet,
            updated_at: nowIso(),
          },
        },
      });
      return get().exchange.quote!;
    },

    approveExchange: async () => {
      const order = get().exchange.order;
      if (!order || order.status !== "quoted") return;
      try {
        const r = await call<{ ok: boolean; status?: string; error?: string }>(`/approvals/exchange/${encodeURIComponent(order.order_id)}`, {
          body: { decision: "approve" },
          who: exchangeWho,
        });
        const st = r.status ? mapExchangeStatus(r.status) : "held";
        const cur = get().exchange.order;
        // An exchange.status event may already have moved it further; never step backwards.
        if (cur?.order_id === order.order_id && cur.status === "quoted")
          set({ exchange: { ...get().exchange, order: { ...cur, status: st === "quoted" ? "held" : st, updated_at: nowIso() } } });
        void refreshBalances();
        pollExchange(order.order_id);
      } catch (e) {
        const msg =
          e instanceof CommerceApiError
            ? ({
                insufficient_funds: "Not enough AIT for this exchange. Top up first.",
                quote_expired: "The quote expired. Get a new one.",
                exit_limit: "Daily exchange limit reached. Try again tomorrow.",
                exchange_paused: "Exchanges are paused for a moment while the treasury refills. Your AIT is safe.",
              }[e.code] ?? e.message)
            : "Approval failed";
        set({ exchange: { ...get().exchange, order: { ...order, status: "failed", error: msg, updated_at: nowIso() } } });
      }
    },

    clearExchange: () => {
      stopExchangePoll();
      set({ exchange: { ...get().exchange, quote: null, order: null } });
    },
    setSimulateFailure: () => undefined,

    onboard: async (phone, name) => {
      const r = await call<{ user: { phone?: string; name?: string }; caimex: CaimexAccount }>("/onboard", { body: { phone, name } });
      set({ onboarding: { ...get().onboarding, phone: r.user.phone ?? phone, name: r.user.name || name, caimex: r.caimex } });
      // Keep FE-AGENT's stored user name in sync is their call; we only refresh our wallet.
      void refreshBalances();
      return r.caimex;
    },

    resendCredentials: async () => {
      const r = await call<{ credentials_sent: boolean }>("/onboard/resend", { body: {} });
      const cur = get().onboarding.caimex;
      set({
        onboarding: {
          ...get().onboarding,
          caimex: { status: cur?.status === "created" ? "pending_sign_in" : (cur?.status ?? "pending_sign_in"), credentials_sent: r.credentials_sent },
        },
      });
    },

    topup: async (usd) => {
      const me = getCustomer();
      const inv = await call<{ invoice_id: string; status: string; usd: string; ait: number; message?: string }>("/payments/topup", {
        body: { usd: usd.toFixed(2), method: "ecocash", msisdn: me?.phone || undefined },
      });
      set({ onboarding: { ...get().onboarding, topup: { status: "pending", usd, ait: inv.ait, invoice_id: inv.invoice_id } } });
      if (topupPoll) clearInterval(topupPoll);
      let n = 0;
      topupPoll = setInterval(async () => {
        if (++n > 200) {
          clearInterval(topupPoll!);
          topupPoll = null;
          return;
        }
        try {
          const r = await call<{ status: string; ait: number }>(`/payments/invoices/${encodeURIComponent(inv.invoice_id)}`);
          if (r.status === "pending") return;
          clearInterval(topupPoll!);
          topupPoll = null;
          const t = get().onboarding.topup;
          set({ onboarding: { ...get().onboarding, topup: { ...t, status: r.status === "paid" ? "paid" : "failed", ait: r.ait ?? t.ait } } });
          void refreshBalances();
        } catch {
          /* keep polling */
        }
      }, 1500);
    },

    resetOnboarding: () => {
      if (topupPoll) clearInterval(topupPoll);
      topupPoll = null;
      set({ onboarding: { phone: "", name: "", caimex: null, topup: { status: "idle", usd: 5, ait: 500 } } });
    },
  };

  async function handoverOne(orderId: string, token: string): Promise<HandoverResult> {
    try {
      const r = await call<{ ok: true; order: RawOrder; ledger_n: number }>(`/orders/${encodeURIComponent(orderId)}/handover`, {
        body: { token },
        who: "owner",
      });
      const order = putOrder(r.order, "owner");
      set({ lastHandover: { order_id: orderId, amount: order.price + (order.delivery_fee ?? 0), shop_id: order.shop.slug, ledger_n: r.ledger_n, at: nowIso() } });
      void loadOrder(orderId, "owner").catch(() => undefined);
      void refreshBalances();
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(30);
      return { ok: true, order, ledger_n: r.ledger_n, amount: order.price };
    } catch (e) {
      return handoverError(e);
    }
  }

  let stopOwnerSocket: (() => void) | null = null;

  /** Owner sign-in: POST /owner/login {shop_slug, pin} → musika-owner-auth + full owner session. */
  const ownerSignIn = async (slug: string, pin: string): Promise<{ ok: true } | { ok: false; message: string }> => {
    try {
      const r = await call<OwnerAuth>("/owner/login", { body: { shop_slug: slug, pin } });
      setOwnerAuth({ token: r.token, shop: r.shop, user: r.user });
      await bootOwner();
      return { ok: true };
    } catch (e) {
      if (e instanceof CommerceApiError && e.code === "bad_pin") return { ok: false, message: "That PIN doesn't match. Try again." };
      return { ok: false, message: e instanceof Error ? e.message : "Sign-in failed" };
    }
  };

  return {
    actions,
    applyRealEvent,
    bootCustomer,
    bootOwner,
    loadOrder,
    loadPlans,
    loadOwnerOrders,
    refreshBalances,
    ownerSignIn,
    verifyLedger: () => call<{ ok: boolean; entries: number; zero_sum: boolean; broken_at: number | null }>("/ledger/verify"),
    setOwnerSocketStopper: (fn: (() => void) | null) => {
      stopOwnerSocket = fn;
    },
  };
}

export type RealAdapter = ReturnType<typeof createRealActions>;
