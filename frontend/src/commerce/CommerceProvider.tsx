"use client";
import { useEffect } from "react";
import { create } from "zustand";
import { useCommerce } from "./store";
import type { CommerceSeed } from "./types";

/**
 * Seeds the mock commerce store once per browser (persisted to localStorage), resumes in-flight
 * mock flows after a reload, and re-hydrates when another tab writes (two-tab demo sync).
 * Render it on any route that uses commerce hooks; it renders nothing.
 */
export function CommerceProvider({ seed }: { seed: CommerceSeed }) {
  useEffect(() => {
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

// Ready flag lives outside persisted state so SSR + first client render agree (skeletons).
const useReadyStore = create<{ ready: boolean }>(() => ({ ready: false }));
function setReady() {
  useReadyStore.setState({ ready: true });
}
/** False on the server and until the store has been rehydrated + seeded on the client. */
export const useCommerceReady = () => useReadyStore((s) => s.ready);
