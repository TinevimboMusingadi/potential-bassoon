"""Stop everywhere + the shop owner joining a live negotiation + pending approvals list (AGENTUX)."""
import json
import random
import time

import pytest

from app.negotiation.engine import Engine, run_to_end
from app.services.caimex import llm

PHONE = "+263778880077"


class QuietLLM:
    async def chat(self, messages, **kw):
        return llm.ChatResult(text="{}" if kw.get("json") else "Eish, 99999?", message={})

    async def stream_chat(self, messages, **kw):
        import asyncio

        for part in ["Mhoro! ", "Let me ", "look ", "around ", "for ", "you ", "slowly."]:
            await asyncio.sleep(0.4)
            yield {"type": "delta", "text": part}
        yield {"type": "done", "text": "", "message": {"role": "assistant", "content": "x"}, "tool_calls": [], "model": "fake",
               "cost_usd": 0.0}

    async def embed(self, texts, **kw):
        raise llm.LLMError("offline")


@pytest.fixture
def quiet_llm(monkeypatch):
    f = QuietLLM()
    monkeypatch.setattr(llm, "chat", f.chat)
    monkeypatch.setattr(llm, "stream_chat", f.stream_chat)
    monkeypatch.setattr(llm, "embed", f.embed)
    return f


@pytest.fixture(scope="module")
def me(client):
    r = client.post("/auth/login", json={"phone": PHONE, "pin": "1234", "name": "UX Test"})
    tok = r.json()["token"]
    return {"token": tok, "id": r.json()["user"]["id"], "h": {"Authorization": f"Bearer {tok}"}}


@pytest.fixture
def slow_director():
    from app.negotiation import director

    director.DIRECTOR_TIMEOUT_SCALE, director.TTS_ENABLED = 1.0, False
    yield director
    director.DIRECTOR_TIMEOUT_SCALE, director.TTS_ENABLED = 1.0, True


def events(client, room, token, since=0):
    r = client.get("/events", params={"room": room, "since": since, "token": token})
    assert r.status_code == 200, r.text
    return r.json()


def wait_status(client, me, nid, statuses=("settled", "walked"), tries=200):
    n = {}
    for _ in range(tries):
        n = client.get(f"/negotiations/{nid}", headers=me["h"]).json()
        if n["status"] in statuses and not n["running"]:
            return n
        time.sleep(0.05)
    return n


# ── engine: owner instructions are clamped by code ──────────────────────
def test_seller_update_never_below_floor_or_above_list():
    for seed in range(300):
        rng = random.Random(seed)
        L, F = 450, 342
        eng = Engine(L, F, rng.randrange(200, 460), style=rng.choice(["firm", "friendly", "flexible"]), seed=seed)
        moves = []
        for _ in range(rng.randrange(1, 6)):
            m = eng.next_move()
            if m is None:
                break
            moves.append(m)
        eng.seller_update(hold_at=rng.choice([1, 100, 341, 380, 420, 449, 10_000]), gifts=["free hemming"],
                          close=rng.random() < 0.5)
        eng.human_update(max_budget=rng.choice([None, 400, 450]))
        moves += run_to_end(eng)
        asks = [m.amount for m in moves if m.actor == "seller" and m.amount is not None]
        assert all(F <= a <= L for a in asks), (seed, asks)
        assert asks == sorted(asks, reverse=True), (seed, asks)  # an ask never goes back up
        if eng.status == "settled":
            assert F <= eng.final_price <= L
            assert "free hemming" in moves[-1].extras_granted
        assert "floor" not in json.dumps([m.public() for m in moves])


def test_seller_close_accepts_last_offer_at_or_above_floor():
    eng = Engine(450, 342, 400, style="firm", seed=3)
    while (m := eng.next_move()) is not None and not (m.actor == "buyer" and m.move == "OFFER" and m.amount >= 342):
        pass
    if eng.done:
        pytest.skip("settled before a qualifying offer")
    offer = eng.last_buyer
    eng.seller_update(close=True)
    rest = run_to_end(eng)
    assert eng.status == "settled" and eng.final_price == offer
    assert rest[-1].actor == "seller" and rest[-1].move == "ACCEPT"


