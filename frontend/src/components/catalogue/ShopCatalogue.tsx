"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import type { ProductCard as ProductCardT } from "@/api/types";
import { EmptyState } from "@/components/EmptyState";
import { Chip } from "@/components/ui/chip";
import { titleCase } from "@/lib/utils";
import { ProductCard } from "./ProductCard";

/**
 * Product colours are descriptive ("silver steel with sunburst blue dial"), so chips group them
 * into families: the family word that appears first in the description wins.
 */
const FAMILIES: { family: string; swatch: string; words: string[] }[] = [
  { family: "Navy", swatch: "#1E2A4A", words: ["navy", "indigo"] },
  { family: "Black", swatch: "#141414", words: ["black", "onyx"] },
  { family: "White", swatch: "#F5F5F4", words: ["white"] },
  { family: "Grey", swatch: "#6B6B70", words: ["charcoal", "grey", "gray", "graphite", "slate"] },
  { family: "Silver", swatch: "#C0C2C7", words: ["silver", "steel", "titanium", "chrome"] },
  { family: "Gold", swatch: "#C9A24A", words: ["rose gold", "gold", "champagne", "brass"] },
  { family: "Brown", swatch: "#7A4A26", words: ["brown", "cognac", "chestnut", "chocolate", "walnut"] },
  { family: "Tan", swatch: "#B88A5A", words: ["tan", "camel", "sand", "beige", "khaki"] },
  { family: "Cream", swatch: "#EFE6D2", words: ["cream", "ivory", "ecru", "natural"] },
  { family: "Blue", swatch: "#2851A3", words: ["blue", "sapphire", "cobalt"] },
  { family: "Green", swatch: "#2F6B45", words: ["green", "emerald", "olive", "forest"] },
  { family: "Pink", swatch: "#E7A1B0", words: ["pink", "blush", "rose"] },
  { family: "Red", swatch: "#9B1C2E", words: ["red", "oxblood", "burgundy", "maroon", "wine"] },
  { family: "Orange", swatch: "#F97316", words: ["orange", "rust"] },
];

export function colorFamily(color?: string) {
  if (!color) return null;
  const c = color.toLowerCase();
  let best: (typeof FAMILIES)[number] | null = null;
  let at = Infinity;
  for (const f of FAMILIES)
    for (const w of f.words) {
      const i = c.search(new RegExp(`\\b${w}`));
      if (i >= 0 && i < at) [best, at] = [f, i];
    }
  return best ?? { family: titleCase(c.split(/\s+/)[0]), swatch: "", words: [] };
}

export function ShopCatalogue({ products, tint }: { products: ProductCardT[]; tint: string }) {
  const [category, setCategory] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const categories = useMemo(() => [...new Set(products.map((p) => p.category).filter(Boolean))] as string[], [products]);
  const colors = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of products) {
      const f = colorFamily(p.color);
      if (f && !m.has(f.family)) m.set(f.family, f.swatch);
    }
    return [...m.entries()];
  }, [products]);
  const shown = products.filter(
    (p) => (!category || p.category === category) && (!color || colorFamily(p.color)?.family === color),
  );

  if (products.length === 0)
    return <EmptyState title="The rails are being stocked." body="This shop's catalogue is on its way. Check back shortly." />;

  return (
    <div>
      <div className="sticky top-[var(--header-h)] z-30 -mx-5 mb-8 border-b border-border bg-[color-mix(in_oklab,var(--bg)_94%,transparent)] px-5 py-3 md:mx-0 md:rounded-none md:px-0">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          <Chip active={!category && !color} onClick={() => (setCategory(null), setColor(null))} data-agent-id="filter-all">
            All
            <span className="tabular text-[12px] opacity-60">{products.length}</span>
          </Chip>
          {categories.length > 1 &&
            categories.map((c) => (
              <Chip
                key={c}
                active={category === c}
                onClick={() => setCategory(category === c ? null : c)}
                data-agent-id={`filter-category-${c}`}
              >
                {titleCase(c)}
              </Chip>
            ))}
          {colors.length > 1 && <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />}
          {colors.length > 1 &&
            colors.map(([c, swatch]) => (
              <Chip
                key={c}
                active={color === c}
                swatch={swatch || undefined}
                onClick={() => setColor(color === c ? null : c)}
                data-agent-id={`filter-color-${c.toLowerCase()}`}
              >
                {c}
              </Chip>
            ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <EmptyState title="Nothing in that cut." body="Try another colour or category." />
      ) : (
        <motion.ul layout className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 lg:gap-y-12">
          <AnimatePresence initial mode="popLayout">
            {shown.map((p, i) => (
              <motion.li
                key={p.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0, transition: { type: "spring", stiffness: 400, damping: 40, delay: i * 0.03 } }}
                exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
              >
                <ProductCard product={p} tint={tint} showShop={false} priority={i < 4} />
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
      )}
    </div>
  );
}
