import type * as React from "react";
import { cn } from "@/lib/utils";
import "./visuals.css";

export type CssOrbState = "idle" | "listening" | "thinking" | "speaking" | "success" | "error";

/**
 * CSS Orb: the agent's body (static/fallback version).
 * `tint` recolours it for a shop's sales agent (their theme_color); default is Musika Glow (your agent).
 * `palette` sets all three stops explicitly. `state` gives the §3.1 looks in CSS (used as the WebGL fallback).
 * For the full living orb use `<AgentOrb>` from `@/visuals/orb`, which picks WebGL or this.
 */
export function Orb({
  size = 40,
  tint,
  palette,
  state,
  still,
  className,
  style,
}: {
  size?: number;
  tint?: string;
  palette?: [string, string, string];
  state?: CssOrbState;
  still?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const vars: Record<string, string> = { "--orb-size": `${size}px` };
  const stateOwnsColour = state === "success" || state === "error";
  if (stateOwnsColour) {
    // the state's own colours (visuals.css) win over the agent's palette
  } else if (palette) {
    vars["--orb-a"] = palette[0];
    vars["--orb-b"] = palette[1];
    vars["--orb-c"] = palette[2];
  } else if (tint) {
    vars["--orb-a"] = `color-mix(in oklab, ${tint} 45%, white)`;
    vars["--orb-b"] = tint;
    vars["--orb-c"] = `color-mix(in oklab, ${tint} 55%, #7C5CFF)`;
  }
  return (
    <span
      aria-hidden
      data-state={state}
      className={cn("orb", still && "orb--static", className)}
      style={{ ...vars, ...style }}
    >
      <span className="orb__body" />
      <span className="orb__swirl" />
    </span>
  );
}
