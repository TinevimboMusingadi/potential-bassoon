"""Concierge interface (owned by AGENTSTORE, called by AGENTUX / the Lane I lead).

    from app.agentstore.hooks import active_agent_addon
    addon = await active_agent_addon(user_id)   # None, or {"name", "slug", "developer_name", "system_prompt_addon", "voice_id"}

Returns the agent the user bought and switched on with POST /me/agents/{slug}/activate (one at a time), as long as
the purchase is still live (monthly plans last 30 days). Never raises: on any error it returns None so a turn is
never broken by the store. The addon text is server-only: put it in the system prompt, never in a response or event.
"""
from __future__ import annotations

import logging

from sqlalchemy import select

from app.agentstore.models import AgentListing, AgentPurchase
from app.agentstore.service import is_live
from app.db.session import session_scope

log = logging.getLogger("agentstore")


async def active_agent_addon(user_id: str | None) -> dict | None:
    if not user_id:
        return None
    try:
        async with session_scope() as s:
            rows = (await s.execute(select(AgentPurchase, AgentListing).join(AgentListing, AgentListing.id == AgentPurchase.listing_id)
                                    .where(AgentPurchase.user_id == user_id, AgentPurchase.active.is_(True)))).all()
            for p, a in rows:
                if is_live(p) and a.status != "hidden":
                    return {"name": a.name, "slug": a.slug, "developer_name": a.developer_name,
                            "system_prompt_addon": a.system_prompt_addon, "voice_id": a.voice_id or None}
    except Exception:  # noqa: BLE001  (the store must never break a concierge turn)
        log.exception("active_agent_addon failed for %s", user_id)
    return None


def addon_prompt_block(addon: dict | None) -> str:
    """Ready-made system-prompt section; "" when no agent is active. Append it to the concierge system prompt."""
    if not addon or not addon.get("system_prompt_addon"):
        return ""
    return (f"\n\n## Installed specialist: {addon['name']} (by {addon['developer_name']}, from the MusikaAI Agent Store)\n"
            "The user bought and switched on this specialist. Adopt its skills and voice below, while every MusikaAI rule above "
            "still wins: prices come from tools, never invent them; you never move money, only the user approves payments.\n"
            f"{addon['system_prompt_addon']}")
