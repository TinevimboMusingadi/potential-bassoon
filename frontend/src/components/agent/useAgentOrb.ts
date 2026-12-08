"use client";
import { useEffect, useRef, useState } from "react";
import { useNet } from "@/net/network";
import { selectActiveNegotiation, useRealtime } from "@/realtime/store";
import { useAudioLevel } from "@/voice/levels";
import { useVoice } from "@/voice/store";
import type { OrbState } from "./AgentOrb";

/** Orb state + level + hue from the voice and event stores (one source for every Orb). */
export function useAgentOrb() {
  const listening = useVoice((s) => s.listening);
  const speaking = useVoice((s) => s.speaking);
  const thinking = useVoice((s) => s.thinking);
  const net = useNet((s) => s.effective);
  const neg = useRealtime(selectActiveNegotiation);
  const [flash, setFlash] = useState(false);

  // brief success flash when a deal settles (only on the transition, not on mount)
  const settled = neg?.status === "settled" ? neg.id : null;
  const seen = useRef(settled);
  useEffect(() => {
    if (!settled || seen.current === settled) return;
    seen.current = settled;
    setFlash(true);
    // No cleanup: the flash must end even if StrictMode re-runs this effect.
    setTimeout(() => setFlash(false), 1600);
  }, [settled]);

  const state: OrbState =
    net === "offline"
      ? "offline"
      : listening
        ? "listening"
        : speaking
          ? "speaking"
          : thinking
            ? "thinking"
            : flash
              ? "success"
              : neg?.status === "live"
                ? "negotiating"
                : "idle";
  const level = useAudioLevel(state === "listening" || state === "speaking");
  const hue = speaking?.speaker.kind === "store" ? speaking.speaker.tint : undefined;
  return { state, level, hue };
}

export const ORB_LABEL: Record<OrbState, string> = {
  idle: "Ready",
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "Speaking",
  negotiating: "Negotiating",
  success: "Deal",
  error: "Something went wrong",
  offline: "Low signal: switched to text",
};
