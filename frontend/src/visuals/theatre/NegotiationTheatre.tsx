"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Lock, LockOpen, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { GLOW, type Palette, YOU, paletteFromHue } from "../color";
import { useElementSize, useLiteVisuals } from "../env";
import { Orb } from "../Orb";
import { AgentOrb } from "../orb/AgentOrb";
import type { OrbState } from "../orb/states";
import { Burst } from "../moments/Burst";
import { CountUp, Odometer } from "../moments/Odometer";
import { GapMeter } from "./GapMeter";
import { TypedCaption } from "./TypedCaption";
import type { NegotiationActor, NegotiationInfo, NegotiationMove, TheatreStatus } from "./types";

export type NegotiationTheatreProps = {
  negotiation: NegotiationInfo;
  /** `negotiation.move` data, any order. */
  moves: NegotiationMove[];
  /** The move being performed now (default: the latest). Moves after it are hidden. */
  activeSeq?: number | null;
  /** Who is talking right now (audio-synced). Default: whoever's caption is still typing. */
  speaking?: NegotiationActor | null;
  /** Audio amplitude of the current speaker, 0–1 (number or ref). */
  level?: number | { current: number };
  /** Human interrupt instructions (`negotiation.human`), shown as rule chips. */
  rules?: string[];
  status?: TheatreStatus;
  onSettledAnimationDone?: () => void;
  /** Labels */
  buyerLabel?: string;
  /** Force the stage theme (e.g. "dark" on the projector). Default: inherit. */
  theme?: "light" | "dark";
  /** Fixed height in px (default: derived from the width; 700 in the vertical layout). */
  height?: number;
  className?: string;
};

type Phase = "live" | "merging" | "deal" | "walking" | "walked";

