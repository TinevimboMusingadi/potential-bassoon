"use client";
import { ArrowLeftRight, Check, Loader2, Lock, Plus, ShieldCheck, ShieldX } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { isRealCommerce, useCommerceReady, useCustomerFuel, useWallet } from "@/commerce/hooks";
import { useCommerce } from "@/commerce/store";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageIntro, Skeleton } from "./bits";
import { LedgerTable } from "./LedgerTable";
import { Odometer } from "./Odometer";

type VerifyState =
  | { phase: "idle" }
  | { phase: "running"; at: number }
  | { phase: "done"; ok: boolean; entries: number; broken_at?: number; zero_sum?: boolean }
  | { phase: "error"; message: string };

/** /wallet: balance odometer, held, hash-chained ledger + "Verify chain" (GET /ledger/verify). */
export function WalletView() {
  const ready = useCommerceReady();
  const w = useWallet();
  const fuel = useCustomerFuel();
  const [verify, setVerify] = useState<VerifyState>({ phase: "idle" });
  const me = `user:${w.me.id}`;
  const authState = useCommerce((s) => s.customerAuth);

  const runVerify = async () => {
    const entries = w.ledger;
    const res = w.verify();
    // Visual sweep: walk the chain oldest → newest while the server answers.
    for (const e of entries) {
      setVerify({ phase: "running", at: e.n });
      await new Promise((r) => setTimeout(r, 70));
    }
    try {
      const r = await res;
      setVerify({ phase: "done", ...r });
    } catch (e) {
      setVerify({ phase: "error", message: e instanceof Error ? e.message : "Couldn't verify" });
    }
  };

  return (
    <div className="mx-auto max-w-[1120px] px-5 pb-36 pt-10 md:px-8 md:pt-16">
      <PageIntro eyebrow="Wallet" title="Your tokens">
        1 AIT = US$0.01. Every movement is written to a hash-chained ledger you can verify.
      </PageIntro>

      {ready && isRealCommerce && authState !== "ok" && <SignInNote expired={authState === "expired"} />}

      {!ready ? (
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          <Skeleton className="h-48 md:col-span-2" />
          <Skeleton className="h-48" />
          <Skeleton className="h-96 md:col-span-3" />
        </div>
      ) : (
        <>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            <section
              className="relative overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card md:col-span-2 md:p-8"
              data-agent-id="wallet-balance"
            >
              <p className="eyebrow">Available</p>
              <Odometer value={w.balance} className="mt-4 text-[56px] font-medium tracking-[-0.03em] text-fg md:text-[80px]" />
              <p className="tabular mt-3 text-[13px] text-muted">≈ US${(w.balance * 0.01).toFixed(2)}</p>
              <div className="mt-8 flex flex-wrap gap-2">
                <Button asChild>
                  <Link href="/welcome#topup" data-agent-id="wallet-topup">
                    <Plus /> Top up with EcoCash
                  </Link>
                </Button>
                <Button asChild variant="secondary">
                  <Link href="/exchange" data-agent-id="wallet-exchange">
                    <ArrowLeftRight /> Exchange for AI
                  </Link>
                </Button>
              </div>
            </section>

            <div className="flex flex-col gap-4">
              <section className="flex-1 rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card" data-agent-id="wallet-held">
                <div className="flex items-center justify-between">
                  <p className="eyebrow">Held in escrow</p>
                  <Lock className="size-4 text-muted" strokeWidth={1.75} />
                </div>
                <Odometer value={w.held} className="mt-3 text-[36px] font-medium text-fg" />
                <p className="mt-2 text-[13px] text-muted">Released to the shop only when you hand over your QR.</p>
                <Link href="/orders" className="mt-3 inline-block text-[13px] text-fg underline-offset-4 hover:underline" data-agent-id="wallet-orders">
                  See orders
                </Link>
              </section>
              {fuel && (
                <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card">
                  <p className="eyebrow">Your agent&rsquo;s fuel</p>
                  <p className="tabular mt-2 text-[20px] font-medium text-fg">
                    ${fuel.remaining_usd} <span className="text-[13px] text-muted">left of ${fuel.budget_usd}</span>
                  </p>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full bg-glow"
                      style={{ width: `${(parseFloat(fuel.remaining_usd ?? "0") / parseFloat(fuel.budget_usd)) * 100}%` }}
                    />
                  </div>
                </section>
              )}
            </div>
          </div>

          <section className="mt-14">
            <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="eyebrow mb-2">Ledger</p>
                <h2 className="text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] text-fg md:text-[32px]">Every token, accounted for</h2>
              </div>
              <div className="flex items-center gap-3">
                {verify.phase === "done" && (
                  <span
                    role="status"
                    className={cn(
                      "inline-flex items-center gap-1.5 text-[13px] font-medium",
                      verify.ok ? "text-success" : "text-danger",
                    )}
                  >
                    {verify.ok ? <ShieldCheck className="size-4" /> : <ShieldX className="size-4" />}
                    {verify.ok
                      ? `Chain intact · ${verify.entries} entries${verify.zero_sum ? " · zero-sum ✓" : ""}`
                      : verify.broken_at
                        ? `Broken at #${verify.broken_at}`
                        : verify.zero_sum === false
                          ? "Ledger doesn't sum to zero"
                          : "Balances don't match the chain"}
                  </span>
                )}
                {verify.phase === "error" && (
                  <span role="alert" className="text-[13px] text-danger">
                    {verify.message}
                  </span>
                )}
                <Button variant="secondary" onClick={runVerify} disabled={verify.phase === "running"} data-agent-id="ledger-verify">
                  {verify.phase === "running" ? <Loader2 className="animate-spin" /> : verify.phase === "done" && verify.ok ? <Check /> : <ShieldCheck />}
                  {verify.phase === "running" ? `Checking #${verify.at}` : "Verify chain"}
                </Button>
              </div>
            </div>
            <LedgerTable ledger={w.ledger} me={me} highlight={verify.phase === "running" ? verify.at : null} />
            <p className="mt-3 text-[12px] text-muted">
              Each entry stores the hash of the one before it. Change any row and every hash after it breaks.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

/** Real mode without a customer session: point to FE-AGENT's /login. */
export function SignInNote({ expired }: { expired?: boolean }) {
  return (
    <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-5 py-4 shadow-card" role="status" data-agent-id="commerce-signin-note">
      <p className="text-[14px] text-fg">{expired ? "Your session expired. Sign in again to see your wallet." : "Sign in to see your wallet and orders."}</p>
      <Button asChild size="sm">
        <Link href="/login" data-agent-id="commerce-signin">
          Sign in
        </Link>
      </Button>
    </div>
  );
}
