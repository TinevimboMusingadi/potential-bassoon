"""Agent Store: list, detail, buy → approve → ledger, activate, developer console, privacy of system_prompt_addon."""
from app.agentstore.hooks import active_agent_addon, addon_prompt_block
from app.money.ledger import acct

SLUG = "fundi-phone-doctor"  # 200 AIT one-time
ADDON_MARK = "a careful phone technician"


def _login(client, phone: str, name: str = "") -> dict:
    r = client.post("/auth/login", json={"phone": phone, "pin": "1234", "name": name})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def _no_addon(obj) -> None:
    assert "system_prompt_addon" not in str(obj)
    assert ADDON_MARK not in str(obj)


def test_list_and_detail_hide_prompt(client):
    r = client.get("/agent-store")
    assert r.status_code == 200
    body = r.json()
    assert len(body["agents"]) >= 10
    assert {"Language", "Business", "Farming", "Education", "Finance", "Tech"} <= set(body["categories"])
    _no_addon(body)
    for a in body["agents"]:
        assert 150 <= a["price_ait"] <= 1500
        assert a["developer_name"]

    lang = client.get("/agent-store", params={"category": "Language"}).json()["agents"]
    assert lang and all(a["category"] == "Language" for a in lang)
    hits = client.get("/agent-store", params={"q": "shona"}).json()["agents"]
    assert any(a["slug"] == "sekuru-shona" for a in hits)

    d = client.get(f"/agent-store/{SLUG}")
    assert d.status_code == 200
    _no_addon(d.json())
    assert d.json()["sample_prompts"] and d.json()["skills"]
    assert client.get("/agent-store/nope").status_code == 404


def test_buy_needs_auth(client):
    assert client.post(f"/agent-store/{SLUG}/buy").status_code == 401


def test_buy_approve_moves_ledger_and_activate(client):
    h = _login(client, "+263771555001", "Rudo")
    before = client.get("/wallet", headers=h).json()["balance"]
    listing = client.get(f"/agent-store/{SLUG}").json()
    price, installs0 = listing["price_ait"], listing["installs"]

    r = client.post(f"/agent-store/{SLUG}/buy", headers=h)
    assert r.status_code == 200, r.text
    out = r.json()
    _no_addon(out)
    pid = out["purchase"]["id"]
    assert out["approval"]["kind"] == "agent" and out["approval"]["status"] == "pending"
    assert out["purchase"]["amount"] == price
    # nothing moved yet: buying only asks for approval
    assert client.get("/wallet", headers=h).json()["balance"] == before
    # repeat buy while pending is idempotent
    again = client.post(f"/agent-store/{SLUG}/buy", headers=h).json()
    assert again["purchase"]["id"] == pid and again["idempotent"] is True
    # not installed yet → cannot activate
    assert client.post(f"/me/agents/{SLUG}/activate", headers=h).status_code == 403

    # someone else cannot approve it
    other = _login(client, "+263771555002")
    assert client.post(f"/approvals/agent/{pid}", json={"decision": "approve"}, headers=other).status_code == 404

    dev_h = _login(client, "+263776000004")  # Victoria Falls Digital
    dev_before = client.get("/developer/agents", headers=dev_h).json()

    a = client.post(f"/approvals/agent/{pid}", json={"decision": "approve"}, headers=h)
    assert a.status_code == 200, a.text
    assert a.json()["status"] == "approved" and a.json()["purchase"]["status"] == "installed"
    assert client.get("/wallet", headers=h).json()["balance"] == before - price
    # idempotent approve, conflicting reject
    assert client.post(f"/approvals/agent/{pid}", json={"decision": "approve"}, headers=h).json()["idempotent"] is True
    assert client.post(f"/approvals/agent/{pid}", json={"decision": "reject"}, headers=h).status_code == 409

    fee = round(price * 0.03)
    dev_after = client.get("/developer/agents", headers=dev_h).json()
    assert dev_after["earnings_ait"] - dev_before["earnings_ait"] == price - fee
    assert dev_after["account"] == acct.developer(dev_after["account"].split(":")[1])
    mine = next(x for x in dev_after["agents"] if x["slug"] == SLUG)
    assert mine["system_prompt_addon"]  # the developer can read back their own prompt
    assert client.get(f"/agent-store/{SLUG}").json()["installs"] == installs0 + 1

    v = client.get("/ledger/verify").json()
    assert v["ok"] is True and v["zero_sum"] is True
    led = client.get("/ledger", headers=h).json()
    types = {e["type"] for e in led}
    assert {"AGENT_SALE", "COMMISSION"} <= types

    # already owned
    assert client.post(f"/agent-store/{SLUG}/buy", headers=h).status_code == 409

    me = client.get("/me/agents", headers=h).json()
    assert [x["agent"]["slug"] for x in me["agents"]] == [SLUG] and me["active"] is None
    _no_addon(me)

    assert client.portal.call(active_agent_addon, (me["agents"][0]["agent"]["developer"]["id"])) is None
    act = client.post(f"/me/agents/{SLUG}/activate", headers=h)
    assert act.status_code == 200 and act.json()["active"] == SLUG
    assert client.get("/me/agents", headers=h).json()["active"] == SLUG

    uid = client.get("/auth/me", headers=h).json()["id"]
    addon = client.portal.call(active_agent_addon, (uid))
    assert addon and addon["name"] == "Fundi Phone Doctor" and ADDON_MARK in addon["system_prompt_addon"]
    assert ADDON_MARK in addon_prompt_block(addon)

    assert client.post("/me/agents/deactivate", headers=h).json()["active"] is None
    assert client.portal.call(active_agent_addon, (uid)) is None


