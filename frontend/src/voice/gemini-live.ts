"use client";
/**
 * Tier A: Gemini Live over WebSocket with an ephemeral token from POST /agent/live-token.
 * Interface only for now; the real client lands when Lane I ships I09. The tier selector probes
 * `isLiveAvailable()` and falls back to Tier B (browser STT → /agent/turn → TTS).
 */
import { isMockApi } from "@/api/config";
import { liveToken } from "@/realtime/agentApi";

export type LiveEvents = {
  onTranscript?: (text: string, final: boolean) => void;
  onAgentText?: (delta: string) => void;
  onAudioLevel?: (level: number) => void;
  onClose?: (reason: string) => void;
};

export interface LiveSession {
  /** start streaming the mic */
  startTalking(): void;
  /** stop streaming the mic (push-to-talk release) */
  stopTalking(): void;
  /** barge-in: stop the model's audio */
  interrupt(): void;
  close(): void;
}

/** True when a Live session could be opened right now. */
export async function isLiveAvailable(): Promise<boolean> {
  if (isMockApi || typeof WebSocket === "undefined") return false;
  try {
    await liveToken();
    // The token works, but the streaming client isn't implemented yet.
    return false;
  } catch {
    return false;
  }
}

export async function connectLive(events: LiveEvents): Promise<LiveSession> {
  void events;
  throw new Error("gemini_live_not_implemented");
}
