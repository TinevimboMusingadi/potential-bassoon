"""Exchange: AIT exits into real Caimex value (PLAN-INFRA §3.2 Rail 3). Owner: RAIL.

on_approval(ref_id, decision, user_id) is called by POST /approvals/exchange/{ref_id} (COMMERCE's router).
quote_preview(user_id) is the read-only data behind the concierge's `exchange_quote` tool.

State machine (ExchangeOrder.status; the id is both quote_id and order_id):

    quoted ─POST /exchange/orders─▶ approval ─approve─▶ held ─outbox─▶ purchasing ─2xx─▶ completed
       │                               │  └reject▶ rejected               └─402/409/422/timeout×5─▶ failed ─▶ refunded
       └─(10 min)▶ expired ◀───────────┘

("purchasing" is PLAN-INFRA's EXECUTING; the contract's events.md word is kept.)

Ledger:
    approve   EXCHANGE_HOLD    account            → account:exchange_hold   ait
    complete  EXCHANGE_BURN / FUEL_BURN / CASHOUT_BURN   hold → burn:caimex  burn_ait (= usd / AIT_USD)
              EXCHANGE_SPREAD  hold → platform:revenue                       ait − burn_ait
    fail      EXCHANGE_REFUND  hold → account                                ait

Kinds: plan (provisioning purchase, reference = order id), credit (payments transfer to the owner's org-member id,
reference = order id), fuel (PATCH key budget_limit += usd). No AI tool can reach any function that moves AIT here:
only human endpoints (/approvals/exchange, the refuel tap).
"""
from __future__ import annotations

import logging
import math
import time
from datetime import datetime, timedelta, timezone
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

from sqlalchemy import select

from app.config import settings
from app.db.models import Approval, CaimexMember, ExchangeOrder, User, now
from app.db.session import session_scope
from app.errors import api_error
from app.money import outbox, treasury
from app.money.ledger import InsufficientFunds, acct, balance, ledger_tx, transfer
from app.services.caimex.base import CaimexError
from app.services.caimex.payments import get_payments
from app.services.caimex.provisioning import get_provisioning

log = logging.getLogger("exchange")

KINDS = ("plan", "credit", "fuel")
COUNTED = ("held", "purchasing", "completed", "failed")  # statuses that use up a daily exit
BURN_TYPE = {"plan": "EXCHANGE_BURN", "fuel": "FUEL_BURN", "credit": "CASHOUT_BURN"}
MIN_AIT = 10
PLANS_TTL_S = 300.0

_plans_cache: dict = {"t": 0.0, "mode": None, "plans": None}
caimex_creds_sent: dict[str, bool] = {}  # user_id -> did the Caimex SMS go out (last provisioning answer)


# ── pricing ─────────────────────────────────────────────────────────────
def _ait_usd() -> Decimal:
    return Decimal(str(settings.ait_usd))


def _spread() -> Decimal:
    return Decimal(str(settings.exchange_spread))


def plan_ait_cost(price_usd) -> int:
    """ait = ceil(price_usd / AIT_USD × (1 + spread))."""
    return math.ceil(Decimal(str(price_usd)) / _ait_usd() * (1 + _spread()))


def net_usd(ait: int) -> Decimal:
    """usd = ait × AIT_USD × (1 − spread), rounded down to the cent."""
    return (Decimal(ait) * _ait_usd() * (1 - _spread())).quantize(Decimal("0.01"), rounding=ROUND_DOWN)


def burn_ait(order_usd: str, ait: int) -> int:
    burn = int((Decimal(order_usd) / _ait_usd()).to_integral_value(rounding=ROUND_HALF_UP))
    return max(0, min(burn, ait))


