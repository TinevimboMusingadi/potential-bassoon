"use client";
import { ArrowUp, AudioLines, Square } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useNet } from "@/net/network";
import { sendUserText, stopNegotiating, stopTurn, useAgentBusy } from "@/realtime/actions";
import { selectLiveNegotiation, useRealtime } from "@/realtime/store";
import { useVoice } from "@/voice/store";
import { useLiveToggle } from "./useLiveToggle";

/** Chat composer: Enter sends, Shift+Enter breaks a line. The waveform button switches to voice. */
export function Composer({ autoFocus, className }: { autoFocus?: boolean; className?: string }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const net = useNet((s) => s.effective);
  const live = useRealtime(selectLiveNegotiation);
  const setMode = useVoice((s) => s.setUiMode);
  const liveVoice = useLiveToggle();
  const busy = useAgentBusy();

  const placeholder =
    net === "offline"
      ? "Offline: sends when you're back"
      : live
        ? `Coach your agent vs ${live.shop.agent_name}…`
        : "Ask your agent for anything…";

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    if (ref.current) ref.current.style.height = "";
    void sendUserText(t, "chat");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={cn(
        "flex items-end gap-2 rounded-[26px] border border-border bg-surface p-1.5 pl-4 shadow-card transition-[border-color,box-shadow] focus-within:border-border-strong",
        live && "ai-ring",
        className,
      )}
    >
      <label htmlFor="agent-composer" className="sr-only">
        Message your agent
      </label>
      <textarea
        id="agent-composer"
        ref={ref}
        rows={1}
        value={text}
        autoFocus={autoFocus}
        placeholder={placeholder}
        data-agent-id="composer"
        onChange={(e) => {
          setText(e.target.value);
          const el = e.currentTarget;
          el.style.height = "auto";
          el.style.height = `${Math.min(140, el.scrollHeight)}px`;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        className="max-h-[140px] min-h-[40px] flex-1 resize-none bg-transparent py-[9px] text-[15px] leading-[22px] text-fg outline-none placeholder:text-muted"
      />
      {!text.trim() && (busy.turn || busy.speaking || busy.negotiation) ? (
        <button
          type="button"
          aria-label={busy.turn || busy.speaking ? "Stop the agent" : "Stop negotiating"}
          title={busy.turn || busy.speaking ? "Stop" : `Stop negotiating with ${live?.shop.agent_name ?? "the shop"}`}
          onClick={() => {
            if (busy.turn || busy.speaking) void stopTurn();
            else if (live) void stopNegotiating(live.id);
          }}
          data-agent-id="composer-stop"
          className="grid size-10 shrink-0 place-items-center rounded-full bg-fg text-bg transition-transform active:scale-95"
        >
          <Square className="size-[14px] fill-current" strokeWidth={2.25} />
        </button>
      ) : text.trim() ? (
        <button
          type="submit"
          aria-label="Send"
          data-agent-id="composer-send"
          className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-fg transition-transform active:scale-95"
        >
          <ArrowUp className="size-[18px]" strokeWidth={2.25} />
        </button>
      ) : (
        <button
          type="button"
          aria-label={liveVoice.tierA ? "Talk live" : "Switch to voice"}
          onClick={() => {
            setMode("voice");
            // Tier A: one tap opens a hands-free Gemini Live session (inside the user gesture).
            if (liveVoice.tierA && !liveVoice.active) void liveVoice.toggle();
          }}
          data-agent-id="composer-voice"
          className="grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] border-transparent text-accent-fg [background:linear-gradient(var(--accent),var(--accent))_padding-box,var(--musika-glow)_border-box] transition-transform active:scale-95"
        >
          <AudioLines className="size-[18px]" strokeWidth={2} />
        </button>
      )}
    </form>
  );
}
