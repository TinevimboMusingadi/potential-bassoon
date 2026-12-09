"use client";
import { Emitter, type RealtimeClient } from "@/realtime/client";
import type { ClientMessage } from "@/realtime/events";
import { getMockServer } from "./server";

/** Mock transport: same interface as WsClient, backed by the in-browser MockServer. */
export class MockClient extends Emitter implements RealtimeClient {
  readonly kind = "mock" as const;
  private unsub: (() => void) | null = null;
  private lastId = 0;
  private device: "phone" | "stage" = "phone";
  private replaying = true;

  connect({ since, device }: { since?: number; device: "phone" | "stage" }) {
    this.device = device;
    this.unsub?.();
    this.emitStatus("connecting");
    const server = getMockServer();
    // Replays the session log (sessionStorage) after `since`, then streams live, like the WS.
    const from = since ?? 0;
    queueMicrotask(() => {
      this.replaying = true;
      this.unsub = server.subscribe((ev) => {
        const replay = ev.id <= this.lastId;
        this.lastId = Math.max(this.lastId, ev.id);
        this.emitEvent(ev, replay || this.replaying);
      }, from);
      this.replaying = false;
      this.emitStatus("open");
      server.handle({ type: "hello", device: this.device });
    });
  }

  send(msg: ClientMessage) {
    getMockServer().handle(msg);
  }

  disconnect() {
    this.unsub?.();
    this.unsub = null;
    this.emitStatus("closed");
  }
}
