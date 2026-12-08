"use client";
import { useEffect } from "react";
import { create } from "zustand";
import { isMockApi } from "@/api/config";
import { onRealtimeEvent } from "@/realtime/connection";
import { openOwnerSocket } from "./real/ownerSocket";
import { getOwnerAuth, OWNER_KEY } from "./real/http";
import { getRealAdapter, useCommerce } from "./store";
import type { CommerceEvent, CommerceSeed } from "./types";

/**
 * Mock mode: seeds the mock commerce store once per browser (persisted to localStorage), resumes
 * in-flight mock flows after a reload, and re-hydrates when another tab writes (two-tab demo sync).
 * Real mode (NEXT_PUBLIC_MOCK_API=0): loads wallet/ledger/orders/owner state over REST, listens to
 * the customer's realtime events (FE-AGENT's socket) and the owner's shop room (own socket), and
 * re-polls every 20 s as a safety net.
 * Render it on any route that uses commerce hooks; it renders nothing.
 */
export function CommerceProvider({ seed }: { seed: CommerceSeed }) {
  useEffect(() => {
    if (!isMockApi) return bootReal(seed);
    let alive = true;
    const p = useCommerce.persist.rehydrate();
    Promise.resolve(p).then(() => {
      if (!alive) return;
      useCommerce.getState().seed(seed);
      useCommerce.getState().resume();
      setReady();
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === "musika-commerce") void useCommerce.persist.rehydrate();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      alive = false;
      window.removeEventListener("storage", onStorage);
    };
  }, [seed]);
  return null;
}

function bootReal(seed: CommerceSeed) {
  const real = getRealAdapter()!;
  let alive = true;
  useCommerce.getState().seed(seed);
  void Promise.allSettled([real.bootCustomer(), real.bootOwner(), real.loadPlans()]).then(() => alive && setReady());

  const offCustomer = onRealtimeEvent((ev, meta) => {
    if (!meta.replay) real.applyRealEvent(ev as unknown as CommerceEvent, "customer");
  });

  let stopOwner: (() => void) | null = null;
  const syncOwnerSocket = () => {
    stopOwner?.();
    stopOwner = getOwnerAuth() ? openOwnerSocket((e) => real.applyRealEvent(e, "owner")) : null;
    real.setOwnerSocketStopper(() => {
      stopOwner?.();
      stopOwner = null;
    });
  };
  syncOwnerSocket();
  // Sign-in on this tab writes the owner key; re-open the shop socket when it changes.
  const unsubOwner = useCommerce.subscribe((s, prev) => {
    if (!!s.owner !== !!prev.owner || s.owner?.shop.slug !== prev.owner?.shop.slug) syncOwnerSocket();
  });
  const onStorage = (e: StorageEvent) => {
    if (e.key === OWNER_KEY) void real.bootOwner().then(syncOwnerSocket);
    if (e.key === "musika-auth") {
      useCommerce.getState().seed(seed);
      void real.bootCustomer();
    }
  };
  window.addEventListener("storage", onStorage);
  const onFocus = () => {
    if (document.visibilityState === "visible") void real.refreshBalances();
  };
  document.addEventListener("visibilitychange", onFocus);
  const poll = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (getOwnerAuth()) void real.loadOwnerOrders().catch(() => undefined);
    void real.refreshBalances();
  }, 20_000);

  return () => {
    alive = false;
    offCustomer();
    unsubOwner();
    stopOwner?.();
    clearInterval(poll);
    window.removeEventListener("storage", onStorage);
    document.removeEventListener("visibilitychange", onFocus);
  };
}

// Ready flag lives outside persisted state so SSR + first client render agree (skeletons).
const useReadyStore = create<{ ready: boolean }>(() => ({ ready: false }));
function setReady() {
  useReadyStore.setState({ ready: true });
}
/** False on the server and until the store has been rehydrated + seeded on the client. */
export const useCommerceReady = () => useReadyStore((s) => s.ready);
