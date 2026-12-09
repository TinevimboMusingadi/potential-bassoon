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
    if kind == "agent":  # Agent Store purchase (app.agentstore.service.on_approval)
        from app.agentstore.service import on_approval

        return await on_approval(ref_id, body.decision, user)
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



@router.get("/approvals")
async def list_approvals(status: str = "pending", user: User = Depends(current_user)):
    """The customer's approvals (default: pending), oldest first, so the Approve card survives a reload.
    Shape matches the approval.requested event: {kind, ref_id, amount, summary, status, created_at}."""
    from app.db.session import session_scope

    async with session_scope() as s:
        q = select(Approval).where(Approval.user_id == user.id)
        if status != "all":
            q = q.where(Approval.status.in_([x.strip() for x in status.split(",") if x.strip()]))
        rows = (await s.execute(q.order_by(Approval.created_at).limit(50))).scalars().all()
        return [{"kind": a.kind, "ref_id": a.ref_id, "amount": a.amount, "summary": a.summary, "status": a.status,
                 "created_at": a.created_at} for a in rows]
