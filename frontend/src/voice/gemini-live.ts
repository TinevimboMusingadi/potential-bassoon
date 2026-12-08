"use client";
/**
 * Tier A: Gemini Live, direct from the browser (D-025, backend/NOTES-VOICE.md).
 *
 *   await startLive();   // token → connect → mic; hands-free until stopLive()
 *   stopLive();
 *   const status = useLive((s) => s.status);
 *
 * - POST /agent/live-token {conversation_id, page} → single-use ephemeral token + locked config
 *   (`apiVersion: "v1alpha"` is required for ephemeral tokens). Same conversation as chat.
 * - Mic: mono PCM16 16 kHz, base64, ~64 ms chunks (`audio/pcm;rate=16000`).
 * - Out: PCM16 24 kHz, scheduled gap-free on the shared AudioContext through the playback analyser,
 *   so the Orb follows the agent's voice; the mic analyser follows yours.
 * - toolCall → POST /agent/live/tool (the same server tools chat uses; the server emits ui.action /
 *   search.results / negotiation.* itself) → session.sendToolResponse.
 * - Transcripts accumulate per turn (shown live as captions), then POST /agent/live/transcript on
 *   turnComplete; the server echoes them as message.user / message.done (mode "live") into the thread.
 * - Barge-in: Gemini's VAD sends `interrupted`; queued audio is dropped at once.
 */
import type { LiveServerMessage, Session } from "@google/genai";
import { create } from "zustand";
import { apiUrl, isMockApi } from "@/api/config";
import { liveTool, liveToken, liveTranscript, type LiveTokenGemini } from "@/realtime/agentApi";
import { useRealtime } from "@/realtime/store";
import { attachMic, audioContext, detachMic, playbackInput } from "./levels";
import { useVoice } from "./store";
import { getTtsPlayer } from "./tts-player";

export type LiveStatus = "idle" | "connecting" | "live" | "closing" | "error";
type LiveState = { status: LiveStatus; error: string | null; model: string | null; toolCalls: number };
export const useLive = create<LiveState>()(() => ({ status: "idle", error: null, model: null, toolCalls: 0 }));

/** Kept for callers of the earlier interface. */
export type LiveEvents = {
  onTranscript?: (text: string, final: boolean) => void;
  onAgentText?: (delta: string) => void;
  onAudioLevel?: (level: number) => void;
  onClose?: (reason: string) => void;
};
export interface LiveSession {
  startTalking(): void;
  stopTalking(): void;
  interrupt(): void;
  close(): void;
}

const SPEAKER = { kind: "customer" as const, name: "Your agent", voice_id: "gemini" };
const IN_RATE = 16_000;
const OUT_RATE = 24_000;

type Live = {
  session: Session | null;
  conversationId: string;
  mic: MediaStream;
  micCtx: AudioContext;
  proc: ScriptProcessorNode;
  src: MediaStreamAudioSourceNode;
  sources: Set<AudioBufferSourceNode>;
  playAt: number;
  userText: string;
  agentText: string;
  closed: boolean;
  events: LiveEvents;
  speakingTimer: ReturnType<typeof setTimeout> | null;
};
let live: Live | null = null;

export const isLiveActive = () => !!live && !live.closed;
/** While the two agents' negotiation lines play out loud, stop streaming the mic to Gemini so it
 *  doesn't hear (and answer) the shop agent. Counted, so overlapping lines nest safely. */
let micHold = 0;
export function holdLiveMic(on: boolean) {
  micHold = Math.max(0, micHold + (on ? 1 : -1));
}

