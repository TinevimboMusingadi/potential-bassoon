"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import { onRealtimeEvent } from "@/realtime/connection";
import { GhostCursorLayer } from "../ghost/GhostCursorLayer";
import { ghost, type UiAction } from "../ghost/ghost";

/** Routes the agent may open with `navigate` / `submit` (everything else, e.g. /compare, stays visual-only). */
const ROUTABLE = [/^\/(\?|$)/, /^\/search(\?|$)/, /^\/shop\/[^/?#]+/, /^\/product\/[^/?#]+/, /^\/orders(\/|\?|$)/, /^\/wallet(\?|$)/];

/**
 * Pages where the live ghost must not drive: the conversation itself (/agent), the projector shell
 * (/stage: its embedded "screen" runs its own ghost), pairing, the /lab playground (own layer), owner tools.
 */
const NO_GHOST = ["/agent", "/stage", "/pair", "/lab", "/design", "/owner", "/login", "/welcome", "/settings"];

export const isRoutable = (path: string) => ROUTABLE.some((r) => r.test(path));

/**
 * Mount once (root layout). Turns live `ui.action` events into ghost-cursor runs on this page:
 * navigate → router.push, type → visible typing in #search-input, set_filter, submit, select, highlight…
 * Replayed events (after a reconnect) are ignored: the cursor only performs what happens now.
 */
export function LiveGhost() {
  const router = useRouter();
  const pathname = usePathname();
  const enabled = !NO_GHOST.some((p) => pathname === p || pathname.startsWith(p + "/"));

  useEffect(() => {
    if (!enabled) return;
    return onRealtimeEvent((ev, meta) => {
      if (ev.type !== "ui.action" || meta.replay) return;
      void ghost.run(ev.data as unknown as UiAction);
    });
  }, [enabled]);

  // Leaving a driven page: drop whatever was queued.
  useEffect(() => {
    if (!enabled) ghost.cancel();
  }, [enabled]);

  const navigate = useCallback(
    (path: string) => {
      if (!isRoutable(path)) return false;
      router.push(path);
      return true;
    },
    [router],
  );

  if (!enabled) return null;
  return <GhostCursorLayer navigate={navigate} followLinks={false} />;
}
