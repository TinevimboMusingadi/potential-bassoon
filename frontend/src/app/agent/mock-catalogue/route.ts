/**
 * Catalogue snapshot for the in-browser mock server (src/mock). Static at build time.
 * Only contract-safe fields: ProductCard + shop summary + the sales agent's public persona
 * (greeting, catchphrases, style). `floor_price` never leaves the server.
 */
import { api } from "@/api";
import { isMockApi } from "@/api/config";

export const dynamic = "force-static";

export async function GET() {
  if (!isMockApi) return Response.json({ shops: [], products: [] });
  const summaries = await api.getShops();
  const full = (await Promise.all(summaries.map((s) => api.getShop(s.slug)))).filter((x) => !!x);
  return Response.json({
    shops: full.map(({ shop }) => ({
      id: shop.id,
      slug: shop.slug,
      name: shop.name,
      theme_color: shop.theme_color,
      agent_name: shop.agent_name,
      voice_id: shop.voice_id,
      category: shop.category,
      greeting: shop.agent.greeting,
      catchphrases: shop.agent.catchphrases,
      style: shop.agent.style,
    })),
    products: full.flatMap((f) => f.products),
  });
}
