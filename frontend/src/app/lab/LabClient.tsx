"use client";
import {
  Lock,
  LockOpen,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  SkipForward,
  Sparkles,
  Wallet,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";
import { requestMic, stopStream, useAudioLevel, useAudioLevelRef } from "@/visuals/audio";
import { GLOW, type Palette, YOU } from "@/visuals/color";
import { GhostCursorLayer, ghost, useGhostStatus, type UiAction } from "@/visuals/ghost";
import { Burst, CountUp, Odometer, SealCheck, TokenFlight } from "@/visuals/moments";
import { AgentOrb, ORB_STATES, type OrbState } from "@/visuals/orb";
import { NegotiationTheatre, useNegotiationReplay } from "@/visuals/theatre";
import { DEAL_SCRIPT, LAB_NEGOTIATION, WALK_SCRIPT } from "./script";

function Section({
  id,
  eyebrow,
  title,
  note,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20 border-t border-border py-14 md:py-20">
      <div className="mb-8 flex flex-col gap-3 md:mb-10 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow mb-2">{eyebrow}</p>
          <h2 className="text-[26px] font-semibold tracking-[-0.03em] text-fg md:text-[34px]">{title}</h2>
        </div>
        {note && <p className="max-w-md text-sm leading-relaxed text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

const HUES: { label: string; palette?: Palette; hue?: string; swatch: string }[] = [
  { label: "Musika Glow", palette: undefined, swatch: GLOW[1] },
  { label: "Your agent", palette: YOU, swatch: YOU[1] },
  { label: "Harare Tailoring", hue: "#1E3A8A", swatch: "#1E3A8A" },
  { label: "Mbare Fresh", hue: "#F97316", swatch: "#F97316" },
  { label: "Emerald", hue: "#047857", swatch: "#047857" },
];

const CAPTIONS: Record<OrbState, string> = {
  idle: "Tap to talk",
  listening: "Listening…",
  thinking: "Finding navy suits under 400…",
  speaking: "I found three. The Harare one is the sharpest.",
  success: "Deal. You saved 130 tokens.",
  error: "Low signal: switched to text",
};

function useIsSmall() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(max-width: 767px)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false,
  );
}

/* ------------------------------------------------------------------ Orb */
function OrbLab() {
  const [state, setState] = useState<OrbState>("idle");
  const [hueIdx, setHueIdx] = useState(0);
  const [css, setCss] = useState(false);
  const [mic, setMic] = useState<MediaStream | null>(null);
  const levelRef = useAudioLevelRef(mic);
  const level = useAudioLevel(mic);
  const h = HUES[hueIdx];
  const small = useIsSmall();

  const toggleMic = async () => {
    if (mic) {
      stopStream(mic);
      setMic(null);
      setState("idle");
      return;
    }
    const s = await requestMic();
    if (s) {
      setMic(s);
      setState("listening");
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <div className="relative grid min-h-[460px] place-items-center overflow-hidden rounded-[28px] border border-border bg-[var(--bg)] md:min-h-[560px]">
        <div
          className="stage-mesh"
          style={{ ["--mesh-a" as string]: "#7C5CFF", ["--mesh-b" as string]: "#FF8A3D" } as React.CSSProperties}
        />
        <div className="relative flex flex-col items-center gap-10">
          <AgentOrb
            size={small ? 200 : 260}
            state={state}
            level={mic ? levelRef : 0}
            palette={h.palette}
            hue={h.hue}
            forceCss={css}
            aria-label={`Agent orb, ${state}`}
          />
          <p className={cn("text-[17px] tracking-[-0.01em]", state === "error" ? "text-muted" : "text-fg")}>
            {CAPTIONS[state]}
          </p>
        </div>
        <span className="eyebrow absolute left-5 top-5">{css ? "CSS orb" : "WebGL orb · auto-fallback"}</span>
      </div>

      <div className="flex flex-col gap-6 rounded-[28px] border border-border bg-surface p-6 md:p-8">
        <div>
          <p className="eyebrow mb-3">State</p>
          <div className="flex flex-wrap gap-2">
            {ORB_STATES.map((s) => (
              <Chip key={s} active={state === s} onClick={() => setState(s)} data-agent-id={`orb-state-${s}`}>
                {s}
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <p className="eyebrow mb-3">Colour</p>
          <div className="flex flex-wrap gap-2">
            {HUES.map((x, i) => (
              <Chip key={x.label} active={hueIdx === i} swatch={x.swatch} onClick={() => setHueIdx(i)}>
                {x.label}
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <p className="eyebrow mb-3">Audio</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant={mic ? "agent" : "secondary"} onClick={toggleMic} data-agent-id="lab-mic">
              {mic ? <MicOff /> : <Mic />} {mic ? "Stop mic" : "Use my mic"}
            </Button>
            <div className="flex h-11 flex-1 items-center gap-3 rounded-full border border-border px-4">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="bg-glow h-full rounded-full transition-[width] duration-75"
                  style={{ width: `${Math.round(level * 100)}%` }}
                />
              </div>
              <span className="tabular w-8 text-right text-xs text-muted">{level.toFixed(2)}</span>
            </div>
          </div>
        </div>
        <div>
          <p className="eyebrow mb-3">Renderer</p>
          <div className="flex gap-2">
            <Chip active={!css} onClick={() => setCss(false)}>
              WebGL
            </Chip>
            <Chip active={css} onClick={() => setCss(true)}>
              CSS fallback
            </Chip>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            Falls back to CSS automatically without WebGL, with prefers-reduced-motion, or in low-data mode.
          </p>
        </div>
        <div className="mt-auto grid grid-cols-3 gap-y-6 border-t border-border pt-6 sm:grid-cols-6 lg:grid-cols-3">
          {ORB_STATES.map((s) => (
            <button key={s} type="button" onClick={() => setState(s)} className="flex flex-col items-center gap-3">
              <AgentOrb size={52} state={s} palette={h.palette} hue={h.hue} forceCss={css} />
              <span className="text-[11px] text-muted">{s}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Theatre */
function TheatreLab() {
  const [variant, setVariant] = useState<"deal" | "walk">("deal");
  const [darkStage, setDarkStage] = useState(true);
  const steps = variant === "deal" ? DEAL_SCRIPT : WALK_SCRIPT;
  const r = useNegotiationReplay(steps);
  const [doneCount, setDoneCount] = useState(0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="agent" onClick={r.done ? r.restart : r.toggle} data-agent-id="theatre-play">
          {r.playing && !r.done ? <Pause /> : <Play />}
          {r.done ? "Replay" : r.playing ? "Pause" : r.index < 0 ? "Play negotiation" : "Resume"}
        </Button>
        <Button
          variant="secondary"
          size="icon"
          onClick={r.restart}
          aria-label="Restart"
          data-agent-id="theatre-restart"
        >
          <RotateCcw />
        </Button>
        <Button variant="secondary" size="icon" onClick={r.next} aria-label="Next step" data-agent-id="theatre-next">
          <SkipForward />
        </Button>
        <span className="tabular ml-1 text-xs text-muted">
          step {Math.max(0, r.index + 1)}/{steps.length}
          {doneCount > 0 && ` · finale done ×${doneCount}`}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Chip active={variant === "deal"} onClick={() => setVariant("deal")}>
            Deal
          </Chip>
          <Chip active={variant === "walk"} onClick={() => setVariant("walk")}>
            Walk away
          </Chip>
          <Chip active={darkStage} onClick={() => setDarkStage((d) => !d)}>
            Dark stage
          </Chip>
        </div>
      </div>
      <NegotiationTheatre
        key={variant}
        negotiation={{
          ...LAB_NEGOTIATION,
          final_price: r.status === "settled" ? 320 : undefined,
          saved: r.status === "settled" ? 130 : undefined,
        }}
        moves={r.moves}
        activeSeq={r.activeSeq}
        speaking={r.speaking}
        level={r.level}
        rules={r.rules}
        status={r.status}
        theme={darkStage ? "dark" : undefined}
        onSettledAnimationDone={() => setDoneCount((n) => n + 1)}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ Ghost */
const DUMMY_SHOPS = [
  { id: "shop-harare-tailoring", name: "Harare Tailoring Co.", tag: "Suits · Harare", color: "#1E3A8A" },
  { id: "shop-mbare-fresh", name: "Mbare Fresh", tag: "Produce · Mbare", color: "#F97316" },
  { id: "shop-chiedza-crafts", name: "Chiedza Crafts", tag: "Homeware · Bulawayo", color: "#047857" },
];

const GHOST_DEMO: UiAction[] = [
  { action: "highlight", target: "shop-harare-tailoring", say: "Opening Harare Tailoring Co.…", ms: 1100 },
  { action: "click", target: "shop-harare-tailoring", ms: 400 },
  { action: "scroll_to", target: "product-ht-p01", say: "Found the navy slim-fit", ms: 500 },
  { action: "highlight", target: "product-ht-p01", ms: 1000 },
  { action: "show_compare", target: "compare-btn", say: "Comparing with two others", ms: 700 },
  { action: "scroll_to", target: "lab-checkout", say: "Heading to checkout…", ms: 600 },
  { action: "open_stage", target: "lab-checkout", say: "Opening the negotiation stage", ms: 900 },
];

function GhostLab() {
  const router = useRouter();
  const running = useGhostStatus((s) => s.running);
  const [selected, setSelected] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <GhostCursorLayer
        navigate={(p) => router.push(p)}
        onAction={(a) => setLog((l) => [`${a.action} → ${a.target}`, ...l].slice(0, 7))}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {DUMMY_SHOPS.map((s) => (
          <button
            key={s.id}
            type="button"
            data-agent-id={s.id}
            onClick={() => setSelected(s.id)}
            className={cn(
              "group flex flex-col overflow-hidden rounded-[var(--radius-card)] border bg-surface text-left shadow-card transition-colors",
              selected === s.id ? "border-fg" : "border-border",
            )}
          >
            <div className="studio relative aspect-[4/3]">
              <span
                className="font-display absolute bottom-3 left-4 text-[44px] leading-none"
                style={{ color: s.color }}
              >
                {s.name.split(" ")[0]}
              </span>
            </div>
            <div className="p-4">
              <p className="text-[15px] font-medium text-fg">{s.name}</p>
              <p className="text-[13px] text-muted">{s.tag}</p>
            </div>
          </button>
        ))}
        <div
          data-agent-id="product-ht-p01"
          className="flex items-center gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 sm:col-span-2"
        >
          <div className="studio grid size-20 place-items-center rounded-xl">
            <span className="font-display text-[28px] text-[#1E3A8A] dark:text-[#93A5E0]">N</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium text-fg">Navy Slim-Fit Two-Piece</p>
            <p className="text-[13px] text-muted">Harare Tailoring Co.</p>
          </div>
          <span className="tabular text-[17px] text-fg">450 AIT</span>
        </div>
        <Button variant="secondary" className="h-auto rounded-[var(--radius-card)]" data-agent-id="compare-btn">
          Compare
        </Button>
      </div>
      <div className="flex flex-col gap-4 rounded-[28px] border border-border bg-surface p-6">
        <Button
          variant="agent"
          disabled={running}
          onClick={() => ghost.run(GHOST_DEMO).then(() => setLog((l) => ["✓ run complete", ...l]))}
          data-agent-id="ghost-run"
        >
          <Sparkles /> {running ? "Agent is driving…" : "Run ghost demo"}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => ghost.cancel()}>
          Cancel
        </Button>
        <p className="text-[13px] leading-relaxed text-muted">
          Move your mouse while it runs: the human always wins (pauses 2 s). It also scrolls to an off-screen target at
          the bottom of this page.
        </p>
        <ul className="tabular flex flex-col gap-1 text-[12px] text-muted">
          {log.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Moments */
function FakeQR({ size = 150 }: { size?: number }) {
  const cells = useMemo(() => {
    const n = 25;
    const out: [number, number][] = [];
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const finder = (x: number, y: number) => {
      const inF = (fx: number, fy: number) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7;
      return inF(0, 0) || inF(n - 7, 0) || inF(0, n - 7);
    };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!finder(x, y) && rnd() > 0.52) out.push([x, y]);
    return out;
  }, []);
  const F = ({ x, y }: { x: number; y: number }) => (
    <g>
      <rect x={x + 0.5} y={y + 0.5} width={6} height={6} rx={1.4} fill="none" stroke="currentColor" strokeWidth={1} />
      <rect x={x + 2} y={y + 2} width={3} height={3} rx={0.8} fill="currentColor" />
    </g>
  );
  return (
    <svg viewBox="0 0 25 25" width={size} height={size} className="text-fg" aria-label="Handover QR">
      {cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x + 0.08} y={y + 0.08} width={0.84} height={0.84} rx={0.25} fill="currentColor" />
      ))}
      <F x={0} y={0} />
      <F x={18} y={0} />
      <F x={0} y={18} />
    </svg>
  );
}

function MomentsLab() {
  const [value, setValue] = useState(450);
  const [burst, setBurst] = useState(0);
  const [balance, setBalance] = useState(1250);
  const [flight, setFlight] = useState(0);
  const [locked, setLocked] = useState(false);
  const [sealed, setSealed] = useState(false);
  const [stream, setStream] = useState(0);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-6 rounded-[28px] border border-border bg-surface p-6 md:p-8">
        <p className="eyebrow">Odometer</p>
        <div className="flex items-baseline gap-3 text-fg">
          <span className="text-[72px] font-medium tracking-[-0.04em] md:text-[96px]">
            <Odometer value={value} />
          </span>
          <span className="tabular text-muted">AIT</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {[450, 410, 360, 330, 320].map((v) => (
            <Chip key={v} active={value === v} onClick={() => setValue(v)}>
              {v}
            </Chip>
          ))}
          <Chip onClick={() => setValue(Math.round(Math.random() * 12000))}>random</Chip>
        </div>
      </div>

      <div className="relative flex min-h-[300px] flex-col overflow-hidden rounded-[28px] border border-border bg-[var(--bg)] p-6 md:p-8">
        <p className="eyebrow">Burst</p>
        <div className="relative flex flex-1 items-center justify-center">
          <Burst trigger={burst} size={460} />
          <span className="font-display relative text-[72px] text-fg">Deal.</span>
        </div>
        <Button variant="agent" className="self-start" onClick={() => setBurst((b) => b + 1)}>
          <Sparkles /> Burst
        </Button>
      </div>

      <div className="flex flex-col gap-6 rounded-[28px] border border-border bg-surface p-6 md:p-8">
        <p className="eyebrow">Token flight · escrow lock</p>
        <div className="flex items-center justify-between gap-4">
          <div
            data-agent-id="lab-wallet"
            className="flex items-center gap-3 rounded-full border border-border px-4 py-2.5"
          >
            <Wallet className="size-4 text-muted" strokeWidth={1.75} />
            <span className="text-[20px] text-fg">
              <Odometer value={balance} />
            </span>
            <span className="tabular text-xs text-muted">AIT</span>
          </div>
          <div className="h-px flex-1 border-t border-dashed border-border" />
          <div
            data-agent-id="lab-escrow"
            className={cn(
              "grid size-14 place-items-center rounded-2xl border transition-all duration-300",
              locked ? "scale-105 border-[var(--success)] text-[var(--success)]" : "border-border text-muted",
            )}
          >
            {locked ? <Lock className="size-5" /> : <LockOpen className="size-5" />}
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="agent"
            disabled={locked}
            onClick={() => {
              setFlight((f) => f + 1);
              setBalance((b) => b - 320);
            }}
          >
            Lock 320 in escrow
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setLocked(false);
              setBalance(1250);
            }}
          >
            Reset
          </Button>
        </div>
        <TokenFlight from="lab-wallet" to="lab-escrow" amount={320} trigger={flight} onArrive={() => setLocked(true)} />
      </div>

      <div className="flex flex-col items-center gap-6 rounded-[28px] border border-border bg-surface p-6 md:p-8">
        <p className="eyebrow self-start">Handover seal</p>
        <div className="flex w-full items-center justify-around gap-4">
          <div data-agent-id="lab-seal">
            <SealCheck
              sealed={sealed}
              size={200}
              label="Handed over · 320 AIT released"
              onSealed={() => setStream((s) => s + 1)}
            >
              <FakeQR size={150} />
            </SealCheck>
          </div>
          <div data-agent-id="lab-shop-avatar" className="hidden flex-col items-center gap-2 sm:flex">
            <AgentOrb size={56} hue="#1E3A8A" />
            <span className="text-[12px] text-muted">Tendai</span>
          </div>
        </div>
        <TokenFlight
          from="lab-seal"
          to="lab-shop-avatar"
          amount={320}
          trigger={stream}
          palette={["#BBF7D0", "#4ADE80", "#15803D"]}
        />
        <div className="mt-6 flex gap-2 self-start">
          <Button variant="agent" disabled={sealed} onClick={() => setSealed(true)}>
            <ScanLine /> Scan
          </Button>
          <Button variant="ghost" onClick={() => setSealed(false)}>
            Reset
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-[28px] border border-border bg-surface p-6 md:col-span-2 md:p-8">
        <div>
          <p className="eyebrow mb-1">CountUp</p>
          <p className="text-[28px] font-medium text-[var(--success)]">
            You saved <CountUp value={130} start={burst > 0} />
          </p>
        </div>
        <span className="text-[13px] text-muted">(starts with the burst)</span>
      </div>
    </div>
  );
}

export function LabClient() {
  return (
    <div className="mx-auto max-w-[1440px] px-5 pb-40 md:px-8">
      <header className="pb-12 pt-12 md:pb-16 md:pt-20">
        <p className="eyebrow mb-4">musika AI · Lab</p>
        <h1 className="font-display text-[56px] text-fg md:text-[96px]">
          Living <em className="text-glow pr-2">visuals.</em>
        </h1>
        <p className="mt-6 max-w-[560px] text-[17px] leading-relaxed text-muted">
          The AI is the only thing that glows. A playground and visual QA surface for the orb, the negotiation theatre,
          the ghost cursor and the small moments.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <ThemeToggle size="lg" />
          <nav className="flex flex-wrap gap-2 text-sm">
            {["orb", "theatre", "ghost", "moments"].map((s) => (
              <a
                key={s}
                href={`#${s}`}
                className="rounded-full border border-border px-3 py-1.5 text-muted hover:text-fg"
              >
                {s}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <Section
        id="orb"
        eyebrow="3.1"
        title="The Orb"
        note="One WebGL quad: noise-displaced silhouette, liquid light inside glass, fresnel rim, faked bloom. Audio-reactive with α≈0.2 smoothing; CSS fallback."
      >
        <OrbLab />
      </Section>
      <Section
        id="theatre"
        eyebrow="3.2"
        title="Negotiation Theatre"
        note="Pure and data-driven from negotiation.move events. Price Thread tightens as the gap closes; pulses run speaker → listener."
      >
        <TheatreLab />
      </Section>
      <Section
        id="ghost"
        eyebrow="3.3"
        title="Ghost cursor"
        note="ghost.run(ui.action[]): glide, glow ring, click ripple, narration. Targets are data-agent-id elements."
      >
        <GhostLab />
      </Section>
      <Section id="moments" eyebrow="3.4" title="Moments">
        <MomentsLab />
      </Section>

      <div className="mt-24 flex justify-center">
        <Button variant="primary" size="lg" data-agent-id="lab-checkout">
          Checkout (off-screen ghost target)
        </Button>
      </div>
    </div>
  );
}