async def list_plans() -> list[dict]:
    """Caimex plans (cached 5 min) with our AIT price."""
    mode = settings.exchange_mode
    if _plans_cache["plans"] is None or _plans_cache["mode"] != mode or time.monotonic() - _plans_cache["t"] > PLANS_TTL_S:
        raw = await get_provisioning().list_plans()
        _plans_cache.update(t=time.monotonic(), mode=mode, plans=raw)
    out = []
    for p in _plans_cache["plans"]:
        price = f"{Decimal(str(p['price_usd'])):.2f}"
        out.append({"slug": p.get("slug") or p.get("id"), "name": p.get("name", p.get("slug")), "price_usd": price,
                    "period": p.get("period"), "is_package": bool(p.get("is_package")), "ait_cost": plan_ait_cost(price)})
    return out


async def _plan(slug: str) -> dict | None:
    return next((p for p in await list_plans() if p["slug"] == slug), None)


def _aware(dt: datetime | None) -> datetime | None:
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _iso(dt: datetime | None) -> str | None:
    dt = _aware(dt)
    return dt.isoformat().replace("+00:00", "Z") if dt else None


# ── who pays ────────────────────────────────────────────────────────────
def account_for(user: User) -> tuple[str, str | None]:
    """Owners exit from their shop's earnings; everyone else from their own wallet."""
    if user.role == "owner" and user.shop_id:
        return acct.shop(user.shop_id), user.shop_id
    return acct.wallet(user.id), None


def fuel_agent_type(order: ExchangeOrder) -> str:
    return "sales" if order.account.startswith("shop:") else "customer"


async def _load_user(user_id: str) -> User:
    async with session_scope() as s:
        u = await s.get(User, user_id)
    if u is None:
        raise api_error(404, "not_found", "No such user")
    return u


# ── views + events ──────────────────────────────────────────────────────
async def _plan_view(order: ExchangeOrder) -> dict | None:
    if order.kind != "plan" or not order.plan_slug:
        return None
    p = None
    try:
        p = await _plan(order.plan_slug)
    except CaimexError:
        pass
    return {"slug": order.plan_slug, "name": p["name"] if p else order.plan_slug, "price_usd": order.usd}


async def view(order: ExchangeOrder) -> dict:
    return {"order_id": order.id, "quote_id": order.id, "kind": order.kind, "status": order.status,
            "plan": await _plan_view(order), "ait_cost": order.ait, "usd": order.usd, "agent_ref": order.agent_ref,
            "account": "shop" if order.shop_id else "wallet", "caimex_ref": order.caimex_ref, "error": order.error,
            "expires_at": _iso(order.expires_at), "created_at": _iso(order.created_at)}


async def _get(order_id: str) -> ExchangeOrder:
    async with session_scope() as s:
        o = await s.get(ExchangeOrder, order_id)
    if o is None:
        raise api_error(404, "not_found", "No such exchange order")
    return o


async def _publish_status(order: ExchangeOrder) -> None:
    from app.ws.hub import publish_shop, publish_user

    data = {"order_id": order.id, "kind": order.kind, "plan": await _plan_view(order), "ait_cost": order.ait,
            "usd": order.usd, "status": order.status}
    if order.agent_ref:
        data["agent_ref"] = order.agent_ref
    if order.error:
        data["error"] = order.error
    if order.user_id:
        await publish_user(order.user_id, "exchange.status", data)
    if order.shop_id:
        await publish_shop(order.shop_id, "exchange.status", data)


async def _publish_balance(order: ExchangeOrder) -> None:
    from app.money.wallet import emit_wallet
    from app.ws.hub import publish_shop

    if order.shop_id:
        async with session_scope() as s:
            data = {"balance": await balance(s, order.account), "held": await balance(s, acct.exchange_hold(order.account))}
        await publish_shop(order.shop_id, "wallet.updated", data)
    elif order.user_id:
        await emit_wallet(order.user_id)


