"use client";
/**
 * Agent Store client (backend: app/agentstore/router.py, notes in backend/NOTES-AGENTSTORE.md).
 * Real mode: REST against NEXT_PUBLIC_API_URL with the customer session. Mock mode (NEXT_PUBLIC_MOCK_API=1):
 * a static catalogue plus an in-memory "purchase" so the pages still render and click through.
 */
import { apiUrl, isMockApi } from "@/api/config";
import { authHeaders, ensureSession, handleUnauthorized } from "@/realtime/session";
import { MOCK_AGENTS } from "./mock";

export type Pricing = "one_time" | "monthly";

export type StoreAgent = {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  category: string;
  developer: { id: string; name: string };
  developer_name: string;
  price_ait: number;
  pricing: Pricing;
  icon: string;
  color: string;
  image_url: string;
  rating: number;
  reviews: number;
  installs: number;
  skills: string[];
  voice_id: string;
  sample_prompts: string[];
  languages: string[];
  featured: boolean;
  status: string;
};

export type Purchase = {
  id: string;
  purchase_id: string;
  listing_id: string;
  approval_id: string | null;
  amount: number;
  status: "pending" | "installed" | "rejected";
  live: boolean;
  active: boolean;
  created_at: string | null;
  paid_at: string | null;
  expires_at: string | null;
  ledger_n: number | null;
  agent?: StoreAgent;
};

export type StoreApproval = { id: string; kind: "agent"; ref_id: string; amount: number; summary: string; status: string };

export type DevAgent = StoreAgent & { system_prompt_addon: string; sales: number; gross_ait: number; earnings_ait: number };
export type DevSummary = {
  agents: DevAgent[];
  sales: number;
  gross_ait: number;
  earnings_ait: number;
  account: string;
  commission_rate: number;
};

export type ListingInput = {
  name: string;
  tagline: string;
  description: string;
  category: string;
  developer_name?: string;
  price_ait: number;
  pricing: Pricing;
  icon: string;
  color: string;
  system_prompt_addon: string;
  skills: string[];
  sample_prompts: string[];
  languages: string[];
  voice_id?: string;
};

export const CATEGORIES = ["Shopping", "Language", "Business", "Farming", "Events", "Education", "Finance", "Tech", "Other"];

