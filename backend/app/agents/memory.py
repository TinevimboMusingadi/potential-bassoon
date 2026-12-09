"""Concierge memory (PLAN-INFRA §5.5). Facts = upserted key → value; episodes = embedded one-liners.

    await upsert_fact(user_id, "size", "40R")
    await get_facts(user_id)                       # {"size": "40R", ...}
    await add_episode(user_id, "Bought the navy suit from Tendai for 365 AIT (saved 85)")
    await retrieve(user_id, "suit for a wedding")  # top-5 episode texts (cosine on embeddings, else recent)
    extract_facts_bg(user_id, user_text, agent_text)   # fire-and-forget, one cheap JSON call

Everything here is best-effort: failures are logged, never raised into a turn.
"""
from __future__ import annotations

import asyncio
import logging
import re
from typing import Any

import numpy as np
from sqlalchemy import select

from app.db.models import Memory
from app.db.session import session_scope

log = logging.getLogger("memory")
_bg: set[asyncio.Task] = set()

MAX_FACTS = 40
_KEY = re.compile(r"[^a-z0-9_]+")


def spawn(coro) -> asyncio.Task:
    """Fire-and-forget with a strong reference (so the task isn't GC'd mid-flight)."""
    t = asyncio.create_task(coro)
    _bg.add(t)
    t.add_done_callback(_bg.discard)
    return t


def norm_key(key: str) -> str:
    return _KEY.sub("_", (key or "").strip().lower()).strip("_")[:60]


async def upsert_fact(user_id: str, key: str, value: str) -> dict:
    k, v = norm_key(key), str(value or "").strip()[:300]
    if not k or not v:
        return {"ok": False}
    async with session_scope() as s:
        row = (await s.execute(select(Memory).where(Memory.user_id == user_id, Memory.kind == "fact", Memory.key == k))).scalar_one_or_none()
        if row is None:
            s.add(Memory(user_id=user_id, kind="fact", key=k, value=v))
        else:
            row.value = v
    return {"ok": True, "key": k, "value": v}


async def get_facts(user_id: str) -> dict[str, str]:
    async with session_scope() as s:
        rows = (await s.execute(select(Memory).where(Memory.user_id == user_id, Memory.kind == "fact")
                                .order_by(Memory.created_at.desc()).limit(MAX_FACTS))).scalars().all()
        return {r.key: r.value for r in rows}


async def add_episode(user_id: str, text: str) -> None:
    emb: list[float] | None = None
    try:
        from app.services.caimex import llm

        emb = (await llm.embed([text], agent=("customer", user_id)))[0]
    except Exception as e:
        log.info("episode embed skipped (%s)", type(e).__name__)
    async with session_scope() as s:
        n = (await s.execute(select(Memory.id).where(Memory.user_id == user_id, Memory.kind == "episode"))).all()
        s.add(Memory(user_id=user_id, kind="episode", key=f"ep{len(n) + 1}", value=text[:500], embedding=emb))


async def recent_episodes(user_id: str, k: int = 5) -> list[str]:
    async with session_scope() as s:
        rows = (await s.execute(select(Memory).where(Memory.user_id == user_id, Memory.kind == "episode")
                                .order_by(Memory.created_at.desc()).limit(k))).scalars().all()
        return [r.value for r in rows]


async def retrieve(user_id: str, query: str | None = None, k: int = 5) -> list[str]:
    async with session_scope() as s:
        rows = (await s.execute(select(Memory).where(Memory.user_id == user_id, Memory.kind == "episode")
                                .order_by(Memory.created_at.desc()).limit(200))).scalars().all()
        eps = [(r.value, r.embedding) for r in rows]
    if not eps:
        return []
    if not query or len(eps) <= k:
        return [t for t, _ in eps[:k]]
    try:
        from app.services.caimex import llm

        q = np.asarray((await llm.embed([query], agent=("customer", user_id)))[0], dtype=float)
        scored: list[tuple[float, str]] = []
        for text, emb in eps:
            if not emb:
                continue
            v = np.asarray(emb, dtype=float)
            denom = float(np.linalg.norm(q) * np.linalg.norm(v)) or 1.0
            scored.append((float(q @ v) / denom, text))
        if scored:
            scored.sort(key=lambda x: -x[0])
            return [t for _, t in scored[:k]]
    except Exception as e:
        log.info("episode retrieval fell back to recency (%s)", type(e).__name__)
    return [t for t, _ in eps[:k]]


_EXTRACT_PROMPT = (
    "You extract durable shopping preferences about the CUSTOMER from one exchange. "
    "Return JSON {\"facts\": {key: value}} with at most 4 entries, short snake_case keys such as size, shoe_size, "
    "colours, budget_style (careful|normal), occasion, favourite_shop, name. Only facts the customer clearly stated. "
    "Never record prices you were not told, payment details or PINs. Return {\"facts\": {}} if nothing new."
)


async def extract_facts(user_id: str, user_text: str, agent_text: str = "") -> dict[str, Any]:
    if len((user_text or "").strip()) < 4:
        return {}
    try:
        from app.services.caimex import llm

        res = await llm.chat([{"role": "system", "content": _EXTRACT_PROMPT},
                              {"role": "user", "content": f"Customer: {user_text}\nConcierge: {agent_text}"[:2000]}],
                             agent=("customer", user_id), json=True, max_tokens=900, timeout=12,
                             extra_body={"reasoning_effort": "minimal"})
        facts = (res.json() or {}).get("facts") or {}
        if not isinstance(facts, dict):
            return {}
        out = {}
        for k, v in list(facts.items())[:4]:
            if isinstance(v, (str, int, float)) and str(v).strip() and "pin" not in str(k).lower():
                r = await upsert_fact(user_id, str(k), str(v))
                if r.get("ok"):
                    out[r["key"]] = r["value"]
        return out
    except Exception as e:
        log.info("fact extraction skipped (%s)", type(e).__name__)
        return {}


def extract_facts_bg(user_id: str, user_text: str, agent_text: str = "") -> None:
    try:
        spawn(extract_facts(user_id, user_text, agent_text))
    except RuntimeError:  # no running loop
        pass
