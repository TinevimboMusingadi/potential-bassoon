import type { ClientMessage, RealtimeEvent } from "./events";
import type { ConnectionStatus } from "./store";

export type EventListener = (ev: RealtimeEvent, meta: { replay: boolean }) => void;
export type StatusListener = (s: ConnectionStatus) => void;

/**
 * One interface, two transports: `WsClient` (real backend) and `MockClient` (scripted demo).
 * The connection manager (`connection.ts`) pipes events into the store; anyone else can listen
 * through `onEvent` (the voice controller does, to speak new lines).
 */
export interface RealtimeClient {
  readonly kind: "ws" | "mock";
  connect(opts: { since?: number; device: "phone" | "stage" }): void;
  disconnect(): void;
  send(msg: ClientMessage): void;
  onEvent(fn: EventListener): () => void;
  onStatus(fn: StatusListener): () => void;
}

/** Small typed emitter shared by both transports. */
export class Emitter {
  private ev = new Set<EventListener>();
  private st = new Set<StatusListener>();
  onEvent(fn: EventListener) {
    this.ev.add(fn);
    return () => void this.ev.delete(fn);
  }
  onStatus(fn: StatusListener) {
    this.st.add(fn);
    return () => void this.st.delete(fn);
  }
  emitEvent(e: RealtimeEvent, replay = false) {
    for (const fn of this.ev) fn(e, { replay });
  }
  emitStatus(s: ConnectionStatus) {
    for (const fn of this.st) fn(s);
  }
}