# ── limits ──────────────────────────────────────────────────────────────
async def _check_limits(user_id: str, usd: Decimal, exclude: str | None = None) -> None:
    day0 = now().replace(hour=0, minute=0, second=0, microsecond=0)
    async with session_scope() as s:
        q = select(ExchangeOrder).where(ExchangeOrder.status.in_(COUNTED), ExchangeOrder.created_at >= day0)
        if exclude:
            q = q.where(ExchangeOrder.id != exclude)
        rows = (await s.execute(q)).scalars().all()
    mine = [r for r in rows if r.user_id == user_id]
    if len(mine) >= settings.exit_daily_count:
        raise api_error(429, "exit_limit", f"At most {settings.exit_daily_count} exchanges a day")
    if sum(Decimal(r.usd) for r in mine) + usd > Decimal(str(settings.exit_daily_usd)):
        raise api_error(429, "exit_limit", f"At most ${settings.exit_daily_usd:.2f} of exchanges a day")
    if sum(Decimal(r.usd) for r in rows) + usd > Decimal(str(settings.exit_global_daily_usd)):
        raise api_error(503, "exchange_paused", "Exchange paused: today's global limit is reached")


async def _check_treasury(usd: Decimal) -> None:
    ok, why = await treasury.can_exit(usd)
    if not ok:
        raise api_error(503, "exchange_paused", why or "Exchange paused")


# ── quote → order → approval ────────────────────────────────────────────
async def create_quote(user_id: str, kind: str, *, plan: str | None = None, ait: int | None = None,
                       agent_ref: str | None = None, agent_type: str | None = None, email: str | None = None) -> dict:
    if kind not in KINDS:
        raise api_error(422, "bad_kind", "kind must be plan, credit or fuel")
    user = await _load_user(user_id)
    account, shop_id = account_for(user)
    plan_slug = ref = None
    if kind == "plan":
        p = await _plan(plan or "")
        if p is None:
            raise api_error(422, "unknown_plan", "Unknown plan")
        if user.caimex_status == "exists_elsewhere":
            raise api_error(409, "account_exists", "Your number already has its own Caimex account: manage your plan on caimex.ai")
        ait_cost, usd, plan_slug = p["ait_cost"], Decimal(p["price_usd"]), p["slug"]
    else:
        if not isinstance(ait, int) or ait < MIN_AIT:
            raise api_error(422, "bad_amount", f"ait must be an integer ≥ {MIN_AIT}")
        ait_cost, usd = ait, net_usd(ait)
        if kind == "credit":
            if user.role != "owner":
                raise api_error(403, "forbidden", "Cash-out to Caimex credit is for shop owners (org members)")
            if email:
                async with session_scope() as s:
                    u = await s.get(User, user.id)
                    u.email = email.strip().lower()
            elif not user.email:
                raise api_error(400, "email_required", "Add the email of your Caimex account first")
        else:  # fuel
            agent_type = agent_type or ("sales" if shop_id else "customer")
            ref = agent_ref or (shop_id if agent_type == "sales" else user.id)
            _check_fuel_permission(user, agent_type, ref)
            if (agent_type == "sales") != bool(shop_id):
                raise api_error(403, "forbidden", "Refuel your own agent: owners the shop's agent, customers their concierge")
    await _check_treasury(usd)
    async with session_scope() as s:
        o = ExchangeOrder(kind=kind, user_id=user.id, shop_id=shop_id, account=account, ait=ait_cost, usd=f"{usd:.2f}",
                          plan_slug=plan_slug, agent_ref=ref, status="quoted",
                          expires_at=now() + timedelta(seconds=settings.exchange_quote_ttl_s))
        s.add(o)
        await s.flush()
    out = await view(o)
    out["price_usd"] = f"{usd:.2f}" if kind == "plan" else None
    return out


def _check_fuel_permission(user: User, agent_type: str, agent_ref: str) -> None:
    if user.role == "admin":
        return
    if agent_type == "sales" and user.role == "owner" and user.shop_id == agent_ref:
        return
    if agent_type == "customer" and user.id == agent_ref:
        return
    raise api_error(403, "forbidden", "You can only fuel your own agent")


