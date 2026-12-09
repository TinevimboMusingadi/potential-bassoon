"""Wallet helpers on top of the ledger. Owned by the core; money subagents may extend."""
from __future__ import annotations

from app.config import settings
from app.money.ledger import acct, balance, ledger_tx, transfer
from app.ws.hub import publish_user


async def get_wallet(s, user_id: str) -> dict:
    return {"balance": await balance(s, acct.wallet(user_id)), "held": await balance(s, acct.held(user_id))}


async def emit_wallet(user_id: str) -> None:
    from app.db.session import session_scope

    async with session_scope() as s:
        w = await get_wallet(s, user_id)
    await publish_user(user_id, "wallet.updated", w)


async def grant_welcome(user_id: str, amount: int | None = None) -> None:
    amount = amount or settings.welcome_ait
    async with ledger_tx() as s:
        await transfer(s, "PROMO", acct.PROMO, acct.wallet(user_id), amount, memo="Welcome to MusikaAI", ref=f"welcome:{user_id}")
    await emit_wallet(user_id)
