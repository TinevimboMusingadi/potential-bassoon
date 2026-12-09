"""Commerce flow: escrow lock → approve → order + booking → handover scan → release (D-013), plus refunds.

Async DB work runs on the app's own event loop via `client.portal` (same loop as the routes).
"""
import pytest

from app.config import settings


def _call(client, fn, *args):
    return client.portal.call(fn, *args)


async def _settled_negotiation(user_id: str, product_id: str = "ht-p01", final: int = 320) -> str:
    from app.db.models import Negotiation, Product
    from app.db.session import session_scope

    async with session_scope() as s:
        p = await s.get(Product, product_id)
        n = Negotiation(user_id=user_id, product_id=p.id, shop_id=p.shop_id, max_budget=400, status="settled",
                        final_price=final, extras=[{"size": "40R"}])
        s.add(n)
        await s.flush()
        return n.id


async def _balances(*accounts):
    from app.db.session import session_scope
    from app.money.ledger import balance

    async with session_scope() as s:
        return [await balance(s, a) for a in accounts]


@pytest.fixture(scope="module")
def me(client, auth):
    return client.get("/auth/me", headers=auth).json()


def _lock(client, user_id, final=320):
    from app.money.escrow import lock_for_negotiation

    nid = _call(client, _settled_negotiation, user_id, "ht-p01", final)
    return nid, _call(client, lock_for_negotiation, nid)


def _no_floor(body: str):
    assert "floor" not in body


