"use client";
/**
 * Public commerce hooks. Components use ONLY these (never the store directly), so they can later
 * be backed by the shared realtime store (src/realtime/**) + REST without touching the UI.
 */
import { useEffect, useMemo, useState } from "react";
import { isMockApi } from "@/api/config";
import { useShallow } from "zustand/react/shallow";
import { verifyChain } from "./ledger";
import { EXCHANGE_PLANS } from "./seed-state";
import { getRealAdapter, useCommerce } from "./store";
import type { Order } from "./types";

export { useCommerceReady } from "./CommerceProvider";

/** True when the commerce screens talk to the real backend (NEXT_PUBLIC_MOCK_API=0). */
export const isRealCommerce = !isMockApi;

const byNewest = (a: Order, b: Order) => Date.parse(b.created_at) - Date.parse(a.created_at);

/** GET /orders (the signed-in customer's orders, newest first) */
export function useOrders() {
  const { orders, meId } = useCommerce(useShallow((s) => ({ orders: s.orders, meId: s.me.id })));
  return useMemo(
    () => Object.values(orders).filter((o) => o.customer?.id === meId).sort(byNewest),
    [orders, meId],
  );
}

/** GET /orders/{id} + POST fulfilment/cancel + the dev "simulate scan" */
export function useOrder(id: string) {
  const order = useCommerce((s) => s.orders[id]) as Order | undefined;
  const lastHandover = useCommerce((s) => s.lastHandover);
  const actions = useCommerce(
    useShallow((s) => ({ setFulfilment: s.setFulfilment, cancelOrder: s.cancelOrder, simulateScan: s.simulateScan })),
  );
  // Real mode: GET /orders/{id} for the timeline + live handover QR/code.
  const [fetchState, setFetchState] = useState<"idle" | "loading" | "done" | "error">(isMockApi ? "done" : "loading");
  const [fetchError, setFetchError] = useState<string | null>(null);
  useEffect(() => {
    const real = getRealAdapter();
    if (!real) return;
    let alive = true;
    setFetchState("loading");
    real
      .loadOrder(id)
      .then(() => alive && setFetchState("done"))
      .catch((e: Error) => {
        if (!alive) return;
        setFetchError(e.message);
        setFetchState("error");
      });
    return () => {
      alive = false;
    };
  }, [id]);
  return {
    order,
    loading: fetchState === "loading" && !order,
    error: fetchError,
    lastHandover: lastHandover?.order_id === id ? lastHandover : null,
    ...actions,
  };
}

/** GET /wallet + /ledger + /ledger/verify */
export function useWallet() {
  const { wallet, ledger, me } = useCommerce(useShallow((s) => ({ wallet: s.wallet, ledger: s.ledger, me: s.me })));
  return {
    ...wallet,
    available: wallet.balance,
    ledger,
    me,
    /** GET /ledger/verify (real: server-side SHA-256 chain + zero-sum over the whole ledger). */
    verify: async (): Promise<{ ok: boolean; entries: number; broken_at?: number; zero_sum?: boolean }> => {
      const real = getRealAdapter();
      if (real) {
        const r = await real.verifyLedger();
        return { ok: r.ok, entries: r.entries, zero_sum: r.zero_sum, broken_at: r.broken_at ?? undefined };
      }
      await new Promise((r) => setTimeout(r, 900));
      return { ...verifyChain(useCommerce.getState().ledger), zero_sum: true };
    },
  };
}

/** /exchange/* state machine (quote → approve → held → purchasing → completed | failed → refunded) */
export function useExchange() {
  const realPlans = useCommerce((s) => s.plans);
  return {
    plans: isMockApi ? EXCHANGE_PLANS : realPlans,
    ...useCommerce(
      useShallow((s) => ({
        quote: s.exchange.quote,
        order: s.exchange.order,
        simulateFailure: s.exchange.simulateFailure,
        requestQuote: s.quote,
        approve: s.approveExchange,
        clear: s.clearExchange,
        setSimulateFailure: s.setSimulateFailure,
        walletBalance: s.wallet.balance,
        caimex: s.onboarding.caimex,
      })),
    ),
  };
}

/** Owner side: /owner/login, /owner/orders, /owner/agent, /owner/products, /owner/earnings, fuel */
export function useOwner() {
  const s = useCommerce(
    useShallow((s) => ({
      session: s.owner,
      shops: s.shops,
      orders: s.orders,
      shopBalances: s.shopBalances,
      fuel: s.fuel,
      earnings: s.earnings,
      lastHandover: s.lastHandover,
      lastError: s.lastError,
      ledger: isMockApi ? s.ledger : s.ownerLedger,
      setSession: s.setOwnerSession,
      setStatus: s.ownerSetStatus,
      handover: s.handover,
      saveAgent: s.saveAgent,
      saveProduct: s.saveProduct,
      refuel: s.refuel,
      burnFuel: s.burnFuel,
      resetDemo: s.resetDemo,
    })),
  );
  const slug = s.session?.shop.slug;
  const shopOrders = useMemo(
    () => (slug ? Object.values(s.orders).filter((o) => o.shop.slug === slug).sort(byNewest) : []),
    [s.orders, slug],
  );
  const earnings = slug ? s.earnings[slug] : undefined;
  return {
    ...s,
    /** Real mode: POST /owner/login → `musika-owner-auth` + owner session. */
    signIn: (slug: string, pin: string) => getRealAdapter()!.ownerSignIn(slug, pin),
    shopOrders,
    balance: slug ? (s.shopBalances[slug] ?? 0) : 0,
    earnings,
    fuel: slug ? s.fuel[`sales:${slug}`] : undefined,
    lastHandover: s.lastHandover && s.lastHandover.shop_id === slug ? s.lastHandover : null,
  };
}

/** /welcome: POST /onboard, /onboard/resend, /payments/topup (MockPay) */
export function useOnboarding() {
  return useCommerce(
    useShallow((s) => ({
      ...s.onboarding,
      balance: s.wallet.balance,
      signedIn: isMockApi || s.customerAuth === "ok",
      onboard: s.onboard,
      resend: s.resendCredentials,
      startTopup: s.topup,
      reset: s.resetOnboarding,
    })),
  );
}

/** Customer concierge fuel (agent.fuel for agent_type "customer") */
export function useCustomerFuel() {
  return useCommerce((s) => s.fuel[`customer:${s.me.id}`]);
}
