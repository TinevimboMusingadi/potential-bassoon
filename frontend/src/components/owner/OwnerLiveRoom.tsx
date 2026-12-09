"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Gift, Hand, LoaderCircle, MessageSquareQuote, Radio, Send, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useOwner } from "@/commerce/hooks";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { cn, formatAit } from "@/lib/utils";
import { ownerIntervene, useOwnerLive, useOwnerLiveStore, type OwnerNegotiation } from "@/realtime/ownerLive";
import { Orb } from "@/visuals/Orb";

const MOVE_LABEL: Record<string, string> = {
  OPEN: "Opens",
  ASK: "Asks",
  OFFER: "Offers",
  COUNTER: "Counters",
  ACCEPT: "Accepts",
  WALK: "Walks",
  ASK_HUMAN: "Checks with customer",
};

function prices(n: OwnerNegotiation) {
  let ask: number | null = null;
  let offer: number | null = null;
  for (const m of n.moves) {
    if (m.amount == null) continue;
    if (m.actor === "seller") ask = m.amount;
    else offer = m.amount;
  }
  return { ask, offer };
}

function statusOf(n: OwnerNegotiation) {
  if (n.running) return { label: "Live", tone: "live" as const };
  if (n.status === "settled") return { label: n.final_price != null ? `Deal · ${formatAit(n.final_price)}` : "Deal", tone: "deal" as const };
  return { label: n.stopped ? "Customer stopped" : "No deal", tone: "off" as const };
}

