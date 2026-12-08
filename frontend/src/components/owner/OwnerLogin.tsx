"use client";
import { ArrowRight, Check, Loader2, Lock } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { isRealCommerce, useOwner } from "@/commerce/hooks";
import { ownerLogin } from "@/commerce/owner-actions";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Orb } from "@/visuals/Orb";

/**
 * POST /owner/login: shop picker + 4-digit PIN. Floor prices load only after this.
 * Real mode stores the owner token under `musika-owner-auth` (separate from the customer's
 * `musika-auth`, so a customer tab and an owner tab can share one browser).
 */
export function OwnerLogin() {
  const { shops, setSession, signIn } = useOwner();
  const [slug, setSlug] = useState("harare-tailoring");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pinRef = useRef<HTMLInputElement>(null);

  const submit = async (p = pin) => {
    if (p.length !== 4) return;
    setBusy(true);
    setError(null);
    if (isRealCommerce) {
      const r = await signIn(slug, p);
      setBusy(false);
      if (!r.ok) {
        setError(r.message);
        setPin("");
        pinRef.current?.focus();
      }
      return;
    }
    const res = await ownerLogin(slug, p);
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      setPin("");
      pinRef.current?.focus();
      return;
    }
    const shop = shops.find((s) => s.slug === slug)!;
    setSession({ shop, agent: res.agent, products: res.products, since: new Date().toISOString() });
  };

  return (
    <div className="mx-auto grid max-w-[1120px] gap-10 px-5 pb-36 pt-10 md:grid-cols-12 md:px-8 md:pt-16">
      <div className="md:col-span-5">
        <p className="eyebrow">For shop owners</p>
        <h1 className="mt-3 font-display text-[48px] leading-[1] text-fg md:text-[64px]">
          Your shop, <span className="italic">your agent.</span>
        </h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted">
          Watch your sales agent negotiate live, hand over orders with a scan, tune its persona and floor prices, and see what it earns.
        </p>
      </div>

      <form
        className="rounded-[22px] border border-border bg-surface p-5 shadow-card md:col-span-7 md:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset>
          <legend className="text-sm font-medium text-fg">Choose your shop</legend>
          <div role="radiogroup" aria-label="Shop" className="mt-3 grid gap-2 sm:grid-cols-2">
            {shops.map((s) => {
              const on = slug === s.slug;
              return (
                <button
                  key={s.slug}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setSlug(s.slug)}
                  data-agent-id={`owner-shop-${s.slug}`}
                  className={cn(
                    "flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors",
                    on ? "border-fg" : "border-border hover:border-border-strong",
                  )}
                >
                  <span className="relative size-10 shrink-0 overflow-hidden rounded-full" style={{ boxShadow: `0 0 0 1.5px ${s.theme_color}` }}>
                    {s.agent_avatar_url ? (
                      <Image src={s.agent_avatar_url} alt="" fill sizes="40px" className="object-cover" />
                    ) : (
                      <Orb size={40} tint={s.theme_color} still />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-fg">{s.name}</span>
                    <span className="block truncate text-[12px] text-muted">Agent {s.agent_name}</span>
                  </span>
                  {on && (
                    <span className="grid size-5 place-items-center rounded-full bg-accent text-accent-fg">
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-8">
          <label htmlFor="owner-pin" className="text-sm font-medium text-fg">
            Owner PIN
          </label>
          <div className="relative mt-3" onClick={() => pinRef.current?.focus()}>
            <div className="flex gap-3" aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className={cn(
                    "grid h-14 flex-1 place-items-center rounded-2xl border bg-surface-2 transition-colors sm:max-w-16",
                    pin.length === i ? "border-fg" : "border-border",
                    error && "border-danger",
                  )}
                >
                  {pin[i] && <span className="size-2.5 rounded-full bg-fg" />}
                </span>
              ))}
            </div>
            <input
              ref={pinRef}
              id="owner-pin"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              value={pin}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                setPin(v);
                setError(null);
                if (v.length === 4) void submit(v);
              }}
              className="absolute inset-0 opacity-0"
              data-agent-id="owner-pin"
            />
          </div>
          <p className={cn("mt-3 flex items-center gap-1.5 text-[12px]", error ? "text-danger" : "text-muted")} role={error ? "alert" : undefined}>
            <Lock className="size-3" />
            {error ?? `Demo PIN for every shop: ${isRealCommerce ? "1234" : "2580"}`}
          </p>
        </div>

        <Button type="submit" size="lg" className="mt-8 w-full" disabled={pin.length !== 4 || busy} data-agent-id="owner-login">
          {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />}
          {busy ? "Signing in" : "Open dashboard"}
        </Button>
      </form>
    </div>
  );
}
