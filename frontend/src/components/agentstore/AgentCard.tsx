"use client";
import { Check, Download, Star } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn, formatAit } from "@/lib/utils";
import { formatInstalls, type StoreAgent } from "./api";

/** App-icon tile: a soft colour squircle with the agent's emoji. */
export function AgentIcon({ agent, size = 56, className }: { agent: Pick<StoreAgent, "icon" | "color" | "name">; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-[28%] ring-1 ring-inset ring-[color-mix(in_oklab,var(--text)_8%,transparent)]", className)}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.5),
        background: `linear-gradient(145deg, color-mix(in oklab, ${agent.color} 30%, var(--surface)), color-mix(in oklab, ${agent.color} 62%, var(--surface)))`,
      }}
    >
      <span className="leading-none drop-shadow-sm">{agent.icon}</span>
    </span>
  );
}

export function Rating({ value, reviews, className }: { value: number; reviews?: number; className?: string }) {
  return (
    <span className={cn("tabular inline-flex items-center gap-1 text-[12px] text-muted", className)}>
      <Star className="size-3 fill-current text-fg" aria-hidden />
      <span className="text-fg">{value ? value.toFixed(1) : "New"}</span>
      {reviews ? <span>({formatInstalls(reviews)})</span> : null}
    </span>
  );
}

export function PriceTag({ agent, className }: { agent: Pick<StoreAgent, "price_ait" | "pricing">; className?: string }) {
  return (
    <span className={cn("tabular text-[13px] font-medium text-fg", className)}>
      {formatAit(agent.price_ait)} <span className="text-muted">AIT{agent.pricing === "monthly" ? "/mo" : ""}</span>
    </span>
  );
}

/** Grid card: icon, name, developer, rating, installs, price, Get. */
export function AgentCard({ agent, owned }: { agent: StoreAgent; owned?: boolean }) {
  return (
    <Link
      href={`/agent-store/${agent.slug}`}
      data-agent-id={`agent-store-card-${agent.slug}`}
      className="group flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-card transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-border-strong"
    >
      <div className="flex items-start gap-4">
        <AgentIcon agent={agent} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold tracking-[-0.02em] text-fg">{agent.name}</h3>
          <p className="truncate text-[12px] text-muted">{agent.developer_name}</p>
          <div className="mt-1.5 flex items-center gap-3">
            <Rating value={agent.rating} />
            <span className="tabular inline-flex items-center gap-1 text-[12px] text-muted">
              <Download className="size-3" aria-hidden />
              {formatInstalls(agent.installs)}
            </span>
          </div>
        </div>
      </div>
      <p className="line-clamp-2 min-h-[2.6em] text-[13px] leading-snug text-muted">{agent.tagline}</p>
      <div className="mt-auto flex items-center justify-between gap-3">
        <Badge variant="muted">{agent.category}</Badge>
        <span className="flex items-center gap-2.5">
          {!owned && <PriceTag agent={agent} />}
          <span
            className={cn(
              "inline-flex h-8 items-center gap-1 rounded-full px-4 text-[13px] font-semibold transition-colors",
              owned ? "bg-[color-mix(in_oklab,var(--success)_12%,transparent)] text-success" : "bg-surface-2 text-fg group-hover:bg-accent group-hover:text-accent-fg",
            )}
          >
            {owned ? (
              <>
                <Check className="size-3.5" /> Installed
              </>
            ) : (
              "Get"
            )}
          </span>
        </span>
      </div>
    </Link>
  );
}

/** Large featured tile used in the hero carousel. */
export function FeaturedCard({ agent, owned }: { agent: StoreAgent; owned?: boolean }) {
  return (
    <Link
      href={`/agent-store/${agent.slug}`}
      data-agent-id={`agent-store-featured-${agent.slug}`}
      className="group relative flex min-h-[220px] w-[300px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-[22px] border border-border p-6 md:w-[340px]"
      style={{
        background: `radial-gradient(120% 90% at 100% 0%, color-mix(in oklab, ${agent.color} 34%, transparent), transparent 60%), linear-gradient(180deg, var(--surface), var(--surface-2))`,
      }}
    >
      <div>
        <p className="eyebrow">{agent.category}</p>
        <h3 className="mt-2 font-display text-[30px] leading-[1.05] text-fg">{agent.name}</h3>
        <p className="mt-2 line-clamp-2 text-[13px] leading-snug text-muted">{agent.tagline}</p>
      </div>
      <div className="mt-6 flex items-center gap-3">
        <AgentIcon agent={agent} size={44} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-fg">{agent.developer_name}</p>
          <Rating value={agent.rating} reviews={agent.reviews} />
        </div>
        <span className="inline-flex h-8 items-center rounded-full bg-accent px-4 text-[13px] font-semibold text-accent-fg">
          {owned ? "Open" : "Get"}
        </span>
      </div>
    </Link>
  );
}
