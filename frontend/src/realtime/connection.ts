"use client";
/**
 * The page-wide realtime connection. Call `useRealtimeBoot()` once in any always-mounted client
 * component (the header's WalletPill does it), then read state with `useRealtime(selector)`.
 * Extra listeners (voice, ghost cursor) use `onRealtimeEvent(fn)`; `meta.replay` is true for
 * events replayed after a (re)connect, which should update state but not be re-spoken/re-animated.
 */
import { useEffect } from "react";
import { apiUrl, isMockApi } from "@/api/config";
import { MockClient } from "@/mock/client";
import { getMockServer } from "@/mock/server";
import type { EventListener, RealtimeClient } from "./client";
import type { ClientMessage, RealtimeEvent } from "./events";
import { authHeaders, ensureSession, getAuth, useSessionStore } from "./session";
import { pendingApprovals } from "./agentApi";
import { useRealtime } from "./store";
import { WsClient } from "./ws";

/**
 * Per-tab resume point, so a reload replays this tab's thread (`since=`) instead of starting blank.
 * Keyed by room: another account never sees it.
 */
const sinceKey = (room: string) => `musika-rt-since:${room}`;
function tabSince(room: string): number | undefined {
  try {
    const v = sessionStorage.getItem(sinceKey(room));
    return v == null ? undefined : Number(v);
  } catch {
    return undefined;
  }
}
function markTabStart(room: string, firstId: number) {
  try {
    if (sessionStorage.getItem(sinceKey(room)) == null) sessionStorage.setItem(sinceKey(room), String(Math.max(0, firstId - 1)));
  } catch {
    /* ignore */
  }
}

let client: RealtimeClient | null = null;
let started = false;
const listeners = new Set<EventListener>();

export function getRealtimeClient(): RealtimeClient {
  client ??= isMockApi ? new MockClient() : new WsClient();
  return client;
}

/** Connect once and pipe events into the store. Replays are applied in one batch per tick. */
export function ensureRealtime(device: "phone" | "stage" = "phone") {
  if (started || typeof window === "undefined") return;
  started = true;
  const c = getRealtimeClient();
  let batch: RealtimeEvent[] = [];
  let scheduled = false;
  let room: string | null = null;
  c.onStatus((s) => useRealtime.getState().setConnection(s, c.kind));
  const flush = () => {
    scheduled = false;
    if (!batch.length) return;
    const evs = batch;
    batch = [];
    useRealtime.getState().applyMany(evs);
  };
  c.onEvent((ev, meta) => {
    if (room && ev.id >= 0) markTabStart(room, ev.id);
    if (meta.replay) {
      batch.push(ev);
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(flush);
      }
    } else {
      flush(); // keep order: replayed events first
      useRealtime.getState().apply(ev);
    }
    for (const fn of listeners) fn(ev, meta);
  });

  if (isMockApi) {
    c.connect({ since: useRealtime.getState().lastEventId || undefined, device });
    return;
  }

  // Real backend: the socket needs a JWT. Connect once signed in; reconnect fresh on account change.
  const open = () => {
    const auth = getAuth();
    if (!auth) return;
    room = auth.room;
    c.connect({ since: tabSince(auth.room), device });
    // The header pill needs a balance before the first wallet.updated arrives.
    if (auth.user.role !== "owner")
      void fetch(`${apiUrl}/wallet`, { headers: authHeaders(), cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((w: { balance?: number; held?: number } | null) => {
          if (w && typeof w.balance === "number" && getAuth()?.token === auth.token)
            useRealtime.setState({ wallet: { balance: w.balance, held: w.held ?? 0 } });
        })
        .catch(() => {});
    // Pending approvals survive a reload / a new device: re-show the Approve card (B2).
    // After a beat, so the socket's replay lands first and the card keeps its place in the thread.
    if (auth.user.role !== "owner")
      setTimeout(() => {
        void pendingApprovals()
          .then((list) => {
            if (list.length && getAuth()?.token === auth.token) useRealtime.getState().hydrateApprovals(list);
          })
          .catch(() => {});
      }, 1200);
  };
  let token = getAuth()?.token ?? null;
  useSessionStore.subscribe((s) => {
    const next = s.session?.token ?? null;
    if (next === token) return;
    const roomChanged = s.session?.room !== room;
    token = next;
    c.disconnect();
    if (roomChanged) useRealtime.getState().reset();
    if (next) open();
  });
  if (token) open();
  else void ensureSession(); // auto-login (if enabled) triggers the subscription above
}

export function onRealtimeEvent(fn: EventListener) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function sendRealtime(msg: ClientMessage) {
  getRealtimeClient().send(msg);
}

export function useRealtimeBoot(device: "phone" | "stage" = "phone") {
  useEffect(() => ensureRealtime(device), [device]);
}

/** Start the demo over (mock only): clears the mock session and the store. */
export function resetDemo() {
  if (!isMockApi) return;
  getMockServer().reset();
  useRealtime.getState().reset();
  const c = getRealtimeClient();
  c.disconnect();
  c.connect({ device: "phone" });
}
