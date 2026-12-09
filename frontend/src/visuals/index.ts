/**
 * Living visuals (PLAN-PRODUCT §3). Import from "@/visuals".
 * The WebGL orb is lazy-loaded inside <AgentOrb>, so this barrel does not pull three.js into first load.
 */
export { useAudioLevel, useAudioLevelRef, requestMic, stopStream, type AudioSource } from "./audio";
export { GLOW, YOU, SUCCESS, GREY, paletteFromHue, paletteGradient, type Palette } from "./color";
export { hasWebGL, useLiteVisuals, usePrefersReducedMotion, useWebGLOrb } from "./env";
export { Orb } from "./Orb";
export { AgentOrb, ORB_STATES, type AgentOrbProps, type OrbState } from "./orb";
export * from "./theatre";
export * from "./ghost";
export * from "./moments";
