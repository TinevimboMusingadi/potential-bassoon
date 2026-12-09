"use client";
import { Code2, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/commerce/bits";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { useSession } from "@/realtime/session";
import { activateAgent, listAgents, myAgents, type Purchase, type StoreAgent } from "./api";
import { AgentCard, AgentIcon, FeaturedCard } from "./AgentCard";

/** /agent-store: hero, category chips, featured row, "Your agents", and the full grid. */
export function StoreView() {
  const [all, setAll] = useState<StoreAgent[] | null>(null);
  const [cats, setCats] = useState<string[]>([]);
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const [mine, setMine] = useState<{ agents: Purchase[]; active: string | null }>({ agents: [], active: null });
  const [err, setErr] = useState<string | null>(null);
  const { session } = useSession();

  useEffect(() => {
    listAgents()
      .then((r) => {
        setAll(r.agents);
        setCats(r.categories);
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  useEffect(() => {
    myAgents()
      .then(setMine)
      .catch(() => undefined);
  }, [session?.token]);

  const owned = useMemo(() => new Set(mine.agents.map((p) => p.agent?.slug)), [mine]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (all ?? []).filter(
      (a) =>
        (cat === "All" || a.category === cat) &&
        (!needle || `${a.name} ${a.tagline} ${a.developer_name} ${a.category} ${a.skills.join(" ")}`.toLowerCase().includes(needle)),
    );
  }, [all, cat, q]);
  const featured = (all ?? []).filter((a) => a.featured);
  const studios = new Set((all ?? []).map((a) => a.developer_name)).size;
  const browsing = cat !== "All" || q.trim() !== "";

  const toggle = async (slug: string | null) => {
    try {
      await activateAgent(slug);
      setMine(await myAgents());
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1180px] px-5 pb-36 pt-10 md:px-8 md:pt-14">
      {/* hero */}
      <section className="relative overflow-hidden rounded-[28px] border border-border bg-surface px-6 py-10 shadow-card md:px-12 md:py-14">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 size-[420px] rounded-full opacity-40 blur-3xl"
          style={{ background: "var(--musika-glow)" }}
        />
        <div className="relative flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow mb-3 inline-flex items-center gap-2">
              <Sparkles className="size-3.5" /> Agent Store
            </p>
            <h1 className="font-display text-[46px] leading-[1.02] text-fg md:text-[72px]">The AI Agent Store</h1>
            <p className="mt-4 max-w-xl text-[16px] leading-relaxed text-muted">
              Agents built by Zimbabwean developers, paid for in AIT. Install one and your concierge picks up its skills, its
              voice and its languages.
            </p>
            <div className="tabular mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-muted">
              <span>
                <span className="font-medium text-fg">{all?.length ?? "–"}</span> agents
              </span>
              <span>
                <span className="font-medium text-fg">{studios || "–"}</span> local studios
              </span>
              <span>
                <span className="font-medium text-fg">97%</span> of every sale goes to the developer
              </span>
            </div>
          </div>
          <div className="flex flex-col gap-3 md:w-[320px]">
            <label className="relative block">
              <span className="sr-only">Search agents</span>
              <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search agents, skills, studios"
                data-agent-id="agent-store-search"
                className="h-12 w-full rounded-full border border-border bg-bg pl-11 pr-4 text-[14px] text-fg outline-none placeholder:text-muted focus:border-border-strong"
              />
            </label>
            <Button asChild variant="secondary">
              <Link href="/developer">
                <Code2 /> Sell your agent
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* chips */}
      <div className="-mx-5 mt-8 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:px-0" role="toolbar" aria-label="Categories">
        {["All", ...cats].map((c) => (
          <Chip key={c} active={cat === c} onClick={() => setCat(c)} data-agent-id={`agent-store-cat-${c}`}>
            {c}
          </Chip>
        ))}
      </div>

      {err && <p className="mt-6 rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm text-danger">{err}</p>}

      {/* your agents */}
      {mine.agents.length > 0 && !browsing && (
        <section className="mt-12" id="your-agents" data-agent-id="agent-store-mine">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <p className="eyebrow">Installed</p>
              <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.02em] text-fg">Your agents</h2>
            </div>
            <p className="text-[13px] text-muted">One agent powers your concierge at a time.</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {mine.agents.map((p) =>
              p.agent ? (
                <div key={p.id} className="flex items-center gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-card">
                  <AgentIcon agent={p.agent} size={48} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/agent-store/${p.agent.slug}`} className="truncate text-[15px] font-semibold text-fg hover:underline">
                      {p.agent.name}
                    </Link>
                    <p className="truncate text-[12px] text-muted">
                      {p.active ? "Powering your concierge" : p.agent.developer_name}
                      {p.expires_at ? ` · renews ${new Date(p.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}
                    </p>
                  </div>
                  {p.active ? (
                    <Button size="sm" variant="secondary" onClick={() => void toggle(null)}>
                      Turn off
                    </Button>
                  ) : (
                    <Button size="sm" variant="agent" onClick={() => void toggle(p.agent!.slug)} data-agent-id={`agent-store-use-${p.agent.slug}`}>
                      Use with concierge
                    </Button>
                  )}
                </div>
              ) : null,
            )}
          </div>
        </section>
      )}

      {/* featured */}
      {!browsing && featured.length > 0 && (
        <section className="mt-12">
          <p className="eyebrow">Editors’ picks</p>
          <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.02em] text-fg">Featured agents</h2>
          <div className="-mx-5 mt-4 flex snap-x gap-4 overflow-x-auto px-5 pb-2 md:mx-0 md:px-0">
            {featured.map((a) => (
              <FeaturedCard key={a.slug} agent={a} owned={owned.has(a.slug)} />
            ))}
          </div>
        </section>
      )}

      {/* grid */}
      <section className="mt-12">
        <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-fg">
          {browsing ? `${shown.length} agent${shown.length === 1 ? "" : "s"}` : "All agents"}
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {all === null
            ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[190px]" />)
            : shown.map((a) => <AgentCard key={a.slug} agent={a} owned={owned.has(a.slug)} />)}
        </div>
        {all !== null && shown.length === 0 && (
          <p className="mt-8 text-center text-sm text-muted">No agents match that yet. Maybe you should build it?</p>
        )}
      </section>
    </div>
  );
}
