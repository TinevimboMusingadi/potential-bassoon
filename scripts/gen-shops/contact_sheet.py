#!/usr/bin/env python3
"""Build a labelled contact-sheet PNG per shop for visual QA.
Usage: python3 contact_sheet.py [OUT_DIR] [--shop SLUG] [--big]"""
import json
import sys
import pathlib
from PIL import Image, ImageDraw

from common import DATA

args = [a for a in sys.argv[1:] if not a.startswith("--")]
out = pathlib.Path(args[0] if args else "/tmp/gen-shops-qa")
out.mkdir(parents=True, exist_ok=True)
shop_filter = sys.argv[sys.argv.index("--shop") + 1] if "--shop" in sys.argv else None
cw, ch = (400, 500) if "--big" in sys.argv else (240, 300)
for slug in json.loads((DATA / "index.json").read_text()):
    if shop_filter and slug != shop_filter:
        continue
    d = DATA / slug
    prods = json.loads((d / "products.json").read_text())
    cells = [(p["id"] + (" *HERO" if p["hero"] else ""), d / p["image"]) for p in prods]
    cols = 4
    rows = (len(cells) + cols - 1) // cols
    W = cols * cw
    hero_h = int(W * 9 / 16 * 0.5)
    sheet = Image.new("RGB", (W, rows * (ch + 20) + hero_h + 20), "white")
    dr = ImageDraw.Draw(sheet)
    if (d / "images/hero.webp").exists():
        sheet.paste(Image.open(d / "images/hero.webp").resize((int(hero_h * 16 / 9), hero_h)), (0, 0))
    if (d / "images/agent.webp").exists():
        sheet.paste(Image.open(d / "images/agent.webp").resize((hero_h, hero_h)), (W - hero_h, 0))
    for i, (label, path) in enumerate(cells):
        x, y = (i % cols) * cw, hero_h + 20 + (i // cols) * (ch + 20)
        if path.exists():
            sheet.paste(Image.open(path).resize((cw, ch)), (x, y + 20))
        dr.text((x + 4, y + 4), label, fill="black")
    p = out / f"{slug}.png"
    sheet.save(p)
    print(p)
