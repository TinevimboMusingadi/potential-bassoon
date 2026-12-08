import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { api } from "@/api";
import { Price } from "@/components/catalogue/Price";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Orb } from "@/visuals/Orb";

export const metadata: Metadata = { title: "Your agent" };

type Props = { searchParams: Promise<{ product?: string; shop?: string; size?: string }> };

/** Stub: the chat ⇄ voice agent arrives in P06. */
export default async function AgentPage({ searchParams }: Props) {
  const { product: productId, size } = await searchParams;
  const product = productId ? await api.getProduct(productId) : null;
  return (
    <div className="relative isolate mx-auto flex min-h-[calc(100dvh-64px)] overflow-x-clip max-w-[720px] flex-col items-center justify-center px-5 py-16 text-center">
      <div
        aria-hidden
        className="absolute left-1/2 top-1/3 -z-10 size-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-[0.14] blur-3xl"
        style={{ background: "var(--musika-glow)" }}
      />
      <Orb size={180} />
      <Badge variant="ai" className="mt-12">
        Coming in the next build
      </Badge>
      <h1 className="mt-6 font-display text-[48px] text-fg md:text-[64px]">Your agent is almost here.</h1>
      <p className="mt-4 max-w-md text-[17px] leading-relaxed text-muted">
        Soon you&rsquo;ll talk or type, and it will search the market, negotiate with each shop&rsquo;s agent, and ask
        before it pays.
      </p>
      {product && (
        <div
          className="mt-10 flex w-full max-w-sm items-center justify-between gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 text-left shadow-card"
          data-agent-id={`agent-target-${product.id}`}
        >
          <div className="min-w-0">
            <p className="eyebrow">Ready to negotiate</p>
            <p className="mt-1 truncate text-sm font-medium text-fg">
              {product.title}
              {size ? `, ${size}` : ""}
            </p>
            <p className="truncate text-[13px] text-muted">{product.shop_name}</p>
          </div>
          <Price amount={product.price} className="text-sm text-fg" />
        </div>
      )}
      <Button asChild variant="ghost" className="mt-10">
        <Link href={product ? `/product/${product.id}` : "/"}>
          <ArrowLeft /> Back to the market
        </Link>
      </Button>
    </div>
  );
}
