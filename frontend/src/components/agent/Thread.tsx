"use client";
import { motion } from "framer-motion";
import { ArrowUpRight, Clock, Mic, MousePointer2, Radio, Square, UserRound, Zap } from "lucide-react";
import Link from "next/link";
import { memo, useEffect, useMemo, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useRealtime, type ChatMessage, type RealtimeState, type ThreadItem, type UiAction } from "@/realtime/store";
import { useSettings } from "@/stores/settings";
import { Orb } from "@/visuals/Orb";
import { ApprovalCard, BookingCard, ExchangeCard, OrderCard, SearchResultsCard } from "./cards";
import { Markdown } from "./Markdown";
import { OfferCard } from "./OfferCard";

const rise = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 } };

function UserBubble({ m }: { m: ChatMessage }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <div
        className={cn(
          "max-w-[85%] whitespace-pre-wrap rounded-[20px] rounded-br-md bg-accent px-4 py-2.5 text-[15px] leading-snug text-accent-fg",
          m.queued && "opacity-60",
        )}
      >
        {m.text}
      </div>
      <p className="flex items-center gap-1.5 pr-1 text-[11px] text-muted">
        {m.mode === "voice" && (
          <span className="inline-flex items-center gap-1" aria-label="Spoken">
            <Mic className="size-3" /> Voice
          </span>
        )}
        {m.mode === "live" && (
          <span className="inline-flex items-center gap-1" aria-label="Spoken live">
            <Radio className="size-3" /> Live voice
          </span>
        )}
        {m.toNegotiation && (
          <span className="inline-flex items-center gap-1">
            <Zap className="size-3" /> Instruction to the negotiation
          </span>
        )}
        {m.queued && (
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3" /> Queued · sends when you&rsquo;re online
          </span>
        )}
      </p>
    </div>
  );
}

/** A line from the shop's HUMAN owner, who joined the negotiation live. */
function OwnerBubble({ m, tint }: { m: ChatMessage; tint?: string }) {
  const speaker = m.speaker ?? "The shop owner";
  const prefix = `${speaker} says:`;
  const said = m.text.startsWith(prefix);
  const body = said ? m.text.slice(prefix.length).trim() : m.text;
  return (
    <div className="flex items-start gap-2.5" data-owner-line>
      <span
        className="mt-0.5 grid size-[26px] shrink-0 place-items-center rounded-full bg-surface-2 text-fg"
        style={{ boxShadow: `0 0 0 1.5px ${tint ?? "var(--border-strong)"}` }}
        aria-hidden
      >
        <UserRound className="size-3.5" />
      </span>
      <div className="min-w-0 max-w-[85%]">
        <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-muted">
          {said ? prefix : speaker}
          <span className="rounded-full border border-border px-1.5 py-px text-[10px] font-normal">Human · joined live</span>
        </p>
        <div
          className="rounded-[20px] rounded-tl-md border bg-surface px-4 py-2.5 text-[15px] leading-snug text-fg"
          style={{ borderColor: `color-mix(in oklab, ${tint ?? "var(--border)"} 45%, var(--border))` }}
        >
          {said ? body : <span className="text-muted">{body}</span>}
        </div>
      </div>
    </div>
  );
}

function AgentBubble({ m, tint, name }: { m: ChatMessage; tint?: string; name: string }) {
  const low = useSettings((s) => s.lowData);
  return (
    <div className="flex items-start gap-2.5">
      <Orb size={26} tint={tint} still={!m.streaming || low} className="mt-0.5" />
      <div className="min-w-0 max-w-[85%]">
        <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-muted">
          {name}
          {m.mode === "live" && (
            <span className="inline-flex items-center gap-1 font-normal">
              <Radio className="size-3" /> live
            </span>
          )}
        </p>
        <div className="rounded-[20px] rounded-tl-md border border-border bg-surface px-4 py-2.5 text-[15px] leading-snug text-fg">
          <Markdown text={m.text} className="break-words" />
          {m.streaming && (
            <span aria-hidden className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse rounded-full bg-[var(--glow-b)]" />
          )}
        </div>
        {m.stopped && (
          <p className="mt-1 inline-flex items-center gap-1 pl-1 text-[11px] text-muted" data-stopped>
            <Square className="size-2.5 fill-current" /> Stopped
          </p>
        )}
      </div>
    </div>
  );
}

