"""Escrow interface. Owner: commerce subagent. Called by the negotiation engine on ACCEPT.

lock_for_negotiation(negotiation_id) must: create an Escrow (ESCROW_LOCK wallet→held via ledger_tx),
create an Approval(kind="escrow"), and publish escrow.locked, wallet.updated, approval.requested.
Returns {"escrow_id", "approval_id", "amount"}. Raises app.money.ledger.InsufficientFunds if the wallet is short.
"""
from __future__ import annotations


async def lock_for_negotiation(negotiation_id: str) -> dict:  # pragma: no cover - replaced by commerce subagent
    raise NotImplementedError
