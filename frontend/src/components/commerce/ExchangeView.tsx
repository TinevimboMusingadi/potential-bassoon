"use client";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ExternalLink, Loader2, MessageSquareText, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { isRealCommerce, useCommerceReady, useExchange, useOwner } from "@/commerce/hooks";
import type { ExchangeOrder, ExchangeQuote } from "@/commerce/types";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import { PageIntro, Skeleton } from "./bits";
import s from "./commerce.module.css";
import { ExchangeStepper } from "./ExchangeStepper";
import { Odometer } from "./Odometer";
import { PlanCard } from "./PlanCard";

function useCountdown(iso?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [iso]);
  const left = iso ? Math.max(0, Date.parse(iso) - now) : 0;
  return { left, label: `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}` };
}

/** /exchange: AIT → Caimex Builder plan (PLAN §11). `source="shop"` spends the signed-in owner's shop earnings. */
export function ExchangeView({ source = "customer" }: { source?: "customer" | "shop" }) {
  const ready = useCommerceReady();
  const ex = useExchange();
  const owner = useOwner();
  const fromShop = source === "shop" && !!owner.session;
  const balance = fromShop ? owner.balance : ex.walletBalance;
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const order = ex.order;
  const blocked = ex.caimex?.status === "exists_elsewhere";

  return (
    <div className="mx-auto max-w-[1120px] px-5 pb-36 pt-10 md:px-8 md:pt-16">
      {fromShop && (
        <Link href="/owner?tab=earnings" className="group mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
          <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" /> Back to {owner.session?.shop.name}
        </Link>
      )}
      <PageIntro
        eyebrow="Exchange"
        title={
          <>
            Turn tokens into <span className="italic">AI.</span>
          </>
        }
        aside={
          ready && (
            <div className="rounded-2xl border border-border bg-surface px-5 py-4 shadow-card" data-agent-id="exchange-balance">
              <p className="eyebrow">{fromShop ? `${owner.session?.shop.name} earnings` : "Your balance"}</p>
              <Odometer value={balance} className="mt-2 text-[28px] font-medium text-fg" />
            </div>
          )
        }
      >
        {fromShop
          ? "Cash your shop's sales into a Caimex plan on your own account, to run your agent on your own compute."
          : "Spend AIT on a Caimex Builder plan that lives on your own Caimex account, signed in with your phone number."}
      </PageIntro>

      {!ready ? (
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[460px]" />
          ))}
        </div>
      ) : blocked ? (
        <div className="mt-12 rounded-[var(--radius-card)] border border-border bg-surface p-8 text-center shadow-card">
          <p className="font-display text-[32px] text-fg">Your number already has a Caimex account.</p>
          <p className="mx-auto mt-3 max-w-md text-sm text-muted">
            We can only buy plans for accounts created through musika. Keep using AIT in the marketplace, and manage your plan on caimex.ai.
          </p>
          <Button asChild variant="secondary" className="mt-6">
            <a href="https://caimex.ai" target="_blank" rel="noreferrer">
              Open caimex.ai <ExternalLink />
            </a>
          </Button>
        </div>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          {!order ? (
            <motion.div
              key="plans"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mt-12 grid gap-4 md:grid-cols-3"
            >
              {ex.plans.map((p) => (
                <PlanCard
                  key={p.slug}
                  plan={p}
                  featured={p.slug === "starter"}
                  busy={busy === p.slug}
                  disabled={!!busy}
                  onSelect={async () => {
                    setBusy(p.slug);
                    setErr(null);
                    try {
                      await ex.requestQuote(p.slug, fromShop ? "shop" : "customer");
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : "Couldn't get a quote");
                    } finally {
                      setBusy(null);
                    }
                  }}
                />
              ))}
            </motion.div>
          ) : (
            <motion.div key="flow" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-12">
              <ExchangeFlow
                order={order}
                quote={ex.quote}
                balance={balance}
                onApprove={ex.approve}
                onClose={ex.clear}
              />
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {err && !order && (
        <p role="alert" className="mt-6 text-[14px] text-danger" data-agent-id="exchange-error">
          {err}
        </p>
      )}

      {ready && isRealCommerce && ex.plans.length === 0 && (
        <p className="mt-6 text-[14px] text-muted">Plans are unavailable right now. Try again in a moment.</p>
      )}

      {ready && !isRealCommerce && (
        <label className="mt-10 flex w-fit items-center gap-2 text-[11px] text-muted opacity-30 transition-opacity hover:opacity-100 focus-within:opacity-100">
          <input
            type="checkbox"
            checked={ex.simulateFailure}
            onChange={(e) => ex.setSimulateFailure(e.target.checked)}
            data-agent-id="dev-exchange-fail"
          />
          Dev: simulate Caimex 402 (failed → refunded)
        </label>
      )}
    </div>
  );
}

