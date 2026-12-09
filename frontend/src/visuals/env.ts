"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useSettings } from "@/stores/settings";

let webglCache: boolean | null = null;

/** One-off probe: can this browser give us a WebGL context? (cached) */
export function hasWebGL(): boolean {
  if (webglCache !== null) return webglCache;
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    webglCache = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webglCache = false;
  }
  return webglCache;
}

const RM = "(prefers-reduced-motion: reduce)";
function subscribeRM(cb: () => void) {
  const mq = window.matchMedia(RM);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/** prefers-reduced-motion, SSR-safe (false on the server). */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeRM,
    () => window.matchMedia(RM).matches,
    () => false,
  );
}

/** true after hydration (avoid SSR/client mismatches for client-only visuals). */
export function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

const noopSubscribe = () => () => undefined;
/**
 * false during SSR and the hydration pass, true afterwards (and immediately for components mounted
 * later, so there is no flash on client navigation). Gate anything read from localStorage, the
 * realtime store or `window` with it to avoid hydration error #418.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/**
 * "Lite" visuals: reduced motion OR low-data mode. Motion becomes fades, the orb becomes the static CSS orb.
 */
export function useLiteVisuals(): boolean {
  const reduced = usePrefersReducedMotion();
  const lowData = useSettings((s) => s.lowData);
  const mounted = useMounted();
  return mounted && (reduced || lowData);
}

/** Should the WebGL orb render? (client, WebGL present, not lite) */
export function useWebGLOrb(): boolean {
  const lite = useLiteVisuals();
  const mounted = useMounted();
  return mounted && !lite && hasWebGL();
}

/** Track an element's size (ResizeObserver). */
export function useElementSize<T extends HTMLElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e.contentRect;
      setSize((s) => (s.width === r.width && s.height === r.height ? s : { width: r.width, height: r.height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size] as const;
}