def test_reject_moves_nothing(client):
    h = _login(client, "+263771555003")
    before = client.get("/wallet", headers=h).json()["balance"]
    pid = client.post("/agent-store/smart-shopper-zw/buy", headers=h).json()["purchase"]["id"]
    r = client.post(f"/approvals/agent/{pid}", json={"decision": "reject"}, headers=h)
    assert r.json()["status"] == "rejected"
    assert client.get("/wallet", headers=h).json()["balance"] == before
    assert client.get("/me/agents", headers=h).json()["agents"] == []


def test_insufficient_funds(client):
    h = _login(client, "+263771555004")
    # spend the welcome AIT down below the wedding planner price (1500 > 1000 welcome)
    r = client.post("/agent-store/roora-and-wedding-planner/buy", headers=h)
    assert r.status_code == 402


def test_developer_publish_and_update(client):
    h = _login(client, "+263771555005", "Tafara")
    body = {"name": "Kombi Route Guru", "tagline": "Which kombi to Chitungwiza?", "category": "Tech", "price_ait": 180,
            "system_prompt_addon": "SECRET-ROUTE-PROMPT", "skills": ["Routes"], "sample_prompts": ["How do I get to Mbare?"]}
    r = client.post("/developer/agents", json=body, headers=h)
    assert r.status_code == 200, r.text
    slug = r.json()["slug"]
    assert slug == "kombi-route-guru"
    pub = client.get(f"/agent-store/{slug}").json()
    assert "SECRET-ROUTE-PROMPT" not in str(pub) and pub["developer_name"] == "Tafara"
    assert "SECRET-ROUTE-PROMPT" not in str(client.get("/agent-store").json())

    u = client.put(f"/developer/agents/{slug}", json={"price_ait": 220, "pricing": "monthly"}, headers=h)
    assert u.status_code == 200 and u.json()["price_ait"] == 220
    other = _login(client, "+263771555006")
    assert client.put(f"/developer/agents/{slug}", json={"price_ait": 10}, headers=other).status_code == 403
    assert client.post(f"/agent-store/{slug}/buy", headers=h).status_code == 409  # own agent
    mine = client.get("/developer/agents", headers=h).json()
    assert [a["slug"] for a in mine["agents"]] == [slug] and mine["sales"] == 0
    assert client.post("/developer/agents", json={**body, "price_ait": 0}, headers=h).status_code == 422
