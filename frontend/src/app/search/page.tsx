import type { Metadata } from "next";
import { api, type ProductCard, type SearchParams } from "@/api";
import { EmptyState } from "@/components/EmptyState";
import { ProductGrid } from "@/components/catalogue/ProductGrid";
import { SearchForm, type SearchValues } from "@/components/catalogue/SearchForm";
import { tintMap } from "@/lib/catalogue";
import { formatAit, titleCase } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = one((await searchParams).q);
  return { title: q ? `“${q}”` : "Search" };
}

/** Same tolerance as the agent's search tool: suit/suits, then wider, rather than nothing. */
async function searchWide(p: SearchParams): Promise<{ products: ProductCard[]; widened: boolean }> {
  const cat = p.category;
  const cats = cat ? [...new Set([cat, cat.replace(/s$/, ""), cat.replace(/s$/, "") + "s"]), undefined] : [undefined];
  for (const c of cats) {
    const products = await api.searchProducts({ ...p, category: c }).catch(() => []);
    if (products.length) return { products, widened: c !== cat };
  }
  if (p.color) {
    const products = await api.searchProducts({ ...p, category: undefined, color: undefined }).catch(() => []);
    if (products.length) return { products, widened: true };
  }
  return { products: [], widened: false };
}

export default async function SearchPage({ searchParams }: Props) {
  const sp = await searchParams;
  const values: SearchValues = {
    q: one(sp.q),
    max_price: one(sp.max_price).replace(/[^\d]/g, ""),
    color: one(sp.color),
    category: one(sp.category),
  };
  const params: SearchParams = {
    q: values.q || undefined,
    max_price: values.max_price ? Number(values.max_price) : undefined,
    color: values.color || undefined,
    category: values.category || undefined,
  };
  const [{ products, widened }, all, shops] = await Promise.all([
    searchWide(params),
    api.searchProducts().catch(() => [] as ProductCard[]),
    api.getShops().catch(() => []),
  ]);
  const pool = [...all, ...products];
  const categories = [...new Set(pool.map((p) => p.category).filter((c): c is string => !!c))].sort();
  const colors = [...new Set(pool.map((p) => p.color?.toLowerCase()).filter((c): c is string => !!c))].sort();
  const any = !!(values.q || values.max_price || values.color || values.category);
  const summary = [
    values.q && `“${values.q}”`,
    values.category && titleCase(values.category),
    values.color && values.color,
    values.max_price && `under ${formatAit(Number(values.max_price))} AIT`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mx-auto max-w-[1280px] px-5 pb-28 pt-8 md:px-8 md:pt-12">
      <p className="eyebrow mb-3">Search the market</p>
      <SearchForm key={JSON.stringify(values)} initial={values} categories={categories} colors={colors} />
      <div className="mb-6 mt-10 flex items-baseline justify-between gap-4 border-t border-border pt-6">
        <h1 className="font-display text-[32px] leading-tight text-fg md:text-[44px]" data-agent-id="search-results-title">
          {any ? summary : "Everything on the rails"}
        </h1>
        <span className="shrink-0 text-[13px] text-muted" data-agent-id="search-count" aria-live="polite">
          {products.length} {products.length === 1 ? "piece" : "pieces"}
          {widened && " · close matches"}
        </span>
      </div>
      {products.length === 0 ? (
        <EmptyState
          title="Nothing on the rails for that."
          body="Try fewer words, or clear a filter. Prices are negotiable, so a slightly higher max price often pays off."
        />
      ) : (
        <ProductGrid products={products} tints={tintMap(shops)} />
      )}
    </div>
  );
}
