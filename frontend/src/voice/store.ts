"use client";
import { create } from "zustand";

export type Tier = "A" | "B" | "C";
export type Speaker = { kind: "customer" | "store"; name: string; voice_id: string; tint?: string };

export type VoiceState = {
  /** the /agent screen mode */
  uiMode: "chat" | "voice";
  listening: boolean;
  /** live caption of what you're saying */
  interim: string;
  /** the line being spoken right now (captions) */
  speaking: { text: string; speaker: Speaker } | null;
  /** waiting for the agent's first words after a turn */
  thinking: boolean;
  muted: boolean;
  tier: Tier;
  tierReason: string;
  sttSupported: boolean;
  notice: string | null;
  setUiMode: (m: "chat" | "voice") => void;
  set: (p: Partial<VoiceState>) => void;
};

export const useVoice = create<VoiceState>()((set) => ({
  uiMode: "chat",
  listening: false,
  interim: "",
  speaking: null,
  thinking: false,
  muted: false,
  tier: "C",
  tierReason: "Starting…",
  sttSupported: false,
  notice: null,
  setUiMode: (uiMode) => set({ uiMode }),
  set: (p) => set(p),
}));
