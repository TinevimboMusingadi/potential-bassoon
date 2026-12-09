"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Keyboard, LoaderCircle, Mic, Radio, Square, Volume2, VolumeX } from "lucide-react";
import { useCallback } from "react";
import { cn } from "@/lib/utils";
import { useNet } from "@/net/network";
import { sendUserText, stopEverything, useAgentBusy } from "@/realtime/actions";
import { selectActiveNegotiation, selectPendingApproval, useRealtime } from "@/realtime/store";
import { useSettings } from "@/stores/settings";
import { usePushToTalk } from "@/voice/pushToTalk";
import { useVoice } from "@/voice/store";
import { AgentOrb } from "./AgentOrb";
import { ApprovalCard } from "./cards";
import { OfferCard } from "./OfferCard";
import { QuickReplies } from "./QuickReplies";
import { ORB_LABEL, useAgentOrb } from "./useAgentOrb";
import { useLiveToggle } from "./useLiveToggle";

/** Voice captions are spoken words, not documents: drop markdown and keep the first couple of sentences. */
function speakable(raw: string, max = 200): string {
  // A list reply: say its opening line and point at the panel, which shows the full list.
  const isList = /(^|\n|\s)[-*•]\s+\*\*|\n\s*([-*•]|\d+\.)\s/.test(raw);
  const lead = raw.split(/\*\*|\n\s*([-*•]|\d+\.)\s/)[0].trim().replace(/[:\s—–-]+$/, "");
  if (isList && lead.length >= 25) {
    return `${lead}${/[.!?]$/.test(lead) ? "" : "."} The picks are on screen.`;
  }
  const t = raw
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\s*[-–]\s+(?=\S)/g, (m) => (m.includes("–") ? " – " : ", "))
    .replace(/[\u2705\u2B50\u2728\u{1F300}-\u{1FAFF}]/gu, "")
    .replace(/:\s*,/g, ":")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), cut.lastIndexOf(": "));
  return (end > 60 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")) + " …";
}

