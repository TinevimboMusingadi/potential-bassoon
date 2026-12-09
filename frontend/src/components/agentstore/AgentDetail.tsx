"use client";
import { ArrowLeft, Check, Download, Languages, LoaderCircle, Lock, MessageSquareQuote, ShieldCheck, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Skeleton } from "@/components/commerce/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import {
  activateAgent,
  buyAgent,
  decideAgent,
  formatInstalls,
  getAgent,
  getWalletBalance,
  myAgents,
  pricingLabel,
  StoreError,
  type StoreAgent,
  type StoreApproval,
} from "./api";
import { AgentIcon, Rating } from "./AgentCard";

type Phase =
  | { k: "idle" }
  | { k: "buying" }
  | { k: "approval"; approval: StoreApproval; busy?: "approve" | "reject" }
  | { k: "rejected" }
  | { k: "installed"; active: boolean; busy?: boolean };

export function AgentDetail({ slug }: { slug: string }) {
  const [agent, setAgent] = useState<StoreAgent | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [err, setErr] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);

  const refreshOwned = useCallback(async () => {
    const mine = await myAgents().catch(() => null);
    const p = mine?.agents.find((x) => x.agent?.slug === slug);
    if (p) setPhase({ k: "installed", active: p.active });
  }, [slug]);

  useEffect(() => {
    getAgent(slug)
      .then(setAgent)
      .catch((e) => (e instanceof StoreError && e.status === 404 ? setNotFound(true) : setErr((e as Error).message)));
    void refreshOwned();
    void getWalletBalance().then(setBalance);
  }, [slug, refreshOwned]);

  const get = async () => {
    setErr(null);
    setPhase({ k: "buying" });
    try {
      const r = await buyAgent(slug);
      setPhase({ k: "approval", approval: r.approval });
    } catch (e) {
      setErr((e as Error).message);
      setPhase({ k: "idle" });
      if (e instanceof StoreError && e.code === "already_owned") void refreshOwned();
    }
  };

  const decide = async (decision: "approve" | "reject") => {
    if (phase.k !== "approval") return;
    setErr(null);
    setPhase({ ...phase, busy: decision });
    try {
      const r = await decideAgent(phase.approval.ref_id, decision);
      if (r.status === "approved") {
        setPhase({ k: "installed", active: false });
        setAgent((a) => (a ? { ...a, installs: a.installs + 1 } : a));
        void getWalletBalance().then(setBalance);
      } else setPhase({ k: "rejected" });
    } catch (e) {
      setErr((e as Error).message);
      setPhase({ ...phase, busy: undefined });
    }
  };

  const use = async (on: boolean) => {
    if (phase.k !== "installed") return;
    setPhase({ ...phase, busy: true });
    try {
      const r = await activateAgent(on ? slug : null);
      setPhase({ k: "installed", active: r.active === slug });
    } catch (e) {
      setErr((e as Error).message);
      setPhase({ ...phase, busy: false });
    }
  };

  if (notFound)
    return (
      <div className="mx-auto max-w-[760px] px-5 py-24 text-center">
        <h1 className="font-display text-[44px] text-fg">Agent not found</h1>
        <Button asChild variant="secondary" className="mt-6">
          <Link href="/agent-store">Back to the Agent Store</Link>
        </Button>
      </div>
    );

  return (
    <div className="mx-auto max-w-[1120px] px-5 pb-36 pt-8 md:px-8 md:pt-12">
      <Link href="/agent-store" className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-fg">
        <ArrowLeft className="size-4" /> Agent Store
      </Link>

      {!agent ? (
        <div className="mt-8 grid gap-6 md:grid-cols-[1fr_360px]">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <>
          {/* header */}
          <header className="mt-6 flex flex-col gap-6 md:flex-row md:items-center">
            <AgentIcon agent={agent} size={112} className="rounded-[26px]" />
            <div className="min-w-0 flex-1">
              <p className="eyebrow">{agent.category}</p>
              <h1 className="mt-1 font-display text-[44px] leading-[1.02] text-fg md:text-[60px]">{agent.name}</h1>
              <p className="mt-2 max-w-2xl text-[16px] leading-relaxed text-muted">{agent.tagline}</p>
              <div className="tabular mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted">
                <span>
                  by <span className="font-medium text-fg">{agent.developer_name}</span>
                </span>
                <Rating value={agent.rating} reviews={agent.reviews} className="text-[13px]" />
                <span className="inline-flex items-center gap-1">
                  <Download className="size-3.5" /> {formatInstalls(agent.installs)} installs
                </span>
                {agent.languages.length > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Languages className="size-3.5" /> {agent.languages.join(" · ")}
                  </span>
                )}
              </div>
            </div>
          </header>

          <div className="mt-10 grid gap-8 md:grid-cols-[1fr_360px]">
            {/* body */}
            <div className="flex flex-col gap-10">
              <section>
                <h2 className="eyebrow">About</h2>
                <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-fg">{agent.description}</p>
              </section>
              {agent.skills.length > 0 && (
                <section>
                  <h2 className="eyebrow">Skills</h2>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {agent.skills.map((s) => (
                      <Badge key={s} variant="outline" className="text-[13px]">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </section>
              )}
              {agent.sample_prompts.length > 0 && (
                <section>
                  <h2 className="eyebrow">Try saying</h2>
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {agent.sample_prompts.map((p) => (
                      <li key={p} className="flex gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4 text-[14px] leading-snug text-fg">
                        <MessageSquareQuote className="mt-0.5 size-4 shrink-0 text-muted" />“{p}”
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section className="rounded-[var(--radius-card)] border border-border bg-surface-2 p-5 text-[13px] leading-relaxed text-muted">
                <p className="flex items-center gap-2 font-medium text-fg">
                  <ShieldCheck className="size-4" /> How agents work on MusikaAI
                </p>
                <p className="mt-2">
                  An installed agent gives your concierge new skills and a new voice. It never moves money: prices come from
                  the marketplace, and every payment still waits for your approval. The developer receives 97% of the price;
                  3% supports the platform.
                </p>
              </section>
            </div>

            {/* purchase panel */}
            <aside className="md:sticky md:top-24 md:self-start">
              <div
                className={cn(
                  "rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card",
                  phase.k === "approval" && "ai-ring",
                )}
                data-agent-id="agent-store-buy-panel"
              >
                <p className="eyebrow">Price</p>
                <p className="tabular mt-2 text-[36px] font-medium tracking-[-0.03em] text-fg">
                  {formatAit(agent.price_ait)}
                  <span className="ml-1.5 text-[14px] font-normal text-muted">AIT {pricingLabel(agent.pricing)}</span>
                </p>
                <p className="tabular text-[12px] text-muted">≈ US${(agent.price_ait * 0.01).toFixed(2)}</p>

                <div className="mt-6">
                  {phase.k === "idle" || phase.k === "buying" || phase.k === "rejected" ? (
                    <>
                      <Button size="lg" className="w-full" onClick={() => void get()} disabled={phase.k === "buying"} data-agent-id="agent-store-get">
                        {phase.k === "buying" ? <LoaderCircle className="animate-spin" /> : null}
                        Get {agent.name}
                      </Button>
                      {phase.k === "rejected" && <p className="mt-3 text-[12px] text-muted">Cancelled. Nothing was charged.</p>}
                      {balance !== null && (
                        <p className="tabular mt-3 text-[12px] text-muted">
                          Wallet: {formatAit(balance)} AIT
                          {balance < agent.price_ait && (
                            <>
                              {" · "}
                              <Link href="/welcome#topup" className="text-fg underline underline-offset-2">
                                Top up
                              </Link>
                            </>
                          )}
                        </p>
                      )}
                    </>
                  ) : phase.k === "approval" ? (
                    <div data-agent-id={`approval-${phase.approval.ref_id}`}>
                      <div className="flex items-start gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-fg">
                          <Lock className="size-[18px]" />
                        </span>
                        <div className="min-w-0">
                          <p className="eyebrow">Approve payment</p>
                          <p className="mt-1 text-[14px] leading-snug text-fg">{phase.approval.summary}</p>
                          <p className="mt-1 text-[12px] text-muted">Nothing moves until you approve.</p>
                        </div>
                      </div>
                      <div className="mt-4 flex gap-2">
                        <Button className="flex-1" disabled={!!phase.busy} onClick={() => void decide("approve")} data-agent-id="agent-store-approve">
                          {phase.busy === "approve" ? <LoaderCircle className="animate-spin" /> : <Check />}
                          Approve {formatAit(phase.approval.amount)}
                        </Button>
                        <Button variant="secondary" disabled={!!phase.busy} onClick={() => void decide("reject")} data-agent-id="agent-store-reject">
                          <X /> Reject
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <p className="flex items-center gap-2 text-[14px] font-medium text-success" data-agent-id="agent-store-installed">
                        <Check className="size-4" /> Installed
                      </p>
                      {phase.active ? (
                        <>
                          <p className="mt-2 text-[13px] text-muted">{agent.name} is powering your concierge.</p>
                          <div className="mt-4 flex gap-2">
                            <Button asChild variant="agent" className="flex-1">
                              <Link href="/agent">
                                <Sparkles /> Talk to it
                              </Link>
                            </Button>
                            <Button variant="secondary" disabled={phase.busy} onClick={() => void use(false)}>
                              Turn off
                            </Button>
                          </div>
                        </>
                      ) : (
                        <Button
                          variant="agent"
                          size="lg"
                          className="mt-4 w-full"
                          disabled={phase.busy}
                          onClick={() => void use(true)}
                          data-agent-id="agent-store-activate"
                        >
                          {phase.busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                          Use with my concierge
                        </Button>
                      )}
                    </div>
                  )}
                  {err && <p className="mt-3 text-[12px] text-danger">{err}</p>}
                </div>

                <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-border pt-5 text-[12px]">
                  <div>
                    <dt className="eyebrow">Developer</dt>
                    <dd className="mt-1 text-fg">{agent.developer_name}</dd>
                  </div>
                  <div>
                    <dt className="eyebrow">Plan</dt>
                    <dd className="mt-1 text-fg">{agent.pricing === "monthly" ? "Monthly, 30 days" : "Yours to keep"}</dd>
                  </div>
                </dl>
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
