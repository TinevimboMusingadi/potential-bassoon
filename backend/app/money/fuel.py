"""Agent fuel (PLAN-INFRA §3.2 Rail 4, PLAN §11c). Owner: RAIL. Called by services/caimex/llm.py around every model call.

get_agent_key(agent_type, agent_ref) -> str      # the Caimex API key this agent must use
                                                 # (mock mode: settings.caimex_api_key for everyone)
record_cost(agent_type, agent_ref, cost_usd)     # after every model call; throttled agent.fuel events (1 / 5 s / agent)
fuel_status(agent_type, agent_ref) -> dict       # {remaining_usd, can_spend, budget_usd, spent_usd, ...}
refuel(agent_type, agent_ref, ait, user_id)      # human tap only: burns AIT through the exchange state machine
apply_fuel(agent_type, agent_ref, usd)           # used by the exchange "fuel" handler: raise the key budget

agent_type is "sales" (agent_ref = shop slug, room shop:{slug}) or "customer" (agent_ref = user id, room user:{id}).
Fuel is tracked in USD. AIT only moves on refuel.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import logging
import time
from decimal import Decimal

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select

from app.config import settings
from app.db.models import AgentKey, now
from app.db.session import session_scope
from app.services.caimex.base import CaimexError
from app.services.caimex.keys import get_keys, live_key_info

log = logging.getLogger("fuel")

AGENT_TYPES = ("sales", "customer")
EMIT_EVERY_S = 5.0
LIVE_INFO_TTL_S = 10.0
SHARED_INFO_TTL_S = 30.0

_locks: dict[tuple[str, str], asyncio.Lock] = {}
_last_emit: dict[tuple[str, str], float] = {}
_info_cache: dict[tuple[str, str], tuple[float, dict]] = {}
_shared_cache: dict = {"t": 0.0, "info": None}
_fernet: Fernet | None = None


# ── encryption ──────────────────────────────────────────────────────────
def _f() -> Fernet:
    global _fernet
    if _fernet is None:
        secret = settings.key_encryption_secret
        if not secret:
            log.warning("KEY_ENCRYPTION_SECRET is empty: deriving a DEV-ONLY key from JWT_SECRET. Set it in prod.")
            secret = "dev-derived:" + settings.jwt_secret
        try:
            _fernet = Fernet(secret.encode())  # already a Fernet key
        except (ValueError, TypeError):
            _fernet = Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest()))
    return _fernet


def encrypt_key(plain: str) -> str:
    return _f().encrypt(plain.encode()).decode()


def decrypt_key(cipher: str) -> str:
    try:
        return _f().decrypt(cipher.encode()).decode()
    except InvalidToken as e:
        raise RuntimeError("agent key can't be decrypted (KEY_ENCRYPTION_SECRET changed?)") from e


# ── helpers ─────────────────────────────────────────────────────────────
def _check_type(agent_type: str) -> None:
    if agent_type not in AGENT_TYPES:
        raise ValueError(f"agent_type must be one of {AGENT_TYPES}")


def agent_room(agent_type: str, agent_ref: str) -> str:
    return f"shop:{agent_ref}" if agent_type == "sales" else f"user:{agent_ref}"


def key_name(agent_type: str, agent_ref: str) -> str:
    return f"musika:{agent_type}:{agent_ref}"


def _lock(agent_type: str, agent_ref: str) -> asyncio.Lock:
    return _locks.setdefault((agent_type, agent_ref), asyncio.Lock())


def _usd(v) -> Decimal:
    return Decimal(str(v or "0"))


async def _get_or_create_row(agent_type: str, agent_ref: str) -> dict:
    async with session_scope() as s:
        row = (await s.execute(select(AgentKey).where(AgentKey.agent_type == agent_type,
                                                       AgentKey.agent_ref == agent_ref))).scalar_one_or_none()
        if row is None:
            row = AgentKey(agent_type=agent_type, agent_ref=agent_ref, budget_usd=settings.fuel_default_budget_usd,
                           spent_usd="0.000000")
            s.add(row)
            await s.flush()
        return {"id": row.id, "caimex_key_id": row.caimex_key_id, "key_ciphertext": row.key_ciphertext,
                "budget_usd": row.budget_usd, "spent_usd": row.spent_usd}


def _allowed_models() -> list[str]:
    ms = [settings.model_agent, *settings.fallback_models, settings.model_tts, settings.model_embed, settings.model_stt]
    return list(dict.fromkeys(m for m in ms if m))


# ── the interface ───────────────────────────────────────────────────────
async def get_agent_key(agent_type: str, agent_ref: str) -> str:
    """Mock keys mode: the shared team key. Live: this agent's own key, minted on first use (Fernet at rest).
    If live minting fails (no management key yet) we fall back to the shared key so the demo keeps talking."""
    if settings.agent_keys_mode != "live":
        return settings.caimex_api_key
    _check_type(agent_type)
    async with _lock(agent_type, agent_ref):
        row = await _get_or_create_row(agent_type, agent_ref)
        if row["key_ciphertext"]:
            return decrypt_key(row["key_ciphertext"])
        try:
            created = await get_keys().create_key(key_name(agent_type, agent_ref), owner="workspace",
                                                  budget_limit=row["budget_usd"], budget_period="monthly",
                                                  allowed_models=_allowed_models(), rate_limit_rpm=60)
        except CaimexError as e:
            log.error("minting agent key %s failed (%s); using the shared key", key_name(agent_type, agent_ref), e.public())
            return settings.caimex_api_key
        async with session_scope() as s:
            r = await s.get(AgentKey, row["id"])
            r.caimex_key_id, r.key_ciphertext = created["key_id"], encrypt_key(created["key"])
        return created["key"]


async def record_cost(agent_type: str, agent_ref: str, cost_usd: float | None) -> None:
    """Never raises: the agent's reply matters more than the meter."""
    try:
        if agent_type not in AGENT_TYPES or not agent_ref:
            return
        cost = _usd(cost_usd) if cost_usd is not None else Decimal("0")
        async with session_scope() as s:
            row = (await s.execute(select(AgentKey).where(AgentKey.agent_type == agent_type,
                                                           AgentKey.agent_ref == agent_ref))).scalar_one_or_none()
            if row is None:
                row = AgentKey(agent_type=agent_type, agent_ref=agent_ref, budget_usd=settings.fuel_default_budget_usd,
                               spent_usd="0.000000")
                s.add(row)
            spent = _usd(row.spent_usd) + cost
            row.spent_usd = f"{spent:.6f}"
            budget = _usd(row.budget_usd)
            key_id = row.caimex_key_id
        if key_id and settings.agent_keys_mode != "live":
            keys = get_keys()
            if hasattr(keys, "add_usage"):
                keys.add_usage(key_id, cost)
        k = (agent_type, agent_ref)
        t = time.monotonic()
        if t - _last_emit.get(k, -1e9) < EMIT_EVERY_S:
            return
        _last_emit[k] = t
        remaining = max(budget - spent, Decimal("0"))
        await _emit(agent_type, agent_ref, f"{remaining:.2f}", remaining > 0, cost_usd_last=f"{cost:.6f}")
    except Exception:
        log.exception("record_cost failed for %s:%s", agent_type, agent_ref)