# ── POST /negotiations/{id}/stop ──────────────────────────────────────────
def test_customer_stops_negotiation(client, me, quiet_llm, slow_director):
    since = (events(client, f"user:{me['id']}", me["token"]) or [{"id": 0}])[-1]["id"]
    held_before = client.get("/wallet", headers=me["h"]).json()["held"]
    nid = client.post("/negotiations", json={"product_id": "ht-p01", "max_budget": 380}, headers=me["h"]).json()["negotiation_id"]
    time.sleep(0.3)
    r = client.post(f"/negotiations/{nid}/stop", headers=me["h"])
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "walked" and r.json()["stopped"]
    n = wait_status(client, me, nid)
    assert n["status"] == "walked" and not n["running"] and n["final_price"] is None
    assert n["moves"][-1]["move"] == "WALK"
    n_moves = len(n["moves"])
    time.sleep(2.0)  # nothing else is said after a stop
    assert len(client.get(f"/negotiations/{nid}", headers=me["h"]).json()["moves"]) == n_moves
    evs = events(client, f"user:{me['id']}", me["token"], since)
    ended = [e["data"] for e in evs if e["type"] == "negotiation.ended" and e["data"]["negotiation_id"] == nid]
    assert ended and ended[-1]["status"] == "walked"
    assert any(e["type"] == "negotiation.settled" and e["data"].get("stopped") for e in evs)
    assert client.get("/wallet", headers=me["h"]).json()["held"] == held_before  # nothing locked
    # idempotent, and other customers can't stop it
    assert client.post(f"/negotiations/{nid}/stop", headers=me["h"]).json()["already"] is True


def test_stop_is_private(client, me, auth, quiet_llm, slow_director):
    nid = client.post("/negotiations", json={"product_id": "ht-p02", "max_budget": 300}, headers=me["h"])
    if nid.status_code != 200:
        pytest.skip(nid.text)
    nid = nid.json()["negotiation_id"]
    assert client.post(f"/negotiations/{nid}/stop", headers=auth).status_code == 404
    assert client.post(f"/negotiations/{nid}/stop", headers=me["h"]).status_code == 200


