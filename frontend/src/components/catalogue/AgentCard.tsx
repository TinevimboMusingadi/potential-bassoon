"use client";
import { Mic, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiUrl, isMockApi } from "@/api/config";
import type { ShopDetail } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { authHeaders, ensureSession } from "@/realtime/session";
import { Orb } from "@/visuals/Orb";
import { MediaFrame } from "./MediaFrame";

const STYLE_LABEL = { firm: "Holds firm", friendly: "Friendly haggler", flexible: "Flexible on price" } as const;

/** Speak the agent's greeting in its own voice (POST /agent/tts). Null when unavailable (mock mode, no keys). */
async function voiceSample(text: string, voiceId: string): Promise<HTMLAudioElement | null> {
  if (isMockApi || !text) return null;
  const s = await ensureSession();
  if (!s) return null;
  const res = await fetch(`${apiUrl}/agent/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ text, voice_id: voiceId }),
  });
  if (!res.ok) return null;
  return new Audio(URL.createObjectURL(await res.blob()));
}

/** The shop's sales agent: portrait, greeting, "Talk to …" and a voice sample of the greeting. */
export function AgentCard({ shop }: { shop: ShopDetail }) {
  const { agent } = shop;
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      audio.current?.pause();
    },
    [],
  );
  const stop = () => {
    clearTimeout(timer.current);
    audio.current?.pause();
    setPlaying(false);
  };
  const sample = async () => {
    if (playing) return stop();
    setPlaying(true);
    try {
      audio.current ??= await voiceSample(agent.greeting, agent.voice_id).catch(() => null);
    } catch {
      audio.current = null;
    }
    const a = audio.current;
    if (a) {
      a.currentTime = 0;
      a.onended = () => setPlaying(false);
      await a.play().catch(() => setPlaying(false));
    } else {
      // No voice available: a short visual cue only.
      timer.current = setTimeout(() => setPlaying(false), 2400);
    }
  };
  return (
    <Card data-agent-id={`agent-${shop.slug}`} className="flex flex-col overflow-hidden p-0">
      <div className="relative">
        {agent.avatar_url ? (
          <MediaFrame
            src={agent.avatar_url}
            alt={`${agent.name}, ${agent.title}`}
            category={shop.category}
            tint={shop.theme_color}
            sizes="(min-width: 768px) 480px, 100vw"
            priority
            className="aspect-[5/4] sm:aspect-[16/10] md:aspect-[5/4]"
            imgClassName="object-[50%_20%]"
          />
        ) : (
          <div className="studio grid aspect-[16/10] place-items-center">
            <Orb size={96} tint={shop.theme_color} still={!playing} />
          </div>
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgba(8,8,10,0.82),rgba(8,8,10,0.2)_42%,transparent_65%)]"
        />
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: shop.theme_color }} />
        <span className="glass absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_oklab,var(--border)_60%,transparent)] px-2.5 py-1 text-[12px] font-medium text-fg">
          <span className="size-1.5 rounded-full bg-success" /> Online now
        </span>
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-5 text-white">
          <div className="min-w-0">
            <p className="font-display text-[40px] leading-none">{agent.name}</p>
            <p className="mt-1.5 truncate text-[14px] text-white/80">{agent.title}</p>
          </div>
          <Badge className="shrink-0 border border-white/25 bg-white/10 px-2.5 py-1.5 text-white backdrop-blur">
            {STYLE_LABEL[agent.style]}
          </Badge>
        </div>
      </div>
      <div className="flex flex-col gap-4 p-5 md:p-6">
        {agent.greeting && (
          <blockquote className="font-display text-[22px] leading-[1.18] text-fg md:text-[24px]">&ldquo;{agent.greeting}&rdquo;</blockquote>
        )}
        {agent.persona && <p className="line-clamp-4 text-sm leading-relaxed text-muted">{agent.persona}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button asChild variant="agent" size="md">
            <Link href={`/agent?shop=${shop.slug}`} data-agent-id={`ask-agent-${shop.slug}`}>
              <Mic />
              Talk to {agent.name}
            </Link>
          </Button>
          <Button
            variant="secondary"
            size="md"
            onClick={() => void sample()}
            aria-pressed={playing}
            data-agent-id={`voice-sample-${shop.slug}`}
          >
            {playing ? <Pause /> : <Play />}
            {playing ? (
              <span className="inline-flex items-center gap-[3px]" aria-label="Playing voice sample">
                {[0, 1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className="inline-block w-[2px] rounded-full bg-fg"
                    style={{ height: 10, animation: `eq 900ms ${i * 110}ms ease-in-out infinite alternate` }}
                  />
                ))}
              </span>
            ) : (
              "Voice sample"
            )}
          </Button>
        </div>
      </div>
    </Card>
  );
}
