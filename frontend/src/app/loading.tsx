import { ProductCardSkeleton } from "@/components/catalogue/ProductCard";

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1280px] px-5 pt-12 md:px-8 md:pt-20" aria-busy aria-label="Loading">
      <div className="h-12 w-2/3 max-w-[520px] rounded-full bg-surface-2" />
      <div className="mt-4 h-4 w-1/2 max-w-[360px] rounded-full bg-surface-2" />
      <div className="mt-14 grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <ProductCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}
