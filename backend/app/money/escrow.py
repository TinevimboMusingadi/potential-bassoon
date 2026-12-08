"""Escrow (PLAN §11b, D-013). Owner: commerce subagent.

lock_for_negotiation(negotiation_id) is called by the negotiation engine on ACCEPT:
  ESCROW_LOCK user wallet → user held, Escrow(locked) + Approval(kind="escrow"), then events
  escrow.locked, wallet.updated, approval.requested to the customer's room.

release / refund are human-triggered only (handover scan, approval reject, cancel, timeout job).
The *_in(s, ...) variants run inside an already-open `ledger_tx()` so callers can change their own
rows (order status, events) atomically with the money; the plain variants open their own tx.

Commission: COMMISSION held → platform:revenue for round(base * commission_rate), where base is the
goods price (Order.price) when an order exists, else the escrow amount. Delivery fees go to the shop
in full. ESCROW_RELEASE held → shop wallet for the remainder.
"""
from __future__ import annotations

from sqlalchemy import select

from app.config import settings
from app.db.models import Approval, Escrow, Negotiation, Order, Product, Shop
from app.errors import api_error
from app.money.ledger import InsufficientFunds, acct, ledger_tx, transfer  # noqa: F401  (re-exported)
from app.money.wallet import emit_wallet
from app.ws.hub import publish_shop, publish_user


def commission_for(base: int) -> int:
    return int(round(base * settings.commission_rate))


async def lock_for_negotiation(negotiation_id: str) -> dict:
    async with ledger_tx() as s:
        neg = await s.get(Negotiation, negotiation_id)
        if neg is None:
            raise ValueError(f"no negotiation {negotiation_id}")
        if neg.status != "settled" or not neg.final_price:
            raise ValueError(f"negotiation {negotiation_id} is not settled")
        existing = (await s.execute(select(Escrow).where(Escrow.negotiation_id == negotiation_id))).scalars().first()
        if existing is not None:  # idempotent: the engine may retry
            appr = (await s.execute(select(Approval).where(Approval.kind == "escrow", Approval.ref_id == existing.id))).scalars().first()
            return {"escrow_id": existing.id, "approval_id": appr.id if appr else None, "amount": existing.amount}
        product = await s.get(Product, neg.product_id)
        shop = await s.get(Shop, neg.shop_id)
        amount = int(neg.final_price)
        esc = Escrow(user_id=neg.user_id, shop_id=neg.shop_id, negotiation_id=neg.id, amount=amount, status="locked")
        s.add(esc)
        await s.flush()
        await transfer(s, "ESCROW_LOCK", acct.wallet(neg.user_id), acct.held(neg.user_id), amount,
                       memo=f"Escrow: {product.title if product else neg.product_id}", ref=esc.id)  # raises InsufficientFunds
        summary = f"{product.title if product else 'Item'} from {shop.name if shop else neg.shop_id} for {amount} AIT"
        appr = Approval(user_id=neg.user_id, kind="escrow", ref_id=esc.id, amount=amount, summary=summary[:300])
        s.add(appr)
        await s.flush()
        out = {"escrow_id": esc.id, "approval_id": appr.id, "amount": amount}
        user_id = neg.user_id
    await publish_user(user_id, "escrow.locked", {"escrow_id": out["escrow_id"], "negotiation_id": negotiation_id, "amount": amount})
    await emit_wallet(user_id)
    await publish_user(user_id, "approval.requested", {"kind": "escrow", "ref_id": out["escrow_id"], "amount": amount, "summary": summary})
    return out


async def refund_in(s, esc: Escrow, reason: str = "") -> int | None:
    """Inside ledger_tx. Returns the ledger n (None if nothing was locked)."""
    if esc.status != "locked":
        raise api_error(409, "escrow_not_locked", f"Escrow is {esc.status}")
    e = await transfer(s, "ESCROW_REFUND", acct.held(esc.user_id), acct.wallet(esc.user_id), esc.amount,
                       memo=f"Refund: {reason}"[:200], ref=esc.id)
    esc.status = "refunded"
    return e.n


async def release_in(s, esc: Escrow) -> int:
    """Inside ledger_tx. Pays the shop (minus commission). Returns the ledger n of the shop credit."""
    if esc.status != "locked":
        raise api_error(409, "escrow_not_locked", f"Escrow is {esc.status}")
    order = (await s.execute(select(Order).where(Order.escrow_id == esc.id))).scalars().first()
    base = order.price if order is not None else esc.amount
    fee = min(commission_for(base), esc.amount)
    to_shop = esc.amount - fee
    n = None
    if to_shop > 0:
        e = await transfer(s, "ESCROW_RELEASE", acct.held(esc.user_id), acct.shop(esc.shop_id), to_shop,
                           memo="Handover: escrow released", ref=esc.id)
        n = e.n
    if fee > 0:
        c = await transfer(s, "COMMISSION", acct.held(esc.user_id), acct.REVENUE, fee, memo="Platform commission", ref=esc.id)
        n = n or c.n
    esc.status = "released"
    return n


async def refund(escrow_id: str, reason: str = "") -> dict:
    async with ledger_tx() as s:
        esc = await s.get(Escrow, escrow_id)
        if esc is None:
            raise api_error(404, "not_found", "No such escrow")
        n = await refund_in(s, esc, reason)
        user_id, amount = esc.user_id, esc.amount
    await emit_refunded(user_id, escrow_id, amount, n)
    return {"escrow_id": escrow_id, "amount": amount, "ledger_n": n}


async def release(escrow_id: str) -> dict:
    async with ledger_tx() as s:
        esc = await s.get(Escrow, escrow_id)
        if esc is None:
            raise api_error(404, "not_found", "No such escrow")
        n = await release_in(s, esc)
        user_id, shop_id, amount = esc.user_id, esc.shop_id, esc.amount
    await emit_released(user_id, shop_id, escrow_id, amount, n)
    return {"escrow_id": escrow_id, "amount": amount, "ledger_n": n}


async def emit_refunded(user_id: str, escrow_id: str, amount: int, n: int | None) -> None:
    await publish_user(user_id, "escrow.refunded", {"escrow_id": escrow_id, "amount": amount, "ledger_n": n})
    await emit_wallet(user_id)


async def emit_released(user_id: str, shop_id: str, escrow_id: str, amount: int, n: int | None) -> None:
    data = {"escrow_id": escrow_id, "amount": amount, "ledger_n": n}
    await publish_user(user_id, "escrow.released", data)
    await publish_shop(shop_id, "escrow.released", data)
    await emit_wallet(user_id)
