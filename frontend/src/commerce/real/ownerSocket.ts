"use client";
/**
 * Owner live feed: `WS {API}/ws?room=shop:{shop_id}&token=<owner token>` (contracts/events.md).
 * FE-AGENT's page-wide socket is the *customer's* room; the owner tab needs its shop room with the
 * owner token from `musika-owner-auth`, so this small, self-contained socket lives here.
 * Reconnects with backoff and resumes with `since=`. A 20 s poll in CommerceProvider covers gaps.
 */
import { wsUrl } from "@/api/config";
import type { CommerceEvent } from "../types";
import { getOwnerAuth } from "./http";

export function openOwnerSocket(onEvent: (e: CommerceEvent) => void): () => void {
  let sock: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let lastId = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let ping: ReturnType<typeof setInterval> | null = null;

  const open = () => {
    const auth = getOwnerAuth();
    if (stopped || !auth || typeof WebSocket === "undefined") return;
    const qs = new URLSearchParams({ room: `shop:${auth.shop.id}`, token: auth.token });
    if (lastId) qs.set("since", String(lastId));
    try {
      sock = new WebSocket(`${wsUrl}/ws?${qs}`);
    } catch {
      schedule();
      return;
    }
    sock.onopen = () => {
      attempt = 0;
      sock?.send(JSON.stringify({ type: "hello", device: "phone" }));
      ping = setInterval(() => sock?.readyState === WebSocket.OPEN && sock.send(JSON.stringify({ type: "ping" })), 20_000);
    };
    sock.onmessage = (m) => {
      try {
        const ev = JSON.parse(String(m.data)) as CommerceEvent;
        if (!ev || typeof ev.type !== "string" || ev.type === "pong" || typeof ev.id !== "number") return;
        if (ev.id <= lastId) return;
        lastId = ev.id;
        onEvent(ev);
      } catch {
        /* ignore */
      }
    };
    sock.onclose = () => {
      if (ping) clearInterval(ping);
      ping = null;
      sock = null;
      if (!stopped) schedule();
    };
    sock.onerror = () => sock?.close();
  };
  const schedule = () => {
    const base = Math.min(15_000, 500 * 2 ** attempt++);
    retry = setTimeout(open, base / 2 + Math.random() * (base / 2));
  };

  // Start from "now": the dashboard has just loaded fresh state over REST.
  lastId = 0;
  open();
  return () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    if (ping) clearInterval(ping);
    sock?.close();
  };
}
