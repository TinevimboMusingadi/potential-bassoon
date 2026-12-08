"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GLOW, hexToRgb } from "../color";
import { useMounted, usePrefersReducedMotion } from "../env";
import { ghost, useGhostStatus, type UiAction } from "./ghost";

type Pt = { x: number; y: number };

/** cubic-bezier(x1,y1,x2,y2) easing, solved with Newton steps. */
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dsx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    let t = x;
    for (let i = 0; i < 6; i++) {
      const d = dsx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= (sx(t) - x) / d;
    }
    return sy(Math.min(1, Math.max(0, t)));
  };
}
const EASE = bezier(0.55, 0.05, 0.12, 1);

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res) => {
    const t = setTimeout(res, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        res();
      },
      { once: true },
    );
  });

const find = (id: string) => document.querySelector<HTMLElement>(`[data-agent-id="${CSS.escape(id)}"]`);

function aimPoint(el: HTMLElement): Pt {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width * 0.5, y: r.top + Math.min(r.height * 0.55, r.height - 8) };
}

type Ripple = { id: number; x: number; y: number };

/** Same route? Compares pathname + query params (order and `+`/`%20` insensitive). */
function samePath(a: string, b: string) {
  try {
    const x = new URL(a, "http://x");
    const y = new URL(b, "http://x");
    if (x.pathname.replace(/\/$/, "") !== y.pathname.replace(/\/$/, "")) return false;
    const norm = (u: URL) => [...u.searchParams.entries()].map(([k, v]) => `${k}=${v}`).sort().join("&");
    return norm(x) === norm(y);
  } catch {
    return a === b;
  }
}

type FieldEl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** The form control for a target: the element itself, or the first control inside it. */
function fieldOf(el: HTMLElement): FieldEl | null {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return el;
  return el.querySelector<FieldEl>("input, textarea, select");
}

/** Set a React-controlled field's value so React sees it (native setter + input/change event). */
function setFieldValue(el: FieldEl, value: string) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

/** Option value for a loose match ("suit" ~ "Suits", "NAVY" ~ "navy"). */
function matchOption(sel: HTMLSelectElement, want: string): string | undefined {
  const n = (s: string) => s.toLowerCase().trim().replace(/s$/, "");
  const w = n(want);
  const opts = [...sel.options];
  return (opts.find((o) => n(o.value) === w || n(o.text) === w) ?? opts.find((o) => o.value && n(o.value).includes(w)))
    ?.value;
}

export type GhostCursorLayerProps = {
  /** Called for `navigate` actions (e.g. `(p) => router.push(p)`). Return false if the path was not followed. */
  navigate?: (path: string) => void | boolean;
  /** Called for `open_stage` / `show_compare` (and every action, after its motion). */
  onAction?: (a: UiAction) => void;
  /** Actually call element.click() on `click` / `select` actions. Default true. */
  performClicks?: boolean;
  /** Also click links on `click` (default true). The live driver turns this off: the server sends `navigate`. */
  followLinks?: boolean;
};

/**
 * The ghost cursor (§3.3): mount once near the root. Drive it with `ghost.run(actions)`.
 * Glide (bezier, 500–700 ms) → glow ring on the target → click ripple → action. Real pointer/touch input pauses it 2 s.
 */
