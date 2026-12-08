"""Outbox: every external money call is a job with an idempotent reference (PLAN-INFRA §2 rule 4).

    from app.money.outbox import enqueue, register, run_job, run_pending_once, outbox_loop
    register("exchange", handle_exchange, on_fail=refund_exchange)   # at import time
    async with session_scope() as s:
        job = await enqueue(s, "exchange", {"order_id": oid}, reference=oid)   # commits with your rows
    await run_job(job.id)   # optional: try now instead of waiting for the loop

Handlers: `async def handler(payload: dict, job_id: int) -> None`.
- return normally            -> job done
- raise RetryLater(seconds)  -> rescheduled, attempt NOT counted (polling, e.g. a pending top-up)
- raise PermanentError / a non-retryable CaimexError (400/402/403/404/409/422) -> failed now, on_fail runs
- any other exception        -> retried with exponential backoff (1, 2, 4, 8 s); after MAX_ATTEMPTS -> on_fail
`on_fail(payload, error_text)` must be idempotent.

The lead registers it: in app/main.py, `from app.money.outbox import outbox_loop; BACKGROUND.append(outbox_loop)`.
(It can't self-register: main imports the routers before BACKGROUND exists.)
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Awaitable, Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import OutboxJob, now
from app.db.session import session_scope
from app.services.caimex.base import CaimexError

log = logging.getLogger("outbox")

MAX_ATTEMPTS = 5
POLL_S = 1.0

Handler = Callable[[dict, int], Awaitable[None]]
FailHandler = Callable[[dict, str], Awaitable[None]]


class RetryLater(Exception):
    def __init__(self, seconds: float = 2.0, note: str = ""):
        super().__init__(note or f"retry in {seconds}s")
        self.seconds = seconds


class PermanentError(Exception):
    pass


@dataclass
class _Reg:
    handler: Handler
    on_fail: FailHandler | None


_handlers: dict[str, _Reg] = {}
_running: set[int] = set()
_run_lock = asyncio.Lock()


def register(kind: str, handler: Handler, on_fail: FailHandler | None = None) -> None:
    _handlers[kind] = _Reg(handler, on_fail)


async def enqueue(s: AsyncSession, kind: str, payload: dict, reference: str) -> OutboxJob:
    """Add a job in the caller's session (it commits with the caller's rows). Same kind+reference -> same job."""
    existing = (await s.execute(select(OutboxJob).where(OutboxJob.kind == kind, OutboxJob.reference == reference)
                                .order_by(OutboxJob.id.desc()).limit(1))).scalar_one_or_none()
    if existing is not None and existing.status in ("pending", "done"):
        return existing
    job = OutboxJob(kind=kind, payload=payload, reference=reference, status="pending", attempts=0, next_run_at=now())
    s.add(job)
    await s.flush()
    return job


def _naive(dt):
    return dt.replace(tzinfo=None) if dt is not None and dt.tzinfo is not None else dt


async def _claim(job_id: int) -> tuple[str, dict, int] | None:
    async with _run_lock:
        if job_id in _running:
            return None
        async with session_scope() as s:
            job = await s.get(OutboxJob, job_id)
            if job is None or job.status != "pending":
                return None
            kind, payload, attempts = job.kind, dict(job.payload or {}), job.attempts
        _running.add(job_id)
        return kind, payload, attempts


async def _finish(job_id: int, *, status: str, attempts: int, error: str | None = None,
                  next_run_in: float | None = None) -> None:
    async with session_scope() as s:
        job = await s.get(OutboxJob, job_id)
        job.status = status
        job.attempts = attempts
        job.last_error = error[:2000] if error else job.last_error
        if next_run_in is not None:
            job.next_run_at = now() + timedelta(seconds=next_run_in)


async def run_job(job_id: int) -> str:
    """Run one job now if it's pending and not already running. Returns its status afterwards."""
    claimed = await _claim(job_id)
    if claimed is None:
        return "skipped"
    kind, payload, attempts = claimed
    reg = _handlers.get(kind)
    try:
        if reg is None:
            raise PermanentError(f"no handler for outbox kind {kind}")
        try:
            await reg.handler(payload, job_id)
        except RetryLater as e:
            await _finish(job_id, status="pending", attempts=attempts, error=str(e), next_run_in=e.seconds)
            return "pending"
        except Exception as e:  # noqa: BLE001
            permanent = isinstance(e, PermanentError) or (isinstance(e, CaimexError) and not e.retryable)
            attempts += 1
            err = e.public() if isinstance(e, CaimexError) else f"{type(e).__name__}: {e}"
            if permanent or attempts >= MAX_ATTEMPTS:
                log.warning("outbox %s#%s failed for good: %s", kind, job_id, err)
                await _finish(job_id, status="failed", attempts=attempts, error=err)
                if reg and reg.on_fail:
                    try:
                        await reg.on_fail(payload, err)
                    except Exception:
                        log.exception("outbox on_fail for %s#%s raised", kind, job_id)
                return "failed"
            delay = 2 ** (attempts - 1)
            log.info("outbox %s#%s attempt %s failed (%s); retry in %ss", kind, job_id, attempts, err, delay)
            await _finish(job_id, status="pending", attempts=attempts, error=err, next_run_in=delay)
            return "pending"
        await _finish(job_id, status="done", attempts=attempts + 1)
        return "done"
    finally:
        _running.discard(job_id)


async def run_pending_once(*, ignore_schedule: bool = False) -> int:
    """Run every due pending job once (tests: ignore_schedule=True runs backed-off jobs too). Returns how many ran."""
    async with session_scope() as s:
        q = select(OutboxJob.id).where(OutboxJob.status == "pending")
        if not ignore_schedule:
            q = q.where(OutboxJob.next_run_at <= _naive(now()) if _is_sqlite(s) else OutboxJob.next_run_at <= now())
        ids = list((await s.execute(q.order_by(OutboxJob.id).limit(50))).scalars().all())
    n = 0
    for jid in ids:
        if await run_job(jid) != "skipped":
            n += 1
    return n


def _is_sqlite(s: AsyncSession) -> bool:
    return s.bind.dialect.name == "sqlite"


async def outbox_loop() -> None:
    """Background worker: polls every second. Register in app.main.BACKGROUND."""
    log.info("outbox loop started")
    while True:
        try:
            await run_pending_once()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("outbox loop tick failed")
        await asyncio.sleep(POLL_S)

