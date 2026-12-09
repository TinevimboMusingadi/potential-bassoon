"use client";
import { AnimatePresence, motion } from "framer-motion";
import { AudioLines, Keyboard, MessageSquare, Radio, Signal, SignalLow, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useNet } from "@/net/network";
import { useSettings, type LowDataMode } from "@/stores/settings";
import { stopLive, useLive } from "@/voice/gemini-live";
import { useVoice } from "@/voice/store";

const TIER_LABEL = { A: "Live", B: "Voice", C: "Text" } as const;

/** Which voice tier is active (PLAN §6). */
export function TierChip({ className }: { className?: string }) {
  const tier = useVoice((s) => s.tier);
  const reason = useVoice((s) => s.tierReason);
  const Icon = tier === "A" ? Radio : tier === "B" ? AudioLines : Keyboard;
  return (
    <span
      title={reason}
      aria-label={`Voice tier ${tier}: ${reason}`}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 text-[11px] font-medium text-fg",
        className,
      )}
    >
      <Icon className="size-3.5" strokeWidth={2} />
      {TIER_LABEL[tier]}
      <span className="tabular text-muted">{tier}</span>
    </span>
  );
}

const MODES: { value: LowDataMode; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

/** "📶 Low data" badge with the auto / on / off control. */
export function NetBadge({ className }: { className?: string }) {
  const effective = useNet((s) => s.effective);
  const rtt = useNet((s) => s.rtt);
  const type = useNet((s) => s.effectiveType);
  const mode = useSettings((s) => s.lowDataMode);
  const setMode = useSettings((s) => s.setLowDataMode);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  const Icon = effective === "offline" ? WifiOff : effective === "low" ? SignalLow : Signal;
  const label = effective === "offline" ? "Offline" : effective === "low" ? "Low data" : "Data";
  return (
    <div ref={ref} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-agent-id="net-badge"
        className={cn(
          "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors",
          effective === "normal"
            ? "border-border bg-surface text-muted hover:text-fg"
            : effective === "low"
              ? "border-[color-mix(in_oklab,var(--glow-a)_45%,var(--border))] bg-[color-mix(in_oklab,var(--glow-a)_10%,var(--surface))] text-fg"
              : "border-[color-mix(in_oklab,var(--danger)_40%,var(--border))] bg-[color-mix(in_oklab,var(--danger)_8%,var(--surface))] text-fg",
        )}
      >
        <Icon className="size-3.5" strokeWidth={2} />
        {label}
        {mode !== "auto" && <span className="text-muted">· {mode === "on" ? "on" : "off"}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Low-data mode"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="glass absolute left-0 top-9 z-50 md:left-auto md:right-0 w-64 rounded-2xl border border-border p-3 shadow-pop"
          >
            <p className="text-[13px] font-medium text-fg">Low-data mode</p>
            <p className="mt-0.5 text-[12px] leading-snug text-muted">
              Text replies read by your phone&rsquo;s own voice, small photos, calmer motion.
            </p>
            <div role="radiogroup" aria-label="Low-data mode" className="mt-3 grid grid-cols-3 gap-1 rounded-full bg-surface-2 p-1">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={mode === m.value}
                  onClick={() => setMode(m.value)}
                  data-agent-id={`low-data-${m.value}`}
                  className={cn(
                    "h-7 rounded-full text-[12px] font-medium transition-colors",
                    mode === m.value ? "bg-surface text-fg shadow-card" : "text-muted hover:text-fg",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="tabular mt-3 text-[11px] text-muted">
              {type ? `${type.toUpperCase()} · ` : ""}
              {rtt != null ? `${rtt} ms` : "measuring…"}
              {mode === "auto" && ` · detected ${effective}`}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Chat ⇄ voice segmented toggle. */
export function ModeToggle({ className }: { className?: string }) {
  const mode = useVoice((s) => s.uiMode);
  const setMode = useVoice((s) => s.setUiMode);
  return (
    <div role="radiogroup" aria-label="Conversation mode" className={cn("relative grid grid-cols-2 rounded-full bg-surface-2 p-1", className)}>
      {(["chat", "voice"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          onClick={() => setMode(m)}
          data-agent-id={`mode-${m}`}
          className={cn(
            "relative z-10 flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors",
            mode === m ? "text-fg" : "text-muted hover:text-fg",
          )}
        >
          {mode === m && (
            <motion.span
              layoutId="mode-pill"
              className="absolute inset-0 -z-10 rounded-full bg-surface shadow-card"
              transition={{ type: "spring", stiffness: 500, damping: 40 }}
            />
          )}
          {m === "chat" ? <MessageSquare className="size-3.5" /> : <AudioLines className="size-3.5" />}
          {m === "chat" ? "Chat" : "Voice"}
        </button>
      ))}
    </div>
  );
}

/** "● Live" while a Gemini Live session runs (any mode); tap to end it. */
export function LiveChip({ className }: { className?: string }) {
  const status = useLive((s) => s.status);
  if (status !== "live" && status !== "connecting") return null;
  return (
    <button
      type="button"
      onClick={() => void stopLive()}
      aria-label="End live voice"
      data-agent-id="live-chip"
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border border-transparent px-2.5 text-[11px] font-medium text-accent-fg [background:linear-gradient(var(--accent),var(--accent))_padding-box,var(--musika-glow)_border-box]",
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full bg-[var(--glow-a)]", status === "live" && "animate-pulse")} />
      {status === "connecting" ? "Connecting…" : "Live · End"}
    </button>
  );
}
