"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Lock, MonitorSmartphone, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiUrl, isMockApi } from "@/api/config";
import { RollingNumber } from "@/components/agent/RollingNumber";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import { useRealtimeBoot } from "@/realtime/connection";
import { authHeaders, useSession } from "@/realtime/session";
import { type ChatMessage, selectActiveNegotiation, selectPendingApproval, useRealtime } from "@/realtime/store";
import { LiveNegotiationTheatre } from "@/visuals/live/LiveTheatre";
import { enableStageSound, useSpeechLevelRef, useStageAudio, useStageAudioDriver } from "@/visuals/live/stageAudio";
import { AgentOrb } from "@/visuals/orb/AgentOrb";
import type { OrbState } from "@/visuals/orb/states";

/** A finished negotiation keeps the full-width theatre for its finale, then the screen comes back. */
const LINGER_MS = 12_000;

/**
 * The projector (§ stage): dark, 1920×1080. Left 60%: the "screen" (the real app in an iframe, driven by
 * its own ghost cursor). Right 40%: the agent's orb, captions (latest message.done) and wallet.
 * A negotiation takes the full width. The stage speaks negotiation lines and acks `tts.done`.
 */
export function StageClient() {
  useRealtimeBoot("stage");
  const { status, signedIn } = useSession();
  const ready = isMockApi || signedIn;
  useStageAudioDriver(ready);

  if (!ready) return status === "unknown" ? <Shell /> : <Unpaired />;
  return <Stage />;
}

function Shell({ children }: { children?: React.ReactNode }) {
  return <div className="dark fixed inset-0 overflow-hidden bg-bg text-fg">{children}</div>;
}

function Unpaired() {
  return (
    <Shell>
      <div className="mx-auto flex h-full max-w-[880px] flex-col justify-center px-10">
        <p className="eyebrow mb-4">musika AI · stage</p>
        <h1 className="font-display text-[72px] leading-[1.02]">Pair this screen with a phone.</h1>
        <p className="mt-6 max-w-[620px] text-[20px] text-muted">
          On the phone, tap <MonitorSmartphone className="inline size-5 align-[-3px]" /> next to the agent to get a
          six-digit code, then enter it here.
        </p>
        <div className="mt-10 flex gap-3">
          <Button asChild size="lg">
            <Link href="/pair">Enter a code</Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link href="/login?next=/stage">Sign in on this computer</Link>
          </Button>
        </div>
      </div>
    </Shell>
  );
}

/** Captions are read from across the room: drop markdown marks, keep the words. */
const plain = (t: string) =>
  t
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\s*\n+\s*/g, " ")
    .trim();

const isAgent = (m: ChatMessage) => m.role === "customer_agent" || m.role === "store_agent";
const latest = (ms: ChatMessage[], pred: (m: ChatMessage) => boolean) => {
  let best: ChatMessage | undefined;
  for (const m of ms) if (pred(m) && (!best || m.ts >= best.ts)) best = m;
  return best;
};

