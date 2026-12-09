"use client";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, Info, Loader2, MessageSquareText, RefreshCw, Smartphone } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { isRealCommerce, useCommerceReady, useOnboarding } from "@/commerce/hooks";
import { SignInNote } from "./WalletView";
import type { CaimexAccountStatus } from "@/commerce/types";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";
import { Skeleton } from "./bits";
import { Odometer } from "./Odometer";

const formatLocal = (digits: string) =>
  digits
    .slice(0, 9)
    .replace(/^(\d{2})(\d{0,3})(\d{0,4}).*/, (_, a, b, c) => [a, b, c].filter(Boolean).join(" "));

/** +263 phone input: country prefix chip + national number, formatted as you type. */
export function PhoneInput({ value, onChange, id }: { value: string; onChange: (digits: string) => void; id?: string }) {
  return (
    <div className="flex h-14 items-center overflow-hidden rounded-2xl border border-border bg-surface transition-colors focus-within:border-fg">
      <span className="tabular flex h-full items-center gap-2 border-r border-border bg-surface-2 px-4 text-[15px] text-fg">
        <span className="text-[11px] font-semibold tracking-[0.08em] text-muted">ZW</span>+263
      </span>
      <input
        id={id}
        inputMode="tel"
        autoComplete="tel-national"
        placeholder="77 412 0388"
        value={formatLocal(value)}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").replace(/^0/, "").slice(0, 9))}
        className="tabular h-full min-w-0 flex-1 bg-transparent px-4 text-[18px] tracking-[0.02em] text-fg outline-none placeholder:text-muted"
        data-agent-id="welcome-phone"
      />
    </div>
  );
}

const TOPUPS = [
  { usd: 2, ait: 200 },
  { usd: 5, ait: 500 },
  { usd: 10, ait: 1000 },
];

