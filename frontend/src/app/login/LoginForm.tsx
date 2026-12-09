"use client";
import { motion } from "framer-motion";
import { LoaderCircle, LogOut, Store, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isMockApi } from "@/api/config";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DEMO_PHONE, DEMO_PIN, login, logout, ownerLogin, useSession } from "@/realtime/session";
import { Orb } from "@/visuals/Orb";

type ShopOption = { slug: string; name: string; agent_name: string; logo_url: string };

const field =
  "h-12 w-full rounded-2xl border border-border bg-surface px-4 text-[15px] text-fg outline-none transition-[border-color,box-shadow] placeholder:text-muted focus:border-border-strong focus:shadow-[0_0_0_4px_color-mix(in_oklab,var(--glow-b)_14%,transparent)]";

export function LoginForm({ next, initialTab, shops }: { next: string | null; initialTab: "customer" | "owner"; shops: ShopOption[] }) {
  const router = useRouter();
  const { session } = useSession();
  const [tab, setTab] = useState<"customer" | "owner">(initialTab);
  const [phone, setPhone] = useState(DEMO_PHONE);
  const [pin, setPin] = useState("");
  const [slug, setSlug] = useState(shops[0]?.slug ?? "harare-tailoring");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const s = tab === "owner" ? await ownerLogin(slug, pin) : await login(phone, pin);
      router.replace(next ?? (s.user.role === "owner" ? "/owner" : "/agent"));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-var(--header-h))] w-full max-w-[440px] flex-col justify-center px-5 py-10">
      <div className="flex flex-col items-center text-center">
        <div className="relative">
          <div aria-hidden className="bg-glow absolute inset-0 -z-10 scale-150 rounded-full opacity-[0.16] blur-3xl" />
          <Orb size={72} />
        </div>
        <h1 className="mt-4 font-display text-[44px] leading-[1.02] text-fg">Welcome back</h1>
        <p className="mt-2 text-[15px] text-muted">Sign in and your agent picks up where you left off.</p>
      </div>

      {session && (
        <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-[13px]">
          <span className="truncate text-muted">
            Signed in as <span className="font-medium text-fg">{session.shop?.name ?? (session.user.name || session.user.phone)}</span>
          </span>
          <button type="button" onClick={logout} className="inline-flex items-center gap-1.5 text-muted hover:text-fg" data-agent-id="login-sign-out">
            <LogOut className="size-3.5" /> Sign out
          </button>
        </div>
      )}

      <div role="tablist" aria-label="Account type" className="relative mt-7 grid grid-cols-2 rounded-full bg-surface-2 p-1">
        {(["customer", "owner"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              setTab(t);
              setError(null);
            }}
            data-agent-id={`login-tab-${t}`}
            className={cn(
              "relative z-10 flex h-9 items-center justify-center gap-1.5 rounded-full text-[13px] font-medium transition-colors",
              tab === t ? "text-fg" : "text-muted hover:text-fg",
            )}
          >
            {tab === t && (
              <motion.span layoutId="login-tab" className="absolute inset-0 -z-10 rounded-full bg-surface shadow-card" transition={{ type: "spring", stiffness: 500, damping: 40 }} />
            )}
            {t === "customer" ? <User className="size-3.5" /> : <Store className="size-3.5" />}
            {t === "customer" ? "Customer" : "Shop owner"}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="mt-5 flex flex-col gap-3" data-agent-id="login-form">
        {tab === "customer" ? (
          <label className="flex flex-col gap-1.5">
            <span className="eyebrow">Phone</span>
            <input
              className={field}
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+263 77 000 0000"
              data-agent-id="login-phone"
              required
            />
          </label>
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="eyebrow">Shop</span>
            <select className={cn(field, "appearance-none")} value={slug} onChange={(e) => setSlug(e.target.value)} data-agent-id="login-shop">
              {shops.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name} · {s.agent_name}
                </option>
              ))}
              {!shops.length && <option value="harare-tailoring">Harare Tailoring Co.</option>}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="eyebrow">PIN</span>
          <input
            className={cn(field, "tabular tracking-[0.3em]")}
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            maxLength={8}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            placeholder="••••"
            data-agent-id="login-pin"
            required
          />
        </label>
        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="agent" size="lg" className="mt-2 w-full" disabled={busy || !pin || isMockApi} data-agent-id="login-submit">
          {busy && <LoaderCircle className="animate-spin" />}
          Sign in
        </Button>
      </form>

      <p className="mt-5 text-center text-[12px] leading-relaxed text-muted">
        {isMockApi ? (
          "Demo mode: no sign-in needed. Set NEXT_PUBLIC_MOCK_API=0 to use the real backend."
        ) : (
          <>
            Demo: customer Tine <span className="tabular text-fg">{DEMO_PHONE}</span> · PIN <span className="tabular text-fg">{DEMO_PIN}</span>. Shop owners: any shop · PIN{" "}
            <span className="tabular text-fg">1234</span>. A new phone number creates an account.
          </>
        )}
      </p>
    </div>
  );
}