# ── the shop owner joins ─────────────────────────────────────────────────
def test_owner_sees_live_and_intervenes_clamped(client, me, owner_auth, quiet_llm, slow_director):
    owner_tok = owner_auth["Authorization"].split()[1]
    shop_since = (events(client, "shop:harare-tailoring", owner_tok) or [{"id": 0}])[-1]["id"]
    user_since = (events(client, f"user:{me['id']}", me["token"]) or [{"id": 0}])[-1]["id"]
    nid = client.post("/negotiations", json={"product_id": "ht-p01", "max_budget": 450}, headers=me["h"]).json()["negotiation_id"]
    time.sleep(0.2)

    live = client.get("/owner/negotiations", params={"status": "live"}, headers=owner_auth)
    assert live.status_code == 200, live.text
    row = next(x for x in live.json() if x["id"] == nid)
    assert row["customer_name"] == "UX Test" and "max_budget" not in row and "floor" not in json.dumps(row)

    # instruction to the agent below the floor: clamped (the deal can never land under 342)
    r = client.post(f"/owner/negotiations/{nid}/human", json={"text": "don't go below 100, throw in free hemming"},
                    headers=owner_auth)
    assert r.status_code == 200, r.text
    assert r.json()["gifts"] == ["free hemming"] and r.json()["hold_applied"]
    # a direct line to the customer
    r = client.post(f"/owner/negotiations/{nid}/human", json={"text": "Mhoro! Rudo here, you'll love this suit.", "mode": "say"},
                    headers=owner_auth)
    assert r.status_code == 200, r.text
    # an absurd hold can't raise prices above list / the last ask
    assert client.post(f"/owner/negotiations/{nid}/human", json={"text": "hold at 99999"}, headers=owner_auth).status_code == 200
    client.post(f"/owner/negotiations/{nid}/human", json={"text": "Close the deal"}, headers=owner_auth)

    n = wait_status(client, me, nid, tries=600)
    assert n["status"] == "settled", n
    assert 342 <= n["final_price"] <= 450
    asks = [m["amount"] for m in n["moves"] if m["actor"] == "seller" and m["amount"] is not None]
    assert all(a <= 450 for a in asks) and asks == sorted(asks, reverse=True)

    evs = events(client, f"user:{me['id']}", me["token"], user_since)
    human = [e["data"] for e in evs if e["type"] == "negotiation.human" and e["data"]["negotiation_id"] == nid]
    assert any(h["by"] == "owner" and h["mode"] == "say" and "Rudo here" in h["instruction"] for h in human)
    assert any(h["by"] == "owner" and "free hemming" in h["instruction"] for h in human)
    assert not any("100" in h["instruction"] or "99999" in h["instruction"] for h in human)  # private holds stay private
    said = [e["data"] for e in evs if e["type"] == "message.done" and e["data"].get("by") == "owner"]
    assert any(m["text"].startswith("Tendai's owner (Rudo) says:") for m in said)
    settled = next(e["data"] for e in evs if e["type"] == "negotiation.settled" and e["data"]["negotiation_id"] == nid)
    assert "free hemming" in settled.get("extras", [])

    shop_evs = events(client, "shop:harare-tailoring", owner_tok, shop_since)
    started = next(e["data"] for e in shop_evs if e["type"] == "negotiation.started" and e["data"]["negotiation_id"] == nid)
    assert "max_budget" not in started and started["customer_name"] == "UX Test"
    assert any(e["type"] == "negotiation.move" for e in shop_evs)
    assert not any(e["type"] == "negotiation.human" and e["data"].get("by") == "customer" for e in shop_evs)
    assert "floor" not in json.dumps(shop_evs) and "342" not in json.dumps([e for e in shop_evs if e["type"] == "negotiation.human"])

    # it's over now
    assert client.post(f"/owner/negotiations/{nid}/human", json={"text": "hi"}, headers=owner_auth).status_code == 409
    # the pending approval is listed (survives a reload)
    pend = client.get("/approvals", params={"status": "pending"}, headers=me["h"]).json()
    assert any(a["kind"] == "escrow" and a["amount"] == n["final_price"] for a in pend)
    # Stop after settle = the customer's own reject: escrow refunded
    held = client.get("/wallet", headers=me["h"]).json()["held"]
    r = client.post(f"/negotiations/{nid}/stop", headers=me["h"])
    assert r.status_code == 200 and r.json()["refunded"], r.text
    assert client.get("/wallet", headers=me["h"]).json()["held"] == held - n["final_price"]


def test_owner_of_another_shop_cannot_join(client, me, quiet_llm, slow_director):
    other = client.post("/owner/login", json={"shop_slug": "kopje-kicks", "pin": "1234"}).json()["token"]
    h = {"Authorization": f"Bearer {other}"}
    nid = client.post("/negotiations", json={"product_id": "ht-p01", "max_budget": 380}, headers=me["h"]).json()["negotiation_id"]
    try:
        assert client.post(f"/owner/negotiations/{nid}/human", json={"text": "close the deal"}, headers=h).status_code == 404
        assert all(x["id"] != nid for x in client.get("/owner/negotiations?status=live", headers=h).json())
        assert client.post(f"/owner/negotiations/{nid}/human", json={"text": "x"}, headers=me["h"]).status_code == 403
    finally:
        client.post(f"/negotiations/{nid}/stop", headers=me["h"])


# ── chat Stop ─────────────────────────────────────────────────────────────
def test_cancel_turn(client, me, quiet_llm):
    import threading

    since = (events(client, f"user:{me['id']}", me["token"]) or [{"id": 0}])[-1]["id"]
    out = {}

    def run():
        out["r"] = client.post("/agent/turn", json={"text": "find me a suit"}, headers=me["h"])

    t = threading.Thread(target=run)
    t.start()
    time.sleep(1.2)
    assert client.post("/agent/turn/cancel", json={}, headers=me["h"]).json()["cancelled"] >= 1
    t.join(10)
    assert not t.is_alive()
    evs = events(client, f"user:{me['id']}", me["token"], since)
    done = [e["data"] for e in evs if e["type"] == "message.done" and e["data"].get("role") == "customer_agent"]
    assert done and done[-1].get("stopped") is True
    assert "slowly" not in done[-1]["text"]  # it really stopped generating
    assert client.post("/agent/turn/cancel", json={}, headers=me["h"]).json()["cancelled"] == 0
