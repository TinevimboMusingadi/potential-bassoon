"use client";
/**
 * Agent REST calls (contracts/api.md §Agent, §Negotiation & money). In mock mode every call is
 * answered by the in-browser MockServer, which also emits the matching WS events.
 */
import { apiUrl, isMockApi } from "@/api/config";
import { getMockServer } from "@/mock/server";
import { authHeaders } from "./session";

export type TurnRequest = { conversation_id?: string; text: string; mode: "chat" | "voice"; net: "normal" | "low" };
export type TurnHandlers = {
  onDelta?: (text: string) => void;
  onTool?: (name: string, args: unknown) => void;
  signal?: AbortSignal;
};
export type TurnDone = { message_id: string; conversation_id: string };

class AgentApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function post<T>(path: string, body: unknown, init?: RequestInit): Promise<T> {
  const res = await fetch(`${apiUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...authHeaders() },
    body: JSON.stringify(body),
    ...init,
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new AgentApiError(res.status, j?.error?.message ?? res.statusText);
  }
  return (await res.json()) as T;
}

/**
 * POST /agent/turn → SSE (`delta {text}` · `tool {name,args}` · `done {message_id, conversation_id}`).
 * Everything is also broadcast over WS, so the UI renders from the store; handlers are optional.
 */
export async function agentTurn(req: TurnRequest, h: TurnHandlers = {}): Promise<TurnDone> {
  if (isMockApi) return getMockServer().turn(req, h);
  const res = await fetch(`${apiUrl}/agent/turn`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...authHeaders() },
    body: JSON.stringify(req),
    signal: h.signal,
  });
  if (!res.ok || !res.body) throw new AgentApiError(res.status, res.statusText);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  let done: TurnDone = { message_id: "", conversation_id: req.conversation_id ?? "" };
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    buf += value;
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      let data = "";
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      let json: Record<string, unknown> = {};
      try {
        json = data ? JSON.parse(data) : {};
      } catch {
        continue;
      }
      if (event === "delta") h.onDelta?.(String(json.text ?? ""));
      else if (event === "tool") h.onTool?.(String(json.name), json.args);
      else if (event === "done") done = json as TurnDone;
    }
  }
  return done;
}

/** POST /approvals/{kind}/{ref_id} */
export function decideApproval(kind: "escrow" | "exchange", refId: string, decision: "approve" | "reject") {
  if (isMockApi) return getMockServer().decide(kind, refId, decision);
  return post<{ ok: boolean }>(`/approvals/${kind}/${encodeURIComponent(refId)}`, { decision });
}

/** POST /negotiations/{id}/human */
export function negotiationHuman(negotiationId: string, instruction: string) {
  if (isMockApi) return getMockServer().human(negotiationId, instruction);
  return post<{ ok: boolean }>(`/negotiations/${encodeURIComponent(negotiationId)}/human`, { instruction });
}

/** POST /negotiations */
export function startNegotiation(productId: string, maxBudget: number) {
  if (isMockApi) return getMockServer().startNegotiation(productId, maxBudget);
  return post<{ negotiation_id: string }>(`/negotiations`, { product_id: productId, max_budget: maxBudget });
}

/** POST /agent/tts → audio/mpeg (real mode only; never in low-data mode). */
export async function fetchTts(text: string, voiceId: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(`${apiUrl}/agent/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "audio/mpeg", ...authHeaders() },
    body: JSON.stringify({ text, voice_id: voiceId }),
    signal,
  });
  if (!res.ok) throw new AgentApiError(res.status, "tts_failed");
  return res.blob();
}

/** POST /agent/live-token (Gemini Live, Tier A). */
export function liveToken() {
  if (isMockApi) return Promise.reject(new AgentApiError(501, "live_unavailable_in_mock"));
  return post<{ token: string; model: string; expires_at: string }>(`/agent/live-token`, {});
}

/** GET /health, returning the round-trip in ms. */
export async function pingHealth(signal?: AbortSignal): Promise<number> {
  const t0 = performance.now();
  if (isMockApi) await getMockServer().health();
  else {
    const res = await fetch(`${apiUrl}/health`, { cache: "no-store", signal });
    if (!res.ok) throw new AgentApiError(res.status, "health_failed");
  }
  return performance.now() - t0;
}
