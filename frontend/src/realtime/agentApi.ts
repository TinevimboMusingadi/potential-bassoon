"use client";
/**
 * Agent REST calls (contracts/api.md §Agent, §Negotiation & money). In mock mode every call is
 * answered by the in-browser MockServer, which also emits the matching WS events.
 */
import { apiUrl, isMockApi } from "@/api/config";
import { getMockServer } from "@/mock/server";
import { authHeaders, ensureSession, handleUnauthorized } from "./session";

export type TurnRequest = {
  conversation_id?: string;
  text: string;
  mode: "chat" | "voice";
  net: "normal" | "low";
  /** the page the user is on (shared context for the concierge) */
  page?: string;
  device?: "phone" | "stage" | "laptop";
};
export type TurnHandlers = {
  onDelta?: (text: string) => void;
  onTool?: (name: string, args: unknown) => void;
  signal?: AbortSignal;
};
export type TurnDone = { message_id: string; conversation_id: string; text?: string };

export class AgentApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Make sure a JWT exists (auto-login in demo mode) before an authenticated call. */
async function authed(): Promise<Record<string, string>> {
  await ensureSession();
  return authHeaders();
}

function check401(res: Response) {
  if (res.status === 401) handleUnauthorized();
}

async function post<T>(path: string, body: unknown, init?: RequestInit): Promise<T> {
  const res = await fetch(`${apiUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...(await authed()) },
    body: JSON.stringify(body),
    ...init,
  });
  if (!res.ok) {
    check401(res);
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
    headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(await authed()) },
    body: JSON.stringify({ device: "phone", ...req }),
    signal: h.signal,
  });
  if (!res.ok || !res.body) {
    check401(res);
    const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new AgentApiError(res.status, j?.error?.message ?? res.statusText);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  let failure: string | null = null;
  let done: TurnDone = { message_id: "", conversation_id: req.conversation_id ?? "" };
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    buf += value;
    let i: number;
    buf = buf.replace(/\r\n/g, "\n");
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      let data = "";
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).replace(/^ /, "");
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
      else if (event === "error") failure = String(json.message ?? json.code ?? "turn_failed");
    }
  }
  if (failure && !done.message_id) throw new AgentApiError(502, failure);
  return done;
}

/** POST /approvals/{kind}/{ref_id} */
export function decideApproval(kind: "escrow" | "exchange" | "agent", refId: string, decision: "approve" | "reject") {
  if (isMockApi) return getMockServer().decide(kind as "escrow" | "exchange", refId, decision);
  return post<{ ok: boolean }>(`/approvals/${kind}/${encodeURIComponent(refId)}`, { decision });
}

/** POST /negotiations/{id}/human */
export function negotiationHuman(negotiationId: string, instruction: string) {
  if (isMockApi) return getMockServer().human(negotiationId, instruction);
  return post<{ ok: boolean }>(`/negotiations/${encodeURIComponent(negotiationId)}/human`, { instruction });
}

/** POST /negotiations {product_id, max_budget, extras?, conversation_id?} (moves stream over WS) */
export function startNegotiation(productId: string, maxBudget: number, opts: { extras?: string[]; conversationId?: string } = {}) {
  if (isMockApi) return getMockServer().startNegotiation(productId, maxBudget);
  return post<{ negotiation_id: string; max_budget?: number; list_price?: number }>(`/negotiations`, {
    product_id: productId,
    max_budget: maxBudget,
    ...(opts.extras?.length ? { extras: opts.extras } : {}),
    ...(opts.conversationId ? { conversation_id: opts.conversationId } : {}),
  });
}

/** POST /agent/tts → audio/mpeg (real mode only; never in low-data mode). */
export async function fetchTts(text: string, voiceId: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(`${apiUrl}/agent/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "audio/mpeg", ...(await authed()) },
    body: JSON.stringify({ text, voice_id: voiceId }),
    signal,
  });
  if (!res.ok) throw new AgentApiError(res.status, "tts_failed");
  return res.blob();
}