const MOVE_LABEL: Record<NegotiationMove["move"], string> = {
  OPEN: "Opens",
  ASK: "Asks",
  OFFER: "Offers",
  COUNTER: "Counters",
  ACCEPT: "Accepts",
  WALK: "Walks",
  ASK_HUMAN: "Checks with you",
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Negotiation Theatre (§3.2): two agent orbs, the glowing Price Thread, the Gap Meter, captions,
 * human rule chips, and the settle / walk-away finales. Pure and data-driven: feed it events.md shapes.
 */
export function NegotiationTheatre({
  negotiation,
  moves,
  activeSeq,
  speaking,
  level,
  rules = [],
  status = "live",
  onSettledAnimationDone,
  buyerLabel = "Your agent",
  theme,
  height,
  className,
}: NegotiationTheatreProps) {
  const lite = useLiteVisuals();
  const [stageRef, { width: W }] = useElementSize<HTMLDivElement>();
  const { product, shop } = negotiation;

  // ---------- derived negotiation state ----------
  const sorted = useMemo(() => [...moves].sort((a, b) => a.seq - b.seq), [moves]);
  const upto = activeSeq ?? sorted.at(-1)?.seq ?? 0;
  const visible = sorted.filter((m) => m.seq <= upto);
  const active = visible.at(-1) ?? null;
  const lastOf = (actor: NegotiationActor, withAmount = true) =>
    [...visible].reverse().find((m) => m.actor === actor && (!withAmount || m.amount != null)) ?? null;
  const buyerMove = lastOf("buyer");
  const sellerMove = lastOf("seller");
  const offer = buyerMove?.amount ?? null;
  const ask = sellerMove?.amount ?? product.price;
  const priced = [...visible].reverse().find((m) => m.amount != null) ?? null;
  const current = priced?.amount ?? product.price;
  const firstOffer =
    sorted.find((m) => m.actor === "buyer" && m.amount != null)?.amount ?? Math.round(product.price * 0.6);
  const initialGap = Math.max(1, product.price - firstOffer);
  const accepted = active?.move === "ACCEPT" || status === "settled";
  const gap = offer == null ? initialGap : Math.max(0, ask - offer);
  const tension = accepted ? 1 : clamp(1 - gap / initialGap, 0, 1);
  const floor = Math.floor((Math.min(firstOffer, offer ?? firstOffer) * 0.85) / 10) * 10;
  const finalPrice = negotiation.final_price ?? (accepted ? current : null);
  const saved = negotiation.saved ?? (finalPrice != null ? product.price - finalPrice : 0);

  // who's talking: explicit prop, else whoever's caption is typing
  const [typingSeq, setTypingSeq] = useState<number | null>(null);
  useEffect(() => setTypingSeq(active?.seq ?? null), [active?.seq]);
  const talker: NegotiationActor | null =
    speaking !== undefined ? speaking : typingSeq != null && typingSeq === active?.seq ? active.actor : null;

  // ---------- palettes ----------
  const shopPal = useMemo<Palette>(() => paletteFromHue(shop.theme_color), [shop.theme_color]);
  const buyerColor = YOU[1];
  const sellerColor = shopPal[1];

  // ---------- finale choreography ----------
  const [phase, setPhase] = useState<Phase>("live");
  const [lockShut, setLockShut] = useState(false);
  const [burst, setBurst] = useState(0);
  const doneRef = useRef(onSettledAnimationDone);
  doneRef.current = onSettledAnimationDone;
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) => timers.push(setTimeout(f, lite ? Math.min(ms, 60) : ms));
    if (status === "live") {
      setPhase("live");
      setLockShut(false);
    } else if (status === "settled") {
      setPhase("merging");
      at(950, () => {
        setBurst((b) => b + 1);
        setPhase("deal");
      });
      at(2300, () => setLockShut(true));
      at(3200, () => doneRef.current?.());
    } else if (status === "walked") {
      setPhase("walking");
      at(900, () => setPhase("walked"));
      at(2400, () => doneRef.current?.());
    }
    return () => timers.forEach(clearTimeout);
  }, [status, lite]);

  // ---------- geometry ----------
  const width = W || 1200;
  const vertical = width < 640;
  const H = height ?? (vertical ? 700 : clamp(width * 0.46, 500, 620));
  const orb = vertical ? 92 : clamp(width * 0.125, 112, 196);
  const buyerP = vertical ? { x: 64, y: H - 200 } : { x: width * 0.17, y: H * 0.46 };
  const sellerP = vertical ? { x: 64, y: 168 } : { x: width * 0.83, y: H * 0.46 };
  const mergeP = vertical ? { x: width / 2, y: 210 } : { x: width / 2, y: H * 0.3 };
  const merging = phase === "merging" || phase === "deal";
  const walking = phase === "walking" || phase === "walked";
  const drift = vertical ? 40 : width * 0.05;

  const pos = (who: NegotiationActor) => {
    const base = who === "buyer" ? buyerP : sellerP;
    if (merging) return mergeP;
    if (walking) {
      if (vertical) return { x: base.x, y: base.y + (who === "buyer" ? drift : -drift) };
      return { x: base.x + (who === "buyer" ? -drift : drift), y: base.y };
    }
    return base;
  };

  // thread: from orb edge to orb edge, sagging when the gap is wide
  const dx = sellerP.x - buyerP.x;
  const dy = sellerP.y - buyerP.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const inset = orb * 0.56;
  const A = { x: buyerP.x + ux * inset, y: buyerP.y + uy * inset };
  const B = { x: sellerP.x - ux * inset, y: sellerP.y - uy * inset };
  const sag = (1 - tension) * (vertical ? 34 : 52) + 4;
  // perpendicular: downwards (horizontal) / to the right (vertical)
  const nx = vertical ? 1 : 0;
  const ny = vertical ? 0 : 1;
  const C = { x: (A.x + B.x) / 2 + nx * sag, y: (A.y + B.y) / 2 + ny * sag };
  const M = { x: (A.x + 2 * C.x + B.x) / 4, y: (A.y + 2 * C.y + B.y) / 4 }; // curve midpoint
  const pathAB = `M ${A.x} ${A.y} Q ${C.x} ${C.y} ${B.x} ${B.y}`;
  const pathBA = `M ${B.x} ${B.y} Q ${C.x} ${C.y} ${A.x} ${A.y}`;
  const halfA = `M ${A.x} ${A.y} Q ${(A.x + C.x) / 2} ${(A.y + C.y) / 2} ${M.x} ${M.y}`;
  const halfB = `M ${B.x} ${B.y} Q ${(B.x + C.x) / 2} ${(B.y + C.y) / 2} ${M.x} ${M.y}`;

  const orbState = (who: NegotiationActor): OrbState => {
    if (phase === "deal" && who === "buyer") return "success";
    if (walking) return "error";
    if (talker === who) return "speaking";
    if (status === "live" && active && talker == null && active.actor !== who && active.move !== "ACCEPT")
      return "thinking";
    if (active?.move === "ASK_HUMAN" && who === "buyer") return "thinking";
    return "idle";
  };

  // latest caption per actor (the active one types, the other one rests dimmed)
  const lastLine = (who: NegotiationActor) => lastOf(who, false);
  const priceLabel = accepted
    ? "Agreed"
    : !priced
      ? "List price"
      : priced.actor === "buyer"
        ? "Your agent offers"
        : `${shop.agent_name} asks`;
  const priceColor = accepted
    ? "var(--success)"
    : priced?.actor === "buyer"
      ? buyerColor
      : priced
        ? sellerColor
        : "var(--text-muted)";
  const round = visible.filter((m) => m.actor === "buyer" && m.move === "OFFER").length;
  const priceSize = vertical ? 54 : clamp(width * 0.058, 56, 96);

  const sellerLabel = `${shop.agent_name} · ${shop.name}`;
  const ease = [0.65, 0, 0.35, 1] as const;
  const moveT = lite ? { duration: 0 } : { duration: merging ? 0.95 : 1.1, ease };

  return (
    <div
      ref={stageRef}
      className={cn(
        theme,
        "relative isolate w-full overflow-hidden rounded-[28px] border border-border bg-[var(--bg)] text-[var(--text)]",
        className,
      )}
      style={{ height: H }}
      role="region"
      aria-label={`Negotiation for ${product.title}`}
    >
      {/* ambient stage */}
      <div
        className="stage-mesh"
        style={{ ["--mesh-a" as string]: buyerColor, ["--mesh-b" as string]: sellerColor } as React.CSSProperties}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 90% at 50% 40%, transparent 55%, color-mix(in oklab, var(--bg) 70%, transparent))",
        }}
      />

      {/* header */}
      <div className="absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-4 p-5 md:p-7">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-2">
            {status === "live" ? (
              <>
                <span className="relative flex size-2">
                  <span className="absolute inset-0 animate-ping rounded-full bg-[var(--danger)] opacity-60" />
                  <span className="relative size-2 rounded-full bg-[var(--danger)]" />
                </span>
                Live negotiation
              </>
            ) : status === "settled" ? (
              <span className="text-[var(--success)]">Settled</span>
            ) : (
              <span>Ended</span>
            )}
            {round > 0 && status === "live" && (
              <span className="tabular normal-case tracking-normal">· round {round}</span>
            )}
          </p>
          <h3 className={cn("font-display mt-1.5 truncate text-fg", vertical ? "text-[24px]" : "text-[30px]")}>
            {product.title}
          </h3>
          <p className="tabular mt-0.5 text-[13px] text-muted">
            List {product.price} AIT{negotiation.max_budget ? ` · your max ${negotiation.max_budget}` : ""}
          </p>
        </div>
      </div>

      {/* rule chips (human interrupt) */}
      <div
        className={cn(
          "absolute z-20 flex flex-wrap items-center gap-2",
          vertical ? "inset-x-4 bottom-4 justify-start" : "left-1/2 -translate-x-1/2 justify-center",
        )}
        style={vertical ? undefined : { width: width * 0.46, top: A.y - priceSize - 104 }}
      >
        <AnimatePresence>
          {!merging &&
            !walking &&
            rules.map((r, i) => (
              <motion.span
                key={r}
                className="ai-ring inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium text-fg shadow-pop"
                initial={{ y: -36, opacity: 0, rotate: -3 }}
                animate={{ y: 0, opacity: 1, rotate: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ type: "spring", stiffness: 380, damping: 22, delay: 0.25 + i * 0.05 }}
              >
                <motion.span
                  initial={{ y: -40, scale: 0.4 }}
                  animate={{ y: 0, scale: 1 }}
                  transition={{ type: "spring", stiffness: 300, damping: 15, delay: 0.1 + i * 0.05 }}
                  className="flex"
                  title="You"
                >
                  <Orb size={16} />
                </motion.span>
                <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">You</span>
                {r}
              </motion.span>
            ))}
        </AnimatePresence>
      </div>

      {/* the Price Thread */}
      <svg className="pointer-events-none absolute inset-0 z-0" width={width} height={H} aria-hidden>
        <defs>
          <linearGradient id="thread-g" gradientUnits="userSpaceOnUse" x1={A.x} y1={A.y} x2={B.x} y2={B.y}>
            <stop offset="0" stopColor={buyerColor} />
            <stop offset="0.5" stopColor={accepted ? "#FFFFFF" : GLOW[1]} stopOpacity={accepted ? 1 : 0.9} />
            <stop offset="1" stopColor={sellerColor} />
          </linearGradient>
          <filter id="thread-blur" x="-20%" y="-200%" width="140%" height="500%">
            <feGaussianBlur stdDeviation={6} />
          </filter>
        </defs>
        <AnimatePresence>
          {!merging && !walking && (
            <motion.g
              key="thread"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.4 } }}
            >
              <motion.path
                d={pathAB}
                fill="none"
                stroke="url(#thread-g)"
                filter="url(#thread-blur)"
                animate={{ d: pathAB, strokeWidth: 8 + tension * 6, opacity: 0.25 + tension * 0.5 }}
                transition={{ type: "spring", stiffness: 90, damping: 16 }}
              />
              <motion.path
                d={pathAB}
                fill="none"
                stroke="url(#thread-g)"
                strokeLinecap="round"
                animate={{ d: pathAB, strokeWidth: 3.2 - tension * 1.6, opacity: 0.65 + tension * 0.35 }}
                transition={{ type: "spring", stiffness: 90, damping: 16 }}
              />
              <motion.path
                d={pathAB}
                fill="none"
                stroke="white"
                strokeLinecap="round"
                strokeDasharray="1 15"
                className="thread-flow"
                animate={{ d: pathAB, opacity: 0.25 + tension * 0.45 }}
                strokeWidth={1.6}
                transition={{ type: "spring", stiffness: 90, damping: 16 }}
              />
            </motion.g>
          )}
        </AnimatePresence>
        {walking && (
          <g>
            {[
              { d: halfA, c: buyerColor },
              { d: halfB, c: sellerColor },
            ].map((h, i) => (
              <motion.path
                key={i}
                d={h.d}
                fill="none"
                stroke={h.c}
                strokeWidth={2.4}
                strokeLinecap="round"
                initial={{ pathLength: 1, opacity: 1 }}
                animate={{ pathLength: 0, opacity: 0.2 }}
                transition={{ duration: lite ? 0 : 0.8, ease: [0.3, 1.4, 0.5, 1] }}
              />
            ))}
            <motion.circle
              cx={M.x}
              cy={M.y}
              r={18}
              fill="none"
              stroke="white"
              strokeWidth={1.5}
              initial={{ scale: 0.2, opacity: 1 }}
              animate={{ scale: 2.4, opacity: 0 }}
              transition={{ duration: 0.7 }}
            />
          </g>
        )}
      </svg>

      {/* travelling pulse: speaker → listener on each move */}
      {!lite && !merging && !walking && active && (
        <Pulse
          key={active.seq}
          path={active.actor === "buyer" ? pathAB : pathBA}
          color={active.actor === "buyer" ? buyerColor : sellerColor}
        />
      )}

      {/* price on the thread */}
      <AnimatePresence>
        {!merging && !walking && (
          <motion.div
            key="price"
            className={cn("absolute z-10 flex flex-col", vertical ? "items-start" : "items-center")}
            style={
              vertical
                ? { left: 132, top: (buyerP.y + sellerP.y) / 2 - 92, width: width - 148 }
                : { left: 0, width, top: A.y - priceSize - 50 }
            }
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.35 } }}
          >
            <span className="eyebrow flex items-center gap-1.5" style={{ color: priceColor }}>
              <span className="size-1.5 rounded-full" style={{ background: priceColor }} />
              {priceLabel}
            </span>
            <span className="mt-2 flex items-baseline gap-2 text-fg">
              <span style={{ fontSize: priceSize, lineHeight: 1 }}>
                <Odometer value={current} className="font-medium tracking-[-0.04em]" aria-label={`${current} AIT`} />
              </span>
              <span className="tabular text-[15px] text-muted">AIT</span>
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* gap meter */}
      <AnimatePresence>
        {!merging && !walking && (
          <motion.div
            key="gap"
            className="absolute z-10"
            style={
              vertical
                ? { left: 132, top: (buyerP.y + sellerP.y) / 2 + 20, width: width - 152 }
                : {
                    left: width / 2 - clamp(width * 0.17, 200, 300),
                    top: A.y + 64,
                    width: clamp(width * 0.34, 400, 600),
                  }
            }
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.3 } }}
          >
            <GapMeter
              offer={offer}
              ask={ask}
              list={product.price}
              floor={floor}
              maxBudget={negotiation.max_budget}
              buyerColor={buyerColor}
              sellerColor={sellerColor}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* orbs */}
      {(["buyer", "seller"] as const).map((who) => {
        const p = pos(who);
        const st = orbState(who);
        const isBuyer = who === "buyer";
        const big = merging && isBuyer ? 1.3 : merging ? 0.5 : talker === who ? 1.08 : 1;
        return (
          <motion.div
            key={who}
            className="absolute left-0 top-0 z-10"
            initial={false}
            animate={{
              x: p.x - orb / 2,
              y: p.y - orb / 2,
              scale: big,
              opacity: merging && !isBuyer ? 0 : walking ? 0.6 : 1,
            }}
            transition={{
              x: moveT,
              y: moveT,
              scale: lite ? { duration: 0 } : { type: "spring", stiffness: 140, damping: 16 },
              opacity: { duration: lite ? 0 : merging ? 1.0 : 0.6, ease: "easeIn" },
            }}
            style={{ width: orb, height: orb }}
          >
            <AgentOrb
              size={orb}
              state={st}
              level={talker === who ? level : 0}
              palette={isBuyer ? (phase === "deal" ? GLOW : YOU) : shopPal}
              theme={theme}
              aria-label={isBuyer ? buyerLabel : sellerLabel}
            />
          </motion.div>
        );
      })}

      {/* labels + captions */}
      <AnimatePresence>
        {!merging &&
          (["buyer", "seller"] as const).map((who) => {
            const isBuyer = who === "buyer";
            const p = isBuyer ? buyerP : sellerP;
            const line = lastLine(who);
            const isActive = active?.actor === who;
            const style: React.CSSProperties = vertical
              ? { left: 132, top: p.y - orb / 2 - 6, width: width - 148 }
              : {
                  top: p.y + orb / 2 + 26,
                  width: clamp(width * 0.27, 240, 400),
                  ...(isBuyer
                    ? { left: Math.max(20, p.x - orb / 1.2) }
                    : { right: Math.max(20, width - p.x - orb / 1.2) }),
                };
            return (
              <motion.div
                key={who}
                className={cn("absolute z-10 flex flex-col gap-2", !vertical && !isBuyer && "items-end text-right")}
                style={style}
                initial={{ opacity: 0 }}
                animate={{ opacity: walking ? 0.45 : 1 }}
                exit={{ opacity: 0, transition: { duration: 0.3 } }}
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-fg">
                  {!vertical && !isBuyer ? null : (
                    <span className="size-2 rounded-full" style={{ background: isBuyer ? buyerColor : sellerColor }} />
                  )}
                  {isBuyer ? (
                    buyerLabel
                  ) : (
                    <>
                      {shop.agent_name}
                      <span className="font-normal text-muted">· {shop.name}</span>
                    </>
                  )}
                  {!vertical && !isBuyer && (
                    <span className="size-2 rounded-full" style={{ background: sellerColor }} />
                  )}
                </span>
                <AnimatePresence mode="popLayout">
                  {line && (
                    <motion.div
                      key={line.seq}
                      layout
                      className={cn(
                        "glass max-w-full rounded-[18px] border px-4 py-3 text-left transition-opacity duration-500",
                        vertical ? "text-[14px] leading-snug" : "text-[15.5px] leading-[1.45]",
                        isActive ? "opacity-100" : "opacity-55",
                      )}
                      style={{
                        borderColor: isActive
                          ? `color-mix(in oklab, ${isBuyer ? buyerColor : sellerColor} 45%, var(--border))`
                          : "var(--border)",
                      }}
                      initial={{ opacity: 0, y: 10, scale: 0.98 }}
                      animate={{ opacity: isActive ? 1 : 0.55, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, transition: { duration: 0.2 } }}
                      transition={{ type: "spring", stiffness: 400, damping: 34 }}
                    >
                      <span
                        className="tabular mb-1.5 inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em]"
                        style={{ color: isBuyer ? buyerColor : sellerColor }}
                      >
                        {MOVE_LABEL[line.move]}
                        {line.amount != null && <span className="text-fg">{line.amount}</span>}
                      </span>
                      <span className="block text-fg">
                        <TypedCaption
                          text={line.text}
                          instant={lite || line.seq !== active?.seq}
                          onDone={() => setTypingSeq((s) => (s === line.seq ? null : s))}
                        />
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
      </AnimatePresence>

      {/* settle finale */}
      <div className="pointer-events-none absolute z-20" style={{ left: mergeP.x, top: mergeP.y, width: 0, height: 0 }}>
        <Burst trigger={lite ? 0 : burst} size={vertical ? 420 : clamp(width * 0.5, 480, 820)} />
      </div>
      <AnimatePresence>
        {phase === "deal" && finalPrice != null && (
          <motion.div
            key="deal"
            className="absolute inset-x-0 z-20 flex flex-col items-center text-center"
            style={{ top: mergeP.y + orb * (vertical ? 0.85 : 0.8) }}
            initial={{ opacity: 0, y: 14, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: lite ? 0 : 0.15 }}
          >
            <span className={cn("font-display text-fg", vertical ? "text-[64px]" : "text-[104px]")}>Deal.</span>
            <span className="tabular mt-1 text-fg" style={{ fontSize: vertical ? 26 : 34 }}>
              {finalPrice} <span className="text-muted">AIT</span>
            </span>
            {saved > 0 && (
              <motion.span
                className="mt-3 text-[17px] font-medium text-[var(--success)]"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: lite ? 0 : 0.5 }}
              >
                You saved <CountUp value={saved} start duration={1200} />
              </motion.span>
            )}
            <motion.span
              className="mt-5 inline-flex items-center gap-2 rounded-full border border-border bg-[var(--surface)] px-3.5 py-1.5 text-[13px] text-muted"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: lite ? 0 : 0.9 }}
            >
              <motion.span
                key={lockShut ? "shut" : "open"}
                initial={{ scale: lockShut ? 1.5 : 1, rotate: lockShut ? -12 : 0 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 600, damping: 14 }}
                className={cn("grid place-items-center", lockShut ? "text-[var(--success)]" : "text-muted")}
              >
                {lockShut ? (
                  <Lock className="size-3.5" strokeWidth={2.2} />
                ) : (
                  <LockOpen className="size-3.5" strokeWidth={2} />
                )}
              </motion.span>
              {lockShut ? "Held in escrow · pay on handover" : "Locking escrow…"}
            </motion.span>
          </motion.div>
        )}
        {phase === "walked" && (
          <motion.div
            key="walked"
            className="absolute inset-x-0 z-20 flex flex-col items-center px-6 text-center"
            style={{ top: vertical ? (buyerP.y + sellerP.y) / 2 - 60 : H * 0.36 }}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          >
            <span className={cn("font-display text-fg", vertical ? "text-[48px]" : "text-[72px]")}>No deal.</span>
            <span className="mt-2 text-[15px] text-muted">Over your budget.</span>
            <span className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-[var(--surface)] px-3.5 py-1.5 text-[13px] text-fg">
              <ShieldCheck className="size-4 text-[var(--success)]" strokeWidth={2} /> Tokens safe
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** A comet that runs along the thread from the speaker to the listener. */
function Pulse({ path, color }: { path: string; color: string }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-[5]">
      {[0, 1, 2, 3].map((i) => (
        <motion.span
          key={i}
          className="absolute left-0 top-0 rounded-full"
          style={{
            offsetPath: `path("${path}")`,
            offsetRotate: "0deg",
            width: 12 - i * 2.4,
            height: 12 - i * 2.4,
            marginLeft: 0,
            background: i === 0 ? "#fff" : color,
            boxShadow: i === 0 ? `0 0 18px 6px ${color}, 0 0 4px 1px #fff` : `0 0 10px 2px ${color}`,
            opacity: 1 - i * 0.22,
          }}
          initial={{ offsetDistance: "0%", opacity: 0 }}
          animate={{ offsetDistance: "100%", opacity: [0, 1 - i * 0.22, 1 - i * 0.22, 0] }}
          transition={{ duration: 0.95, delay: i * 0.045, ease: [0.5, 0, 0.2, 1] }}
        />
      ))}
    </div>
  );
}
