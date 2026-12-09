/**
 * Mock negotiation engine. Like the real one (PLAN §5.3), prices come from code: the lines only
 * voice numbers this file computed. The seller's floor is derived here and never emitted.
 */
import type { ProductCard } from "@/api/types";
import type { MoveKind } from "@/realtime/events";
import type { MockShop } from "./catalogue";

export const r5 = (n: number) => Math.round(n / 5) * 5;

export type Perk = { key: string; label: string };
export type HumanRule = { instruction: string; maxBudget?: number; perk?: Perk; walk?: boolean };

export type Move = { actor: "buyer" | "seller"; move: MoveKind; amount: number | null; text: string };

const noun = (p: ProductCard) => p.title.toLowerCase();
const firstSentences = (s: string) => {
  const parts = s.match(/[^.!?]+[.!?]+/g) ?? [s];
  return parts.filter((x) => !x.includes("?")).slice(0, 2).join("").trim();
};

/** Parse a spoken/typed instruction aimed at a live haggle. */
export function parseHumanRule(text: string): HumanRule {
  const t = text.toLowerCase();
  const rule: HumanRule = { instruction: text.trim() };
  const m =
    t.match(/(?:above|over|more than|max(?:imum)?|ceiling|limit|cap|under|up to|no more than)\D{0,12}(\d{2,5})/) ??
    t.match(/(\d{2,5})\s*(?:max|tops|is the (?:max|limit|ceiling))/);
  if (m) rule.maxBudget = parseInt(m[1], 10);
  const perk = t.match(/free\s+([a-z-]+(?:\s+(?:tie|strap|square|shirt|belt|box))?)/);
  if (perk) {
    const label = perk[1].replace(/^(a|an|the)\s+/, "");
    rule.perk = { key: label.split(" ").pop() ?? label, label };
  }
  if (/walk away|walk\b|forget it|cancel|stop (?:the )?(?:haggl|negotiat)/.test(t)) rule.walk = true;
  return rule;
}

/**
 * Stateful haggle between the customer agent (buyer) and a shop's sales agent (seller).
 * `next()` returns the next move given the latest human rule (if any). Deterministic so the stage
 * demo lands on the same numbers every time (Navy suit: 450 → 320 with the human's "max 320").
 */
export class HaggleEngine {
  readonly list: number;
  private readonly floor: number;
  private ask: number;
  private offer: number | null = null;
  private turn: "seller" | "buyer" = "seller";
  private round = 0;
  max: number;
  perk: Perk | null = null;
  done: { status: "settled" | "walked"; price?: number } | null = null;
  private pendingRule: HumanRule | null = null;
  private lastSellerCounter = 0;
  private lastBuyerLine = 0;
  /** the buyer's last offer was a human-set final offer */
  private finalOffer = false;

  constructor(
    readonly product: ProductCard,
    readonly shop: MockShop,
    maxBudget: number,
    private readonly ctx: { reason?: string } = {},
  ) {
    this.list = product.price;
    this.floor = r5(product.price * 0.7);
    this.ask = product.price;
    this.max = maxBudget;
  }

  addRule(rule: HumanRule) {
    this.pendingRule = rule;
    if (rule.maxBudget) this.max = rule.maxBudget;
    if (rule.perk) this.perk = rule.perk;
  }

  private perkItem(): string {
    if (!this.perk) return "";
    if (this.perk.key === "tie" && this.shop.slug === "harare-tailoring") return "burgundy silk tie";
    if (this.perk.key === "strap") return "Italian leather strap";
    return this.perk.label;
  }

  /** What the seller throws in by persona even unasked ("flexible" shops bundle). */
  get bonus(): string | null {
    if (this.perk) return this.perkItem();
    if (this.shop.style === "flexible" && this.shop.slug === "sable-and-steel") return "Italian leather strap";
    return null;
  }

  private settle(price: number, by: "buyer" | "seller"): Move {
    this.done = { status: "settled", price };
    const bonus = this.bonus;
    if (by === "seller") {
      const text = this.perk
        ? `Eish… you drive a hard bargain. ${price}, and the ${bonus} is on me. Deal!`
        : this.shop.style === "flexible"
          ? `${price} it is! Tell you what, I'll throw in a strap. Deal!`
          : `${price}. A good piece for a good occasion. You have a deal!`;
      return { actor: "seller", move: "ACCEPT", amount: price, text };
    }
    return { actor: "buyer", move: "ACCEPT", amount: price, text: `${price} works for us. Deal!` };
  }

