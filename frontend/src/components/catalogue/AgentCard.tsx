"use client";
import { MessageCircle, Pause, Play } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ShopDetail } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Orb } from "@/visuals/Orb";

const STYLE_LABEL = { firm: "Holds firm", friendly: "Friendly haggler", flexible: "Flexible on price" } as const;

/** The shop's sales agent. Voice sample is a placeholder until /agent/tts exists (P07). */
export function AgentCard({ shop }: { shop: ShopDetail }) {
  const { agent } = shop;
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const sample = () => {
    // Placeholder: the real sample streams from /agent/tts with agent.voice_id.
    setPlaying((p) => !p);
    clearTimeout(timer.current);
    if (!playing) timer.current = setTimeout(() => setPlaying(false), 3200);
  };
  return (
    <Card data-agent-id={`agent-${shop.slug}`} className="flex flex-col gap-5 p-6">
      <div className="flex items-center gap-4">
        <div className="relative">
          {agent.avatar_url ? (
            <span
              className="relative block size-16 overflow-hidden rounded-full"
              style={{ boxShadow: `0 0 0 2px var(--surface), 0 0 0 3.5px ${shop.theme_color}` }}
            >
              <Image src={agent.avatar_url} alt={`${agent.name}, ${agent.title}`} fill sizes="64px" className="object-cover" />
            </span>
          ) : (
            <Orb size={64} tint={shop.theme_color} still={!playing} />
          )}
          <span
            aria-hidden
            className="absolute -bottom-0.5 -right-0.5 size-4 rounded-full border-2 border-surface bg-success"
            title="Online"
          />
        </div>
        <div className="min-w-0">
          <p className="text-lg font-semibold leading-tight tracking-[-0.02em] text-fg">{agent.name}</p>
          <p className="text-sm text-muted">{agent.title}</p>
          <Badge variant="muted" className="mt-2">
            {STYLE_LABEL[agent.style]}
          </Badge>
        </div>
      </div>
      {agent.greeting && (
        <blockquote className="font-display text-[24px] leading-[1.15] text-fg">&ldquo;{agent.greeting}&rdquo;</blockquote>
      )}
      {agent.persona && <p className="text-sm leading-relaxed text-muted">{agent.persona}</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button
          variant="secondary"
          size="sm"
          onClick={sample}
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
        <Button asChild variant="ghost" size="sm">
          <Link href={`/agent?shop=${shop.slug}`} data-agent-id={`ask-agent-${shop.slug}`}>
            <MessageCircle />
            Ask {agent.name}
          </Link>
        </Button>
      </div>
    </Card>
  );
}
