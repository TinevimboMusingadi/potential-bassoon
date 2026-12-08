"""Caimex API-key management (management key A) + key info (PLAN-INFRA §4, docs/caimex/platform-integration.md).

    from app.services.caimex.keys import get_keys
    k = get_keys()                                   # KeysMock or KeysLive by AGENT_KEYS_MODE
    created = await k.create_key("musika:sales:harare-tailoring", budget_limit="2.00", ...)   # {key_id, key}
    await k.patch_key(created["key_id"], budget_limit="3.90")
    info = await k.key_info(api_key)                 # GET /api/v1/key shape (remaining, can_spend, data.*)

Live endpoints (all on CAIMEX_ORIGIN):
    POST   /api/v1/keys            {name, owner, budget_limit, budget_period, allowed_models, rate_limit_rpm}
                                    -> {key: "sk-or-…" (shown once), api_key: {id, …}}
    PATCH  /api/v1/keys/{key_id}   {budget_limit | allowed_models | rate_limit_rpm | is_active …}
    DELETE /api/v1/keys/{key_id}   -> 204
    GET    /api/v1/key             with the agent's OWN key (free, 60/min)
"""
from __future__ import annotations

import secrets
from decimal import Decimal

from app.config import settings
from app.services.caimex.base import CaimexError, chaos_gate, mgmt_request, mock_error, mock_ok

MODULE = "keys"


def _money(v) -> str | None:
    if v is None:
        return None
    return f"{Decimal(str(v)):.2f}"


class KeysLive:
    mode = "live"

    @property
    def _key(self) -> str:
        return settings.caimex_keys_mgmt_key

    async def create_key(self, name: str, owner: str = "workspace", budget_limit: str | None = "2.00",
                         budget_period: str | None = "monthly", allowed_models: list[str] | None = None,
                         rate_limit_rpm: int | None = 60, member_email: str | None = None) -> dict:
        body: dict = {"name": name, "owner": owner}
        if member_email:
            body["member_email"] = member_email
        if budget_limit is not None:
            body["budget_limit"] = _money(budget_limit)
            body["budget_period"] = budget_period or "lifetime"
        if allowed_models:
            body["allowed_models"] = allowed_models
        if rate_limit_rpm:
            body["rate_limit_rpm"] = rate_limit_rpm
        r = await mgmt_request(MODULE, "POST", "/api/v1/keys", key=self._key, json=body, reference=name)
        key = (r or {}).get("key")
        api_key = (r or {}).get("api_key") or {}
        key_id = api_key.get("id") or (r or {}).get("id")
        if not key or not key_id:
            raise CaimexError(502, "bad_response", "create_key response had no key or id")
        return {"key_id": str(key_id), "key": key}

    async def patch_key(self, key_id: str, **fields) -> dict:
        body = {k: (_money(v) if k == "budget_limit" else v) for k, v in fields.items()}
        r = await mgmt_request(MODULE, "PATCH", f"/api/v1/keys/{key_id}", key=self._key, json=body, reference=key_id)
        return r or {}

    async def delete_key(self, key_id: str) -> None:
        await mgmt_request(MODULE, "DELETE", f"/api/v1/keys/{key_id}", key=self._key, reference=key_id)

    async def list_keys(self) -> list[dict]:
        r = await mgmt_request(MODULE, "GET", "/api/v1/keys", key=self._key)
        return r.get("data", r) if isinstance(r, dict) else (r or [])

    async def key_info(self, api_key: str) -> dict:
        """GET /api/v1/key with the key itself. Works today with a normal API key (no management key needed)."""
        return await mgmt_request(MODULE, "GET", "/api/v1/key", key=api_key)


