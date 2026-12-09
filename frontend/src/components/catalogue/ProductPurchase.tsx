"use client";
import { Check, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Orb } from "@/visuals/Orb";

export function ProductPurchase({
  productId,
  sizes,
  stock,
  agentName,
}: {
  productId: string;
  sizes: string[];
  stock?: number;
  /** the shop agent your agent will haggle with ("Negotiate with Tendai") */
  agentName?: string;
}) {
  const [size, setSize] = useState<string | null>(sizes.length === 1 ? sizes[0] : null);
  const [added, setAdded] = useState(false);
  const soldOut = stock === 0;
  return (
    <div className="flex flex-col gap-6">
      {sizes.length > 0 && (
        <fieldset>
          <div className="mb-3 flex items-baseline justify-between">
            <legend className="text-sm font-medium text-fg">Size</legend>
            {size && <span className="text-[13px] text-muted">Selected: {size}</span>}
          </div>
          <div role="radiogroup" aria-label="Size" className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-2">
            {sizes.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={size === s}
                onClick={() => setSize(s)}
                data-agent-id={`size-${s}`}
                className={cn(
                  "tabular h-11 rounded-xl border text-sm transition-colors duration-150",
                  size === s
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border bg-surface text-fg hover:border-border-strong",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="flex flex-col gap-3">
        <Button asChild variant="agent" size="lg" className="w-full">
          <Link
            href={`/agent?product=${encodeURIComponent(productId)}${size ? `&size=${encodeURIComponent(size)}` : ""}`}
            data-agent-id="negotiate-cta"
          >
            <Orb size={18} still />
            {agentName ? `Negotiate with ${agentName}` : "Ask my agent to negotiate"}
          </Link>
        </Button>
        <Button
          variant="secondary"
          size="lg"
          className="w-full"
          disabled={soldOut}
          data-agent-id="add-to-bag"
          onClick={() => setAdded(true)}
        >
          {added ? <Check /> : <ShoppingBag />}
          {soldOut ? "Sold out" : added ? "Added to bag" : "Add to bag"}
        </Button>
        <p className="text-center text-[13px] text-muted">
          {agentName
            ? `Your agent haggles with ${agentName} below list price, and never pays without your approval.`
            : "Your agent opens below list price and never pays without your approval."}
        </p>
      </div>
    </div>
  );
}