/** Product title for a `product-<id>` target, from any search result we've seen. */
function productTitle(s: Pick<RealtimeState, "searches" | "negotiations">, target: string) {
  const id = target.replace(/^product-/, "");
  for (const r of Object.values(s.searches)) {
    const p = r.products.find((x) => x.id === id);
    if (p) return p.title;
  }
  return Object.values(s.negotiations).find((n) => n.product.id === id)?.product.title ?? id;
}

/** One short human line per computer-use step (`ui.action`). */
export function describeUiAction(a: UiAction, title: (target: string) => string): string {
  if (a.say) return a.say;
  const t = a.target ?? "";
  const what = t.startsWith("product-") ? title(t) : t.startsWith("shop-") ? t.slice(5).replace(/-/g, " ") : t.replace(/-/g, " ");
  switch (a.action) {
    case "type":
      return `Typed “${a.text ?? ""}”`;
    case "set_filter":
      return `${t.replace(/^filter-/, "").replace(/-/g, " ")}: ${a.value ?? ""}`;
    case "submit":
      return "Searched";
    case "highlight":
      return `Spotted ${what}`;
    case "scroll_to":
      return `Scrolled to ${what}`;
    case "click":
      return `Opened ${what}`;
    case "select":
      return `Picked ${t.replace(/^size-/, "size ").replace(/-/g, " ")}`;
    case "navigate":
      return `Went to ${a.path ?? what}`;
    case "open_negotiation":
      return "Opened the negotiation";
    case "show_compare":
      return "Compared options";
    case "open_stage":
      return "Opened the stage";
    default:
      return a.action;
  }
}

/** Where a step leads, if it's a real page the user can open (product, shop, search). */
export function uiActionHref(a: UiAction): string | null {
  if (!a.path || !(a.action === "navigate" || a.action === "submit" || a.action === "open_negotiation")) return null;
  return /^\/(product|shop|search|orders|wallet|exchange)\b/.test(a.path) ? a.path : null;
}

