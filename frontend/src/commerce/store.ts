"use client";
/**
 * Mock commerce "server" + client cache in one zustand store.
 *
 * Integration notes (src/realtime/** owns the real event store):
 * - Every mutation emits a contract-shaped envelope (events.md) via `subscribeCommerce()`.
 * - Inbound real events can be applied with `useCommerce.getState().applyEvent(envelope)`; the
 *   hooks in ./hooks.ts read only from this store, so swapping the mock actions for REST calls +
 *   realtime events keeps every component unchanged.
 * - State persists to localStorage and re-hydrates on the `storage` event, so two tabs in one
 *   browser (customer /orders/[id] and owner /owner) stay in sync for a single-laptop demo.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { ProductCard } from "@/api/types";
import { isMockApi } from "@/api/config";
import { appendEntry } from "./ledger";
import { createRealActions, type RealAdapter } from "./real/adapter";
import { buildInitialState, EXCHANGE_PLANS } from "./seed-state";
import type {
  AgentFuel,
  CaimexAccount,
  CommerceEvent,
  CommerceSeed,
  Earnings,
  ExchangeOrder,
  ExchangePlan,
  ExchangeQuote,
  Fulfilment,
  LedgerEntry,
  Order,
  OrderStatus,
  OwnerAgent,
  OwnerProduct,
  OwnerShop,
  TopupStatus,
  Wallet,
} from "./types";

const STORE_VERSION = 3;
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

export type HandoverResult =
  | { ok: true; order: Order; ledger_n: number; amount: number }
  | { ok: false; code: "used" | "wrong_shop" | "cancelled" | "expired" | "invalid"; message: string };

export type OwnerSession = { shop: OwnerShop; agent: OwnerAgent; products: OwnerProduct[]; since: string };

type Onboarding = {
  phone: string;
  name: string;
  caimex: CaimexAccount | null;
  topup: { status: TopupStatus; usd: number; ait: number; invoice_id?: string };
};

type Data = {
  version: number;
  seeded: boolean;
  me: CommerceSeed["me"];
  products: Record<string, ProductCard>;
  shops: OwnerShop[];
  orders: Record<string, Order>;
  wallet: Wallet;
  ledger: LedgerEntry[];
  shopBalances: Record<string, number>;
  fuel: Record<string, AgentFuel>;
  earnings: Record<string, Earnings>;
  owner: OwnerSession | null;
  exchange: { quote: ExchangeQuote | null; order: ExchangeOrder | null; simulateFailure: boolean };
  onboarding: Onboarding;
  /** GET /exchange/plans (real mode; mock uses EXCHANGE_PLANS). */
  plans: ExchangePlan[];
  /** Owner's GET /ledger (real mode: includes shop:{id}:wallet entries). */
  ownerLedger: LedgerEntry[];
  /** Real mode: "none" until a customer session is found, "expired" on 401. */
  customerAuth: "none" | "ok" | "expired";
  lastError: string | null;
  /** Last handover, drives the seal animation on both screens. */
  lastHandover: { order_id: string; amount: number; shop_id: string; ledger_n: number; at: string } | null;
};

type Actions = {
  seed: (seed: CommerceSeed, force?: boolean) => void;
  resume: () => void;
  resetDemo: () => void;
  applyEvent: (e: CommerceEvent) => void;
  // customer
  setFulfilment: (
    id: string,
    f: { mode: Fulfilment; address?: string; slot_at?: string },
  ) => Promise<Order | null>;
  cancelOrder: (id: string) => Promise<Order | null>;
  // owner
  setOwnerSession: (s: OwnerSession | null) => void;
  ownerSetStatus: (id: string, status: "ready_for_pickup" | "out_for_delivery") => Promise<Order | null>;
  handover: (tokenOrCode: string, shopSlug: string) => Promise<HandoverResult>;
  simulateScan: (orderId: string) => Promise<HandoverResult>;
  saveAgent: (agent: OwnerAgent) => Promise<void>;
  saveProduct: (id: string, patch: { floor_price?: number; stock?: number }) => Promise<void>;
  refuel: (shopSlug: string, ait: number) => Promise<AgentFuel | null>;
  /** Mock of agent compute spend (x-caimex-cost-usd) draining the key budget. */
  burnFuel: (shopSlug: string, usd: number) => void;
  // exchange
  quote: (planSlug: string, wallet?: "customer" | "shop") => Promise<ExchangeQuote>;
  approveExchange: () => Promise<void>;
  clearExchange: () => void;
  setSimulateFailure: (v: boolean) => void;
  // onboarding
  onboard: (phone: string, name: string) => Promise<CaimexAccount>;
  resendCredentials: () => Promise<void>;
  topup: (usd: number) => Promise<void>;
  resetOnboarding: () => void;
};

