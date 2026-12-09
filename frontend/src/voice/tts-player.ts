"use client";
/**
 * TTS player (PLAN §6 voice UX):
 *  - sentence queue: lines are split by sentence and start on the first full sentence
 *  - barge-in: `cancel()` stops playback immediately (pressing the mic calls it)
 *  - two engines: "server" fetches POST /agent/tts (audio/mpeg) into an <audio> element routed
 *    through the playback analyser (the Orb reads its level); "browser" uses speechSynthesis with
 *    a per-voice pitch/rate (mock mode, low-data mode, or when the server TTS fails)
 */
import { fetchTts } from "@/realtime/agentApi";
import { attachMediaElement, setSyntheticLevel } from "./levels";
import { useVoice, type Speaker } from "./store";
import { pickVoice, voiceProfile } from "./voices";

export type SpeakItem = {
  text: string;
  speaker: Speaker;
  /** pre-synthesised audio (e.g. `negotiation.move.audio_url`, absolute): played as-is, not split */
  url?: string;
  /** called once the item finished, was skipped or was cancelled */
  onDone?: (reason: "ended" | "cancelled" | "error") => void;
};
type QueueItem = SpeakItem & { id: number; prefetch?: Promise<Blob | null> };

export function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?…]+(?:[.!?…]+["”’)]*|$)\s*/g) ?? [text];
  const out: string[] = [];
  for (const p of parts.map((s) => s.trim()).filter(Boolean)) {
    // Merge very short fragments ("Deal!") into the previous sentence for natural prosody.
    if (out.length && (p.length < 12 || out[out.length - 1].length < 12)) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out;
}

class TtsPlayer {
  engine: "browser" | "server" = "browser";
  private queue: QueueItem[] = [];
  private current: QueueItem | null = null;
  private seq = 0;
  private audio: HTMLAudioElement | null = null;
  private abort: AbortController | null = null;
  private envTimer: ReturnType<typeof setInterval> | null = null;
  private safety: ReturnType<typeof setTimeout> | null = null;
  private voices: SpeechSynthesisVoice[] = [];

  constructor() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const load = () => (this.voices = window.speechSynthesis.getVoices());
      load();
      window.speechSynthesis.addEventListener?.("voiceschanged", load);
    }
  }

  get busy() {
    return !!this.current || this.queue.length > 0;
  }

  /** Queue a line; it's split into sentences, `onDone` fires after the last one. */
  speak(item: SpeakItem) {
    if (item.url) {
      this.queue.push({ ...item, id: ++this.seq });
      if (!this.current) void this.next();
      return;
    }
    const sentences = splitSentences(item.text);
    sentences.forEach((s, i) => {
      const q: QueueItem = { ...item, text: s, id: ++this.seq, onDone: i === sentences.length - 1 ? item.onDone : undefined };
      if (this.engine === "server") q.prefetch = this.fetchAudio(q);
      this.queue.push(q);
    });
    if (!this.current) void this.next();
  }

  /** Barge-in: stop now and drop everything queued. */
  cancel() {
    const dropped = [...(this.current ? [this.current] : []), ...this.queue];
    this.queue = [];
    this.current = null;
    this.abort?.abort();
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
    }
    this.stopEnvelope();
    useVoice.getState().set({ speaking: null });
    for (const d of dropped) d.onDone?.("cancelled");
  }

  private fetchAudio(q: QueueItem): Promise<Blob | null> {
    this.abort ??= new AbortController();
    return fetchTts(q.text, q.speaker.voice_id, this.abort.signal).catch(() => null);
  }

  private async next() {
    const item = this.queue.shift();
    this.current = item ?? null;
    if (!item) {
      useVoice.getState().set({ speaking: null });
      this.abort = null;
      return;
    }
    useVoice.getState().set({ speaking: { text: item.text, speaker: item.speaker } });
    let reason: "ended" | "cancelled" | "error" = "ended";
    try {
      if (item.url) {
        await this.playUrl(item);
      } else if (item.prefetch) {
        const blob = await item.prefetch;
        if (this.current !== item) return; // cancelled while fetching
        if (blob) await this.playBlob(blob);
        else await this.playBrowser(item);
      } else {
        await this.playBrowser(item);
      }
    } catch {
      reason = "error";
    }
    if (this.current !== item) return; // cancelled mid-play: cancel() already notified
    item.onDone?.(reason);
    void this.next();
  }

  private playBlob(blob: Blob) {
    this.audio ??= new Audio();
    const el = this.audio;
    attachMediaElement(el);
    const url = URL.createObjectURL(blob);
    el.src = url;
    return new Promise<void>((resolve, reject) => {
      const done = () => {
        URL.revokeObjectURL(url);
        el.onended = el.onerror = null;
        resolve();
      };
      el.onended = done;
      el.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("audio"));
      };
      el.play().catch(reject);
    });
  }

  /**
   * Server audio by URL. Routed through the analyser (crossOrigin=anonymous, the API sends CORS)
   * so the Orb follows it; if that load fails, retry as a plain element. Never hangs: a safety
   * timeout resolves so the negotiation's `tts.done` ack always goes out.
   */
  private urlAudio: HTMLAudioElement | null = null;
  private async playUrl(item: QueueItem) {
    const url = item.url!;
    const limit = Math.min(30_000, Math.max(8_000, item.text.length * 110));
    const once = (el: HTMLAudioElement) =>
      new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => {
          el.pause();
          resolve();
        }, limit);
        el.onended = () => {
          clearTimeout(t);
          resolve();
        };
        el.onerror = () => {
          clearTimeout(t);
          reject(new Error("audio"));
        };
        el.src = url;
        el.play().catch((e) => {
          clearTimeout(t);
          reject(e);
        });
      });
    if (!this.urlAudio) {
      this.urlAudio = new Audio();
      this.urlAudio.crossOrigin = "anonymous";
      attachMediaElement(this.urlAudio);
    }
    this.audio = this.urlAudio;
    try {
      await once(this.urlAudio);
    } catch (e) {
      if (this.current !== item) return;
      if ((e as Error)?.name === "NotAllowedError") throw e; // autoplay blocked: give up fast
      // CORS/codec trouble: plain element, no analyser; fake the envelope for the Orb.
      const plain = new Audio();
      this.audio = plain;
      this.startEnvelope();
      try {
        await once(plain);
      } finally {
        this.stopEnvelope();
      }
    }
  }

  private playBrowser(item: QueueItem) {
    return new Promise<void>((resolve) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        // No speech at all: hold the caption for a reading-time beat.
        this.safety = setTimeout(resolve, Math.max(900, item.text.length * 45));
        return;
      }
      const profile = voiceProfile(item.speaker.voice_id);
      const u = new SpeechSynthesisUtterance(item.text);
      u.lang = "en-US";
      u.pitch = profile.pitch;
      u.rate = profile.rate;
      const v = pickVoice(profile, this.voices);
      if (v) u.voice = v;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (this.safety) clearTimeout(this.safety);
        this.stopEnvelope();
        resolve();
      };
      u.onstart = () => this.startEnvelope();
      u.onboundary = () => setSyntheticLevel(0.55 + Math.random() * 0.4);
      u.onend = finish;
      u.onerror = finish;
      // Some engines (headless, missing voices) never fire onend.
      this.safety = setTimeout(finish, item.text.length * 95 + 2500);
      window.speechSynthesis.speak(u);
    });
  }

  /** A speech-like envelope for engines with no audio graph (speechSynthesis). */
  private startEnvelope() {
    this.stopEnvelope();
    let t = 0;
    this.envTimer = setInterval(() => {
      t += 1;
      const syl = Math.abs(Math.sin(t * 0.9)) * 0.5 + Math.random() * 0.35;
      setSyntheticLevel(0.15 + syl);
    }, 80);
  }
  private stopEnvelope() {
    if (this.envTimer) clearInterval(this.envTimer);
    this.envTimer = null;
    setSyntheticLevel(0);
  }
}

let player: TtsPlayer | null = null;
export function getTtsPlayer(): TtsPlayer {
  player ??= new TtsPlayer();
  return player;
}
