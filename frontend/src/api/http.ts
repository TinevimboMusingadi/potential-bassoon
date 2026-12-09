/** Real backend client (contracts/api.md). Client-safe: no Node APIs. */
import { z } from "zod";
import { apiUrl } from "./config";
import {
  ApiErrorSchema,
  ProductDetailSchema,
  SearchResponseSchema,
  ShopResponseSchema,
  ShopSummarySchema,
  type CatalogueApi,
  type SearchParams,
} from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit & { allow404?: false }): Promise<T>;
async function request<T>(path: string, schema: z.ZodType<T>, init: RequestInit & { allow404: true }): Promise<T | null>;
async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit & { allow404?: boolean },
): Promise<T | null> {
  // At build time a sleeping API must not stall `next build` (B10): give up quickly, callers fall back.
  const building = process.env.NEXT_PHASE === "phase-production-build";
  const res = await fetch(`${apiUrl}${path}`, {
    ...(building ? { signal: AbortSignal.timeout(20_000) } : {}),
    ...init,
    headers: { Accept: "application/json", ...init?.headers },
    next: { revalidate: 30 },
  } as RequestInit);
  if (res.status === 404 && init?.allow404) return null;
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const parsed = ApiErrorSchema.safeParse(body);
    throw new ApiError(
      res.status,
      parsed.success ? parsed.data.error.code : "http_error",
      parsed.success ? parsed.data.error.message : res.statusText,
    );
  }
  return schema.parse(await res.json());
}

export const httpApi: CatalogueApi = {
  getShops: () => request("/shops", z.array(ShopSummarySchema)),
  getShop: (slug) => request(`/shops/${encodeURIComponent(slug)}`, ShopResponseSchema, { allow404: true }),
  getProduct: (id) => request(`/products/${encodeURIComponent(id)}`, ProductDetailSchema, { allow404: true }),
  searchProducts: async (params: SearchParams = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
    const { products } = await request(`/products/search?${qs}`, SearchResponseSchema);
    return products;
  },
};