function Activity({ ids }: { ids: string[] }) {
  const actions = useRealtime((s) => s.uiActions);
  const searches = useRealtime((s) => s.searches);
  const negotiations = useRealtime((s) => s.negotiations);
  const title = useMemo(() => (t: string) => productTitle({ searches, negotiations }, t), [searches, negotiations]);
  const items = ids.map((id) => actions.find((a) => String(a.id) === id)).filter((a): a is UiAction => !!a);
  if (!items.length) return null;
  const live = items.some((a) => a.source === "gemini" || a.source === "gemini_live");
  // Collapse duplicates (e.g. scroll_to + click on the same product).
  const seen = new Set<string>();
  const steps = items.filter((a) => {
    const k = describeUiAction(a, title);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return (
    <motion.div {...rise} className="flex items-start gap-2 pl-0 sm:pl-9" aria-label="What your agent did on screen" data-agent-activity>
      {live ? <Radio className="mt-[5px] size-3 shrink-0 text-[var(--glow-c)]" /> : <MousePointer2 className="mt-[5px] size-3 shrink-0 text-[var(--glow-c)]" />}
      <ul className="flex min-w-0 flex-wrap items-center gap-1.5">
        {steps.map((a) => {
          const href = uiActionHref(a);
          const label = describeUiAction(a, title);
          return (
            <li key={a.id} className="min-w-0">
              {href ? (
                <Link
                  href={href}
                  data-agent-id={`activity-link-${a.id}`}
                  className="inline-flex h-6 max-w-[260px] items-center gap-1 rounded-full border border-border bg-surface px-2 text-[11.5px] text-fg hover:border-border-strong"
                >
                  <span className="truncate">{a.action === "submit" ? "See results" : label}</span>
                  <ArrowUpRight className="size-3 shrink-0 text-muted" />
                </Link>
              ) : (
                <span className="inline-flex h-6 max-w-[260px] items-center rounded-full bg-surface-2 px-2 text-[11.5px] text-muted">
                  <span className="truncate">{label}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </motion.div>
  );
}

const Item = memo(function Item({ item }: { item: ThreadItem }) {
  const msg = useRealtime((s) => (item.kind === "message" ? s.messages[item.ref] : undefined));
  const search = useRealtime((s) => (item.kind === "search" ? s.searches[item.ref] : undefined));
  const neg = useRealtime((s) => (item.kind === "negotiation" ? s.negotiations[item.ref] : undefined));
  const approval = useRealtime((s) => (item.kind === "approval" ? s.approvals[item.ref] : undefined));
  const booking = useRealtime((s) => (item.kind === "booking" ? s.bookings[item.ref] : undefined));
  const order = useRealtime((s) => (item.kind === "order" ? s.orders[item.ref] : undefined));
  const exchange = useRealtime((s) => (item.kind === "exchange" ? s.exchanges[item.ref] : undefined));
  const shopName = useRealtime((s) => {
    if (msg?.role !== "store_agent") return undefined;
    const aid = msg.agent_id ?? "";
    return Object.values(s.negotiations).find((n) => aid === `sales:${n.shop.slug}` || aid === `owner:${n.shop.slug}` || aid.includes(n.shop.slug))?.shop;
  });

  let body: ReactNode = null;
  if (msg) {
    body =
      msg.role === "user" ? (
        <UserBubble m={msg} />
      ) : msg.by === "owner" || (msg.agent_id ?? "").startsWith("owner:") ? (
        <OwnerBubble m={msg} tint={shopName?.theme_color} />
      ) : (
        <AgentBubble m={msg} tint={shopName?.theme_color} name={msg.role === "customer_agent" ? "Your agent" : (shopName?.agent_name ?? "Shop agent")} />
      );
  } else if (search) body = <SearchResultsCard result={search} />;
  else if (neg) body = <OfferCard negotiation={neg} />;
  else if (approval) body = <ApprovalCard approval={approval} />;
  else if (booking) body = <BookingCard booking={booking} />;
  else if (order) body = <OrderCard order={order} />;
  else if (exchange) body = <ExchangeCard exchange={exchange} />;
  if (!body) return null;
  return (
    <motion.div {...rise} transition={{ type: "spring", stiffness: 400, damping: 40 }} className={cn(item.kind !== "message" && "pl-0 sm:pl-9")}>
      {body}
    </motion.div>
  );
});

/** The single conversation: messages, agent activity and inline cards, in event order. */
export function Thread({ className }: { className?: string }) {
  const thread = useRealtime((s) => s.thread);
  const lastText = useRealtime((s) => {
    const last = s.thread[s.thread.length - 1];
    return last?.kind === "message" ? (s.messages[last.ref]?.text.length ?? 0) : 0;
  });
  const negMoves = useRealtime((s) => (s.activeNegotiationId ? s.negotiations[s.activeNegotiationId]?.moves.length : 0));
  const endRef = useRef<HTMLDivElement>(null);

  // Group consecutive activity lines.
  const groups = useMemo(() => {
    const out: ({ kind: "item"; item: ThreadItem } | { kind: "activity"; key: string; ids: string[] })[] = [];
    for (const it of thread) {
      const prev = out[out.length - 1];
      if (it.kind === "activity") {
        if (prev?.kind === "activity") prev.ids.push(it.ref);
        else out.push({ kind: "activity", key: it.key, ids: [it.ref] });
      } else out.push({ kind: "item", item: it });
    }
    return out;
  }, [thread]);

  // Follow the conversation, unless the reader has scrolled up to look at something.
  const lastIsUser = useRealtime((s) => {
    const last = s.thread[s.thread.length - 1];
    return last?.kind === "message" && s.messages[last.ref]?.role === "user";
  });
  useEffect(() => {
    const end = endRef.current;
    const box = end?.closest<HTMLElement>("[data-thread-scroll]");
    if (!end || !box) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 280;
    if (nearBottom || lastIsUser) box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
  }, [thread.length, lastText, negMoves, lastIsUser]);

  return (
    <div className={cn("flex flex-col gap-5", className)} role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation">
      {groups.map((g) => (g.kind === "activity" ? <Activity key={g.key} ids={g.ids} /> : <Item key={g.item.key} item={g.item} />))}
      <div ref={endRef} className="h-px" />
    </div>
  );
}
