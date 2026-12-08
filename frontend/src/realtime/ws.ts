"use client";
import { wsUrl } from "@/api/config";
import { Emitter, type RealtimeClient } from "./client";
import { parseEvent, type ClientMessage } from "./events";
import { getSession } from "./session";

const PING_MS = 20_000;
const MAX_BACKOFF = 15_000;

/**
 * Real transport: `WS {API}/ws?room=user:{id}&token=…&since=…` (contracts/events.md).
 * - reconnects with exponential backoff + jitter, resuming from the last seen event id (`since=`)
 * - sends `hello` on open, `ping` every 20 s
 * - queues outgoing messages while disconnected (tts.done, net.mode are idempotent)
 */
export class WsClient extends Emitter implements RealtimeClient {
  readonly kind = "ws" as const;
  private sock: WebSocket | null = null;
  private lastId = 0;
  private attempt = 0;
  private device: "phone" | "stage" = "phone";
  private stopped = true;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private outbox: ClientMessage[] = [];

  connect({ since, device }: { since?: number; device: "phone" | "stage" }) {
    this.device = device;
    if (since) this.lastId = Math.max(this.lastId, since);
    this.stopped = false;
    this.open();
  }

  private url() {
    const { token, room } = getSession();
    const qs = new URLSearchParams({ room });
    if (token) qs.set("token", token);
    if (this.lastId) qs.set("since", String(this.lastId));
    return `${wsUrl}/ws?${qs}`;
  }

  private open() {
    if (this.stopped || typeof WebSocket === "undefined") return;
    this.emitStatus(this.attempt ? "reconnecting" : "connecting");
    let sock: WebSocket;
    try {
      sock = new WebSocket(this.url());
    } catch {
      this.scheduleRetry();
      return;
    }
    this.sock = sock;
    sock.onopen = () => {
      this.attempt = 0;
      this.emitStatus("open");
      this.raw({ type: "hello", device: this.device });
      for (const m of this.outbox.splice(0)) this.raw(m);
      this.pingTimer = setInterval(() => this.raw({ type: "ping" }), PING_MS);
    };
    sock.onmessage = (msg) => {
      let json: unknown;
      try {
        json = JSON.parse(typeof msg.data === "string" ? msg.data : "");
      } catch {
        return;
      }
      if (json && typeof json === "object" && (json as { type?: string }).type === "pong") return;
      const ev = parseEvent(json);
      if (!ev) return;
      const replay = ev.id <= this.lastId;
      if (ev.id > this.lastId) this.lastId = ev.id;
      this.emitEvent(ev, replay);
    };
    sock.onclose = () => {
      this.cleanupSock();
      if (!this.stopped) this.scheduleRetry();
      else this.emitStatus("closed");
    };
    sock.onerror = () => sock.close();
  }

  private scheduleRetry() {
    this.emitStatus("reconnecting");
    const base = Math.min(MAX_BACKOFF, 500 * 2 ** this.attempt++);
    const delay = base / 2 + Math.random() * (base / 2);
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  private cleanupSock() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.sock = null;
  }

  private raw(m: ClientMessage) {
    if (this.sock?.readyState === WebSocket.OPEN) this.sock.send(JSON.stringify(m));
    else if (m.type !== "ping" && m.type !== "hello") this.outbox.push(m);
  }

  send(m: ClientMessage) {
    this.raw(m);
  }

  disconnect() {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.sock?.close();
    this.cleanupSock();
    this.emitStatus("closed");
  }
}