let healthProbe: Promise<boolean> | null = null;
/** True when Tier A can run: real backend with Gemini live voice, mic + Web Audio + WebSocket. */
export async function isLiveAvailable(): Promise<boolean> {
  if (isMockApi || typeof window === "undefined" || typeof WebSocket === "undefined") return false;
  if (!navigator.mediaDevices?.getUserMedia || !(window.AudioContext ?? (window as { webkitAudioContext?: unknown }).webkitAudioContext)) return false;
  healthProbe ??= fetch(`${apiUrl}/health`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((h: { voice_live_provider?: string } | null) => !!h && (h.voice_live_provider ?? "gemini") === "gemini")
    .catch(() => false);
  return healthProbe;
}

// ---- audio helpers -------------------------------------------------------------------------
function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Float32 at `from` Hz → PCM16 at 16 kHz (box-filter decimation; good enough for speech). */
function downsample(input: Float32Array, from: number): Int16Array {
  const ratio = from / IN_RATE;
  const n = Math.floor(input.length / ratio);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += input[j];
    const v = Math.max(-1, Math.min(1, sum / Math.max(1, b - a)));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

function playPcm(l: Live, b64: string) {
  const ctx = audioContext();
  const dest = playbackInput();
  if (!ctx || !dest) return;
  const bin = atob(b64);
  const n = bin.length >> 1;
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
    if (v >= 0x8000) v -= 0x10000;
    f[i] = v / 0x8000;
  }
  const buf = ctx.createBuffer(1, n, OUT_RATE); // resampled to the context rate by Web Audio
  buf.copyToChannel(f, 0);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(dest);
  l.playAt = Math.max(l.playAt, ctx.currentTime + 0.02);
  s.start(l.playAt);
  l.playAt += buf.duration;
  l.sources.add(s);
  s.onended = () => {
    l.sources.delete(s);
    if (!l.sources.size) settleSpeaking(l);
  };
  if (!useVoice.getState().speaking) useVoice.getState().set({ speaking: { text: l.agentText || "…", speaker: SPEAKER }, listening: false });
}

function settleSpeaking(l: Live) {
  if (l.speakingTimer) clearTimeout(l.speakingTimer);
  l.speakingTimer = setTimeout(() => {
    if (l.closed || l.sources.size) return;
    useVoice.getState().set({ speaking: null, listening: true });
  }, 250);
}

function stopPlayback(l: Live) {
  for (const s of l.sources) {
    try {
      s.stop();
    } catch {
      /* not started */
    }
  }
  l.sources.clear();
  l.playAt = 0;
  useVoice.getState().set({ speaking: null, listening: true });
}

// ---- turn bookkeeping ------------------------------------------------------------------------
async function flush(l: Live) {
  const u = l.userText.trim();
  const a = l.agentText.trim();
  l.userText = "";
  l.agentText = "";
  useVoice.getState().set({ interim: "" });
  try {
    if (u) {
      l.events.onTranscript?.(u, true);
      await liveTranscript({ conversation_id: l.conversationId, role: "user", text: u, device: "phone" });
    }
    if (a) await liveTranscript({ conversation_id: l.conversationId, role: "agent", text: a });
  } catch (e) {
    console.warn("[live] transcript post failed", e);
  }
}

async function onMessage(l: Live, msg: LiveServerMessage) {
  if (l.closed) return;
  if (msg.toolCall?.functionCalls?.length) {
    useVoice.getState().set({ thinking: true });
    const functionResponses = await Promise.all(
      msg.toolCall.functionCalls.map(async (fc) => {
        const id = fc.id ?? "";
        const name = fc.name ?? "";
        try {
          const r = await liveTool({ conversation_id: l.conversationId, call_id: id, name, args: (fc.args ?? {}) as Record<string, unknown> });
          const result = r.result && typeof r.result === "object" ? (r.result as Record<string, unknown>) : { result: r.result };
          return { id, name, response: result };
        } catch (e) {
          return { id, name, response: { error: String((e as Error).message ?? e) } };
        }
      }),
    );
    useLive.setState((s) => ({ toolCalls: s.toolCalls + functionResponses.length }));
    useVoice.getState().set({ thinking: false });
    if (!l.closed) l.session?.sendToolResponse({ functionResponses });
    return;
  }
  const sc = msg.serverContent;
  if (!sc) return;
  if (sc.inputTranscription?.text) {
    l.userText += sc.inputTranscription.text;
    useVoice.getState().set({ interim: l.userText.trim() });
    l.events.onTranscript?.(l.userText, false);
  }
  if (sc.outputTranscription?.text) {
    l.agentText += sc.outputTranscription.text;
    l.events.onAgentText?.(sc.outputTranscription.text);
    const sp = useVoice.getState().speaking;
    if (sp) useVoice.getState().set({ speaking: { ...sp, text: l.agentText.trim() } });
  }
  for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data) playPcm(l, p.inlineData.data);
  if (sc.interrupted) stopPlayback(l);
  if (sc.turnComplete) void flush(l);
}

// ---- lifecycle --------------------------------------------------------------------------------
/**
 * Open a hands-free live session. Resolves once connected and the mic is streaming. Throws (and
 * leaves status "error" with a readable message) if the mic, token or connection fails.
 */
