"use client";
/**
 * The page-wide realtime connection. Call `useRealtimeBoot()` once in any always-mounted client
 * component (the header's WalletPill does it), then read state with `useRealtime(selector)`.
 * Extra listeners (voice, ghost cursor) use `onRealtimeEvent(fn)`; `meta.replay` is true for
 * events replayed after a (re)connect, which should update state but not be re-spoken/re-animated.
 */
import { useEffect } from "react";
import { isMockApi } from "@/api/config";
import { MockClient } from "@/mock/client";
import { getMockServer } from "@/mock/server";
import type { EventListener, RealtimeClient } from "./client";
import type { ClientMessage, RealtimeEvent } from "./events";
import { useRealtime } from "./store";
import { WsClient } from "./ws";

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
  c.onStatus((s) => useRealtime.getState().setConnection(s, c.kind));
  const flush = () => {
    scheduled = false;
    if (!batch.length) return;
    const evs = batch;
    batch = [];
    useRealtime.getState().applyMany(evs);
  };
  c.onEvent((ev, meta) => {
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
  c.connect({ since: useRealtime.getState().lastEventId || undefined, device });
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
