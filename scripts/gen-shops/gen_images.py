#!/usr/bin/env python3
"""Generate product photos, shop hero banners and agent avatars, then post-process to WebP.

Primary model: Caimex flux-3-image-klein (OpenAI images API, b64_json).
Fallback:      Gemini gemini-3.1-flash-image (direct, inline data).

Re-runnable: an image whose final .webp exists is skipped unless --force.
Usage:
  python3 gen_images.py                          # everything missing
  python3 gen_images.py --shop sable-and-steel   # one shop
  python3 gen_images.py --only ht-p01,hero:zuva-atelier,agent:kopje-kicks --force
  python3 gen_images.py --model gemini           # force the Gemini model
Raw PNGs are kept in $GEN_SHOPS_RAW (default: ./.raw, git-ignored) for re-cropping.
"""
import argparse
import io
import json
import os
import pathlib
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

from PIL import Image

from common import DATA, HERE, image_caimex, image_gemini

RAW = pathlib.Path(os.environ.get("GEN_SHOPS_RAW", HERE / ".raw"))

# kind -> (final size, aspect for gemini, caimex size, max KB)
SPEC = {
    "product": ((1200, 1500), "4:5", "1024x1280", 180),
    "thumb": ((320, 400), None, None, 25),
    "hero": ((1600, 900), "16:9", "1536x864", 250),
    "agent": ((512, 512), "1:1", "1024x1024", 60),
}

COLOR_NAMES = {"#1E3A8A": "deep navy blue", "#A1A1AA": "cool steel silver", "#F97316": "vivid orange",
               "#BE185D": "rich rose magenta", "#92400E": "warm tan amber"}

NEG = "no watermark, no hands, no faces"


TECH_CATS = {"smartphone", "laptop", "earbuds", "power bank", "solar charger", "smartwatch", "fitness band",
             "smart ring", "headphones", "tracker", "dashcam", "inverter", "battery"}


def product_prompt(style, b, p, brief=None):
    extra = ""
    if p["category"] in ("watch", "smartwatch", "gift set"):
        extra = ", sharp focus on the dial, realistic proportions, clean dial with no writing, no numerals and no brand name"
    elif p["category"] in ("suit", "blazer", "dress"):
        extra = ", garment shown full length, neatly pressed, realistic tailoring details"
    elif p["category"] == "car":
        extra = ", whole car in frame with space around it, realistic reflections, debadged, blank number plates"
    if p["category"] in TECH_CATS:
        extra += ", device with no brand name, no logo, no readable text, no numbers"
    extra += (brief or {}).get("photo_extra", "") + b.get("photo_extra", "")
    subject = b["photo"]
    return style.format(subject=subject, color=p["color"] if p["color"] != "n/a" else "neutral tones",
                        materials=p.get("materials") or "", extra=extra) + \
        ", photorealistic, high detail, " + NEG


def hero_prompt(brief):
    if brief.get("hero_people"):
        return (f"Wide cinematic documentary-style photograph, {brief['hero_scene']}. "
                "Real people with natural expressions and correct anatomy, natural hands, shot on a full-frame camera, "
                "35mm lens, natural light, true-to-life colour, editorial magazine quality, 16:9 landscape, "
                "photorealistic, no text, no logos, no signage, no readable writing anywhere")
    return (f"Wide cinematic lifestyle still-life photograph, {brief['hero_scene']}. "
            "Elegant, editorial, premium boutique mood, natural colours, 16:9 landscape, "
            "photorealistic, no text, no logos, no signage, no people, no faces")


def agent_prompt(brief):
    scene = brief.get("agent_scene", "their shop")
    return (f"Photorealistic close-up headshot portrait photograph of {brief['avatar']}, in {scene}, "
            "tight head-and-shoulders crop, the face fills the middle of the frame, cropped at mid-chest, "
            "the background softly out of focus, centered, looking at the camera with a natural, "
            "warm, genuine smile, soft natural window light, shot on a full-frame camera with an 85mm lens at f/2, "
            "real skin texture, natural colour grading, authentic and candid, square composition, "
            "not an illustration, not 3D, not CGI, no text, no logos, no watermark")