/** /owner → Live: watch your agent haggle in real time and step in (instruct it, or talk to the customer). */
export function OwnerLiveRoom() {
  const o = useOwner();
  useOwnerLive(!!o.session);
  const { negotiations, order, loaded, error } = useOwnerLiveStore();
  const list = useMemo(
    () =>
      order
        .map((id) => negotiations[id])
        .filter((n): n is OwnerNegotiation => !!n)
        .sort((a, b) => Number(b.running) - Number(a.running) || Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? "")),
    [order, negotiations],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const firstLive = list.find((n) => n.running)?.id;
  const current = (picked && negotiations[picked]) || (firstLive ? negotiations[firstLive] : list[0]);
  // A new live negotiation grabs focus if you weren't looking at another live one.
  useEffect(() => {
    if (firstLive && (!picked || !negotiations[picked]?.running)) setPicked(firstLive);
  }, [firstLive]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!o.session) return null;
  const agent = o.session.agent.name;

  return (
    <div className="grid gap-4 lg:grid-cols-12" data-agent-id="owner-live">
      <section className="rounded-[var(--radius-card)] border border-border bg-surface shadow-card lg:col-span-4" aria-label="Negotiations">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">{agent}&rsquo;s negotiations</h3>
          <span className="tabular text-[12px] text-muted">{list.filter((n) => n.running).length} live</span>
        </div>
        {!loaded ? (
          <p className="px-5 py-6 text-[13px] text-muted">Loading…</p>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <Orb size={56} tint={o.session.shop.theme_color} still />
            <p className="text-[14px] font-medium text-fg">Quiet for now</p>
            <p className="max-w-[260px] text-[13px] text-muted">
              When a customer&rsquo;s agent starts haggling with {agent}, it shows up here live and you can step in.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5 p-2">
            {list.map((n) => {
              const st = statusOf(n);
              const on = current?.id === n.id;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => setPicked(n.id)}
                    aria-current={on ? "true" : undefined}
                    data-agent-id={`owner-neg-${n.id}`}
                    className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", on ? "bg-surface-2" : "hover:bg-surface-2/60")}
                  >
                    <span className={cn("size-2 shrink-0 rounded-full", st.tone === "live" ? "animate-pulse bg-[var(--glow-b)]" : st.tone === "deal" ? "bg-success" : "bg-border-strong")} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-fg">{n.product?.title ?? "Item"}</span>
                      <span className="block truncate text-[12px] text-muted">
                        {n.customer_name} · {st.label}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {error && <p className="px-5 pb-4 text-[12px] text-danger">{error}</p>}
      </section>

      <div className="lg:col-span-8">{current ? <Room n={current} agent={agent} /> : null}</div>
    </div>
  );
}

function Room({ n, agent }: { n: OwnerNegotiation; agent: string }) {
  const tint = n.shop.theme_color ?? "#8B6CFF";
  const { ask, offer } = prices(n);
  const st = statusOf(n);
  const list = n.product?.price ?? null;
  const endRef = useRef<HTMLLIElement>(null);
  const timeline = useMemo(() => {
    const items = [
      ...n.moves.map((m) => ({ kind: "move" as const, m, t: Date.parse(m.ts ?? "") || 0 })),
      ...n.human.map((h, i) => ({ kind: "human" as const, h, i, t: Date.parse(h.ts) || 0 })),
    ];
    return items.sort((a, b) => a.t - b.t || (a.kind === "move" && b.kind === "move" ? a.m.seq - b.m.seq : 0));
  }, [n.moves, n.human]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [timeline.length]);

  return (
    <section className={cn("overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card", n.running ? "ai-ring" : "border border-border")} aria-label="Live negotiation">
      <div className="flex items-center gap-4 border-b border-border p-5">
        {n.product && (
          <MediaFrame src={n.product.thumb_url || n.product.image_url} alt={n.product.title} tint={tint} sizes="56px" className="aspect-[4/5] w-[52px] shrink-0 rounded-lg" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-fg">{n.product?.title}</p>
          <p className="truncate text-[12px] text-muted">
            {agent} <span className="text-muted">vs</span> {n.customer_name}&rsquo;s agent{list != null && <> · list {formatAit(list)}</>}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium",
            st.tone === "live" ? "bg-surface-2 text-fg" : st.tone === "deal" ? "bg-[color-mix(in_oklab,var(--success)_12%,transparent)] text-success" : "border border-border text-muted",
          )}
        >
          {st.tone === "live" && <Radio className="size-3" />}
          {st.tone === "deal" && <ShieldCheck className="size-3" />}
          {st.label}
        </span>
      </div>

      <div className="grid grid-cols-2 border-b border-border">
        <div className="px-5 py-3">
          <p className="eyebrow !text-[10px]">{agent} asks</p>
          <p className="tabular text-[24px] font-medium leading-tight text-fg">{ask != null ? formatAit(ask) : "–"}</p>
        </div>
        <div className="border-l border-border px-5 py-3 text-right">
          <p className="eyebrow !text-[10px]">Customer&rsquo;s agent offers</p>
          <p className="tabular text-[24px] font-medium leading-tight text-fg">{offer != null ? formatAit(offer) : "–"}</p>
        </div>
      </div>

      <ol className="flex max-h-[360px] flex-col gap-2.5 overflow-y-auto px-5 py-4" aria-live="polite" data-agent-id="owner-transcript">
        <AnimatePresence initial={false}>
          {timeline.map((it) =>
            it.kind === "move" ? (
              <motion.li
                key={`m${it.m.seq}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn("flex gap-2.5", it.m.actor === "buyer" && "flex-row-reverse text-right")}
              >
                <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: it.m.actor === "seller" ? tint : "var(--agent-you-b)" }} />
                <div className="min-w-0 max-w-[85%]">
                  <p className="text-[11px] text-muted">
                    {it.m.actor === "seller" ? agent : `${n.customer_name}'s agent`} · {MOVE_LABEL[it.m.move] ?? it.m.move}
                    {it.m.amount != null && <span className="tabular ml-1 font-medium text-fg">{formatAit(it.m.amount)}</span>}
                  </p>
                  <p className="mt-0.5 text-[13px] leading-snug text-fg">{it.m.text}</p>
                </div>
              </motion.li>
            ) : (
              <motion.li key={`h${it.i}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex gap-2.5" data-owner-line>
                <span aria-hidden className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-surface-2" style={{ boxShadow: `0 0 0 1px ${tint}` }}>
                  <UserRound className="size-2.5" />
                </span>
                <div className="min-w-0 max-w-[85%]">
                  <p className="text-[11px] text-muted">
                    You{it.h.mode === "say" ? " said to the customer" : ` told ${agent}`}
                    {it.h.gifts?.length ? <span className="ml-1 inline-flex items-center gap-0.5 text-fg"><Gift className="size-3" /> {it.h.gifts.join(", ")}</span> : null}
                  </p>
                  <p className={cn("mt-0.5 text-[13px] leading-snug", it.h.mode === "say" ? "text-fg" : "italic text-muted")}>
                    {it.h.mode === "say" ? `“${it.h.instruction}”` : it.h.instruction}
                  </p>
                </div>
              </motion.li>
            ),
          )}
        </AnimatePresence>
        {timeline.length === 0 && <li className="text-[13px] text-muted">Waiting for the first line…</li>}
        <li ref={endRef} aria-hidden className="h-px" />
      </ol>

      {n.running ? (
        <Controls n={n} agent={agent} ask={ask} />
      ) : (
        <p className="border-t border-border px-5 py-3 text-[12px] text-muted">
          {n.status === "settled" ? "Settled. The customer approves the payment; you'll see the order on the Orders tab." : "This negotiation has ended."}
        </p>
      )}
    </section>
  );
}

function Controls({ n, agent, ask }: { n: OwnerNegotiation; agent: string; ask: number | null }) {
  const [tell, setTell] = useState("");
  const [say, setSay] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const holdAt = ask ?? n.product?.price ?? 420;

  const send = async (text: string, mode: "instruct" | "say", key: string) => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(key);
    setNote(null);
    try {
      const r = await ownerIntervene(n.id, t, mode);
      if (mode === "say") setSay("");
      else setTell("");
      const bits = [
        r.gifts?.length ? `${r.gifts.join(", ")} on the house` : "",
        r.hold_applied ? `${agent} holds firm (never below your floor)` : "",
        r.close ? `${agent} will close the deal` : "",
      ].filter(Boolean);
      setNote(mode === "say" ? "Sent to the customer." : bits.length ? `${bits.join(" · ")}.` : `${agent} got it.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't send");
    } finally {
      setBusy(null);
    }
  };

  const chips: { label: string; text: string; icon: typeof Gift }[] = [
    { label: "Add free hemming", text: "Throw in free hemming", icon: Gift },
    { label: `Hold at ${formatAit(holdAt)}`, text: `Hold at ${holdAt}`, icon: Hand },
    { label: "Close the deal", text: "Close the deal", icon: Sparkles },
  ];

  return (
    <div className="flex flex-col gap-3 border-t border-border bg-[color-mix(in_oklab,var(--surface-2)_45%,transparent)] px-5 py-4">
      <div className="flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button
            key={c.label}
            type="button"
            disabled={!!busy}
            onClick={() => void send(c.text, "instruct", c.label)}
            data-agent-id={`owner-chip-${c.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[12px] font-medium text-fg hover:border-border-strong disabled:opacity-50"
          >
            {busy === c.label ? <LoaderCircle className="size-3.5 animate-spin" /> : <c.icon className="size-3.5" />}
            {c.label}
          </button>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(tell, "instruct", "tell");
        }}
      >
        <label htmlFor="owner-tell" className="sr-only">
          Tell {agent}
        </label>
        <input
          id="owner-tell"
          value={tell}
          onChange={(e) => setTell(e.target.value)}
          placeholder={`Tell ${agent}… (“throw in the tie”, “don’t go below 400”)`}
          data-agent-id="owner-tell"
          className="h-10 min-w-0 flex-1 rounded-full border border-border bg-surface px-4 text-[13px] text-fg outline-none placeholder:text-muted focus:border-border-strong"
        />
        <button type="submit" disabled={!tell.trim() || !!busy} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-medium text-accent-fg disabled:opacity-40" data-agent-id="owner-tell-send">
          {busy === "tell" ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />} Tell {agent}
        </button>
      </form>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(say, "say", "say");
        }}
      >
        <label htmlFor="owner-say" className="sr-only">
          Say to the customer
        </label>
        <input
          id="owner-say"
          value={say}
          onChange={(e) => setSay(e.target.value)}
          placeholder="Say to customer… (they see it as you, the owner)"
          data-agent-id="owner-say"
          className="h-10 min-w-0 flex-1 rounded-full border border-border bg-surface px-4 text-[13px] text-fg outline-none placeholder:text-muted focus:border-border-strong"
        />
        <button type="submit" disabled={!say.trim() || !!busy} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-[13px] font-medium text-fg disabled:opacity-40" data-agent-id="owner-say-send">
          {busy === "say" ? <LoaderCircle className="size-4 animate-spin" /> : <MessageSquareQuote className="size-4" />} Say it
        </button>
      </form>
      <p className="text-[11px] text-muted" aria-live="polite">
        {note ?? `Your words to ${agent} stay private. Prices stay between your floor and your list price, whatever you type.`}
      </p>
    </div>
  );
}