/** /welcome: phone-first onboarding (POST /onboard), Caimex account state, first MockPay EcoCash top-up. */
export function WelcomeFlow() {
  const ready = useCommerceReady();
  const ob = useOnboarding();
  const [digits, setDigits] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [usd, setUsd] = useState(5);
  const [err, setErr] = useState<string | null>(null);
  const phone = ob.phone || (digits ? `+263 ${formatLocal(digits)}` : "");

  if (!ready)
    return (
      <div className="mx-auto max-w-[560px] px-5 py-16">
        <Skeleton className="h-[520px]" />
      </div>
    );

  return (
    <div className="relative isolate mx-auto max-w-[560px] overflow-x-clip px-5 pb-40 pt-12 md:pt-20">
      <div
        aria-hidden
        className="absolute left-1/2 top-10 -z-10 size-[420px] -translate-x-1/2 rounded-full opacity-[0.12] blur-3xl"
        style={{ background: "var(--musika-glow)" }}
      />
      <Orb size={64} />
      <h1 className="mt-8 font-display text-[48px] leading-[1] text-fg md:text-[64px]">
        Mhoro.
        <span className="block italic text-muted">Let&rsquo;s set you up.</span>
      </h1>
      <p className="mt-4 text-[16px] leading-relaxed text-muted">
        Just your phone number. It&rsquo;s your musika account and your own Caimex AI account, in one.
      </p>

      {isRealCommerce && !ob.signedIn && <SignInNote />}

      {/* step 1: phone + name */}
      <section className="mt-10" aria-labelledby="step-account">
        <StepLabel n={1} id="step-account" done={!!ob.caimex}>
          Your number
        </StepLabel>
        {!ob.caimex ? (
          <form
            className="mt-4 flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (digits.length < 9 || !name.trim()) return;
              setSubmitting(true);
              setErr(null);
              try {
                // Real API: send E.164 without spaces, the same form the backend stores phones in.
                await ob.onboard(isRealCommerce ? `+263${digits}` : `+263 ${formatLocal(digits)}`, name.trim());
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "Something went wrong. Try again.");
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <label htmlFor="welcome-phone" className="sr-only">
              Phone number
            </label>
            <PhoneInput id="welcome-phone" value={digits} onChange={setDigits} />
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your first name"
              autoComplete="given-name"
              aria-label="Your first name"
              className="h-14 rounded-2xl border border-border bg-surface px-4 text-[17px] text-fg outline-none transition-colors placeholder:text-muted focus:border-fg"
              data-agent-id="welcome-name"
            />
            <Button type="submit" size="lg" className="mt-2" disabled={digits.length < 9 || !name.trim() || submitting} data-agent-id="welcome-continue">
              {submitting ? <Loader2 className="animate-spin" /> : <ArrowRight />}
              {submitting ? "Creating your Caimex account…" : "Continue"}
            </Button>
            <p className="flex gap-2 text-[12px] text-muted">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              {isRealCommerce
                ? "Demo (MockPay rail): a number ending in 0409 already has a Caimex account; 0503 queues the SMS; 0000 sends no SMS."
                : "Demo: a number ending in 000 already has a Caimex account; ending in 111, the SMS fails first time."}
            </p>
            {err && (
              <p role="alert" className="text-[13px] text-danger" data-agent-id="welcome-error">
                {err}
              </p>
            )}
          </form>
        ) : (
          <CaimexStatus
            name={ob.name}
            phone={ob.phone}
            status={ob.caimex.status}
            sent={ob.caimex.credentials_sent}
            resending={resending}
            onResend={async () => {
              setResending(true);
              try {
                await ob.resend();
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "Couldn't resend");
              }
              setResending(false);
            }}
            onReset={ob.reset}
          />
        )}
      </section>

      {/* step 2: first top-up */}
      <section className="mt-12 scroll-mt-24" id="topup" aria-labelledby="step-topup">
        <StepLabel n={2} id="step-topup" done={ob.topup.status === "paid"}>
          Add tokens with EcoCash
        </StepLabel>
        <AnimatePresence mode="wait" initial={false}>
          {ob.topup.status === "pending" ? (
            <motion.div key="pending" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <EcoCashPrompt usd={ob.topup.usd} phone={phone || "+263 77 412 0388"} />
            </motion.div>
          ) : ob.topup.status === "paid" ? (
            <motion.div
              key="paid"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-4 rounded-[20px] border border-border bg-surface p-6 text-center shadow-card"
              data-agent-id="topup-paid"
            >
              <motion.span
                className="mx-auto grid size-12 place-items-center rounded-full bg-success text-white"
                initial={{ scale: 0.4 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 380, damping: 18 }}
              >
                <Check className="size-5" strokeWidth={3} />
              </motion.span>
              <p className="tabular mt-4 text-[28px] font-medium text-success">+{formatAit(ob.topup.ait)} AIT</p>
              <p className="mt-1 text-[13px] text-muted">
                Paid US${ob.topup.usd.toFixed(2)} · invoice {ob.topup.invoice_id}
              </p>
              <div className="mt-6 border-t border-border pt-5">
                <p className="eyebrow">Balance</p>
                <Odometer value={ob.balance} className="mt-2 text-[40px] font-medium text-fg" />
              </div>
              <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Button asChild variant="agent">
                  <Link href="/agent" data-agent-id="welcome-start">
                    <Orb size={18} still /> Meet your agent
                  </Link>
                </Button>
                <Button asChild variant="secondary">
                  <Link href="/wallet">Open wallet</Link>
                </Button>
              </div>
            </motion.div>
          ) : (
            <motion.div key="choose" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-4">
              <div role="radiogroup" aria-label="Top-up amount" className="grid grid-cols-3 gap-2">
                {TOPUPS.map((t) => (
                  <button
                    key={t.usd}
                    type="button"
                    role="radio"
                    aria-checked={usd === t.usd}
                    onClick={() => setUsd(t.usd)}
                    data-agent-id={`topup-${t.usd}`}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-2xl border py-4 transition-colors",
                      usd === t.usd ? "border-accent bg-accent text-accent-fg" : "border-border bg-surface text-fg hover:border-border-strong",
                    )}
                  >
                    <span className="tabular text-[20px] font-medium">${t.usd}</span>
                    <span className={cn("tabular text-[12px]", usd === t.usd ? "opacity-70" : "text-muted")}>{formatAit(t.ait)} AIT</span>
                  </button>
                ))}
              </div>
              <Button size="lg" className="mt-4 w-full" onClick={async () => {
                  setErr(null);
                  try {
                    await ob.startTopup(usd);
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : "Top-up failed");
                  }
                }}
                data-agent-id="topup-ecocash"
              >
                <Smartphone /> Pay ${usd.toFixed(2)} with EcoCash
              </Button>
              {ob.topup.status === "failed" && (
                <p role="alert" className="mt-3 text-center text-[13px] text-danger">
                  The EcoCash payment didn&rsquo;t go through. Nothing was charged. Try again.
                </p>
              )}
              {err && ob.caimex && (
                <p role="alert" className="mt-3 text-center text-[13px] text-danger">
                  {err}
                </p>
              )}
              <p className="mt-3 text-center text-[12px] text-muted">
                MockPay in the demo: same flow and events as Paynow, no real money moves.
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}

