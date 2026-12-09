"""Admin + demo controls (PLAN-INFRA §8). Owned by PLATFORM. All endpoints need role=admin.

    POST /admin/demo/reset   restore the rehearsal state in one tap
    POST /admin/demo/chaos   {"spec": "provisioning.purchase:402"} arm a mock failure for the next call
    GET  /admin/metrics      row counts + last 20 Caimex audit rows

Other modules can extend the reset (e.g. RAIL re-fuelling the agents):
    from app.admin import RESET_HOOKS; RESET_HOOKS.append(my_async_fn)   # called after the ledger is rebuilt
"""
from __future__ import annotations

import logging
from typing import Awaitable, Callable

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_admin
from app.config import settings
from app.db.models import AgentKey, CaimexAudit, User
from app.db.session import Base, get_db, session_scope
from app.errors import api_error

log = logging.getLogger("admin")
router = APIRouter(prefix="/admin", tags=["admin"])

RESET_HOOKS: list[Callable[[], Awaitable[None]]] = []

# Tables wiped by the demo reset. Users, shops, products, devices, treasury and caimex_audit stay.
# Names (not classes) so a table another team adds later can be listed here without an import.
RESET_TABLES = [
    "events", "messages", "conversations", "negotiation_moves", "negotiations", "escrows", "approvals",
    "order_events", "orders", "bookings", "exchange_orders", "invoices", "outbox", "memories",
    "ledger", "balances",
]
METRIC_TABLES = {"users": "users", "messages": "messages", "negotiations": "negotiations", "orders": "orders",
                 "ledger_entries": "ledger", "events": "events", "blobs": "blobs"}


def _tables(names: list[str]):
    """Known tables among `names`, children before parents (safe delete order on Postgres)."""
    wanted = set(names)
    return [t for t in reversed(Base.metadata.sorted_tables) if t.name in wanted]


@router.post("/demo/reset")
async def demo_reset(_: User = Depends(current_admin)):
    from app.db import models  # noqa: F401  (make sure every table is registered)
    from app.money.ledger import ledger_tx
    from app.money.wallet import grant_welcome

    deleted: dict[str, int] = {}
    async with ledger_tx() as s:  # holds the ledger lock: no transfer can interleave with the wipe
        for t in _tables(RESET_TABLES):
            deleted[t.name] = (await s.execute(delete(t))).rowcount or 0
        await s.execute(update(AgentKey).values(spent_usd="0.000000", last_checked_at=None))
    async with session_scope() as s:
        customers = list((await s.execute(select(User.id).where(User.role == "customer"))).scalars().all())
    for uid in customers:
        await grant_welcome(uid)
    _clear_chaos()
    hooks_failed = []
    for fn in RESET_HOOKS:
        try:
            await fn()
        except Exception:
            log.exception("reset hook %s failed", getattr(fn, "__name__", fn))
            hooks_failed.append(getattr(fn, "__name__", str(fn)))
    log.info("demo reset: deleted=%s regranted=%d", deleted, len(customers))
    return {"ok": True, "deleted": deleted, "customers_regranted": len(customers), "welcome_ait": settings.welcome_ait,
            "hooks_failed": hooks_failed}


class ChaosIn(BaseModel):
    spec: str = ""  # e.g. "provisioning.purchase:402"; "" disarms


def _caimex_base():
    try:
        from app.services.caimex import base

        return base
    except Exception:  # RAIL's gateway not importable
        return None


def _clear_chaos() -> None:
    base = _caimex_base()
    if base is not None and hasattr(base, "clear_chaos"):
        base.clear_chaos()
    settings.mock_fail = ""


@router.post("/demo/chaos")
async def demo_chaos(body: ChaosIn, _: User = Depends(current_admin)):
    """Arm mock failures, e.g. "provisioning.purchase:402" (comma-separate several). "" disarms everything."""
    spec = body.spec.strip()
    if not spec:
        _clear_chaos()
        return {"ok": True, "armed": {}, "cleared": True}
    base = _caimex_base()
    arm = getattr(base, "arm_chaos", None) if base is not None else None
    if arm is None:
        settings.mock_fail = spec  # fallback: the MOCK_FAIL knob
        return {"ok": True, "armed": spec, "via": "settings.mock_fail"}
    try:
        armed = arm(spec)
    except ValueError as e:
        raise api_error(400, "bad_spec", str(e))
    return {"ok": True, "armed": armed, "via": "arm_chaos"}


@router.get("/metrics")
async def metrics(_: User = Depends(current_admin), db: AsyncSession = Depends(get_db)):
    from app.db import models  # noqa: F401

    by_name = {t.name: t for t in Base.metadata.sorted_tables}
    counts = {}
    for label, name in METRIC_TABLES.items():
        t = by_name.get(name)
        counts[label] = (await db.execute(select(func.count()).select_from(t))).scalar_one() if t is not None else None
    rows = (await db.execute(select(CaimexAudit).order_by(CaimexAudit.id.desc()).limit(20))).scalars().all()
    audit = [{"id": r.id, "ts": r.ts.isoformat(), "module": r.module, "method": r.method, "path": r.path,
              "status": r.status, "reference": r.reference, "latency_ms": r.latency_ms, "mode": r.mode} for r in rows]
    return {"counts": counts, "caimex_audit": audit,
            "modes": {"exchange": settings.exchange_mode, "agent_keys": settings.agent_keys_mode,
                      "payments": settings.payments_provider, "mock_fail": settings.mock_fail}}
