"use server";
/**
 * Mock of POST /owner/login + GET /owner/agent + owner product rows.
 * Floor prices are read here, on the server, and only returned after the PIN checks out, so they
 * never ship in public HTML. Demo PIN for every shop: 2580. Real backend: Lane I (I19).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { api } from "@/api";
import type { OwnerAgent, OwnerProduct } from "./types";

const DATA_DIR = path.resolve(process.cwd(), process.env.MUSIKA_DATA_DIR ?? "../data/shops");
const DEMO_OWNER_PIN = "2580";

type RawProduct = { id: string; floor_price?: number; stock?: number };

export type OwnerLoginResult =
  | { ok: true; agent: OwnerAgent; products: OwnerProduct[] }
  | { ok: false; code: "bad_pin" | "unknown_shop"; message: string };

export async function ownerLogin(shopSlug: string, pin: string): Promise<OwnerLoginResult> {
  await new Promise((r) => setTimeout(r, 450));
  if (!/^[a-z0-9-]+$/.test(shopSlug)) return { ok: false, code: "unknown_shop", message: "Unknown shop." };
  const shop = await api.getShop(shopSlug);
  if (!shop) return { ok: false, code: "unknown_shop", message: "Unknown shop." };
  if (pin !== DEMO_OWNER_PIN) return { ok: false, code: "bad_pin", message: "That PIN doesn't match. Try again." };

  let raw: RawProduct[] = [];
  try {
    raw = JSON.parse(await fs.readFile(path.join(DATA_DIR, shopSlug, "products.json"), "utf8"));
  } catch {
    raw = [];
  }
  const rows = new Map(raw.map((r) => [r.id, r]));
  const products: OwnerProduct[] = shop.products.map((p) => {
    const r = rows.get(p.id);
    return {
      id: p.id,
      title: p.title,
      price: p.price,
      floor_price: Math.round(r?.floor_price ?? p.price * 0.8),
      stock: r?.stock ?? 0,
      thumb_url: p.thumb_url,
      category: p.category,
    };
  });
  const a = shop.shop.agent;
  return {
    ok: true,
    agent: { name: a.name, persona: a.persona, greeting: a.greeting, style: a.style, voice_id: a.voice_id },
    products,
  };
}
