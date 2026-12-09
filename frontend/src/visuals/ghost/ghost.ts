"use client";
import { create } from "zustand";

/** events.md `ui.action` data. `target` is a DOM `data-agent-id`. */
export type UiActionKind =
  | "navigate"
  | "scroll_to"
  | "highlight"
  | "click"
  | "open_stage"
  | "show_compare"
  // D-026: the agent uses real app features
  | "type"
  | "submit"
  | "set_filter"
  | "select"
  | "open_negotiation";

export type UiAction = {
  action: UiActionKind;
  target: string;
  path?: string;
  say?: string;
  ms?: number;
  /** `type`: the text to type into the target input */
  text?: string;
  /** `set_filter`: the value to set on the target control */
  value?: string | number;
};

type Runner = (actions: UiAction[], signal: AbortSignal) => Promise<void>;

type GhostStatus = {
  running: boolean;
  paused: boolean;
  say: string | null;
  /** the action being performed right now */
  current: UiAction | null;
};

/** Reactive ghost status (for UI chrome, e.g. "agent is driving" badges). */
export const useGhostStatus = create<GhostStatus>(() => ({ running: false, paused: false, say: null, current: null }));

/** Mounted layers, last one wins (e.g. /lab mounts its own on top of the global one). */
const runners: Runner[] = [];
const current = () => runners[runners.length - 1] ?? null;
let chain: Promise<void> = Promise.resolve();
let controller = new AbortController();
const waiting: (() => void)[] = [];
let pending = 0;

/**
 * Imperative ghost-cursor API (§3.3). Mount <GhostCursorLayer /> once, then:
 *
 *   await ghost.run([{ action: "scroll_to", target: "shop-harare-tailoring", say: "Opening Harare Tailoring Co.…" },
 *                    { action: "click", target: "shop-harare-tailoring" }]);
 *
 * Runs are queued: each call resolves when its actions finish (or are cancelled).
 */
export const ghost = {
  run(actions: UiAction[] | UiAction): Promise<void> {
    const list = Array.isArray(actions) ? actions : [actions];
    const signal = controller.signal;
    pending++;
    const next = chain.then(async () => {
      if (signal.aborted) return;
      if (!current()) {
        // layer not mounted yet (e.g. first render): wait up to 1.5s for it
        await new Promise<void>((res) => {
          const t = setTimeout(res, 1500);
          waiting.push(() => {
            clearTimeout(t);
            res();
          });
        });
      }
      const r = current();
      if (!r || signal.aborted) return;
      await r(list, signal);
    });
    chain = next.catch(() => undefined).finally(() => void pending--);
    return next;
  },
  /** Stop the current run and drop everything queued. Pending promises resolve. */
  cancel() {
    controller.abort();
    controller = new AbortController();
  },
  /** @internal used by GhostCursorLayer */
  _register(r: Runner) {
    runners.push(r);
    waiting.splice(0).forEach((f) => f());
    return () => {
      const i = runners.lastIndexOf(r);
      if (i >= 0) runners.splice(i, 1);
    };
  },
  /** How many runs are queued or running (for backlog-aware pacing). */
  get backlog() {
    return pending;
  },
};
