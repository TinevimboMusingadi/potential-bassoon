import { ArrowLeft, Check, Clock, Mic, Ruler, Truck } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { api } from "@/api";
import { safeStaticParams } from "@/api/catalogue";
import { SectionHeading } from "@/components/SectionHeading";
import { Gallery } from "@/components/catalogue/Gallery";
import { Price } from "@/components/catalogue/Price";
import { ProductGrid } from "@/components/catalogue/ProductGrid";
import { ProductPurchase } from "@/components/catalogue/ProductPurchase";
import { Rating } from "@/components/catalogue/Rating";
import { FadeIn } from "@/components/motion/Stagger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { sentenceCase, titleCase } from "@/lib/utils";

export const revalidate = 60;

/** Pre-render the headline products; the rest (and everything, if the API is asleep at build) render on demand (B10). */
export async function generateStaticParams() {
  return safeStaticParams(async () => (await api.searchProducts()).map((p) => ({ id: p.id })));
}

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await api.getProduct((await params).id);
  return p ? { title: p.title, description: p.description.slice(0, 160) } : { title: "Product not found" };
}

export default async function ProductPage({ params }: Props) {
  const product = await api.getProduct((await params).id);
  if (!product) notFound();
  const shopData = await api.getShop(product.shop_slug ?? product.shop_id);
  const shop = shopData?.shop;
  const more = (shopData?.products ?? []).filter((p) => p.id !== product.id).slice(0, 4);
  const lowStock = product.stock !== undefined && product.stock > 0 && product.stock <= 5;

  return (
    <div className="mx-auto max-w-[1280px] md:px-8">
      <div className="hidden py-5 md:block">
        {shop && (
          <Link
            href={`/shop/${shop.slug}`}
            className="group inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"
            data-agent-id={`back-shop-${shop.slug}`}
          >
            <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" />
            {shop.name}
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-12 md:gap-12 lg:gap-16">
        <FadeIn className="md:col-span-7">
          <Gallery
            images={product.images.length ? product.images : product.image_url ? [product.image_url] : []}
            thumb={product.thumb_url}
            title={product.title}
            category={product.category}
            tint={shop?.theme_color}
          />
        </FadeIn>

        <FadeIn delay={0.06} className="px-5 md:col-span-5 md:px-0">
          <div className="md:sticky md:top-24">
            {shop && (
              <Link
                href={`/shop/${shop.slug}`}
                data-agent-id={`shop-${shop.slug}`}
                className="inline-flex max-w-full items-center gap-2 text-[13px] text-muted hover:text-fg"
              >
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: shop.theme_color }} />
                <span className="truncate">{shop.name}</span>
                {shop.city && <span className="hidden sm:inline">· {shop.city}</span>}
              </Link>
            )}
            <h1
              className="mt-5 text-[30px] font-semibold leading-[1.08] tracking-[-0.03em] text-fg md:text-[40px]"
              data-agent-id={`product-title-${product.id}`}
            >
              {product.title}
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <Price amount={product.price} usd="auto" className="text-[26px] font-medium text-fg" usdClassName="text-[15px]" />
              <Rating value={product.rating} reviews={product.reviews} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {product.color && <Badge variant="outline">{sentenceCase(product.color)}</Badge>}
              {product.category && <Badge variant="outline">{titleCase(product.category)}</Badge>}
              {product.stock === 0 && <Badge variant="danger">Sold out</Badge>}
              {lowStock && <Badge variant="neutral">Only {product.stock} left</Badge>}
            </div>
            {product.description && (
              <p className="mt-6 text-[15px] leading-relaxed text-muted">{product.description}</p>
            )}

            {shop && (
              <div
                data-agent-id={`product-agent-${shop.slug}`}
                className="mt-8 flex items-center gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-3 pr-4 shadow-card"
              >
                <span
                  className="relative size-16 shrink-0 overflow-hidden rounded-[14px] bg-surface-2"
                  style={{ boxShadow: `0 0 0 2px var(--surface), 0 0 0 3.5px ${shop.theme_color}` }}
                >
                  {shop.agent.avatar_url && (
                    <Image src={shop.agent.avatar_url} alt="" fill sizes="64px" className="object-cover object-[50%_20%]" />
                  )}
                  <span aria-hidden className="absolute bottom-1 right-1 size-2.5 rounded-full border-2 border-surface bg-success" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold tracking-[-0.01em] text-fg">{shop.agent.name}</span>
                  <span className="block truncate text-[13px] text-muted">
                    {shop.agent.title} · {shop.name}
                  </span>
                </span>
                <Button asChild variant="secondary" size="sm" className="shrink-0">
                  <Link href={`/agent?shop=${shop.slug}`} data-agent-id={`talk-${shop.slug}`}>
                    <Mic />
                    <span className="hidden sm:inline">Talk to</span>
                    {shop.agent.name}
                  </Link>
                </Button>
              </div>
            )}

            <div className="mt-6 border-t border-border pt-8">
              <ProductPurchase productId={product.id} sizes={product.sizes} stock={product.stock} agentName={shop?.agent.name} />
            </div>

            {(product.highlights?.length || product.materials) && (
              <div className="mt-10 border-t border-border pt-8">
                {product.highlights && product.highlights.length > 0 && (
                  <>
                    <h2 className="text-sm font-medium text-fg">Highlights</h2>
                    <ul className="mt-4 flex flex-col gap-3">
                      {product.highlights.map((h) => (
                        <li key={h} className="flex gap-3 text-[15px] text-muted">
                          <Check className="mt-[3px] size-4 shrink-0 text-fg" strokeWidth={1.75} />
                          {h}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {product.materials && (
                  <div className="mt-8">
                    <h2 className="text-sm font-medium text-fg">Materials</h2>
                    <p className="mt-2 text-[15px] text-muted">{product.materials}</p>
                  </div>
                )}
              </div>
            )}

            {shop?.policies && (
              <dl className="mt-10 grid grid-cols-2 gap-4 border-t border-border pt-8 text-sm">
                {shop.policies.delivery_days !== undefined && (
                  <div className="flex gap-3">
                    <Truck className="mt-0.5 size-4 shrink-0 text-fg" strokeWidth={1.75} />
                    <div>
                      <dt className="font-medium text-fg">Delivery</dt>
                      <dd className="text-muted">{shop.policies.delivery_days} days, Harare</dd>
                    </div>
                  </div>
                )}
                {shop.policies.fitting_call_minutes !== undefined && (
                  <div className="flex gap-3">
                    {/suit|tailor/.test(shop.category ?? "") ? (
                      <Ruler className="mt-0.5 size-4 shrink-0 text-fg" strokeWidth={1.75} />
                    ) : (
                      <Clock className="mt-0.5 size-4 shrink-0 text-fg" strokeWidth={1.75} />
                    )}
                    <div>
                      <dt className="font-medium text-fg">Fitting call</dt>
                      <dd className="text-muted">{shop.policies.fitting_call_minutes} min, free</dd>
                    </div>
                  </div>
                )}
              </dl>
            )}
          </div>
        </FadeIn>
      </div>

      {more.length > 0 && shop && (
        <section className="px-5 pt-24 md:px-0">
          <SectionHeading eyebrow={shop.name} title="More from the shop" href={`/shop/${shop.slug}`} />
          <ProductGrid products={more} showShop={false} tints={{ [shop.id]: shop.theme_color }} />
        </section>
      )}
    </div>
  );
}
