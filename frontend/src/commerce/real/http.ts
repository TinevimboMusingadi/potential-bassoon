"use client";
/**
 * Tiny REST client for the commerce adapter (real backend, NEXT_PUBLIC_MOCK_API=0).
 * - "customer" calls use FE-AGENT's session (`musika-auth`, src/realtime/session.ts).
 * - "owner" calls use a separate key, `musika-owner-auth`, so a customer tab and an owner tab can
 *   be signed in side by side in one browser (the two-tab handover demo).
 */
import { apiUrl } from "@/api/config";
import { authHeaders, getSession } from "@/realtime/session";

export type Who = "customer" | "owner";

export class CommerceApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// ── owner session (musika-owner-auth) ─────────────────────────────────────────────────────────
export const OWNER_KEY = "musika-owner-auth";
export type OwnerAuth = {
  token: string;
  shop: { id: string; slug: string; name: string };
  user: { id: string; name?: string; role: string; shop_id: string | null };
};

export function getOwnerAuth(): OwnerAuth | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(OWNER_KEY);
    const v = raw ? (JSON.parse(raw) as OwnerAuth) : null;
    return v?.token && v.shop?.slug ? v : null;
  } catch {
    return null;
  }
}

export function setOwnerAuth(a: OwnerAuth | null) {
  if (typeof window === "undefined") return;
  if (a) window.localStorage.setItem(OWNER_KEY, JSON.stringify(a));
  else window.localStorage.removeItem(OWNER_KEY);
}

/** The signed-in customer (FE-AGENT's `musika-auth`), or null when there is no real token. */
export function getCustomer(): { id: string; name: string; phone: string; token: string } | null {
  const s = getSession();
  if (!s.token) return null;
  let name = "You";
  let phone = "";
  try {
    const raw = window.localStorage.getItem("musika-auth");
    const v = raw ? (JSON.parse(raw) as { user?: { name?: string; phone?: string } }) : null;
    name = v?.user?.name || name;
    phone = v?.user?.phone || "";
  } catch {
    /* ignore */
  }
  return { id: s.userId, name, phone, token: s.token };
}

function headersFor(who: Who): Record<string, string> {
  if (who === "owner") {
    const a = getOwnerAuth();
    return a ? { Authorization: `Bearer ${a.token}` } : {};
  }
  return authHeaders();
}

export async function call<T>(path: string, opts: { method?: string; body?: unknown; who?: Who } = {}): Promise<T> {
  const who = opts.who ?? "customer";
  let res: Response;
  try {
    res = await fetch(`${apiUrl}${path}`, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers: {
        Accept: "application/json",
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headersFor(who),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new CommerceApiError(0, "network", "Can't reach musika right now. Check your connection.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string }; detail?: unknown } | null;
    const code = body?.error?.code ?? (res.status === 401 ? "unauthorized" : "http_error");
    const message = body?.error?.message ?? (typeof body?.detail === "string" ? body.detail : res.statusText || "Request failed");
    throw new CommerceApiError(res.status, code, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
