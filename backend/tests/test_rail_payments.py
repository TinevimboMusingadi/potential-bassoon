"""RAIL: top-up mints exactly once, onboarding, live key-info probe (RUN_LIVE=1 only)."""
import os

import pytest

from app.config import settings
from tests.test_rail_exchange import _rail_mock, admin, bal, call, events, ledger_ok, new_customer  # noqa: F401


def test_topup_mints_once(client, admin):  # noqa: F811
    from app.money import outbox
    from app.money.ledger import acct

    for _ in range(3):  # finish exits left held by earlier tests so the treasury only moves by this pay-in
        call(client, outbox.run_pending_once, ignore_schedule=True)
    h, uid, token = new_customer(client)
    r = client.post("/payments/topup", json={"usd": "5.00", "method": "ecocash", "msisdn": "+263771234567"}, headers=h)
    assert r.status_code == 200, r.text
    inv = r.json()
    assert inv["status"] == "pending" and inv["ait"] == 500
    snap0 = client.get("/admin/treasury", headers=admin).json()
    paid = client.get(f"/payments/invoices/{inv['invoice_id']}", headers=h).json()
    assert paid["status"] == "paid"
    for _ in range(3):  # polls and the outbox job never mint twice
        assert client.get(f"/payments/invoices/{inv['invoice_id']}", headers=h).json()["status"] == "paid"
        call(client, outbox.run_pending_once, ignore_schedule=True)
    assert bal(client, acct.wallet(uid)) == 1500
    snap1 = client.get("/admin/treasury", headers=admin).json()
    assert float(snap1["caimex_balance_usd"]) - float(snap0["caimex_balance_usd"]) == pytest.approx(5.0)
    ev = events(client, token, f"user:{uid}", {"payment.paid"})
    assert len(ev) == 1 and ev[0]["data"] == {"invoice_id": inv["invoice_id"], "usd": "5.00", "ait": 500}
    assert ledger_ok(client)["ok"]
    # someone else can't read it
    h2, _, _ = new_customer(client)
    assert client.get(f"/payments/invoices/{inv['invoice_id']}", headers=h2).status_code == 404


def test_topup_declined(client):
    h, uid, _ = new_customer(client)
    inv = client.post("/payments/topup", json={"usd": 2, "method": "ecocash", "msisdn": "+263771230402"}, headers=h).json()
    assert client.get(f"/payments/invoices/{inv['invoice_id']}", headers=h).json()["status"] == "failed"


def test_caimex_provider_needs_member(client, monkeypatch):
    monkeypatch.setattr(settings, "payments_provider", "caimex")
    h, _, _ = new_customer(client)
    r = client.post("/payments/topup", json={"usd": "5", "msisdn": "+263771234567"}, headers=h)
    assert r.status_code == 400 and r.json()["error"]["code"] == "member_required"


def test_onboard_creates_caimex_account(client):
    h, uid, token = new_customer(client)
    r = client.post("/onboard", json={"phone": "+263779991111", "name": "Chipo"}, headers=h).json()
    assert r["caimex"]["status"] == "created" and r["caimex"]["credentials_sent"] is True
    assert r["user"]["name"] == "Chipo"
    assert events(client, token, f"user:{uid}", {"caimex.account"})[-1]["data"]["status"] == "created"
    assert client.post("/onboard/resend", headers=h).json() == {"credentials_sent": True}


def test_onboard_exists_elsewhere(client):
    h, uid, _ = new_customer(client)
    r = client.post("/onboard", json={"phone": "+263779990409", "name": "Taken"}, headers=h).json()
    assert r["caimex"]["status"] == "exists_elsewhere"
    q = client.post("/exchange/quote", json={"kind": "plan", "plan": "starter"}, headers=h)
    assert q.status_code == 409 and q.json()["error"]["code"] == "account_exists"


@pytest.mark.skipif(os.environ.get("RUN_LIVE") != "1", reason="live Caimex call; set RUN_LIVE=1")
def test_live_key_info(client):
    from app.services.caimex.keys import KeysLive

    info = call(client, KeysLive().key_info, settings.caimex_api_key)
    assert "can_spend" in info and "data" in info