function StepLabel({ n, id, done, children }: { n: number; id: string; done: boolean; children: React.ReactNode }) {
  return (
    <h2 id={id} className="flex items-center gap-3 text-[15px] font-medium text-fg">
      <span
        className={cn(
          "tabular grid size-6 place-items-center rounded-full text-[12px]",
          done ? "bg-success text-white" : "border border-border-strong text-muted",
        )}
      >
        {done ? <Check className="size-3.5" strokeWidth={3} /> : n}
      </span>
      {children}
    </h2>
  );
}

function CaimexStatus({
  name,
  phone,
  status,
  sent,
  resending,
  onResend,
  onReset,
}: {
  name: string;
  phone: string;
  status: CaimexAccountStatus;
  sent: boolean | null;
  resending: boolean;
  onResend: () => void;
  onReset: () => void;
}) {
  const elsewhere = status === "exists_elsewhere";
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-4 rounded-[20px] border border-border bg-surface p-5 shadow-card"
      data-agent-id="caimex-status"
      data-status={status}
    >
      <div className="flex items-start gap-4">
        <span
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-full",
            elsewhere ? "bg-surface-2 text-fg" : sent ? "bg-accent text-accent-fg" : "border border-danger text-danger",
          )}
        >
          {elsewhere ? <Info className="size-4" /> : <MessageSquareText className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium text-fg">
            {elsewhere
              ? "This number already has a Caimex account"
              : sent
                ? `Check your SMS, ${name}.`
                : "We couldn't send the SMS"}
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">
            {elsewhere
              ? "You can use AIT across the marketplace. Plans are managed on caimex.ai, so the Exchange stays off for you."
              : sent
                ? `Your Caimex AI account is ready. The login is on its way to ${phone}.`
                : `Your account exists, but the login didn't reach ${phone}.`}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="tabular rounded-full bg-surface-2 px-2.5 py-1 text-[11px] text-muted">
              caimex · {status.replace("_", " ")}
            </span>
            {status !== "exists_elsewhere" && !isRealCommerce && (
              <span className="tabular rounded-full bg-[color-mix(in_oklab,var(--success)_12%,transparent)] px-2.5 py-1 text-[11px] text-success">
                +100 AIT welcome
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
        <button type="button" onClick={onReset} className="text-[13px] text-muted hover:text-fg">
          Use another number
        </button>
        {!elsewhere && (
          <Button variant="ghost" size="sm" onClick={onResend} disabled={resending} data-agent-id="caimex-resend">
            {resending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {sent ? "Didn't get it?" : "Resend SMS"}
          </Button>
        )}
      </div>
    </motion.div>
  );
}

/** "Approve the prompt on your phone": a calm mock of the EcoCash USSD push. */
function EcoCashPrompt({ usd, phone }: { usd: number; phone: string }) {
  return (
    <div className="mt-4 flex flex-col items-center rounded-[20px] border border-border bg-surface px-6 py-8 text-center shadow-card" data-agent-id="topup-pending">
      <div className="relative">
        <span aria-hidden className="absolute inset-0 animate-ping rounded-[22px] border border-border-strong opacity-40" />
        <div className="relative w-[200px] rounded-[22px] border border-border-strong bg-[#0C0A09] p-4 text-left text-white shadow-pop">
          <p className="text-[10px] uppercase tracking-[0.12em] text-white/50">EcoCash</p>
          <p className="mt-2 text-[13px] leading-snug">
            Pay <span className="tabular">USD {usd.toFixed(2)}</span> to MUSIKA AI?
          </p>
          <p className="mt-1 text-[12px] text-white/60">Enter PIN to approve.</p>
          <div className="mt-3 flex gap-1.5">
            {[0, 1, 2, 3].map((i) => (
              <motion.span
                key={i}
                className="size-2 rounded-full bg-white/70"
                animate={{ opacity: [0.25, 1, 0.25] }}
                transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.18 }}
              />
            ))}
          </div>
        </div>
      </div>
      <p className="mt-7 text-[17px] font-medium text-fg">Approve the prompt on your phone</p>
      <p className="mt-1 text-[13px] text-muted">We sent it to {phone}. Waiting for EcoCash…</p>
      <Loader2 className="mt-4 size-4 animate-spin text-muted" />
    </div>
  );
}
