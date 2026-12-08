"use client";
import { ArrowLeft, ArrowRight, MonitorSmartphone, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { apiUrl, isMockApi } from "@/api/config";
import { Wordmark } from "@/components/Wordmark";
import { Button } from "@/components/ui/button";
import { authHeaders, getAuth } from "@/realtime/session";

const STORAGE_KEY = "musika-auth";

type PairResult = { token: string; room: string; user: { id: string; name: string; phone: string; role: string } };

async function errorOf(res: Response, fallback: string) {
  const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return j?.error?.message ?? fallback;
}

/**
 * Pairing (contracts: POST /auth/pair/new on the phone → {code}; POST /auth/pair {code} on the stage
 * → {token, room}). `as="stage"`: enter the code, store the session, open /stage.
 * `as="phone"`: show a fresh code for the projector to enter.
 */
export function PairClient({ as }: { as: "stage" | "phone" }) {
  return (
    <div className="dark min-h-dvh bg-bg text-fg">
      <div className="mx-auto flex min-h-dvh max-w-[720px] flex-col px-6 py-8">
        <div className="flex items-center justify-between">
          <Wordmark />
          <Link
            href={as === "phone" ? "/" : "/pair?as=phone"}
            className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-fg"
          >
            {as === "phone" ? (
              <>
                <ArrowLeft className="size-3.5" /> Back to the market
              </>
            ) : (
              <>This is my phone</>
            )}
          </Link>
        </div>
        <div className="flex flex-1 flex-col justify-center py-16">
          {isMockApi ? <MockNote /> : as === "phone" ? <PhoneCode /> : <StageEnter />}
        </div>
      </div>
    </div>
  );
}

function MockNote() {
  return (
    <div>
      <p className="eyebrow mb-3">Demo mode</p>
      <h1 className="font-display text-[48px] leading-tight">No pairing needed.</h1>
      <p className="mt-4 max-w-[480px] text-muted">
        The mock backend runs inside each browser tab, so the stage plays its own scripted demo.
      </p>
      <Button asChild size="lg" className="mt-8">
        <Link href="/stage">
          Open the stage <ArrowRight />
        </Link>
      </Button>
    </div>
  );
}

function StageEnter() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (c: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/auth/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ code: c }),
      });
      if (!res.ok) throw new Error(await errorOf(res, "That code didn't work. Make a new one on the phone."));
      const r = (await res.json()) as PairResult;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: r.token, user: r.user, room: r.room }));
      // full load: the realtime connection starts fresh as the stage, in the paired user's room
      window.location.assign("/stage");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) void submit(code);
      }}
      data-agent-id="pair-form"
    >
      <p className="eyebrow mb-3">Pair this screen</p>
      <h1 className="font-display text-[56px] leading-[1.05]">Enter the code from your phone.</h1>
      <p className="mt-4 max-w-[520px] text-[17px] text-muted">
        On the phone, tap the <MonitorSmartphone className="inline size-4 align-[-2px]" /> button next to your agent and
        read out the six digits.
      </p>
      <input
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="Pairing code"
        data-agent-id="pair-code"
        value={code}
        onChange={(e) => {
          const c = e.target.value.replace(/\D/g, "").slice(0, 6);
          setCode(c);
          if (c.length === 6) void submit(c);
        }}
        placeholder="000000"
        className="mt-10 h-24 w-full max-w-[420px] rounded-[20px] border border-border bg-surface px-6 font-mono text-[56px] tracking-[0.3em] text-fg outline-none placeholder:text-border-strong focus:border-border-strong"
      />
      <div className="mt-5 flex items-center gap-4">
        <Button type="submit" size="lg" disabled={busy || code.length !== 6}>
          {busy ? "Pairing…" : "Pair"}
        </Button>
        {error && (
          <span role="alert" className="text-[14px] text-danger">
            {error}
          </span>
        )}
      </div>
      {getAuth() && (
        <p className="mt-10 text-[14px] text-muted">
          This browser is already signed in.{" "}
          <Link href="/stage" className="text-fg underline underline-offset-4">
            Open the stage with this account
          </Link>
        </p>
      )}
    </form>
  );
}

function PhoneCode() {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const make = useCallback(async () => {
    setError(null);
    setCode(null);
    if (!getAuth()) {
      setError("signin");
      return;
    }
    try {
      const res = await fetch(`${apiUrl}/auth/pair/new`, {
        method: "POST",
        headers: { Accept: "application/json", ...authHeaders() },
      });
      if (!res.ok) throw new Error(await errorOf(res, "Couldn't make a code. Try again."));
      setCode(((await res.json()) as { code: string }).code);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void make(), [make]);
  const host = typeof window !== "undefined" ? window.location.host : "";
  return (
    <div>
      <p className="eyebrow mb-3">Pair a screen</p>
      <h1 className="font-display text-[48px] leading-[1.05]">Show your agent on the big screen.</h1>
      <p className="mt-4 max-w-[520px] text-[17px] text-muted">
        On the projector, open <span className="font-mono text-fg">{host}/pair</span> and enter this code. The screen
        then follows your agent: what it browses, and every negotiation, out loud.
      </p>
      {error === "signin" ? (
        <Button asChild size="lg" className="mt-10">
          <Link href="/login?next=/pair?as=phone">Sign in first</Link>
        </Button>
      ) : error ? (
        <p role="alert" className="mt-10 text-danger">
          {error}
        </p>
      ) : (
        <p
          data-agent-id="pair-code-display"
          className="mt-10 font-mono text-[72px] font-medium tracking-[0.25em] text-fg"
          aria-live="polite"
        >
          {code ?? "······"}
        </p>
      )}
      <Button variant="secondary" size="sm" className="mt-6" onClick={() => void make()}>
        <RefreshCw /> New code
      </Button>
    </div>
  );
}
