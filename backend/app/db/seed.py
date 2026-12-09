"""Idempotent seed from data/shops/ (contracts/data.md) + demo accounts.

    python -m app.db.seed

Demo accounts (PINs are for the stage only):
- customer "Tine"  +263771000001  PIN 1234   (1,000 welcome AIT)
- shop owners: POST /owner/login {shop_slug, pin:"1234"}
- admin  +263770000000  PIN = ADMIN_PIN (default 0000)
"""
from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path

from sqlalchemy import select

from app.auth import hash_pin
from app.config import settings
from app.db.models import Product, Shop, Treasury, User
from app.db.session import create_all, session_scope

log = logging.getLogger("seed")
DEMO_CUSTOMER_PHONE = "+263771000001"
ADMIN_PHONE = "+263770000000"
STYLE_DEFAULT_EXTRAS = {
    "suits": [{"id": "tie", "label": "Silk tie", "cost_ait": 25}, {"id": "hem", "label": "Free hemming", "cost_ait": 15}],
    "watches": [{"id": "strap", "label": "Spare leather strap", "cost_ait": 30}],
}


def _url(slug: str, rel: str) -> str:
    return f"/shops/{slug}/{Path(rel).name}" if rel else ""


async def seed() -> dict:
    await create_all()
    root = Path(settings.data_dir)
    slugs = json.loads((root / "index.json").read_text())
    n_products = 0
    new_users: list[str] = []
    async with session_scope() as s:
        for pos, slug in enumerate(slugs):
            sj = json.loads((root / slug / "shop.json").read_text())
            pj = json.loads((root / slug / "products.json").read_text())
            shop = await s.get(Shop, slug) or Shop(id=slug, slug=slug)
            a = sj.get("agent", {})
            shop.name, shop.tagline, shop.category, shop.city = sj["name"], sj.get("tagline", ""), sj.get("category", ""), sj.get("city", "")
            shop.theme_color, shop.position, shop.policies = sj.get("theme_color", "#000000"), pos, sj.get("policies", {})
            shop.agent_name, shop.agent_title, shop.agent_voice_id = a.get("name", ""), a.get("title", ""), a.get("voice_id", "alloy")
            shop.agent_persona, shop.agent_style = a.get("persona", ""), a.get("style", "friendly")
            shop.agent_greeting, shop.agent_catchphrases = a.get("greeting", ""), a.get("catchphrases", [])
            s.add(shop)
            # owner account per shop
            owner_phone = f"+26377900{pos:04d}"
            owner = (await s.execute(select(User).where(User.phone == owner_phone))).scalar_one_or_none()
            if owner is None:
                owner = User(phone=owner_phone, name=f"{sj['name']} owner", role="owner", shop_id=slug, pin_hash=hash_pin("1234"))
                s.add(owner)
                await s.flush()
            shop.owner_user_id = owner.id
            if not shop.owner_pin_hash:
                shop.owner_pin_hash = hash_pin("1234")
            for item in pj:
                p = await s.get(Product, item["id"]) or Product(id=item["id"])
                assert item["floor_price"] < item["list_price"], item["id"]
                p.shop_id, p.title, p.description = slug, item["title"], item.get("description", "")
                p.category, p.color, p.tags, p.sizes = item.get("category", ""), item.get("color", ""), item.get("tags", []), item.get("sizes", [])
                p.highlights, p.materials = item.get("highlights", []), item.get("materials", "")
                p.extras = item.get("extras") or STYLE_DEFAULT_EXTRAS.get(sj.get("category", ""), [])
                p.list_price, p.floor_price, p.stock = item["list_price"], item["floor_price"], item.get("stock", 0)
                p.rating, p.reviews, p.hero = item.get("rating", 0), item.get("reviews", 0), bool(item.get("hero"))
                p.image_url, p.thumb_url = _url(slug, item.get("image", "")), _url(slug, item.get("thumb", ""))
                s.add(p)
                n_products += 1
        for phone, name, role, pin in [(DEMO_CUSTOMER_PHONE, "Tine", "customer", "1234"), (ADMIN_PHONE, "Admin", "admin", settings.admin_pin)]:
            u = (await s.execute(select(User).where(User.phone == phone))).scalar_one_or_none()
            if u is None:
                u = User(phone=phone, name=name, role=role, pin_hash=hash_pin(pin))
                s.add(u)
                await s.flush()
                if role == "customer":
                    new_users.append(u.id)
        if (await s.execute(select(Treasury))).first() is None:
            s.add(Treasury())
    from app.money.wallet import grant_welcome

    for uid in new_users:
        await grant_welcome(uid)
    from app.agentstore.seed import seed_agentstore  # Agent Store studios + listings (idempotent)

    store = await seed_agentstore()
    log.info("seeded %d shops, %d products", len(slugs), n_products)
    return {"shops": len(slugs), "products": n_products, **store}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    print(asyncio.run(seed()))