function Stage() {
  const messages = useRealtime((s) => s.messages);
  const connection = useRealtime((s) => s.connection);
  const lastUi = useRealtime((s) => s.lastUiAction);
  const storeWallet = useRealtime((s) => s.wallet);
  const nego = useRealtime(selectActiveNegotiation);
  const approval = useRealtime(selectPendingApproval);
  const playing = useStageAudio((s) => s.playing);
  const soundOn = useStageAudio((s) => s.soundOn);
  const level = useSpeechLevelRef();

  // wallet: live events win; seed once from GET /wallet
  const [seedWallet, setSeedWallet] = useState<{ balance: number; held: number } | null>(null);
  useEffect(() => {
    if (isMockApi) return;
    fetch(`${apiUrl}/wallet`, { headers: { Accept: "application/json", ...authHeaders() } })
      .then((r) => (r.ok ? r.json() : null))
      .then((w: { balance?: number; held?: number } | null) => {
        if (w && typeof w.balance === "number") setSeedWallet({ balance: w.balance, held: w.held ?? 0 });
      })
      .catch(() => undefined);
  }, []);
  const wallet = storeWallet ?? seedWallet;

  // captions
  const list = useMemo(() => Object.values(messages), [messages]);
  const agentLine = latest(list, isAgent);
  const userLine = latest(list, (m) => m.role === "user");
  const awaitingReply = !!userLine && (!agentLine || userLine.ts > agentLine.ts);

  // "thinking" while the agent is acting on the screen (recent ui.action) or a reply is pending
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const acting = !!lastUi && now - Date.parse(lastUi.ts) < 4000;

  // theatre mode: live negotiation, plus its finale
  const [lingerUntil, setLingerUntil] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!nego || nego.status === "live" || nego.id in lingerUntil) return;
    // an old negotiation replayed on load doesn't get a finale
    const fresh = Date.now() - Date.parse(nego.started_at) < 5 * 60_000;
    setLingerUntil((l) => ({ ...l, [nego.id]: fresh ? Date.now() + LINGER_MS : 0 }));
  }, [nego, lingerUntil]);
  const theatre = !!nego && (nego.status === "live" || now < (lingerUntil[nego.id] ?? Infinity));
  const speakingNow = playing && nego && playing.negotiation_id === nego.id ? playing : null;

  const orbState: OrbState = agentLine?.streaming
    ? "speaking"
    : awaitingReply || acting
      ? "thinking"
      : nego?.status === "settled" && theatre
        ? "success"
        : "idle";

  return (
    <Shell>
      <div className="flex h-full flex-col">
        {/* top bar */}
        <header className="flex h-[76px] shrink-0 items-center gap-5 px-10">
          <span className="text-[24px] font-semibold tracking-[-0.045em]">
            musika<sup className="text-glow ml-[2px] text-[12px] font-bold">AI</sup>
          </span>
          <span className="flex items-center gap-2 rounded-full border border-border px-3 py-1 text-[13px] text-muted">
            <span
              className={cn(
                "size-2 rounded-full",
                connection === "open" ? "bg-[var(--success)]" : "animate-pulse bg-[var(--danger)]",
              )}
            />
            {connection === "open" ? "Live" : connection === "reconnecting" ? "Reconnecting…" : "Connecting…"}
          </span>
          <AnimatePresence>
            {approval && (
              <motion.span
                key={approval.key}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                data-agent-id="stage-approval"
                className="ai-ring ml-auto inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[16px]"
              >
                <Lock className="size-4" />
                Waiting for your approval on the phone · <b className="tabular font-medium">{formatAit(approval.amount)} AIT</b>
                <span className="text-muted">· say “approve”</span>
              </motion.span>
            )}
          </AnimatePresence>
          <div className="ml-auto flex items-center gap-4">
            {wallet && (
              <div data-agent-id="stage-wallet" className="flex items-baseline gap-2 text-[22px]">
                <span className="text-[13px] uppercase tracking-[0.12em] text-muted">Wallet</span>
                <RollingNumber value={wallet.balance} className="font-medium tabular" />
                <span className="text-muted">AIT</span>
                {wallet.held > 0 && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-[14px] text-muted">
                    <Lock className="size-3.5" /> {formatAit(wallet.held)} held
                  </span>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => enableStageSound()}
              data-agent-id="stage-sound"
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[14px]",
                soundOn ? "border-border text-muted" : "ai-ring border-transparent text-fg",
              )}
            >
              {soundOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
              {soundOn ? "Sound on" : "Tap for sound"}
            </button>
          </div>
        </header>

        <div className={cn("flex min-h-0 flex-1 px-10 pb-10 transition-[gap] duration-500", theatre ? "gap-0" : "gap-8")}>
          {/* the screen: the real app, driven by the agent's ghost cursor */}
          <motion.section
            initial={false}
            animate={{ width: theatre ? "0%" : "60%", opacity: theatre ? 0 : 1 }}
            transition={{ type: "spring", stiffness: 160, damping: 28 }}
            className="relative min-w-0 shrink-0"
            aria-hidden={theatre}
          >
            <Screen />
          </motion.section>

          {/* the agent */}
          <section className="relative flex min-w-0 flex-1 flex-col">
            <AnimatePresence mode="wait" initial={false}>
              {theatre && nego ? (
                <motion.div
                  key={`theatre-${nego.id}`}
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.5 }}
                  className="flex h-full flex-col justify-center"
                >
                  <LiveNegotiationTheatre
                    negotiationId={nego.id}
                    theme="dark"
                    height={860}
                    activeSeq={speakingNow ? speakingNow.seq : undefined}
                    speaking={speakingNow ? speakingNow.actor : undefined}
                    level={level}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="agent"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex h-full flex-col"
                >
                  <div className="grid flex-1 place-items-center">
                    <AgentOrb size={300} state={orbState} theme="dark" aria-label="Your agent" />
                  </div>
                  <Captions user={userLine} agent={agentLine} awaiting={awaitingReply} />
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        </div>
      </div>
    </Shell>
  );
}

function Captions({ user, agent, awaiting }: { user?: ChatMessage; agent?: ChatMessage; awaiting: boolean }) {
  return (
    <div className="min-h-[300px] pb-2" aria-live="polite">
      {user && (
        <p className="mb-4 line-clamp-2 text-[20px] text-muted">
          <span className="mr-2 text-[13px] uppercase tracking-[0.12em]">You</span>
          {user.text}
        </p>
      )}
      <AnimatePresence mode="wait">
        {agent && !awaiting ? (
          <motion.p
            key={agent.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.35 }}
            data-agent-id="stage-caption"
            className="line-clamp-5 font-display text-[40px] leading-[1.15] text-fg"
          >
            {plain(agent.text)}
          </motion.p>
        ) : awaiting ? (
          <motion.p
            key="dots"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="font-display text-[40px] text-muted"
          >
            <span className="animate-pulse">…</span>
          </motion.p>
        ) : (
          <motion.p key="hint" className="font-display text-[40px] leading-[1.15] text-muted">
            Say what you want. Your agent does the haggling.
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The app itself, framed like a browser window; the iframe runs its own realtime + ghost cursor. */
function Screen() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState("/");
  useEffect(() => {
    const id = setInterval(() => {
      try {
        const loc = frame.current?.contentWindow?.location;
        if (loc && loc.href !== "about:blank") setUrl(loc.pathname + loc.search);
      } catch {
        /* cross-origin: ignore */
      }
    }, 400);
    return () => clearInterval(id);
  }, []);
  let pretty = url;
  try {
    pretty = decodeURIComponent(url.replace(/\+/g, " "));
  } catch {
    /* keep raw */
  }
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[24px] border border-border bg-surface shadow-pop">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
        <span className="flex gap-1.5" aria-hidden>
          <i className="size-3 rounded-full bg-border-strong" />
          <i className="size-3 rounded-full bg-border-strong" />
          <i className="size-3 rounded-full bg-border-strong" />
        </span>
        <span
          data-agent-id="stage-url"
          className="mx-auto w-[60%] truncate rounded-full bg-surface-2 px-4 py-1 text-center font-mono text-[13px] text-muted"
        >
          musika.ai{pretty === "/" ? "" : pretty}
        </span>
      </div>
      <iframe ref={frame} src="/" title="What your agent is doing" className="w-full flex-1 bg-bg" />
    </div>
  );
}
