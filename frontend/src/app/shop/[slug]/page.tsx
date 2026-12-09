import { MapPin, Truck } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { api } from "@/api";
import { safeStaticParams } from "@/api/catalogue";
import { AgentCard } from "@/components/catalogue/AgentCard";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { formatAitShort } from "@/components/catalogue/Price";
import { ShopCatalogue } from "@/components/catalogue/ShopCatalogue";
import { FadeIn } from "@/components/motion/Stagger";
import { Badge } from "@/components/ui/badge";
import { titleCase } from "@/lib/utils";

export const revalidate = 60;

/** Pre-render every shop; if the API is asleep at build time, render them on demand instead (B10). */
export async function generateStaticParams() {
  return safeStaticParams(async () => (await api.getShops()).map((s) => ({ slug: s.slug })));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await api.getShop((await params).slug);
  return data ? { title: data.shop.name, description: data.shop.tagline } : { title: "Shop not found" };
}

export default async function ShopPage({ params }: Props) {
  const data = await api.getShop((await params).slug);
  if (!data) notFound();
  const { shop, products } = data;
  const prices = products.map((p) => p.price);
  const rated = products.filter((p) => p.rating !== undefined);
  const reviews = products.reduce((n, p) => n + (p.reviews ?? 0), 0);
  const rating = rated.length ? rated.reduce((n, p) => n + (p.rating ?? 0), 0) / rated.length : null;

  return (
    <div className="mx-auto max-w-[1280px] md:px-8 md:pt-6">
      <FadeIn>
        <div className="relative">
          <MediaFrame
            src={shop.hero_url}
            alt={`${shop.name}`}
            category={shop.category}
            tint={shop.theme_color}
            sizes="(min-width: 1280px) 1216px, 100vw"
            priority
            className="aspect-[4/3] sm:aspect-[16/7] md:rounded-[var(--radius-card)] lg:aspect-[21/8]"
          />
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-[3px] md:rounded-b-[var(--radius-card)]"
            style={{ background: shop.theme_color }}
          />
        </div>
      </FadeIn>

      <div className="px-5 md:px-0">
        <section className="grid grid-cols-1 gap-8 pb-14 pt-8 md:grid-cols-12 md:gap-10 md:pb-20 md:pt-12">
          <FadeIn delay={0.05} className="md:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              {shop.category && <Badge variant="outline">{titleCase(shop.category)}</Badge>}
              {shop.city && (
                <Badge variant="muted">
                  <MapPin /> {shop.city}
                </Badge>
              )}
              {shop.policies?.delivery_days !== undefined && (
                <Badge variant="muted">
                  <Truck /> {shop.policies.delivery_days}-day delivery
                </Badge>
              )}
            </div>
            <h1 className="mt-5 font-display text-[48px] text-fg sm:text-[56px] md:text-[88px]" data-agent-id={`shop-title-${shop.slug}`}>
              {shop.name}
            </h1>
            <p className="mt-4 max-w-[520px] text-lg leading-relaxed text-muted md:text-xl">{shop.tagline}</p>
            {products.length > 0 && (
              <ul className="mt-8 flex max-w-[520px] flex-wrap gap-x-10 gap-y-4 border-t border-border pt-6">
                <li>
                  <span className="tabular block text-[24px] font-semibold tracking-[-0.03em] text-fg">{products.length}</span>
                  <span className="text-[13px] text-muted">items</span>
                </li>
                <li>
                  <span className="tabular block whitespace-nowrap text-[24px] font-semibold tracking-[-0.03em] text-fg">
                    {formatAitShort(Math.min(...prices))}
                    <span className="text-[15px] font-normal text-muted">{" – "}{formatAitShort(Math.max(...prices))}</span>
                  </span>
                  <span className="text-[13px] text-muted">AIT, negotiable</span>
                </li>
                {rating !== null && (
                  <li>
                    <span className="tabular block text-[24px] font-semibold tracking-[-0.03em] text-fg">{rating.toFixed(1)}★</span>
                    <span className="text-[13px] text-muted">{reviews.toLocaleString("en-US")} reviews</span>
                  </li>
                )}
              </ul>
            )}
          </FadeIn>
          <FadeIn delay={0.1} className="md:col-span-5">
            <AgentCard shop={shop} />
          </FadeIn>
        </section>

        <section aria-label="Catalogue">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-fg md:text-[26px]">The collection</h2>
            <span className="tabular text-sm text-muted">{products.length} pieces</span>
          </div>
          <ShopCatalogue products={products} tint={shop.theme_color} />
        </section>
      </div>
    </div>
  );
}
