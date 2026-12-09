"""Money Rail endpoints (RAIL team): /exchange/*, /payments/*, /onboard*, /agents/fuel, /agents/{type}/{ref}/refuel,
/admin/treasury. See backend/NOTES-RAIL.md.

Every endpoint that moves AIT is human-triggered: an exit moves money only after POST /approvals/exchange/{id}
(COMMERCE's router -> exchange.on_approval) or the refuel tap. No agent tool reaches any of these.
"""
from __future__ import annotations

from decimal import Decimal, InvalidOperation
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.auth import current_admin, current_user
from app.db.models import ExchangeOrder, User
from app.db.session import session_scope
from app.errors import api_error
from app.money import exchange, fuel, payments_flow, treasury
from app.services.caimex.base import CaimexError

router = APIRouter(tags=["rail"])


def _caimex(e: CaimexError, what: str):
    return payments_flow.caimex_http_error(e, what)


# ── exchange ────────────────────────────────────────────────────────────
@router.get("/exchange/plans")
async def exchange_plans():
    try:
        return await exchange.list_plans()
    except CaimexError as e:
        raise _caimex(e, "plans") from e


class QuoteIn(BaseModel):
    kind: Literal["plan", "credit", "fuel"] = "plan"
    plan: str | None = None
    ait: int | None = None
    agent_ref: str | None = None
    agent_type: Literal["sales", "customer"] | None = None
    email: str | None = Field(default=None, max_length=120)  # credit: the owner's Caimex account email


@router.post("/exchange/quote")
async def exchange_quote(body: QuoteIn, user: User = Depends(current_user)):
    try:
        q = await exchange.create_quote(user.id, body.kind, plan=body.plan, ait=body.ait, agent_ref=body.agent_ref,
                                        agent_type=body.agent_type, email=body.email)
    except CaimexError as e:
        raise _caimex(e, "quote") from e
    return {"quote_id": q["quote_id"], "kind": q["kind"], "ait_cost": q["ait_cost"], "usd": q["usd"],
            "price_usd": q.get("price_usd"), "plan": q["plan"], "agent_ref": q["agent_ref"], "expires_at": q["expires_at"]}


class OrderIn(BaseModel):
    quote_id: str


@router.post("/exchange/orders")
async def exchange_order(body: OrderIn, user: User = Depends(current_user)):
    """Creates the order and asks for approval (approval.requested over WS). The HOLD happens on approve."""
    return await exchange.place_order(user.id, body.quote_id)


@router.get("/exchange/orders/{order_id}")
async def exchange_order_get(order_id: str, user: User = Depends(current_user)):
    async with session_scope() as s:
        o = await s.get(ExchangeOrder, order_id)
    if o is None or (o.user_id != user.id and user.role != "admin"
                     and not (user.role == "owner" and o.shop_id and o.shop_id == user.shop_id)):
        raise api_error(404, "not_found", "No such exchange order")
    return await exchange.view(o)


@router.get("/exchange/preview")
async def exchange_preview(user: User = Depends(current_user)):
    """Read-only: what the concierge's exchange_quote tool sees."""
    return await exchange.quote_preview(user.id)


# ── fuel ────────────────────────────────────────────────────────────────
def _fuel_target(user: User, agent_type: str | None, agent_ref: str | None) -> tuple[str, str]:
    if agent_type is None:
        agent_type = "sales" if user.role == "owner" and user.shop_id else "customer"
    if agent_type not in fuel.AGENT_TYPES:
        raise api_error(422, "bad_agent_type", "agent_type must be sales or customer")
    if agent_ref is None:
        agent_ref = user.shop_id if agent_type == "sales" else user.id
    if not agent_ref:
        raise api_error(422, "agent_ref_required", "agent_ref is required")
    exchange._check_fuel_permission(user, agent_type, agent_ref)
    return agent_type, agent_ref


@router.get("/agents/fuel")
async def agents_fuel(agent_type: str | None = None, agent_ref: str | None = None, user: User = Depends(current_user)):
    t, r = _fuel_target(user, agent_type, agent_ref)
    return await fuel.fuel_status(t, r)


class RefuelIn(BaseModel):
    ait: int = Field(gt=0)


@router.post("/agents/{agent_type}/{agent_ref}/refuel")
async def agents_refuel(agent_type: str, agent_ref: str, body: RefuelIn, user: User = Depends(current_user)):
    """The tap IS the human approval: the order is quoted, approved, held and executed right now."""
    t, r = _fuel_target(user, agent_type, agent_ref)
    return await fuel.refuel(t, r, body.ait, user.id)


# ── payments ────────────────────────────────────────────────────────────
class TopupIn(BaseModel):
    usd: str | float
    method: Literal["ecocash"] = "ecocash"
    msisdn: str | None = None


@router.post("/payments/topup")
async def payments_topup(body: TopupIn, user: User = Depends(current_user)):
    try:
        usd = Decimal(str(body.usd))
    except InvalidOperation:
        raise api_error(422, "bad_amount", "usd must be a number") from None
    return await payments_flow.start_topup(user.id, usd, body.method, body.msisdn or user.phone)


@router.get("/payments/invoices/{invoice_id}")
async def payments_invoice(invoice_id: str, user: User = Depends(current_user)):
    from app.db.models import Invoice

    async with session_scope() as s:
        inv = await s.get(Invoice, invoice_id)
    if inv is None or (inv.user_id != user.id and user.role != "admin"):
        raise api_error(404, "not_found", "No such invoice")
    inv = await payments_flow.refresh_invoice(invoice_id)
    return payments_flow._view(inv)


# ── onboarding ──────────────────────────────────────────────────────────
class OnboardIn(BaseModel):
    phone: str = Field(min_length=6, max_length=32)
    name: str = Field(default="", max_length=80)


@router.post("/onboard")
async def onboard(body: OnboardIn, user: User = Depends(current_user)):
    return await payments_flow.onboard(user.id, body.phone, body.name)


@router.post("/onboard/resend")
async def onboard_resend(user: User = Depends(current_user)):
    return await payments_flow.resend(user.id)


# ── treasury (admin) ────────────────────────────────────────────────────
@router.get("/admin/treasury")
async def admin_treasury(_: User = Depends(current_admin)):
    return await treasury.snapshot(force_live=True, audit_rows=20)


class TreasuryIn(BaseModel):
    caimex_balance_usd: str | float
    reserved_usd: str | float | None = None


@router.put("/admin/treasury")
async def admin_treasury_put(body: TreasuryIn, _: User = Depends(current_admin)):
    if treasury.is_live():
        raise api_error(409, "live_mode", "In live mode the balance comes from Caimex")
    try:
        bal = Decimal(str(body.caimex_balance_usd))
        res = Decimal(str(body.reserved_usd)) if body.reserved_usd is not None else None
    except InvalidOperation:
        raise api_error(422, "bad_amount", "amounts must be numbers") from None
    await treasury.set_mock_balance(bal, res)
    return await treasury.snapshot(audit_rows=20)
