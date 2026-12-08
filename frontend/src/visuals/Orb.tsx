import type * as React from "react";
import { cn } from "@/lib/utils";

/**
 * CSS Orb: the agent's body (static/fallback version; the WebGL Orb lands in P05).
 * `tint` recolours it for a shop's sales agent (their theme_color); default is Musika Glow (your agent).
 */
export function Orb({
  size = 40,
  tint,
  still,
  className,
  style,
}: {
  size?: number;
  tint?: string;
  still?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const vars: Record<string, string> = { "--orb-size": `${size}px` };
  if (tint) {
    vars["--orb-a"] = `color-mix(in oklab, ${tint} 45%, white)`;
    vars["--orb-b"] = tint;
    vars["--orb-c"] = `color-mix(in oklab, ${tint} 55%, #7C5CFF)`;
  }
  return (
    <span aria-hidden className={cn("orb", still && "orb--static", className)} style={{ ...vars, ...style }}>
      <span className="orb__body" />
      <span className="orb__swirl" />
    </span>
  );
}
