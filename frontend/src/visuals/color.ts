/**
 * Tiny colour helpers for the living visuals (no deps; works on the server too).
 * Palettes are always three stops: [a, b, c] = light/warm edge → body → deep edge.
 */
export type RGB = [number, number, number];
export type Palette = [string, string, string];

/** Musika Glow (dark-mode values; the shader looks the same in both themes). */
export const GLOW: Palette = ["#FF8A3D", "#FF4D8D", "#8B6CFF"];
/** "Your agent": cool blue → violet (PLAN-PRODUCT §2.2 --agent-you). */
export const YOU: Palette = ["#67E8F9", "#3B82F6", "#7C5CFF"];
export const SUCCESS: Palette = ["#FDE68A", "#4ADE80", "#22C55E"];
export const GREY: Palette = ["#D4D4D8", "#A1A1AA", "#71717A"];

export function hexToRgb(hex: string): RGB {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [1, 0.3, 0.55];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  const c = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const mixHex = (a: string, b: string, t: number) => rgbToHex(mixRgb(hexToRgb(a), hexToRgb(b), t));

function rgbToHsl([r, g, b]: RGB): RGB {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]: RGB): RGB {
  if (s === 0) return [l, l, l];
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)];
}

/**
 * Turn a single brand colour (a shop's theme_color) into a luminous 3-stop orb palette.
 * Dark brand colours (navy #1E3A8A) are lifted so the orb still glows.
 */
export function paletteFromHue(hex: string): Palette {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  const sat = Math.max(s, 0.55);
  const body = hslToRgb([h, sat, Math.min(0.62, Math.max(l, 0.5))]);
  // light stop: the brand hue kissed with warm champagne, so brand orbs read "shop" (warm) next to your cool agent
  const light = mixRgb(hslToRgb([(h + 0.97) % 1, Math.min(1, sat + 0.1), 0.8]), hexToRgb("#FFD8B0"), 0.38);
  const deep = hslToRgb([(h + 0.04) % 1, sat, Math.max(0.24, Math.min(l, 0.34))]);
  return [rgbToHex(light), rgbToHex(body), rgbToHex(deep)];
}

/** CSS gradient string for a palette (labels, thread ends, chips). */
export const paletteGradient = (p: Palette, angle = 120) => `linear-gradient(${angle}deg, ${p[0]}, ${p[1]}, ${p[2]})`;
