import { ArrowRight, Code2, Star } from "lucide-react";
import Link from "next/link";
import { apiUrl, isMockApi } from "@/api/config";
import type { StoreAgent } from "@/components/agentstore/api";
import { MOCK_AGENTS } from "@/components/agentstore/mock";
import { Button } from "@/components/ui/button";
import { formatAit } from "@/lib/utils";

type Teaser = Pick<StoreAgent, "slug" | "name" | "tagline" | "icon" | "color" | "price_ait" | "pricing" | "rating" | "developer_name" | "featured" | "installs">;

/** Featured Agent Store listings for the home page. Never throws: the teaser falls back to the static list. */
async function featuredAgents(): Promise<Teaser[]> {
  let agents: Teaser[] = MOCK_AGENTS;
  if (!isMockApi) {
    try {
      const res = await fetch(`${apiUrl}/agent-store`, {
        headers: { Accept: "application/json" },
        next: { revalidate: 60 },
        ...(process.env.NEXT_PHASE === "phase-production-build" ? { signal: AbortSignal.timeout(10_000) } : {}),
      } as RequestInit);
      if (res.ok) {
        const j = (await res.json()) as { agents?: Teaser[] };
        if (j.agents?.length) agents = j.agents;
      }
    } catch {
      /* keep the static list */
    }
  }
  return [...agents].sort((a, b) => Number(b.featured) - Number(a.featured) || b.installs - a.installs).slice(0, 4);
}

export async function AgentStoreTeaser() {
  const agents = await featuredAgents();
  return (
    <div className="relative isolate overflow-hidden rounded-[24px] border border-border bg-surface px-5 py-10 shadow-card md:px-12 md:py-14">
      <div
        aria-hidden
        className="absolute -left-32 -top-40 -z-10 size-[460px] rounded-full opacity-[0.14] blur-3xl"
        style={{ background: "var(--musika-glow)" }}
      />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-14">
        <div>
          <p className="eyebrow mb-4 flex items-center gap-2">
            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] text-accent-fg">New</span> Agent Store
          </p>
          <h2 className="font-display text-[40px] leading-[1.02] text-fg md:text-[56px]">
            Hire more agents.
            <br />
            <em className="text-muted">Made in Zimbabwe.</em>
          </h2>
          <p className="mt-5 max-w-[440px] text-[16px] leading-relaxed text-muted">
            A ZIMSEC tutor, a Shona translator, a farm advisor, a wedding planner. Built by local developers, paid in AIT,
            installed only when you approve.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/agent-store" data-agent-id="home-agent-store">
                Open the Agent Store <ArrowRight />
              </Link>
            </Button>
            <Button asChild variant="ghost" size="lg">
              <Link href="/developer" data-agent-id="home-developer">
                <Code2 /> Build an agent
              </Link>
            </Button>
          </div>
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {agents.map((a) => (
            <li key={a.slug}>
              <Link
                href={`/agent-store/${a.slug}`}
                data-agent-id={`home-store-agent-${a.slug}`}
                className="group flex h-full gap-4 rounded-[18px] border border-border bg-bg p-4 transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-card"
              >
                <span
                  aria-hidden
                  className="grid size-12 shrink-0 place-items-center rounded-[14px] text-[24px]"
                  style={{ background: `color-mix(in oklab, ${a.color} 22%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${a.color} 35%, transparent)` }}
                >
                  {a.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold tracking-[-0.01em] text-fg">{a.name}</span>
                  <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted">{a.tagline}</span>
                  <span className="mt-2 flex items-center gap-3 text-[12px] text-muted">
                    <span className="tabular font-medium text-fg">
                      {formatAit(a.price_ait)} AIT{a.pricing === "monthly" ? "/mo" : ""}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Star className="size-3 fill-current text-fg" strokeWidth={0} aria-hidden />
                      <span className="tabular">{a.rating.toFixed(1)}</span>
                    </span>
                    <span className="truncate">{a.developer_name}</span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
