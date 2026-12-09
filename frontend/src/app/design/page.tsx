import { ArrowRight, Mic, Plus, ShoppingBag } from "lucide-react";
import type { Metadata } from "next";
import type * as React from "react";
import { loadCatalogue } from "@/api/catalogue";
import type { ProductCard as ProductCardT, ShopSummary } from "@/api/types";
import { ThemeToggle } from "@/components/ThemeToggle";
import { WalletPill } from "@/components/WalletPill";
import { AgentChip } from "@/components/catalogue/AgentChip";
import { Price } from "@/components/catalogue/Price";
import { ProductCard } from "@/components/catalogue/ProductCard";
import { Rating } from "@/components/catalogue/Rating";
import { ShopCard } from "@/components/catalogue/ShopCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";
import { MotionDemo } from "./MotionDemo";

export const metadata: Metadata = { title: "Design system" };

const TOKENS: { name: string; light: string; dark: string; use: string }[] = [
  { name: "--bg", light: "#FAFAF9", dark: "#0A0A0B", use: "Page" },
  { name: "--surface", light: "#FFFFFF", dark: "#131316", use: "Cards, sheets" },
  { name: "--surface-2", light: "#F4F4F2", dark: "#1B1B20", use: "Inputs, hover" },
  { name: "--border", light: "#E7E5E4", dark: "#26262C", use: "Hairlines" },
  { name: "--text", light: "#0C0A09", dark: "#F5F5F4", use: "Primary text" },
  { name: "--text-muted", light: "#78716C", dark: "#A1A1AA", use: "Secondary text" },
  { name: "--accent", light: "#0C0A09", dark: "#F5F5F4", use: "Primary buttons" },
  { name: "--success", light: "#15803D", dark: "#4ADE80", use: "Deal, approve" },
  { name: "--danger", light: "#B91C1C", dark: "#F87171", use: "Refund, errors" },
  { name: "--glow-a", light: "#FF8A3D", dark: "#FF8A3D", use: "Musika Glow: amber" },
  { name: "--glow-b", light: "#FF3D81", dark: "#FF4D8D", use: "Musika Glow: magenta" },
  { name: "--glow-c", light: "#7C5CFF", dark: "#8B6CFF", use: "Musika Glow: violet" },
];

