"use client";
import { Eye, EyeOff, LoaderCircle, Plus, Rocket } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageIntro, Skeleton, Stat } from "@/components/commerce/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRequireSession } from "@/realtime/session";
import { cn, formatAit } from "@/lib/utils";
import { CATEGORIES, developerAgents, publishAgent, updateAgent, type DevSummary, type ListingInput, type Pricing } from "./api";
import { AgentIcon } from "./AgentCard";

const ICONS = ["✦", "🤖", "🗣️", "🌽", "💬", "📒", "🎓", "💰", "💍", "📱", "🛍️", "🚌", "🏥", "⚽", "🎵"];
const COLORS = ["#7c5cff", "#ff8a3d", "#ff3d81", "#22c55e", "#3b82f6", "#eab308", "#14b8a6", "#64748b"];

const empty: ListingInput = {
  name: "",
  tagline: "",
  description: "",
  category: "Business",
  price_ait: 300,
  pricing: "one_time",
  icon: "🤖",
  color: "#7c5cff",
  system_prompt_addon: "",
  skills: [],
  sample_prompts: [],
  languages: ["English"],
};

const field =
  "w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[14px] text-fg outline-none placeholder:text-muted focus:border-border-strong";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-fg">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const tags = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/** /developer: publish an agent, see your listings, sales and earnings. */
