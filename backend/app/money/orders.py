"""Orders, handover QR, cancel/refund, auto-refund (PLAN §11b, D-013). Owner: commerce subagent.

Handover secrets
----------------
The customer must be able to re-open their QR until handover, but the DB must only hold hashes.
So the secrets are *derived*, not stored:
    token = base64url(HMAC-SHA256(jwt_secret, "handover:" + order_id))[:22]
    code6 = int(HMAC-SHA256(jwt_secret, "code6:" + order_id)[:8]) % 1_000_000, zero-padded
Order.handover_hash / Order.code6_hash hold sha256 of each; the scan verifies against the hashes and
Order.handover_used makes it single-use. GET /orders/{id} recomputes them for the order's customer only.
(If JWT_SECRET is rotated, orders created before then must be handed over with the token shown earlier.)

State machine: placed → ready_for_pickup | out_for_delivery → handed_over;
any state before handover → cancelled → refunded.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_owner, current_user
from app.catalogue import product_card
from app.config import settings
from app.db.models import Booking, Escrow, Negotiation, Order, OrderEvent, Product, Shop, User, now
from app.db.session import get_db, session_scope
from app.errors import api_error
from app.money.escrow import emit_refunded, emit_released, refund_in, release_in
from app.money.ledger import InsufficientFunds, acct, ledger_tx, transfer
from app.money.wallet import emit_wallet
from app.ws.hub import publish_shop, publish_user

log = logging.getLogger("orders")
router = APIRouter(tags=["orders"])

HANDOVER_TTL = timedelta(hours=48)
OPEN_STATUSES = ("placed", "ready_for_pickup", "out_for_delivery")
CLOSED_STATUSES = ("handed_over", "cancelled", "refunded")


# ── time helpers (SQLite drops tzinfo) ───────────────────────────────────
def aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def iso(dt: datetime | None) -> str | None:
    dt = aware(dt)
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z") if dt else None


# ── handover secrets ─────────────────────────────────────────────────────
def _mac(label: str, order_id: str) -> bytes:
    return hmac.new(settings.jwt_secret.encode(), f"{label}:{order_id}".encode(), hashlib.sha256).digest()


def handover_token(order_id: str) -> str:
    return base64.urlsafe_b64encode(_mac("handover", order_id)).decode().rstrip("=")[:22]


def handover_code6(order_id: str) -> str:
    return f"{int.from_bytes(_mac('code6', order_id)[:8], 'big') % 1_000_000:06d}"


def sha(x: str) -> str:
    return hashlib.sha256(x.encode()).hexdigest()


def arm_handover(order: Order) -> None:
    """Call after order.id exists (flush). Stores only the hashes."""
    order.handover_hash = sha(handover_token(order.id))
    order.code6_hash = sha(handover_code6(order.id))
    order.handover_used = False
    order.expires_at = now() + HANDOVER_TTL


def handover_public(order: Order) -> dict:
    return {"qr_payload": f"musika://handover/{order.id}.{handover_token(order.id)}", "code6": handover_code6(order.id),
            "expires_at": iso(order.expires_at)}


def _parse_scan(order_id: str, raw: str) -> tuple[str | None, str]:
    """Returns (order_id_in_payload or None, secret)."""
    t = (raw or "").strip()
    if t.startswith("musika://handover/"):
        t = t[len("musika://handover/"):]
    if "." in t:
        oid, _, secret = t.partition(".")
        return oid, secret
    return None, t


# ── shapes ───────────────────────────────────────────────────────────────
def order_public(o: Order, shop: Shop, product: Product | None) -> dict:
    """Exactly the contracts/api.md Order shape. Never includes floor_price."""
    return {
        "id": o.id, "shop": {"slug": shop.slug, "name": shop.name},
        "product": product_card(product, shop) if product else None,
        "size": o.size, "price": o.price, "fulfilment": o.fulfilment, "delivery_fee": o.delivery_fee or 0,
        "address": o.address, "slot_at": iso(o.slot_at), "status": o.status, "created_at": iso(o.created_at),
    }


async def order_out(s: AsyncSession, o: Order) -> dict:
    return order_public(o, await s.get(Shop, o.shop_id), await s.get(Product, o.product_id))


async def timeline(s: AsyncSession, order_id: str) -> list[dict]:
    rows = (await s.execute(select(OrderEvent).where(OrderEvent.order_id == order_id).order_by(OrderEvent.id))).scalars().all()
    return [{"status": e.status, "actor": e.actor, "note": e.note, "ts": iso(e.ts)} for e in rows]


def add_event(s: AsyncSession, order: Order, status: str, actor: str, note: str = "") -> None:
    order.status = status
    s.add(OrderEvent(order_id=order.id, status=status, actor=actor, note=note[:300]))


async def publish_order(order_id: str) -> dict:
    async with session_scope() as s:
        o = await s.get(Order, order_id)
        data = await order_out(s, o)
        user_id, shop_id = o.user_id, o.shop_id
    await publish_user(user_id, "order.updated", {"order": data})
    await publish_shop(shop_id, "order.updated", {"order": data})
    return data


async def _load_customer_order(db: AsyncSession, order_id: str, user: User) -> Order:
    o = await db.get(Order, order_id)
    if o is None or (o.user_id != user.id and user.role != "admin"):
        raise api_error(404, "not_found", "No such order")
    return o


# ── creation (called by approvals on approve) ────────────────────────────
def _booking_ref() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "MK-" + "".join(secrets.choice(alphabet) for _ in range(6))


def booking_slot(shop: Shop) -> tuple[str, int, datetime]:
    """Fitting call per shop policy; next day 10:00 Harare time (08:00 UTC)."""
    pol = shop.policies or {}
    if pol.get("fitting_call_minutes"):
        kind, minutes = "fitting", int(pol["fitting_call_minutes"])
    else:
        kind, minutes = "call", int(pol.get("call_minutes", 15))
    t = now() + timedelta(days=1)
    return kind, minutes, t.replace(hour=8, minute=0, second=0, microsecond=0)


async def create_order_in(s: AsyncSession, esc: Escrow) -> tuple[Order, Booking]:
    """Inside ledger_tx (approve). Creates Order(placed) + handover hashes + OrderEvent + Booking."""
    neg = await s.get(Negotiation, esc.negotiation_id) if esc.negotiation_id else None
    if neg is None:
        raise api_error(409, "no_negotiation", "Escrow has no settled negotiation")
    size = None
    for x in neg.extras or []:
        if isinstance(x, dict) and x.get("size"):
            size = str(x["size"])[:16]
    o = Order(user_id=esc.user_id, shop_id=esc.shop_id, product_id=neg.product_id, escrow_id=esc.id,
              negotiation_id=neg.id, size=size, price=esc.amount, extras=list(neg.extras or []), status="placed")
    s.add(o)
    await s.flush()
    arm_handover(o)
    s.add(OrderEvent(order_id=o.id, status="placed", actor="customer", note=f"Approved: {esc.amount} AIT in escrow"))
    shop = await s.get(Shop, esc.shop_id)
    kind, minutes, starts = booking_slot(shop)
    b = Booking(ref=_booking_ref(), user_id=esc.user_id, shop_id=esc.shop_id, order_id=o.id, kind=kind, starts_at=starts, minutes=minutes)
    s.add(b)
    await s.flush()
    return o, b


# ── customer routes ──────────────────────────────────────────────────────
@router.get("/orders")
async def list_orders(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Order).where(Order.user_id == user.id).order_by(Order.created_at.desc()))).scalars().all()
    return [await order_out(db, o) for o in rows]


@router.get("/orders/{order_id}")
async def get_order(order_id: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    o = await db.get(Order, order_id)
    is_customer = o is not None and o.user_id == user.id
    is_shop = o is not None and (user.role == "admin" or (user.role == "owner" and user.shop_id == o.shop_id))
    if not (is_customer or is_shop):
        raise api_error(404, "not_found", "No such order")
    out = await order_out(db, o)
    out["timeline"] = await timeline(db, o.id)
    if is_customer and o.status in OPEN_STATUSES and not o.handover_used:
        out["handover"] = handover_public(o)
    return out


class FulfilmentIn(BaseModel):
    mode: str
    address: str | None = None
    slot_at: datetime | None = None


@router.post("/orders/{order_id}/fulfilment")
async def set_fulfilment(order_id: str, body: FulfilmentIn, user: User = Depends(current_user)):
    """Delivery locks the shop's flat delivery fee (DELIVERY_FEE wallet→held) on top of the escrow;
    switching back to pickup refunds it (ESCROW_REFUND held→wallet)."""
    if body.mode not in ("pickup", "delivery"):
        raise api_error(422, "bad_mode", "mode must be pickup or delivery")
    if body.mode == "delivery" and not (body.address or "").strip():
        raise api_error(422, "address_required", "Delivery needs an address")
    moved = False
    async with ledger_tx() as s:
        o = await s.get(Order, order_id)
        if o is None or o.user_id != user.id:
            raise api_error(404, "not_found", "No such order")
        if o.status != "placed":
            raise api_error(409, "not_editable", f"Order is {o.status}")
        esc = await s.get(Escrow, o.escrow_id) if o.escrow_id else None
        shop = await s.get(Shop, o.shop_id)
        if body.mode == "delivery":
            fee = int(shop.delivery_fee_ait or 0)
            if o.delivery_fee != fee:
                diff = fee - (o.delivery_fee or 0)
                try:
                    if diff > 0:
                        await transfer(s, "DELIVERY_FEE", acct.wallet(o.user_id), acct.held(o.user_id), diff,
                                       memo=f"Delivery fee: {shop.name}", ref=esc.id if esc else o.id)
                    else:
                        await transfer(s, "ESCROW_REFUND", acct.held(o.user_id), acct.wallet(o.user_id), -diff,
                                       memo="Delivery fee adjusted", ref=esc.id if esc else o.id)
                except InsufficientFunds:
                    raise api_error(402, "insufficient_funds", f"Need {diff} AIT for delivery")
                if esc:
                    esc.amount += diff
                o.delivery_fee = fee
                moved = True
            o.address = body.address.strip()[:300]
        else:
            if o.delivery_fee:
                await transfer(s, "ESCROW_REFUND", acct.held(o.user_id), acct.wallet(o.user_id), o.delivery_fee,
                               memo="Delivery fee refunded (pickup)", ref=esc.id if esc else o.id)
                if esc:
                    esc.amount -= o.delivery_fee
                o.delivery_fee = 0
                moved = True
            o.address = None
        o.fulfilment = body.mode
        o.slot_at = body.slot_at
        s.add(OrderEvent(order_id=o.id, status=o.status, actor="customer",
                         note=f"Fulfilment: {body.mode}" + (f", fee {o.delivery_fee} AIT" if o.delivery_fee else "")))
    if moved:
        await emit_wallet(user.id)
    return await publish_order(order_id)


class HandoverIn(BaseModel):
    token: str


@router.post("/orders/{order_id}/handover")
async def handover(order_id: str, body: HandoverIn, owner: User = Depends(current_owner)):
    oid_in, secret = _parse_scan(order_id, body.token)
    async with ledger_tx() as s:
        o = await s.get(Order, order_id)
        if o is None:
            raise api_error(404, "not_found", "No such order")
        if oid_in is not None and oid_in != order_id:
            raise api_error(409, "bad_token", "This QR belongs to a different order")
        if owner.role != "admin" and owner.shop_id != o.shop_id:
            raise api_error(409, "wrong_shop", "This order belongs to another shop")
        if o.status in ("cancelled", "refunded"):
            raise api_error(409, "cancelled", "This order was cancelled and refunded")
        if o.handover_used or o.status == "handed_over":
            raise api_error(409, "used", "This handover code was already used")
        if o.expires_at and aware(o.expires_at) < now():
            raise api_error(409, "expired", "This handover code has expired")
        h = sha(secret)
        ok = (o.handover_hash and hmac.compare_digest(h, o.handover_hash)) or \
             (o.code6_hash and len(secret) == 6 and secret.isdigit() and hmac.compare_digest(h, o.code6_hash))
        if not ok:
            raise api_error(409, "bad_token", "That code doesn't match this order")
        esc = await s.get(Escrow, o.escrow_id)
        n = await release_in(s, esc)
        o.handover_used = True
        add_event(s, o, "handed_over", "owner" if owner.role == "owner" else "admin", "QR scanned, escrow released")
        user_id, shop_id, amount, esc_id = o.user_id, o.shop_id, esc.amount, esc.id
    await emit_released(user_id, shop_id, esc_id, amount, n)
    data = await publish_order(order_id)
    ev = {"order_id": order_id, "amount": amount, "shop_id": shop_id, "ledger_n": n}
    await publish_user(user_id, "handover.completed", ev)
    await publish_shop(shop_id, "handover.completed", ev)
    return {"ok": True, "order": data, "ledger_n": n}


async def cancel_and_refund(order_id: str, actor: str, note: str, user_id: str | None = None) -> dict:
    async with ledger_tx() as s:
        o = await s.get(Order, order_id)
        if o is None or (user_id is not None and o.user_id != user_id):
            raise api_error(404, "not_found", "No such order")
        if o.status not in OPEN_STATUSES:
            raise api_error(409, "not_cancellable", f"Order is {o.status}")
        add_event(s, o, "cancelled", actor, note)
        esc = await s.get(Escrow, o.escrow_id) if o.escrow_id else None
        n = await refund_in(s, esc, note) if esc and esc.status == "locked" else None
        add_event(s, o, "refunded", "system", f"{esc.amount if esc else 0} AIT back to wallet")
        o.handover_used = True  # the QR dies with the order
        cust, esc_id, amount = o.user_id, (esc.id if esc else None), (esc.amount if esc else 0)
    if esc_id:
        await emit_refunded(cust, esc_id, amount, n)
    return await publish_order(order_id)


@router.post("/orders/{order_id}/cancel")
async def cancel_order(order_id: str, user: User = Depends(current_user)):
    return await cancel_and_refund(order_id, "customer", "Cancelled by customer", user_id=user.id)


# ── auto-refund job (the lead registers it in app.main.BACKGROUND) ──────
async def refund_expired_once() -> int:
    async with session_scope() as s:
        rows = (await s.execute(select(Order.id, Order.expires_at).where(Order.status.in_(("placed", "ready_for_pickup"))))).all()
    due = [oid for oid, exp in rows if exp is not None and aware(exp) < now()]
    for oid in due:
        try:
            await cancel_and_refund(oid, "system", "Handover window expired: auto-refund")
        except Exception:
            log.exception("auto-refund %s failed", oid)
    return len(due)


async def auto_refund_loop(interval_s: float = 60.0) -> None:
    while True:
        try:
            await refund_expired_once()
        except Exception:
            log.exception("auto-refund pass failed")
        await asyncio.sleep(interval_s)
