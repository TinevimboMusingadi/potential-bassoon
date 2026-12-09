"""RAIL: exchange (plan / credit / fuel), chaos refunds, treasury guard. Mock mode, no network."""
import time
import uuid

import pytest

from app.config import settings


@pytest.fixture(autouse=True)
def _rail_mock(monkeypatch):
    monkeypatch.setattr(settings, "fuel_live_probe", False)
    monkeypatch.setattr(settings, "agent_keys_mode", "mock")
    monkeypatch.setattr(settings, "exchange_mode", "mock")
    monkeypatch.setattr(settings, "payments_provider", "mock")
    monkeypatch.setattr(settings, "mock_topup_delay_s", 0.0)
    from app.services.caimex.base import clear_chaos

    clear_chaos()  # other suites (e.g. /admin/demo/chaos tests) may leave a one-shot failure armed


def call(client, fn, *args, **kw):
    """Run a coroutine on the app's own event loop (same loop as the DB engine used by requests)."""
    import functools

    return client.portal.call(functools.partial(fn, *args, **kw))


@pytest.fixture
def admin(client):
    r = client.post("/auth/login", json={"phone": "+263770000000", "pin": settings.admin_pin})
    h = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.put("/admin/treasury", json={"caimex_balance_usd": "1000.00", "reserved_usd": "0"}, headers=h).status_code == 200
    return h


def new_customer(client):
    phone = "+26377" + str(uuid.uuid4().int)[:7]
    r = client.post("/auth/login", json={"phone": phone, "pin": "1234", "name": "Rail Test"})
    body = r.json()
    return {"Authorization": f"Bearer {body['token']}"}, body["user"]["id"], body["token"]


def approve(client, headers, order_id, user_id):
    from app.money import exchange

    r = client.post(f"/approvals/exchange/{order_id}", json={"decision": "approve"}, headers=headers)
    if r.status_code in (404, 405) and r.json().get("error", {}).get("code") == "http_error":
        return call(client, exchange.on_approval, order_id, "approve", user_id)  # COMMERCE route not there yet
    assert r.status_code == 200, r.text
    return r.json()


def drain(client, order_id, headers, want=("completed", "refunded"), timeout=5.0):
    from app.money import outbox

    t0 = time.time()
    while time.time() - t0 < timeout:
        call(client, outbox.run_pending_once, ignore_schedule=True)
        st = client.get(f"/exchange/orders/{order_id}", headers=headers).json()
        if st["status"] in want:
            return st
        time.sleep(0.05)
    return st


def ledger_ok(client):
    from app.money.ledger import ledger_tx, verify

    async def _v():
        async with ledger_tx() as s:
            return await verify(s)

    return call(client, _v)


def bal(client, account):
    from app.db.session import session_scope
    from app.money.ledger import balance

    async def _b():
        async with session_scope() as s:
            return await balance(s, account)

    return call(client, _b)


def events(client, token, room, types):
    rows = client.get("/events", params={"room": room, "since": 0, "token": token}).json()
    return [e for e in rows if e["type"] in types]


def test_plans_have_ait_cost(client):
    plans = client.get("/exchange/plans").json()
    starter = next(p for p in plans if p["slug"] == "starter")
    assert starter["price_usd"] == "5.00" and starter["ait_cost"] == 525  # ceil(5 / 0.01 × 1.05)
    assert any(p["is_package"] for p in plans)


def test_plan_exchange_happy_path(client, admin):
    from app.money.ledger import acct

    h, uid, token = new_customer(client)
    q = client.post("/exchange/quote", json={"kind": "plan", "plan": "starter"}, headers=h).json()
    assert q["ait_cost"] == 525 and q["price_usd"] == "5.00" and q["expires_at"]
    o = client.post("/exchange/orders", json={"quote_id": q["quote_id"]}, headers=h).json()
    assert o["order_id"] == q["quote_id"] and o["status"] == "approval"
    assert bal(client, acct.wallet(uid)) == 1000  # nothing moves before the human approves
    ev = events(client, token, f"user:{uid}", {"approval.requested"})
    assert ev and ev[-1]["data"]["kind"] == "exchange" and ev[-1]["data"]["ref_id"] == o["order_id"]

    burn0, rev0 = bal(client, acct.BURN), bal(client, acct.REVENUE)
    res = approve(client, h, o["order_id"], uid)
    assert res["ok"]
    assert bal(client, acct.wallet(uid)) == 475
    assert bal(client, acct.exchange_hold(acct.wallet(uid))) == 525

    st = drain(client, o["order_id"], h)
    assert st["status"] == "completed", st
    assert st["caimex_ref"] and st["plan"]["slug"] == "starter"
    assert bal(client, acct.exchange_hold(acct.wallet(uid))) == 0
    assert bal(client, acct.BURN) - burn0 == 500
    assert bal(client, acct.REVENUE) - rev0 == 25
    statuses = [e["data"]["status"] for e in events(client, token, f"user:{uid}", {"exchange.status"})
                if e["data"]["order_id"] == o["order_id"]]
    assert statuses[-3:] == ["held", "purchasing", "completed"]
    acc = events(client, token, f"user:{uid}", {"caimex.account"})
    assert acc and acc[-1]["data"]["status"] == "created"
    v = ledger_ok(client)
    assert v["ok"] and v["zero_sum"]
    # approving again is a no-op
    assert approve(client, h, o["order_id"], uid)["status"] == "completed"
    assert bal(client, acct.wallet(uid)) == 475


