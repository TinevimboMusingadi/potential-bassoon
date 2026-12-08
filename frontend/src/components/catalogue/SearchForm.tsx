"use client";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn, titleCase } from "@/lib/utils";

export type SearchValues = { q: string; max_price: string; color: string; category: string };

export function searchHref(v: Partial<SearchValues>) {
  const qs = new URLSearchParams();
  for (const k of ["q", "max_price", "color", "category"] as const) {
    const x = (v[k] ?? "").trim();
    if (x) qs.set(k, x);
  }
  const s = qs.toString();
  return s ? `/search?${s}` : "/search";
}

const field =
  "h-10 rounded-full border border-border bg-surface px-4 text-[14px] text-fg outline-none transition-colors placeholder:text-muted focus:border-border-strong";

/**
 * The /search form. Ghost-cursor targets (D-026): `search-form`, `search-input`, `filter-max-price`,
 * `filter-color`, `filter-category`, `search-submit`. The agent fills these with synthetic events;
 * only a human's change (trusted event) to a filter applies it immediately, so the agent's
 * type → set_filter → submit sequence runs as one visible search.
 */
export function SearchForm({
  initial,
  categories,
  colors,
  className,
}: {
  initial: SearchValues;
  categories: string[];
  colors: string[];
  className?: string;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const set = (k: keyof SearchValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const next = { ...v, [k]: e.target.value };
    setV(next);
    if (k !== "q" && e.nativeEvent.isTrusted && e.target instanceof HTMLSelectElement) router.push(searchHref(next));
  };
  const cats = [...new Set([...categories, ...(v.category ? [v.category] : [])])];
  const hasFilters = !!(v.max_price || v.color || v.category);

  return (
    <form
      role="search"
      data-agent-id="search-form"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(searchHref(v));
      }}
      className={cn("flex flex-col gap-3", className)}
    >
      <div className="relative flex items-center">
        <Search aria-hidden className="pointer-events-none absolute left-5 size-5 text-muted" strokeWidth={1.75} />
        <input
          type="search"
          name="q"
          value={v.q}
          onChange={set("q")}
          data-agent-id="search-input"
          aria-label="Search the market"
          placeholder="Navy suit, linen shirt, sandals…"
          autoComplete="off"
          className="h-14 w-full rounded-full border border-border bg-surface pl-14 pr-32 text-[17px] tracking-[-0.01em] text-fg shadow-card outline-none transition-colors placeholder:text-muted focus:border-border-strong"
        />
        <Button type="submit" size="sm" data-agent-id="search-submit" className="absolute right-2 h-10 px-5">
          Search
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal aria-hidden className="mr-1 size-4 text-muted" strokeWidth={1.75} />
        <label className="relative flex items-center">
          <span className="sr-only">Max price (AIT)</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={5}
            name="max_price"
            value={v.max_price}
            onChange={set("max_price")}
            data-agent-id="filter-max-price"
            placeholder="Max price"
            className={cn(field, "w-[148px] pr-12 [appearance:textfield]")}
          />
          <span className="pointer-events-none absolute right-4 text-[12px] text-muted">AIT</span>
        </label>
        <label className="flex items-center">
          <span className="sr-only">Colour</span>
          <input
            name="color"
            list="search-colors"
            value={v.color}
            onChange={set("color")}
            data-agent-id="filter-color"
            placeholder="Colour"
            className={cn(field, "w-[136px]")}
          />
          <datalist id="search-colors">
            {colors.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="flex items-center">
          <span className="sr-only">Category</span>
          <select
            name="category"
            value={v.category}
            onChange={set("category")}
            data-agent-id="filter-category"
            className={cn(field, "pr-8")}
          >
            <option value="">All categories</option>
            {cats.map((c) => (
              <option key={c} value={c}>
                {titleCase(c)}
              </option>
            ))}
          </select>
        </label>
        {hasFilters && (
          <button
            type="button"
            data-agent-id="search-clear"
            onClick={() => {
              const next = { ...v, max_price: "", color: "", category: "" };
              setV(next);
              router.push(searchHref(next));
            }}
            className="inline-flex h-10 items-center gap-1 rounded-full px-3 text-[13px] text-muted hover:text-fg"
          >
            <X className="size-3.5" /> Clear filters
          </button>
        )}
      </div>
    </form>
  );
}

/** Compact search box (home page, etc.) that leads to /search. Own ids so the agent uses the real /search page. */
export function SearchBox({ className, placeholder = "Search the market" }: { className?: string; placeholder?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      data-agent-id="home-search-form"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(searchHref({ q }));
      }}
      className={cn("relative flex items-center", className)}
    >
      <Search aria-hidden className="pointer-events-none absolute left-4 size-4 text-muted" strokeWidth={1.75} />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        data-agent-id="home-search-input"
        aria-label="Search the market"
        placeholder={placeholder}
        className="h-12 w-full rounded-full border border-border bg-surface pl-11 pr-24 text-[15px] text-fg outline-none placeholder:text-muted focus:border-border-strong"
      />
      <Button type="submit" size="sm" className="absolute right-1.5 h-9">
        Search
      </Button>
    </form>
  );
}
