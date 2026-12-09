"""Caimex organization payments: member lookup, top-ups, transfers, balance (management key C;
docs/caimex/platform-integration.md §4).

    from app.services.caimex.payments import get_payments
    p = get_payments()                        # PaymentsMock or PaymentsLive by PAYMENTS_PROVIDER ("caimex" = live)
    m = await p.lookup_member("ada@example.com")                       # {user_id, email, role, status}; 404
    t = await p.start_top_up(m["user_id"], "10.00", "ecocash", phone_number="+263771234567")  # {reference, status, checkout_url?}
    t = await p.get_top_up(t["reference"])                             # status pending|completed|failed
    await p.transfer(m["user_id"], "1.90", reference=order_id)          # idempotent by reference (new:false)
    b = await p.org_balance()                                          # {"balance_usd": "…"} or None in mock

Live endpoints:
    GET  /api/v1/organization/members/lookup?email=
    POST /api/v1/organization/top-ups                       {for_user_id, amount, currency, method, phone_number|return_url}
    GET  /api/v1/organization/top-ups/{reference}
    POST /api/v1/organization/members/{user_id}/transfers   {amount, reference}
    GET  /api/v1/organization/balance
"""
from __future__ import annotations

import hashlib
import secrets
import time
from decimal import Decimal

from app.config import settings
from app.db.models import now
from app.services.caimex.base import chaos_gate, mgmt_request, mock_error, mock_ok

MODULE = "payments"


def _money(v) -> str:
    return f"{Decimal(str(v)):.2f}"


def parse_balance(r) -> str | None:
    """GET /api/v1/organization/balance's exact shape is undocumented: accept the likely field names."""
    if isinstance(r, (int, float, str)):
        return _money(r)
    if isinstance(r, dict):
        for k in ("balance_usd", "available_usd", "balance", "amount_usd", "amount", "available"):
            if r.get(k) is not None:
                return _money(r[k])
        if isinstance(r.get("data"), dict):
            return parse_balance(r["data"])
    return None


class PaymentsLive:
    mode = "live"

    @property
    def _key(self) -> str:
        return settings.caimex_payments_key

    async def lookup_member(self, email: str) -> dict:
        return await mgmt_request(MODULE, "GET", "/api/v1/organization/members/lookup", key=self._key,
                                  params={"email": email})

    async def start_top_up(self, for_user_id: str, amount_usd, method: str = "ecocash", *, phone_number: str | None = None,
                           return_url: str | None = None, currency: str = "USD") -> dict:
        body: dict = {"for_user_id": for_user_id, "amount": _money(amount_usd), "currency": currency, "method": method}
        if phone_number:
            body["phone_number"] = phone_number
        if return_url:
            body["return_url"] = return_url
        return await mgmt_request(MODULE, "POST", "/api/v1/organization/top-ups", key=self._key, json=body)

    async def get_top_up(self, reference: str) -> dict:
        return await mgmt_request(MODULE, "GET", f"/api/v1/organization/top-ups/{reference}", key=self._key,
                                  reference=reference)

    async def transfer(self, user_id: str, amount_usd, reference: str) -> dict:
        return await mgmt_request(MODULE, "POST", f"/api/v1/organization/members/{user_id}/transfers", key=self._key,
                                  json={"amount": _money(amount_usd), "reference": reference}, reference=reference)

    async def org_balance(self) -> dict | None:
        r = await mgmt_request(MODULE, "GET", "/api/v1/organization/balance", key=self._key)
        bal = parse_balance(r)
        return {"balance_usd": bal, "raw_keys": sorted(r.keys()) if isinstance(r, dict) else None}