const SAMPLE_SHOP: ShopSummary = {
  id: "harare-tailoring",
  slug: "harare-tailoring",
  name: "Harare Tailoring Co.",
  tagline: "Sharp suits, cut in Harare.",
  logo_url: "",
  theme_color: "#1E3A8A",
  agent_name: "Tendai",
  agent_title: "Head Tailor Agent",
  voice_id: "onyx",
  category: "suits",
};
const SAMPLE_PRODUCT: ProductCardT = {
  id: "ht-p01",
  shop_id: "harare-tailoring",
  shop_name: "Harare Tailoring Co.",
  title: "Navy Slim-Fit Two-Piece",
  price: 450,
  color: "navy",
  category: "suit",
  image_url: "",
  thumb_url: "",
  rating: 4.8,
  reviews: 124,
};

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-border py-14 md:py-20">
      <div className="mb-8 flex flex-col gap-2 md:mb-10 md:flex-row md:items-end md:justify-between">
        <h2 className="text-[26px] font-semibold tracking-[-0.03em] text-fg md:text-[32px]">{title}</h2>
        {note && <p className="max-w-md text-sm text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** Renders children twice, in forced light and dark subtrees. */
function BothThemes({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {(["light", "dark"] as const).map((t) => (
        <div key={t} className={cn(t, "rounded-[20px] border border-border bg-[var(--bg)] p-6 text-[var(--text)] md:p-8", className)}>
          <p className="eyebrow mb-6">{t}</p>
          {children}
        </div>
      ))}
    </div>
  );
}

export default async function DesignPage() {
  const { shops, products } = await loadCatalogue(); // never fails the build (B10)
  const shop = shops[0] ?? SAMPLE_SHOP;
  const product = products.find((p) => p.hero) ?? products[0] ?? SAMPLE_PRODUCT;

  return (
    <div className="mx-auto max-w-[1280px] px-5 pb-10 md:px-8">
      <header className="pb-14 pt-12 md:pb-20 md:pt-20">
        <p className="eyebrow mb-4">musika AI · Design system v0.1</p>
        <h1 className="font-display text-[56px] text-fg md:text-[96px]">
          Quiet luxury,
          <br />
          <em className="text-glow pr-2">alive AI.</em>
        </h1>
        <p className="mt-6 max-w-[560px] text-[17px] leading-relaxed text-muted">
          The marketplace is calm, editorial and photo-led. The AI is the only thing that glows. Colour lives in the
          photography and the agents; the chrome is ink on paper.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <ThemeToggle size="lg" />
          <nav className="flex flex-wrap gap-2 text-sm">
            {["colour", "glow", "type", "layout", "motion", "components"].map((s) => (
              <a key={s} href={`#${s}`} className="rounded-full border border-border px-3 py-1.5 text-muted hover:text-fg">
                {s}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <Section id="colour" title="Colour" note="CSS variables mapped into Tailwind v4 @theme. Both modes meet WCAG AA for text.">
        <div className="grid gap-px overflow-hidden rounded-[var(--radius-card)] border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {TOKENS.map((t) => (
            <div key={t.name} className="flex items-center gap-4 bg-surface p-4">
              <div className="flex shrink-0 overflow-hidden rounded-lg border border-border">
                <span className="size-11" style={{ background: t.light }} title={`light ${t.light}`} />
                <span className="size-11" style={{ background: t.dark }} title={`dark ${t.dark}`} />
              </div>
              <div className="min-w-0">
                <p className="tabular text-[13px] font-medium text-fg">{t.name}</p>
                <p className="tabular text-xs text-muted">
                  {t.light} · {t.dark}
                </p>
                <p className="text-xs text-muted">{t.use}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="glow" title="Musika Glow" note="linear-gradient(120deg, amber, magenta, violet). Reserved for AI presence only: the orb, the agent CTA, AI badges.">
        <BothThemes>
          <div className="bg-glow h-20 rounded-[var(--radius-card)]" />
          <div className="mt-8 flex flex-wrap items-end gap-8">
            <Orb size={96} />
            <Orb size={56} />
            <Orb size={36} />
            <Orb size={56} tint="#1E3A8A" />
            <Orb size={56} tint="#A1A1AA" />
            <Orb size={56} tint="#F97316" />
          </div>
          <p className="mt-6 text-[13px] text-[var(--text-muted)]">Your agent (glow) · sales agents (tinted by theme_color)</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button variant="agent">
              <Orb size={18} still /> Ask my agent to negotiate
            </Button>
            <Badge variant="ai">
              <Orb size={12} still /> Agent is listening
            </Badge>
            <span className="text-glow font-display text-4xl">Deal.</span>
          </div>
        </BothThemes>
      </Section>

      <Section id="type" title="Typography" note="Geist Sans for UI, Instrument Serif for editorial moments, Geist Mono with tabular figures for every number.">
        <div className="grid gap-10 lg:grid-cols-[1.3fr_1fr]">
          <div className="flex flex-col gap-6">
            <div>
              <p className="eyebrow mb-2">Display · Instrument Serif 84</p>
              <p className="font-display text-[56px] text-fg md:text-[84px]">Say what you want.</p>
            </div>
            <div>
              <p className="eyebrow mb-2">Display · 48 italic</p>
              <p className="font-display text-[48px] italic text-fg">Harare Tailoring Co.</p>
            </div>
            <div>
              <p className="eyebrow mb-2">Heading · Geist 32 / -0.03em</p>
              <p className="text-[32px] font-semibold tracking-[-0.03em] text-fg">Trending in the market</p>
            </div>
            <div>
              <p className="eyebrow mb-2">Title · Geist 20</p>
              <p className="text-xl font-semibold tracking-[-0.02em] text-fg">Navy Slim-Fit Two-Piece</p>
            </div>
            <div>
              <p className="eyebrow mb-2">Body · 16 / 14</p>
              <p className="max-w-lg text-base text-fg">
                Your agent found 3 suits. Super 110s wool blend, half-canvassed, cut slim through the waist.
              </p>
              <p className="mt-1 max-w-lg text-sm text-muted">Deal. You saved 130 tokens.</p>
            </div>
          </div>
          <Card className="flex flex-col justify-between gap-8 p-8">
            <div>
              <p className="eyebrow mb-3">Numbers · Geist Mono, tabular</p>
              <Price amount={450} className="text-[56px] font-medium text-fg" />
            </div>
            <div className="tabular flex flex-col gap-1 text-sm text-fg">
              {[
                ["Opening ask", 450],
                ["Buyer offer", 300],
                ["Counter", 380],
                ["Settled", 320],
              ].map(([l, v]) => (
                <div key={l} className="flex justify-between border-b border-border py-2 last:border-0">
                  <span className="font-sans text-muted">{l}</span>
                  <span>{v} AIT</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </Section>

      <Section id="layout" title="Layout & surfaces" note="8-pt grid. 14 px radius on cards, 999 px on pills. One soft shadow in light; borders only in dark.">
        <div className="flex flex-col gap-8">
          <div className="flex flex-wrap items-end gap-3">
            {[4, 8, 12, 16, 24, 32, 48, 64, 96].map((s) => (
              <div key={s} className="flex flex-col items-center gap-2">
                <div className="rounded-sm bg-fg/80" style={{ width: s, height: s }} />
                <span className="tabular text-xs text-muted">{s}</span>
              </div>
            ))}
          </div>
          <BothThemes>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex h-28 items-end rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-card">
                <span className="text-xs text-[var(--text-muted)]">surface · 14px</span>
              </div>
              <div className="flex h-28 items-end rounded-[14px] bg-[var(--surface-2)] p-4">
                <span className="text-xs text-[var(--text)]">surface-2</span>
              </div>
              <div className="studio flex h-28 items-end rounded-[14px] p-4">
                <span className="text-xs text-[var(--text)]">studio backdrop</span>
              </div>
              <div className="glass flex h-28 items-end rounded-[14px] border border-[var(--border)] p-4">
                <span className="text-xs text-[var(--text)]">glass (dock, sheets)</span>
              </div>
            </div>
          </BothThemes>
        </div>
      </Section>

      <Section id="motion" title="Motion" note="Route 180 ms fade + 8 px rise, spring 400/40. Cards stagger 30 ms. prefers-reduced-motion turns it into fades and a still orb.">
        <MotionDemo />
      </Section>

      <Section id="components" title="Components">
        <BothThemes>
          <div className="flex flex-col gap-8">
            <div className="flex flex-wrap items-center gap-3">
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="link">Link</Button>
              <Button disabled>Disabled</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm">
                <ShoppingBag /> Small
              </Button>
              <Button size="lg">
                Large <ArrowRight />
              </Button>
              <Button variant="secondary" size="icon" aria-label="Add">
                <Plus />
              </Button>
              <Button variant="agent" size="icon" aria-label="Talk">
                <Mic />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>Neutral</Badge>
              <Badge variant="outline">Outline</Badge>
              <Badge variant="muted">Muted</Badge>
              <Badge variant="solid">Solid</Badge>
              <Badge variant="success">Deal settled</Badge>
              <Badge variant="danger">Refunded</Badge>
              <Badge variant="ai">AI</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Chip active>All</Chip>
              <Chip>Suits</Chip>
              <Chip swatch="#1E2A4A">Navy</Chip>
              <Chip swatch="#36363B">Charcoal</Chip>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <WalletPill />
              <AgentChip name={shop.agent_name} title={shop.agent_title} avatar={shop.agent_avatar_url} tint={shop.theme_color} />
              <Rating value={4.8} reviews={124} />
            </div>
            <Card>
              <CardHeader>
                <CardTitle>Escrow locked</CardTitle>
                <CardDescription>320 AIT held until your suit arrives.</CardDescription>
              </CardHeader>
              <CardContent className="flex gap-2">
                <Button size="sm">Approve</Button>
                <Button size="sm" variant="secondary">
                  Not now
                </Button>
              </CardContent>
            </Card>
            <div className="grid grid-cols-2 gap-4">
              <ProductCard product={product} lowData={false} />
              <ProductCard product={{ ...SAMPLE_PRODUCT, id: "sample-empty", title: "Placeholder (no photo yet)" }} />
            </div>
            <ShopCard shop={shop} />
          </div>
        </BothThemes>
      </Section>
    </div>
  );
}
