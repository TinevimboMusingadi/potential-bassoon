"""Treasury: the backing invariant and the exit guard (PLAN-INFRA §3.4).

    AIT in circulation × AIT_USD ≤ caimex_org_balance − reserved_usd

    from app.money import treasury
    snap = await treasury.snapshot()            # {caimex_balance_usd, reserved_usd, circulating_ait, backing_ok, exits_paused, ...}
    ok, why = await treasury.can_exit(Decimal("5.00"))
    await treasury.adjust_mock_balance(Decimal("+10.00"))   # mock only: pay-ins land / exits leave the org wallet

Live balance: PAYMENTS_PROVIDER=caimex -> GET /api/v1/organization/balance (cached 60 s, re-read before every exit).
Otherwise the `treasury` row (admin-set via PUT /admin/treasury, moved by mock pay-ins and exits).
"""
from __future__ import annotations

import logging
import time
from decimal import Decimal

from sqlalchemy import desc, select

from app.config import settings
from app.db.models import CaimexAudit, Treasury, now
from app.db.session import session_scope
from app.money.ledger import circulating_ait
from app.services.caimex.base import CaimexError
from app.services.caimex.payments import get_payments

log = logging.getLogger("treasury")

_live_cache: dict = {"t": 0.0, "usd": None}
LIVE_TTL_S = 60.0


def is_live() -> bool:
    return settings.payments_provider == "caimex"


async def _row(s) -> Treasury:
    t = (await s.execute(select(Treasury).order_by(Treasury.id).limit(1))).scalar_one_or_none()
    if t is None:
        t = Treasury()
        s.add(t)
        await s.flush()
    return t


async def _live_balance(force: bool = False) -> Decimal | None:
    if not force and _live_cache["usd"] is not None and time.monotonic() - _live_cache["t"] < LIVE_TTL_S:
        return _live_cache["usd"]
    try:
        r = await get_payments().org_balance()
    except CaimexError as e:
        log.warning("live org balance unavailable: %s", e.public())
        return _live_cache["usd"]  # stale beats nothing; None pauses exits
    usd = Decimal(r["balance_usd"]) if r and r.get("balance_usd") is not None else None
    _live_cache.update(t=time.monotonic(), usd=usd)
    if usd is not None:
        async with session_scope() as s:
            row = await _row(s)
            row.caimex_balance_usd, row.checked_at = f"{usd:.2f}", now()
    return usd


async def snapshot(*, force_live: bool = False, audit_rows: int = 0) -> dict:
    live_usd = await _live_balance(force_live) if is_live() else None
    async with session_scope() as s:
        row = await _row(s)
        balance = live_usd if live_usd is not None else Decimal(row.caimex_balance_usd)
        if is_live() and live_usd is None:
            balance = Decimal("0")  # live but unreadable: treat as empty so exits pause
        reserved = Decimal(row.reserved_usd)
        circ = await circulating_ait(s)
        audit = []
        if audit_rows:
            rows = (await s.execute(select(CaimexAudit).order_by(desc(CaimexAudit.id)).limit(audit_rows))).scalars().all()
            audit = [{"ts": a.ts.isoformat(), "module": a.module, "method": a.method, "path": a.path, "status": a.status,
                      "reference": a.reference, "latency_ms": a.latency_ms, "mode": a.mode} for a in rows]
    available = balance - reserved
    circ_usd = (Decimal(circ) * Decimal(str(settings.ait_usd))).quantize(Decimal("0.01"))
    watermark = Decimal(str(settings.treasury_low_watermark_usd))
    out = {"caimex_balance_usd": f"{balance:.2f}", "reserved_usd": f"{reserved:.2f}", "available_usd": f"{available:.2f}",
           "circulating_ait": circ, "circulating_usd": f"{circ_usd:.2f}", "backing_ok": circ_usd <= available,
           "low_watermark_usd": f"{watermark:.2f}", "exits_paused": available < watermark,
           "source": "caimex" if is_live() else "admin", "mode": "live" if is_live() else "mock"}
    if audit_rows:
        out["recent_caimex_audit"] = audit
    return out


async def can_exit(usd: Decimal) -> tuple[bool, str | None]:
    """Exits stop before the org wallet would drop under the watermark, so customers never see a raw 402."""
    snap = await snapshot(force_live=True)
    available = Decimal(snap["available_usd"])
    if snap["exits_paused"]:
        return False, "Exchange paused: the treasury is below its safety line"
    if available - usd < Decimal(snap["low_watermark_usd"]):
        return False, "Exchange paused: this exit would take the treasury below its safety line"
    return True, None


async def adjust_mock_balance(delta_usd: Decimal) -> None:
    """Mock/admin mode only: money landed in (pay-in) or left (exit) the org wallet. Live mode reads the real balance."""
    if is_live():
        _live_cache["t"] = 0.0  # re-read next time
        return
    async with session_scope() as s:
        row = await _row(s)
        row.caimex_balance_usd = f"{Decimal(row.caimex_balance_usd) + delta_usd:.2f}"
        row.checked_at = now()


async def set_mock_balance(usd: Decimal, reserved: Decimal | None = None) -> None:
    async with session_scope() as s:
        row = await _row(s)
        row.caimex_balance_usd = f"{usd:.2f}"
        if reserved is not None:
            row.reserved_usd = f"{reserved:.2f}"
        row.checked_at = now()


async def check_backing(context: str) -> bool:
    """Log (don't block) when the invariant breaks: promo AIT is a marketing expense the admin must cover."""
    snap = await snapshot()
    if not snap["backing_ok"]:
        log.warning("backing invariant broken after %s: circulating $%s > available $%s", context,
                    snap["circulating_usd"], snap["available_usd"])
    return snap["backing_ok"]
