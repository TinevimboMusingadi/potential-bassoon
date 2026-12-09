#!/usr/bin/env python3
"""Expand briefs.json into data/shops/<slug>/{shop.json,products.json} + data/shops/index.json.

The LLM (Caimex glm-5.3-flash, fallback deepseek-v4-flash) writes copy only:
description, tags, highlights, materials, and a list price suggestion. Code clamps
the price to the brief's band and derives floor_price, stock, rating and reviews
deterministically (seeded), so prices always come from code.

Usage: python3 gen_catalog.py [--force] [--shop SLUG]
"""
import argparse
import json
import random
import re
import sys

from common import DATA, HERE, chat

SIZES = {
    "suit": ["38R", "40R", "42R", "44R", "46R"],
    "shirt": ["15", "15.5", "16", "16.5", "17"],
    "shoe": ["UK 6", "UK 7", "UK 8", "UK 9", "UK 10", "UK 11"],
    "dress": ["XS", "S", "M", "L", "XL"],
    "belt": ["30", "32", "34", "36", "38"],
    "strap": ["18 mm", "20 mm", "22 mm"],
    "none": [],
}  # a brief may also give "sizes" as an explicit list

SYSTEM = (
    "You are a senior copywriter for a premium online store (think Mr Porter, Apple). "
    "Write restrained, specific, elegant product copy. No exclamation marks, no cheesy claims, "
    "no superlatives like 'best ever', no emojis, no brand names. British English."
)


def prompt_for(brief):
    items = [{"title": p["title"], "category": p["category"], "color": p["color"],
              "price_band": p["band"], "notes": p["note"]} for p in brief["products"]]
    return (
        f"Shop: {brief['shop']['name']} ({brief['shop']['city']}, Zimbabwe). {brief['voice_brief']}\n\n"
        "For EACH product below, in the same order, return an object with exactly these keys:\n"
        '  "title" (copy unchanged), "description" (1-2 polished sentences, 20-40 words, concrete about cloth/material/construction and when to wear or use it),\n'
        '  "tags" (4-6 lowercase search keywords, e.g. occasion, style, material, colour),\n'
        '  "highlights" (exactly 3 short bullet strings, max 6 words each, no trailing full stop),\n'
        '  "materials" (a short phrase, e.g. "Super 110s wool, half-canvas"),\n'
        '  "list_price" (an integer inside price_band).\n'
        'Return JSON: {"products": [ ... ]}.\n\nProducts:\n' + json.dumps(items, indent=1)
    )


def parse(text):
    text = text.strip()
    m = re.search(r"\{.*\}", text, re.S)
    return json.loads(m.group(0) if m else text)


def clean_str(s, maxlen=400):
    s = re.sub(r"\s+", " ", str(s)).strip().replace("!", ".")
    return s[:maxlen]


COLOR_SKIP = {"mid", "light", "dark", "deep", "natural", "midnight", "rose", "champagne", "steel",
              "silver", "graphite", "two-tone", "na", "matte", "brushed", "jet", "assorted", "pearl", "sky", "ocean"}


def norm_tags(raw, b):
    """Lowercase, de-duplicate, max 6 model tags + category + a base colour word."""
    tags = []
    for t in raw:
        t = re.sub(r"[^a-z0-9 \-]", "", clean_str(t, 30).lower()).strip()
        if t and t not in tags and t not in COLOR_SKIP:
            tags.append(t)
    tags = tags[:6]
    for t in b.get("extra_tags", []):  # brief-level search keywords, e.g. "phone" for smartphones
        if t not in tags:
            tags.append(t)
    if b["category"] not in tags:
        tags.append(b["category"])
    col = re.sub(r"[^a-z\-]", "", b["color"].split()[0].lower())
    if col and col not in COLOR_SKIP and not any(col in t for t in tags):
        tags.append(col)
    return tags