export function DeveloperConsole() {
  useRequireSession();
  const [data, setData] = useState<DevSummary | null>(null);
  const [form, setForm] = useState<ListingInput>(empty);
  const [skills, setSkills] = useState("");
  const [prompts, setPrompts] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(() => {
    developerAgents()
      .then(setData)
      .catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(load, [load]);

  const set = <K extends keyof ListingInput>(k: K, v: ListingInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const a = await publishAgent({ ...form, skills: tags(skills), sample_prompts: lines(prompts) });
      setOk(`${a.name} is live in the Agent Store.`);
      setForm(empty);
      setSkills("");
      setPrompts("");
      load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (slug: string, status: string) => {
    try {
      await updateAgent(slug, { status: status === "published" ? "hidden" : "published" });
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1180px] px-5 pb-36 pt-10 md:px-8 md:pt-16">
      <PageIntro
        eyebrow="Developer console"
        title="Sell your agent"
        aside={
          <Button asChild variant="secondary">
            <Link href="/agent-store">View the Agent Store</Link>
          </Button>
        }
      >
        Publish an AI agent to every MusikaAI customer. Buyers pay in AIT after approving; you receive 97% straight into your
        developer account on the hash-chained ledger.
      </PageIntro>

      {/* stats */}
      <section className="mt-10 grid grid-cols-2 gap-4 md:grid-cols-4" data-agent-id="developer-stats">
        {[
          { label: "Earnings", value: data ? `${formatAit(data.earnings_ait)} AIT` : null, sub: data ? `≈ US$${(data.earnings_ait * 0.01).toFixed(2)}` : "" },
          { label: "Sales", value: data ? formatAit(data.sales) : null, sub: "approved purchases" },
          { label: "Gross", value: data ? `${formatAit(data.gross_ait)} AIT` : null, sub: "before 3% commission" },
          { label: "Agents", value: data ? `${data.agents.length}` : null, sub: "listed by you" },
        ].map((s) => (
          <div key={s.label} className="rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-card">
            <Stat label={s.label}>
              {s.value === null ? (
                <Skeleton className="h-8 w-24" />
              ) : (
                <span className="tabular text-[26px] font-medium tracking-[-0.03em]">{s.value}</span>
              )}
            </Stat>
            <p className="tabular mt-1 text-[12px] text-muted">{s.sub}</p>
          </div>
        ))}
      </section>

      <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_440px]">
        {/* my agents */}
        <section>
          <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-fg">Your agents</h2>
          <div className="mt-4 flex flex-col gap-3">
            {!data ? (
              <Skeleton className="h-24" />
            ) : data.agents.length === 0 ? (
              <div className="rounded-[var(--radius-card)] border border-dashed border-border-strong p-8 text-center">
                <Rocket className="mx-auto size-6 text-muted" />
                <p className="mt-3 text-[15px] font-medium text-fg">No agents yet</p>
                <p className="mt-1 text-[13px] text-muted">Publish your first agent with the form. It goes live immediately.</p>
              </div>
            ) : (
              data.agents.map((a) => (
                <div key={a.slug} className="flex flex-wrap items-center gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-card">
                  <AgentIcon agent={a} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link href={`/agent-store/${a.slug}`} className="truncate text-[15px] font-semibold text-fg hover:underline">
                        {a.name}
                      </Link>
                      <Badge variant={a.status === "published" ? "success" : "muted"}>{a.status}</Badge>
                    </div>
                    <p className="tabular mt-0.5 text-[12px] text-muted">
                      {a.category} · {formatAit(a.price_ait)} AIT{a.pricing === "monthly" ? "/mo" : ""} · {a.installs} installs
                    </p>
                  </div>
                  <div className="tabular text-right text-[12px] text-muted">
                    <p>
                      <span className="text-[15px] font-medium text-fg">{a.sales}</span> sales
                    </p>
                    <p>{formatAit(a.earnings_ait)} AIT earned</p>
                  </div>
                  <Button size="icon-sm" variant="ghost" aria-label={a.status === "published" ? "Hide" : "Publish"} onClick={() => void toggleStatus(a.slug, a.status)}>
                    {a.status === "published" ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* publish form */}
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card" data-agent-id="developer-publish">
          <h2 className="flex items-center gap-2 text-[18px] font-semibold tracking-[-0.02em] text-fg">
            <Plus className="size-4" /> Publish an agent
          </h2>
          <form onSubmit={(e) => void submit(e)} className="mt-5 flex flex-col gap-4">
            <div className="flex items-center gap-4">
              <AgentIcon agent={{ ...form, name: form.name || "New agent" }} size={56} />
              <div className="flex flex-1 flex-col gap-2">
                <div className="flex flex-wrap gap-1">
                  {ICONS.map((i) => (
                    <button
                      type="button"
                      key={i}
                      onClick={() => set("icon", i)}
                      className={cn("grid size-7 place-items-center rounded-md text-[15px]", form.icon === i ? "bg-surface-2 ring-1 ring-border-strong" : "hover:bg-surface-2")}
                    >
                      {i}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  {COLORS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      aria-label={`Colour ${c}`}
                      onClick={() => set("color", c)}
                      className={cn("size-5 rounded-full", form.color === c && "ring-2 ring-fg ring-offset-2 ring-offset-[var(--surface)]")}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <Field label="Name">
              <input required minLength={2} maxLength={80} className={field} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Kombi Route Guru" />
            </Field>
            <Field label="Tagline">
              <input maxLength={200} className={field} value={form.tagline} onChange={(e) => set("tagline", e.target.value)} placeholder="One line that sells it" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Category">
                <select className={field} value={form.category} onChange={(e) => set("category", e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Studio name" hint="Shown as the developer">
                <input maxLength={80} className={field} value={form.developer_name ?? ""} onChange={(e) => set("developer_name", e.target.value)} placeholder="Your studio" />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Price (AIT)" hint={`≈ US$${(form.price_ait * 0.01).toFixed(2)} · you get ${formatAit(form.price_ait - Math.round(form.price_ait * 0.03))}`}>
                <input
                  type="number"
                  min={10}
                  max={100000}
                  required
                  className={cn(field, "tabular")}
                  value={form.price_ait}
                  onChange={(e) => set("price_ait", Math.max(0, Math.round(Number(e.target.value) || 0)))}
                />
              </Field>
              <Field label="Pricing">
                <select className={field} value={form.pricing} onChange={(e) => set("pricing", e.target.value as Pricing)}>
                  <option value="one_time">One-time</option>
                  <option value="monthly">Monthly</option>
                </select>
              </Field>
            </div>
            <Field label="Description">
              <textarea rows={3} maxLength={4000} className={field} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="What does it do, and for whom?" />
            </Field>
            <Field label="Skills" hint="Comma-separated">
              <input className={field} value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="Routes, Fares, Timetables" />
            </Field>
            <Field label="Sample prompts" hint="One per line">
              <textarea rows={2} className={field} value={prompts} onChange={(e) => setPrompts(e.target.value)} placeholder="How do I get to Mbare from Avondale?" />
            </Field>
            <Field label="System prompt" hint="Private. Added to the concierge's instructions when a buyer switches your agent on. Never shown to customers.">
              <textarea
                rows={5}
                maxLength={6000}
                className={cn(field, "font-mono text-[12px]")}
                value={form.system_prompt_addon}
                onChange={(e) => set("system_prompt_addon", e.target.value)}
                placeholder="You are Kombi Route Guru, a Harare commuter expert…"
              />
            </Field>
            {err && <p className="text-[12px] text-danger">{err}</p>}
            {ok && <p className="text-[12px] text-success">{ok}</p>}
            <Button type="submit" size="lg" disabled={busy || form.name.trim().length < 2} data-agent-id="developer-submit">
              {busy ? <LoaderCircle className="animate-spin" /> : <Rocket />}
              Publish to the Agent Store
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
