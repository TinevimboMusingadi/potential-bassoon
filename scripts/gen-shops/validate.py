#!/usr/bin/env python3
"""Validate data/shops against agentcom/contracts/data.md. Exit 1 on any error.
Usage: python3 validate.py [DATA_DIR]"""
import json
import pathlib
import re
import sys

from PIL import Image

DATA = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[2] / "data" / "shops"
VOICES = {"alloy", "ash", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer",  # Caimex / OpenAI names
          # Gemini TTS prebuilt voices (backend/app/voice/tts.py GEMINI_VOICES accepts these directly)
          "Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede", "Callirrhoe", "Autonoe",
          "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib", "Rasalgethi",
          "Laomedeia", "Achernar", "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird",
          "Zubenelgenubi", "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat"}
STYLES = {"firm", "friendly", "flexible"}
IMG = {  # name pattern -> (size, max KB)
    "product": ((1200, 1500), 180), "thumb": ((320, 400), 25),
    "hero": ((1600, 900), 250), "agent": ((512, 512), 60),
}
errors, warnings = [], []


def err(m):
    errors.append(m)


def check_img(path, kind):
    if not path.exists():
        return err(f"missing image {path}")
    (w, h), kb = IMG[kind]
    try:
        im = Image.open(path)
        if im.format != "WEBP":
            err(f"{path}: not WebP ({im.format})")
        if im.size != (w, h):
            err(f"{path}: size {im.size} != {(w, h)}")
    except Exception as e:  # noqa: BLE001
        return err(f"{path}: unreadable ({e})")
    size = path.stat().st_size / 1024
    if size > kb:
        err(f"{path}: {size:.0f} KB > {kb} KB")


def is_str(x, nonempty=True):
    return isinstance(x, str) and (bool(x.strip()) or not nonempty)


def is_int(x):
    return isinstance(x, int) and not isinstance(x, bool)


idx_path = DATA / "index.json"
if not idx_path.exists():
    sys.exit(f"missing {idx_path}")
index = json.loads(idx_path.read_text())
if not isinstance(index, list) or not all(isinstance(s, str) for s in index):
    err("index.json must be an array of slugs")
folders = sorted(p.name for p in DATA.iterdir() if p.is_dir())
if sorted(index) != folders:
    err(f"index.json {sorted(index)} != shop folders {folders}")
if len(set(index)) != len(index):
    err("index.json has duplicate slugs")

all_ids = set()
summary = []
for slug in index:
    d = DATA / slug
    try:
        shop = json.loads((d / "shop.json").read_text())
        prods = json.loads((d / "products.json").read_text())
    except Exception as e:  # noqa: BLE001
        err(f"{slug}: cannot read json ({e})")
        continue
    # shop.json
    if shop.get("slug") != slug or not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        err(f"{slug}: bad slug {shop.get('slug')}")
    for k in ("name", "tagline", "category", "city"):
        if not is_str(shop.get(k)):
            err(f"{slug}: shop.{k} missing")
    if not re.fullmatch(r"#[0-9A-Fa-f]{6}", str(shop.get("theme_color"))):
        err(f"{slug}: bad theme_color")
    a = shop.get("agent", {})
    for k in ("name", "title", "persona", "greeting"):
        if not is_str(a.get(k)):
            err(f"{slug}: agent.{k} missing")
    if a.get("voice_id") not in VOICES:
        err(f"{slug}: agent.voice_id {a.get('voice_id')} not a known voice")
    if a.get("style") not in STYLES:
        err(f"{slug}: agent.style {a.get('style')}")
    if len(a.get("persona", "")) > 300:
        err(f"{slug}: agent.persona > 300 chars")
    if "catchphrases" in a and not (isinstance(a["catchphrases"], list) and all(is_str(c) for c in a["catchphrases"])):
        err(f"{slug}: agent.catchphrases must be string[]")
    pol = shop.get("policies", {})
    for k in ("fitting_call_minutes", "delivery_days"):
        if not is_int(pol.get(k)) or pol[k] <= 0:
            err(f"{slug}: policies.{k} must be positive int")
    check_img(d / "images/hero.webp", "hero")
    check_img(d / "images/agent.webp", "agent")
    # products.json
    if not isinstance(prods, list) or not prods:
        err(f"{slug}: products.json must be a non-empty array")
        continue
    heroes = [p.get("id") for p in prods if p.get("hero") is True]
    if len(heroes) != 1:
        err(f"{slug}: expected exactly one hero, got {heroes}")
    prefixes = {p.get("id", "").split("-")[0] for p in prods}
    if len(prefixes) != 1:
        err(f"{slug}: mixed id prefixes {prefixes}")
    for p in prods:
        pid = p.get("id", "?")
        if not re.fullmatch(r"[a-z]{2,4}-p\d{2}", pid):
            err(f"{pid}: bad id format")
        if pid in all_ids:
            err(f"{pid}: duplicate id")
        all_ids.add(pid)
        for k in ("title", "description", "category", "color"):
            if not is_str(p.get(k)):
                err(f"{pid}: {k} missing")
        for k in ("tags", "sizes"):
            if not isinstance(p.get(k), list) or not all(is_str(t) for t in p[k]):
                err(f"{pid}: {k} must be string[]")
        if not p.get("tags"):
            err(f"{pid}: tags empty")
        for k in ("list_price", "floor_price", "stock", "reviews"):
            if not is_int(p.get(k)) or p[k] < 0:
                err(f"{pid}: {k} must be a non-negative int")
        if is_int(p.get("list_price")) and is_int(p.get("floor_price")):
            if not (0 < p["floor_price"] < p["list_price"]):
                err(f"{pid}: floor_price must be < list_price")
            elif not (0.6 <= p["floor_price"] / p["list_price"] <= 0.85):
                warnings.append(f"{pid}: floor ratio {p['floor_price'] / p['list_price']:.2f} outside 0.65-0.80")
        if not isinstance(p.get("rating"), (int, float)) or not 0 <= p["rating"] <= 5:
            err(f"{pid}: rating must be 0-5")
        if not isinstance(p.get("hero"), bool):
            err(f"{pid}: hero must be bool")
        if "highlights" in p and not (isinstance(p["highlights"], list) and all(is_str(h) for h in p["highlights"])):
            err(f"{pid}: highlights must be string[]")
        if "materials" in p and not is_str(p["materials"]):
            err(f"{pid}: materials must be a string")
        nn = pid.split("-p")[-1]
        if p.get("image") != f"images/p{nn}.webp" or p.get("thumb") != f"images/p{nn}_thumb.webp":
            err(f"{pid}: image/thumb paths {p.get('image')}, {p.get('thumb')}")
        check_img(d / p.get("image", ""), "product")
        check_img(d / p.get("thumb", ""), "thumb")
    hero = next((p["title"] for p in prods if p.get("hero")), "-")
    summary.append(f"  {slug:18} {len(prods):2} products  hero: {hero}")

print("\n".join(summary))
for w in warnings:
    print("WARN", w)
for e in errors:
    print("ERROR", e)
print(f"{len(errors)} errors, {len(warnings)} warnings")
sys.exit(1 if errors else 0)
