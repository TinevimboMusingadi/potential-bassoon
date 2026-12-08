"""POST /approvals/{kind}/{ref_id}: the human's approve/reject tap (or the spoken word "approve").

kind=escrow: approve → Order(placed) + handover secrets + Booking; reject → refund escrow.
  Idempotent: repeating the same decision returns the same result; a different decision → 409 already_decided.
kind=exchange: delegated to app.money.exchange.on_approval (RAIL team).
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select

from app.auth import current_user
from app.db.models import Approval, Escrow, Order, Shop, User
from app.errors import api_error
from app.money.escrow import emit_refunded, refund_in
from app.money.ledger import ledger_tx
from app.money.orders import create_order_in, iso, publish_order
from app.ws.hub import publish_user

router = APIRouter(tags=["approvals"])


class DecisionIn(BaseModel):
    decision: str


@router.post("/approvals/{kind}/{ref_id}")
async def decide(kind: str, ref_id: str, body: DecisionIn, user: User = Depends(current_user)):
    if body.decision not in ("approve", "reject"):
        raise api_error(422, "bad_decision", "decision must be approve or reject")
    if kind == "exchange":
        from app.money import exchange

        try:
            res = await exchange.on_approval(ref_id, body.decision, user.id)
        except NotImplementedError:
            raise api_error(501, "not_implemented", "Exchange approvals are not available yet")
        return {"ok": True, **(res or {})}
    if kind != "escrow":
        raise api_error(404, "not_found", "Unknown approval kind")
    return await _decide_escrow(ref_id, body.decision, user)


async def _decide_escrow(escrow_id: str, decision: str, user: User) -> dict:
    want = "approved" if decision == "approve" else "rejected"
    async with ledger_tx() as s:
        appr = (await s.execute(select(Approval).where(Approval.kind == "escrow", Approval.ref_id == escrow_id))).scalars().first()
        if appr is None or appr.user_id != user.id:
            raise api_error(404, "not_found", "No such approval")
        esc = await s.get(Escrow, escrow_id)
        if appr.status != "pending":
            if appr.status != want:
                raise api_error(409, "already_decided", f"Already {appr.status}")
            order = (await s.execute(select(Order).where(Order.escrow_id == escrow_id))).scalars().first()
            return {"ok": True, "status": appr.status, "idempotent": True, "order_id": order.id if order else None}
        if esc is None or esc.status != "locked":
            raise api_error(409, "escrow_not_locked", "This escrow is no longer locked")
        appr.status = want
        if decision == "approve":
            order, booking = await create_order_in(s, esc)
            order_id = order.id
            shop = await s.get(Shop, esc.shop_id)
            bk = {"booking_id": booking.id, "ref": booking.ref, "shop_name": shop.name, "starts_at": iso(booking.starts_at),
                  "kind": booking.kind}
        else:
            n = await refund_in(s, esc, "Rejected by customer")
            amount = esc.amount
    if decision == "reject":
        await emit_refunded(user.id, escrow_id, amount, n)
        return {"ok": True, "status": "rejected"}
    await publish_order(order_id)
    await publish_user(user.id, "booking.created", bk)
    return {"ok": True, "status": "approved", "order_id": order_id, "booking": bk}

