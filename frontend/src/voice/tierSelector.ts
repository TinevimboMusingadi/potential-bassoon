"use client";
/**
 * Picks the best voice tier that works right now (PLAN §6):
 *   A · Live      Gemini Live (ephemeral token)                        good internet
 *   B · Pipeline  browser STT → /agent/turn SSE → TTS by sentence        moderate internet (default)
 *   C · Text      chat only; replies can be read by on-device speech     any connection
 * Low-data keeps B's browser STT but switches replies to on-device speechSynthesis (0 audio bytes).
 */
import { isMockApi } from "@/api/config";
import type { NetMode } from "@/realtime/events";
import { isLiveAvailable } from "./gemini-live";
import { sttSupported } from "./stt-browser";
import type { Tier } from "./store";

export type TierChoice = { tier: Tier; reason: string; tts: "server" | "browser" };

export function chooseTier(opts: { net: NetMode; stt: boolean; live: boolean }): TierChoice {
  if (opts.net === "offline") return { tier: "C", reason: "Offline: typing only, sent when you're back", tts: "browser" };
  if (opts.live && opts.net === "normal") return { tier: "A", reason: "Live voice", tts: "server" };
  if (!opts.stt) return { tier: "C", reason: "Voice input isn't supported in this browser", tts: "browser" };
  if (opts.net === "low") return { tier: "B", reason: "Low data: on-device voice", tts: "browser" };
  return { tier: "B", reason: isMockApi ? "Voice pipeline · demo voices" : "Voice pipeline", tts: isMockApi ? "browser" : "server" };
}

let liveProbe: Promise<boolean> | null = null;
export async function selectTier(net: NetMode): Promise<TierChoice> {
  liveProbe ??= isLiveAvailable();
  const live = net === "normal" ? await liveProbe : false;
  return chooseTier({ net, stt: sttSupported(), live });
}
