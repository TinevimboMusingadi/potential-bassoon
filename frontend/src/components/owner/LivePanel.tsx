"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Hand } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { isRealCommerce, useOwner } from "@/commerce/hooks";
import { OwnerLiveRoom } from "./OwnerLiveRoom";
import { Odometer } from "@/components/commerce/Odometer";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";

type Move = { actor: "buyer" | "seller"; move: string; amount: number | null; text: string };

/** Placeholder script (negotiation.move shape) until the real stream is wired. */
const SCRIPT: Move[] = [
  { actor: "buyer", move: "OPEN", amount: null, text: "Mhoro! My client wants the Navy Slim-Fit in 40R for a wedding on Saturday." },
  { actor: "seller", move: "ASK", amount: 450, text: "Excellent choice. Quality speaks for itself: 450 tokens." },
  { actor: "buyer", move: "OFFER", amount: 280, text: "It's beautiful, but 280 is where we can start." },
  { actor: "seller", move: "COUNTER", amount: 395, text: "Eish, you drive a hard bargain! 395, and I'll press it for you." },
  { actor: "buyer", move: "OFFER", amount: 310, text: "We're ready to pay today. 310?" },
  { actor: "seller", move: "COUNTER", amount: 340, text: "For a decisive buyer: 340." },
  { actor: "buyer", move: "OFFER", amount: 320, text: "Meet me at 320 and it's a deal." },
  { actor: "seller", move: "ACCEPT", amount: 320, text: "Deal. 320 tokens. A good suit is cut, not bought." },
];

/**
 * Live: read-only view of your sales agent's current negotiation.
 * INTEGRATION SLOT: pass `theatre` (the real <NegotiationTheatre readOnly />) to replace the placeholder.
 */
export function LivePanel({ theatre }: { theatre?: React.ReactNode }) {
  if (isRealCommerce && !theatre) return <OwnerLiveRoom />;
  return <PlaceholderLive theatre={theatre} />;
}

function PlaceholderLive({ theatre }: { theatre?: React.ReactNode }) {
  const o = useOwner();
  const [step, setStep] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => setStep((s) => (s >= SCRIPT.length + 2 ? 1 : s + 1)), step >= SCRIPT.length ? 3200 : 2200);
    return () => clearTimeout(t);
  }, [step]);

  if (!o.session) return null;
  const { shop, agent } = o.session;
  const moves = SCRIPT.slice(0, Math.min(step, SCRIPT.length));
  const lastPriced = [...moves].reverse().find((m) => m.amount !== null);
  const sellerLast = [...moves].reverse().find((m) => m.actor === "seller" && m.amount !== null);
  const buyerLast = [...moves].reverse().find((m) => m.actor === "buyer" && m.amount !== null);
  const settled = moves.at(-1)?.move === "ACCEPT";

  if (theatre) return <div data-agent-id="owner-live">{theatre}</div>;

  return (
    <div className="grid gap-4 lg:grid-cols-12" data-agent-id="owner-live">
      <section className="relative overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card lg:col-span-5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-[12px] font-medium text-fg">
            <span className={cn("size-2 rounded-full", settled ? "bg-success" : "animate-pulse bg-[var(--glow-b)]")} />
            {settled ? "Settled" : "Live now"}
          </span>
          <span className="text-[12px] text-muted">Read-only</span>
        </div>
        <div className="mt-8 flex items-center justify-center gap-6">
          <div className="flex flex-col items-center gap-2">
            <div className="relative grid size-[84px] place-items-center">
              {!settled && (
                <span aria-hidden className="absolute inset-0 animate-ping rounded-full opacity-30" style={{ boxShadow: `0 0 0 2px ${shop.theme_color}` }} />
              )}
              {shop.agent_avatar_url ? (
                <span className="relative size-[84px] overflow-hidden rounded-full" style={{ boxShadow: `0 0 0 2px var(--surface), 0 0 0 4px ${shop.theme_color}` }}>
                  <Image src={shop.agent_avatar_url} alt="" fill sizes="84px" className="object-cover" />
                </span>
              ) : (
                <Orb size={84} tint={shop.theme_color} still={settled} />
              )}
            </div>
            <span className="text-[13px] font-medium text-fg">{agent.name}</span>
            <span className="tabular text-[12px] text-muted">{sellerLast ? formatAit(sellerLast.amount!) : "–"}</span>
          </div>
          <div className="h-px w-10 bg-border" />
          <div className="flex flex-col items-center gap-2">
            <span className="grid size-[84px] place-items-center">
              <Orb size={76} still={settled} />
            </span>
            <span className="text-[13px] font-medium text-fg">Tinashe&rsquo;s agent</span>
            <span className="tabular text-[12px] text-muted">{buyerLast ? formatAit(buyerLast.amount!) : "–"}</span>
          </div>
        </div>
        <div className="mt-8 border-t border-border pt-6 text-center">
          <p className="eyebrow">{settled ? "Deal" : "On the table"}</p>
          <Odometer value={lastPriced?.amount ?? 450} className="mt-2 text-[52px] font-medium tracking-[-0.03em] text-fg" />
          <p className="mt-1 text-[13px] text-muted">Navy Slim-Fit Two-Piece · 40R · list 450</p>
        </div>
        <Button variant="secondary" className="mt-6 w-full" disabled title="Coming later">
          <Hand /> Take over
        </Button>
        <p className="mt-3 text-center text-[11px] text-muted">Placeholder: the Negotiation Theatre drops in here.</p>
      </section>

      <section className="rounded-[var(--radius-card)] border border-border bg-surface shadow-card lg:col-span-7">
        <div className="flex items-baseline justify-between border-b border-border px-6 py-4">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">Moves</h3>
          <span className="tabular text-[12px] text-muted">{moves.length} / {SCRIPT.length}</span>
        </div>
        <ol className="flex flex-col gap-0.5 p-3" aria-live="polite">
          <AnimatePresence initial={false}>
            {moves.map((m, i) => (
              <motion.li
                key={i}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn("flex gap-3 rounded-xl px-3 py-2.5", i === moves.length - 1 && "bg-surface-2")}
              >
                <span
                  className="mt-1.5 size-2 shrink-0 rounded-full"
                  style={{ background: m.actor === "seller" ? shop.theme_color : "var(--agent-you-b)" }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[12px] font-medium text-fg">{m.actor === "seller" ? agent.name : "Buyer agent"}</span>
                    <span className="tabular text-[10px] tracking-[0.08em] text-muted">{m.move}</span>
                    {m.amount !== null && <span className="tabular ml-auto text-[13px] font-medium text-fg">{formatAit(m.amount)}</span>}
                  </div>
                  <p className="mt-0.5 text-[13px] leading-snug text-muted">{m.text}</p>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      </section>
    </div>
  );
}
