"use client";
/**
 * Auth session (contracts/api.md §Auth). Stored in localStorage "musika-auth" as
 * `{token, user, room, shop?}`; `room` is `user:{id}` for customers and `shop:{shop_id}` for owners.
 *
 *   import { authHeaders, getSession, login, ownerLogin, logout, useSession } from "@/realtime/session";
 *   fetch(`${apiUrl}/wallet`, { headers: authHeaders() });
 *   const { session, status } = useSession();
 *
 * Mock mode (NEXT_PUBLIC_MOCK_API=1) needs no login: `getSession()` returns a demo identity.
 * Real mode: `ensureSession()` auto-logs in the demo customer when NEXT_PUBLIC_DEMO_AUTOLOGIN=1,
 * otherwise it resolves null and pages that need a user call `useRequireSession()` (→ /login).
 */
import { useEffect } from "react";
import { create } from "zustand";
import { apiUrl, isMockApi } from "@/api/config";

export type SessionUser = { id: string; name: string; phone: string; role: "customer" | "owner" | "admin" | string; shop_id?: string | null };
export type SessionShop = { id: string; slug: string; name: string };
export type AuthSession = { token: string; user: SessionUser; room: string; shop?: SessionShop };

/** Back-compat shape used by the transports. */
export type Session = { token: string | null; userId: string; room: string; user: SessionUser | null; shop?: SessionShop };

const KEY = "musika-auth";
export const DEMO_PHONE = "+263771000001";
export const DEMO_PIN = "1234";
export const demoAutologin = (process.env.NEXT_PUBLIC_DEMO_AUTOLOGIN ?? "0") === "1";

type Status = "unknown" | "signed-in" | "signed-out" | "signing-in";
type SessionState = { session: AuthSession | null; status: Status; error: string | null };

function read(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<AuthSession>;
    if (!v.token || !v.user?.id) return null;
    return { token: v.token, user: v.user, room: v.room ?? `user:${v.user.id}`, shop: v.shop };
  } catch {
    return null;
  }
}

export const useSessionStore = create<SessionState>()(() => ({ session: null, status: "unknown", error: null }));

let hydrated = false;
function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  const s = read();
  useSessionStore.setState({ session: s, status: s ? "signed-in" : "signed-out" });
  // Another tab signed in/out.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    const next = read();
    if (next?.token !== useSessionStore.getState().session?.token)
      useSessionStore.setState({ session: next, status: next ? "signed-in" : "signed-out" });
  });
}

const OUT_KEY = "musika-signed-out";
function save(s: AuthSession | null) {
  if (typeof window !== "undefined") {
    if (s) window.localStorage.setItem(KEY, JSON.stringify(s));
    else window.localStorage.removeItem(KEY);
    try {
      if (s) window.sessionStorage.removeItem(OUT_KEY);
    } catch {
      /* ignore */
    }
  }
  useSessionStore.setState({ session: s, status: s ? "signed-in" : "signed-out", error: null });
}

export function getAuth(): AuthSession | null {
  hydrate();
  return useSessionStore.getState().session;
}

export function getSession(): Session {
  const s = getAuth();
  if (s) return { token: s.token, userId: s.user.id, room: s.room, user: s.user, shop: s.shop };
  return { token: null, userId: "u_demo", room: "user:u_demo", user: null };
}

export function authHeaders(): Record<string, string> {
  const s = getAuth();
  return s ? { Authorization: `Bearer ${s.token}` } : {};
}

class LoginError extends Error {}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${apiUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok || !j) throw new LoginError(j?.error?.message ?? (res.status === 401 ? "Wrong phone or PIN" : `Sign-in failed (${res.status})`));
  return j;
}

