import { cn } from "@/lib/utils";

/**
 * Brand backdrop: soft pink → violet → indigo blobs with a peach warm-up, film grain on top.
 * Pure CSS (globals.css `.gg*`): radial gradients + an inline SVG feTurbulence tile, no canvas, no JS.
 * The blobs drift very slowly; prefers-reduced-motion holds them still. Fills its positioned parent.
 */
export function GrainGradient({
  className,
  intensity = "hero",
  fade = true,
  veil = true,
}: {
  className?: string;
  /** `soft` dims the colour for secondary surfaces (login, store, page tops). */
  intensity?: "hero" | "soft";
  /** Fade out into the page at the bottom. */
  fade?: boolean;
  /** Paper-coloured pool in the middle so headline text keeps AA contrast. */
  veil?: boolean;
}) {
  return (
    <div aria-hidden className={cn("gg", className)} data-intensity={intensity} data-fade={fade}>
      <div className="gg-blobs">
        <span className="gg-blob" />
        <span className="gg-blob" />
        <span className="gg-blob" />
        <span className="gg-blob" />
        <span className="gg-blob" />
      </div>
      {veil && <div className="gg-veil" />}
      <div className="gg-grain" />
    </div>
  );
}