def _summary(o: ExchangeOrder, plan_name: str | None) -> str:
    if o.kind == "plan":
        return f"Exchange {o.ait} AIT for a Caimex {plan_name or o.plan_slug} plan (${o.usd})"
    if o.kind == "credit":
        return f"Cash out {o.ait} AIT as ${o.usd} of Caimex credit"
    return f"Refuel {o.agent_ref} with {o.ait} AIT (+${o.usd} of AI budget)"


async def place_order(user_id: str, quote_id: str, *, request_approval: bool = True) -> dict:
    """Turn a quote into an order awaiting human approval. Publishes approval.requested; NO money moves here."""
    o = await _get(quote_id)
    if o.user_id != user_id:
        raise api_error(404, "not_found", "No such quote")
    if o.status != "quoted":
        return await view(o)  # idempotent
    if _aware(o.expires_at) < now():
        await _set_status(o.id, "expired")
        raise api_error(410, "quote_expired", "This quote has expired; ask for a new one")
    await _check_limits(user_id, Decimal(o.usd))
    plan = await _plan_view(o)
    summary = _summary(o, plan["name"] if plan else None)
    async with session_scope() as s:
        row = await s.get(ExchangeOrder, o.id)
        row.status = "approval"
        if request_approval:
            s.add(Approval(user_id=user_id, kind="exchange", ref_id=o.id, amount=o.ait, summary=summary[:300]))
    o = await _get(o.id)
    if request_approval:
        from app.ws.hub import publish_user

        await publish_user(user_id, "approval.requested", {"kind": "exchange", "ref_id": o.id, "amount": o.ait,
                                                            "summary": summary})
    await _publish_status(o)
    out = await view(o)
    out["approval"] = "pending"
    return out


async def _set_status(order_id: str, status: str, error: str | None = None) -> ExchangeOrder:
    async with session_scope() as s:
        o = await s.get(ExchangeOrder, order_id)
        o.status = status
        if error is not None:
            o.error = error[:300]
    return await _get(order_id)


async def _mark_approval(order_id: str, status: str) -> None:
    async with session_scope() as s:
        rows = (await s.execute(select(Approval).where(Approval.kind == "exchange", Approval.ref_id == order_id,
                                                       Approval.status == "pending"))).scalars().all()
        for a in rows:
            a.status = status


async def _approve(order_id: str, user_id: str) -> tuple[ExchangeOrder, int | None]:
    o = await _get(order_id)
    if o.user_id != user_id:
        raise api_error(404, "not_found", "No such exchange order")
    if o.status not in ("quoted", "approval"):
        return o, None  # already approved / finished: idempotent
    if _aware(o.expires_at) < now():
        await _set_status(o.id, "expired")
        await _mark_approval(o.id, "expired")
        raise api_error(410, "quote_expired", "This quote has expired; ask for a new one")
    await _check_limits(user_id, Decimal(o.usd), exclude=o.id)
    await _check_treasury(Decimal(o.usd))
    job_id = None
    try:
        async with ledger_tx() as s:
            row = await s.get(ExchangeOrder, o.id)
            if row.status not in ("quoted", "approval"):
                return row, None
            await transfer(s, "EXCHANGE_HOLD", row.account, acct.exchange_hold(row.account), row.ait,
                           memo=f"Exchange hold ({row.kind})", ref=row.id)
            row.status = "held"
            job = await outbox.enqueue(s, "exchange", {"order_id": row.id}, reference=row.id)
            job_id = job.id
    except InsufficientFunds:
        raise api_error(402, "insufficient_funds", "Not enough AIT for this exchange") from None
    await _mark_approval(o.id, "approved")
    o = await _get(o.id)
    await _publish_status(o)
    await _publish_balance(o)
    return o, job_id


