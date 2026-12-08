import type { ProductCard, ShopSummary } from "@/api/types";

/** Trending: each featured shop's hero piece (suits, watches first), then by rating weighted by review volume. */
export function trending(products: ProductCard[], shops: ShopSummary[], limit = 8): ProductCard[] {
  const order = new Map(shops.map((s, i) => [s.id, i]));
  const heroes = products
    .filter((p) => p.hero)
    .sort((a, b) => (order.get(a.shop_id) ?? 99) - (order.get(b.shop_id) ?? 99));
  const score = (p: ProductCard) => (p.rating ?? 3.5) * Math.log10((p.reviews ?? 1) + 10);
  const rest = products.filter((p) => !p.hero).sort((a, b) => score(b) - score(a));
  return [...heroes, ...rest].slice(0, limit);
}

export const tintMap = (shops: Pick<ShopSummary, "id" | "theme_color">[]) =>
  Object.fromEntries(shops.map((s) => [s.id, s.theme_color]));
