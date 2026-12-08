import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ShopSummary } from "@/api/types";
import { cn } from "@/lib/utils";
import { AgentChip } from "./AgentChip";
import { MediaFrame } from "./MediaFrame";

export function ShopCard({
  shop,
  size = "md",
  priority,
  className,
}: {
  shop: ShopSummary;
  size?: "lg" | "md";
  priority?: boolean;
  className?: string;
}) {
  return (
    <Link
      href={`/shop/${shop.slug}`}
      data-agent-id={`shop-${shop.slug}`}
      className={cn(
        "group flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-card transition-[border-color,box-shadow] duration-200 hover:border-border-strong hover:shadow-pop",
        className,
      )}
    >
      <div className="relative">
        <MediaFrame
          src={shop.hero_url}
          alt={`${shop.name} storefront`}
          category={shop.category}
          tint={shop.theme_color}
          label={shop.hero_url ? undefined : shop.name}
          sizes={size === "lg" ? "(min-width: 768px) 620px, 88vw" : "(min-width: 768px) 410px, 88vw"}
          priority={priority}
          className={size === "lg" ? "aspect-[16/10]" : "aspect-[4/3]"}
          imgClassName="group-hover:scale-[1.02]"
        />
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 h-[3px]"
          style={{ background: shop.theme_color }}
        />
        <div className="absolute bottom-3 left-3 right-3">
          <AgentChip
            name={shop.agent_name}
            title={shop.agent_title}
            avatar={shop.agent_avatar_url}
            tint={shop.theme_color}
            tone="glass"
          />
        </div>
      </div>
      <div className="flex items-end justify-between gap-4 p-5">
        <div className="min-w-0">
          <h3 className={cn("font-display text-fg", size === "lg" ? "text-[32px] md:text-[36px]" : "text-[28px]")}>
            {shop.name}
          </h3>
          <p className="mt-1.5 truncate text-sm text-muted">{shop.tagline}</p>
        </div>
        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border text-fg transition-colors group-hover:bg-accent group-hover:text-accent-fg">
          <ArrowUpRight className="size-4" strokeWidth={1.75} />
        </span>
      </div>
    </Link>
  );
}
