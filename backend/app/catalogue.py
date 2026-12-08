"""Catalogue: public shapes + queries + REST (contracts/api.md, inbox 1500 extra fields).

PUBLIC SHAPES NEVER CONTAIN floor_price. Tools and prompts must use these functions, not ORM rows.
    from app.catalogue import product_card, product_detail, shop_summary, search_products
"""
from __future__ import annotations

import re

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Product, Shop
from app.db.session import get_db
from app.errors import api_error

router = APIRouter(tags=["catalogue"])


def shop_summary(s: Shop) -> dict:
    return {
        "id": s.id, "slug": s.slug, "name": s.name, "tagline": s.tagline,
        "logo_url": f"/shops/{s.slug}/agent.webp", "theme_color": s.theme_color,
        "agent_name": s.agent_name, "voice_id": s.agent_voice_id,
        "hero_url": f"/shops/{s.slug}/hero.webp", "agent_avatar_url": f"/shops/{s.slug}/agent.webp",
        "agent_title": s.agent_title, "category": s.category, "city": s.city,
    }


def shop_detail(s: Shop) -> dict:
    return {
        **shop_summary(s),
        "agent": {"name": s.agent_name, "title": s.agent_title, "voice_id": s.agent_voice_id, "persona": s.agent_persona,
                  "style": s.agent_style, "greeting": s.agent_greeting, "catchphrases": s.agent_catchphrases or [],
                  "avatar_url": f"/shops/{s.slug}/agent.webp"},
        "policies": s.policies or {},
    }


def product_card(p: Product, shop: Shop | None = None) -> dict:
    d = {"id": p.id, "shop_id": p.shop_id, "title": p.title, "price": p.list_price, "color": p.color or None,
         "image_url": p.image_url, "thumb_url": p.thumb_url, "rating": p.rating, "category": p.category,
         "reviews": p.reviews, "hero": p.hero}
    if shop is not None:
        d["shop_slug"], d["shop_name"] = shop.slug, shop.name
    return d


def product_detail(p: Product, shop: Shop | None = None) -> dict:
    return {**product_card(p, shop), "description": p.description, "sizes": p.sizes or [], "images": [p.image_url],
            "tags": p.tags or [], "stock": p.stock, "highlights": p.highlights or [], "materials": p.materials,
            "extras": [{"id": e.get("id"), "label": e.get("label"), "cost_ait": e.get("cost_ait")} for e in (p.extras or [])]}


async def shops_by_id(db: AsyncSession) -> dict[str, Shop]:
    return {s.id: s for s in (await db.execute(select(Shop))).scalars().all()}


_WORD = re.compile(r"[a-z0-9]+")


def _score(p: Product, shop: Shop, terms: list[str]) -> float:
    if not terms:
        return 1.0
    hay = " ".join([p.title, p.description, p.category, p.color, " ".join(p.tags or []), shop.name, shop.category]).lower()
    words = set(_WORD.findall(hay))
    score = 0.0
    for t in terms:
        if t in words:
            score += 2
        elif t.rstrip("s") in words or any(w.startswith(t) for w in words):
            score += 1
    return score


async def search_products(db: AsyncSession, q: str = "", max_price: int | None = None, category: str | None = None,
                          color: str | None = None, shop: str | None = None, limit: int = 12) -> list[dict]:
    """Keyword + filter search. The agents subagent may add embedding re-ranking here (same signature)."""
    shops = await shops_by_id(db)
    rows = (await db.execute(select(Product))).scalars().all()
    terms = [t for t in _WORD.findall((q or "").lower()) if len(t) > 1 and t not in {"a", "an", "the", "for", "me", "i", "need", "want", "and", "with"}]
    out = []
    for p in rows:
        sh = shops[p.shop_id]
        if max_price is not None and p.list_price > max_price:
            continue
        if category and category.lower() not in (p.category.lower(), sh.category.lower()):
            continue
        if color and color.lower() not in p.color.lower():
            continue
        if shop and shop not in (sh.slug, sh.id):
            continue
        sc = _score(p, sh, terms)
        if terms and sc == 0:
            continue
        out.append((sc + (0.5 if p.hero else 0) + p.rating / 10, p, sh))
    out.sort(key=lambda x: -x[0])
    return [product_card(p, sh) for _, p, sh in out[:limit]]


@router.get("/shops")
async def list_shops(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Shop).order_by(Shop.position))).scalars().all()
    return [shop_summary(s) for s in rows]


@router.get("/shops/{slug}")
async def get_shop(slug: str, db: AsyncSession = Depends(get_db)):
    shop = (await db.execute(select(Shop).where(Shop.slug == slug))).scalar_one_or_none()
    if not shop:
        raise api_error(404, "not_found", "No such shop")
    prods = (await db.execute(select(Product).where(Product.shop_id == shop.id).order_by(Product.id))).scalars().all()
    return {"shop": shop_detail(shop), "products": [product_card(p, shop) for p in prods]}


@router.get("/products/search")
async def search(q: str = "", max_price: int | None = None, category: str | None = None, color: str | None = None,
                 shop: str | None = None, db: AsyncSession = Depends(get_db)):
    return {"products": await search_products(db, q, max_price, category, color, shop)}


@router.get("/products/{pid}")
async def get_product(pid: str, db: AsyncSession = Depends(get_db)):
    p = await db.get(Product, pid)
    if not p:
        raise api_error(404, "not_found", "No such product")
    return product_detail(p, await db.get(Shop, p.shop_id))