export async function startLive(events: LiveEvents = {}): Promise<void> {
  if (live && !live.closed) return;
  useLive.setState({ status: "connecting", error: null });
  getTtsPlayer().cancel();
  useVoice.getState().set({ notice: null, thinking: false });
  let mic: MediaStream | null = null;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const rt = useRealtime.getState();
    const t = await liveToken({ conversation_id: rt.conversationId ?? undefined, page: window.location.pathname });
    if (t.provider !== "gemini") throw new Error("Live voice isn't available right now. Hold to talk instead.");
    await connect(t, mic, events);
  } catch (e) {
    mic?.getTracks().forEach((tr) => tr.stop());
    const err = e as Error & { name?: string };
    const message =
      err?.name === "NotAllowedError"
        ? "Microphone blocked. Allow it in the browser, or type instead."
        : err?.name === "NotFoundError"
          ? "No microphone found. Type instead."
          : err?.message || "Live voice failed to start.";
    cleanup();
    useLive.setState({ status: "error", error: message });
    useVoice.getState().set({ notice: message, listening: false });
    throw e;
  }
}

async function connect(t: LiveTokenGemini, mic: MediaStream, events: LiveEvents) {
  if (!useRealtime.getState().conversationId) useRealtime.setState({ conversationId: t.conversation_id });
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey: t.token, httpOptions: { apiVersion: "v1alpha" } });

  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const micCtx = new AC();
  const src = micCtx.createMediaStreamSource(mic);
  const proc = micCtx.createScriptProcessor(Math.max(256, 2 ** Math.round(Math.log2(micCtx.sampleRate * 0.064))), 1, 1);
  const l: Live = {
    session: null,
    conversationId: t.conversation_id,
    mic,
    micCtx,
    proc,
    src,
    sources: new Set(),
    playAt: 0,
    userText: "",
    agentText: "",
    closed: false,
    events,
    speakingTimer: null,
  };
  live = l;

  const session = await ai.live.connect({
    model: t.model,
    config: t.config as never, // locked server-side into the token; the SDK needs it for parsing
    callbacks: {
      onmessage: (m) => void onMessage(l, m),
      onerror: (e) => {
        console.warn("[live] error", e);
        useLive.setState({ error: e?.message || "Live voice error" });
      },
      onclose: (e) => {
        if (l.closed) return;
        const reason = e?.reason || (e?.code && e.code !== 1000 ? `closed (${e.code})` : "");
        void stopLive(reason ? `Live voice ended: ${reason}` : null);
      },
    },
  });
  l.session = session;
  if (l.closed) {
    session.close();
    return;
  }

  // Mic → 16 kHz PCM16 → Gemini. Silent output keeps the processor running without echo.
  const mute = micCtx.createGain();
  mute.gain.value = 0;
  proc.onaudioprocess = (e) => {
    if (l.closed || !l.session || micHold > 0) return;
    const pcm = downsample(e.inputBuffer.getChannelData(0), micCtx.sampleRate);
    l.session.sendRealtimeInput({ audio: { data: toBase64(new Uint8Array(pcm.buffer)), mimeType: `audio/pcm;rate=${IN_RATE}` } });
  };
  src.connect(proc);
  proc.connect(mute);
  mute.connect(micCtx.destination);
  attachMic(mic);
  audioContext(); // resume the shared output context inside the user gesture chain

  useLive.setState({ status: "live", error: null, model: t.model });
  useVoice.getState().set({ listening: true, interim: "", speaking: null, notice: null });
}

function cleanup() {
  const l = live;
  live = null;
  if (!l) return;
  l.closed = true;
  if (l.speakingTimer) clearTimeout(l.speakingTimer);
  try {
    l.proc.onaudioprocess = null;
    l.src.disconnect();
    l.proc.disconnect();
  } catch {
    /* already gone */
  }
  l.mic.getTracks().forEach((tr) => tr.stop());
  void l.micCtx.close().catch(() => {});
  detachMic();
  stopPlayback(l);
  try {
    l.session?.close();
  } catch {
    /* closed */
  }
}

/** End the live session: post any unfinished turn, release the mic, stop audio. */
export async function stopLive(notice: string | null = null) {
  const l = live;
  if (!l || l.closed) return;
  useLive.setState({ status: "closing" });
  cleanup(); // marks closed, releases the mic, stops audio; the turn text stays on `l`
  await flush(l);
  useLive.setState({ status: "idle" });
  useVoice.getState().set({ listening: false, speaking: null, interim: "", thinking: false, notice });
  l.events.onClose?.(notice ?? "stopped");
}

/** Send typed text into the running live session (optional; chat normally uses /agent/turn). */
export function sendLiveText(text: string) {
  if (!live?.session || live.closed) return false;
  live.session.sendClientContent({ turns: [{ role: "user", parts: [{ text }] }], turnComplete: true });
  return true;
}

/** Earlier interface: a live session handle. */
export async function connectLive(events: LiveEvents): Promise<LiveSession> {
  await startLive(events);
  return {
    startTalking: () => undefined, // hands-free: the mic streams for the whole session
    stopTalking: () => undefined,
    interrupt: () => live && stopPlayback(live),
    close: () => void stopLive(),
  };
}
