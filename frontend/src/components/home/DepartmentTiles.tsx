import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { DepartmentTile } from "@/components/catalogue/departments";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { Stagger, StaggerItem } from "@/components/motion/Stagger";
import { cn } from "@/lib/utils";

/** "Shop by department" tiles, built from the data (new shops add tiles automatically). */
export function DepartmentTiles({ tiles }: { tiles: DepartmentTile[] }) {
  return (
    <Stagger as="ul" className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-5">
      {tiles.map((t, i) => {
        const wide = tiles.length % 2 === 1 && i === tiles.length - 1;
        return (
          <StaggerItem as="li" key={t.slug} className={cn(wide && "col-span-2 sm:col-span-1")}>
            <Link
              href={`/search?dept=${t.slug}`}
              data-agent-id={`dept-${t.slug}`}
              className="group relative block overflow-hidden rounded-[var(--radius-card)] border border-border shadow-card transition-shadow duration-200 hover:shadow-pop"
            >
              <MediaFrame
                src={t.cover?.image_url ?? t.shops[0]?.hero_url}
                alt=""
                category={t.cover?.category ?? t.shops[0]?.category}
                tint={t.tint}
                sizes="(min-width: 1024px) 240px, (min-width: 640px) 33vw, 50vw"
                priority={i < 4}
                className={cn("aspect-square lg:aspect-[4/5]", wide && "aspect-[2/1] sm:aspect-square")}
                imgClassName="group-hover:scale-[1.04]"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgba(8,8,10,0.78),rgba(8,8,10,0.25)_45%,transparent_70%)]"
              />
              <span aria-hidden className="absolute inset-x-0 top-0 h-[3px]" style={{ background: t.tint }} />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3.5 text-white md:p-4">
                <div className="min-w-0">
                  <h3 className="truncate font-display text-[24px] leading-none md:text-[28px]">{t.label}</h3>
                  <p className="mt-1.5 truncate text-[12px] text-white/75 md:text-[13px]">
                    {t.count} {t.count === 1 ? "item" : "items"}
                    <span className="hidden sm:inline">
                      {" · "}
                      {t.shops.length === 1 ? t.shops[0].name : `${t.shops.length} shops`}
                    </span>
                  </p>
                </div>
                <span className="hidden size-8 shrink-0 place-items-center rounded-full bg-white/15 sm:grid backdrop-blur transition-colors group-hover:bg-white group-hover:text-black">
                  <ArrowUpRight className="size-4" strokeWidth={1.75} />
                </span>
              </div>
            </Link>
          </StaggerItem>
        );
      })}
    </Stagger>
  );
}
