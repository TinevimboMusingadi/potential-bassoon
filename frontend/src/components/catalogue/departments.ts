/**
 * Departments: broad, human aisles (Fashion, Tech, Cars…) derived from the data, so new shops
 * and categories appear on the home page and in /search without code changes. A shop's
 * `category` decides its department; unknown categories become their own department.
 */
import type { ProductCard, ShopSummary } from "@/api/types";
import { titleCase } from "@/lib/utils";

const RULES: { slug: string; label: string; blurb: string; re: RegExp }[] = [
  { slug: "fashion", label: "Fashion", blurb: "Suits, dresses, tailoring", re: /suit|dress|tailor|fashion|cloth|apparel|atelier|gown|shirt/ },
  { slug: "sneakers", label: "Sneakers", blurb: "Fresh pairs, every street", re: /sneaker|shoe|boot|kick|footwear/ },
  { slug: "leather", label: "Leather", blurb: "Bags, belts, wallets", re: /leather|bag/ },
  { slug: "watches", label: "Watches", blurb: "Time, beautifully kept", re: /^watch|watches|horolog/ },
  { slug: "tech", label: "Tech", blurb: "Phones, laptops, power", re: /electronic|phone|laptop|tech|computer|gadget/ },
  { slug: "wearables", label: "Wearables", blurb: "Smartwatches, rings, bands", re: /wearable|fitness|smartwatch/ },
  { slug: "cars", label: "Cars", blurb: "Hatchbacks to 4x4s", re: /\bcars?\b|motor|vehicle|auto/ },
  { slug: "fabrics", label: "Fabrics", blurb: "Wax prints, linen, notions", re: /fabric|textile|material/ },
  { slug: "home", label: "Home & Solar", blurb: "Kitchen, cooling, solar", re: /home|kitchen|solar|appliance|furniture/ },
  { slug: "beauty", label: "Beauty", blurb: "Hair, wigs, nails", re: /beauty|hair|cosmetic|salon|skin|makeup/ },
  { slug: "gaming", label: "Gaming", blurb: "Consoles and controllers", re: /gam(e|ing)|console/ },
];

export type Department = { slug: string; label: string; blurb: string };

export function departmentOf(category?: string): Department {
  const c = (category ?? "").toLowerCase().trim();
  const hit = RULES.find((r) => r.re.test(c));
  if (hit) return { slug: hit.slug, label: hit.label, blurb: hit.blurb };
  const slug = c.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "more";
  return { slug, label: titleCase(c || "More"), blurb: "" };
}

export type DepartmentTile = Department & {
  shops: ShopSummary[];
  count: number;
  cover?: ProductCard;
  tint: string;
};

const coverScore = (p: ProductCard) => (p.hero ? 10 : 0) + (p.rating ?? 3.5) + Math.log10((p.reviews ?? 1) + 10);

/** Departments in shop order (the home-page order), each with its shops, product count and cover image. */
export function departments(shops: ShopSummary[], products: ProductCard[]): DepartmentTile[] {
  const out = new Map<string, DepartmentTile>();
  for (const s of shops) {
    const d = departmentOf(s.category);
    const t = out.get(d.slug) ?? { ...d, shops: [], count: 0, tint: s.theme_color };
    t.shops.push(s);
    out.set(d.slug, t);
  }
  const deptOfShop = new Map(shops.map((s) => [s.id, departmentOf(s.category).slug]));
  for (const p of products) {
    const t = out.get(deptOfShop.get(p.shop_id) ?? "");
    if (!t) continue;
    t.count++;
    if (p.image_url && (!t.cover || coverScore(p) > coverScore(t.cover))) t.cover = p;
  }
  return [...out.values()];
}

/** Products whose shop belongs to a department. */
export function inDepartment(products: ProductCard[], shops: ShopSummary[], slug: string) {
  const ids = new Set(shops.filter((s) => departmentOf(s.category).slug === slug).map((s) => s.id));
  return products.filter((p) => ids.has(p.shop_id));
}