async def _emit(agent_type: str, agent_ref: str, remaining_usd: str | None, can_spend: bool, **extra) -> None:
    from app.ws.hub import publish

    data = {"agent_type": agent_type, "agent_ref": agent_ref, "remaining_usd": remaining_usd, "can_spend": bool(can_spend)}
    data.update({k: v for k, v in extra.items() if v is not None})
    await publish(agent_room(agent_type, agent_ref), "agent.fuel", data)


async def _shared_key_gauge() -> dict | None:
    """The real gauge of the shared team key (GET /api/v1/key works with a normal key). Cached 30 s."""
    if not (settings.fuel_live_probe and settings.caimex_api_key):
        return None
    if _shared_cache["info"] is not None and time.monotonic() - _shared_cache["t"] < SHARED_INFO_TTL_S:
        return _shared_cache["info"]
    try:
        info = await live_key_info().key_info(settings.caimex_api_key)
    except CaimexError as e:
        log.info("shared key gauge unavailable: %s", e.public())
        return None
    data = info.get("data") or {}
    g = {"remaining_usd": info.get("remaining"), "can_spend": info.get("can_spend"), "usage_usd": data.get("usage"),
         "limit_usd": data.get("limit"), "paid_by": info.get("paid_by"), "organization_name": info.get("organization_name")}
    _shared_cache.update(t=time.monotonic(), info=g)
    return g