def test_chaos_402_refunds(client, admin):
    from app.money.ledger import acct
    from app.services.caimex.base import arm_chaos, clear_chaos

    h, uid, token = new_customer(client)
    q = client.post("/exchange/quote", json={"kind": "plan", "plan": "starter"}, headers=h).json()
    client.post("/exchange/orders", json={"quote_id": q["quote_id"]}, headers=h)
    arm_chaos("provisioning.purchase:402")
    try:
        approve(client, h, q["quote_id"], uid)
        st = drain(client, q["quote_id"], h)
    finally:
        clear_chaos()
    assert st["status"] == "refunded" and "402" in st["error"]
    assert bal(client, acct.wallet(uid)) == 1000
    assert bal(client, acct.exchange_hold(acct.wallet(uid))) == 0
    statuses = [e["data"]["status"] for e in events(client, token, f"user:{uid}", {"exchange.status"})]
    assert statuses[-2:] == ["failed", "refunded"]
    assert ledger_ok(client)["ok"]


def test_reject_moves_nothing(client, admin):
    from app.money import exchange
    from app.money.ledger import acct

    h, uid, _ = new_customer(client)
    q = client.post("/exchange/quote", json={"kind": "plan", "plan": "boost-1"}, headers=h).json()
    client.post("/exchange/orders", json={"quote_id": q["quote_id"]}, headers=h)
    r = call(client, exchange.on_approval, q["quote_id"], "reject", uid)
    assert r["status"] == "rejected"
    assert bal(client, acct.wallet(uid)) == 1000


def test_idempotent_purchase_reference(client):
    from app.services.caimex.base import CaimexError
    from app.services.caimex.provisioning import ProvisioningMock

    p = ProvisioningMock()
    u = call(client, p.create_user, "+263771239876")
    again = call(client, p.create_user, "+263771239876")
    assert u["created"] and not again["created"] and again["user_id"] == u["user_id"]
    a = call(client, p.purchase, u["user_id"], "boost-1", "REF-1")
    b = call(client, p.purchase, u["user_id"], "boost-1", "REF-1")
    assert a["new"] is True and b["new"] is False and a["purchase_id"] == b["purchase_id"]
    assert len(p.purchases) == 1  # charged once
    other = call(client, p.create_user, "+263771239877")
    with pytest.raises(CaimexError) as e:
        call(client, p.purchase, other["user_id"], "boost-1", "REF-1")
    assert e.value.status == 409
    call(client, p.purchase, u["user_id"], "starter", "REF-2")
    with pytest.raises(CaimexError) as e:
        call(client, p.purchase, u["user_id"], "starter", "REF-3")
    assert e.value.code == "already_on_plan"
    with pytest.raises(CaimexError) as e:
        call(client, p.create_user, "+263771230409")
    assert e.value.status == 409 and e.value.code == "account_exists"


def _fund_shop(client, shop_id, ait):
    from app.money.ledger import acct, ledger_tx, transfer

    async def _f():
        async with ledger_tx() as s:
            await transfer(s, "MINT", acct.BACKING, acct.shop(shop_id), ait, memo="test earnings")

    call(client, _f)