export type LiveTokenGemini = {
  provider: "gemini";
  token: string;
  model: string;
  expires_at: string;
  conversation_id: string;
  voice?: string;
  system_instruction?: string;
  /** camelCase LiveConnectConfig: pass as-is to ai.live.connect */
  config: Record<string, unknown>;
};
export type LiveTokenCaimex = {
  provider: "caimex";
  url: string;
  ticket: string;
  expires_in: number;
  conversation_id: string;
  config: { instructions?: string };
};
export type LiveTokenResponse = LiveTokenGemini | LiveTokenCaimex;

/** POST /agent/live-token {conversation_id?, page?, voice?} (Tier A). Single-use, start within 2 min. */
export function liveToken(body: { conversation_id?: string; page?: string; voice?: string } = {}) {
  if (isMockApi) return Promise.reject(new AgentApiError(501, "live_unavailable_in_mock"));
  return post<LiveTokenResponse>(`/agent/live-token`, body);
}

/** POST /agent/live/tool: run a Gemini function call with the same server tools chat uses. */
export function liveTool(body: { conversation_id: string; call_id: string; name: string; args: Record<string, unknown> }) {
  return post<{ call_id: string; name: string; result: unknown }>(`/agent/live/tool`, body);
}

/** POST /agent/live/transcript: one finished live turn → the chat thread (message.user/done, mode live). */
export function liveTranscript(body: { conversation_id: string; role: "user" | "agent"; text: string; device?: string }) {
  return post<{ message_id: string | null }>(`/agent/live/transcript`, body);
}

/** POST /agent/stt (multipart) → {text}. Tier B fallback when the browser has no SpeechRecognition. */
export async function serverStt(audio: Blob, language?: string): Promise<string> {
  const fd = new FormData();
  fd.append("file", audio, audio.type.includes("ogg") ? "speech.ogg" : audio.type.includes("mp4") ? "speech.m4a" : "speech.webm");
  if (language) fd.append("language", language);
  const res = await fetch(`${apiUrl}/agent/stt`, { method: "POST", headers: await authed(), body: fd });
  if (!res.ok) {
    check401(res);
    throw new AgentApiError(res.status, "stt_failed");
  }
  return ((await res.json()) as { text?: string }).text ?? "";
}

/** Absolute URL for a server audio path such as `negotiation.move.audio_url`. */
export const audioUrl = (path: string) => (/^https?:/.test(path) ? path : `${apiUrl}${path}`);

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

/** POST /agent/turn/cancel: the Stop button. The server stops generating and closes the bubble (stopped). */
export async function cancelTurn(conversationId?: string) {
  if (isMockApi) return { ok: true, cancelled: 0 };
  return post<{ ok: boolean; cancelled: number }>(`/agent/turn/cancel`, conversationId ? { conversation_id: conversationId } : {});
}

/** POST /negotiations/{id}/stop: end a live negotiation cleanly (or refund a deal still waiting for approval). */
export async function stopNegotiation(negotiationId: string) {
  if (isMockApi) return { ok: true, status: "walked" };
  return post<{ ok: boolean; status: string; stopped?: boolean; refunded?: boolean }>(
    `/negotiations/${encodeURIComponent(negotiationId)}/stop`,
    {},
  );
}

export type PendingApproval = { kind: string; ref_id: string; amount: number; summary: string; status: string; created_at?: string };

/** GET /approvals?status=pending: re-show the Approve card after a reload or on a new device. */
export async function pendingApprovals(): Promise<PendingApproval[]> {
  if (isMockApi) return [];
  const res = await fetch(`${apiUrl}/approvals?status=pending`, { headers: await authed(), cache: "no-store" });
  if (!res.ok) {
    check401(res);
    return [];
  }
  return (await res.json()) as PendingApproval[];
}
