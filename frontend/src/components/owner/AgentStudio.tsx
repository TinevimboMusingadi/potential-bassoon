"use client";
import { Check, Loader2, Lock, Play } from "lucide-react";
import { useState } from "react";
import { useOwner } from "@/commerce/hooks";
import type { AgentStyle, OwnerAgent, OwnerProduct } from "@/commerce/types";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";

const STYLES: { v: AgentStyle; label: string; hint: string }[] = [
  { v: "firm", label: "Firm", hint: "Holds price, small steps" },
  { v: "friendly", label: "Friendly", hint: "Warm, meets halfway" },
  { v: "flexible", label: "Flexible", hint: "Closes fast, bigger steps" },
];
const VOICES = ["onyx", "alloy", "echo", "fable", "nova", "shimmer", "sage", "ash"];

const field =
  "w-full rounded-xl border border-border bg-surface px-3.5 text-[14px] text-fg outline-none transition-colors placeholder:text-muted focus:border-fg";

/** Agent studio: persona, greeting, style, voice (PUT /owner/agent) + private floor prices and stock. */
export function AgentStudio() {
  const o = useOwner();
  if (!o.session) return null;
  return (
    <div className="grid gap-4 xl:grid-cols-12">
      <PersonaForm key={o.session.shop.slug} agent={o.session.agent} tint={o.session.shop.theme_color} onSave={o.saveAgent} />
      <FloorPrices products={o.session.products} onSave={o.saveProduct} />
    </div>
  );
}

