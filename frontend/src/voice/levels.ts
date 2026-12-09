"use client";
/**
 * Audio levels for the Orb (PLAN-PRODUCT §3.1): mic RMS while listening, playback RMS while
 * speaking, exponentially smoothed (α ≈ 0.2) so it never jitters. Values are 0..1.
 *
 *   const level = useAudioLevel(active);   // rAF-driven, ~30 fps state updates
 *   <Orb state="listening" level={level} />
 */
import { useEffect, useRef, useState } from "react";

let ctx: AudioContext | null = null;
let micAnalyser: AnalyserNode | null = null;
let micSource: MediaStreamAudioSourceNode | null = null;
let playAnalyser: AnalyserNode | null = null;
let analyserWired = false;
const elementSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
/** speechSynthesis has no audio graph: the TTS player feeds a synthetic envelope here. */
let synthetic = 0;
let smoothed = 0;

export function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function analyser(c: AudioContext) {
  const a = c.createAnalyser();
  a.fftSize = 1024;
  a.smoothingTimeConstant = 0.6;
  return a;
}

export function attachMic(stream: MediaStream) {
  const c = audioContext();
  if (!c) return;
  detachMic();
  micAnalyser = analyser(c);
  micSource = c.createMediaStreamSource(stream);
  micSource.connect(micAnalyser);
}

export function detachMic() {
  micSource?.disconnect();
  micSource = null;
  micAnalyser = null;
}

/** Route an <audio> element through the playback analyser (once per element). */
export function attachMediaElement(el: HTMLMediaElement) {
  const c = audioContext();
  if (!c || elementSources.has(el)) return;
  try {
    const src = c.createMediaElementSource(el);
    playAnalyser ??= analyser(c);
    src.connect(playAnalyser);
    if (!analyserWired) playAnalyser.connect(c.destination);
    analyserWired = true;
    elementSources.set(el, src);
  } catch {
    /* already connected or CORS-tainted: play without levels */
  }
}

/**
 * The playback analyser as a destination for Web Audio sources (Gemini Live PCM): connect sources
 * here and the Orb follows the output level. It is wired to the speakers.
 */
export function playbackInput(): AudioNode | null {
  const c = audioContext();
  if (!c) return null;
  if (!playAnalyser) {
    playAnalyser = analyser(c);
  }
  if (!analyserWired) playAnalyser.connect(c.destination);
  analyserWired = true;
  return playAnalyser;
}

export function setSyntheticLevel(v: number) {
  synthetic = Math.max(0, Math.min(1, v));
}

const buf = new Float32Array(1024);
function rms(a: AnalyserNode | null) {
  if (!a) return 0;
  a.getFloatTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  // Speech RMS sits around 0.02–0.2; map to a lively 0..1.
  return Math.min(1, Math.sqrt(sum / buf.length) * 5.5);
}

/** Current smoothed level across mic, playback and the synthetic envelope. */
let lastRead = 0;
export function readLevel(): number {
  // Several Orbs may poll in the same frame; smooth once per frame.
  const t = typeof performance !== "undefined" ? performance.now() : 0;
  if (t - lastRead < 12) return smoothed < 0.002 ? 0 : smoothed;
  lastRead = t;
  const raw = Math.max(rms(micAnalyser), rms(playAnalyser), synthetic);
  smoothed += (raw - smoothed) * 0.2;
  return smoothed < 0.002 ? 0 : smoothed;
}

export function useAudioLevel(active: boolean, fps = 30): number {
  const [level, setLevel] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (!active) {
      setLevel(0);
      return;
    }
    let raf = 0;
    const tick = (t: number) => {
      const v = readLevel();
      if (t - last.current > 1000 / fps) {
        last.current = t;
        setLevel(Math.round(v * 100) / 100);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, fps]);
  return level;
}