def test_refuel_raises_budget_and_burns(client, admin, owner_auth):
    from app.money import fuel
    from app.money.ledger import acct
    from app.services.caimex.keys import get_keys

    shop = "harare-tailoring"
    _fund_shop(client, shop, 300)
    before = client.get("/agents/fuel", headers=owner_auth).json()
    assert before["agent_type"] == "sales" and before["agent_ref"] == shop
    call(client, fuel.record_cost, "sales", shop, 0.17)
    mid = client.get("/agents/fuel", headers=owner_auth).json()
    assert float(before["remaining_usd"]) - float(mid["remaining_usd"]) == pytest.approx(0.17, abs=0.011)

    shop0, burn0, rev0 = bal(client, acct.shop(shop)), bal(client, acct.BURN), bal(client, acct.REVENUE)
    r = client.post(f"/agents/sales/{shop}/refuel", json={"ait": 200}, headers=owner_auth)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["status"] == "completed" and out["kind"] == "fuel" and out["usd"] == "1.90"
    assert float(out["fuel"]["remaining_usd"]) == pytest.approx(float(mid["remaining_usd"]) + 1.90, abs=0.011)
    assert bal(client, acct.shop(shop)) == shop0 - 200
    assert bal(client, acct.BURN) - burn0 == 190 and bal(client, acct.REVENUE) - rev0 == 10
    key_id = f"mock-sales-{shop}"
    assert get_keys().keys[key_id]["limit"] == out["fuel"]["budget_usd"]
    assert ledger_ok(client)["ok"]
    # a customer can't refuel a shop's agent
    h, uid, _ = new_customer(client)
    assert client.post(f"/agents/sales/{shop}/refuel", json={"ait": 50}, headers=h).status_code == 403
    assert client.get("/agents/fuel", params={"agent_type": "sales", "agent_ref": shop}, headers=h).status_code == 403
    # but can refuel their own concierge from their wallet
    r = client.post(f"/agents/customer/{uid}/refuel", json={"ait": 100}, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "completed"
    assert bal(client, acct.wallet(uid)) == 900


def test_owner_credit_cashout(client, admin):
    from app.money.ledger import acct

    shops = client.get("/shops").json()
    slug = shops[1]["slug"]
    r = client.post("/owner/login", json={"shop_slug": slug, "pin": "1234"})
    h = {"Authorization": f"Bearer {r.json()['token']}"}
    _fund_shop(client, slug, 500)
    assert client.post("/exchange/quote", json={"kind": "credit", "ait": 400}, headers=h).json()["error"]["code"] == "email_required"
    q = client.post("/exchange/quote", json={"kind": "credit", "ait": 400, "email": "owner@example.com"}, headers=h).json()
    assert q["usd"] == "3.80"
    o = client.post("/exchange/orders", json={"quote_id": q["quote_id"]}, headers=h).json()
    approve(client, h, o["order_id"], r.json()["user"]["id"])
    st = drain(client, o["order_id"], h)
    assert st["status"] == "completed" and st["caimex_ref"].startswith("mock-tr-")
    assert bal(client, acct.shop(slug)) == 100


def test_daily_limit(client, admin):
    h, uid, _ = new_customer(client)
    for _ in range(2):
        q = client.post("/exchange/quote", json={"kind": "plan", "plan": "boost-1"}, headers=h).json()
        client.post("/exchange/orders", json={"quote_id": q["quote_id"]}, headers=h)
        approve(client, h, q["quote_id"], uid)
    q = client.post("/exchange/quote", json={"kind": "plan", "plan": "boost-1"}, headers=h).json()
    r = client.post("/exchange/orders", json={"quote_id": q["quote_id"]}, headers=h)
    assert r.status_code == 429 and r.json()["error"]["code"] == "exit_limit"


def test_treasury_guard_pauses_exits(client, admin):
    h, uid, _ = new_customer(client)
    q = client.post("/exchange/quote", json={"kind": "plan", "plan": "starter"}, headers=h).json()
    client.post("/exchange/orders", json={"quote_id": q["quote_id"]}, headers=h)
    client.put("/admin/treasury", json={"caimex_balance_usd": "4.00"}, headers=admin)
    snap = client.get("/admin/treasury", headers=admin).json()
    assert snap["exits_paused"] is True and "recent_caimex_audit" in snap and "circulating_ait" in snap
    r = client.post("/exchange/quote", json={"kind": "plan", "plan": "starter"}, headers=h)
    assert r.status_code == 503 and r.json()["error"]["code"] == "exchange_paused"
    from app.money import exchange
    from app.errors import ApiError

    with pytest.raises(ApiError) as e:
        call(client, exchange.on_approval, q["quote_id"], "approve", uid)
    assert e.value.code == "exchange_paused"
    # just above the watermark but the exit would cross it
    client.put("/admin/treasury", json={"caimex_balance_usd": "9.00"}, headers=admin)
    with pytest.raises(ApiError):
        call(client, exchange.on_approval, q["quote_id"], "approve", uid)
    client.put("/admin/treasury", json={"caimex_balance_usd": "1000.00"}, headers=admin)
    assert call(client, exchange.on_approval, q["quote_id"], "approve", uid)["status"] == "held"
    assert client.get("/admin/treasury", headers=h).status_code == 403


def test_quote_preview_is_read_only(client):
    from app.money import exchange

    h, uid, _ = new_customer(client)
    p = call(client, exchange.quote_preview, uid)
    assert p["plan"]["slug"] == "starter" and p["ait_cost"] == 525 and p["can_afford"] and p["balance"] == 1000
    b = call(client, exchange.quote_preview, uid, "builder")
    assert b["plan"]["slug"] == "builder" and b["ait_cost"] == 1575 and not b["can_afford"]
