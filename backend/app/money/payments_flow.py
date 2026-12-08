"""Pay-in (PLAN-INFRA §3.2 Rail 1) and phone onboarding (PLAN §11.3 A). Owner: RAIL.

    inv = await start_topup(user_id, Decimal("5.00"), "ecocash", "+263771234567")   # Invoice + provider top-up
    inv = await refresh_invoice(inv_id)        # polls the provider; on completed: MINT treasury:backing -> wallet, once
    res = await onboard(user_id, phone, name)  # queues + tries the caimex_user job (POST /provisioning/users)

Providers (PAYMENTS_PROVIDER):
- mock (default): "approve on your phone", completes after MOCK_TOPUP_DELAY_S (3 s). msisdn ending 0402 = declined.
- caimex: POST /api/v1/organization/top-ups for org MEMBERS only (found by email, cached in caimex_members);
  others get 400 member_required. Polling is what completes EcoCash, so GET /payments/invoices/{id} polls,
  and an outbox job ("topup_poll") polls in the background too.
"""
from __future__ import annotations

import logging
from datetime import timedelta
from decimal import ROUND_DOWN, Decimal

from app.config import settings
from app.db.models import CaimexMember, Invoice, User, now
from app.db.session import session_scope
from app.errors import api_error
from app.money import outbox, treasury
from app.money.ledger import acct, ledger_tx, transfer
from app.services.caimex.base import CaimexError
from app.services.caimex.payments import PaymentsLive, get_payments, mock_payments

log = logging.getLogger("payments")

MIN_USD, MAX_USD = Decimal("0.50"), Decimal("100.00")
POLL_FOR = timedelta(minutes=15)

_creds_sent: dict[str, bool] = {}


def _provider(name: str):
    return PaymentsLive() if name == "caimex" else mock_payments()


def caimex_http_error(e: CaimexError, what: str):
    if e.status in (0, 429) or e.status >= 500:
        return api_error(502, "caimex_unavailable", f"{what}: Caimex is unavailable right now, try again")
    return api_error(e.status if 400 <= e.status < 500 else 502, e.code, f"{what}: {e.message}")


async def _member_id_for(user: User) -> str | None:
    async with session_scope() as s:
        m = await s.get(CaimexMember, user.id)
        if m is not None:
            return m.member_id
    if not user.email:
        return None
    try:
        r = await get_payments().lookup_member(user.email)
    except CaimexError as e:
        if e.status == 404:
            return None
        raise caimex_http_error(e, "member lookup") from e
    async with session_scope() as s:
        s.add(CaimexMember(user_id=user.id, email=user.email.lower(), member_id=r["user_id"]))
    return r["user_id"]


def _view(inv: Invoice, extra: dict | None = None) -> dict:
    out = {"invoice_id": inv.id, "status": inv.status, "usd": inv.usd, "ait": inv.ait, "provider": inv.provider,
           "created_at": inv.created_at.isoformat()}
    out.update(extra or {})
    return out


async def start_topup(user_id: str, usd: Decimal, method: str, msisdn: str | None) -> dict:
    usd = usd.quantize(Decimal("0.01"), rounding=ROUND_DOWN)
    if not (MIN_USD <= usd <= MAX_USD):
        raise api_error(422, "bad_amount", f"Top up between ${MIN_USD} and ${MAX_USD}")
    if method != "ecocash":
        raise api_error(422, "bad_method", "Only ecocash for now")
    if not msisdn:
        raise api_error(422, "msisdn_required", "Send the EcoCash number")
    async with session_scope() as s:
        user = await s.get(User, user_id)
    provider = settings.payments_provider
    if provider == "caimex":
        member = await _member_id_for(user)
        if member is None:
            raise api_error(400, "member_required", "Caimex top-ups need a Caimex org member (by email)")
        for_user = member
    elif provider == "mock":
        for_user = user.id
    else:
        raise api_error(501, "not_implemented", f"payments provider {provider} isn't built yet")
    try:
        r = await _provider(provider).start_top_up(for_user, usd, method, phone_number=msisdn)
    except CaimexError as e:
        raise caimex_http_error(e, "top-up") from e
    ait = int((usd / Decimal(str(settings.ait_usd))).to_integral_value(rounding=ROUND_DOWN))
    async with session_scope() as s:
        inv = Invoice(user_id=user.id, provider=provider, provider_ref=r["reference"], usd=f"{usd:.2f}", ait=ait,
                      status="pending")
        s.add(inv)
        await s.flush()
        await outbox.enqueue(s, "topup_poll", {"invoice_id": inv.id}, reference=inv.id)
    return _view(inv, {"checkout_url": r.get("checkout_url"),
                       "message": r.get("message") or "Approve the payment on your phone"})