class PaymentsMock:
    """Top-ups go pending -> completed after MOCK_TOPUP_DELAY_S. Emails ending in @nonmember.test -> 404.
    An msisdn ending in 0402 -> the top-up fails (declined)."""

    mode = "mock"

    def __init__(self) -> None:
        self.topups: dict[str, dict] = {}
        self.transfers: dict[str, dict] = {}

    async def lookup_member(self, email: str) -> dict:
        path = "/api/v1/organization/members/lookup"
        await chaos_gate(MODULE, "lookup_member", "GET", path)
        email = (email or "").strip().lower()
        if not email or "@" not in email or email.endswith("@nonmember.test"):
            raise await mock_error(MODULE, "GET", path, 404, "not_found", "Not a member of your organization")
        await mock_ok(MODULE, "GET", path)
        uid = "mock-m-" + hashlib.sha256(email.encode()).hexdigest()[:12]
        return {"user_id": uid, "email": email, "role": "member", "status": "active"}

    async def start_top_up(self, for_user_id: str, amount_usd, method: str = "ecocash", *, phone_number: str | None = None,
                           return_url: str | None = None, currency: str = "USD") -> dict:
        path = "/api/v1/organization/top-ups"
        await chaos_gate(MODULE, "start_top_up", "POST", path)
        if method == "paynow" and not return_url:
            raise await mock_error(MODULE, "POST", path, 400, "return_url_required", "return_url is required for paynow")
        ref = f"mock-tu-{secrets.token_hex(6)}"
        self.topups[ref] = {"reference": ref, "for_user_id": for_user_id, "amount_usd": _money(amount_usd),
                            "method": method, "t0": time.monotonic(), "created_at": now().isoformat(),
                            "fail": bool(phone_number and phone_number.endswith("0402"))}
        await mock_ok(MODULE, "POST", path, reference=ref, status=201)
        checkout = None if method == "ecocash" else f"https://mock-checkout.invalid/{ref}"
        return {"reference": ref, "status": "pending", "method": method, "for_user_id": for_user_id,
                "checkout_url": checkout, "checkout_code": None, "message": "Approve the payment on your phone (mock)"}

    async def get_top_up(self, reference: str) -> dict:
        path = f"/api/v1/organization/top-ups/{reference}"
        await chaos_gate(MODULE, "get_top_up", "GET", path, reference=reference)
        t = self.topups.get(reference)
        if t is None:
            raise await mock_error(MODULE, "GET", path, 404, "not_found", "No such payment", reference=reference)
        await mock_ok(MODULE, "GET", path, reference=reference)
        if time.monotonic() - t["t0"] < settings.mock_topup_delay_s:
            status = "pending"
        else:
            status = "failed" if t["fail"] else "completed"
        return {"reference": reference, "status": status, "for_user_id": t["for_user_id"], "email": None,
                "amount_usd": t["amount_usd"], "currency": "USD", "fx_amount": None, "method": t["method"],
                "created_at": t["created_at"], "transferred_usd": "0.00"}

    async def transfer(self, user_id: str, amount_usd, reference: str) -> dict:
        path = f"/api/v1/organization/members/{user_id}/transfers"
        await chaos_gate(MODULE, "transfer", "POST", path, reference=reference)
        prev = self.transfers.get(reference)
        if prev is not None:
            if prev["user_id"] != user_id:
                raise await mock_error(MODULE, "POST", path, 409, "wrong_member", "Reference used for another user",
                                       reference=reference)
            await mock_ok(MODULE, "POST", path, reference=reference)
            return {**prev, "new": False}
        res = {"transfer_id": f"mock-tr-{secrets.token_hex(6)}", "reference": reference, "user_id": user_id,
               "amount_usd": _money(amount_usd), "created_at": now().isoformat()}
        self.transfers[reference] = res
        await mock_ok(MODULE, "POST", path, reference=reference, status=201)
        return {**res, "new": True}

    async def org_balance(self) -> dict | None:
        return None  # mock: the treasury row (admin-set) is the balance


_mock = PaymentsMock()
_live = PaymentsLive()


def get_payments() -> PaymentsMock | PaymentsLive:
    return _live if settings.payments_provider == "caimex" else _mock


def mock_payments() -> PaymentsMock:
    """The demo pay-in for phone-only customers (PAYMENTS_PROVIDER=mock, and non-members)."""
    return _mock
