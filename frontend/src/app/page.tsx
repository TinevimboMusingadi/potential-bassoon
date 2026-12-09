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
import { Button } from "@/components/ui/button";
import { departmentOf, departments } from "@/components/catalogue/departments";
import { GrainGradient } from "@/components/brand/GrainGradient";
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

  const haggle = hero[0];

  return (
    <>
      {/* Hero: full-bleed grain gradient that runs up behind the floating header */}
      <section className="relative isolate -mt-[var(--header-h)] overflow-hidden pt-[var(--header-h)]">
        <GrainGradient className="-z-10" />
        <div className="mx-auto flex max-w-[1280px] flex-col items-center px-5 pb-16 pt-10 text-center md:px-8 md:pb-24 md:pt-14">
          <FadeIn className="flex flex-col items-center">
            <span className="frost mb-7 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-medium text-fg">
              <Orb size={12} still />
              Voice-first marketplace
            </span>
            <h1 className="max-w-[13ch] text-balance font-display text-[54px] leading-[0.98] text-fg sm:text-[76px] lg:max-w-[15ch] lg:text-[92px]">
              Say what you want. <em>Your agent</em> does the haggling.
            </h1>
            <p className="text-soft mt-6 max-w-[540px] text-pretty text-[17px] leading-relaxed md:text-[18px]">
              {shops.length > 0 ? `${word(shops.length)} independent Zimbabwean shops` : "Independent Zimbabwean shops"}
              , from tailored suits to 4x4s, each with its own sales agent. Yours finds the piece, negotiates the price,
              and pays only when you say <span className="font-medium text-fg">approve</span>.
            </p>
            <div className="mt-9 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
              <Button asChild variant="agent" size="lg">
                <Link href="/agent" data-agent-id="hero-talk">
                  <Mic />
                  Talk to your agent
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg" className="frost hover:bg-[var(--frost-bg-strong)]">
                <Link href="#shops" data-agent-id="hero-browse">
                  Browse shops
                </Link>
              </Button>
            </div>
            <SearchBox
              className="mt-5 w-full max-w-[460px] text-left"
              placeholder="Or search: navy suit, hatchback, solar…"
            />
          </FadeIn>

          {/* Showcase: frosted card with the mosaic and a peek at a live haggle */}
          <FadeIn delay={0.12} className="mt-14 w-full md:mt-20">
            <div className="frost rounded-[28px] p-2.5 text-left md:rounded-[32px] md:p-3">
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-3">
                {(hero.length ? hero : [null, null, null]).map((p, i) => (
                  <div key={p?.id ?? i} className={i === 0 ? "col-span-2 min-w-0 md:col-span-1" : "min-w-0"}>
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
                            className={`${i === 0 ? "aspect-[4/3] md:aspect-[4/5]" : "aspect-square md:aspect-[4/5]"} w-full rounded-[20px] md:rounded-[22px]`}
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
                      <div className="studio aspect-square rounded-[22px] md:aspect-[4/5]" />
                    )}
                  </div>
                ))}
                <HagglePeek product={haggle} />
              </div>
            </div>
          </FadeIn>

          {products.length > 0 && (
            <ul className="text-soft mt-10 flex items-center justify-center gap-6 text-[12px] sm:gap-12 sm:text-[13px]">
              {[
                [shops.length, "shops"],
                [shops.length, "sales agents"],
                [products.length, "items"],
                [tiles.length, "departments"],
              ].map(([n, l]) => (
                <li
                  key={l}
                  className={
                    l === "sales agents" ? "hidden flex-col items-center sm:flex" : "flex flex-col items-center"
                  }
                >
                  <span className="tabular text-[22px] font-semibold tracking-[-0.03em] text-fg">{n}</span>
                  {l}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-[1280px] px-5 pb-10 md:px-8">
        {/* Departments */}
        {tiles.length > 0 && (
          <section
            id="departments"
            aria-label="Departments"
            className="scroll-mt-24 border-t border-border pt-14 md:pt-20"
          >
            <SectionHeading
              eyebrow="Shop by department"
              title="Everything the market sells."
              href="/search"
              hrefLabel="Browse all"
            />
            <DepartmentTiles tiles={tiles} />
          </section>
        )}

        {/* Meet the agents */}
        {shops.length > 0 && (
          <section id="agents" aria-label="Meet the agents" className="scroll-mt-24 pt-20 md:pt-28">
            <SectionHeading
              eyebrow="Meet the agents"
              title={`${word(shops.length)} shops. ${word(shops.length)} sales agents.`}
            />
            <p className="-mt-3 mb-8 max-w-[560px] text-[15px] leading-relaxed text-muted md:-mt-4">
              Every shop has its own agent with its own voice and style. Talk to one directly, or let your agent haggle
              with all of them at once.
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
            <EmptyState
              title="Nothing on the rails yet."
              body="Products appear as soon as the shops publish their catalogues."
            />
          ) : (
            <ProductGrid products={top} tints={tints} />
          )}
        </section>

        {/* Big-ticket */}
        {bigTicket.length >= 2 && (
          <section id="big-ticket" aria-label="Big-ticket" className="scroll-mt-24 pt-20 md:pt-28">
            <SectionHeading
              eyebrow="Big-ticket, negotiated"
              title="Cars, laptops, solar. Haggled live."
              href="/search?sort=price-desc"
              hrefLabel="Most expensive"
            />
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
                  Speak or type. Your agent reads every rail, haggles with each shop&rsquo;s agent in plain sight, and
                  never moves a token without your word.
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
    </>
  );
}

/**
 * A still frame of a haggle on the lead hero piece. Illustrative only: the figures are derived in code from
 * the listed price (never from a model), and the real negotiation happens on /agent.
 */
function HagglePeek({ product }: { product?: ProductCard }) {
  const ask = product?.price ?? 0;
  const round = (n: number) => (ask >= 10_000 ? Math.round(n / 100) * 100 : Math.round(n));
  const rows = product
    ? [
        { who: "Shop agent", text: "Asking", amount: ask, you: false },
        { who: "Your agent", text: "Offer", amount: round(ask * 0.86), you: true },
        { who: "Shop agent", text: "Counter", amount: round(ask * 0.94), you: false },
      ]
    : [];
  return (
    <div className="col-span-2 flex min-w-0 flex-col rounded-[20px] border border-[var(--frost-border)] bg-[var(--frost-bg-strong)] p-4 md:col-span-1 md:rounded-[22px] md:p-5">
      <div className="flex items-center gap-2">
        <Orb size={14} still />
        <span className="text-[13px] font-medium text-fg">Your agent is haggling</span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.08em] text-muted">
          <span className="size-1.5 rounded-full bg-[var(--glow-b)]" aria-hidden /> Preview
        </span>
      </div>
      {product && <p className="mt-1 truncate text-[12px] text-muted">{product.title}</p>}
      <ul className="mt-4 flex flex-1 flex-col justify-end gap-2">
        {rows.map((r) => (
          <li
            key={r.text}
            className={`flex max-w-[88%] flex-col rounded-2xl px-3 py-2 text-[12px] ${
              r.you ? "self-end bg-accent text-accent-fg" : "self-start border border-border bg-surface text-fg"
            }`}
          >
            <span className={r.you ? "opacity-70" : "text-muted"}>
              {r.who} · {r.text}
            </span>
            <Price amount={r.amount} className="text-[14px] font-medium" />
          </li>
        ))}
      </ul>
      <Button asChild variant="agent" size="sm" className="mt-4 w-full">
        <Link href={product ? `/agent?product=${product.id}` : "/agent"} data-agent-id="hero-haggle">
          <Sparkles /> Haggle for me
        </Link>
      </Button>
    </div>
  );
}
