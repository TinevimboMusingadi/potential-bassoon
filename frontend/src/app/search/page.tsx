import type { Metadata } from "next";
import { api, type ProductCard, type SearchParams, type ShopSummary } from "@/api";
import { loadCatalogue } from "@/api/catalogue";
import { EmptyState } from "@/components/EmptyState";
import { departmentOf, departments } from "@/components/catalogue/departments";
import { formatAitShort } from "@/components/catalogue/Price";
import { ProductGrid } from "@/components/catalogue/ProductGrid";
import { SearchForm, type SearchValues } from "@/components/catalogue/SearchForm";
import { SORTS } from "@/components/catalogue/search-options";
import { tintMap, trending } from "@/lib/catalogue";
import { titleCase } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = one((await searchParams).q);
  return { title: q ? `“${q}”` : "Search" };
}

const STOP = new Set(["a", "an", "the", "for", "me", "i", "need", "want", "and", "with", "under", "some", "of", "in"]);
const singular = (w: string) => w.replace(/(ies)$/, "y").replace(/(?<!s)s$/, "");
const tokens = (q: string) => q.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((t) => t.length > 1 && !STOP.has(t)) ?? [];

/** Local keyword match over everything the card shows (title, category, colour, shop, department). */
function textMatch(p: ProductCard, shop: ShopSummary | undefined, terms: string[]) {
  if (!terms.length) return true;
  const hay = [p.title, p.category, p.color, p.shop_name, shop?.category, departmentOf(shop?.category).label]
    .join(" ")
    .toLowerCase();
  return terms.every((t) => hay.includes(t) || hay.includes(singular(t)));
}

function matchCategory(p: ProductCard, shop: ShopSummary | undefined, cat: string) {
  const c = singular(cat.toLowerCase());
  return [p.category, shop?.category].some((x) => x && singular(x.toLowerCase()) === c);
}

type Filters = { category?: string; color?: string; max_price?: number; dept?: string };

function applyFilters(list: ProductCard[], shopById: Map<string, ShopSummary>, f: Filters) {
  return list.filter((p) => {
    const shop = shopById.get(p.shop_id);
    if (f.dept && departmentOf(shop?.category).slug !== f.dept) return false;
    if (f.category && !matchCategory(p, shop, f.category)) return false;
    if (f.color && !(p.color ?? "").toLowerCase().includes(f.color.toLowerCase())) return false;
    if (f.max_price !== undefined && p.price > f.max_price) return false;
    return true;
  });
}

function sortProducts(list: ProductCard[], sort: string) {
  const out = [...list];
  if (sort === "price-asc") out.sort((a, b) => a.price - b.price);
  else if (sort === "price-desc") out.sort((a, b) => b.price - a.price);
  else if (sort === "rating") out.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.reviews ?? 0) - (a.reviews ?? 0));
  return out;
}

/** Round "Under X" stops that actually split the current pool. */
function priceStops(prices: number[]) {
  if (prices.length < 4) return [];
  const sorted = [...prices].sort((a, b) => a - b);
  const nice = [100, 250, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000, 500_000, 1_000_000, 2_500_000, 5_000_000];
  const out: number[] = [];
  for (const q of [0.25, 0.5, 0.75, 0.9]) {
    const at = sorted[Math.floor(q * (sorted.length - 1))];
    const stop = nice.find((n) => n >= at);
    if (stop && stop < sorted[sorted.length - 1] && !out.includes(stop)) out.push(stop);
  }
  return out;
}

