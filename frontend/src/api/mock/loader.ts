/**
 * Mock catalogue: reads ../data/shops/** on the server and maps it to contract shapes.
 * - `floor_price` is dropped here (explicit field picking + zod strip). It never reaches the client.
 * - Tolerates a missing or half-written data folder (another lane generates it): bad files are skipped.
 */
import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import { z } from "zod";
import {
  ProductCardSchema,
  ProductDetailSchema,
  ShopDetailSchema,
  type CatalogueApi,
  type ProductCard,
  type ProductDetail,
  type SearchParams,
  type ShopDetail,
  type ShopSummary,
} from "../types";

const DATA_DIR = path.resolve(process.cwd(), process.env.MUSIKA_DATA_DIR ?? "../data/shops");
const PUBLIC_DIR = path.resolve(process.cwd(), "public");

/** Home-page order if index.json is absent: suits and watches lead the demo. */
const DEFAULT_ORDER = ["harare-tailoring", "sable-and-steel", "kopje-kicks", "zuva-atelier", "mbare-leather"];

// ---- raw file schemas (lenient) -------------------------------------------------------------
const RawShop = z.object({
  slug: z.string().optional(),
  name: z.string(),
  tagline: z.string().default(""),
  category: z.string().optional(),
  city: z.string().optional(),
  theme_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .catch("#78716C"),
  logo: z.string().optional(),
  agent: z.object({
    name: z.string(),
    title: z.string().default("Sales Agent"),
    voice_id: z.string().default("alloy"),
    persona: z.string().default(""),
    style: z.enum(["firm", "friendly", "flexible"]).catch("friendly"),
    greeting: z.string().default(""),
    catchphrases: z.array(z.string()).default([]),
    avatar: z.string().optional(),
  }),
  policies: z
    .object({
      fitting_call_minutes: z.number().int().optional(),
      delivery_days: z.number().int().optional(),
    })
    .optional(),
});

const RawProduct = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().default(""),
  category: z.string().default(""),
  color: z.string().optional(),
  tags: z.array(z.string()).default([]),
  sizes: z.array(z.string()).default([]),
  list_price: z.number(),
  // floor_price is deliberately not declared: zod strips unknown keys, so it is dropped on read.
  stock: z.number().int().optional(),
  rating: z.number().optional(),
  reviews: z.number().int().optional(),
  image: z.string().optional(),
  thumb: z.string().optional(),
  images: z.array(z.string()).optional(),
  hero: z.boolean().optional(),
  highlights: z.array(z.string()).optional(),
  materials: z.union([z.string(), z.array(z.string())]).optional(),
});
type RawProduct = z.infer<typeof RawProduct>;

type LoadedShop = { detail: ShopDetail; products: ProductDetail[] };

// ---- helpers ----------------------------------------------------------------------------------
async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return undefined;
  }
}

async function exists(file: string) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

type Manifest = Record<string, string[]>;
let manifestCache: Promise<Manifest> | null = null;
/** Written by scripts/sync-shop-images.mjs: the images actually present in public/shops at build time. */
function servableImages(): Promise<Manifest> {
  manifestCache ??= readJson(path.join(PUBLIC_DIR, "shops", "manifest.json")).then((m) =>
    m && typeof m === "object" ? (m as Manifest) : {},
  );
  return manifestCache;
}

/**
 * data.md: `images/p01.webp` -> `/shops/<slug>/p01.webp` (served from public/shops, filled by `npm run sync-shops`).
 * Returns "" when the image isn't servable so the UI renders its placeholder instead of a broken image.
 * - production: trusts the build-time manifest (public/ can't change after build).
 * - dev: checks the disk, and copies images that appeared in data/ after `predev` ran.
 */
async function imageUrl(slug: string, rel: string | undefined): Promise<string> {
  if (!rel) return "";
  const file = path.basename(rel);
  const url = `/shops/${slug}/${file}`;
  if (process.env.NODE_ENV !== "development") {
    return (await servableImages())[slug]?.includes(file) ? url : "";
  }
  const served = path.join(PUBLIC_DIR, "shops", slug, file);
  if (await exists(served)) return url;
  const source = path.join(DATA_DIR, slug, "images", file);
  if (!(await exists(source))) return "";
  try {
    await fs.mkdir(path.dirname(served), { recursive: true });
    await fs.copyFile(source, served);
    return url;
  } catch {
    return "";
  }
}

async function firstImage(slug: string, candidates: string[]) {
  for (const c of candidates) {
    const url = await imageUrl(slug, `images/${c}`);
    if (url) return url;
  }
  return "";
}

