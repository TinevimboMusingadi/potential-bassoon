"""Shop-owner dashboard API (D-014). Owner auth (`current_owner`); admins pass ?shop=<slug>.

GET /owner/products is the ONLY response anywhere that contains floor_price, and only for the shop's own owner.
"""
from __future__ import annotations

from collections import defaultdict

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_owner
from app.catalogue import product_card
from app.db.models import LedgerEntry, Negotiation, Order, OrderEvent, Product, Shop, User
from app.db.session import get_db
from app.errors import api_error
from app.money.ledger import acct, balance
from app.money.orders import aware, order_out, publish_order

router = APIRouter(tags=["owner"])

TRANSITIONS = {
    "ready_for_pickup": {"placed"},
    "out_for_delivery": {"placed", "ready_for_pickup"},
}


async def owner_shop(db: AsyncSession, user: User, shop: str | None) -> Shop:
    sid = user.shop_id if user.role == "owner" else shop
    if not sid:
        raise api_error(400, "shop_required", "Pass ?shop=<slug>")
    sh = await db.get(Shop, sid) or (await db.execute(select(Shop).where(Shop.slug == sid))).scalar_one_or_none()
    if sh is None:
        raise api_error(404, "not_found", "No such shop")
    return sh


@router.get("/owner/orders")
async def owner_orders(status: str | None = None, shop: str | None = None, user: User = Depends(current_owner),
                       db: AsyncSession = Depends(get_db)):
    sh = await owner_shop(db, user, shop)
    q = select(Order).where(Order.shop_id == sh.id)
    if status:
        q = q.where(Order.status.in_([x.strip() for x in status.split(",") if x.strip()]))
    rows = (await db.execute(q.order_by(Order.created_at.desc()))).scalars().all()
    return [await order_out(db, o) for o in rows]


class StatusIn(BaseModel):
    status: str
    note: str | None = None


@router.post("/owner/orders/{order_id}/status")
async def owner_set_status(order_id: str, body: StatusIn, shop: str | None = None, user: User = Depends(current_owner),
                           db: AsyncSession = Depends(get_db)):
    sh = await owner_shop(db, user, shop)
    o = await db.get(Order, order_id)
    if o is None or o.shop_id != sh.id:
        raise api_error(404, "not_found", "No such order")
    allowed = TRANSITIONS.get(body.status)
    if allowed is None:
        raise api_error(422, "bad_status", "status must be ready_for_pickup or out_for_delivery")
    if o.status not in allowed:
        raise api_error(409, "bad_transition", f"Can't go from {o.status} to {body.status}")
    o.status = body.status
    default = "Ready for pickup" if body.status == "ready_for_pickup" else "Rider on the way"
    db.add(OrderEvent(order_id=o.id, status=body.status, actor="owner", note=(body.note or default)[:300]))
    await db.commit()
    return await publish_order(order_id)


# ── agent studio ─────────────────────────────────────────────────────────
def _agent(sh: Shop) -> dict:
    return {"name": sh.agent_name, "persona": sh.agent_persona, "greeting": sh.agent_greeting, "style": sh.agent_style,
            "voice_id": sh.agent_voice_id, "title": sh.agent_title}


@router.get("/owner/agent")
async def get_agent(shop: str | None = None, user: User = Depends(current_owner), db: AsyncSession = Depends(get_db)):
    return _agent(await owner_shop(db, user, shop))


class AgentIn(BaseModel):
    name: str | None = None
    persona: str | None = None
    greeting: str | None = None
    style: str | None = None
    voice_id: str | None = None


@router.put("/owner/agent")
async def put_agent(body: AgentIn, shop: str | None = None, user: User = Depends(current_owner), db: AsyncSession = Depends(get_db)):
    sh = await owner_shop(db, user, shop)
    if body.style is not None and body.style not in ("firm", "friendly", "flexible"):
        raise api_error(422, "bad_style", "style must be firm, friendly or flexible")
    if body.name is not None:
        sh.agent_name = body.name.strip()[:60]
    if body.persona is not None:
        sh.agent_persona = body.persona[:4000]
    if body.greeting is not None:
        sh.agent_greeting = body.greeting[:1000]
    if body.style is not None:
        sh.agent_style = body.style
    if body.voice_id is not None:
        sh.agent_voice_id = body.voice_id.strip()[:40]
    await db.commit()
    return _agent(sh)


# ── catalogue (owner-only floor prices) ──────────────────────────────────
@router.get("/owner/products")
async def owner_products(shop: str | None = None, user: User = Depends(current_owner), db: AsyncSession = Depends(get_db)):
    sh = await owner_shop(db, user, shop)
    rows = (await db.execute(select(Product).where(Product.shop_id == sh.id).order_by(Product.id))).scalars().all()
    return [{**product_card(p, sh), "list_price": p.list_price, "floor_price": p.floor_price, "stock": p.stock} for p in rows]


class ProductIn(BaseModel):
    floor_price: int | None = None
    stock: int | None = None


@router.put("/owner/products/{pid}")
async def put_product(pid: str, body: ProductIn, shop: str | None = None, user: User = Depends(current_owner),
                      db: AsyncSession = Depends(get_db)):
    sh = await owner_shop(db, user, shop)
    p = await db.get(Product, pid)
    if p is None or p.shop_id != sh.id:
        raise api_error(404, "not_found", "No such product in your shop")
    if body.floor_price is not None:
        if body.floor_price <= 0 or body.floor_price >= p.list_price:
            raise api_error(422, "bad_floor", "Floor price must be above 0 and below the list price")
        p.floor_price = body.floor_price
    if body.stock is not None:
        if body.stock < 0:
            raise api_error(422, "bad_stock", "Stock can't be negative")
        p.stock = body.stock
    await db.commit()
    return {"ok": True}


# ── earnings ─────────────────────────────────────────────────────────────
@router.get("/owner/earnings")
async def earnings(shop: str | None = None, user: User = Depends(current_owner), db: AsyncSession = Depends(get_db)):
    sh = await owner_shop(db, user, shop)
    account = acct.shop(sh.id)
    negs = (await db.execute(select(Negotiation).where(Negotiation.shop_id == sh.id, Negotiation.status == "settled"))).scalars().all()
    discounts = []
    for n in negs:
        p = await db.get(Product, n.product_id)
        if p and p.list_price and n.final_price:
            discounts.append(1 - n.final_price / p.list_price)
    by_day: dict[str, int] = defaultdict(int)
    credits = (await db.execute(select(LedgerEntry).where(LedgerEntry.credit == account))).scalars().all()
    for e in credits:
        by_day[aware(e.ts).date().isoformat()] += e.amount
    return {
        "shop": sh.slug,
        "balance": await balance(db, account),
        "deals": len(negs),
        "avg_discount_pct": round(100 * sum(discounts) / len(discounts), 1) if discounts else 0.0,
        "by_day": [{"date": d, "ait": v} for d, v in sorted(by_day.items())],
    }
