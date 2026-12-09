"use client";
import Link from "next/link";
import type { ProductCard as ProductCardT } from "@/api/types";
import { cn, sentenceCase } from "@/lib/utils";
import { useSettings } from "@/stores/settings";
import { useHydrated } from "@/visuals/env";
import { MediaFrame } from "./MediaFrame";
import { Price } from "./Price";
import { Rating } from "./Rating";

/**
 * Contract ProductCard. Uses `thumb_url` in low-data mode, `image_url` otherwise.
 * `lowData` prop overrides the stored preference (handy for previews).
 */
export function ProductCard({
  product,
  lowData,
  tint,
  priority,
  showShop = true,
  className,
}: {
  product: ProductCardT;
  lowData?: boolean;
  tint?: string;
  priority?: boolean;
  showShop?: boolean;
  className?: string;
}) {
  const storedLow = useSettings((s) => s.lowData);
  // Settings come from localStorage: use them only after hydration so server and client HTML agree.
  const hydrated = useHydrated();
  const low = lowData ?? (hydrated && storedLow);
  const src = low ? product.thumb_url || product.image_url : product.image_url;
  return (
    <Link
      href={`/product/${product.id}`}
      data-agent-id={`product-${product.id}`}
      className={cn("group flex flex-col gap-3 rounded-[var(--radius-card)] outline-offset-4", className)}
    >
      <MediaFrame
        src={src}
        alt={product.title}
        category={product.category}
        tint={tint}
        sizes="(min-width: 1024px) 300px, (min-width: 640px) 33vw, 50vw"
        priority={priority}
        className="aspect-[4/5] rounded-[var(--radius-card)]"
        imgClassName="group-hover:scale-[1.025]"
      />
      <div className="flex flex-col gap-1 px-0.5">
        <h3 className="line-clamp-2 min-h-[2.75em] text-[14px] font-medium leading-snug tracking-[-0.01em] text-fg sm:text-[15px]">
          {product.title}
        </h3>
        <p className="truncate text-[13px] text-muted">
          {showShop && product.shop_name ? product.shop_name : product.color ? sentenceCase(product.color) : "\u00a0"}
        </p>
        <div className="mt-1 flex items-center justify-between gap-x-3 gap-y-1">
          <Price amount={product.price} compact usd="auto" className="min-w-0 text-[14px] font-medium text-fg" />
          <Rating value={product.rating} className="shrink-0" />
        </div>
      </div>
    </Link>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <div className="studio shimmer aspect-[4/5] rounded-[var(--radius-card)]" />
      <div className="h-4 w-3/4 rounded-full bg-surface-2" />
      <div className="h-3 w-1/3 rounded-full bg-surface-2" />
    </div>
  );
}