/** POST /auth/login {phone, pin} → customer session (room user:{id}). */
export async function login(phone: string, pin: string): Promise<AuthSession> {
  useSessionStore.setState({ status: "signing-in", error: null });
  try {
    const r = await postJson<{ token: string; user: SessionUser }>("/auth/login", { phone: phone.trim(), pin: pin.trim() });
    const room = r.user.role === "owner" && r.user.shop_id ? `shop:${r.user.shop_id}` : `user:${r.user.id}`;
    const s: AuthSession = { token: r.token, user: r.user, room };
    save(s);
    return s;
  } catch (e) {
    useSessionStore.setState({ status: getAuth() ? "signed-in" : "signed-out", error: (e as Error).message });
    throw e;
  }
}

/** POST /owner/login {shop_slug, pin} → owner session (room shop:{shop_id}). */
export async function ownerLogin(shopSlug: string, pin: string): Promise<AuthSession> {
  useSessionStore.setState({ status: "signing-in", error: null });
  try {
    const r = await postJson<{ token: string; shop: SessionShop; user?: SessionUser }>("/owner/login", { shop_slug: shopSlug, pin: pin.trim() });
    const user: SessionUser = r.user ?? { id: `owner:${r.shop.id}`, name: r.shop.name, phone: "", role: "owner", shop_id: r.shop.id };
    const s: AuthSession = { token: r.token, user, room: `shop:${r.shop.id}`, shop: r.shop };
    save(s);
    return s;
  } catch (e) {
    useSessionStore.setState({ status: getAuth() ? "signed-in" : "signed-out", error: (e as Error).message });
    throw e;
  }
}

/** Sign out. Demo auto-login stays off in this tab until the next explicit sign-in. */
export function logout() {
  try {
    window.sessionStorage.setItem(OUT_KEY, "1");
  } catch {
    /* ignore */
  }
  save(null);
}

const signedOutHere = () => {
  try {
    return window.sessionStorage.getItem(OUT_KEY) === "1";
  } catch {
    return false;
  }
};

let ensuring: Promise<AuthSession | null> | null = null;
/**
 * Real mode: the current session, or (with NEXT_PUBLIC_DEMO_AUTOLOGIN=1) a fresh demo-customer
 * login. Resolves null when nobody is signed in. Mock mode always resolves null.
 */
export function ensureSession(): Promise<AuthSession | null> {
  if (isMockApi || typeof window === "undefined") return Promise.resolve(null);
  const s = getAuth();
  if (s) return Promise.resolve(s);
  if (!demoAutologin || signedOutHere()) return Promise.resolve(null);
  ensuring ??= login(DEMO_PHONE, DEMO_PIN)
    .catch(() => null)
    .finally(() => {
      ensuring = null;
    });
  return ensuring;
}

/** A request came back 401: the token is stale. Drop it (auto-login, if on, picks a new one). */
export function handleUnauthorized() {
  if (!getAuth()) return;
  save(null);
  if (demoAutologin) void ensureSession();
}

/** `{session, status, error}`; hydrates from localStorage on first use. */
export function useSession() {
  useEffect(() => hydrate(), []);
  const session = useSessionStore((s) => s.session);
  const status = useSessionStore((s) => s.status);
  const error = useSessionStore((s) => s.error);
  return { session, status, error, signedIn: !!session };
}

/**
 * For pages that need a signed-in user in real mode (the agent, orders, wallet): auto-login the
 * demo customer if enabled, else send the visitor to /login?next=<this page>. No-op in mock mode.
 */
export function useRequireSession(opts: { role?: "customer" | "owner" } = {}) {
  const { session, status } = useSession();
  const role = opts.role;
  useEffect(() => {
    if (isMockApi || status === "unknown" || status === "signing-in") return;
    if (session && (!role || session.user.role === role || session.user.role === "admin")) return;
    let alive = true;
    void ensureSession().then((s) => {
      if (!alive || (s && (!role || s.user.role === role))) return;
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.assign(`/login?next=${encodeURIComponent(next)}${role === "owner" ? "&as=owner" : ""}`);
    });
    return () => {
      alive = false;
    };
  }, [session, status, role]);
  return { session, status };
}
