"""VOICE: /agent/live-token, /agent/live/tool, /agent/live/transcript, /agent/tts, /agent/audio (no network)."""
import pytest

from app.agents import tools
from app.voice import live, tts


@pytest.fixture
def fake_mint(monkeypatch):
    seen = {}

    async def mint(model, config):
        seen["model"], seen["config"] = model, config
        return "auth_tokens/fake123", "2026-12-08T18:00:00Z"

    monkeypatch.setattr(live, "mint_gemini_token", mint)
    monkeypatch.setattr(live.settings, "voice_live_provider", "gemini")
    return seen


@pytest.fixture
def echo_tool():
    async def handler(ctx, args):
        return {"echo": args, "source": ctx.source, "mode": ctx.mode, "conversation_id": ctx.conversation_id}

    added = "voice_test_echo" not in tools.TOOLS
    tools.register(tools.Tool("voice_test_echo", "Echo for tests",
                              {"type": "object", "properties": {"q": {"type": ["string", "null"]}}, "additionalProperties": False},
                              handler))
    yield
    if added:
        tools.TOOLS.pop("voice_test_echo", None)


def _uid(client, auth):
    return client.get("/auth/me", headers=auth).json()["id"]


def test_live_token_shape(client, auth, fake_mint, echo_tool):
    r = client.post("/agent/live-token", json={"page": "/shops/harare-tailoring", "voice": "Charon"}, headers=auth)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["provider"] == "gemini" and d["token"] == "auth_tokens/fake123"
    assert d["model"] and d["conversation_id"] and d["expires_at"]
    cfg = d["config"]
    assert cfg["responseModalities"] == ["AUDIO"]
    assert cfg["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"] == "Charon"
    decls = cfg["tools"][0]["functionDeclarations"]
    echo = next(x for x in decls if x["name"] == "voice_test_echo")
    assert "additionalProperties" not in echo["parameters"]
    assert echo["parameters"]["properties"]["q"] == {"type": "string", "nullable": True}
    si = cfg["systemInstruction"]
    assert si == d["system_instruction"]
    assert "AIT" in si and "wallet" in si.lower()
    assert "25 words" in si and "/shops/harare-tailoring" in si
    assert "floor" not in si.lower()
    assert fake_mint["config"] == cfg  # the exact config is locked into the token
    # reuse: same conversation comes back
    r2 = client.post("/agent/live-token", json={"conversation_id": d["conversation_id"]}, headers=auth)
    assert r2.json()["conversation_id"] == d["conversation_id"]


def test_live_token_user_name_in_context(client, fake_mint):
    r = client.post("/auth/login", json={"phone": "+263779990001", "pin": "1111", "name": "Rudo"})
    h = {"Authorization": f"Bearer {r.json()['token']}"}
    d = client.post("/agent/live-token", json={}, headers=h).json()
    assert "Rudo" in d["system_instruction"]
    assert "1000 AIT" in d["system_instruction"]  # welcome grant


def test_live_token_caimex_fallback(client, auth, monkeypatch):
    async def boom(model, config):
        raise RuntimeError("no gemini")

    async def ticket():
        return {"ticket": "tkt_1", "expires_in": 60}

    monkeypatch.setattr(live, "mint_gemini_token", boom)
    monkeypatch.setattr(live, "caimex_ticket", ticket)
    d = client.post("/agent/live-token", json={}, headers=auth).json()
    assert d["provider"] == "caimex" and d["ticket"] == "tkt_1" and d["url"].startswith("wss://")
    assert "25 words" in d["config"]["instructions"]


def test_live_token_requires_auth(client):
    assert client.post("/agent/live-token", json={}).status_code == 401


def test_live_transcript_stores_and_emits(client, auth, customer_token, fake_mint):
    conv = client.post("/agent/live-token", json={}, headers=auth).json()["conversation_id"]
    uid = _uid(client, auth)
    since = max([e["id"] for e in client.get(f"/events?room=user:{uid}&token={customer_token}").json()] or [0])

    r = client.post("/agent/live/transcript", json={"conversation_id": conv, "role": "user", "text": "Find me a navy suit"}, headers=auth)
    assert r.status_code == 200 and r.json()["message_id"]
    r = client.post("/agent/live/transcript", json={"conversation_id": conv, "role": "agent", "text": "Looking now."}, headers=auth)
    agent_mid = r.json()["message_id"]
    # ignored: empty / non-final
    assert client.post("/agent/live/transcript", json={"conversation_id": conv, "role": "user", "text": "  "}, headers=auth).json()["message_id"] is None
    assert client.post("/agent/live/transcript", json={"conversation_id": conv, "role": "user", "text": "Fi", "final": False},
                       headers=auth).json()["message_id"] is None

    evs = client.get(f"/events?room=user:{uid}&since={since}&token={customer_token}").json()
    types = [(e["type"], e["data"].get("text")) for e in evs]
    assert ("message.user", "Find me a navy suit") in types
    assert ("message.done", "Looking now.") in types
    done = next(e for e in evs if e["type"] == "message.done")
    assert done["data"]["mode"] == "live" and done["data"]["agent_id"] == "concierge" and done["data"]["message_id"] == agent_mid
    user_ev = next(e for e in evs if e["type"] == "message.user")
    assert user_ev["data"]["mode"] == "live" and user_ev["data"]["device"]

    # the next live token sees these turns (shared context)
    si = client.post("/agent/live-token", json={"conversation_id": conv}, headers=auth).json()["system_instruction"]
    assert "Find me a navy suit" in si and "Looking now." in si


