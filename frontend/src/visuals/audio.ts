"use client";
import { useEffect, useRef, useState } from "react";

export type AudioSource = MediaStream | HTMLAudioElement | HTMLMediaElement | null | undefined;

let sharedCtx: AudioContext | null = null;
function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  sharedCtx ??= new Ctor();
  if (sharedCtx.state === "suspended") void sharedCtx.resume().catch(() => {});
  return sharedCtx;
}

// A media element can only be wired to one MediaElementSourceNode for its lifetime: cache them.
const elementSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

/**
 * Live RMS level (0–1) of a mic stream or a playing <audio> element, via an AnalyserNode.
 * Writes into a ref every animation frame: no React re-renders. Pass the ref straight to <AgentOrb level={ref} />.
 * (The orb applies the α≈0.2 exponential smoothing; this just reports the raw, gain-shaped RMS.)
 */
export function useAudioLevelRef(source: AudioSource, { gain = 3.2 }: { gain?: number } = {}) {
  const ref = useRef(0);
  useEffect(() => {
    ref.current = 0;
    if (!source) return;
    const ctx = getCtx();
    if (!ctx) return;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.6;
    let node: AudioNode;
    let isElement = false;
    try {
      if (typeof MediaStream !== "undefined" && source instanceof MediaStream) {
        node = ctx.createMediaStreamSource(source);
      } else {
        const el = source as HTMLMediaElement;
        isElement = true;
        let src = elementSources.get(el);
        if (!src) {
          src = ctx.createMediaElementSource(el);
          elementSources.set(el, src);
        }
        node = src;
      }
    } catch {
      return;
    }
    node.connect(analyser);
    // an <audio> routed through Web Audio must still reach the speakers (connect is idempotent)
    if (isElement) node.connect(ctx.destination);
    const buf = new Float32Array(analyser.fftSize);
    let raf = 0;
    const tick = () => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      // perceptual-ish curve: quiet speech still moves the orb, shouting saturates gently
      ref.current = Math.min(1, Math.pow(rms * gain, 0.75));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      try {
        // (element sources stay connected to the speakers so playback keeps working)
        node.disconnect(analyser);
      } catch {
        /* already disconnected */
      }
      ref.current = 0;
    };
  }, [source, gain]);
  return ref;
}

/**
 * Same as useAudioLevelRef, but as React state (≈30 fps). Handy for meters and text; prefer the ref for the orb.
 */
export function useAudioLevel(source: AudioSource, opts?: { gain?: number }): number {
  const ref = useAudioLevelRef(source, opts);
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!source) {
      setLevel(0);
      return;
    }
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last > 33) {
        last = t;
        setLevel((prev) => (Math.abs(prev - ref.current) > 0.004 ? ref.current : prev));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [source, ref]);
  return level;
}

/** Ask for the mic and return the stream (or null). Call stopStream() when done. */
export async function requestMic(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return null;
  }
}
export const stopStream = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