async function mapProduct(raw: RawProduct, shop: ShopDetail): Promise<ProductDetail> {
  const image_url = await imageUrl(shop.slug, raw.image);
  const thumb_url = (await imageUrl(shop.slug, raw.thumb)) || image_url;
  const extra = await Promise.all((raw.images ?? []).map((i) => imageUrl(shop.slug, i)));
  const images = [image_url, ...extra].filter((u, i, a) => u && a.indexOf(u) === i);
  // Explicit pick: floor_price is never copied.
  return ProductDetailSchema.parse({
    id: raw.id,
    shop_id: shop.id,
    shop_slug: shop.slug,
    shop_name: shop.name,
    title: raw.title,
    price: Math.round(raw.list_price),
    color: raw.color,
    category: raw.category || undefined,
    image_url,
    thumb_url,
    rating: raw.rating !== undefined ? Math.min(5, Math.max(0, raw.rating)) : undefined,
    reviews: raw.reviews,
    hero: raw.hero,
    description: raw.description,
    sizes: raw.sizes,
    images,
    tags: raw.tags,
    stock: raw.stock,
    highlights: raw.highlights,
    materials: Array.isArray(raw.materials) ? raw.materials.join(", ") : raw.materials,
  });
}

async function loadShop(slug: string): Promise<LoadedShop | null> {
  const dir = path.join(DATA_DIR, slug);
  const parsed = RawShop.safeParse(await readJson(path.join(dir, "shop.json")));
  if (!parsed.success) return null;
  const s = parsed.data;
  const detail: ShopDetail = ShopDetailSchema.parse({
    id: slug,
    slug,
    name: s.name,
    tagline: s.tagline,
    logo_url: await imageUrl(slug, s.logo ?? "images/logo.webp"),
    theme_color: s.theme_color,
    agent_name: s.agent.name,
    voice_id: s.agent.voice_id,
    hero_url: await firstImage(slug, ["hero.webp", "hero.jpg", "hero.png"]),
    agent_avatar_url: await imageUrl(slug, s.agent.avatar ?? "images/agent.webp"),
    agent_title: s.agent.title,
    category: s.category,
    city: s.city,
    agent: {
      name: s.agent.name,
      title: s.agent.title,
      voice_id: s.agent.voice_id,
      persona: s.agent.persona,
      style: s.agent.style,
      greeting: s.agent.greeting,
      catchphrases: s.agent.catchphrases,
    },
    policies: s.policies,
  });
  detail.agent.avatar_url = detail.agent_avatar_url;

  const rawProducts = await readJson(path.join(dir, "products.json"));
  const items = Array.isArray(rawProducts) ? rawProducts : [];
  const products: ProductDetail[] = [];
  for (const item of items) {
    const p = RawProduct.safeParse(item);
    if (p.success) products.push(await mapProduct(p.data, detail));
  }
  // Hero product first, then catalogue order.
  products.sort((a, b) => Number(!!b.hero) - Number(!!a.hero));
  return { detail, products };
}

async function shopOrder(): Promise<string[]> {
  let dirs: string[] = [];
  try {
    dirs = (await fs.readdir(DATA_DIR, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
  const index = await readJson(path.join(DATA_DIR, "index.json"));
  const fromIndex = Array.isArray(index)
    ? index
        .map((e) => (typeof e === "string" ? e : e && typeof e === "object" && "slug" in e ? String(e.slug) : null))
        .filter((s): s is string => !!s)
    : DEFAULT_ORDER;
  const rest = dirs.filter((d) => !fromIndex.includes(d)).sort();
  return [...fromIndex.filter((s) => dirs.includes(s)), ...rest];
}

/** One read of the whole catalogue per request (React cache dedupes across components). */
const loadAll = cache(async (): Promise<LoadedShop[]> => {
  const slugs = await shopOrder();
  const shops = await Promise.all(slugs.map(loadShop));
  return shops.filter((s): s is LoadedShop => !!s);
});

const toCard = (p: ProductDetail): ProductCard => ProductCardSchema.parse(p);
const toSummary = (d: ShopDetail): ShopSummary => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { agent, policies, ...summary } = d;
  return summary;
};

const norm = (s: string) => s.toLowerCase().trim();

export const mockApi: CatalogueApi = {
  async getShops() {
    return (await loadAll()).map((s) => toSummary(s.detail));
  },
  async getShop(slug) {
    const shop = (await loadAll()).find((s) => s.detail.slug === slug);
    return shop ? { shop: shop.detail, products: shop.products.map(toCard) } : null;
  },
  async getProduct(id) {
    for (const s of await loadAll()) {
      const p = s.products.find((p) => p.id === id);
      if (p) return p;
    }
    return null;
  },
  async searchProducts(params: SearchParams = {}) {
    const terms = params.q ? norm(params.q).split(/\s+/).filter(Boolean) : [];
    const out: ProductCard[] = [];
    for (const s of await loadAll()) {
      for (const p of s.products) {
        if (params.max_price !== undefined && p.price > params.max_price) continue;
        if (params.category && norm(p.category ?? "") !== norm(params.category)) continue;
        if (params.color && !norm(p.color ?? "").includes(norm(params.color))) continue;
        if (terms.length) {
          const hay = norm(
            [p.title, p.description, p.category, p.color, s.detail.name, s.detail.category, ...(p.tags ?? [])].join(" "),
          );
          if (!terms.every((t) => hay.includes(t))) continue;
        }
        out.push(toCard(p));
      }
    }
    return out;
  },
};