async def on_approval(ref_id: str, decision: str, user_id: str) -> dict:
    """Human decision on an exchange order (tap or the voice word "approve"). Approve = HOLD + queue the Caimex call."""
    if decision not in ("approve", "reject"):
        raise api_error(422, "bad_decision", "decision must be approve or reject")
    if decision == "reject":
        o = await _get(ref_id)
        if o.user_id != user_id:
            raise api_error(404, "not_found", "No such exchange order")
        if o.status in ("quoted", "approval"):
            o = await _set_status(o.id, "rejected")
            await _mark_approval(o.id, "rejected")
            await _publish_status(o)
        return {"ok": True, "order_id": o.id, "status": o.status}
    o, _ = await _approve(ref_id, user_id)
    return {"ok": True, "order_id": o.id, "status": o.status}


# ── execution (outbox) ──────────────────────────────────────────────────
async def _member_id(user: User) -> str:
    async with session_scope() as s:
        m = await s.get(CaimexMember, user.id)
        if m is not None and m.email == (user.email or "").lower():
            return m.member_id
    if not user.email:
        raise outbox.PermanentError("email_required")
    r = await get_payments().lookup_member(user.email)
    async with session_scope() as s:
        m = await s.get(CaimexMember, user.id)
        if m is None:
            s.add(CaimexMember(user_id=user.id, email=user.email.lower(), member_id=r["user_id"]))
        else:
            m.email, m.member_id = user.email.lower(), r["user_id"]
    return r["user_id"]


async def ensure_caimex_user(user_id: str) -> str:
    """Create the customer's Caimex account by phone (idempotent: same number -> same user_id). Publishes caimex.account."""
    from app.ws.hub import publish_user

    user = await _load_user(user_id)
    if user.caimex_user_id:
        return user.caimex_user_id
    if user.caimex_status == "exists_elsewhere":
        raise outbox.PermanentError("account_exists")
    try:
        r = await get_provisioning().create_user(user.phone)
    except CaimexError as e:
        if e.status == 409:
            async with session_scope() as s:
                (await s.get(User, user_id)).caimex_status = "exists_elsewhere"
            await publish_user(user_id, "caimex.account", {"status": "exists_elsewhere", "credentials_sent": False})
        raise
    status = "created" if r.get("created", True) else "pending_sign_in"
    async with session_scope() as s:
        u = await s.get(User, user_id)
        u.caimex_user_id, u.caimex_status = str(r["user_id"]), status
    caimex_creds_sent[user_id] = bool(r.get("credentials_sent"))
    await publish_user(user_id, "caimex.account", {"status": status, "credentials_sent": bool(r.get("credentials_sent"))})
    return str(r["user_id"])


async def _execute(payload: dict, job_id: int) -> None:
    from app.money import fuel

    o = await _get(payload["order_id"])
    if o.status in ("completed", "refunded", "failed", "rejected", "expired"):
        return
    if o.status == "held":
        o = await _set_status(o.id, "purchasing")
        await _publish_status(o)
    charged, caimex_ref = Decimal(o.usd), None
    if o.kind == "plan":
        cu = await ensure_caimex_user(o.user_id)
        r = await get_provisioning().purchase(cu, o.plan_slug, reference=o.id)
        charged = Decimal(str(r.get("charged_usd") or o.usd)) if r.get("new", True) else Decimal(o.usd)
        caimex_ref = r.get("purchase_id")
    elif o.kind == "credit":
        user = await _load_user(o.user_id)
        mid = await _member_id(user)
        r = await get_payments().transfer(mid, o.usd, reference=o.id)
        caimex_ref = r.get("transfer_id")
    else:
        if o.caimex_ref != "fuel:applied":  # never raise the same budget twice on a retry
            await fuel.apply_fuel(fuel_agent_type(o), o.agent_ref, Decimal(o.usd))
            async with session_scope() as s:
                (await s.get(ExchangeOrder, o.id)).caimex_ref = "fuel:applied"
        caimex_ref = f"fuel:{o.agent_ref}"
    await _complete(o.id, caimex_ref, charged)


