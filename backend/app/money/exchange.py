"""Exchange interface. Owner: money-rail subagent.

on_approval(ref_id, decision, user_id) is called by POST /approvals/exchange/{ref_id} (commerce subagent's router).
"""
from __future__ import annotations


async def on_approval(ref_id: str, decision: str, user_id: str) -> dict:  # replaced by money-rail subagent
    raise NotImplementedError
