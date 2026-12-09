"use client";
import { Check, Copy, MonitorSmartphone, RefreshCw } from "lucide-react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useState } from "react";
import { apiUrl, isMockApi } from "@/api/config";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { authHeaders, ensureSession } from "@/realtime/session";
import { useHydrated } from "@/visuals/env";

type PairCode = { code: string; qr_payload?: string };
type State = { kind: "loading" } | { kind: "ready"; pair: PairCode } | { kind: "signin" } | { kind: "error"; message: string };

/** Codes from POST /auth/pair/new are single-use; refresh well before anyone gets bored. */
const CODE_TTL_MS = 10 * 60_000;

async function newCode(): Promise<PairCode> {
  const res = await fetch(`${apiUrl}/auth/pair/new`, { method: "POST", headers: { Accept: "application/json", ...authHeaders() } });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(j?.error?.message ?? "Couldn't make a code. Try again.");
  }
  return (await res.json()) as PairCode;
}

/**
 * "Pair a screen" (B5): POST /auth/pair/new → the 6 digits, big, plus a QR. The QR opens
 * `<origin>/pair?code=123456`, which pairs a big screen in one scan; the digits are typed at `<origin>/pair`.
 * Used by /pair?as=phone, the AgentDock sheet and /settings.
 */
export function PairPanel({ className, compact }: { className?: string; compact?: boolean }) {
  const hydrated = useHydrated();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [copied, setCopied] = useState(false);

  const make = useCallback(async () => {
    setState({ kind: "loading" });
    if (isMockApi) {
      setState({ kind: "ready", pair: { code: "246810" } });
      return;
    }
    try {
      const s = await ensureSession();
      if (!s) return setState({ kind: "signin" });
      setState({ kind: "ready", pair: await newCode() });
    } catch (e) {
      setState({ kind: "error", message: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    void make();
    const t = setInterval(() => void make(), CODE_TTL_MS);
    return () => clearInterval(t);
  }, [make]);

  const origin = hydrated ? window.location.origin : "";
  const host = hydrated ? window.location.host : "this site";
  const code = state.kind === "ready" ? state.pair.code : null;
  const url = code && origin ? `${origin}/pair?code=${code}` : "";

  return (
    <div className={cn("flex flex-col gap-6", className)} data-agent-id="pair-panel">
      <div className={cn("flex flex-col items-start gap-6", !compact && "sm:flex-row sm:items-center sm:gap-10")}>
        <div className="min-w-0">
          <p className="eyebrow mb-2">Your pairing code</p>
          {state.kind === "signin" ? (
            <Button asChild size="lg">
              <Link href="/login?next=/pair?as=phone">Sign in first</Link>
            </Button>
          ) : state.kind === "error" ? (
            <p role="alert" className="max-w-[320px] text-[15px] text-danger">
              {state.message}
            </p>
          ) : (
            <p
              data-agent-id="pair-code-display"
              aria-live="polite"
              aria-label={code ? `Pairing code ${code.split("").join(" ")}` : "Making a code"}
              className={cn(
                "tabular whitespace-nowrap font-mono font-medium leading-none tracking-[0.18em] text-fg",
                compact ? "text-[48px]" : "text-[56px] sm:text-[72px]",
                !code && "animate-pulse text-muted",
              )}
            >
              {code ? `${code.slice(0, 3)} ${code.slice(3)}` : "··· ···"}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void make()} data-agent-id="pair-new-code">
              <RefreshCw /> New code
            </Button>
            {code && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(code).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
              </Button>
            )}
          </div>
        </div>
        <div
          className={cn(
            "grid shrink-0 place-items-center rounded-[20px] border border-border bg-white p-3 shadow-card",
            compact ? "size-[148px]" : "size-[168px] sm:size-[188px]",
          )}
          aria-label={url ? "QR code: scan with the big screen's camera to pair it" : undefined}
          role={url ? "img" : undefined}
        >
          {url ? (
            <QRCodeSVG value={url} size={compact ? 124 : 164} level="M" bgColor="#FFFFFF" fgColor="#0A0A0B" className="h-full w-full" />
          ) : (
            <div className="shimmer size-full rounded-[12px] bg-neutral-100" />
          )}
        </div>
      </div>
      <ol className="grid gap-3 text-[15px] text-muted">
        <li className="flex gap-3">
          <Step n={1} />
          <span>
            On the big screen, open <span className="font-mono text-fg">{host}/pair</span>
          </span>
        </li>
        <li className="flex gap-3">
          <Step n={2} />
          <span>Type these six digits (or scan the QR with that device).</span>
        </li>
        <li className="flex gap-3">
          <Step n={3} />
          <span>
            The screen follows your agent: what it browses and every negotiation, live.{" "}
            <MonitorSmartphone className="inline size-4 align-[-3px] text-fg" strokeWidth={1.75} />
          </span>
        </li>
      </ol>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span className="tabular grid size-6 shrink-0 place-items-center rounded-full border border-border text-[12px] font-medium text-fg">
      {n}
    </span>
  );
}
