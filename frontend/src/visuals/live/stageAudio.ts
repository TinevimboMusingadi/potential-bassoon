"use client";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { apiUrl } from "@/api/config";
import { onRealtimeEvent, sendRealtime } from "@/realtime/connection";
import type { NegotiationActor } from "../theatre/types";

/**
 * Negotiation voice on the projector (events.md: the STAGE speaks, then sends `tts.done`).
 * Moves are spoken strictly in order. With no `audio_url` (no TTS key) or sound still locked by the
 * browser's autoplay policy, the stage waits a reading-time beat instead, so captions stay readable
 * and the engine never stalls (it also has its own timeout).
 */
type Playing = { negotiation_id: string; seq: number; actor: NegotiationActor; audible: boolean };
type StageAudioState = { playing: Playing | null; soundOn: boolean; lastSeq: Record<string, number> };

export const useStageAudio = create<StageAudioState>(() => ({ playing: null, soundOn: false, lastSeq: {} }));

type Move = { negotiation_id: string; seq: number; actor: NegotiationActor; text: string; audio_url?: string };

let audio: HTMLAudioElement | null = null;
let queue: Promise<void> = Promise.resolve();
const spoken = new Set<string>();

const readingMs = (text: string) => Math.min(6500, Math.max(1400, text.length * 55));
const absolute = (u: string) => (/^https?:\/\//.test(u) ? u : `${apiUrl}${u.startsWith("/") ? "" : "/"}${u}`);

/** Call from a click/tap: browsers only allow audio after a user gesture. */
export function enableStageSound() {
  audio ??= new Audio();
  audio.muted = false;
  // a silent play() inside the gesture unlocks later programmatic plays
  audio.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  void audio.play().catch(() => undefined);
  useStageAudio.setState({ soundOn: true });
}

export function speakMove(m: Move) {
  const key = `${m.negotiation_id}:${m.seq}`;
  if (spoken.has(key)) return;
  spoken.add(key);
  queue = queue.then(
    () =>
      new Promise<void>((resolve) => {
        let done = false;
        const timers: ReturnType<typeof setTimeout>[] = [];
        const ack = () => {
          if (done) return;
          done = true;
          timers.forEach(clearTimeout);
          sendRealtime({ type: "tts.done", negotiation_id: m.negotiation_id, seq: m.seq });
          useStageAudio.setState((s) => ({ playing: null, lastSeq: { ...s.lastSeq, [m.negotiation_id]: m.seq } }));
          // a breath between lines
          setTimeout(resolve, 220);
        };
        const { soundOn } = useStageAudio.getState();
        const audible = !!(m.audio_url && soundOn);
        useStageAudio.setState({ playing: { negotiation_id: m.negotiation_id, seq: m.seq, actor: m.actor, audible } });
        if (!audible || !m.audio_url) {
          timers.push(setTimeout(ack, readingMs(m.text)));
          return;
        }
        audio ??= new Audio();
        audio.src = absolute(m.audio_url);
        audio.onended = ack;
        audio.onerror = () => timers.push(setTimeout(ack, readingMs(m.text) / 2));
        audio.play().catch(() => timers.push(setTimeout(ack, readingMs(m.text))));
        timers.push(setTimeout(ack, 25_000)); // never hang the engine
      }),
  );
}

/** Mount on the stage: speaks every live `negotiation.move` (not replays) and acks it. */
export function useStageAudioDriver(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    return onRealtimeEvent((ev, meta) => {
      if (ev.type !== "negotiation.move" || meta.replay) return;
      const d = ev.data as unknown as Move;
      speakMove(d);
    });
  }, [enabled]);
}

/**
 * A speech-like amplitude for the orbs while a line is being spoken (0–1, as a ref read per frame).
 * Synthetic on purpose: cross-origin TTS audio can't be fed through an AnalyserNode without CORS-tainting it.
 */
export function useSpeechLevelRef() {
  const ref = useRef(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      const p = useStageAudio.getState().playing;
      const t = (now - t0) / 1000;
      const target = p
        ? 0.32 + 0.22 * Math.sin(t * 11.3) * Math.sin(t * 3.1 + 1) + 0.14 * Math.sin(t * 23.7 + 2) ** 2
        : 0;
      ref.current += (Math.max(0, target) - ref.current) * 0.25;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return ref;
}
