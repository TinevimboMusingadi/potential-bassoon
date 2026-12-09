"""Caimex phone provisioning: Builder plans for phone customers (management key B; docs/caimex/phone-provisioning.md).

    from app.services.caimex.provisioning import get_provisioning
    p = get_provisioning()                    # ProvisioningMock or ProvisioningLive by EXCHANGE_MODE
    plans = await p.list_plans()
    u = await p.create_user("+263771234567")  # {user_id, phone, created, credentials_sent}; 409 account_exists; 503
    r = await p.purchase(u["user_id"], "starter", reference=order_id)   # idempotent by reference (new:false)

Live endpoints:
    GET  /api/v1/provisioning/plans
    POST /api/v1/provisioning/users                         {phone}
    POST /api/v1/provisioning/users/{user_id}/credentials
    POST /api/v1/provisioning/users/{user_id}/purchases     {plan, reference}
    GET  /api/v1/provisioning/users/{user_id}
"""
from __future__ import annotations

import re
import secrets
from datetime import timedelta
from decimal import Decimal

from app.config import settings
from app.db.models import now
from app.services.caimex.base import chaos_gate, mgmt_request, mock_error, mock_ok

MODULE = "provisioning"

# Illustrative mock plans (real prices come from GET /api/v1/provisioning/plans in live mode: PLAN-INFRA V4).
MOCK_PLANS = [
    {"id": "mock-plan-starter", "slug": "starter", "name": "Starter", "description": "Everyday AI (illustrative)",
     "price_usd": "5.00", "period": "monthly", "is_package": False, "credits_granted": "500.00", "usage_usd": "5.56",
     "validity_days": None, "listed": True},
    {"id": "mock-plan-builder", "slug": "builder", "name": "Builder", "description": "More AI (illustrative)",
     "price_usd": "15.00", "period": "monthly", "is_package": False, "credits_granted": "1500.00", "usage_usd": "16.67",
     "validity_days": None, "listed": True},
    {"id": "mock-plan-boost-1", "slug": "boost-1", "name": "Boost $2", "description": "One-off credits (illustrative)",
     "price_usd": "2.00", "period": None, "is_package": True, "credits_granted": "200.00", "usage_usd": "2.22",
     "validity_days": 30, "listed": True},
]

_PHONE = re.compile(r"^\+\d{9,15}$")


class ProvisioningLive:
    mode = "live"

    @property
    def _key(self) -> str:
        return settings.caimex_mgmt_key

    async def list_plans(self) -> list[dict]:
        r = await mgmt_request(MODULE, "GET", "/api/v1/provisioning/plans", key=self._key)
        return r.get("data", r) if isinstance(r, dict) else (r or [])

    async def create_user(self, phone: str) -> dict:
        return await mgmt_request(MODULE, "POST", "/api/v1/provisioning/users", key=self._key, json={"phone": phone})

    async def resend_credentials(self, user_id: str) -> dict:
        return await mgmt_request(MODULE, "POST", f"/api/v1/provisioning/users/{user_id}/credentials", key=self._key,
                                  reference=user_id)

    async def purchase(self, user_id: str, plan: str, reference: str) -> dict:
        return await mgmt_request(MODULE, "POST", f"/api/v1/provisioning/users/{user_id}/purchases", key=self._key,
                                  json={"plan": plan, "reference": reference}, reference=reference)

    async def get_user(self, user_id: str) -> dict:
        return await mgmt_request(MODULE, "GET", f"/api/v1/provisioning/users/{user_id}", key=self._key, reference=user_id)


