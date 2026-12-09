import { GLOW, GREY, SUCCESS, type Palette, mixHex } from "../color";

export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "success" | "error";
export const ORB_STATES: OrbState[] = ["idle", "listening", "thinking", "speaking", "success", "error"];

/** The canvas is bigger than the body so the halo/ring/particles have room. */
export const CANVAS_SCALE = 1.75;

export type OrbParams = {
  scale: number; // body scale (1 = nominal size)
  breathe: number; // breathe amplitude
  breathePeriod: number; // seconds
  swirl: number;
  ripple: number;
  glow: number;
  sat: number;
  ring: number;
  particles: number;
  levelGain: number; // how much the audio level swells the body
};

/** §3.1 state table, as shader parameters. */
export const STATE_PARAMS: Record<OrbState, OrbParams> = {
  idle: {
    scale: 0.92,
    breathe: 0.03,
    breathePeriod: 4,
    swirl: 0.12,
    ripple: 0.1,
    glow: 0.45,
    sat: 1,
    ring: 0,
    particles: 0,
    levelGain: 0.04,
  },
  listening: {
    scale: 1.0,
    breathe: 0.012,
    breathePeriod: 3,
    swirl: 0.22,
    ripple: 0.9,
    glow: 0.7,
    sat: 1,
    ring: 1,
    particles: 0,
    levelGain: 0.07,
  },
  thinking: {
    scale: 0.93,
    breathe: 0.015,
    breathePeriod: 2.2,
    swirl: 1.0,
    ripple: 0.3,
    glow: 0.6,
    sat: 1,
    ring: 0,
    particles: 1,
    levelGain: 0.02,
  },
  speaking: {
    scale: 0.96,
    breathe: 0.01,
    breathePeriod: 3,
    swirl: 0.3,
    ripple: 0.8,
    glow: 0.8,
    sat: 1,
    ring: 0,
    particles: 0,
    levelGain: 0.1,
  },
  success: {
    scale: 0.97,
    breathe: 0.02,
    breathePeriod: 4,
    swirl: 0.18,
    ripple: 0.2,
    glow: 0.9,
    sat: 1,
    ring: 0,
    particles: 0,
    levelGain: 0.04,
  },
  error: {
    scale: 0.86,
    breathe: 0.035,
    breathePeriod: 2.6,
    swirl: 0.06,
    ripple: 0.05,
    glow: 0.25,
    sat: 0.08,
    ring: 0,
    particles: 0,
    levelGain: 0.0,
  },
};

/** Per-state palette shift on top of the agent's own palette. */
export function statePalette(state: OrbState, p: Palette, tinted: boolean): Palette {
  const k = tinted ? 0.45 : 1; // brand colours shift less
  switch (state) {
    case "listening": // cooler violet shift
      return [mixHex(p[0], "#B9A8FF", 0.55 * k), mixHex(p[1], p[2], 0.35 * k), mixHex(p[2], "#5B6CFF", 0.3 * k)];
    case "speaking": // warmer amber shift
      return [mixHex(p[0], "#FFB86B", 0.4 * k), mixHex(p[1], GLOW[0], 0.25 * k), mixHex(p[2], p[1], 0.25 * k)];
    case "success": // green-gold, then calm (the flash is handled separately)
      return [mixHex(p[0], SUCCESS[0], 0.6), mixHex(p[1], "#F5B95B", 0.5), mixHex(p[2], SUCCESS[1], 0.35)];
    case "error":
      return GREY;
    default:
      return p;
  }
}
