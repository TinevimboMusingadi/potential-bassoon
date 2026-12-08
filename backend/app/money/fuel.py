"""Agent fuel interface (PLAN-INFRA §3.2 Rail 4). Owner: money-rail subagent. Called by services/caimex/llm.py.

get_agent_key(agent_type, agent_ref) -> str      # the Caimex API key this agent must use
                                                 # (mock mode: settings.caimex_api_key for everyone)
record_cost(agent_type, agent_ref, cost_usd)     # after every model call; throttled agent.fuel events
"""
from __future__ import annotations

from app.config import settings


async def get_agent_key(agent_type: str, agent_ref: str) -> str:  # replaced by money-rail subagent
    return settings.caimex_api_key


async def record_cost(agent_type: str, agent_ref: str, cost_usd: float | None) -> None:  # replaced by money-rail subagent
    return None
