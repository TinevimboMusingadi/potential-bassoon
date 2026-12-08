"use client";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { GLOW, type Palette, paletteFromHue } from "../color";
import { useWebGLOrb } from "../env";
import { Orb } from "../Orb";
import type { OrbState } from "./states";

const OrbGL = dynamic(() => import("./OrbGL"), { ssr: false, loading: () => null });

export type AgentOrbProps = {
  state?: OrbState;
  /** Audio amplitude 0–1. A number (re-render driven) or a ref read every frame (from useAudioLevelRef). Smoothed internally (α≈0.2). */
  level?: number | { current: number };
  /** Override colour, e.g. a shop's theme_color for sales agents. */
  hue?: string;
  /** Explicit 3-stop palette (wins over hue), e.g. YOU for the customer's agent. */
  palette?: Palette;
  /** Body diameter in px (the glow spills outside this box). */
  size?: number;
  /** Force the theme the orb sits on (e.g. a forced-dark stage inside a light page). Defaults to the site theme. */
  theme?: "light" | "dark";
  /** Force the CSS orb (debug / comparisons). */
  forceCss?: boolean;
  className?: string;
  style?: React.CSSProperties;
  "aria-label"?: string;
};

/**
 * The agent's body (§3.1). Picks the WebGL shader orb, or the CSS orb when WebGL is unavailable,
 * prefers-reduced-motion is on, or low-data mode is on. The WebGL bundle is lazy-loaded.
 */
export function AgentOrb({
  state = "idle",
  level = 0,
  hue,
  palette,
  size = 120,
  theme,
  forceCss,
  className,
  style,
  ...rest
}: AgentOrbProps) {
  const webgl = useWebGLOrb() && !forceCss;
  const [failed, setFailed] = useState(false);
  const { resolvedTheme } = useTheme();
  const light = (theme ?? resolvedTheme) === "light";

  const levelRef = useRef(0);
  const ext = typeof level === "object" ? level : null;
  useEffect(() => {
    if (typeof level === "number") levelRef.current = level;
  }, [level]);
  const liveLevel = ext ?? levelRef;

  const key = palette ? palette.join() : (hue ?? "");
  const pal = useMemo<Palette>(() => palette ?? (hue ? paletteFromHue(hue) : GLOW), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const tinted = !!(palette || hue);

  const id = useId();
  const seed = useMemo(() => {
    let h = 0;
    for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 997;
    return h / 997;
  }, [id]);

  const useGL = webgl && !failed;
  const [glShown, setGlShown] = useState(false);
  useEffect(() => {
    if (!useGL) {
      setGlShown(false);
      return;
    }
    const t = setTimeout(() => setGlShown(true), 250);
    return () => clearTimeout(t);
  }, [useGL]);

  return (
    <span
      role={rest["aria-label"] ? "img" : undefined}
      aria-label={rest["aria-label"]}
      aria-hidden={rest["aria-label"] ? undefined : true}
      data-orb-state={state}
      className={cn("agent-orb", className)}
      style={{ width: size, height: size, ...style }}
    >
      <span className="agent-orb__css" style={{ opacity: useGL && glShown ? 0 : 1 }}>
        <Orb size={size} palette={tinted ? pal : undefined} state={state} />
      </span>
      {useGL && (
        <OrbGL
          state={state}
          levelRef={liveLevel}
          palette={pal}
          tinted={tinted}
          size={size}
          light={light}
          seed={seed}
          onFail={() => setFailed(true)}
        />
      )}
    </span>
  );
}
