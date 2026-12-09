"use client";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Lock, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isMockApi } from "@/api/config";
import { cn, formatAit } from "@/lib/utils";
import { useNetMonitor } from "@/net/network";
import { bindOutbox, sendUserText, stopNegotiating } from "@/realtime/actions";
import { negotiationHuman } from "@/realtime/agentApi";
import { resetDemo, useRealtimeBoot } from "@/realtime/connection";
import { useRequireSession } from "@/realtime/session";
import { type Negotiation, selectActiveNegotiation, useRealtime } from "@/realtime/store";
import { useSettings } from "@/stores/settings";
import { useVoiceController } from "@/voice/controller";
import { useVoice } from "@/voice/store";
import { AgentOrb } from "./AgentOrb";
import { BookingCard, SearchResultsCard } from "./cards";
import { LiveChip, NetBadge, ModeToggle, TierChip } from "./chips";
import { Composer } from "./Composer";
import { HumanLine, negotiationTimeline, OfferCard } from "./OfferCard";
import { QuickReplies, STARTERS } from "./QuickReplies";
import { Thread } from "./Thread";
import { ORB_LABEL, useAgentOrb } from "./useAgentOrb";
import { VoiceStage } from "./VoiceStage";

export type InitialProduct = { id: string; title: string; size?: string } | null;

function StatusLine() {
  const { state } = useAgentOrb();
  const neg = useRealtime(selectActiveNegotiation);
  const conn = useRealtime((s) => s.connection);
  const text =
    conn === "reconnecting"
      ? "Reconnecting…"
      : state === "negotiating" && neg
        ? `Negotiating with ${neg.shop.agent_name}`
        : state === "idle"
          ? isMockApi
            ? "Online · demo mode"
            : "Online"
          : ORB_LABEL[state];
  return (
    <p className="truncate text-[12px] text-muted" aria-live="polite">
      {text}
    </p>
  );
}

function Header() {
  const { state, level, hue } = useAgentOrb();
  const low = useSettings((s) => s.lowData);
  return (
    <div className="border-b border-border">
      <div className="mx-auto flex max-w-[1280px] items-center gap-3 px-4 py-3 md:px-8">
        <AgentOrb state={state} level={level} hue={hue} size={30} still={low} className="-m-2" />
        <div className="min-w-0 flex-1">
          <h1 className="text-[15px] font-semibold leading-tight tracking-[-0.02em] text-fg">Your agent</h1>
          <StatusLine />
        </div>
        <LiveChip />
        <button
          type="button"
          onClick={() => useRealtime.getState().newChat()}
          title="Start a new chat"
          data-agent-id="new-chat"
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[13px] font-medium text-fg hover:bg-surface-2"
        >
          <span aria-hidden>＋</span> New chat
        </button>
        <div className="hidden items-center gap-2 md:flex">
          <NetBadge />
          <TierChip />
          {isMockApi && (
            <button
              type="button"
              onClick={resetDemo}
              title="Restart the demo"
              aria-label="Restart the demo"
              className="inline-flex size-7 items-center justify-center rounded-full border border-border bg-surface text-muted hover:text-fg"
            >
              <RotateCcw className="size-3.5" />
            </button>
          )}
        </div>
        <ModeToggle className="ml-1" />
      </div>
      <div className="flex items-center gap-2 px-4 pb-2.5 md:hidden">
        <NetBadge />
        <TierChip />
        {isMockApi && (
          <button
            type="button"
            onClick={resetDemo}
            aria-label="Restart the demo"
            className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium text-muted hover:text-fg"
          >
            <RotateCcw className="size-3.5" /> Restart
          </button>
        )}
      </div>
    </div>
  );
}

