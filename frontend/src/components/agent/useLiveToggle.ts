"use client";
import { useCallback } from "react";
import { isLiveActive, startLive, stopLive, useLive } from "@/voice/gemini-live";
import { useVoice } from "@/voice/store";
import { sttSupported } from "@/voice/stt-browser";

/** Tier A (Gemini Live) on/off. If Live can't start, drop to Tier B (hold to talk) with a notice. */
export function useLiveToggle() {
  const status = useLive((s) => s.status);
  const tier = useVoice((s) => s.tier);
  const toggle = useCallback(async () => {
    if (isLiveActive()) return stopLive();
    try {
      await startLive();
    } catch {
      const stt = sttSupported();
      useVoice.getState().set({ tier: stt ? "B" : "C", tierReason: stt ? "Live voice unavailable: hold to talk" : "Live voice unavailable" });
    }
  }, []);
  return { status, active: status === "live" || status === "connecting", toggle, tierA: tier === "A" };
}