export default async function SearchPage({ searchParams }: Props) {
  const sp = await searchParams;
  const values: SearchValues = {
    q: one(sp.q),
    max_price: one(sp.max_price).replace(/[^\d]/g, ""),
    color: one(sp.color),
    category: one(sp.category),
    dept: one(sp.dept),
    sort: SORTS.some((s) => s.value === one(sp.sort)) ? one(sp.sort) : "relevance",
  };
  const filters: Filters = {
    max_price: values.max_price ? Number(values.max_price) : undefined,
    color: values.color || undefined,
    category: values.category || undefined,
    dept: values.dept || undefined,
  };
  const terms = tokens(values.q);

  const [{ shops, products: all }, apiHits] = await Promise.all([
    loadCatalogue().catch(() => ({ shops: [] as ShopSummary[], products: [] as ProductCard[], ok: false })),
    // The API's ranking (keywords, synonyms, hero boost) leads for text queries; local matching fills in the rest.
    values.q
      ? api.searchProducts({ q: values.q } satisfies SearchParams).catch(() => [] as ProductCard[])
      : Promise.resolve([] as ProductCard[]),
  ]);
  const shopById = new Map(shops.map((s) => [s.id, s]));
  const byId = new Map(all.map((p) => [p.id, p]));

  // 1. the text pool (relevance order)
  let pool: ProductCard[];
  if (values.q) {
    const seen = new Set<string>();
    pool = [];
    for (const p of [...apiHits.map((h) => byId.get(h.id) ?? h), ...all.filter((p) => textMatch(p, shopById.get(p.shop_id), terms))])
      if (!seen.has(p.id)) {
        seen.add(p.id);
        pool.push(p);
      }
  } else {
    pool = trending(all, shops, all.length);
  }

  // 2. filters, widening rather than showing nothing (same tolerance as the agent's search tool)
  let results = applyFilters(pool, shopById, filters);
  let widened = false;
  if (!results.length && pool.length && (filters.category || filters.color)) {
    for (const loose of [{ ...filters, category: undefined }, { ...filters, category: undefined, color: undefined }]) {
      results = applyFilters(pool, shopById, loose);
      if (results.length) {
        widened = true;
        break;
      }
    }
  }
  results = sortProducts(results, values.sort);

  // 3. facets from the data (never hard-coded)
  const deptPool = applyFilters(values.q ? pool : all, shopById, { dept: filters.dept });
  const tiles = departments(shops, values.q ? pool : all).filter((t) => t.count > 0);
  const categories = [...new Set(deptPool.map((p) => p.category).filter((c): c is string => !!c))].sort();
  const colors = [...new Set(deptPool.map((p) => p.color?.toLowerCase()).filter((c): c is string => !!c))].sort();
  const pricePool = applyFilters(pool, shopById, { ...filters, max_price: undefined }).map((p) => p.price);
  const priceRange: [number, number] | undefined = pricePool.length > 1 ? [Math.min(...pricePool), Math.max(...pricePool)] : undefined;

  const dept = tiles.find((t) => t.slug === values.dept) ?? (values.dept ? departmentOf(values.dept) : undefined);
  const any = !!(values.q || values.max_price || values.color || values.category || values.dept);
  const summary = [
    values.q && `“${values.q}”`,
    dept?.label,
    values.category && titleCase(values.category),
    values.color && values.color,
    values.max_price && `under ${formatAitShort(Number(values.max_price))} AIT`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mx-auto max-w-[1280px] px-5 pb-32 pt-8 md:px-8 md:pt-12">
      <p className="eyebrow mb-3">Search the market</p>
      <SearchForm
        key={JSON.stringify(values)}
        initial={values}
        categories={categories}
        colors={colors}
        departments={tiles.map((t) => ({ slug: t.slug, label: t.label, count: t.count }))}
        priceRange={priceRange}
        priceStops={priceStops(pricePool)}
      />
      <div className="mb-6 mt-10 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border pt-6">
        <h1
          className="min-w-0 break-words font-display text-[32px] leading-tight text-fg md:text-[44px]"
          data-agent-id="search-results-title"
        >
          {any ? summary : "Everything on the rails"}
        </h1>
        <span className="shrink-0 text-[13px] text-muted" data-agent-id="search-count" aria-live="polite">
          {results.length} {results.length === 1 ? "item" : "items"}
          {widened && " · close matches"}
        </span>
      </div>
      {results.length === 0 ? (
        <EmptyState
          title={all.length ? "Nothing on the rails for that." : "The market is waking up."}
          body={
            all.length
              ? "Try fewer words, or clear a filter. Prices are negotiable, so a slightly higher max price often pays off."
              : "The shops' catalogue didn't load. Give it a few seconds and refresh."
          }
        />
      ) : (
        <ProductGrid products={results} tints={tintMap(shops)} />
      )}
    </div>
  );
}