export function GhostCursorLayer({
  navigate,
  onAction,
  performClicks = true,
  followLinks = true,
}: GhostCursorLayerProps) {
  const mounted = useMounted();
  const reduced = usePrefersReducedMotion();
  const cursorEl = useRef<HTMLDivElement>(null);
  const ringEl = useRef<HTMLDivElement>(null);
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const pos = useRef<Pt | null>(null);
  const press = useRef(0);
  const ringTarget = useRef<HTMLElement | null>(null);
  const pausedUntil = useRef(0);
  const trail = useRef<{ x: number; y: number; t: number }[]>([]);
  const visible = useRef(false);
  const [say, setSay] = useState<string | null>(null);
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const [shown, setShown] = useState(false);
  const [paused, setPaused] = useState(false);
  const cbs = useRef({ navigate, onAction, performClicks, followLinks, reduced });
  cbs.current = { navigate, onAction, performClicks, followLinks, reduced };

  // ---- the human always wins: real input pauses the ghost for 2 s ----
  useEffect(() => {
    const onInput = (e: Event) => {
      if (!e.isTrusted || !useGhostStatus.getState().running) return;
      pausedUntil.current = performance.now() + 2000;
      setPaused(true);
      useGhostStatus.setState({ paused: true });
    };
    window.addEventListener("pointermove", onInput, { passive: true });
    window.addEventListener("pointerdown", onInput, { passive: true });
    window.addEventListener("touchstart", onInput, { passive: true });
    window.addEventListener("wheel", onInput, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onInput);
      window.removeEventListener("pointerdown", onInput);
      window.removeEventListener("touchstart", onInput);
      window.removeEventListener("wheel", onInput);
    };
  }, []);

  // ---- one render loop: cursor transform, ring tracking, trail ----
  useEffect(() => {
    if (!mounted) return;
    let raf = 0;
    const canvas = canvasEl.current;
    const ctx = canvas?.getContext("2d");
    const resize = () => {
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const cols = GLOW.map(hexToRgb);
    const loop = () => {
      const now = performance.now();
      if (pausedUntil.current && now > pausedUntil.current) {
        pausedUntil.current = 0;
        setPaused(false);
        useGhostStatus.setState({ paused: false });
      }
      const p = pos.current;
      if (p && cursorEl.current) {
        const s = 1 - press.current * 0.18;
        cursorEl.current.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) scale(${s})`;
        if (visible.current && !cbs.current.reduced) {
          const tr = trail.current;
          const last = tr[tr.length - 1];
          if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 1.5) tr.push({ x: p.x, y: p.y, t: now });
        }
      }
      // ring follows its element (it may scroll)
      const rt = ringTarget.current;
      if (rt && ringEl.current) {
        const r = rt.getBoundingClientRect();
        const pad = 6;
        const st = ringEl.current.style;
        st.left = `${r.left - pad}px`;
        st.top = `${r.top - pad}px`;
        st.width = `${r.width + pad * 2}px`;
        st.height = `${r.height + pad * 2}px`;
      }
      // trail
      if (ctx && canvas) {
        const tr = trail.current;
        while (tr.length && now - tr[0].t > 420) tr.shift();
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        if (tr.length > 1) {
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          for (let i = 1; i < tr.length; i++) {
            const a = tr[i - 1];
            const b = tr[i];
            const age = (now - b.t) / 420;
            const k = 1 - age;
            const c = cols[Math.min(2, Math.floor((i / tr.length) * 3))];
            ctx.strokeStyle = `rgba(${(c[0] * 255) | 0}, ${(c[1] * 255) | 0}, ${(c[2] * 255) | 0}, ${(k * k * 0.75).toFixed(3)})`;
            ctx.lineWidth = 1 + k * 5;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [mounted]);

  // ---- the runner ----
  useEffect(() => {
    if (!mounted) return;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;

    const waitWhilePaused = async (signal: AbortSignal) => {
      while (pausedUntil.current && !signal.aborted) await sleep(100, signal);
    };

    const show = () => {
      clearTimeout(hideTimer);
      if (!pos.current) pos.current = { x: window.innerWidth - 96, y: window.innerHeight - 72 };
      visible.current = true;
      setShown(true);
    };

    const glideTo = (el: HTMLElement, signal: AbortSignal) =>
      new Promise<void>((res) => {
        const start = { ...(pos.current as Pt) };
        const end0 = aimPoint(el);
        const dist = Math.hypot(end0.x - start.x, end0.y - start.y);
        const dur = cbs.current.reduced ? 0 : Math.min(700, 500 + dist / 6);
        let elapsed = 0;
        let last = performance.now();
        const step = (now: number) => {
          if (signal.aborted) return res();
          const dt = now - last;
          last = now;
          if (!pausedUntil.current) elapsed += dt;
          const k = dur ? Math.min(1, elapsed / dur) : 1;
          const e = EASE(k);
          const end = aimPoint(el); // live: follows scrolling targets
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          // gentle arc, perpendicular to the path
          const arc = Math.sin(Math.PI * e) * Math.min(60, Math.hypot(dx, dy) * 0.12);
          const len = Math.hypot(dx, dy) || 1;
          pos.current = { x: start.x + dx * e + (-dy / len) * arc, y: start.y + dy * e + (dx / len) * arc };
          if (k >= 1) return res();
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

    const ensureInView = async (el: HTMLElement, signal: AbortSignal) => {
      const r = el.getBoundingClientRect();
      const margin = 80;
      if (r.top >= margin && r.bottom <= window.innerHeight - margin) return;
      el.scrollIntoView({ behavior: cbs.current.reduced ? "auto" : "smooth", block: "center" });
      // wait until the scroll settles
      let lastTop = Number.NaN;
      let still = 0;
      const t0 = performance.now();
      while (!signal.aborted && performance.now() - t0 < 1600) {
        await new Promise((r2) => requestAnimationFrame(r2));
        const top = el.getBoundingClientRect().top;
        still = Math.abs(top - lastTop) < 0.5 ? still + 1 : 0;
        lastTop = top;
        if (still > 5) break;
      }
    };

    const ripple = async (signal: AbortSignal) => {
      const p = pos.current as Pt;
      const id = Math.random();
      setRipples((rs) => [...rs, { id, x: p.x, y: p.y }]);
      setTimeout(() => setRipples((rs) => rs.filter((r) => r.id !== id)), 700);
      // press in/out
      const t0 = performance.now();
      await new Promise<void>((res) => {
        const f = (now: number) => {
          const k = Math.min(1, (now - t0) / 260);
          press.current = Math.sin(Math.PI * k);
          if (k >= 1 || signal.aborted) {
            press.current = 0;
            return res();
          }
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
    };

    const ring = (el: HTMLElement | null) => {
      ringTarget.current = el;
      const r = ringEl.current;
      if (!r) return;
      if (el) {
        const br = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 10;
        r.style.borderRadius = `${br + 6}px`;
        r.style.display = "block";
        r.style.animation = "none";
        void r.offsetWidth;
        r.style.animation = "ghost-ring 420ms var(--ease-out) both, ghost-ring-pulse 1.6s ease-in-out infinite";
      } else {
        r.style.display = "none";
      }
    };

    /** Shorter beats when the agent is far ahead of the cursor (many queued runs). */
    const pace = (ms: number) => (cbs.current.reduced ? Math.min(ms, 250) : ghost.backlog > 4 ? ms * 0.4 : ms);

    const waitFor = async (id: string, signal: AbortSignal, ms = 2500) => {
      const t0 = performance.now();
      let el = find(id);
      while (!el && !signal.aborted && performance.now() - t0 < ms) {
        await sleep(80, signal);
        el = find(id);
      }
      return el;
    };

    const isHere = (path: string) => samePath(path, window.location.pathname + window.location.search);
    /** Navigate (if not already there) and wait until the URL commits, so the next target is the new page's. */
    const go = async (path: string, signal: AbortSignal) => {
      const cb = cbs.current;
      if (!cb.navigate || isHere(path)) return false;
      if (cb.navigate(path) === false) return false;
      const t0 = performance.now();
      while (!signal.aborted && !isHere(path) && performance.now() - t0 < 5000) await sleep(60, signal);
      await sleep(pace(250), signal);
      return true;
    };

    /** Type into a (React-controlled) field, one character at a time, so it is visible. */
    const typeInto = async (field: FieldEl, text: string, signal: AbortSignal, perChar = 60) => {
      field.focus({ preventScroll: true });
      if (cbs.current.reduced || field instanceof HTMLSelectElement) {
        setFieldValue(field, text);
        return;
      }
      // clear what's there (fast backspaces), then type with a little human jitter
      let v = field.value;
      while (v.length && !signal.aborted) {
        v = v.slice(0, -Math.max(1, Math.ceil(v.length / 6)));
        setFieldValue(field, v);
        await sleep(pace(28), signal);
      }
      for (let i = 1; i <= text.length && !signal.aborted; i++) {
        setFieldValue(field, text.slice(0, i));
        await sleep(pace(perChar * (0.6 + Math.random() * 0.8)), signal);
      }
      if (signal.aborted) setFieldValue(field, text);
    };

    const runOne = async (a: UiAction, signal: AbortSignal) => {
      await waitWhilePaused(signal);
      useGhostStatus.setState({ current: a, say: a.say ?? null });
      if (a.say) setSay(a.say);
      const cb = cbs.current;

      // Actions whose target lives on another page: go there first (the agent "opens" it).
      let el: HTMLElement | null = a.target ? find(a.target) : null;
      if (!el && a.target && a.action !== "navigate") {
        if (a.action === "type" && a.path) {
          // the search box: open /search (bare) so the typing is visible, then fill it
          await go(a.path.split("?")[0], signal);
        } else if (a.action === "open_negotiation" && a.path) {
          await go(a.path, signal);
        }
        const wait = a.action === "type" || a.action === "open_negotiation" ? 4500 : 2500;
        el = await waitFor(a.target, signal, wait);
      }
      if (signal.aborted) return;

      // glide target: forms aim at their submit button
      const aim =
        a.action === "submit" && el ? (el.querySelector<HTMLElement>("[type=submit]") ?? el) : el;
      if (aim) {
        await ensureInView(aim, signal);
        await glideTo(aim, signal);
        await waitWhilePaused(signal);
        if (signal.aborted) return;
        ring(aim);
      }
      switch (a.action) {
        case "scroll_to":
          await sleep(pace(a.ms ?? 700), signal);
          break;
        case "highlight":
          await sleep(pace(a.ms ?? 1500), signal);
          break;
        case "click":
          await sleep(pace(220), signal);
          if (el) await ripple(signal);
          // links are followed by an explicit `navigate` from the server; only click real controls
          if (el && cb.performClicks && !signal.aborted && (cb.followLinks || !el.closest("a[href]"))) el.click();
          await sleep(pace(a.ms ?? 500), signal);
          break;
        case "select":
          await sleep(pace(180), signal);
          if (el) await ripple(signal);
          if (el && cb.performClicks && !signal.aborted) el.click();
          await sleep(pace(a.ms ?? 600), signal);
          break;
        case "type": {
          const field = el ? fieldOf(el) : null;
          if (field) {
            await ripple(signal);
            await typeInto(field, a.text ?? "", signal);
          }
          await sleep(pace(a.ms ?? 350), signal);
          break;
        }
        case "set_filter": {
          const field = el ? fieldOf(el) : null;
          if (field && a.value != null) {
            await ripple(signal);
            const v =
              field instanceof HTMLSelectElement ? (matchOption(field, String(a.value)) ?? null) : String(a.value);
            if (v != null) await typeInto(field, v, signal, 45);
          }
          await sleep(pace(a.ms ?? 450), signal);
          break;
        }
        case "submit": {
          if (aim) {
            await sleep(pace(160), signal);
            await ripple(signal);
          }
          if (!signal.aborted) {
            ring(null);
            const form = el instanceof HTMLFormElement ? el : el?.closest("form");
            if (a.path) await go(a.path, signal);
            else form?.requestSubmit();
          }
          await sleep(pace(a.ms ?? 900), signal);
          break;
        }
        case "open_negotiation":
          if (el) {
            await sleep(pace(200), signal);
            await ripple(signal);
          }
          // visual only: the negotiation itself arrives as negotiation.* events
          await sleep(pace(a.ms ?? 1100), signal);
          break;
        case "navigate":
          if (el) {
            await sleep(pace(200), signal);
            await ripple(signal);
          }
          if (!signal.aborted) {
            const path = a.path ?? el?.getAttribute("href") ?? null;
            ring(null);
            if (path && cb.navigate) await go(path, signal);
            else if (el && cb.performClicks) el.click();
          }
          await sleep(pace(a.ms ?? 600), signal);
          break;
        case "open_stage":
        case "show_compare":
          if (el) {
            await sleep(pace(200), signal);
            await ripple(signal);
          }
          await sleep(pace(a.ms ?? 600), signal);
          break;
      }
      if (!signal.aborted) cb.onAction?.(a);
      ring(null);
    };

    const unregister = ghost._register(async (actions, signal) => {
      show();
      useGhostStatus.setState({ running: true });
      try {
        for (const a of actions) {
          if (signal.aborted) break;
          await runOne(a, signal);
        }
      } finally {
        ring(null);
        useGhostStatus.setState({ running: false, current: null, say: null });
        hideTimer = setTimeout(() => {
          visible.current = false;
          setShown(false);
          setSay(null);
        }, 1600);
      }
    });
    return () => {
      unregister();
      clearTimeout(hideTimer);
    };
  }, [mounted]);

  if (!mounted) return null;
  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[80]">
      <canvas ref={canvasEl} className="absolute inset-0 h-full w-full" />
      <div ref={ringEl} className="fixed" style={{ display: "none" }} />
      {ripples.map((r) => (
        <span
          key={r.id}
          className="fixed size-16 rounded-full"
          style={{
            left: r.x,
            top: r.y,
            border: "1.5px solid var(--glow-b)",
            background:
              "radial-gradient(closest-side, color-mix(in oklab, var(--glow-a) 35%, transparent), transparent)",
            animation: "ghost-ripple 620ms cubic-bezier(0.16,1,0.3,1) forwards",
          }}
        />
      ))}
      <div
        ref={cursorEl}
        className="fixed left-0 top-0 will-change-transform"
        style={{ opacity: shown ? (paused ? 0.45 : 1) : 0, transition: "opacity 260ms var(--ease-out)" }}
      >
        {/* Musika Glow halo */}
        <span
          className="absolute -left-6 -top-6 size-14 rounded-full"
          style={{
            background:
              "radial-gradient(closest-side, color-mix(in oklab, var(--glow-b) 55%, transparent), color-mix(in oklab, var(--glow-c) 25%, transparent) 60%, transparent)",
            filter: "blur(4px)",
          }}
        />
        <svg
          width="22"
          height="24"
          viewBox="0 0 22 24"
          className="relative -translate-x-[3px] -translate-y-[2px] drop-shadow-[0_2px_6px_rgb(0_0_0/0.35)]"
        >
          <defs>
            <linearGradient id="ghost-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#FF8A3D" />
              <stop offset="0.5" stopColor="#FF4D8D" />
              <stop offset="1" stopColor="#8B6CFF" />
            </linearGradient>
          </defs>
          <path
            d="M3.2 2.1c-.6-.4-1.4.1-1.3.8l2 17.6c.1.8 1.1 1 1.6.4l4-5 6.6.3c.8 0 1.2-.9.6-1.5L3.2 2.1z"
            fill="var(--text)"
            stroke="url(#ghost-g)"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
        <span className="absolute left-[16px] top-[20px] flex items-center gap-1.5 whitespace-nowrap">
          <span className="bg-glow rounded-full px-1.5 py-[1px] text-[10px] font-semibold uppercase tracking-[0.08em] text-white shadow-[0_4px_14px_-4px_var(--glow-b)]">
            {paused ? "paused" : "agent"}
          </span>
          {say && <Narration key={say} text={say} />}
        </span>
      </div>
    </div>,
    document.body,
  );
}

function Narration({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let i = 0;
    const id = setInterval(() => {
      i += 2;
      setN(Math.min(text.length, i));
      if (i >= text.length) clearInterval(id);
    }, 24);
    return () => clearInterval(id);
  }, [text]);
  return (
    <span className="glass max-w-[min(360px,70vw)] truncate rounded-full border border-border px-3 py-1 text-[12.5px] font-medium tracking-[-0.01em] text-fg shadow-pop">
      {text.slice(0, n)}
      <span className="opacity-0">{text.slice(n)}</span>
    </span>
  );
}
