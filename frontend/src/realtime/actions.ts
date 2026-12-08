"use client";
/**
 * User intents → API calls. One entry point for typed and spoken input:
 *   sendUserText("Don't go above 320", "voice")
 * - offline → queued in the outbox (sent when back online)
 * - "approve" / "reject" with a pending approval → POST /approvals/{kind}/{ref}
 * - during a live negotiation → POST /negotiations/{id}/human
 * - otherwise → POST /agent/turn (SSE); the reply arrives over WS into the store
 */
import { enqueue, flush, type OutboxItem } from "@/net/queue";
import { useNet } from "@/net/network";
import { useVoice } from "@/voice/store";
import { agentTurn, decideApproval, negotiationHuman } from "./agentApi";
import { selectLiveNegotiation, selectPendingApproval, useRealtime, type Approval } from "./store";

const APPROVE = /\b(approve|approved|i approve|confirm(?:ed)?)\b/i;
const REJECT = /\b(reject|decline|don'?t approve|do not approve)\b/i;

export function isApproveWord(text: string) {
  return APPROVE.test(text) && !/\b(don'?t|do not|not)\b/i.test(text) && text.trim().split(/\s+/).length <= 5;
}

export async function decide(a: Pick<Approval, "key" | "kind" | "ref_id">, decision: "approve" | "reject") {
  const rt = useRealtime.getState();
  rt.localApproval(a.key, "submitting");
  try {
    const res = await decideApproval(a.kind, a.ref_id, decision);
    rt.localApproval(a.key, res.ok ? (decision === "approve" ? "approved" : "rejected") : "pending");
    if (decision === "approve" && typeof navigator !== "undefined") navigator.vibrate?.(30);
  } catch {
    rt.localApproval(a.key, "pending");
  }
}

async function runTurn(text: string, mode: "chat" | "voice", localId: string) {
  const rt = useRealtime.getState();
  const net = useNet.getState().effective;
  useVoice.getState().set({ thinking: true });
  // If the live socket is down, render the SSE stream directly so the reply still shows.
  let fallbackId: string | null = null;
  await agentTurn(
    { text, mode, net: net === "low" ? "low" : "normal", conversation_id: rt.conversationId ?? undefined },
    {
      onDelta: (d) => {
        const s = useRealtime.getState();
        if (s.connection === "open") return;
        fallbackId ??= `sse-${Date.now()}`;
        s.apply({
          id: s.lastEventId + 1,
          type: "message.delta",
          room: "local",
          ts: new Date().toISOString(),
          data: { conversation_id: s.conversationId ?? "local", message_id: fallbackId, role: "customer_agent", agent_id: "customer", text_delta: d },
        });
      },
    },
  ).finally(() => {
    const m = useRealtime.getState().messages[localId];
    if (m?.pending) useRealtime.getState().localPatch(localId, { pending: false });
  });
}

export async function sendUserText(raw: string, mode: "chat" | "voice") {
  const text = raw.trim();
  if (!text) return;
  const rt = useRealtime.getState();
  const offline = useNet.getState().effective === "offline" || (typeof navigator !== "undefined" && !navigator.onLine);

  if (offline) {
    const localId = rt.localUserMessage({ text, mode, queued: true });
    await enqueue({ text, mode, localId });
    return;
  }

  const pending = selectPendingApproval(rt);
  if (pending && (isApproveWord(text) || REJECT.test(text))) {
    const id = rt.localUserMessage({ text, mode });
    rt.localPatch(id, { pending: false });
    await decide(pending, isApproveWord(text) ? "approve" : "reject");
    return;
  }

  const live = selectLiveNegotiation(rt);
  if (live) {
    const id = rt.localUserMessage({ text, mode, toNegotiation: live.id });
    try {
      await negotiationHuman(live.id, text);
    } finally {
      useRealtime.getState().localPatch(id, { pending: false });
    }
    return;
  }

  const localId = rt.localUserMessage({ text, mode });
  try {
    await runTurn(text, mode, localId);
  } catch {
    useVoice.getState().set({ thinking: false });
    useRealtime.getState().localPatch(localId, { pending: false, queued: true });
    await enqueue({ text, mode, localId });
  }
}

let outboxBound = false;
/** Flush the outbox now and whenever the browser comes back online. */
export function bindOutbox() {
  if (outboxBound || typeof window === "undefined") return;
  outboxBound = true;
  const send = async (item: OutboxItem) => {
    const s = useRealtime.getState();
    if (s.messages[item.localId]) s.localPatch(item.localId, { queued: false, pending: true });
    else s.localUserMessage({ text: item.text, mode: item.mode });
    await runTurn(item.text, item.mode, item.localId);
  };
  const go = () => void flush(send);
  window.addEventListener("online", () => setTimeout(go, 400));
  go();
}
