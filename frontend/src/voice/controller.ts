"use client";
/**
 * Glue between the event stream and the voice: speaks new agent lines (sentence by sentence as
 * deltas stream in), speaks negotiation moves in each agent's voice and acks them with
 * `tts.done`, keeps the tier chip current, and clears "thinking" when the agent responds.
 * Mount once on the agent screen: `useVoiceController()`.
 */
import { useEffect } from "react";
import { isMockApi } from "@/api/config";
import { useNet } from "@/net/network";
import { onRealtimeEvent, sendRealtime } from "@/realtime/connection";
import { useRealtime } from "@/realtime/store";
import { useVoice, type Speaker } from "./store";
import { sttSupported } from "./stt-browser";
import { selectTier } from "./tierSelector";
import { getTtsPlayer } from "./tts-player";

const YOUR_AGENT: Omit<Speaker, "voice_id"> = { kind: "customer", name: "Your agent" };

export function useVoiceController() {
  const net = useNet((s) => s.effective);

  // Tier + TTS engine follow the network.
  useEffect(() => {
    let alive = true;
    void selectTier(net).then((c) => {
      if (!alive) return;
      getTtsPlayer().engine = c.tts;
      useVoice.getState().set({ tier: c.tier, tierReason: c.reason, sttSupported: sttSupported() });
    });
    return () => {
      alive = false;
    };
  }, [net]);

  useEffect(() => {
    const player = getTtsPlayer();
    const spokenUpTo = new Map<string, number>(); // message_id → chars already queued
    const readTimers = new Set<ReturnType<typeof setTimeout>>();

    const speaking = () => {
      const v = useVoice.getState();
      return v.uiMode === "voice" && !v.muted;
    };

    const off = onRealtimeEvent((ev, { replay }) => {
      if (replay) return;
      const voice = useVoice.getState();
      switch (ev.type) {
        case "message.delta": {
          if (voice.thinking) voice.set({ thinking: false });
          if (!speaking()) return;
          const full = useRealtime.getState().messages[ev.data.message_id]?.text ?? "";
          const from = spokenUpTo.get(ev.data.message_id) ?? 0;
          const pending = full.slice(from);
          // Speak complete sentences as soon as they exist; keep the tail for later.
          const m = pending.match(/^[\s\S]*[.!?…](?=\s)/);
          if (m && m[0].trim().length > 18) {
            spokenUpTo.set(ev.data.message_id, from + m[0].length);
            player.speak({ text: m[0].trim(), speaker: { ...YOUR_AGENT, voice_id: "marin" } });
          }
          return;
        }
        case "message.done": {
          if (voice.thinking) voice.set({ thinking: false });
          if (!speaking()) return;
          const from = spokenUpTo.get(ev.data.message_id) ?? 0;
          const rest = ev.data.text.slice(from).trim();
          spokenUpTo.delete(ev.data.message_id);
          if (rest) {
            const speaker: Speaker =
              ev.data.role === "customer_agent"
                ? { ...YOUR_AGENT, voice_id: ev.data.voice_id ?? "marin" }
                : { kind: "store", name: "Shop agent", voice_id: ev.data.voice_id ?? "onyx" };
            player.speak({ text: rest, speaker });
          }
          return;
        }
        case "search.results":
        case "negotiation.started":
          if (voice.thinking) voice.set({ thinking: false });
          return;
        case "negotiation.move": {
          const { negotiation_id, seq, text, actor, voice_id } = ev.data;
          const ack = () => sendRealtime({ type: "tts.done", negotiation_id, seq });
          const low = useNet.getState().effective !== "normal";
          // Low data: moves are narrated as text bubbles; only the outcome is spoken (PLAN §8).
          if (!speaking() || low) {
            // In the mock with nobody speaking, pace moves at reading speed instead of speech speed.
            if (isMockApi) {
              const t = setTimeout(() => {
                readTimers.delete(t);
                ack();
              }, Math.max(1300, text.length * 38));
              readTimers.add(t);
            }
            return;
          }
          const n = useRealtime.getState().negotiations[negotiation_id];
          const speaker: Speaker =
            actor === "buyer"
              ? { ...YOUR_AGENT, voice_id }
              : { kind: "store", name: n?.shop.agent_name ?? "Shop agent", voice_id, tint: n?.shop.theme_color };
          player.speak({ text, speaker, onDone: ack });
          return;
        }
        case "negotiation.settled":
          if (ev.data.status === "settled" && typeof navigator !== "undefined") navigator.vibrate?.(20);
          return;
        case "exchange.status":
          if (ev.data.status === "completed" && typeof navigator !== "undefined") navigator.vibrate?.(30);
          return;
      }
    });

    // Leaving voice mode or muting stops playback.
    const unsub = useVoice.subscribe((s, p) => {
      if ((s.uiMode !== p.uiMode && s.uiMode === "chat") || (s.muted && !p.muted)) player.cancel();
    });
    return () => {
      off();
      unsub();
      for (const t of readTimers) clearTimeout(t);
      player.cancel();
    };
  }, []);
}