async def _complete(order_id: str, caimex_ref: str | None, charged: Decimal) -> None:
    async with ledger_tx() as s:
        o = await s.get(ExchangeOrder, order_id)
        if o.status not in ("held", "purchasing"):
            return
        hold = acct.exchange_hold(o.account)
        burn = burn_ait(o.usd, o.ait)
        if burn:
            await transfer(s, BURN_TYPE[o.kind], hold, acct.BURN, burn, memo=f"{o.kind} exit ${o.usd}", ref=o.id,
                           caimex_ref=caimex_ref)
        if o.ait - burn:
            await transfer(s, "EXCHANGE_SPREAD", hold, acct.REVENUE, o.ait - burn, memo="Exchange spread", ref=o.id)
        o.status, o.caimex_ref, o.error = "completed", caimex_ref, None
    await treasury.adjust_mock_balance(-charged)
    o = await _get(order_id)
    await _publish_status(o)
    await _publish_balance(o)


async def _refund(payload: dict, error: str) -> None:
    order_id = payload["order_id"]
    async with ledger_tx() as s:
        o = await s.get(ExchangeOrder, order_id)
        if o is None or o.status not in ("held", "purchasing", "failed"):
            return
        o.status, o.error = "failed", error[:300]
    o = await _get(order_id)
    await _publish_status(o)
    async with ledger_tx() as s:
        o = await s.get(ExchangeOrder, order_id)
        if o.status != "failed":
            return
        await transfer(s, "EXCHANGE_REFUND", acct.exchange_hold(o.account), o.account, o.ait,
                       memo=f"Exchange refund ({error[:60]})", ref=o.id)
        o.status = "refunded"
    o = await _get(order_id)
    await _publish_status(o)
    await _publish_balance(o)


outbox.register("exchange", _execute, on_fail=_refund)


# ── refuel tap + concierge preview ──────────────────────────────────────
async def refuel_now(user_id: str, agent_type: str, agent_ref: str, ait: int) -> dict:
    """The refuel tap is itself the human approval: quote -> order -> approve -> run the job right now."""
    from app.money import fuel

    user = await _load_user(user_id)
    if agent_type not in fuel.AGENT_TYPES:
        raise api_error(422, "bad_agent_type", "agent_type must be sales or customer")
    _check_fuel_permission(user, agent_type, agent_ref)
    q = await create_quote(user_id, "fuel", ait=ait, agent_ref=agent_ref, agent_type=agent_type)
    await place_order(user_id, q["quote_id"], request_approval=False)
    o, job_id = await _approve(q["quote_id"], user_id)
    if job_id is not None:
        await outbox.run_job(job_id)
    o = await _get(o.id)
    out = await view(o)
    out["fuel"] = await fuel.fuel_status(agent_type, agent_ref)
    return out


async def quote_preview(user_id: str, plan: str | None = None) -> dict:
    """Read-only (the concierge's exchange_quote tool). Moves nothing, creates nothing.
    `plan` (slug) picks a plan; default is the cheapest subscription plan."""
    user = await _load_user(user_id)
    account, _ = account_for(user)
    async with session_scope() as s:
        bal = await balance(s, account)
    try:
        plans = await list_plans()
    except CaimexError:
        plans = []
    subs = [p for p in plans if not p["is_package"]] or plans
    cheapest = min(subs, key=lambda p: Decimal(p["price_usd"])) if subs else None
    if plan:
        cheapest = next((p for p in plans if p["slug"] == plan), cheapest)
    snap = await treasury.snapshot()
    return {"balance": bal, "plan": cheapest and {k: cheapest[k] for k in ("slug", "name", "price_usd", "period")},
            "ait_cost": cheapest["ait_cost"] if cheapest else None,
            "can_afford": bool(cheapest) and bal >= cheapest["ait_cost"], "exits_paused": snap["exits_paused"],
            "caimex_status": user.caimex_status, "plans": plans}
