"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Types a line in, roughly in step with speech (≈ 16 chars/s ~ TTS pace by default). */
export function TypedCaption({
  text,
  cps = 30,
  instant,
  onDone,
  className,
}: {
  text: string;
  cps?: number;
  instant?: boolean;
  onDone?: () => void;
  className?: string;
}) {
  const [n, setN] = useState(instant ? text.length : 0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (instant) {
      setN(text.length);
      done.current?.();
      return;
    }
    setN(0);
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(text.length, Math.floor(((t - t0) / 1000) * cps));
      setN(k);
      if (k < text.length) raf = requestAnimationFrame(tick);
      else done.current?.();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, cps, instant]);
  const typing = n < text.length;
  return (
    <span className={cn(className)} aria-label={text}>
      <span aria-hidden className={typing ? "caret" : undefined}>
        {text.slice(0, n)}
      </span>
      <span aria-hidden className="opacity-0">
        {text.slice(n)}
      </span>
    </span>
  );
}