def test_live_transcript_other_users_conversation(client, auth, fake_mint):
    conv = client.post("/agent/live-token", json={}, headers=auth).json()["conversation_id"]
    r = client.post("/auth/login", json={"phone": "+263779990002", "pin": "1111"})
    h2 = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.post("/agent/live/transcript", json={"conversation_id": conv, "role": "user", "text": "hi"}, headers=h2).status_code == 403
    assert client.post("/agent/live/transcript", json={"conversation_id": "c_nope", "role": "user", "text": "hi"}, headers=auth).status_code == 404


def test_live_tool_unknown_returns_error(client, auth, fake_mint):
    conv = client.post("/agent/live-token", json={}, headers=auth).json()["conversation_id"]
    r = client.post("/agent/live/tool", json={"conversation_id": conv, "call_id": "fc_1", "name": "no_such_tool", "args": {}}, headers=auth)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["call_id"] == "fc_1" and d["name"] == "no_such_tool" and "error" in d["result"]


def test_live_tool_runs_shared_registry(client, auth, fake_mint, echo_tool):
    conv = client.post("/agent/live-token", json={}, headers=auth).json()["conversation_id"]
    r = client.post("/agent/live/tool", json={"conversation_id": conv, "call_id": "fc_2", "name": "voice_test_echo", "args": {"q": "suit"}},
                    headers=auth)
    res = r.json()["result"]
    assert res == {"echo": {"q": "suit"}, "source": "gemini_live", "mode": "live", "conversation_id": conv}


def test_tts_cache_and_audio_route(client, auth, monkeypatch, tmp_path):
    calls = []

    async def fake_tts(text, voice, key=None):
        calls.append((text, voice))
        return b"ID3fake-mp3"

    monkeypatch.setattr(tts.settings, "blob_dir", str(tmp_path))
    monkeypatch.setattr(tts, "tts", fake_tts)
    r = client.post("/agent/tts", json={"text": "Eish, final offer!", "voice_id": "onyx"}, headers=auth)
    assert r.status_code == 200 and r.headers["content-type"] == "audio/mpeg" and r.content == b"ID3fake-mp3"
    url = r.headers["x-audio-url"]
    assert url == f"/agent/audio/{tts.audio_hash('Eish, final offer!', 'onyx')}.mp3"
    client.post("/agent/tts", json={"text": "Eish, final offer!", "voice_id": "onyx"}, headers=auth)
    assert len(calls) == 1  # cached
    assert client.get(url).content == b"ID3fake-mp3"
    assert client.get("/agent/audio/" + "0" * 40 + ".mp3").status_code == 404
    assert client.get("/agent/audio/..%2F..%2Fetc.mp3").status_code == 404


async def test_synthesize_to_url_signature(monkeypatch, tmp_path):
    async def fake_tts(text, voice, key=None):
        return b"x"

    monkeypatch.setattr(tts.settings, "blob_dir", str(tmp_path))
    monkeypatch.setattr(tts, "tts", fake_tts)
    url = await tts.synthesize_to_url("Hello", "bogus-voice", key=None)
    assert url.startswith("/agent/audio/") and url.endswith(".mp3")
    assert (tmp_path / "audio" / url.rsplit("/", 1)[-1]).exists()


async def test_tts_prefers_llm_then_falls_back(monkeypatch):
    seen = []

    class FakeLlm:
        @staticmethod
        async def tts(text, voice):
            seen.append("llm")
            raise RuntimeError("down")

    async def direct(text, voice, api_key=None):
        seen.append("direct")
        return b"mp3"

    monkeypatch.setattr(tts, "_llm_fn", lambda name: getattr(FakeLlm, name, None))
    monkeypatch.setattr(tts, "_caimex_tts", direct)
    assert await tts.tts("hi", "onyx") == b"mp3"
    assert seen == ["llm", "direct"]