def normalize(brief):
    """Re-apply deterministic clean-up to an existing products.json (no LLM call)."""
    pfile = DATA / brief["slug"] / "products.json"
    prods = json.loads(pfile.read_text())
    for b, p in zip(brief["products"], prods):
        p["tags"] = norm_tags(p["tags"], b)
    pfile.write_text(json.dumps(prods, indent=2, ensure_ascii=False) + "\n")
    print(f"[{brief['slug']}] normalized")


def build(brief, force=False):
    slug, prefix = brief["slug"], brief["prefix"]
    out = DATA / slug
    out.mkdir(parents=True, exist_ok=True)
    (out / "images").mkdir(exist_ok=True)

    shop = {"slug": slug, **brief["shop"]}
    (out / "shop.json").write_text(json.dumps(shop, indent=2, ensure_ascii=False) + "\n")

    pfile = out / "products.json"
    if pfile.exists() and not force:
        print(f"[{slug}] products.json exists, skipping (use --force)")
        return
    gen = None
    for attempt in range(3):
        text, model = chat([{"role": "system", "content": SYSTEM},
                            {"role": "user", "content": prompt_for(brief)}])
        try:
            gen = parse(text)["products"]
            if len(gen) == len(brief["products"]):
                break
            print(f"[{slug}] got {len(gen)} items, expected {len(brief['products'])}; retrying")
        except Exception as e:  # noqa: BLE001
            print(f"[{slug}] parse failed ({e}); retrying")
        gen = None
    if gen is None:
        sys.exit(f"[{slug}] catalogue generation failed")
    print(f"[{slug}] copy written by {model}")

    rng = random.Random(slug)
    products = []
    for i, (b, g) in enumerate(zip(brief["products"], gen), start=1):
        lo, hi = b["band"]
        try:
            price = int(g.get("list_price", (lo + hi) // 2))
        except (TypeError, ValueError):
            price = (lo + hi) // 2
        price = max(lo, min(hi, price))
        step = 100 if price >= 10000 else 5 if price >= 100 else 1
        price = max(lo, min(hi, int(round(price / step) * step)))
        ratio = rng.uniform(0.65, 0.80)
        floor = min(int(price * ratio), price - 1)
        tags = norm_tags(g.get("tags", []), b)
        hl = [clean_str(h, 60).rstrip(".") for h in g.get("highlights", [])][:3]
        nn = f"{i:02d}"
        products.append({
            "id": f"{prefix}-p{nn}",
            "title": b["title"],
            "description": clean_str(g.get("description", "")),
            "category": b["category"],
            "color": b["color"],
            "tags": tags,
            "sizes": b["sizes"] if isinstance(b["sizes"], list) else SIZES[b["sizes"]],
            "list_price": price,
            "floor_price": floor,
            "stock": rng.randint(3, 9) if b.get("hero") else rng.randint(2, 24),
            "rating": round(rng.uniform(4.7, 4.9) if b.get("hero") else rng.uniform(4.2, 4.9), 1),
            "reviews": rng.randint(90, 180) if b.get("hero") else rng.randint(8, 96),
            "image": f"images/p{nn}.webp",
            "thumb": f"images/p{nn}_thumb.webp",
            "hero": bool(b.get("hero")),
            "highlights": hl,
            "materials": clean_str(g.get("materials", ""), 80),
        })
    pfile.write_text(json.dumps(products, indent=2, ensure_ascii=False) + "\n")
    print(f"[{slug}] wrote {len(products)} products")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--shop")
    ap.add_argument("--normalize", action="store_true", help="only re-clean existing products.json")
    a = ap.parse_args()
    briefs = json.loads((HERE / "briefs.json").read_text())["shops"]
    DATA.mkdir(parents=True, exist_ok=True)
    for b in briefs:
        if a.shop and b["slug"] != a.shop:
            continue
        normalize(b) if a.normalize else build(b, a.force)
    (DATA / "index.json").write_text(json.dumps([b["slug"] for b in briefs], indent=2) + "\n")


if __name__ == "__main__":
    main()
