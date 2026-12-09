"use client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { hexToRgb, type Palette } from "../color";
import { orbFragment, orbVertex } from "./shaders";
import { CANVAS_SCALE, STATE_PARAMS, statePalette, type OrbParams, type OrbState } from "./states";

export type OrbGLProps = {
  state: OrbState;
  /** live audio level, read every frame (no re-renders) */
  levelRef: { current: number };
  palette: Palette;
  tinted: boolean;
  size: number;
  light: boolean;
  seed: number;
};

const damp = (cur: number, target: number, lambda: number, dt: number) =>
  cur + (target - cur) * (1 - Math.exp(-lambda * dt));

function OrbMesh({ state, levelRef, palette, tinted, size, light, seed }: OrbGLProps) {
  const { invalidate } = useThree();
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPx: { value: 2 / (size * CANVAS_SCALE) },
      uA: { value: new THREE.Vector3(...hexToRgb(palette[0])) },
      uB: { value: new THREE.Vector3(...hexToRgb(palette[1])) },
      uC: { value: new THREE.Vector3(...hexToRgb(palette[2])) },
      uLevel: { value: 0 },
      uRadius: { value: (1 / CANVAS_SCALE) * 0.92 },
      uSwirl: { value: 0.1 },
      uRipple: { value: 0.1 },
      uGlow: { value: 0.4 },
      uSat: { value: 1 },
      uFlash: { value: 0 },
      uRing: { value: 0 },
      uParticles: { value: 0 },
      uLight: { value: light ? 1 : 0 },
      uSeed: { value: seed },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const cur = useRef<OrbParams>({ ...STATE_PARAMS[state] });
  const level = useRef(0);
  const flash = useRef(0);
  const swell = useRef(0);
  const target = useRef({ a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() });

  useEffect(() => {
    const p = statePalette(state, palette, tinted);
    target.current.a.set(...hexToRgb(p[0]));
    target.current.b.set(...hexToRgb(p[1]));
    target.current.c.set(...hexToRgb(p[2]));
    if (state === "success") flash.current = 1;
    if (state === "listening") swell.current = 1;
    invalidate();
  }, [state, palette, tinted, invalidate]);

  useEffect(() => {
    uniforms.uPx.value = 2 / (size * CANVAS_SCALE);
    uniforms.uLight.value = light ? 1 : 0;
  }, [size, light, uniforms]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const tgt = STATE_PARAMS[state];
    const c = cur.current;
    for (const k of Object.keys(tgt) as (keyof OrbParams)[]) c[k] = damp(c[k], tgt[k], 4.5, dt);

    // §3.1: exponential smoothing α≈0.2 per 60fps frame, frame-rate independent
    const raw = Math.max(0, Math.min(1, levelRef.current || 0));
    level.current += (raw - level.current) * (1 - Math.pow(0.8, dt * 60));
    flash.current = damp(flash.current, 0, 2.2, dt);
    swell.current = damp(swell.current, 0, 3, dt);

    const u = uniforms;
    u.uTime.value += dt;
    const t = u.uTime.value;
    const breath = Math.sin((t / c.breathePeriod) * Math.PI * 2) * c.breathe;
    const lv = level.current;
    u.uRadius.value =
      (1 / CANVAS_SCALE) * (c.scale + breath + lv * c.levelGain + swell.current * 0.04 + flash.current * 0.05);
    u.uLevel.value = lv;
    u.uSwirl.value = c.swirl;
    u.uRipple.value = c.ripple;
    u.uGlow.value = c.glow + lv * 0.35 + flash.current * 0.6;
    u.uSat.value = c.sat;
    u.uRing.value = c.ring;
    u.uParticles.value = c.particles;
    u.uFlash.value = flash.current;
    const k = 1 - Math.exp(-3.5 * dt);
    u.uA.value.lerp(target.current.a, k);
    u.uB.value.lerp(target.current.b, k);
    u.uC.value.lerp(target.current.c, k);
  });

  // build the material ourselves so the uniforms object we mutate is exactly the one the program reads
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: orbVertex,
        fragmentShader: orbFragment,
        uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      }),
    [uniforms],
  );
  useEffect(() => () => material.dispose(), [material]);

  return (
    <mesh frustumCulled={false} material={material}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

/**
 * WebGL Orb canvas. Lazy-loaded by <AgentOrb>; do not import directly in server-rendered trees.
 * Pauses rendering while offscreen (IntersectionObserver) or when the tab is hidden.
 */
export default function OrbGL(props: OrbGLProps & { onFail?: () => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const px = props.size * CANVAS_SCALE;
  const { onFail } = props;
  return (
    <div
      ref={wrap}
      aria-hidden
      style={{
        position: "absolute",
        width: px,
        height: px,
        left: "50%",
        top: "50%",
        transform: "translate(-50%, -50%)",
        pointerEvents: "none",
      }}
    >
      <Canvas
        orthographic
        frameloop={visible ? "always" : "never"}
        dpr={[1, props.size > 200 ? 1.5 : 2]}
        gl={{
          alpha: true,
          antialias: false,
          premultipliedAlpha: true,
          powerPreference: "high-performance",
          preserveDrawingBuffer: false,
        }}
        style={{ width: px, height: px }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
          const canvas = gl.domElement;
          canvas.addEventListener("webglcontextlost", () => onFail?.(), { once: true });
        }}
      >
        <OrbMesh {...props} />
      </Canvas>
    </div>
  );
}