function Captions() {
  const listening = useVoice((s) => s.listening);
  const interim = useVoice((s) => s.interim);
  const speaking = useVoice((s) => s.speaking);
  const notice = useVoice((s) => s.notice);
  const tier = useVoice((s) => s.tier);
  const lastAgent = useRealtime((s) => {
    for (let i = s.thread.length - 1; i >= 0; i--) {
      const t = s.thread[i];
      if (t.kind === "message" && s.messages[t.ref]?.role === "customer_agent") return s.messages[t.ref];
    }
    return undefined;
  });

  let who = "";
  let text = "";
  let tone: "you" | "agent" | "hint" = "hint";
  if (listening && (interim || tier !== "A" || !lastAgent)) {
    who = "You";
    text = interim || "Listening…";
    tone = "you";
  } else if (speaking) {
    who = speaking.speaker.name;
    text = speakable(speaking.text, 240);
    tone = "agent";
  } else if (notice) {
    text = notice;
  } else if (lastAgent) {
    who = "Your agent";
    text = speakable(lastAgent.text);
    tone = "agent";
  } else {
    text = tier === "A" ? "Tap the button and just talk." : "Hold the button and tell me what you need.";
  }

  return (
    <div className="no-scrollbar flex max-h-[30vh] min-h-[72px] w-full max-w-[560px] flex-col items-center overflow-y-auto text-center" aria-live="polite" aria-atomic="true">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${who}|${tone}|${tone === "you" ? "" : text}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="flex flex-col items-center gap-1.5"
        >
          {who && <p className="eyebrow">{who}</p>}
          <p
            className={cn(
              "text-balance leading-snug",
              tone === "you" ? "text-[22px] font-medium text-fg md:text-[26px]" : tone === "agent" ? "text-[19px] text-fg md:text-[22px]" : "text-[16px] text-muted",
            )}
          >
            {text}
          </p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** Full-screen voice mode: the Orb, live captions, the latest card and a big hold-to-talk button. */
export function VoiceStage() {
  const { state, level, hue } = useAgentOrb();
  const listening = useVoice((s) => s.listening);
  const muted = useVoice((s) => s.muted);
  const tier = useVoice((s) => s.tier);
  const set = useVoice((s) => s.set);
  const setMode = useVoice((s) => s.setUiMode);
  const net = useNet((s) => s.effective);
  const low = useSettings((s) => s.lowData);
  const pending = useRealtime(selectPendingApproval);
  const neg = useRealtime(selectActiveNegotiation);
  const onFinal = useCallback((t: string) => void sendUserText(t, "voice"), []);
  const canTalk = tier !== "C";
  const live = useLiveToggle();
  const ptt = usePushToTalk({ onFinal, enabled: canTalk && !live.tierA });
  const busy = useAgentBusy();
  const showStop = busy.any || live.active;

  return (
    <div className="relative flex h-full flex-col items-center px-5 pb-[max(20px,env(safe-area-inset-bottom))]">
      <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-4 overflow-hidden pt-2 pb-3">
        <AgentOrb state={state} level={level} hue={hue} size={low ? 120 : 156} still={low} className="md:scale-125" />
        <p className="-mt-2 text-[12px] font-medium tracking-wide text-muted md:mt-6">{ORB_LABEL[state]}</p>
        <Captions />
      </div>

      <div className="flex w-full max-w-[520px] flex-col gap-3">
        <AnimatePresence initial={false}>
          {pending ? (
            <motion.div key="approval" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
              <ApprovalCard approval={pending} />
            </motion.div>
          ) : neg && neg.status === "live" ? (
            <motion.div key="neg" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} className="md:hidden">
              <OfferCard negotiation={neg} compact />
            </motion.div>
          ) : null}
        </AnimatePresence>

        {(!live.active || pending) && <QuickReplies mode="voice" contextualOnly className="-mx-5 justify-center px-5" />}

        <AnimatePresence initial={false}>
          {showStop && (
            <motion.div key="stop" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="flex justify-center">
              <button
                type="button"
                onClick={() => void stopEverything({ live: true })}
                aria-label={neg?.status === "live" ? "Stop the agent and the negotiation" : "Stop the agent"}
                data-agent-id="voice-stop"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-fg px-5 text-[14px] font-semibold text-bg shadow-card transition-transform active:scale-95"
              >
                <Square className="size-3.5 fill-current" />
                {neg?.status === "live" ? `Stop (ends the haggle with ${neg.shop.agent_name})` : "Stop"}
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mt-1 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMode("chat")}
            className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-muted hover:text-fg"
            data-agent-id="type-instead"
          >
            <Keyboard className="size-4" /> Type instead
          </button>

          <div className="relative grid place-items-center">
            {listening && (
              <motion.span
                aria-hidden
                className="bg-glow absolute rounded-full opacity-40 blur-md"
                style={{ width: 96, height: 96 }}
                animate={{ scale: 1 + level * 0.5 }}
              />
            )}
            {live.tierA ? (
              <button
                type="button"
                onClick={() => void live.toggle()}
                disabled={live.status === "connecting" || live.status === "closing"}
                aria-pressed={live.active}
                aria-label={live.active ? "End live voice" : "Start live voice"}
                data-agent-id="live-voice"
                className={cn(
                  "relative grid size-[84px] select-none place-items-center rounded-full border-[2px] border-transparent text-accent-fg transition-transform duration-150 [background:linear-gradient(var(--accent),var(--accent))_padding-box,var(--musika-glow)_border-box] disabled:opacity-60",
                  live.active ? "scale-105" : "active:scale-105 shadow-[0_14px_40px_-12px_color-mix(in_oklab,var(--glow-b)_75%,transparent)]",
                )}
              >
                {live.status === "connecting" ? (
                  <LoaderCircle className="size-8 animate-spin" strokeWidth={1.75} />
                ) : live.active ? (
                  <Square className="size-7 fill-current" strokeWidth={1.5} />
                ) : (
                  <Radio className="size-8" strokeWidth={1.75} />
                )}
              </button>
            ) : (
              <button
                type="button"
                {...ptt.bind}
                disabled={!canTalk}
                aria-pressed={listening}
                aria-label={canTalk ? "Hold to talk (or hold Space)" : "Voice unavailable"}
                data-agent-id="push-to-talk"
                className={cn(
                  "relative grid size-[84px] touch-none select-none place-items-center rounded-full border-[2px] border-transparent text-accent-fg transition-transform duration-150 [background:linear-gradient(var(--accent),var(--accent))_padding-box,var(--musika-glow)_border-box] disabled:opacity-40",
                  listening ? "scale-110" : "active:scale-105",
                  !listening && canTalk && "shadow-[0_14px_40px_-12px_color-mix(in_oklab,var(--glow-b)_75%,transparent)]",
                )}
              >
                <Mic className="size-8" strokeWidth={1.75} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => set({ muted: !muted })}
            aria-pressed={muted}
            aria-label={muted ? "Unmute replies" : "Mute replies"}
            className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-muted hover:text-fg"
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            <span className="hidden sm:inline">{muted ? "Muted" : "Sound"}</span>
          </button>
        </div>
        <p className="text-center text-[12px] text-muted">
          {live.tierA
            ? live.status === "connecting"
              ? "Connecting live voice…"
              : live.active
                ? "Live · just talk, interrupt any time · tap to end"
                : "Tap to talk live with your agent"
            : !canTalk
            ? net === "offline"
              ? "Offline: type instead, it sends when you're back."
              : "Voice input isn't supported here. Type instead."
            : listening
              ? "Release to send"
              : "Hold to talk · Space on a keyboard"}
        </p>
      </div>
    </div>
  );
}