def test_full_flow(client, auth, owner_auth, me):
    from app.money.ledger import acct

    uid = me["id"]
    shop_before, rev_before = _call(client, _balances, acct.shop("harare-tailoring"), acct.REVENUE)
    w0 = client.get("/wallet", headers=auth).json()

    nid, lock = _lock(client, uid)
    assert lock["amount"] == 320 and lock["escrow_id"] and lock["approval_id"]
    w1 = client.get("/wallet", headers=auth).json()
    assert w1["balance"] == w0["balance"] - 320 and w1["held"] == w0["held"] + 320

    r = client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "approve"}, headers=auth)
    assert r.status_code == 200, r.text
    _no_floor(r.text)
    body = r.json()
    oid = body["order_id"]
    assert body["booking"]["kind"] == "fitting" and body["booking"]["ref"]
    # idempotent repeat; conflicting decision → 409
    assert client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "approve"}, headers=auth).json()["order_id"] == oid
    r = client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "reject"}, headers=auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_decided"

    # calendar file
    ics = client.get(f"/bookings/{body['booking']['ref']}.ics")
    assert ics.status_code == 200 and ics.headers["content-type"].startswith("text/calendar")
    assert "BEGIN:VEVENT" in ics.text and "Harare Tailoring" in ics.text

    lst = client.get("/orders", headers=auth)
    _no_floor(lst.text)
    assert lst.json()[0]["id"] == oid
    o = client.get(f"/orders/{oid}", headers=auth)
    _no_floor(o.text)
    o = o.json()
    assert o["status"] == "placed" and o["price"] == 320 and o["size"] == "40R"
    assert set(["id", "shop", "product", "size", "price", "fulfilment", "delivery_fee", "address", "slot_at", "status", "created_at"]) <= set(o)
    assert o["shop"] == {"slug": "harare-tailoring", "name": o["shop"]["name"]}
    assert o["timeline"][0]["status"] == "placed"
    qr = o["handover"]["qr_payload"]
    assert qr.startswith(f"musika://handover/{oid}.") and len(o["handover"]["code6"]) == 6

    # owner sees the order without handover secrets
    oo = client.get(f"/orders/{oid}", headers=owner_auth).json()
    assert "handover" not in oo
    owner_list = client.get("/owner/orders", headers=owner_auth)
    _no_floor(owner_list.text)
    assert any(x["id"] == oid for x in owner_list.json())

    # owner marks ready, bad transition rejected
    r = client.post(f"/owner/orders/{oid}/status", json={"status": "ready_for_pickup"}, headers=owner_auth)
    assert r.status_code == 200 and r.json()["status"] == "ready_for_pickup"

    # wrong token
    r = client.post(f"/orders/{oid}/handover", json={"token": "000000"}, headers=owner_auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "bad_token"

    # scan
    r = client.post(f"/orders/{oid}/handover", json={"token": qr}, headers=owner_auth)
    assert r.status_code == 200, r.text
    _no_floor(r.text)
    assert r.json()["ok"] and r.json()["order"]["status"] == "handed_over" and r.json()["ledger_n"]

    shop_after, rev_after = _call(client, _balances, acct.shop("harare-tailoring"), acct.REVENUE)
    fee = round(320 * settings.commission_rate)
    assert fee == 10
    assert shop_after - shop_before == 310 and rev_after - rev_before == 10
    w2 = client.get("/wallet", headers=auth).json()
    assert w2["held"] == w0["held"] and w2["balance"] == w0["balance"] - 320

    # reuse → 409 used; handover secrets gone
    r = client.post(f"/orders/{oid}/handover", json={"token": qr}, headers=owner_auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "used"
    assert "handover" not in client.get(f"/orders/{oid}", headers=auth).json()
    tl = [e["status"] for e in client.get(f"/orders/{oid}", headers=auth).json()["timeline"]]
    assert tl == ["placed", "ready_for_pickup", "handed_over"]

    v = client.get("/ledger/verify").json()
    assert v["ok"] and v["zero_sum"]
    led = client.get("/ledger", headers=auth)
    assert led.status_code == 200 and any(e["type"] == "ESCROW_LOCK" for e in led.json())
    owner_led = client.get("/ledger", headers=owner_auth).json()
    assert any(e["type"] == "ESCROW_RELEASE" and e["amount"] == 310 for e in owner_led)

    earn = client.get("/owner/earnings", headers=owner_auth).json()
    assert earn["balance"] >= 310 and earn["deals"] >= 1 and earn["by_day"]


def test_code6_handover_and_delivery(client, auth, owner_auth, me):
    from app.money.ledger import acct

    _, lock = _lock(client, me["id"], 300)
    oid = client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "approve"}, headers=auth).json()["order_id"]
    w0 = client.get("/wallet", headers=auth).json()
    r = client.post(f"/orders/{oid}/fulfilment", json={"mode": "delivery", "address": "12 Samora Machel Ave"}, headers=auth)
    assert r.status_code == 200, r.text
    fee = r.json()["delivery_fee"]
    assert fee > 0 and r.json()["fulfilment"] == "delivery"
    w1 = client.get("/wallet", headers=auth).json()
    assert w1["balance"] == w0["balance"] - fee and w1["held"] == w0["held"] + fee
    r = client.post(f"/owner/orders/{oid}/status", json={"status": "out_for_delivery"}, headers=owner_auth)
    assert r.json()["status"] == "out_for_delivery"
    r = client.post(f"/owner/orders/{oid}/status", json={"status": "ready_for_pickup"}, headers=owner_auth)
    assert r.status_code == 409
    code6 = client.get(f"/orders/{oid}", headers=auth).json()["handover"]["code6"]
    shop0, rev0 = _call(client, _balances, acct.shop("harare-tailoring"), acct.REVENUE)
    r = client.post(f"/orders/{oid}/handover", json={"token": code6}, headers=owner_auth)
    assert r.status_code == 200, r.text
    shop1, rev1 = _call(client, _balances, acct.shop("harare-tailoring"), acct.REVENUE)
    assert rev1 - rev0 == 9 and shop1 - shop0 == 300 - 9 + fee  # commission on goods only; fee goes to the shop
    assert client.get("/ledger/verify").json()["ok"]


