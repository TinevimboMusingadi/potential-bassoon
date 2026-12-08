/**
 * Mock hash chain. The real ledger (Lane I, I08) uses SHA-256 on the server; here a fast,
 * synchronous 64-bit hash keeps the demo deterministic and lets "Verify chain" recompute in the browser.
 */
import type { LedgerEntry, LedgerType } from "./types";

export const GENESIS = "0".repeat(16);

/** cyrb53 x2 → 16 hex chars */
function hash64(str: string): string {
  const run = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  };
  return run(7).slice(0, 8) + run(11).slice(0, 8);
}

export function entryHash(e: Omit<LedgerEntry, "hash">): string {
  return hash64([e.prev, e.n, e.ts, e.type, e.from, e.to, e.amount, e.memo].join("|"));
}

export function appendEntry(
  ledger: LedgerEntry[],
  e: { type: LedgerType; from: string; to: string; amount: number; memo: string; ts?: string },
): LedgerEntry {
  const last = ledger[ledger.length - 1];
  const base = {
    n: (last?.n ?? 0) + 1,
    ts: e.ts ?? new Date().toISOString(),
    type: e.type,
    from: e.from,
    to: e.to,
    amount: e.amount,
    memo: e.memo,
    prev: last?.hash ?? GENESIS,
  };
  return { ...base, hash: entryHash(base) };
}

/** api.md GET /ledger/verify */
export function verifyChain(ledger: LedgerEntry[]): { ok: boolean; entries: number; broken_at?: number } {
  let prev = GENESIS;
  for (const e of ledger) {
    const { hash, ...rest } = e;
    if (e.prev !== prev || entryHash(rest) !== hash) return { ok: false, entries: ledger.length, broken_at: e.n };
    prev = hash;
  }
  return { ok: true, entries: ledger.length };
}

export const shortHash = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`;