export class StoreError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<T> {
  if (init.auth) await ensureSession();
  const res = await fetch(`${apiUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.auth ? authHeaders() : {}),
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const j = (await res.json().catch(() => null)) as (T & { error?: { code?: string; message?: string } }) | null;
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    throw new StoreError(res.status, j?.error?.code ?? "http_error", j?.error?.message ?? `Request failed (${res.status})`);
  }
  return j as T;
}

// ── mock state (mock mode only) ─────────────────────────────────────────────────────────────────
const mock = {
  purchases: new Map<string, Purchase>(),
  active: null as string | null,
  published: [] as DevAgent[],
};
const nowIso = () => new Date().toISOString();

// ── API ─────────────────────────────────────────────────────────────────────────────────────────
export async function listAgents(params: { category?: string; q?: string } = {}): Promise<{ agents: StoreAgent[]; categories: string[] }> {
  if (isMockApi) {
    const q = params.q?.trim().toLowerCase();
    const all = [...MOCK_AGENTS, ...mock.published];
    const agents = all.filter(
      (a) =>
        (!params.category || params.category === "All" || a.category === params.category) &&
        (!q || `${a.name} ${a.tagline} ${a.description} ${a.developer_name} ${a.category}`.toLowerCase().includes(q)),
    );
    return { agents, categories: CATEGORIES.filter((c) => all.some((a) => a.category === c)) };
  }
  const sp = new URLSearchParams();
  if (params.category && params.category !== "All") sp.set("category", params.category);
  if (params.q?.trim()) sp.set("q", params.q.trim());
  return call(`/agent-store${sp.size ? `?${sp}` : ""}`);
}

export async function getAgent(slug: string): Promise<StoreAgent> {
  if (isMockApi) {
    const a = [...MOCK_AGENTS, ...mock.published].find((x) => x.slug === slug);
    if (!a) throw new StoreError(404, "not_found", "No such agent");
    return a;
  }
  return call(`/agent-store/${encodeURIComponent(slug)}`);
}

export async function buyAgent(slug: string): Promise<{ purchase: Purchase; approval: StoreApproval }> {
  if (isMockApi) {
    const a = await getAgent(slug);
    const id = `ap_mock_${slug}`;
    const p: Purchase = {
      id, purchase_id: id, listing_id: a.id, approval_id: `a_${id}`, amount: a.price_ait, status: "pending", live: false,
      active: false, created_at: nowIso(), paid_at: null, expires_at: null, ledger_n: null, agent: a,
    };
    mock.purchases.set(id, p);
    const summary = `${a.name} by ${a.developer_name} for ${a.price_ait} AIT${a.pricing === "monthly" ? " a month" : ""}`;
    return { purchase: p, approval: { id: p.approval_id!, kind: "agent", ref_id: id, amount: a.price_ait, summary, status: "pending" } };
  }
  return call(`/agent-store/${encodeURIComponent(slug)}/buy`, { method: "POST", auth: true });
}

export async function decideAgent(purchaseId: string, decision: "approve" | "reject"): Promise<{ ok: boolean; status: string; purchase: Purchase }> {
  if (isMockApi) {
    const p = mock.purchases.get(purchaseId);
    if (!p) throw new StoreError(404, "not_found", "No such approval");
    const next: Purchase =
      decision === "approve"
        ? { ...p, status: "installed", live: true, paid_at: nowIso() }
        : { ...p, status: "rejected" };
    mock.purchases.set(purchaseId, next);
    return { ok: true, status: decision === "approve" ? "approved" : "rejected", purchase: next };
  }
  return call(`/approvals/agent/${encodeURIComponent(purchaseId)}`, { method: "POST", auth: true, body: JSON.stringify({ decision }) });
}

export async function myAgents(): Promise<{ agents: Purchase[]; active: string | null }> {
  if (isMockApi) {
    const agents = [...mock.purchases.values()]
      .filter((p) => p.status === "installed")
      .map((p) => ({ ...p, active: p.agent?.slug === mock.active }));
    return { agents, active: mock.active };
  }
  const s = await ensureSession();
  if (!s) return { agents: [], active: null };
  return call("/me/agents", { auth: true });
}

export async function activateAgent(slug: string | null): Promise<{ ok: boolean; active: string | null }> {
  if (isMockApi) {
    mock.active = slug;
    return { ok: true, active: slug };
  }
  return slug
    ? call(`/me/agents/${encodeURIComponent(slug)}/activate`, { method: "POST", auth: true })
    : call("/me/agents/deactivate", { method: "POST", auth: true });
}

export async function getWalletBalance(): Promise<number | null> {
  if (isMockApi) return 1000;
  const s = await ensureSession();
  if (!s) return null;
  try {
    return (await call<{ balance: number }>("/wallet", { auth: true })).balance;
  } catch {
    return null;
  }
}

export async function developerAgents(): Promise<DevSummary> {
  if (isMockApi) {
    return { agents: mock.published, sales: 0, gross_ait: 0, earnings_ait: 0, account: "dev:u_demo:wallet", commission_rate: 0.03 };
  }
  return call("/developer/agents", { auth: true });
}

export async function publishAgent(body: ListingInput): Promise<DevAgent> {
  if (isMockApi) {
    const slug = body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";
    const a: DevAgent = {
      ...body, id: `ag_${slug}`, slug, developer: { id: "u_demo", name: body.developer_name || "You" },
      developer_name: body.developer_name || "You", image_url: "", rating: 0, reviews: 0, installs: 0, voice_id: body.voice_id ?? "",
      featured: false, status: "published", sales: 0, gross_ait: 0, earnings_ait: 0,
    };
    mock.published.unshift(a);
    return a;
  }
  return call("/developer/agents", { method: "POST", auth: true, body: JSON.stringify(body) });
}

export async function updateAgent(slug: string, patch: Partial<ListingInput> & { status?: string }): Promise<DevAgent> {
  if (isMockApi) {
    const i = mock.published.findIndex((a) => a.slug === slug);
    if (i < 0) throw new StoreError(404, "not_found", "No such agent");
    mock.published[i] = { ...mock.published[i], ...patch } as DevAgent;
    return mock.published[i];
  }
  return call(`/developer/agents/${encodeURIComponent(slug)}`, { method: "PUT", auth: true, body: JSON.stringify(patch) });
}

export const pricingLabel = (p: Pricing) => (p === "monthly" ? "/ month" : "one-time");
export const formatInstalls = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${n}`);
