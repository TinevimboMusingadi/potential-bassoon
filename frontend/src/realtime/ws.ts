"use client";
import { wsUrl } from "@/api/config";
import { Emitter, type RealtimeClient } from "./client";
import { parseEvent, type ClientMessage } from "./events";
import { getSession, handleUnauthorized } from "./session";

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
  private lastId = -1;
  private attempt = 0;
  private device: "phone" | "stage" = "phone";
  private stopped = true;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private outbox: ClientMessage[] = [];
  /** The server replays `since=` history first, then sends `presence`: until then events are replays. */
  private replaying = false;
  private replayTimer: ReturnType<typeof setTimeout> | null = null;

  connect({ since, device }: { since?: number; device: "phone" | "stage" }) {
    this.device = device;
    this.lastId = since ?? -1;
    this.stopped = false;
    this.open();
  }

  private url() {
    const { token, room } = getSession();
    const qs = new URLSearchParams({ room });
    if (token) qs.set("token", token);
    // A fresh tab starts live (no history); a reload/reconnect resumes from the last seen id.
    if (this.lastId >= 0) qs.set("since", String(this.lastId));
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
      this.replaying = true;
      this.replayTimer = setTimeout(() => (this.replaying = false), 2500);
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
      const type = json && typeof json === "object" ? (json as { type?: string }).type : undefined;
      if (type === "pong") return;
      if (type === "presence") this.replaying = false;
      const ev = parseEvent(json);
      if (!ev) return;
      // presence has no id (id: null → -1); it never moves the cursor.
      if (ev.id >= 0 && ev.id <= this.lastId) return; // duplicate
      const replay = this.replaying;
      if (ev.id > this.lastId) this.lastId = ev.id;
      this.emitEvent(ev, replay);
    };
    sock.onclose = (e) => {
      this.cleanupSock();
      // 1008 = policy violation: the server refused the token/room. Drop the stale session.
      if (e.code === 1008) {
        this.stopped = true;
        this.emitStatus("closed");
        handleUnauthorized();
        return;
      }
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
    if (this.replayTimer) clearTimeout(this.replayTimer);
    this.replayTimer = null;
    this.replaying = false;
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
    this.outbox = [];
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.sock?.close();
    this.cleanupSock();
    this.emitStatus("closed");
  }
}
