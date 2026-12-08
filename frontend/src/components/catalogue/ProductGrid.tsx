import type { ProductCard as ProductCardT } from "@/api/types";
import { Stagger, StaggerItem } from "@/components/motion/Stagger";
import { cn } from "@/lib/utils";
import { ProductCard } from "./ProductCard";

export function ProductGrid({
  products,
  tints,
  showShop = true,
  className,
}: {
  products: ProductCardT[];
  tints?: Record<string, string>;
  showShop?: boolean;
  className?: string;
}) {
  return (
    <Stagger as="ul" className={cn("grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 lg:gap-y-12", className)}>
      {products.map((p, i) => (
        <StaggerItem as="li" key={p.id}>
          <ProductCard product={p} showShop={showShop} priority={i < 4} tint={tints?.[p.shop_id]} />
        </StaggerItem>
      ))}
    </Stagger>
  );
}