function PersonaForm({ agent, tint, onSave }: { agent: OwnerAgent; tint: string; onSave: (a: OwnerAgent) => Promise<void> }) {
  const [a, setA] = useState(agent);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [err, setErr] = useState<string | null>(null);
  const dirty = JSON.stringify(a) !== JSON.stringify(agent);
  const set = <K extends keyof OwnerAgent>(k: K, v: OwnerAgent[K]) => {
    setA((x) => ({ ...x, [k]: v }));
    setState("idle");
  };

  return (
    <form
      className="rounded-[var(--radius-card)] border border-border bg-surface p-6 shadow-card xl:col-span-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setState("saving");
        setErr(null);
        try {
          await onSave(a);
          setState("saved");
        } catch (e2) {
          setErr(e2 instanceof Error ? e2.message : "Couldn't save");
          setState("error");
        }
      }}
      data-agent-id="agent-studio"
    >
      <div className="flex items-center gap-4">
        <Orb size={52} tint={tint} />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Sales agent</p>
          <input
            value={a.name}
            onChange={(e) => set("name", e.target.value)}
            aria-label="Agent name"
            className="mt-1 w-full bg-transparent font-display text-[34px] leading-none text-fg outline-none"
            data-agent-id="studio-name"
          />
        </div>
      </div>

      <label className="mt-6 block">
        <span className="text-[13px] font-medium text-fg">Greeting</span>
        <input value={a.greeting} onChange={(e) => set("greeting", e.target.value)} className={cn(field, "mt-2 h-11")} data-agent-id="studio-greeting" />
      </label>

      <label className="mt-5 block">
        <span className="text-[13px] font-medium text-fg">Persona</span>
        <textarea
          value={a.persona}
          onChange={(e) => set("persona", e.target.value)}
          rows={4}
          className={cn(field, "mt-2 resize-none py-2.5 leading-relaxed")}
          data-agent-id="studio-persona"
        />
      </label>

      <fieldset className="mt-5">
        <legend className="text-[13px] font-medium text-fg">Negotiation style</legend>
        <div role="radiogroup" aria-label="Negotiation style" className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
          {STYLES.map((s) => (
            <button
              key={s.v}
              type="button"
              role="radio"
              aria-checked={a.style === s.v}
              onClick={() => set("style", s.v)}
              data-agent-id={`studio-style-${s.v}`}
              className={cn(
                "rounded-lg px-2 py-2 text-[13px] font-medium transition-colors",
                a.style === s.v ? "bg-surface text-fg shadow-card ring-1 ring-border" : "text-muted hover:text-fg",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[12px] text-muted">{STYLES.find((s) => s.v === a.style)?.hint}</p>
      </fieldset>

      <div className="mt-5 flex items-end gap-2">
        <label className="flex-1">
          <span className="text-[13px] font-medium text-fg">Voice</span>
          <select value={a.voice_id} onChange={(e) => set("voice_id", e.target.value)} className={cn(field, "mt-2 h-11 capitalize")} data-agent-id="studio-voice">
            {VOICES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label="Preview voice"
          onClick={() => {
            if ("speechSynthesis" in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(a.greeting));
          }}
        >
          <Play />
        </Button>
      </div>

      <div className="mt-6 flex items-center justify-end gap-3 border-t border-border pt-5">
        {state === "error" && err && (
          <span role="alert" className="text-[13px] text-danger">
            {err}
          </span>
        )}
        {state === "saved" && !dirty && (
          <span className="inline-flex items-center gap-1 text-[13px] text-success">
            <Check className="size-3.5" /> Saved. Live on the next chat.
          </span>
        )}
        <Button type="submit" disabled={!dirty || state === "saving"} data-agent-id="studio-save">
          {state === "saving" && <Loader2 className="animate-spin" />}
          Save agent
        </Button>
      </div>
    </form>
  );
}

function FloorPrices({
  products,
  onSave,
}: {
  products: OwnerProduct[];
  onSave: (id: string, patch: { floor_price?: number; stock?: number }) => Promise<void>;
}) {
  return (
    <section className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-card xl:col-span-7" data-agent-id="studio-floor-prices">
      <div className="flex flex-wrap items-start justify-between gap-3 p-6 pb-4">
        <div>
          <p className="eyebrow">Catalogue</p>
          <h3 className="mt-1 text-[18px] font-semibold tracking-[-0.02em] text-fg">Floor prices &amp; stock</h3>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-fg">
          <Lock className="size-3" /> Private · never shown to customers or their agents
        </span>
      </div>
      <div className="grid grid-cols-[1fr_76px_92px_64px] items-center gap-x-3 border-y border-border px-6 py-2.5 sm:grid-cols-[1fr_84px_104px_76px]">
        <span className="eyebrow">Product</span>
        <span className="eyebrow text-right">List</span>
        <span className="eyebrow text-right">Floor</span>
        <span className="eyebrow text-right">Stock</span>
      </div>
      <ul className="max-h-[560px] divide-y divide-border overflow-y-auto">
        {products.map((p) => (
          <FloorRow key={p.id} p={p} onSave={onSave} />
        ))}
      </ul>
    </section>
  );
}

function FloorRow({ p, onSave }: { p: OwnerProduct; onSave: (id: string, patch: { floor_price?: number; stock?: number }) => Promise<void> }) {
  const [floor, setFloor] = useState(String(p.floor_price));
  const [stock, setStock] = useState(String(p.stock));
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const f = parseInt(floor, 10);
  // The server requires 0 < floor < list price.
  const invalid = !Number.isFinite(f) || f <= 0 || f >= p.price;
  const commit = async () => {
    const patch: { floor_price?: number; stock?: number } = {};
    if (!invalid && f !== p.floor_price) patch.floor_price = f;
    const st = parseInt(stock, 10);
    if (Number.isFinite(st) && st >= 0 && st !== p.stock) patch.stock = st;
    if (!Object.keys(patch).length) return;
    setErr(null);
    try {
      await onSave(p.id, patch);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save");
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1400);
  };
  const margin = Math.round(((p.price - (invalid ? p.floor_price : f)) / p.price) * 100);
  return (
    <li className="grid grid-cols-[1fr_76px_92px_64px] items-center gap-x-3 px-6 py-3 sm:grid-cols-[1fr_84px_104px_76px]">
      <div className="flex min-w-0 items-center gap-3">
        <MediaFrame src={p.thumb_url} alt="" category={p.category} sizes="40px" className="aspect-[4/5] w-9 shrink-0 rounded-lg" />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-fg">{p.title}</p>
          <p className="tabular text-[11px] text-muted">
            up to {margin}% off{saved && <span className="ml-1.5 text-success">· saved</span>}
            {err && <span className="ml-1.5 text-danger">· {err}</span>}
          </p>
        </div>
      </div>
      <span className="tabular text-right text-[13px] text-muted">{formatAit(p.price)}</span>
      <input
        value={floor}
        inputMode="numeric"
        onChange={(e) => setFloor(e.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        aria-label={`Floor price for ${p.title}`}
        aria-invalid={invalid}
        data-agent-id={`floor-${p.id}`}
        className={cn(field, "tabular h-9 text-right", invalid && "border-danger")}
      />
      <input
        value={stock}
        inputMode="numeric"
        onChange={(e) => setStock(e.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        aria-label={`Stock for ${p.title}`}
        data-agent-id={`stock-${p.id}`}
        className={cn(field, "tabular h-9 text-right", Number(stock) <= 2 && "text-danger")}
      />
    </li>
  );
}
