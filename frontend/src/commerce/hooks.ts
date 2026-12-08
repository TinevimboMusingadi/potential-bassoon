"use client";
/**
 * Public commerce hooks. Components use ONLY these (never the store directly), so they can later
 * be backed by the shared realtime store (src/realtime/**) + REST without touching the UI.
 */
import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { verifyChain } from "./ledger";
import { EXCHANGE_PLANS } from "./seed-state";
import { useCommerce } from "./store";
import type { Order } from "./types";

export { useCommerceReady } from "./CommerceProvider";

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
  return { order, lastHandover: lastHandover?.order_id === id ? lastHandover : null, ...actions };
}

/** GET /wallet + /ledger + /ledger/verify */
export function useWallet() {
  const { wallet, ledger, me } = useCommerce(useShallow((s) => ({ wallet: s.wallet, ledger: s.ledger, me: s.me })));
  return {
    ...wallet,
    available: wallet.balance,
    ledger,
    me,
    verify: async () => {
      await new Promise((r) => setTimeout(r, 900));
      return verifyChain(useCommerce.getState().ledger);
    },
  };
}

/** /exchange/* state machine (quote → approve → held → purchasing → completed | failed → refunded) */
export function useExchange() {
  return {
    plans: EXCHANGE_PLANS,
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
      ledger: s.ledger,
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
