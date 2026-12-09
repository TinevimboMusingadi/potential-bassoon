"""/agent/turn SSE + tools + director, with a fake LLM (no network). Live smoke test only with RUN_LIVE=1."""
import json
import os
import time

import pytest

from app.services.caimex import llm

PHONE = "+263778880042"  # our own user, so the shared demo customer's wallet is untouched


class FakeLLM:
    """stream_chat: hop 1 calls search_catalog (with pre-tool narration), hop 2 answers. chat: a bad line (→ template)."""

    def __init__(self):
        self.stream_calls = 0

    async def stream_chat(self, messages, **kw):
        self.stream_calls += 1
        if not any(m.get("role") == "tool" for m in messages):
            yield {"type": "delta", "text": "The user wants a suit, let me search."}
            tc = {"id": "call_1", "type": "function", "function": {"name": "search_catalog",
                                                                    "arguments": json.dumps({"query": "navy suit", "max_price": 500})}}
            yield {"type": "tool_call_start", "index": 0}
            yield {"type": "tool_call", "tool_call": tc}
            yield {"type": "done", "text": "", "message": {"role": "assistant", "content": None, "tool_calls": [tc],
                                                             "extra_content": {"google": {"thought_signature": "sig"}}},
                   "tool_calls": [tc], "model": "fake", "cost_usd": 0.0}
            return
        assert messages[-2].get("extra_content"), "assistant tool-call message must be appended unchanged"
        for part in ["Found some ", "sharp navy suits ", "for your wedding."]:
            yield {"type": "delta", "text": part}
        yield {"type": "done", "text": "", "message": {"role": "assistant", "content": "x"}, "tool_calls": [], "model": "fake", "cost_usd": 0.0}

    async def chat(self, messages, **kw):
        return llm.ChatResult(text="Eish, how about 99999 tokens?" if not kw.get("json") else "{}", message={})

    async def embed(self, texts, **kw):
        raise llm.LLMError("offline")


@pytest.fixture
def fake_llm(monkeypatch):
    f = FakeLLM()
    monkeypatch.setattr(llm, "stream_chat", f.stream_chat)
    monkeypatch.setattr(llm, "chat", f.chat)
    monkeypatch.setattr(llm, "embed", f.embed)
    return f


@pytest.fixture(scope="module")
def me(client):
    r = client.post("/auth/login", json={"phone": PHONE, "pin": "1234", "name": "Agents Test"})
    tok = r.json()["token"]
    return {"token": tok, "id": r.json()["user"]["id"], "h": {"Authorization": f"Bearer {tok}"}}


def parse_sse(text: str) -> list[tuple[str, dict]]:
    out, ev = [], None
    for line in text.splitlines():
        if line.startswith("event:"):
            ev = line.split(":", 1)[1].strip()
        elif line.startswith("data:") and ev:
            out.append((ev, json.loads(line.split(":", 1)[1].strip())))
            ev = None
    return out


def events(client, me, since=0):
    r = client.get("/events", params={"room": f"user:{me['id']}", "since": since, "token": me["token"]})
    assert r.status_code == 200
    return r.json()


def last_event_id(client, me):
    evs = events(client, me)
    return evs[-1]["id"] if evs else 0


def test_turn_requires_auth(client):
    assert client.post("/agent/turn", json={"text": "hi"}).status_code == 401


def test_agent_turn_sse_and_search_drives_ui(client, me, fake_llm):
    since = last_event_id(client, me)
    with client.stream("POST", "/agent/turn", json={"text": "I need a navy suit for a wedding", "mode": "chat", "page": "/"},
                       headers=me["h"]) as r:
        assert r.status_code == 200
        body = "".join(r.iter_text())
    sse = parse_sse(body)
    kinds = [e for e, _ in sse]
    assert "delta" in kinds and kinds[-1] == "done"
    assert ("tool", {"name": "search_catalog", "args": {"query": "navy suit", "max_price": 500}}) in sse
    text = "".join(d["text"] for e, d in sse if e == "delta")
    assert text == "Found some sharp navy suits for your wedding."  # pre-tool narration was dropped
    done = sse[-1][1]
    assert done["conversation_id"] and done["message_id"]

    evs = events(client, me, since)
    types = [e["type"] for e in evs]
    ui = [e["data"] for e in evs if e["type"] == "ui.action"]
    assert {"action": "type", "target": "search-input"}.items() <= ui[0].items() and ui[0]["text"] == "navy suit"
    assert any(a["action"] == "submit" and a["target"] == "search-form" for a in ui)
    assert any(a["action"] == "set_filter" and a["target"] == "filter-max-price" for a in ui)
    res = next(e["data"] for e in evs if e["type"] == "search.results")
    assert res["query"] == "navy suit" and res["products"]
    assert any(a["action"] == "highlight" and a["target"] == f"product-{res['products'][0]['id']}" for a in ui)
    # order: the cursor moves (type/submit) before results arrive
    assert types.index("ui.action") < types.index("search.results")
    assert "message.user" in types and "message.delta" in types and "message.done" in types
    assert "floor_price" not in json.dumps(evs)

    msgs = client.get(f"/conversations/{done['conversation_id']}/messages", headers=me["h"]).json()
    assert [m["role"] for m in msgs[-2:]] == ["user", "customer_agent"]
    assert msgs[-1]["text"] == text and msgs[-1]["meta"]["tools"] == ["search_catalog"]