class KeysMock:
    """In-memory key table. key_info is computed from the spend recorded via `add_usage` (fuel.record_cost)."""

    mode = "mock"

    def __init__(self) -> None:
        self.keys: dict[str, dict] = {}  # key_id -> {name, owner, limit, period, usage, is_active, key, ...}
        self.by_secret: dict[str, str] = {}

    async def create_key(self, name: str, owner: str = "workspace", budget_limit: str | None = "2.00",
                         budget_period: str | None = "monthly", allowed_models: list[str] | None = None,
                         rate_limit_rpm: int | None = 60, member_email: str | None = None) -> dict:
        await chaos_gate(MODULE, "create_key", "POST", "/api/v1/keys", reference=name)
        key_id = f"mock_k_{secrets.token_hex(6)}"
        secret = f"sk-or-mock-{secrets.token_hex(12)}"
        self.keys[key_id] = {"id": key_id, "name": name, "owner": owner, "limit": _money(budget_limit),
                             "period": budget_period, "usage": Decimal("0"), "is_active": True,
                             "allowed_models": allowed_models or [], "rate_limit_rpm": rate_limit_rpm}
        self.by_secret[secret] = key_id
        await mock_ok(MODULE, "POST", "/api/v1/keys", reference=name, status=201)
        return {"key_id": key_id, "key": secret}

    def _ensure(self, key_id: str) -> dict:
        # A mock key id may come from a DB row created in an earlier process: recreate it lazily.
        return self.keys.setdefault(key_id, {"id": key_id, "name": key_id, "owner": "workspace", "limit": None,
                                             "period": "monthly", "usage": Decimal("0"), "is_active": True,
                                             "allowed_models": [], "rate_limit_rpm": 60})

    async def patch_key(self, key_id: str, **fields) -> dict:
        path = f"/api/v1/keys/{key_id}"
        await chaos_gate(MODULE, "patch_key", "PATCH", path, reference=key_id)
        k = self._ensure(key_id)
        for f, v in fields.items():
            if f == "budget_limit":
                k["limit"] = _money(v)
            elif f == "budget_period":
                k["period"] = v
            else:
                k[f] = v
        await mock_ok(MODULE, "PATCH", path, reference=key_id)
        return self._public(k)

    async def delete_key(self, key_id: str) -> None:
        path = f"/api/v1/keys/{key_id}"
        await chaos_gate(MODULE, "delete_key", "DELETE", path, reference=key_id)
        if self.keys.pop(key_id, None) is None:
            raise await mock_error(MODULE, "DELETE", path, 404, "not_found", "no such key")
        await mock_ok(MODULE, "DELETE", path, reference=key_id, status=204)

    async def list_keys(self) -> list[dict]:
        return [self._public(k) for k in self.keys.values()]

    def add_usage(self, key_id: str, cost_usd: Decimal) -> None:
        self._ensure(key_id)["usage"] += cost_usd

    def _public(self, k: dict) -> dict:
        return {"id": k["id"], "name": k["name"], "limit": k["limit"], "usage": f"{k['usage']:.6f}",
                "is_active": k["is_active"]}

    async def key_info(self, api_key: str) -> dict:
        key_id = self.by_secret.get(api_key)
        if key_id is None:
            raise await mock_error(MODULE, "GET", "/api/v1/key", 401, "unauthorized", "unknown mock key")
        return self.info_for(key_id)

    def info_for(self, key_id: str) -> dict:
        k = self._ensure(key_id)
        limit = Decimal(k["limit"]) if k["limit"] is not None else None
        left = max(limit - k["usage"], Decimal("0")) if limit is not None else None
        can = k["is_active"] and (left is None or left > 0)
        return {"data": {"label": k["name"], "key_prefix": "sk-or-mock", "usage": f"{k['usage']:.6f}",
                         "limit": k["limit"], "limit_remaining": None if left is None else f"{left:.2f}",
                         "limit_reset": k["period"] if k["period"] == "monthly" else None,
                         "rate_limit_rpm": k["rate_limit_rpm"], "allowed_models": k["allowed_models"]},
                "paid_by": "organization", "organization_name": "Mock org (illustrative)", "member_budget": None,
                "remaining": None if left is None else f"{left:.2f}", "can_spend": can,
                "workspace_budget_reached": False, "currency": "USD"}


_mock = KeysMock()
_live = KeysLive()


def get_keys() -> KeysMock | KeysLive:
    return _live if settings.agent_keys_mode == "live" else _mock


def live_key_info() -> KeysLive:
    """GET /api/v1/key works with any normal API key, even in mock-keys mode (real gauge of the shared key)."""
    return _live