  next(): Move | null {
    if (this.done) return null;
    const rule = this.pendingRule;

    if (this.turn === "seller") {
      this.turn = "buyer";
      if (this.round === 0 && this.offer === null) {
        const hello = firstSentences(this.shop.greeting) || `Welcome to ${this.shop.name}.`;
        const pitch = this.shop.catchphrases.find((c) => !/bargain|bundle|strap/i.test(c)) ?? "";
        return {
          actor: "seller",
          move: "OPEN",
          amount: this.list,
          text: `${hello} The ${noun(this.product)} is ${this.list} tokens. ${pitch}`.trim(),
        };
      }
      const offer = this.offer ?? 0;
      if (this.finalOffer) {
        this.finalOffer = false;
        if (offer >= this.floor) return this.settle(offer, "seller");
        this.ask = this.floor;
        return {
          actor: "seller",
          move: "COUNTER",
          amount: this.floor,
          text: `I can't go below ${this.floor}. That's already my best price.`,
        };
      }
      this.round++;
      const nextAsk = Math.max(this.floor, r5(this.ask - (this.ask - this.floor) * 0.4));
      if (offer >= this.floor && nextAsk - offer <= 10) return this.settle(offer, "seller");
      if (nextAsk === this.ask && offer < this.floor) {
        return {
          actor: "seller",
          move: "COUNTER",
          amount: this.floor,
          text: `I can't go below ${this.floor}. That's already my best price.`,
        };
      }
      this.ask = nextAsk;
      const cp = this.shop.catchphrases;
      const tough = cp.find((c) => /bargain/i.test(c)) ?? cp.find((c) => /bundle/i.test(c)) ?? "Eish!";
      const proud = cp.find((c) => /quality|cut|turns heads/i.test(c)) ?? "Quality speaks for itself.";
      const lines = [
        `${tough} ${this.ask}, and that's already kind.`,
        `${proud} ${this.ask} is where I can go.`,
        `For you, ${this.ask}. Any lower and I'm giving it away.`,
        `${this.ask}. That's a fair price for this piece.`,
      ];
      const text = lines[this.lastSellerCounter++ % lines.length];
      return { actor: "seller", move: "COUNTER", amount: this.ask, text };
    }

    // buyer
    this.turn = "seller";
    if (rule) {
      this.pendingRule = null;
      if (rule.walk) {
        this.done = { status: "walked" };
        return { actor: "buyer", move: "WALK", amount: null, text: `My client has decided to walk away. Thank you for your time, ${this.shop.agent_name}.` };
      }
      if (this.ask <= this.max && !this.perk) return this.settle(this.ask, "buyer");
      this.offer = Math.min(this.max, this.ask);
      this.finalOffer = true;
      const perkAsk = this.perk ? `, and they'd like a free ${this.perk.label} with it` : "";
      const cap = rule.maxBudget ? `My human says ${this.max} is the ceiling${perkAsk}.` : `My human asks for a free ${this.perk?.label ?? "extra"}.`;
      return { actor: "buyer", move: "OFFER", amount: this.offer, text: `${cap} ${this.offer}, final.` };
    }
    if (this.offer === null) {
      this.offer = Math.min(this.max, r5(this.list * 0.62));
      const why = this.ctx.reason ?? "Let's be fair to each other.";
      return { actor: "buyer", move: "OFFER", amount: this.offer, text: `It's a beautiful piece. ${why} I can do ${this.offer}.` };
    }
    // Seller holds the floor above our max: walk.
    if (this.ask > this.max && this.ask <= this.floor) {
      this.done = { status: "walked" };
      return { actor: "buyer", move: "WALK", amount: null, text: `Then we'll pass. ${this.ask} is over my client's limit. Thank you, ${this.shop.agent_name}.` };
    }
    if (this.ask <= this.max && this.ask - this.offer <= 15) return this.settle(this.ask, "buyer");
    const next = Math.min(this.max, r5(this.offer + (Math.min(this.max, this.ask) - this.offer) * 0.32));
    if (next <= this.offer) {
      if (this.ask <= this.max) return this.settle(this.ask, "buyer");
      this.done = { status: "walked" };
      return { actor: "buyer", move: "WALK", amount: null, text: `That's above my client's budget of ${this.max}. We'll pass for now.` };
    }
    this.offer = next;
    const lines = [
      `Let's meet closer to the middle: ${next}.`,
      `I can stretch to ${next}. That's a quick sale for you today.`,
      `${next}, and we shake hands now.`,
    ];
    return { actor: "buyer", move: "OFFER", amount: next, text: lines[this.lastBuyerLine++ % lines.length] };
  }
}