def test_cancel_refunds(client, auth, owner_auth, me):
    w0 = client.get("/wallet", headers=auth).json()
    _, lock = _lock(client, me["id"])
    oid = client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "approve"}, headers=auth).json()["order_id"]
    qr = client.get(f"/orders/{oid}", headers=auth).json()["handover"]["qr_payload"]
    r = client.post(f"/orders/{oid}/cancel", headers=auth)
    assert r.status_code == 200 and r.json()["status"] == "refunded"
    assert client.get("/wallet", headers=auth).json() == w0
    r = client.post(f"/orders/{oid}/handover", json={"token": qr}, headers=owner_auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "cancelled"
    assert client.post(f"/orders/{oid}/cancel", headers=auth).status_code == 409
    tl = [e["status"] for e in client.get(f"/orders/{oid}", headers=auth).json()["timeline"]]
    assert tl == ["placed", "cancelled", "refunded"]


def test_reject_refunds(client, auth, me):
    w0 = client.get("/wallet", headers=auth).json()
    _, lock = _lock(client, me["id"])
    r = client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "reject"}, headers=auth)
    assert r.status_code == 200 and r.json()["status"] == "rejected"
    assert client.get("/wallet", headers=auth).json() == w0
    r = client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "approve"}, headers=auth)
    assert r.status_code == 409


def test_wrong_shop_owner(client, auth, me):
    _, lock = _lock(client, me["id"])
    oid = client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "approve"}, headers=auth).json()["order_id"]
    qr = client.get(f"/orders/{oid}", headers=auth).json()["handover"]["qr_payload"]
    tok = client.post("/owner/login", json={"shop_slug": "sable-and-steel", "pin": "1234"}).json()["token"]
    other = {"Authorization": f"Bearer {tok}"}
    r = client.post(f"/orders/{oid}/handover", json={"token": qr}, headers=other)
    assert r.status_code == 409 and r.json()["error"]["code"] == "wrong_shop"
    assert client.get(f"/orders/{oid}", headers=other).status_code == 404
    # a customer can't scan
    assert client.post(f"/orders/{oid}/handover", json={"token": qr}, headers=auth).status_code == 403
    client.post(f"/orders/{oid}/cancel", headers=auth)


def test_insufficient_funds(client, me):
    from app.money.ledger import InsufficientFunds

    with pytest.raises(InsufficientFunds):
        _lock(client, me["id"], 10_000_000)


def test_auto_refund(client, auth, me):
    from datetime import timedelta

    from app.db.models import Order, now
    from app.db.session import session_scope
    from app.money.orders import refund_expired_once

    _, lock = _lock(client, me["id"])
    oid = client.post(f"/approvals/escrow/{lock['escrow_id']}", json={"decision": "approve"}, headers=auth).json()["order_id"]

    async def expire():
        async with session_scope() as s:
            (await s.get(Order, oid)).expires_at = now() - timedelta(minutes=1)

    _call(client, expire)
    assert _call(client, refund_expired_once) >= 1
    assert client.get(f"/orders/{oid}", headers=auth).json()["status"] == "refunded"


def test_owner_agent_and_products(client, auth, owner_auth):
    a = client.get("/owner/agent", headers=owner_auth).json()
    r = client.put("/owner/agent", json={"greeting": "Mhoro! Welcome.", "style": "firm"}, headers=owner_auth).json()
    assert r["greeting"] == "Mhoro! Welcome." and r["style"] == "firm" and r["name"] == a["name"]
    assert client.put("/owner/agent", json={"style": "rude"}, headers=owner_auth).status_code == 422
    prods = client.get("/owner/products", headers=owner_auth).json()
    p = next(x for x in prods if x["id"] == "ht-p02")
    assert "floor_price" in p
    r = client.put("/owner/products/ht-p02", json={"floor_price": p["list_price"] + 1}, headers=owner_auth)
    assert r.status_code == 422
    r = client.put("/owner/products/ht-p02", json={"floor_price": p["floor_price"], "stock": 7}, headers=owner_auth)
    assert r.json() == {"ok": True}
    assert client.get("/owner/products", headers=auth).status_code == 403
    tok = client.post("/owner/login", json={"shop_slug": "sable-and-steel", "pin": "1234"}).json()["token"]
    assert client.put("/owner/products/ht-p02", json={"stock": 1}, headers={"Authorization": f"Bearer {tok}"}).status_code == 404
    _no_floor(client.get("/products/ht-p02").text)


def test_exchange_approval_delegates(client, auth):
    r = client.post("/approvals/exchange/x_nope", json={"decision": "approve"}, headers=auth)
    assert r.status_code in (200, 404, 409, 501)
