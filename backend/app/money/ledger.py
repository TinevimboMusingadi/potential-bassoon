"""Double-entry, hash-chained AIT ledger (PLAN-INFRA §3.1). THE only way AIT moves.

    from app.money.ledger import ledger_tx, transfer, acct
    async with ledger_tx() as s:                       # serialises writers, commits at the end
        await transfer(s, "ESCROW_LOCK", acct.wallet(uid), acct.held(uid), 320, memo="Navy suit", ref=escrow.id)
        escrow.status = "locked"                       # your business rows commit atomically with it

Every row moves `amount` AIT out of `debit` into `credit`. The sum of all balances is always 0.
hash = sha256(prev_hash + canonical_json(row)). verify() recomputes the chain and the zero-sum.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
from contextlib import asynccontextmanager
from datetime import timezone
from typing import AsyncIterator

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Balance, LedgerEntry, now
from app.db.session import SessionLocal

GENESIS = "0" * 64
_lock = asyncio.Lock()

TYPES = {
    "MINT", "PROMO", "ESCROW_LOCK", "ESCROW_RELEASE", "ESCROW_REFUND", "COMMISSION", "DELIVERY_FEE",
    "EXCHANGE_HOLD", "EXCHANGE_BURN", "EXCHANGE_REFUND", "EXCHANGE_SPREAD", "FUEL_BURN", "CASHOUT_BURN", "ADJUST",
    "AGENT_SALE",  # Agent Store: buyer wallet → developer account (app.agentstore)
}


class acct:
    """Account names. Keep every account string built through these helpers."""

    @staticmethod
    def wallet(user_id: str) -> str:
        return f"user:{user_id}:wallet"

    @staticmethod
    def held(user_id: str) -> str:
        return f"user:{user_id}:held"

    @staticmethod
    def shop(shop_id: str) -> str:
        return f"shop:{shop_id}:wallet"

    @staticmethod
    def developer(user_id: str) -> str:  # Agent Store developer earnings (app.agentstore)
        return f"dev:{user_id}:wallet"

    @staticmethod
    def exchange_hold(owner_account: str) -> str:
        return f"{owner_account}:exchange_hold"

    REVENUE = "platform:revenue"
    PROMO = "platform:promo"
    BACKING = "treasury:backing"
    BURN = "burn:caimex"


class InsufficientFunds(Exception):
    pass


def _canonical(row: dict) -> str:
    return json.dumps(row, sort_keys=True, separators=(",", ":"), default=str)


def _ts(dt) -> str:
    """Stable timestamp text: SQLite drops tzinfo on reload, Postgres keeps it."""
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt.isoformat(timespec="microseconds")


def _row_hash(prev_hash: str, e: LedgerEntry) -> str:
    body = {"n": e.n, "ts": _ts(e.ts), "type": e.type, "debit": e.debit, "credit": e.credit,
            "amount": e.amount, "memo": e.memo, "ref": e.ref, "caimex_ref": e.caimex_ref}
    return hashlib.sha256((prev_hash + _canonical(body)).encode()).hexdigest()


@asynccontextmanager
async def ledger_tx() -> AsyncIterator[AsyncSession]:
    async with _lock:
        async with SessionLocal() as s:
            try:
                yield s
                await s.commit()
            except Exception:
                await s.rollback()
                raise


async def balance(s: AsyncSession, account: str) -> int:
    b = await s.get(Balance, account)
    return b.amount if b else 0


async def _bump(s: AsyncSession, account: str, delta: int) -> int:
    b = await s.get(Balance, account)
    if b is None:
        b = Balance(account=account, amount=0)
        s.add(b)
    b.amount += delta
    return b.amount


def _may_go_negative(account: str) -> bool:
    return account in (acct.BACKING, acct.PROMO) or account.startswith("treasury:")


async def transfer(s: AsyncSession, type: str, debit: str, credit: str, amount: int, *, memo: str = "",
                   ref: str | None = None, caimex_ref: str | None = None) -> LedgerEntry:
    """Must be called inside `ledger_tx()`. Raises InsufficientFunds if `debit` would go below 0."""
    assert _lock.locked(), "transfer() must run inside ledger_tx()"
    if type not in TYPES:
        raise ValueError(f"unknown ledger type {type}")
    if not isinstance(amount, int) or amount <= 0:
        raise ValueError("amount must be a positive integer AIT")
    if not _may_go_negative(debit) and await balance(s, debit) < amount:
        raise InsufficientFunds(f"{debit} has less than {amount} AIT")
    last = (await s.execute(select(LedgerEntry).order_by(LedgerEntry.n.desc()).limit(1))).scalar_one_or_none()
    prev_hash = last.hash if last else GENESIS
    e = LedgerEntry(n=(last.n + 1) if last else 1, ts=now(), type=type, debit=debit, credit=credit, amount=amount,
                    memo=memo[:200], ref=ref, caimex_ref=caimex_ref, prev_hash=prev_hash, hash="")
    e.hash = _row_hash(prev_hash, e)
    s.add(e)
    await _bump(s, debit, -amount)
    await _bump(s, credit, amount)
    await s.flush()
    return e


async def verify(s: AsyncSession) -> dict:
    rows = (await s.execute(select(LedgerEntry).order_by(LedgerEntry.n))).scalars().all()
    prev = GENESIS
    sums: dict[str, int] = {}
    for e in rows:
        if e.prev_hash != prev or _row_hash(prev, e) != e.hash:
            return {"ok": False, "entries": len(rows), "zero_sum": False, "broken_at": e.n}
        prev = e.hash
        sums[e.debit] = sums.get(e.debit, 0) - e.amount
        sums[e.credit] = sums.get(e.credit, 0) + e.amount
    zero = sum(sums.values()) == 0
    cached = {b.account: b.amount for b in (await s.execute(select(Balance))).scalars().all()}
    consistent = all(cached.get(k, 0) == v for k, v in sums.items())
    return {"ok": zero and consistent, "entries": len(rows), "zero_sum": zero, "broken_at": None}


async def circulating_ait(s: AsyncSession) -> int:
    """AIT held by users, shops and the platform (issued via MINT or PROMO and not yet burned)."""
    return -((await balance(s, acct.BACKING)) + (await balance(s, acct.PROMO)) + (await balance(s, acct.BURN)))


def entry_public(e: LedgerEntry) -> dict:
    return {"n": e.n, "ts": e.ts.isoformat().replace("+00:00", "Z"), "type": e.type, "from": e.debit, "to": e.credit,
            "debit": e.debit, "credit": e.credit, "amount": e.amount, "memo": e.memo, "hash": e.hash, "prev": e.prev_hash}


async def entries_for(s: AsyncSession, accounts: list[str], limit: int = 20) -> list[LedgerEntry]:
    q = select(LedgerEntry).where((LedgerEntry.debit.in_(accounts)) | (LedgerEntry.credit.in_(accounts)))
    return list((await s.execute(q.order_by(LedgerEntry.n.desc()).limit(limit))).scalars().all())


async def count(s: AsyncSession) -> int:
    return (await s.execute(select(func.count()).select_from(LedgerEntry))).scalar_one()
