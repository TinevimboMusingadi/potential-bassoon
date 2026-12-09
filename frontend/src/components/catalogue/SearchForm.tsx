"use client";
import { ArrowDownUp, Search, SlidersHorizontal, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { cn, titleCase } from "@/lib/utils";
import { formatAitShort } from "./Price";
import { SORTS } from "./search-options";

export type SearchValues = { q: string; max_price: string; color: string; category: string; dept: string; sort: string };

const KEYS = ["q", "max_price", "color", "category", "dept", "sort"] as const;

export function searchHref(v: Partial<SearchValues>) {
  const qs = new URLSearchParams();
  for (const k of KEYS) {
    const x = (v[k] ?? "").trim();
    if (x && !(k === "sort" && x === "relevance")) qs.set(k, x);
  }
  const s = qs.toString();
  return s ? `/search?${s}` : "/search";
}


export type DeptOption = { slug: string; label: string; count: number };

const field =
  "h-10 rounded-full border border-border bg-surface px-4 text-[14px] text-fg outline-none transition-colors placeholder:text-muted focus:border-border-strong";

/** 2 significant figures: 23,456 → 23,000; 1,337,000 → 1,300,000. */
const nice = (n: number) => {
  if (n < 100) return Math.max(10, Math.round(n / 10) * 10);
  const p = 10 ** (Math.floor(Math.log10(n)) - 1);
  return Math.round(n / p) * p;
};

/** Log-scale slider (prices run from 300 AIT to millions). */
const STEPS = 1000;
const toPrice = (pos: number, [lo, hi]: [number, number]) => (pos >= STEPS ? hi : nice(lo * (hi / lo) ** (pos / STEPS)));
const toPos = (price: number, [lo, hi]: [number, number]) =>
  Math.max(0, Math.min(STEPS, Math.round((Math.log(price / lo) / Math.log(hi / lo)) * STEPS)));

/**
 * The /search form. Ghost-cursor targets (D-026): `search-form`, `search-input`, `filter-max-price`,
 * `filter-color`, `filter-category`, `filter-sort`, `search-submit`. The agent fills these with synthetic
 * events; only a human's change (trusted event) to a filter applies it immediately, so the agent's
 * type → set_filter → submit sequence runs as one visible search.
 */
export function SearchForm({
  initial,
  categories,
  colors,
  departments = [],
  priceRange,
  priceStops = [],
  className,
}: {
  initial: SearchValues;
  categories: string[];
  colors: string[];
  departments?: DeptOption[];
  /** [cheapest, dearest] in the current pool; enables the slider */
  priceRange?: [number, number];
  /** quick "Under X" chips */
  priceStops?: number[];
  className?: string;
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const go = (next: SearchValues) => router.push(searchHref(next), { scroll: false });
  const set = (k: keyof SearchValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const next = { ...v, [k]: e.target.value };
    setV(next);
    if (k !== "q" && e.nativeEvent.isTrusted && e.target instanceof HTMLSelectElement) go(next);
  };
  const cats = [...new Set([...categories, ...(v.category ? [v.category] : [])])];
  const hasFilters = !!(v.max_price || v.color || v.category || v.dept);

  // slider: debounced apply while a human drags
  const slideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(slideTimer.current), []);
  const range: [number, number] | undefined =
    priceRange && priceRange[1] > priceRange[0] ? [Math.max(10, nice(priceRange[0])), priceRange[1]] : undefined;
  const maxNum = Number(v.max_price) || 0;
  const pos = range ? (maxNum ? toPos(maxNum, range) : STEPS) : STEPS;

  return (
    <form
      role="search"
      data-agent-id="search-form"
      onSubmit={(e) => {
        e.preventDefault();
        go(v);
      }}
      className={cn("flex flex-col gap-4", className)}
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
          placeholder="Navy suit, hatchback, solar kit…"
          autoComplete="off"
          className="h-14 w-full rounded-full border border-border bg-surface pl-14 pr-[108px] text-[16px] tracking-[-0.01em] text-fg shadow-card outline-none transition-colors placeholder:text-muted focus:border-border-strong sm:pr-32 sm:text-[17px]"
        />
        <Button type="submit" size="sm" data-agent-id="search-submit" className="absolute right-2 h-10 px-5">
          Search
        </Button>
      </div>

      {departments.length > 1 && (
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 md:mx-0 md:flex-wrap md:px-0" aria-label="Departments">
          <Chip active={!v.dept} onClick={() => go({ ...v, dept: "", category: "" })} data-agent-id="filter-dept-all">
            All
          </Chip>
          {departments.map((d) => (
            <Chip
              key={d.slug}
              active={v.dept === d.slug}
              onClick={() => go({ ...v, dept: v.dept === d.slug ? "" : d.slug, category: "" })}
              data-agent-id={`filter-dept-${d.slug}`}
            >
              {d.label}
              <span className="tabular text-[12px] opacity-60">{d.count}</span>
            </Chip>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal aria-hidden className="mr-1 hidden size-4 text-muted sm:block" strokeWidth={1.75} />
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
            className={cn(field, "w-[140px] pr-12 [appearance:textfield]")}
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
            className={cn(field, "w-[124px]")}
          />
          <datalist id="search-colors">
            {colors.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="flex min-w-0 items-center">
          <span className="sr-only">Category</span>
          <select
            name="category"
            value={v.category}
            onChange={set("category")}
            data-agent-id="filter-category"
            className={cn(field, "max-w-[200px] pr-8")}
          >
            <option value="">All categories</option>
            {cats.map((c) => (
              <option key={c} value={c}>
                {titleCase(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center sm:ml-auto">
          <span className="sr-only">Sort</span>
          <ArrowDownUp aria-hidden className="mr-2 hidden size-4 text-muted sm:block" strokeWidth={1.75} />
          <select name="sort" value={v.sort || "relevance"} onChange={set("sort")} data-agent-id="filter-sort" className={cn(field, "pr-8")}>
            {SORTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {hasFilters && (
          <button
            type="button"
            data-agent-id="search-clear"
            onClick={() => {
              const next = { ...v, max_price: "", color: "", category: "", dept: "" };
              setV(next);
              go(next);
            }}
            className="inline-flex h-10 items-center gap-1 rounded-full px-3 text-[13px] text-muted hover:text-fg"
          >
            <X className="size-3.5" /> Clear filters
          </button>
        )}
      </div>

      {(range || priceStops.length > 0) && (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-6">
          {range && (
            <label className="flex min-w-0 flex-1 items-center gap-4 md:max-w-[420px]">
              <span className="w-[132px] shrink-0 text-[13px] text-muted">
                {maxNum ? (
                  <>
                    Up to <span className="tabular font-medium text-fg">{formatAitShort(maxNum)}</span> AIT
                  </>
                ) : (
                  "Any price"
                )}
              </span>
              <input
                type="range"
                min={0}
                max={STEPS}
                value={pos}
                aria-label="Maximum price"
                aria-valuetext={maxNum ? `Up to ${maxNum} AIT` : "Any price"}
                data-agent-id="filter-price-slider"
                onChange={(e) => {
                  const p = Number(e.target.value);
                  const next = { ...v, max_price: p >= STEPS ? "" : String(toPrice(p, range)) };
                  setV(next);
                  clearTimeout(slideTimer.current);
                  slideTimer.current = setTimeout(() => go(next), 450);
                }}
                className="h-6 w-full min-w-0 cursor-pointer"
                style={{ accentColor: "var(--text)" }}
              />
            </label>
          )}
          {priceStops.length > 0 && (
            <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 md:mx-0 md:px-0" aria-label="Quick price">
              {priceStops.map((p) => (
                <Chip
                  key={p}
                  active={maxNum === p}
                  onClick={() => go({ ...v, max_price: maxNum === p ? "" : String(p) })}
                  data-agent-id={`filter-under-${p}`}
                  className="h-8 px-3 text-[12px]"
                >
                  Under {formatAitShort(p)}
                </Chip>
              ))}
            </div>
          )}
        </div>
      )}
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
