"use client";
/**
 * Push-to-talk: hold the button (pointer/touch) or hold Space. Pressing barge-ins (cancels the
 * agent's speech). Interim words land in `useVoice().interim` for live captions; on release the
 * final transcript goes to `onFinal`.
 *
 *   const ptt = usePushToTalk({ onFinal: (t) => sendUserText(t, "voice") });
 *   <button {...ptt.bind}>Hold to talk</button>
 */
import type * as React from "react";
import { useCallback, useEffect, useRef } from "react";
import { attachMic, detachMic } from "./levels";
import { useVoice } from "./store";
import { createRecognizer, type Recognizer } from "./stt-browser";
import { getTtsPlayer } from "./tts-player";

const isAndroid = () => typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);

export function usePushToTalk({ onFinal, enabled = true, spaceKey = true }: { onFinal: (text: string) => void; enabled?: boolean; spaceKey?: boolean }) {
  const rec = useRef<Recognizer | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const holding = useRef(false);
  const final = useRef(onFinal);
  useEffect(() => {
    final.current = onFinal;
  }, [onFinal]);

  const releaseMic = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    detachMic();
  };

  const start = useCallback(() => {
    if (!enabled || holding.current) return;
    holding.current = true;
    getTtsPlayer().cancel(); // barge-in
    const v = useVoice.getState();
    v.set({ listening: true, interim: "", notice: null, thinking: false });
    rec.current = createRecognizer({
      onInterim: (t) => useVoice.getState().set({ interim: t }),
      onFinal: (t) => {
        useVoice.getState().set({ listening: false });
        releaseMic();
        rec.current = null;
        if (t) final.current(t);
        else useVoice.getState().set({ interim: "", notice: "Didn't catch that. Hold the button while you speak." });
      },
      onError: (code) =>
        useVoice.getState().set({
          listening: false,
          notice: code === "not-allowed" ? "Microphone blocked. Allow it in the browser, or type instead." : "Voice hiccup. Try again, or type instead.",
        }),
    });
    if (!rec.current) {
      holding.current = false;
      v.set({ listening: false, notice: "Voice isn't available in this browser. Type instead." });
      return;
    }
    try {
      rec.current.start();
    } catch {
      /* already started */
    }
    // A second mic stream for the Orb's level. Android Chrome can't share the mic with STT.
    if (!isAndroid() && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        .then((s) => {
          if (!holding.current) return s.getTracks().forEach((t) => t.stop());
          stream.current = s;
          attachMic(s);
        })
        .catch(() => {});
    }
  }, [enabled]);

  const stop = useCallback(() => {
    if (!holding.current) return;
    holding.current = false;
    rec.current?.stop();
    releaseMic();
  }, []);

  const cancel = useCallback(() => {
    holding.current = false;
    rec.current?.abort();
    rec.current = null;
    releaseMic();
    useVoice.getState().set({ listening: false, interim: "" });
  }, []);

  // Hold Space anywhere except in text fields.
  useEffect(() => {
    if (!spaceKey || !enabled) return;
    const typing = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName));
    };
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || typing(e)) return;
      e.preventDefault();
      start();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e)) return;
      e.preventDefault();
      stop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [spaceKey, enabled, start, stop]);

  useEffect(() => cancel, [cancel]);

  const bind = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      start();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    // Keyboard users: Enter/Space on the focused button toggles hold.
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
        e.preventDefault();
        start();
      }
    },
    onKeyUp: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        stop();
      }
    },
  };

  return { bind, start, stop, cancel };
}