def test_conversations_are_private(client, me, auth):
    c = client.post("/conversations", json={"page": "/shop/harare-tailoring"}, headers=me["h"]).json()
    assert c["context"]["page"] == "/shop/harare-tailoring"
    assert client.get(f"/conversations/{c['id']}/messages", headers=me["h"]).status_code == 200
    assert client.get(f"/conversations/{c['id']}/messages", headers=auth).status_code == 404
    r = client.post("/agent/turn", json={"text": "hi", "conversation_id": c["id"]}, headers=auth)
    assert r.status_code == 404


async def test_tools_never_leak_floor(client, me):
    from app.agents.tools import ToolContext, TOOLS, run_tool

    ctx = ToolContext(user_id=me["id"])
    outs = [await run_tool(ctx, "open_product", {"product_id": "ht-p01"}),
            await run_tool(ctx, "open_shop", {"slug": "harare-tailoring"}),
            await run_tool(ctx, "compare", {"product_ids": ["ht-p01", "ht-p02"]}),
            await run_tool(ctx, "check_wallet", {})]
    assert "floor" not in json.dumps(outs)
    assert outs[0]["id"] == "ht-p01" and outs[1]["shop"]["slug"] == "harare-tailoring"
    assert all(t.tier in ("read", "propose") for t in TOOLS.values())


def test_negotiation_runs_and_settles(client, me, fake_llm):
    from app.negotiation import director

    director.DIRECTOR_TIMEOUT_SCALE = 0.01
    director.TTS_ENABLED = False
    try:
        since = last_event_id(client, me)
        r = client.post("/negotiations", json={"product_id": "ht-p01", "max_budget": 380, "extras": ["hem"]}, headers=me["h"])
        assert r.status_code == 200, r.text
        nid = r.json()["negotiation_id"]
        for _ in range(100):
            n = client.get(f"/negotiations/{nid}", headers=me["h"]).json()
            if n["status"] in ("settled", "walked") and not n["running"]:
                break
            time.sleep(0.05)
        assert n["status"] == "settled" and 342 <= n["final_price"] <= 380
        assert n["saved"] == 450 - n["final_price"]
        evs = events(client, me, since)
        moves = [e["data"] for e in evs if e["type"] == "negotiation.move"]
        assert [m["seq"] for m in moves] == list(range(1, len(moves) + 1))
        for m in moves:  # the fake LLM's bad line (wrong number) was replaced by a template with the right amount
            assert "99999" not in m["text"]
            if m["amount"] is not None:
                assert str(m["amount"]) in m["text"]
        assert any(e["type"] == "negotiation.started" for e in evs)
        settled = next(e["data"] for e in evs if e["type"] == "negotiation.settled")
        assert settled["final_price"] == n["final_price"]
        assert "floor" not in json.dumps(evs)
        assert sum(1 for e in evs if e["type"] == "message.done" and e["data"]["role"] == "store_agent") >= 2
    finally:
        director.DIRECTOR_TIMEOUT_SCALE = 1.0
        director.TTS_ENABLED = True


def test_human_instruction_fallback_parser():
    from app.negotiation.router import parse_instruction_fallback, words_to_int

    assert parse_instruction_fallback("go up to 320") == {"max_budget": 320}
    assert words_to_int("make it three hundred twenty") == 320
    assert parse_instruction_fallback("forget it, walk away") == {"walk": True}


@pytest.mark.skipif(os.environ.get("RUN_LIVE") != "1", reason="live Caimex smoke test: set RUN_LIVE=1")
async def test_live_llm_smoke():
    res = await llm.chat([{"role": "user", "content": "Reply with the word ok."}], max_tokens=50)
    assert res.text
    chunks = [ev async for ev in llm.stream_chat([{"role": "user", "content": "Say hi."}], max_tokens=50)]
    assert chunks[-1]["type"] == "done"
