/**
 * Whole-catalogue helpers for Server Components (home, /search, generateStaticParams).
 *
 *   import { loadCatalogue, safeStaticParams } from "@/api/catalogue";
 *
 * `/products/search` caps results (12), so the full catalogue is read shop by shop.
 * Build-time resilience (B10): while `next build` runs, an unreachable API yields an empty
 * catalogue instead of failing the build; pages then render on demand. At runtime errors
 * are re-thrown so ISR keeps serving the last good page rather than caching an empty one.
 */
import "server-only";
import { cache } from "react";
import { api } from "./index";
import type { ProductCard, ShopSummary } from "./types";

export const isBuildPhase = () => process.env.NEXT_PHASE === "phase-production-build";

export type Catalogue = { shops: ShopSummary[]; products: ProductCard[]; ok: boolean };

async function readAll(): Promise<Catalogue> {
  const shops = await api.getShops();
  const lists = await Promise.all(
    shops.map((s) =>
      api
        .getShop(s.slug)
        .then((r) => r?.products ?? [])
        .catch(() => [] as ProductCard[]),
    ),
  );
  const products = lists.flatMap((list, i) =>
    list.map((p) => ({ ...p, shop_slug: p.shop_slug ?? shops[i].slug, shop_name: p.shop_name ?? shops[i].name })),
  );
  return { shops, products, ok: true };
}

/** Every shop and every product (deduped per request). Empty (ok: false) only during the build. */
export const loadCatalogue = cache(async (): Promise<Catalogue> => {
  try {
    return await readAll();
  } catch (e) {
    if (isBuildPhase()) {
      console.warn(`[catalogue] API unreachable at build time; rendering on demand. (${(e as Error).message})`);
      return { shops: [], products: [], ok: false };
    }
    throw e;
  }
});

/** generateStaticParams wrapper: never fails the build; [] means "render every page on demand". */
export async function safeStaticParams<T>(fn: () => Promise<T[]>): Promise<T[]> {
  try {
    return await fn();
  } catch (e) {
    console.warn(`[catalogue] generateStaticParams skipped: ${(e as Error).message}`);
    return [];
  }
}
