"use client";
import { create } from "zustand";

/** events.md `ui.action` data. `target` is a DOM `data-agent-id`. */
export type UiAction = {
  action: "navigate" | "scroll_to" | "highlight" | "click" | "open_stage" | "show_compare";
  target: string;
  path?: string;
  say?: string;
  ms?: number;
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

let runner: Runner | null = null;
let chain: Promise<void> = Promise.resolve();
let controller = new AbortController();
const waiting: (() => void)[] = [];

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
    const next = chain.then(async () => {
      if (signal.aborted) return;
      if (!runner) {
        // layer not mounted yet (e.g. first render): wait up to 1.5s for it
        await new Promise<void>((res) => {
          const t = setTimeout(res, 1500);
          waiting.push(() => {
            clearTimeout(t);
            res();
          });
        });
      }
      if (!runner || signal.aborted) return;
      await runner(list, signal);
    });
    chain = next.catch(() => undefined);
    return next;
  },
  /** Stop the current run and drop everything queued. Pending promises resolve. */
  cancel() {
    controller.abort();
    controller = new AbortController();
  },
  /** @internal used by GhostCursorLayer */
  _register(r: Runner) {
    runner = r;
    waiting.splice(0).forEach((f) => f());
    return () => {
      if (runner === r) runner = null;
    };
  },
};