export type CommerceState = Data & Actions;

const emptyOnboarding: Onboarding = { phone: "", name: "", caimex: null, topup: { status: "idle", usd: 5, ait: 500 } };

const empty: Data = {
  version: STORE_VERSION,
  seeded: false,
  me: { id: "u_guest", name: "Guest", phone: "" },
  products: {},
  shops: [],
  orders: {},
  wallet: { balance: 0, held: 0 },
  ledger: [],
  shopBalances: {},
  fuel: {},
  earnings: {},
  owner: null,
  exchange: { quote: null, order: null, simulateFailure: false },
  onboarding: emptyOnboarding,
  plans: [],
  ownerLedger: [],
  customerAuth: "none",
  lastError: null,
  lastHandover: null,
};

// ── events ─────────────────────────────────────────────────────────────────────────────────────
type Listener = (e: CommerceEvent) => void;
const listeners = new Set<Listener>();
let eventId = 1000;
/** Subscribe to contract-shaped events emitted by the mock (for the realtime store / stage). */
export function subscribeCommerce(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit<T>(type: string, room: string, data: T) {
  const e: CommerceEvent<T> = { id: ++eventId, type, room, ts: nowIso(), data };
  listeners.forEach((l) => l(e));
}

let lastSeed: CommerceSeed | null = null;
const timers = new Set<ReturnType<typeof setTimeout>>();
const later = (ms: number, fn: () => void) => {
  const t = setTimeout(() => {
    timers.delete(t);
    fn();
  }, ms);
  timers.add(t);
};

let realAdapter: RealAdapter | null = null;
/** The real-API adapter (null in mock mode). */
export const getRealAdapter = () => realAdapter;

export const useCommerce = create<CommerceState>()(
  persist(
    (set, get) => {
      const userRoom = () => `user:${get().me.id}`;
      const shopRoom = (slug: string) => `shop:${slug}`;

      const patchOrder = (id: string, patch: Partial<Order>, entry?: Order["timeline"][number]) => {
        const o = get().orders[id];
        if (!o) return null;
        const next: Order = { ...o, ...patch, timeline: entry ? [...o.timeline, entry] : o.timeline };
        set({ orders: { ...get().orders, [id]: next } });
        emit("order.updated", userRoom(), { order: next });
        emit("order.updated", shopRoom(next.shop.slug), { order: next });
        return next;
      };

      const ledgerPush = (e: Parameters<typeof appendEntry>[1]) => {
        const entry = appendEntry(get().ledger, e);
        set({ ledger: [...get().ledger, entry] });
        return entry;
      };

      const setWallet = (w: Wallet) => {
        set({ wallet: w });
        emit("wallet.updated", userRoom(), w);
      };

      const runExchange = (order: ExchangeOrder) => {
        const step = (status: ExchangeOrder["status"], error?: string) => {
          const cur = get().exchange.order;
          if (!cur || cur.order_id !== order.order_id) return null;
          const next: ExchangeOrder = { ...cur, status, error, updated_at: nowIso() };
          set({ exchange: { ...get().exchange, order: next } });
          emit("exchange.status", userRoom(), next);
          return next;
        };
        const acct = order.wallet === "shop" && get().owner ? `shop:${get().owner!.shop.slug}` : userRoom();
        if (order.status === "held") {
          later(1400, () => {
            step("purchasing");
            runExchange({ ...order, status: "purchasing" });
          });
        } else if (order.status === "purchasing") {
          later(2600, () => {
            if (get().exchange.simulateFailure) {
              step("failed", "Caimex returned 402: org balance too low. Nothing was charged.");
              later(1500, () => {
                ledgerPush({ type: "EXCHANGE_REFUND", from: "exchange_hold", to: acct, amount: order.ait_cost, memo: `${order.plan.name} · refunded` });
                if (order.wallet === "customer") {
                  const w = get().wallet;
                  setWallet({ balance: w.balance + order.ait_cost, held: Math.max(0, w.held - order.ait_cost) });
                } else if (get().owner) {
                  const slug = get().owner!.shop.slug;
                  set({ shopBalances: { ...get().shopBalances, [slug]: (get().shopBalances[slug] ?? 0) + order.ait_cost } });
                }
                step("refunded", "Caimex returned 402: org balance too low. Your AIT is back in your wallet.");
              });
            } else {
              ledgerPush({ type: "EXCHANGE_BURN", from: "exchange_hold", to: "caimex:plans", amount: order.ait_cost, memo: `${order.plan.name} plan · ref ${order.order_id}` });
              if (order.wallet === "customer") {
                const w = get().wallet;
                setWallet({ balance: w.balance, held: Math.max(0, w.held - order.ait_cost) });
              }
              step("completed");
              if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(30);
            }
          });
        }
      };

      const runTopup = () => {
        later(3000, () => {
          const t = get().onboarding.topup;
          if (t.status !== "pending") return;
          const entry = ledgerPush({ type: "MINT", from: `paynow:${t.invoice_id}`, to: userRoom(), amount: t.ait, memo: `EcoCash top-up $${t.usd.toFixed(2)} (MockPay)` });
          const w = get().wallet;
          setWallet({ balance: w.balance + t.ait, held: w.held });
          set({ onboarding: { ...get().onboarding, topup: { ...t, status: "paid" } } });
          emit("payment.paid", userRoom(), { invoice_id: t.invoice_id, usd: t.usd.toFixed(2), ait: t.ait, ledger_n: entry.n });
        });
      };

      const doHandover = async (order: Order, shopSlug: string): Promise<HandoverResult> => {
        if (order.status === "handed_over")
          return { ok: false, code: "used", message: "This code was already used. The order was handed over." };
        if (order.status === "cancelled" || order.status === "refunded")
          return { ok: false, code: "cancelled", message: "This order was cancelled and refunded. Don't hand it over." };
        if (order.shop.slug !== shopSlug)
          return { ok: false, code: "wrong_shop", message: `This order belongs to ${order.shop.name}, not your shop.` };
        await wait(650);
        const release = ledgerPush({ type: "ESCROW_RELEASE", from: `escrow:${order.id}`, to: `shop:${shopSlug}`, amount: order.price, memo: `Handover QR scanned · ${order.product.title}` });
        const commission = Math.round(order.price * 0.03);
        ledgerPush({ type: "COMMISSION", from: `shop:${shopSlug}`, to: "musika:treasury", amount: commission, memo: "3% deal commission" });
        set({ shopBalances: { ...get().shopBalances, [shopSlug]: (get().shopBalances[shopSlug] ?? 0) + order.price - commission } });
        if (order.customer?.id === get().me.id) {
          const w = get().wallet;
          setWallet({ balance: w.balance, held: Math.max(0, w.held - order.price) });
        }
        const next = patchOrder(
          order.id,
          { status: "handed_over", handover: undefined, ledger_n: release.n, fulfilment: order.fulfilment ?? "pickup" },
          {
            status: "handed_over",
            actor: order.fulfilment === "delivery" ? "rider" : "shop",
            note: `QR scanned · ${order.price} AIT released to ${order.shop.name}`,
            ts: nowIso(),
          },
        )!;
        const lh = { order_id: order.id, amount: order.price, shop_id: shopSlug, ledger_n: release.n, at: nowIso() };
        set({ lastHandover: lh });
        emit("handover.completed", userRoom(), lh);
        emit("handover.completed", shopRoom(shopSlug), lh);
        emit("escrow.released", userRoom(), { escrow_id: `escrow:${order.id}`, amount: order.price, ledger_n: release.n });
        return { ok: true, order: next, ledger_n: release.n, amount: order.price };
      };

      const mockActions: Actions = {
        seed: (seed, force) => {
          lastSeed = seed;
          if (get().seeded && get().version === STORE_VERSION && !force) {
            // Refresh product cards (image URLs can change between builds) without touching state.
            set({ products: { ...get().products, ...seed.products }, shops: seed.shops });
            return;
          }
          const s = buildInitialState(seed);
          set({ ...empty, ...s, version: STORE_VERSION, seeded: true, me: seed.me, products: seed.products, shops: seed.shops });
        },

        resume: () => {
          const ex = get().exchange.order;
          if (ex && (ex.status === "held" || ex.status === "purchasing")) runExchange(ex);
          if (get().onboarding.topup.status === "pending") runTopup();
        },

        resetDemo: () => {
          timers.forEach(clearTimeout);
          timers.clear();
          const owner = get().owner;
          if (lastSeed) get().seed(lastSeed, true);
          set({ owner });
        },

        applyEvent: (e) => {
          const d = e.data as Record<string, unknown>;
          switch (e.type) {
            case "order.updated": {
              const o = d.order as Order;
              const prev = get().orders[o.id];
              set({ orders: { ...get().orders, [o.id]: { ...prev, ...o, timeline: o.timeline ?? prev?.timeline ?? [] } } });
              break;
            }
            case "wallet.updated":
              set({ wallet: d as unknown as Wallet });
              break;
            case "handover.completed":
              set({ lastHandover: { ...(d as unknown as NonNullable<Data["lastHandover"]>), at: e.ts } });
              break;
            case "agent.fuel": {
              const f = d as unknown as AgentFuel;
              const key = `${f.agent_type}:${f.agent_ref}`;
              set({ fuel: { ...get().fuel, [key]: { ...get().fuel[key], ...f } } });
              break;
            }
            case "exchange.status": {
              const cur = get().exchange.order;
              set({ exchange: { ...get().exchange, order: { ...(cur ?? { wallet: "customer" }), ...(d as object), updated_at: e.ts } as ExchangeOrder } });
              break;
            }
            case "caimex.account":
              set({ onboarding: { ...get().onboarding, caimex: d as unknown as CaimexAccount } });
              break;
          }
        },

        setFulfilment: async (id, f) => {
          await wait(700);
          return patchOrder(id, { fulfilment: f.mode, address: f.mode === "delivery" ? f.address : undefined, slot_at: f.slot_at });
        },

        cancelOrder: async (id) => {
          const o = get().orders[id];
          if (!o || o.status === "handed_over") return null;
          await wait(600);
          patchOrder(id, { status: "cancelled" }, { status: "cancelled", actor: "customer", note: "Cancelled by you", ts: nowIso() });
          ledgerPush({ type: "ESCROW_REFUND", from: `escrow:${id}`, to: userRoom(), amount: o.price, memo: "Order cancelled" });
          const w = get().wallet;
          setWallet({ balance: w.balance + o.price, held: Math.max(0, w.held - o.price) });
          return patchOrder(id, { status: "refunded", handover: undefined }, { status: "refunded", actor: "system", note: `${o.price} AIT returned to your wallet`, ts: nowIso() });
        },

        setOwnerSession: (owner) => set({ owner }),

        ownerSetStatus: async (id, status) => {
          await wait(500);
          const o = get().orders[id];
          if (!o) return null;
          const note =
            status === "ready_for_pickup"
              ? `Ready at ${o.shop.name}. Bring your QR.`
              : `Rider ${o.rider?.split(" ·")[0] ?? "Tapiwa"} is on the way`;
          return patchOrder(
            id,
            { status, fulfilment: o.fulfilment ?? (status === "ready_for_pickup" ? "pickup" : "delivery"), rider: status === "out_for_delivery" ? (o.rider ?? "Tapiwa · Honda Ace") : o.rider },
            { status, actor: "shop", note, ts: nowIso() },
          );
        },

        handover: async (raw, shopSlug) => {
          await wait(350);
          const input = raw.trim();
          const digits = input.replace(/\D/g, "");
          let order: Order | undefined;
          const m = input.match(/^musika:\/\/handover\/([^.]+)\.(.+)$/);
          const all = Object.values(get().orders);
          if (m) {
            order = get().orders[m[1]];
            // A used/cancelled order no longer has a live token; still report it clearly.
            if (order && order.handover && order.handover.qr_payload !== input) order = undefined;
          } else if (digits.length === 6) {
            order = all.find((o) => o.handover?.code6 === digits) ?? all.find((o) => RETIRED_CODES[digits] === o.id);
          }
          if (!order) return { ok: false, code: "invalid", message: "We don't recognise this code. Check the digits and try again." };
          return doHandover(order, shopSlug);
        },

        simulateScan: async (orderId) => {
          const o = get().orders[orderId];
          if (!o) return { ok: false, code: "invalid", message: "Unknown order." };
          return doHandover(o, o.shop.slug);
        },

        saveAgent: async (agent) => {
          await wait(600);
          const s = get().owner;
          if (s) set({ owner: { ...s, agent } });
        },

        saveProduct: async (id, patch) => {
          await wait(400);
          const s = get().owner;
          if (!s) return;
          set({ owner: { ...s, products: s.products.map((p) => (p.id === id ? { ...p, ...patch } : p)) } });
        },

        refuel: async (slug, ait) => {
          const bal = get().shopBalances[slug] ?? 0;
          if (bal < ait) return null;
          await wait(900);
          const key = `sales:${slug}`;
          const f = get().fuel[key];
          if (!f) return null;
          const usd = ait * 0.01;
          const next: AgentFuel = {
            ...f,
            budget_usd: (parseFloat(f.budget_usd) + usd).toFixed(2),
            remaining_usd: (parseFloat(f.remaining_usd ?? "0") + usd).toFixed(2),
            can_spend: true,
          };
          ledgerPush({ type: "REFUEL", from: `shop:${slug}`, to: `agent:sales:${slug}`, amount: ait, memo: `Agent fuel +$${usd.toFixed(2)} (key budget)` });
          set({ fuel: { ...get().fuel, [key]: next }, shopBalances: { ...get().shopBalances, [slug]: bal - ait } });
          emit("agent.fuel", shopRoom(slug), next);
          return next;
        },

        burnFuel: (slug, usd) => {
          const key = `sales:${slug}`;
          const f = get().fuel[key];
          if (!f) return;
          const remaining = Math.max(0, parseFloat(f.remaining_usd ?? "0") - usd);
          const next: AgentFuel = { ...f, remaining_usd: remaining.toFixed(2), can_spend: remaining > 0, cost_usd_last: usd.toFixed(4) };
          set({ fuel: { ...get().fuel, [key]: next } });
          emit("agent.fuel", shopRoom(slug), next);
        },

        quote: async (planSlug, wallet = "customer") => {
          await wait(500);
          const plan = EXCHANGE_PLANS.find((p) => p.slug === planSlug) ?? EXCHANGE_PLANS[0];
          const q: ExchangeQuote = {
            quote_id: `q_${Math.random().toString(36).slice(2, 8)}`,
            plan: plan.slug,
            ait_cost: plan.ait_cost,
            price_usd: plan.price_usd,
            expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
          };
          const order: ExchangeOrder = {
            order_id: `ex_${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
            plan: { slug: plan.slug, name: plan.name, price_usd: plan.price_usd },
            ait_cost: plan.ait_cost,
            status: "quoted",
            wallet,
            updated_at: nowIso(),
          };
          set({ exchange: { ...get().exchange, quote: q, order } });
          emit("exchange.status", userRoom(), order);
          emit("approval.requested", userRoom(), { kind: "exchange", ref_id: order.order_id, amount: plan.ait_cost, summary: `${plan.name} Caimex plan for ${plan.ait_cost} AIT` });
          return q;
        },

        approveExchange: async () => {
          const { order, quote } = get().exchange;
          if (!order || !quote || order.status !== "quoted") return;
          if (Date.parse(quote.expires_at) < Date.now()) return;
          await wait(500);
          const acct = order.wallet === "shop" && get().owner ? `shop:${get().owner!.shop.slug}` : userRoom();
          if (order.wallet === "customer") {
            const w = get().wallet;
            if (w.balance < order.ait_cost) return;
            setWallet({ balance: w.balance - order.ait_cost, held: w.held + order.ait_cost });
          } else if (get().owner) {
            const slug = get().owner!.shop.slug;
            set({ shopBalances: { ...get().shopBalances, [slug]: (get().shopBalances[slug] ?? 0) - order.ait_cost } });
          }
          ledgerPush({ type: "EXCHANGE_HOLD", from: acct, to: "exchange_hold", amount: order.ait_cost, memo: `${order.plan.name} plan · quote ${quote.quote_id}` });
          const next: ExchangeOrder = { ...order, status: "held", updated_at: nowIso() };
          set({ exchange: { ...get().exchange, order: next } });
          emit("exchange.status", userRoom(), next);
          runExchange(next);
        },

        clearExchange: () => set({ exchange: { ...get().exchange, quote: null, order: null } }),
        setSimulateFailure: (v) => set({ exchange: { ...get().exchange, simulateFailure: v } }),

        onboard: async (phone, name) => {
          await wait(1300);
          const digits = phone.replace(/\D/g, "");
          const caimex: CaimexAccount = digits.endsWith("000")
            ? { status: "exists_elsewhere", credentials_sent: false }
            : digits.endsWith("111")
              ? { status: "created", credentials_sent: false }
              : { status: "created", credentials_sent: true };
          set({ onboarding: { ...get().onboarding, phone, name, caimex } });
          emit("caimex.account", userRoom(), caimex);
          if (caimex.status === "created") {
            ledgerPush({ type: "MINT", from: "musika:treasury", to: userRoom(), amount: 100, memo: "Welcome grant" });
            const w = get().wallet;
            setWallet({ balance: w.balance + 100, held: w.held });
          }
          return caimex;
        },

        resendCredentials: async () => {
          await wait(900);
          const caimex: CaimexAccount = { status: "pending_sign_in", credentials_sent: true };
          set({ onboarding: { ...get().onboarding, caimex } });
          emit("caimex.account", userRoom(), caimex);
        },

        topup: async (usd) => {
          await wait(600);
          const invoice_id = `MP-${Math.floor(10000 + Math.random() * 89999)}`;
          set({ onboarding: { ...get().onboarding, topup: { status: "pending", usd, ait: Math.round(usd * 100), invoice_id } } });
          runTopup();
        },

        resetOnboarding: () => set({ onboarding: emptyOnboarding }),
      };
      if (isMockApi) return { ...empty, ...mockActions };
      // Real backend: same interface, REST-backed actions (./real/adapter.ts).
      realAdapter = createRealActions(set, get);
      return { ...empty, ...mockActions, ...realAdapter.actions };
    },
    {
      // Real mode keeps nothing commerce-related in localStorage (the server is the truth).
      name: isMockApi ? "musika-commerce" : "musika-commerce-real",
      version: STORE_VERSION,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: (s) => {
        if (!isMockApi) return {} as Partial<CommerceState>;
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { products, ...rest } = s;
        return Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v !== "function")) as Partial<CommerceState>;
      },
    },
  ),
);

/** Codes of seeded orders that are already handed over / cancelled, so those errors can be demoed. */
export const RETIRED_CODES: Record<string, string> = {
  "640512": "ord_9WQ5",
  "318866": "ord_4CZ7",
  "115870": "ord_3KD8",
  "602118": "ord_1VR6",
};

export const ORDER_STEPS: OrderStatus[] = ["placed", "ready_for_pickup", "out_for_delivery", "handed_over"];
