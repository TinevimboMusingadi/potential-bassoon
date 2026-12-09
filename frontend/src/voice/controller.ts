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
import { audioUrl } from "@/realtime/agentApi";
import { onRealtimeEvent, sendRealtime } from "@/realtime/connection";
import { selectLiveNegotiation, useRealtime } from "@/realtime/store";
import { holdLiveMic, isLiveActive } from "./gemini-live";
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
    // Each negotiation line arrives twice: message.done (thread) then negotiation.move (audio +
    // tts.done). A customer-agent message.done is spoken after a short beat unless its move shows up.
    const deferredDone = new Map<string, ReturnType<typeof setTimeout>>();

    // Gemini Live speaks for itself: the TTS player stays out of its way while a live session runs.
    const speaking = () => {
      const v = useVoice.getState();
      return v.uiMode === "voice" && !v.muted && !isLiveActive();
    };
    const later = (fn: () => void, ms: number) => {
      const t = setTimeout(() => {
        readTimers.delete(t);
        fn();
      }, ms);
      readTimers.add(t);
      return t;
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
            player.speak({ text: m[0].trim(), speaker: { ...YOUR_AGENT, voice_id: isMockApi ? "marin" : "nova" } });
          }
          return;
        }
        case "message.done": {
          if (voice.thinking) voice.set({ thinking: false });
          // Live transcripts were already heard; shop lines only speak via negotiation.move.
          if (ev.data.mode === "live" || ev.data.role === "store_agent" || ev.data.stopped) return;
          if (!speaking()) return;
          const { message_id, text, voice_id } = ev.data;
          const key = text.trim();
          deferredDone.set(
            key,
            later(() => {
              deferredDone.delete(key);
              const from = spokenUpTo.get(message_id) ?? 0;
              const rest = text.slice(from).trim();
              spokenUpTo.delete(message_id);
              if (rest && speaking()) player.speak({ text: rest, speaker: { ...YOUR_AGENT, voice_id: voice_id ?? (isMockApi ? "marin" : "nova") } });
            }, isMockApi ? 0 : 250),
          );
          return;
        }
        case "search.results":
        case "negotiation.started":
          if (voice.thinking) voice.set({ thinking: false });
          return;
        case "negotiation.move": {
          const { negotiation_id, seq, text, actor, voice_id, audio_url } = ev.data;
          const dup = deferredDone.get(text.trim());
          if (dup) {
            clearTimeout(dup);
            readTimers.delete(dup);
            deferredDone.delete(text.trim());
          }
          let acked = false;
          const ack = () => {
            if (acked) return;
            acked = true;
            sendRealtime({ type: "tts.done", negotiation_id, seq });
          };
          const v = useVoice.getState();
          const low = useNet.getState().effective !== "normal";
          // Real audio (Caimex TTS in the shop agent's voice) plays in chat and voice mode alike:
          // the live haggle is the show. Low data: text only (PLAN §8).
          const liveOn = isLiveActive();
          // Live voice too: the two agents haggle out loud (the mic to Gemini is held while a line plays).
          const withAudio = !!audio_url && !v.muted && !low;
          if (!withAudio && (!speaking() || low)) {
            // Nobody listening: pace moves at reading speed instead of the server's timeout.
            later(ack, Math.max(1300, text.length * 38));
            return;
          }
          const n = useRealtime.getState().negotiations[negotiation_id];
          const speaker: Speaker =
            actor === "buyer"
              ? { ...YOUR_AGENT, voice_id }
              : { kind: "store", name: n?.shop.agent_name ?? "Shop agent", voice_id, tint: n?.shop.theme_color };
          if (liveOn && withAudio) holdLiveMic(true);
          let released = false;
          const release = () => {
            if (liveOn && withAudio && !released) {
              released = true;
              holdLiveMic(false);
            }
          };
          player.speak({ text, speaker, url: audio_url ? audioUrl(audio_url) : undefined, onDone: () => { release(); ack(); } });
          return;
        }
        case "negotiation.settled":
          if (ev.data.status === "settled" && typeof navigator !== "undefined") navigator.vibrate?.(20);
          if (ev.data.stopped) player.cancel(); // Stop pressed (maybe on another device): silence now
          return;
        case "negotiation.ended":
          if (ev.data.reason === "stopped_by_customer") player.cancel();
          return;
        case "exchange.status":
          if (ev.data.status === "completed" && typeof navigator !== "undefined") navigator.vibrate?.(30);
          return;
      }
    });

    // Leaving voice mode or muting stops playback (negotiation audio keeps playing in chat mode).
    const unsub = useVoice.subscribe((s, p) => {
      if ((s.uiMode !== p.uiMode && s.uiMode === "chat" && !selectLiveNegotiation(useRealtime.getState())) || (s.muted && !p.muted)) player.cancel();
    });
    return () => {
      off();
      unsub();
      for (const t of readTimers) clearTimeout(t);
      player.cancel();
    };
  }, []);
}