function EmptyState() {
  const low = useSettings((s) => s.lowData);
  return (
    <div className="flex flex-col items-center px-2 pb-6 pt-6 text-center md:pt-14">
      <div className="relative">
        <div aria-hidden className="bg-glow absolute inset-0 -z-10 scale-150 rounded-full opacity-[0.16] blur-3xl" />
        <AgentOrb state="idle" size={88} still={low} />
      </div>
      <h2 className="mt-4 font-display text-[40px] leading-[1.02] text-fg md:text-[54px]">What are we shopping for?</h2>
      <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted">
        Talk or type. Your agent searches every shop, haggles with their agents, and only pays when you approve.
      </p>
      <ul className="mt-7 flex w-full max-w-md flex-col gap-2">
        {STARTERS.map((s, i) => (
          <motion.li key={s} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + i * 0.04 }}>
            <button
              type="button"
              onClick={() => void sendUserText(s, "chat")}
              data-agent-id={`starter-${i}`}
              className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3.5 text-left text-[14px] text-fg shadow-card transition-colors hover:border-border-strong"
            >
              <span>“{s}”</span>
              <ArrowUpRight className="size-4 shrink-0 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" />
            </button>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

/** Desktop side panel: the live deal, wallet and what's booked. */
function DealDesk() {
  const neg = useRealtime(selectActiveNegotiation);
  const wallet = useRealtime((s) => s.wallet);
  const bookings = useRealtime((s) => s.bookings);
  const orders = useRealtime((s) => s.orders);
  const { state, level, hue } = useAgentOrb();
  const low = useSettings((s) => s.lowData);
  const latestBooking = Object.values(bookings).at(-1);
  return (
    <aside className="hidden w-[360px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-border py-6 pl-6 pr-8 lg:flex" aria-label="Deal desk">
      <div className="relative flex flex-col items-center overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface py-6 shadow-card">
        <div aria-hidden className="bg-glow absolute -top-24 left-1/2 size-64 -translate-x-1/2 rounded-full opacity-[0.10] blur-3xl" />
        <AgentOrb state={state} level={level} hue={hue} size={92} still={low} />
        <p className="mt-1 text-[12px] font-medium text-muted">{ORB_LABEL[state]}</p>
      </div>
      <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-card" data-agent-id="wallet-panel">
        <p className="eyebrow">Wallet</p>
        <div className="mt-2 flex items-end justify-between">
          <p className="tabular text-[28px] font-medium leading-none text-fg">
            {formatAit(wallet?.balance ?? 1000)}
            <span className="ml-1.5 text-[13px] text-muted">AIT</span>
          </p>
          {!!wallet?.held && (
            <p className="inline-flex items-center gap-1 text-[12px] text-muted">
              <Lock className="size-3.5" />
              <span className="tabular text-fg">{formatAit(wallet.held)}</span> in escrow
            </p>
          )}
        </div>
        {Object.keys(orders).length > 0 && (
          <p className="mt-3 border-t border-border pt-3 text-[12px] text-muted">
            {Object.keys(orders).length} {Object.keys(orders).length === 1 ? "order" : "orders"} placed
          </p>
        )}
      </div>
      {neg && <OfferCard negotiation={neg} compact />}
      {latestBooking && <BookingCard booking={latestBooking} />}
    </aside>
  );
}

/** Voice mode side panel: what the agent is doing (latest search results + the deal). */
/** Live voice: the two agents' lines as they speak (newest at the bottom, latest highlighted). */
function NegotiationTranscript({ negotiation: n }: { negotiation: Negotiation }) {
  const shopName = n.shop.agent_name || "Shop agent";
  const timeline = negotiationTimeline(n);
  const lastSeq = n.moves.reduce((a, m) => Math.max(a, m.seq), 0);
  const [coach, setCoach] = useState("");
  const [sending, setSending] = useState(false);
  const sendCoach = async () => {
    const t = coach.trim();
    if (!t || sending) return;
    setSending(true);
    setCoach("");
    try {
      await negotiationHuman(n.id, t);
    } catch {
      setCoach(t);
    } finally {
      setSending(false);
    }
  };
  return (
    <section aria-label="Negotiation, live" className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-fg">
          Your agent <span className="text-muted">vs</span> {shopName}
        </h3>
        {n.status === "live" ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--success)]">
            <span className="size-1.5 animate-pulse rounded-full bg-[var(--success)]" aria-hidden /> Live
          </span>
        ) : n.stopped ? (
          <span className="text-[12px] font-medium text-muted">Stopped</span>
        ) : null}
      </div>
      <ol className="flex max-h-[320px] flex-col gap-2.5 overflow-y-auto pr-1" data-agent-id="negotiation-transcript">
        {timeline.map((it) => {
          if (it.kind === "human")
            return (
              <li key={`h${it.i}`}>
                <HumanLine h={it.h} agentName={shopName} tint={n.shop.theme_color} />
              </li>
            );
          const m = it.m;
          const buyer = m.actor === "buyer";
          return (
            <li key={m.seq} className={cn("flex flex-col", buyer ? "items-end" : "items-start")}>
              <span className="mb-0.5 text-[11px] font-medium text-muted">
                {buyer ? "Your agent" : shopName}
                {m.amount != null && <span className="ml-1.5 font-mono text-fg">{formatAit(m.amount)} AIT</span>}
              </span>
              <p
                className={cn(
                  "max-w-[90%] rounded-2xl px-3 py-2 text-[13px] leading-snug",
                  buyer ? "bg-fg text-bg" : "border border-border bg-surface-2 text-fg",
                  m.seq === lastSeq && n.status === "live" && "ring-2 ring-[color-mix(in_oklab,var(--accent)_25%,transparent)]",
                )}
              >
                {m.text}
              </p>
            </li>
          );
        })}
      </ol>
      {n.status === "live" && (
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void sendCoach();
            }}
          >
            <label htmlFor={`coach-${n.id}`} className="sr-only">
              Tell your agent
            </label>
            <input
              id={`coach-${n.id}`}
              value={coach}
              onChange={(e) => setCoach(e.target.value)}
              placeholder={`Tell your agent… (e.g. "go up to 400")`}
              data-agent-id="voice-coach-input"
              className="h-9 min-w-0 flex-1 rounded-full border border-border bg-surface-2 px-3 text-[13px] text-fg outline-none placeholder:text-muted focus:border-border-strong"
            />
            <button
              type="submit"
              disabled={!coach.trim() || sending}
              className="h-9 shrink-0 rounded-full bg-accent px-3 text-[12px] font-medium text-accent-fg disabled:opacity-40"
            >
              Send
            </button>
          </form>
          <button
            type="button"
            onClick={() => void stopNegotiating(n.id)}
            data-agent-id={`voice-stop-negotiation-${n.id}`}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-border text-[12px] font-medium text-fg hover:bg-surface-2"
          >
            <span aria-hidden className="size-2.5 rounded-[2px] bg-current" /> Stop negotiating
          </button>
        </div>
      )}
    </section>
  );
}

