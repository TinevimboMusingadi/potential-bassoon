import { ArrowRight, Mic, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { loadCatalogue } from "@/api/catalogue";
import type { ProductCard } from "@/api/types";
import { EmptyState } from "@/components/EmptyState";
import { SectionHeading } from "@/components/SectionHeading";
import { MediaFrame } from "@/components/catalogue/MediaFrame";
import { Price } from "@/components/catalogue/Price";
import { ProductGrid } from "@/components/catalogue/ProductGrid";
import { SearchBox } from "@/components/catalogue/SearchForm";
import { ShopCard } from "@/components/catalogue/ShopCard";
import { FadeIn, Stagger, StaggerItem } from "@/components/motion/Stagger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { departmentOf, departments } from "@/components/catalogue/departments";
import { AgentStoreTeaser } from "@/components/home/AgentStoreTeaser";
import { DepartmentTiles } from "@/components/home/DepartmentTiles";
import { MeetTheAgents } from "@/components/home/MeetTheAgents";
import { tintMap, trending } from "@/lib/catalogue";
import { Orb } from "@/visuals/Orb";

const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const word = (n: number) => WORDS[n] ?? String(n);

/** Hero picks: one standout piece from each of a few contrasting departments (suit, car, phone…). */
function heroPicks(products: ProductCard[], shopCategory: Map<string, string | undefined>, n = 3) {
  const prefer = ["fashion", "cars", "tech", "wearables", "watches", "home"];
  const score = (p: ProductCard) => (p.hero ? 10 : 0) + (p.rating ?? 3.5) + Math.log10((p.reviews ?? 1) + 10);
  const best = new Map<string, ProductCard>();
  for (const p of products) {
    if (!p.image_url) continue;
    const d = departmentOf(shopCategory.get(p.shop_id)).slug;
    const cur = best.get(d);
    if (!cur || score(p) > score(cur)) best.set(d, p);
  }
  const order = [...prefer.filter((d) => best.has(d)), ...[...best.keys()].filter((d) => !prefer.includes(d))];
  return order.slice(0, n).map((d) => best.get(d)!);
}

export const revalidate = 60;

export default async function HomePage() {
  const { shops, products } = await loadCatalogue();
  const tints = tintMap(shops);
  const top = trending(products, shops, 8);
  const tiles = departments(shops, products);
  const hero = heroPicks(products, new Map(shops.map((s) => [s.id, s.category])));
  const bigTicket = [...products]
    .filter((p) => p.price >= 20_000)
    .sort((a, b) => b.price - a.price)
    .filter((p, i, all) => all.findIndex((q) => q.shop_id === p.shop_id) === i)
    .slice(0, 4);
  const [lead, rest] = [shops.slice(0, 2), shops.slice(2)];

  return (
    <div className="mx-auto max-w-[1280px] px-5 pb-10 md:px-8">
      {/* Hero */}
      <section className="grid items-center gap-10 pb-16 pt-10 md:grid-cols-12 md:gap-8 md:pb-24 md:pt-20">
        <FadeIn className="md:col-span-6 lg:col-span-6">
          <Badge variant="ai" className="mb-6">
            <Orb size={12} still />
            Voice-first marketplace
          </Badge>
          <h1 className="font-display text-[52px] text-fg sm:text-[64px] lg:text-[84px]">
            Say what you want.
            <br />
            <em className="text-muted">Your agent</em> does the haggling.
          </h1>
          <p className="mt-6 max-w-[460px] text-[17px] leading-relaxed text-muted">
            {shops.length > 0 ? `${word(shops.length)} independent Zimbabwean shops` : "Independent Zimbabwean shops"}, from
            tailored suits to 4x4s, each with its own sales agent. Yours finds the piece, negotiates the price, and pays
            only when you say <span className="text-fg">approve</span>.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button asChild variant="agent" size="lg">
              <Link href="/agent" data-agent-id="hero-talk">
                <Mic />
                Talk to your agent
              </Link>
            </Button>
            <Button asChild variant="secondary" size="lg">
              <Link href="#shops" data-agent-id="hero-browse">
                Browse shops
              </Link>
            </Button>
          </div>
          <SearchBox className="mt-5 max-w-[460px]" placeholder="Or search: navy suit, hatchback, solar…" />
          {products.length > 0 && (
            <ul className="mt-8 flex max-w-[460px] items-center justify-between gap-4 border-t border-border pt-5 text-[12px] text-muted sm:justify-start sm:gap-8 sm:text-[13px]">
              {[
                [shops.length, "shops"],
                [shops.length, "sales agents"],
                [products.length, "items"],
                [tiles.length, "departments"],
              ].map(([n, l]) => (
                <li key={l} className={l === "sales agents" ? "hidden flex-col sm:flex" : "flex flex-col"}>
                  <span className="tabular text-[22px] font-semibold tracking-[-0.03em] text-fg">{n}</span>
                  {l}
                </li>
              ))}
            </ul>
          )}
        </FadeIn>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:col-span-6 lg:col-span-6">
          {(hero.length ? hero : [null, null, null]).map((p, i) => (
            <FadeIn
              key={p?.id ?? i}
              delay={0.08 + i * 0.06}
              className={i === 0 ? "row-span-2 min-w-0" : "min-w-0"}
            >
              {p ? (
                <Link href={`/product/${p.id}`} data-agent-id={`product-${p.id}`} className="group block h-full">
                  <div className="relative h-full">
                    <MediaFrame
                      src={p.image_url}
                      alt={p.title}
                      category={p.category}
                      tint={tints[p.shop_id]}
                      sizes="(min-width: 768px) 300px, 45vw"
                      priority
                      className={i === 0 ? "h-full min-h-[300px] w-full rounded-[var(--radius-card)]" : "aspect-square rounded-[var(--radius-card)]"}
                      imgClassName="group-hover:scale-[1.02]"
                    />
                    <div className="absolute inset-x-2.5 bottom-2.5 flex flex-col items-start gap-1.5">
                      <span
                        className={`glass max-w-full truncate rounded-full border border-border px-2.5 py-1 text-[11px] text-muted sm:text-[12px] ${i > 0 ? "hidden sm:inline-block" : ""}`}
                      >
                        {p.shop_name}
                      </span>
                      <span className="glass rounded-full border border-border px-3 py-1.5 text-[13px] font-medium text-fg">
                        <Price amount={p.price} compact usd="auto" />
                      </span>
                    </div>
                  </div>
                </Link>
              ) : (
                <div className={i === 0 ? "studio h-full min-h-[300px] rounded-[var(--radius-card)]" : "studio aspect-square rounded-[var(--radius-card)]"} />
              )}
            </FadeIn>
          ))}
        </div>
      </section>

      {/* Departments */}
      {tiles.length > 0 && (
        <section id="departments" aria-label="Departments" className="scroll-mt-24 border-t border-border pt-14 md:pt-20">
          <SectionHeading eyebrow="Shop by department" title="Everything the market sells." href="/search" hrefLabel="Browse all" />
          <DepartmentTiles tiles={tiles} />
        </section>
      )}

      {/* Meet the agents */}
      {shops.length > 0 && (
        <section id="agents" aria-label="Meet the agents" className="scroll-mt-24 pt-20 md:pt-28">
          <SectionHeading eyebrow="Meet the agents" title={`${word(shops.length)} shops. ${word(shops.length)} sales agents.`} />
          <p className="-mt-3 mb-8 max-w-[560px] text-[15px] leading-relaxed text-muted md:-mt-4">
            Every shop has its own agent with its own voice and style. Talk to one directly, or let your agent haggle with
            all of them at once.
          </p>
          <MeetTheAgents shops={shops} />
        </section>
      )}

      {/* Shops */}
      <section id="shops" className="scroll-mt-24 pt-20 md:pt-28">
        <SectionHeading eyebrow="The shops" title="Walk the market." />
        {shops.length === 0 ? (
          <EmptyState
            title="The shops are dressing their windows."
            body="The catalogue is still being generated. Refresh in a moment and the first shops will appear here."
          />
        ) : (
          <>
            {/* Phone: one swipeable row */}
            <Stagger className="no-scrollbar -mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-2 md:hidden">
              {shops.map((s, i) => (
                <StaggerItem key={s.id} className="w-[84%] shrink-0 snap-start">
                  <ShopCard shop={s} priority={i < 2} className="h-full" />
                </StaggerItem>
              ))}
            </Stagger>
            {/* Desktop: two leads, then the rest */}
            <Stagger className="hidden gap-5 md:grid md:grid-cols-2">
              {lead.map((s) => (
                <StaggerItem key={s.id}>
                  <ShopCard shop={s} size="lg" priority className="h-full" />
                </StaggerItem>
              ))}
            </Stagger>
            {rest.length > 0 && (
              <Stagger className="mt-5 hidden gap-5 md:grid md:grid-cols-3">
                {rest.map((s) => (
                  <StaggerItem key={s.id}>
                    <ShopCard shop={s} className="h-full" />
                  </StaggerItem>
                ))}
              </Stagger>
            )}
          </>
        )}
      </section>

      {/* Trending */}
      <section id="trending" className="scroll-mt-24 pt-20 md:pt-28">
        <SectionHeading eyebrow="This week" title="Trending in the market" />
        {top.length === 0 ? (
          <EmptyState title="Nothing on the rails yet." body="Products appear as soon as the shops publish their catalogues." />
        ) : (
          <ProductGrid products={top} tints={tints} />
        )}
      </section>

      {/* Big-ticket */}
      {bigTicket.length >= 2 && (
        <section id="big-ticket" aria-label="Big-ticket" className="scroll-mt-24 pt-20 md:pt-28">
          <SectionHeading eyebrow="Big-ticket, negotiated" title="Cars, laptops, solar. Haggled live." href="/search?sort=price-desc" hrefLabel="Most expensive" />
          <ProductGrid products={bigTicket} tints={tints} />
        </section>
      )}

      {/* Agent Store */}
      <section id="agent-store" aria-label="Agent Store" className="scroll-mt-24 pt-20 md:pt-28">
        <AgentStoreTeaser />
      </section>

      {/* Your agent */}
      <section className="pt-20 md:pt-28">
        <div className="relative isolate overflow-hidden rounded-[24px] border border-border bg-surface px-6 py-14 shadow-card md:px-14 md:py-20">
          <div
            aria-hidden
            className="absolute -right-24 -top-24 -z-10 size-[420px] rounded-full opacity-[0.18] blur-3xl md:right-0"
            style={{ background: "var(--musika-glow)" }}
          />
          <div className="grid items-center gap-12 md:grid-cols-[1fr_auto] md:gap-20">
            <div>
              <p className="eyebrow mb-4">Your agent</p>
              <h2 className="font-display text-[44px] text-fg md:text-[64px]">
                It shops like you would,
                <br />
                <em className="text-glow pr-1">if you had all day.</em>
              </h2>
              <p className="mt-5 max-w-[520px] text-[17px] leading-relaxed text-muted">
                Speak or type. Your agent reads every rail, haggles with each shop&rsquo;s agent in plain sight, and never
                moves a token without your word.
              </p>
              <ul className="mt-8 grid gap-4 sm:grid-cols-3">
                {[
                  { Icon: Mic, t: "Voice-first", d: "Talk naturally, in English or Shona." },
                  { Icon: Sparkles, t: "Negotiates for you", d: "Live, agent to agent." },
                  { Icon: ShieldCheck, t: "You approve", d: "Escrow until you say yes." },
                ].map(({ Icon, t, d }) => (
                  <li key={t} className="flex flex-col gap-1.5 border-t border-border pt-4">
                    <Icon className="size-4 text-fg" strokeWidth={1.75} />
                    <span className="text-sm font-medium text-fg">{t}</span>
                    <span className="text-[13px] text-muted">{d}</span>
                  </li>
                ))}
              </ul>
              <Button asChild variant="primary" size="lg" className="mt-10">
                <Link href="/agent" data-agent-id="agent-section-cta">
                  Meet your agent <ArrowRight />
                </Link>
              </Button>
            </div>
            <div className="mx-auto grid place-items-center md:mx-0">
              <Orb size={220} className="hidden md:block" />
              <Orb size={160} className="md:hidden" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