async def refresh_invoice(invoice_id: str) -> Invoice:
    """Poll the provider once. On `completed` mint exactly once (the invoice row is re-checked inside the ledger lock)."""
    async with session_scope() as s:
        inv = await s.get(Invoice, invoice_id)
    if inv is None:
        raise api_error(404, "not_found", "No such invoice")
    if inv.status != "pending":
        return inv
    try:
        r = await _provider(inv.provider).get_top_up(inv.provider_ref)
    except CaimexError as e:
        log.info("top-up %s poll failed: %s", inv.provider_ref, e.public())
        return inv
    status = r.get("status")
    if status == "completed":
        await _mint(inv.id, r)
    elif status in ("failed", "cancelled", "canceled", "expired"):
        async with session_scope() as s:
            row = await s.get(Invoice, inv.id)
            if row.status == "pending":
                row.status = "failed"
    async with session_scope() as s:
        return await s.get(Invoice, inv.id)


async def _mint(invoice_id: str, provider_row: dict) -> None:
    from app.money.wallet import emit_wallet
    from app.ws.hub import publish_user

    async with ledger_tx() as s:
        inv = await s.get(Invoice, invoice_id)
        if inv.status != "pending":
            return
        usd = Decimal(inv.usd)
        paid = provider_row.get("amount_usd")
        if paid is not None and Decimal(str(paid)) < usd:  # mint only what actually landed
            usd = Decimal(str(paid))
            inv.ait = int((usd / Decimal(str(settings.ait_usd))).to_integral_value(rounding=ROUND_DOWN))
        await transfer(s, "MINT", acct.BACKING, acct.wallet(inv.user_id), inv.ait, memo=f"EcoCash top-up ${usd:.2f}",
                       ref=inv.id, caimex_ref=inv.provider_ref)
        inv.status = "paid"
        user_id, ait = inv.user_id, inv.ait
    await treasury.adjust_mock_balance(usd)
    await publish_user(user_id, "payment.paid", {"invoice_id": invoice_id, "usd": f"{usd:.2f}", "ait": ait})
    await emit_wallet(user_id)
    await treasury.check_backing("mint")


async def _poll_job(payload: dict, job_id: int) -> None:
    inv = await refresh_invoice(payload["invoice_id"])
    if inv.status != "pending":
        return
    created = inv.created_at if inv.created_at.tzinfo else inv.created_at.replace(tzinfo=now().tzinfo)
    if now() - created > POLL_FOR:
        raise outbox.PermanentError("top-up never completed")
    raise outbox.RetryLater(2.0, "top-up still pending")


async def _poll_failed(payload: dict, error: str) -> None:
    async with session_scope() as s:
        inv = await s.get(Invoice, payload["invoice_id"])
        if inv is not None and inv.status == "pending":
            inv.status = "failed"


outbox.register("topup_poll", _poll_job, on_fail=_poll_failed)


# ── onboarding (phone-first Caimex account) ─────────────────────────────
async def _caimex_user_job(payload: dict, job_id: int) -> None:
    from app.money.exchange import ensure_caimex_user

    await ensure_caimex_user(payload["user_id"])


outbox.register("caimex_user", _caimex_user_job)


async def onboard(user_id: str, phone: str, name: str) -> dict:
    from sqlalchemy import select

    from app.auth import public_user

    phone = phone.strip()
    async with session_scope() as s:
        user = await s.get(User, user_id)
        if name:
            user.name = name.strip()[:80]
        if phone and phone != user.phone:
            taken = (await s.execute(select(User).where(User.phone == phone))).scalar_one_or_none()
            if taken is not None:
                raise api_error(409, "phone_taken", "That number belongs to another account")
            user.phone = phone
        has_account = bool(user.caimex_user_id) or user.caimex_status == "exists_elsewhere"
        job_id = None
        if not has_account:
            job = await outbox.enqueue(s, "caimex_user", {"user_id": user.id}, reference=f"caimex_user:{user.id}")
            job_id = job.id
    if job_id is not None:
        await outbox.run_job(job_id)  # try now; 503 (SMS down) stays queued and retries with backoff
    async with session_scope() as s:
        user = await s.get(User, user_id)
    status = user.caimex_status if user.caimex_status != "none" else "queued"
    return {"user": public_user(user), "caimex": {"status": status, "credentials_sent": _creds_from_status(user)}}


def _creds_from_status(user: User) -> bool | None:
    if user.caimex_status in ("created", "pending_sign_in"):
        from app.money.exchange import caimex_creds_sent

        return _creds_sent.get(user.id, caimex_creds_sent.get(user.id, True))
    return None if user.caimex_status in ("none",) else False


async def resend(user_id: str) -> dict:
    from app.services.caimex.provisioning import get_provisioning

    async with session_scope() as s:
        user = await s.get(User, user_id)
    if not user.caimex_user_id:
        raise api_error(409, "no_caimex_account", "No Caimex account to resend to yet")
    try:
        r = await get_provisioning().resend_credentials(user.caimex_user_id)
    except CaimexError as e:
        raise caimex_http_error(e, "resend") from e
    _creds_sent[user.id] = bool(r.get("credentials_sent"))
    return {"credentials_sent": bool(r.get("credentials_sent"))}
