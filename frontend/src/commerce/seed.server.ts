/**
 * Server-side seed for the mock commerce store: real products/shops from data/shops via the
 * existing catalogue API. Only public ProductCard fields cross to the client (no floor_price).
 */
import "server-only";
import { api } from "@/api";
import { isBuildPhase } from "@/api/catalogue";
import type { ProductCard } from "@/api/types";
import type { CommerceSeed, OwnerShop } from "./types";

/** Products referenced by the seeded orders (see seed-state.ts). */
export const SEED_PRODUCT_IDS = [
  "ht-p01",
  "ht-p02",
  "ht-p03",
  "ht-p04",
  "ht-p05",
  "ht-p06",
  "ss-p02",
  "kk-p01",
  "za-p02",
];

export async function getCommerceSeed(): Promise<CommerceSeed> {
  const [cards, shops] = await Promise.all([
    Promise.all(SEED_PRODUCT_IDS.map((id) => api.getProduct(id))),
    api.getShops(),
  ]).catch((e: Error) => {
    // B10: a sleeping API must not fail `next build`; pages hydrate their data at runtime.
    if (!isBuildPhase()) throw e;
    console.warn(`[commerce] API unreachable at build time; empty seed. (${e.message})`);
    return [[], []] as [Awaited<ReturnType<typeof api.getProduct>>[], Awaited<ReturnType<typeof api.getShops>>];
  });
  const products: Record<string, ProductCard> = {};
  for (const p of cards) {
    if (!p) continue;
    products[p.id] = {
      id: p.id,
      shop_id: p.shop_id,
      title: p.title,
      price: p.price,
      color: p.color,
      image_url: p.image_url,
      thumb_url: p.thumb_url,
      rating: p.rating,
      shop_slug: p.shop_slug,
      shop_name: p.shop_name,
      category: p.category,
    };
  }
  const ownerShops: OwnerShop[] = shops.map((s) => ({
    id: s.id,
    slug: s.slug,
    name: s.name,
    theme_color: s.theme_color,
    agent_name: s.agent_name,
    agent_title: s.agent_title,
    agent_avatar_url: s.agent_avatar_url,
    logo_url: s.logo_url,
  }));
  return { me: { id: "u_tinashe", name: "Tinashe", phone: "+263 77 412 0388" }, products, shops: ownerShops };
}
