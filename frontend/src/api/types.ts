/**
 * Contract types (agentcom/contracts/api.md, data.md, events.md) as zod schemas.
 * Fields marked "additive" are optional extras the UI uses; they are not in contract v0.1 yet
 * (proposed to Lane I). `floor_price` intentionally does not exist anywhere in this file.
 */
import { z } from "zod";

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** events.md "Shared shapes" ProductCard */
export const ProductCardSchema = z.object({
  id: z.string(),
  shop_id: z.string(),
  title: z.string(),
  price: z.number().int(),
  color: z.string().optional(),
  image_url: z.string(),
  thumb_url: z.string(),
  rating: z.number().min(0).max(5).optional(),
  // additive
  shop_slug: z.string().optional(),
  shop_name: z.string().optional(),
  category: z.string().optional(),
  reviews: z.number().int().optional(),
  hero: z.boolean().optional(),
});
export type ProductCard = z.infer<typeof ProductCardSchema>;

/** GET /products/{id}: ProductCard + description, sizes[], images[] (never floor_price) */
export const ProductDetailSchema = ProductCardSchema.extend({
  description: z.string(),
  sizes: z.array(z.string()),
  images: z.array(z.string()),
  // additive
  tags: z.array(z.string()).optional(),
  stock: z.number().int().optional(),
  highlights: z.array(z.string()).optional(),
  materials: z.string().optional(),
});
export type ProductDetail = z.infer<typeof ProductDetailSchema>;

/** GET /shops item */
export const ShopSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  tagline: z.string(),
  logo_url: z.string(),
  theme_color: hexColor,
  agent_name: z.string(),
  voice_id: z.string(),
  // additive
  hero_url: z.string().optional(),
  agent_avatar_url: z.string().optional(),
  agent_title: z.string().optional(),
  category: z.string().optional(),
  city: z.string().optional(),
});
export type ShopSummary = z.infer<typeof ShopSummarySchema>;

export const ShopAgentSchema = z.object({
  name: z.string(),
  title: z.string(),
  voice_id: z.string(),
  persona: z.string(),
  style: z.enum(["firm", "friendly", "flexible"]),
  greeting: z.string(),
  catchphrases: z.array(z.string()).default([]),
  avatar_url: z.string().optional(),
});
export type ShopAgent = z.infer<typeof ShopAgentSchema>;

/** `shop` object inside GET /shops/{slug} */
export const ShopDetailSchema = ShopSummarySchema.extend({
  agent: ShopAgentSchema,
  policies: z
    .object({
      fitting_call_minutes: z.number().int().optional(),
      delivery_days: z.number().int().optional(),
    })
    .optional(),
});
export type ShopDetail = z.infer<typeof ShopDetailSchema>;

/** GET /shops/{slug} */
export const ShopResponseSchema = z.object({
  shop: ShopDetailSchema,
  products: z.array(ProductCardSchema),
});
export type ShopResponse = z.infer<typeof ShopResponseSchema>;

/** GET /products/search */
export const SearchResponseSchema = z.object({ products: z.array(ProductCardSchema) });
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

export type SearchParams = {
  q?: string;
  max_price?: number;
  category?: string;
  color?: string;
};

export const ApiErrorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

/** The catalogue surface the UI depends on. Mock and HTTP implementations both satisfy it. */
export interface CatalogueApi {
  getShops(): Promise<ShopSummary[]>;
  getShop(slug: string): Promise<ShopResponse | null>;
  getProduct(id: string): Promise<ProductDetail | null>;
  searchProducts(params?: SearchParams): Promise<ProductCard[]>;
}
