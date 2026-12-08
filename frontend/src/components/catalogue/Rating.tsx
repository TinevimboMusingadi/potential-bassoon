import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

export function Rating({ value, reviews, className }: { value?: number; reviews?: number; className?: string }) {
  if (value === undefined) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[13px] text-muted", className)}>
      <Star className="size-3.5 fill-current text-fg" strokeWidth={0} aria-hidden />
      <span className="tabular text-fg">{value.toFixed(1)}</span>
      {reviews !== undefined && <span className="tabular">({reviews.toLocaleString("en-US")})</span>}
      <span className="sr-only">out of 5 stars</span>
    </span>
  );
}
