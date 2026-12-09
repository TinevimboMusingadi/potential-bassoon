"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NegotiationActor, NegotiationMove, TheatreStatus } from "./types";

export type ReplayStep =
  | { kind: "move"; move: NegotiationMove; ms?: number }
  | { kind: "rule"; text: string; ms?: number }
  | { kind: "status"; status: TheatreStatus; ms?: number };

const speakMs = (text: string) => Math.max(1400, (text.length / 30) * 1000 + 300);

/**
 * Plays a scripted negotiation into NegotiationTheatre props (used by /lab, handy for mocks and stage fallback).
 * Also fakes a speech level (a ref) while a line "speaks".
 */
export function useNegotiationReplay(steps: ReplayStep[], { autoplay = false, speed = 1 } = {}) {
  const [i, setI] = useState(-1);
  const [playing, setPlaying] = useState(autoplay);
  const [speaking, setSpeaking] = useState<NegotiationActor | null>(null);
  const level = useRef(0);

  const step = steps[i];
  const done = i >= steps.length - 1;

  // advance
  useEffect(() => {
    if (!playing || done) return;
    const cur = steps[i];
    const ms = i < 0 ? 500 : (cur?.ms ?? (cur?.kind === "move" ? speakMs(cur.move.text) + 900 : 1400));
    const t = setTimeout(() => setI((n) => n + 1), ms / speed);
    return () => clearTimeout(t);
  }, [i, playing, done, steps, speed]);

  // speaking window + fake level
  useEffect(() => {
    if (step?.kind !== "move") {
      setSpeaking(null);
      return;
    }
    setSpeaking(step.move.actor);
    const t = setTimeout(() => setSpeaking(null), speakMs(step.move.text) / speed);
    return () => clearTimeout(t);
  }, [step, speed]);
  useEffect(() => {
    if (!speaking) {
      level.current = 0;
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const f = (t: number) => {
      const s = (t - t0) / 1000;
      // syllable-ish envelope
      const env = Math.abs(Math.sin(s * 7.3)) * 0.55 + Math.abs(Math.sin(s * 2.1 + 1)) * 0.35;
      level.current = Math.min(1, env * (0.75 + 0.25 * Math.sin(s * 13)));
      raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [speaking]);

  const state = useMemo(() => {
    const upto = steps.slice(0, i + 1);
    const moves = upto.filter((s): s is Extract<ReplayStep, { kind: "move" }> => s.kind === "move").map((s) => s.move);
    const rules = upto.filter((s): s is Extract<ReplayStep, { kind: "rule" }> => s.kind === "rule").map((s) => s.text);
    const statusStep = [...upto]
      .reverse()
      .find((s): s is Extract<ReplayStep, { kind: "status" }> => s.kind === "status");
    return {
      moves,
      rules,
      status: statusStep?.status ?? ("live" as TheatreStatus),
      activeSeq: moves.at(-1)?.seq ?? null,
    };
  }, [steps, i]);

  const restart = useCallback(() => {
    setI(-1);
    setPlaying(true);
  }, []);
  const next = useCallback(() => setI((n) => Math.min(steps.length - 1, n + 1)), [steps.length]);
  const seek = useCallback((n: number) => setI(Math.max(-1, Math.min(steps.length - 1, n))), [steps.length]);

  return {
    ...state,
    speaking,
    level,
    index: i,
    playing,
    done,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    toggle: () => setPlaying((p) => !p),
    restart,
    next,
    seek,
  };
}