async def fuel_status(agent_type: str, agent_ref: str) -> dict:
    """Mock keys: the agent's virtual budget minus recorded spend (+ the shared key's real gauge).
    Live keys: GET /api/v1/key with the agent's own key (cached 10 s), falling back to local numbers."""
    _check_type(agent_type)
    row = await _get_or_create_row(agent_type, agent_ref)
    budget, spent = _usd(row["budget_usd"]), _usd(row["spent_usd"])
    remaining = max(budget - spent, Decimal("0"))
    out = {"agent_type": agent_type, "agent_ref": agent_ref, "budget_usd": f"{budget:.2f}", "spent_usd": f"{spent:.6f}",
           "remaining_usd": f"{remaining:.2f}", "can_spend": remaining > 0, "mode": settings.agent_keys_mode,
           "source": "local"}
    if settings.agent_keys_mode == "live" and row["key_ciphertext"]:
        k = (agent_type, agent_ref)
        cached = _info_cache.get(k)
        info = cached[1] if cached and time.monotonic() - cached[0] < LIVE_INFO_TTL_S else None
        if info is None:
            try:
                info = await get_keys().key_info(decrypt_key(row["key_ciphertext"]))
                _info_cache[k] = (time.monotonic(), info)
            except CaimexError as e:
                log.info("key_info for %s failed: %s", key_name(*k), e.public())
        if info is not None:
            data = info.get("data") or {}
            rem = info.get("remaining", data.get("limit_remaining"))
            out.update(remaining_usd=rem, can_spend=bool(info.get("can_spend")), source="caimex",
                       budget_usd=data.get("limit") or out["budget_usd"], spent_usd=data.get("usage") or out["spent_usd"])
            async with session_scope() as s:
                r = await s.get(AgentKey, row["id"])
                r.last_checked_at = now()
    elif settings.agent_keys_mode != "live":
        shared = await _shared_key_gauge()
        if shared is not None:
            out["shared_key"] = shared
    return out


async def apply_fuel(agent_type: str, agent_ref: str, usd: Decimal) -> dict:
    """Raise the agent key's budget by `usd` (PATCH /api/v1/keys/{id} {budget_limit: old + usd}). Idempotency is
    the caller's job (the exchange order guards it). Returns the new fuel status and emits agent.fuel unthrottled."""
    _check_type(agent_type)
    if settings.agent_keys_mode == "live":
        await get_agent_key(agent_type, agent_ref)  # make sure the key exists
    async with _lock(agent_type, agent_ref):
        row = await _get_or_create_row(agent_type, agent_ref)
        key_id = row["caimex_key_id"]
        if settings.agent_keys_mode != "live" and not key_id:
            key_id = f"mock-{agent_type}-{agent_ref}"
        if not key_id:
            raise CaimexError(409, "no_agent_key", "agent has no Caimex key to refuel")
        new_budget = _usd(row["budget_usd"]) + usd
        await get_keys().patch_key(key_id, budget_limit=f"{new_budget:.2f}")
        async with session_scope() as s:
            r = await s.get(AgentKey, row["id"])
            r.budget_usd, r.caimex_key_id = f"{new_budget:.2f}", key_id
    _info_cache.pop((agent_type, agent_ref), None)
    st = await fuel_status(agent_type, agent_ref)
    await _emit(agent_type, agent_ref, st["remaining_usd"], st["can_spend"], refueled_usd=f"{usd:.2f}")
    return st


async def refuel(agent_type: str, agent_ref: str, ait: int, user_id: str) -> dict:
    """The owner's/customer's refuel tap. The tap IS the human approval: quote -> order -> approve -> execute now.
    Ledger: EXCHANGE_HOLD, then EXCHANGE_BURN (+ EXCHANGE_SPREAD). Returns the exchange order view + fuel."""
    from app.money import exchange

    return await exchange.refuel_now(user_id, agent_type, agent_ref, ait)
