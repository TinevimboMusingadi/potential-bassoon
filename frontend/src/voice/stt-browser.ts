"use client";
import { isMockApi } from "@/api/config";
import { serverStt } from "@/realtime/agentApi";

/**
 * Browser speech-to-text (Web Speech API, en-US, interim results). Free and on-device in Chrome.
 * For tests and rehearsal without a mic, set `window.__MUSIKA_STT_STUB__ = "what to say"`:
 * a fake recogniser then "hears" that sentence word by word while the button is held.
 */
type Result = { isFinal: boolean; 0: { transcript: string } };
type RecEvent = { resultIndex: number; results: ArrayLike<Result> };
type NativeRecognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: RecEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionCtor = new () => NativeRecognition;

export type SttHandlers = {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (code: string) => void;
};
export type Recognizer = { start(): void; stop(): void; abort(): void };

type W = Window & {
  SpeechRecognition?: RecognitionCtor;
  webkitSpeechRecognition?: RecognitionCtor;
  __MUSIKA_STT_STUB__?: string;
};

function nativeCtor(): RecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as W;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/** Real mode without Web Speech (Firefox, iOS webviews): record → POST /agent/stt. */
function serverSttSupported(): boolean {
  return !isMockApi && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

export function sttSupported(): boolean {
  if (typeof window === "undefined") return false;
  return !!(window as W).__MUSIKA_STT_STUB__ || !!nativeCtor() || serverSttSupported();
}

export function createRecognizer(h: SttHandlers): Recognizer | null {
  if (typeof window === "undefined") return null;
  const stub = (window as W).__MUSIKA_STT_STUB__;
  if (stub) return stubRecognizer(stub, h);
  const Ctor = nativeCtor();
  if (!Ctor) return serverSttSupported() ? serverRecognizer(h) : null;

  const rec = new Ctor();
  rec.lang = "en-US";
  rec.interimResults = true;
  rec.continuous = true;
  rec.maxAlternatives = 1;
  let finalText = "";
  let interim = "";
  let ended = false;
  rec.onresult = (e) => {
    interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    h.onInterim((finalText + interim).trim());
  };
  rec.onerror = (e) => {
    if (e.error !== "no-speech" && e.error !== "aborted") h.onError(e.error);
  };
  rec.onend = () => {
    if (ended) return;
    ended = true;
    h.onFinal((finalText + interim).trim());
  };
  return {
    start: () => rec.start(),
    stop: () => rec.stop(),
    abort: () => {
      ended = true;
      rec.abort();
    },
  };
}

function stubRecognizer(sentence: string, h: SttHandlers): Recognizer {
  const words = sentence.split(/\s+/);
  let i = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    start() {
      timer = setInterval(() => {
        if (i < words.length) h.onInterim(words.slice(0, ++i).join(" "));
      }, 140);
    },
    stop() {
      if (timer) clearInterval(timer);
      setTimeout(() => h.onFinal(words.slice(0, Math.max(i, words.length)).join(" ")), 120);
    },
    abort() {
      if (timer) clearInterval(timer);
    },
  };
}

/** Hold to record (MediaRecorder), release to transcribe on the server (`POST /agent/stt`). */
function serverRecognizer(h: SttHandlers): Recognizer {
  let rec: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let aborted = false;
  const chunks: Blob[] = [];
  const release = () => stream?.getTracks().forEach((t) => t.stop());
  return {
    start() {
      h.onInterim("Listening…");
      void navigator.mediaDevices
        .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        .then((s) => {
          stream = s;
          if (aborted) return release();
          rec = new MediaRecorder(s);
          rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
          rec.onstop = () => {
            release();
            if (aborted) return;
            const blob = new Blob(chunks, { type: rec?.mimeType || "audio/webm" });
            if (!blob.size) return h.onFinal("");
            h.onInterim("Transcribing…");
            serverStt(blob)
              .then((t) => h.onFinal(t.trim()))
              .catch(() => h.onError("network"));
          };
          rec.start(250);
        })
        .catch((e: Error) => h.onError(e?.name === "NotAllowedError" ? "not-allowed" : "audio-capture"));
    },
    stop() {
      if (rec && rec.state !== "inactive") rec.stop();
      else if (!rec) setTimeout(() => (rec && rec.state !== "inactive" ? rec.stop() : h.onFinal("")), 300);
    },
    abort() {
      aborted = true;
      if (rec && rec.state !== "inactive") rec.stop();
      release();
    },
  };
}