function ExchangeFlow({
  order,
  quote,
  balance,
  onApprove,
  onClose,
}: {
  order: ExchangeOrder;
  quote: ExchangeQuote | null;
  balance: number;
  onApprove: () => Promise<void>;
  onClose: () => void;
}) {
  const { left, label } = useCountdown(order.status === "quoted" ? quote?.expires_at : undefined);
  const [approving, setApproving] = useState(false);
  const expired = order.status === "quoted" && left <= 0;
  const short = balance < order.ait_cost && order.status === "quoted";
  const final = order.status === "completed" || order.status === "refunded";

  return (
    <div className="grid gap-6 md:grid-cols-12 md:gap-10">
      {/* the morph stage */}
      <div className="studio relative grid min-h-[360px] place-items-center overflow-hidden rounded-[22px] border border-border md:col-span-6 md:min-h-[460px]">
        <CoinToCard order={order} />
      </div>

      <div className="flex flex-col md:col-span-6 md:py-4">
        <p className="eyebrow">Caimex {order.plan.name}</p>
        <h2 className="mt-3 text-[30px] font-semibold leading-[1.1] tracking-[-0.03em] text-fg md:text-[36px]" aria-live="polite">
          {order.status === "quoted" && "Approve the exchange"}
          {order.status === "held" && "Tokens held"}
          {order.status === "purchasing" && "Buying your plan…"}
          {order.status === "completed" && `${order.plan.name} plan active`}
          {order.status === "failed" && "Caimex couldn't complete it"}
          {order.status === "refunded" && "Refunded. Nothing was charged."}
        </h2>

        <div className="mt-8">
          <ExchangeStepper status={order.status} />
        </div>

        {order.status === "quoted" && quote && (
          <div className="mt-8 rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-card" data-agent-id="exchange-approval">
            <dl className="grid grid-cols-2 gap-y-3 text-[14px]">
              <dt className="text-muted">Plan</dt>
              <dd className="text-right text-fg">
                {order.plan.name} · US${order.plan.price_usd}
              </dd>
              <dt className="text-muted">Exchange fee</dt>
              <dd className="tabular text-right text-fg">5%</dd>
              <dt className="text-muted">You pay</dt>
              <dd className="tabular text-right text-[20px] font-medium text-fg">{formatAit(order.ait_cost)} AIT</dd>
            </dl>
            <div className="mt-5 flex items-center gap-3">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-fg transition-[width] duration-1000 ease-linear" style={{ width: `${(left / 600000) * 100}%` }} />
              </div>
              <span className="tabular text-[12px] text-muted" data-agent-id="quote-expiry">
                {expired ? "Expired" : `Quote expires in ${label}`}
              </span>
            </div>
            {short && <p className="mt-4 text-[13px] text-danger">Not enough AIT. Top up first, then try again.</p>}
            <div className="mt-5 flex gap-2">
              <Button
                className="flex-1"
                size="lg"
                disabled={expired || short || approving}
                data-agent-id="exchange-approve"
                onClick={async () => {
                  setApproving(true);
                  await onApprove();
                  setApproving(false);
                }}
              >
                {approving && <Loader2 className="animate-spin" />}
                {expired ? "Quote expired" : `Approve ${formatAit(order.ait_cost)} AIT`}
              </Button>
              <Button variant="ghost" size="lg" onClick={onClose} data-agent-id="exchange-cancel">
                {expired ? "New quote" : "Not now"}
              </Button>
            </div>
            <p className="mt-3 text-center text-[12px] text-muted">Agents can suggest an exchange. Only you can approve it.</p>
          </div>
        )}

        {(order.status === "held" || order.status === "purchasing") && (
          <p className="mt-8 text-[14px] text-muted">
            Your {formatAit(order.ait_cost)} AIT is locked, not spent. If Caimex says no, it comes straight back.
          </p>
        )}

        {order.status === "completed" && (
          <div className="mt-8 flex items-start gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-card" data-agent-id="exchange-sms">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-fg">
              <MessageSquareText className="size-4" />
            </span>
            <div>
              <p className="text-[15px] font-medium text-fg">Check your SMS from Caimex</p>
              <p className="mt-1 text-[13px] text-muted">
                Sign in at caimex.ai with your phone number. Your {order.plan.name} plan is already there. Ref {order.order_id}.
              </p>
            </div>
          </div>
        )}

        {(order.status === "failed" || order.status === "refunded") && order.error && (
          <p className="mt-8 text-[14px] text-muted">{order.error}</p>
        )}

        {final && (
          <div className="mt-6">
            <Button variant="secondary" onClick={onClose} data-agent-id="exchange-done">
              {order.status === "refunded" ? <RotateCcw /> : null}
              {order.status === "refunded" ? "Try again" : "Done"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The AIT coin morphs into the Caimex plan card (PLAN-PRODUCT §3.4). */
function CoinToCard({ order }: { order: ExchangeOrder }) {
  const reduce = useReducedMotion();
  const card = order.status === "completed";
  const refunded = order.status === "failed" || order.status === "refunded";
  const spinning = order.status === "purchasing" && !reduce;
  return (
    <div className="relative grid place-items-center">
      {!card && !refunded && (
        <motion.span
          aria-hidden
          className="absolute size-[220px] rounded-full bg-glow opacity-20 blur-3xl"
          animate={spinning ? { scale: [1, 1.15, 1] } : { scale: 1 }}
          transition={{ duration: 1.6, repeat: spinning ? Infinity : 0 }}
        />
      )}
      {spinning && (
        <motion.span
          aria-hidden
          className="absolute size-[164px] rounded-full border-[1.5px] border-dashed border-[var(--glow-b)] opacity-70"
          animate={{ rotate: 360 }}
          transition={{ duration: 6, repeat: Infinity, ease: "linear" }}
        />
      )}
      <motion.div
        layout
        className={cn(
          "relative overflow-hidden",
          card ? "rounded-[20px] border border-[rgb(255_255_255_/_0.12)] bg-[#0C0A09] text-white shadow-pop" : refunded ? "rounded-full bg-surface-2 border border-border" : cn(s.coin, "rounded-full"),
        )}
        initial={false}
        animate={{ width: card ? 300 : 136, height: card ? 188 : 136, scale: spinning ? [1, 1.04, 1] : 1 }}
        transition={
          spinning
            ? { scale: { duration: 1.2, repeat: Infinity, ease: "easeInOut" }, default: { type: "spring", stiffness: 260, damping: 26 } }
            : { type: "spring", stiffness: 260, damping: 26 }
        }
      >
        <AnimatePresence mode="wait" initial={false}>
          {card ? (
            <motion.div
              key="card"
              className="absolute inset-0 flex flex-col justify-between p-5"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.25 }}
            >
              <span aria-hidden className="absolute -right-10 -top-14 size-40 rounded-full bg-glow opacity-60 blur-2xl" />
              <div className="relative flex items-center justify-between">
                <span className="text-[13px] font-semibold tracking-[-0.01em]">caimex</span>
                <span className="rounded-full border border-white/20 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em]">Active</span>
              </div>
              <div className="relative">
                <p className="font-display text-[34px] leading-none">{order.plan.name}</p>
                <p className="tabular mt-2 text-[11px] text-white/60">
                  Builder plan · US${order.plan.price_usd} · {order.order_id}
                </p>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="coin"
              className="absolute inset-0 grid place-items-center"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
            >
              <div className={cn("text-center", refunded ? "text-fg" : "text-white")}>
                <p className="tabular text-[26px] font-semibold leading-none tracking-[-0.02em]">{formatAit(order.ait_cost)}</p>
                <p className="mt-1 text-[11px] font-semibold tracking-[0.18em] opacity-80">AIT</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