class ProvisioningMock:
    """Simulates the documented responses. Rehearsal hooks:
    - a phone ending in 0409 -> 409 account_exists; ending in 0503 -> 503 (SMS down); ending in 0000 -> credentials_sent:false
    - chaos: MOCK_FAIL / arm_chaos("provisioning.purchase:402") etc.
    """

    mode = "mock"

    def __init__(self) -> None:
        self.users: dict[str, dict] = {}  # user_id -> {phone, subscription, packages, pending_first_sign_in, sms}
        self.by_phone: dict[str, str] = {}
        self.purchases: dict[str, dict] = {}  # reference -> response

    async def list_plans(self) -> list[dict]:
        await chaos_gate(MODULE, "list_plans", "GET", "/api/v1/provisioning/plans")
        await mock_ok(MODULE, "GET", "/api/v1/provisioning/plans")
        return [dict(p) for p in MOCK_PLANS]

    async def create_user(self, phone: str) -> dict:
        path = "/api/v1/provisioning/users"
        await chaos_gate(MODULE, "create_user", "POST", path)
        if not _PHONE.match(phone or ""):
            raise await mock_error(MODULE, "POST", path, 400, "invalid_phone", "Send the number with its country code")
        if phone.endswith("0409"):
            raise await mock_error(MODULE, "POST", path, 409, "account_exists", "The number already has a Caimex account")
        if phone.endswith("0503"):
            raise await mock_error(MODULE, "POST", path, 503, "sms_unavailable", "Text messages can't be sent right now")
        if phone in self.by_phone:
            uid = self.by_phone[phone]
            await mock_ok(MODULE, "POST", path)
            return {"user_id": uid, "phone": phone, "created": False, "credentials_sent": self.users[uid]["sms"]}
        uid = f"mock-cu-{secrets.token_hex(6)}"
        sms = not phone.endswith("0000")
        self.users[uid] = {"phone": phone, "subscription": None, "packages": [], "pending_first_sign_in": True,
                           "sms": sms, "texts": 1}
        self.by_phone[phone] = uid
        await mock_ok(MODULE, "POST", path, status=201)
        return {"user_id": uid, "phone": phone, "created": True, "credentials_sent": sms}

    async def resend_credentials(self, user_id: str) -> dict:
        path = f"/api/v1/provisioning/users/{user_id}/credentials"
        await chaos_gate(MODULE, "resend_credentials", "POST", path, reference=user_id)
        u = self.users.get(user_id)
        if u is None:
            raise await mock_error(MODULE, "POST", path, 404, "not_found", "No such user for your organization")
        if not u["pending_first_sign_in"] or u["texts"] >= 4:
            raise await mock_error(MODULE, "POST", path, 409, "conflict", "Customer already signed in, or too many texts")
        u["texts"] += 1
        u["sms"] = True
        await mock_ok(MODULE, "POST", path, reference=user_id)
        return {"credentials_sent": True}

    async def purchase(self, user_id: str, plan: str, reference: str) -> dict:
        path = f"/api/v1/provisioning/users/{user_id}/purchases"
        await chaos_gate(MODULE, "purchase", "POST", path, reference=reference)
        prev = self.purchases.get(reference)
        if prev is not None:
            if prev["user_id"] != user_id:
                raise await mock_error(MODULE, "POST", path, 409, "reference_used", "Reference used for another customer",
                                       reference=reference)
            await mock_ok(MODULE, "POST", path, reference=reference)
            return {**prev, "new": False}
        u = self.users.get(user_id)
        if u is None:
            raise await mock_error(MODULE, "POST", path, 404, "not_found", "No such user for your organization",
                                   reference=reference)
        p = next((x for x in MOCK_PLANS if plan in (x["slug"], x["id"])), None)
        if p is None:
            raise await mock_error(MODULE, "POST", path, 422, "unknown_plan", "Unknown plan, or not a Builder plan",
                                   reference=reference)
        sub = u["subscription"]
        if not p["is_package"] and sub and sub["plan"]["id"] == p["id"]:
            raise await mock_error(MODULE, "POST", path, 409, "already_on_plan", "The customer is already on this plan",
                                   reference=reference)
        plan_pub = {"id": p["id"], "name": p["name"], "price_usd": p["price_usd"]}
        if p["is_package"]:
            u["packages"].append(plan_pub)
        else:
            u["subscription"] = {"plan": plan_pub, "status": "active", "auto_renew": False,
                                 "current_period_end": (now() + timedelta(days=30)).isoformat()}
        res = {"purchase_id": f"mock-pu-{secrets.token_hex(6)}", "reference": reference, "user_id": user_id,
               "plan": plan_pub, "charged_usd": f"{Decimal(p['price_usd']):.2f}", "created_at": now().isoformat()}
        self.purchases[reference] = res
        await mock_ok(MODULE, "POST", path, reference=reference, status=201)
        return {**res, "new": True}

    async def get_user(self, user_id: str) -> dict:
        path = f"/api/v1/provisioning/users/{user_id}"
        await chaos_gate(MODULE, "get_user", "GET", path, reference=user_id)
        u = self.users.get(user_id)
        if u is None:
            raise await mock_error(MODULE, "GET", path, 404, "not_found", "No such user for your organization")
        await mock_ok(MODULE, "GET", path, reference=user_id)
        return {"user_id": user_id, "phone": u["phone"], "created_by_you": True,
                "pending_first_sign_in": u["pending_first_sign_in"], "subscription": u["subscription"],
                "packages": list(u["packages"])}


_mock = ProvisioningMock()
_live = ProvisioningLive()


def get_provisioning() -> ProvisioningMock | ProvisioningLive:
    return _live if settings.exchange_mode == "live" else _mock