def crop_to(im, w, h):
    im = im.convert("RGB")
    tr = w / h
    r = im.width / im.height
    if r > tr:  # too wide
        nw = int(im.height * tr)
        x = (im.width - nw) // 2
        im = im.crop((x, 0, x + nw, im.height))
    elif r < tr:
        nh = int(im.width / tr)
        y = (im.height - nh) // 2
        im = im.crop((0, y, im.width, y + nh))
    return im.resize((w, h), Image.LANCZOS)


def save_webp(im, path, max_kb):
    for q in (86, 82, 78, 74, 70, 65, 60, 55, 50, 45, 40):
        buf = io.BytesIO()
        im.save(buf, "WEBP", quality=q, method=6)
        if buf.tell() <= max_kb * 1024:
            break
    path.write_bytes(buf.getvalue())
    return buf.tell() // 1024, q


def generate(prompt, kind, model):
    _, aspect, csize, _ = SPEC[kind]
    errs = []
    order = ["gemini", "caimex"] if model == "gemini" else ["caimex", "gemini"]
    for m in order:
        for attempt in range(3):
            try:
                if m == "caimex":
                    return image_caimex(prompt, size=csize), "flux-3-image-klein"
                return image_gemini(prompt, aspect=aspect), "gemini-3.1-flash-image"
            except Exception as e:  # noqa: BLE001
                errs.append(f"{m}#{attempt+1}: {str(e)[:160]}")
                time.sleep(3 * (attempt + 1))
    raise RuntimeError("; ".join(errs))


def job(task, model, force):
    key, kind, prompt, out, slug = task
    if out.exists() and not force:
        return key, "skip", None
    t = time.time()
    raw, used = generate(prompt, kind, model)
    rawp = RAW / slug / (out.stem + ".png")
    rawp.parent.mkdir(parents=True, exist_ok=True)
    rawp.write_bytes(raw)
    im = Image.open(io.BytesIO(raw))
    (w, h), _, _, kb = SPEC[kind]
    size, q = save_webp(crop_to(im, w, h), out, kb)
    msg = f"{used} {im.size}->{w}x{h} {size}KB q{q} {time.time()-t:.0f}s"
    if kind == "product":
        (tw, th), _, _, tkb = SPEC["thumb"]
        tsize, _ = save_webp(crop_to(im, tw, th), out.with_name(out.stem + "_thumb.webp"), tkb)
        msg += f" thumb {tsize}KB"
    return key, "ok", msg


def tasks(briefs, shop=None, only=None):
    style = json.loads((HERE / "briefs.json").read_text())["photo_style"]
    for b in briefs:
        slug = b["slug"]
        if shop and slug != shop:
            continue
        img = DATA / slug / "images"
        img.mkdir(parents=True, exist_ok=True)
        prods = json.loads((DATA / slug / "products.json").read_text())
        for bp, p in zip(b["products"], prods):
            yield (p["id"], "product", product_prompt(style, bp, p, b), DATA / slug / p["image"], slug)
        yield (f"hero:{slug}", "hero", hero_prompt(b), img / "hero.webp", slug)
        yield (f"agent:{slug}", "agent", agent_prompt(b), img / "agent.webp", slug)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--shop")
    ap.add_argument("--only", help="comma list of keys: ht-p01, hero:<slug>, agent:<slug>")
    ap.add_argument("--model", choices=["caimex", "gemini"], default="caimex")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--print-prompts", action="store_true")
    a = ap.parse_args()
    briefs = json.loads((HERE / "briefs.json").read_text())["shops"]
    only = set(a.only.split(",")) if a.only else None
    todo = [t for t in tasks(briefs, a.shop) if not only or t[0] in only]
    if a.print_prompts:
        for t in todo:
            print(t[0], "|", t[2])
        return
    t0 = time.time()
    fails = []
    with ThreadPoolExecutor(a.workers) as ex:
        futs = {ex.submit(job, t, a.model, a.force): t[0] for t in todo}
        for f in as_completed(futs):
            try:
                k, st, msg = f.result()
                if st != "skip":
                    print(f"{k}: {msg}", flush=True)
            except Exception as e:  # noqa: BLE001
                fails.append(futs[f])
                print(f"{futs[f]}: FAILED {str(e)[:300]}", flush=True)
    print(f"done in {time.time()-t0:.0f}s, {len(fails)} failures {fails}")


if __name__ == "__main__":
    main()