function VoiceDesk() {
  const neg = useRealtime(selectActiveNegotiation);
  const search = useRealtime((s) => {
    for (let i = s.thread.length - 1; i >= 0; i--) {
      const t = s.thread[i];
      if (t.kind === "search" && s.searches[t.ref]) return s.searches[t.ref];
    }
    const all = Object.values(s.searches);
    return all.length ? all[all.length - 1] : undefined;
  });
  if (!neg && !search) return null;
  return (
    <aside
      className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t border-border px-4 py-5 md:w-[420px] md:border-l md:border-t-0 md:py-6 md:pl-6 md:pr-8"
      aria-label="What your agent is doing"
    >
      {neg && (
        <div className="shrink-0">
          <OfferCard negotiation={neg} compact />
        </div>
      )}
      {neg && (neg.moves.length > 0 || neg.human.length > 0 || neg.status === "live") && (
        <div className="shrink-0">
          <NegotiationTranscript negotiation={neg} />
        </div>
      )}
      {search && <SearchResultsCard result={search} />}
    </aside>
  );
}

/** The /agent screen: one thread, chat ⇄ voice. */
export function AgentExperience({ initialProduct }: { initialProduct: InitialProduct }) {
  // Real backend: the agent needs a signed-in customer (demo auto-login, else → /login).
  const { session, status } = useRequireSession({ role: "customer" });
  useRealtimeBoot("phone");
  useNetMonitor();
  useVoiceController();
  useEffect(() => bindOutbox(), []);
  const mode = useVoice((s) => s.uiMode);
  const empty = useRealtime((s) => s.thread.length === 0);
  const router = useRouter();

  // From the product page CTA: "Negotiate the {title} for me". Guarded per tab so a reload
  // doesn't start a second negotiation (and StrictMode's double effect only sends once).
  const ready = isMockApi || !!session;
  useEffect(() => {
    if (!initialProduct || !ready) return;
    const key = `musika-cta-${initialProduct.id}-${initialProduct.size ?? ""}`;
    const t = setTimeout(() => {
      router.replace("/agent", { scroll: false });
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
      const live = selectActiveNegotiation(useRealtime.getState());
      if (live?.status === "live") return;
      void sendUserText(`Negotiate the ${initialProduct.title} for me${initialProduct.size ? `, size ${initialProduct.size}` : ""}`, "chat");
    }, 350);
    return () => clearTimeout(t);
  }, [initialProduct, router, ready]);

  if (!ready)
    return (
      <div className="flex h-[calc(100dvh-var(--header-h))] flex-col items-center justify-center gap-3 text-center" aria-busy="true">
        <AgentOrb state="thinking" size={72} />
        <p className="text-[13px] text-muted">{status === "signing-in" ? "Signing you in…" : "Connecting to your agent…"}</p>
      </div>
    );

  return (
    <div className="flex h-[calc(100dvh-var(--header-h))] flex-col overflow-hidden">
      <Header />
      <div className="flex min-h-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          {mode === "voice" ? (
            <motion.section
              key="voice"
              aria-label="Voice mode"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden"
            >
              <div className="relative min-h-0 min-w-0 flex-1 md:overflow-y-auto">
                <div aria-hidden className="pointer-events-none absolute left-1/2 top-[30%] -z-10 size-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-[0.10] blur-3xl bg-glow" />
                <VoiceStage />
              </div>
              <VoiceDesk />
            </motion.section>
          ) : (
            <motion.section
              key="chat"
              aria-label="Chat"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="mx-auto flex min-h-0 w-full min-w-0 max-w-[1280px] flex-1"
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <div data-thread-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  <div className={cn("mx-auto w-full max-w-[720px] px-4 py-6 md:px-8")}>{empty ? <EmptyState /> : <Thread />}</div>
                </div>
                <div className="bg-[color-mix(in_oklab,var(--bg)_92%,transparent)]">
                  <div className="mx-auto flex w-full max-w-[720px] flex-col gap-2.5 px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-2 md:px-8">
                    {!empty && <QuickReplies mode="chat" className="-mx-4 px-4 md:mx-0 md:px-0" />}
                    <Composer />
                  </div>
                </div>
              </div>
              <DealDesk />
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
