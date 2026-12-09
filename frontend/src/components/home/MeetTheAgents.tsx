import { Mic } from "lucide-react";
import Link from "next/link";
import type { ShopSummary } from "@/api/types";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { ScrollRow } from "./ScrollRow";

/** "Meet the agents": every shop's sales agent, portrait first. */
export function MeetTheAgents({ shops }: { shops: ShopSummary[] }) {
  return (
    <ScrollRow label="Shop agents">
      {shops.map((s, i) => (
        <article
          role="listitem"
          key={s.id}
          data-agent-id={`meet-agent-${s.slug}`}
          className="group relative flex w-[72%] max-w-[260px] shrink-0 snap-start flex-col overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-card sm:w-[240px]"
        >
          <Link href={`/shop/${s.slug}`} className="relative block" aria-label={`${s.agent_name} at ${s.name}`}>
            <MediaFrame
              src={s.agent_avatar_url}
              alt={`${s.agent_name}, ${s.agent_title ?? "sales agent"} at ${s.name}`}
              category={s.category}
              tint={s.theme_color}
              label={s.agent_avatar_url ? undefined : s.agent_name}
              sizes="260px"
              priority={i < 3}
              className="aspect-[4/5]"
              imgClassName="object-top group-hover:scale-[1.03]"
            />
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: s.theme_color }} />
            <span className="glass absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_oklab,var(--border)_60%,transparent)] px-2.5 py-1 text-[11px] font-medium text-fg">
              <span className="size-1.5 rounded-full bg-success" /> Online
            </span>
          </Link>
          <div className="flex flex-1 flex-col p-4">
            <h3 className="font-display text-[28px] leading-none text-fg">{s.agent_name}</h3>
            <p className="mt-1.5 truncate text-[13px] text-muted">{s.agent_title ?? "Sales agent"}</p>
            <p className="mt-1 flex items-center gap-1.5 truncate text-[13px] text-fg">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: s.theme_color }} />
              <span className="truncate">{s.name}</span>
            </p>
            <Link
              href={`/agent?shop=${s.slug}`}
              data-agent-id={`talk-${s.slug}`}
              className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border-strong bg-surface px-4 text-[13px] font-medium text-fg transition-colors hover:bg-accent hover:text-accent-fg"
            >
              <Mic className="size-4" strokeWidth={1.75} /> Talk to {s.agent_name}
            </Link>
          </div>
        </article>
      ))}
    </ScrollRow>
  );
}
