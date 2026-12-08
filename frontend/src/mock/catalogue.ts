"use client";
import type { ProductCard } from "@/api/types";

export type MockShop = {
  id: string;
  slug: string;
  name: string;
  theme_color: string;
  agent_name: string;
  voice_id: string;
  category?: string;
  greeting: string;
  catchphrases: string[];
  style: "firm" | "friendly" | "flexible";
};
export type MockCatalogue = { shops: MockShop[]; products: ProductCard[] };

/**
 * Minimal built-in catalogue (real ids from data/shops) so the scripted demo still runs if the
 * snapshot route is unreachable. Images are blank: the UI renders its premium placeholder.
 */
const FALLBACK: MockCatalogue = {
  shops: [
    {
      id: "harare-tailoring",
      slug: "harare-tailoring",
      name: "Harare Tailoring Co.",
      theme_color: "#1E3A8A",
      agent_name: "Tendai",
      voice_id: "onyx",
      category: "suits",
      greeting: "Mhoro! Welcome to Harare Tailoring. What's the occasion?",
      catchphrases: ["Quality speaks for itself.", "Eish, you drive a hard bargain!", "A good suit is cut, not bought."],
      style: "firm",
    },
    {
      id: "sable-and-steel",
      slug: "sable-and-steel",
      name: "Sable & Steel",
      theme_color: "#A1A1AA",
      agent_name: "Rufaro",
      voice_id: "echo",
      category: "watches",
      greeting: "Makadii! Welcome to Sable & Steel. Looking for an everyday watch or something special?",
      catchphrases: ["Let's make it a bundle!", "Now that's a watch that turns heads.", "Tell you what, I'll throw in a strap."],
      style: "flexible",
    },
  ],
  products: [
    p("ht-p01", "harare-tailoring", "Harare Tailoring Co.", "Navy Slim-Fit Two-Piece", 450, "suit", "navy", 4.8),
    p("ht-p02", "harare-tailoring", "Harare Tailoring Co.", "Charcoal Three-Piece Suit", 560, "suit", "charcoal grey", 4.7),
    p("ht-p03", "harare-tailoring", "Harare Tailoring Co.", "Midnight Shawl-Collar Tuxedo", 620, "suit", "midnight blue", 4.9),
    p("ht-p10", "harare-tailoring", "Harare Tailoring Co.", "Burgundy Silk Tie", 55, "tie", "burgundy", 4.6),
    p("ss-p01", "sable-and-steel", "Sable & Steel", "Silver Automatic, Blue Dial", 600, "watch", "silver steel with sunburst blue dial", 4.8),
    p("ss-p06", "sable-and-steel", "Sable & Steel", "Minimalist White Dial, Mesh", 185, "watch", "silver with white dial", 4.5),
    p("ss-p12", "sable-and-steel", "Sable & Steel", "Italian Leather Watch Strap", 75, "accessory", "cognac brown", 4.6),
  ],
};

function p(id: string, shop: string, shopName: string, title: string, price: number, category: string, color: string, rating: number): ProductCard {
  return { id, shop_id: shop, shop_slug: shop, shop_name: shopName, title, price, category, color, rating, image_url: "", thumb_url: "" };
}

let cached: Promise<MockCatalogue> | null = null;

export function loadMockCatalogue(): Promise<MockCatalogue> {
  cached ??= fetch("/agent/mock-catalogue", { cache: "force-cache" })
    .then((r) => (r.ok ? (r.json() as Promise<MockCatalogue>) : FALLBACK))
    .then((c) => (c.products?.length ? c : FALLBACK))
    .catch(() => FALLBACK);
  return cached;
}
