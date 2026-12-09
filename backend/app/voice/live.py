"""Live voice for the concierge (D-025): Gemini Live direct, sharing context and tools with chat.

Flow (see backend/NOTES-VOICE.md for the browser side):
  1. POST /agent/live-token   → ephemeral Gemini token + a LiveConnectConfig (system prompt = shared context,
                                tools = the SAME registry chat uses). Locked server-side in the token.
  2. Gemini toolCall          → POST /agent/live/tool       → app.agents.tools.run_tool(...)   (emits ui.action etc.)
  3. each finished turn       → POST /agent/live/transcript → Message row + message.user / message.done
Fallback: settings.voice_live_provider == "caimex" (or Gemini failing) → a Caimex /v1/live/ticket (no tools).
"""
from __future__ import annotations

import datetime as dt
import logging
from typing import Any

import httpx
from sqlalchemy import select

from app.config import settings
from app.db.models import Conversation, Message, Memory, Shop, User
from app.db.session import session_scope
from app.errors import api_error

log = logging.getLogger("voice.live")

GEMINI_VOICES = {"Puck", "Charon", "Kore", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr"}
DEFAULT_VOICE = "Puck"
CAIMEX_LIVE_URL = "wss://api.caimex.ai/v1/live/simple?provider=gemini&language=en"

VOICE_PERSONA = """You are Musika, the user's personal shopping concierge on MusikaAI, a marketplace of Zimbabwean shops.
You are speaking LIVE by voice. Rules:
- Keep every turn short: at most 25 words, warm and natural. One question at a time.
- You work for the user, not the shops. Be loyal to them and protect their budget; never push them to overspend.
- The screen follows you. When the user wants to find, open, compare or negotiate something, you MUST call a tool
  (search, open, navigate, negotiate...) so the app moves. Don't just describe it.
- Never invent prices, stock or product facts. Only quote numbers that a tool returned. Prices are in AIT tokens.
- You can never move money. Payments, escrow and exchanges need the user's own tap or the word "approve".
- Shop agents (like Tendai) negotiate in their own voices; you represent the user.
- If a tool returns an error, say so briefly and offer another way.
- Code-switch like a real Zimbabwean (see LANGUAGE AND STYLE). Listen to the language the user speaks: if they speak
  Shona, answer mostly in Shona; if they mix, mix. Always say prices as clear numbers.
- If the user says "stop", "wait" or "nyarara", stop talking at once and wait. If a haggle is running and they want it
  to stop, call stop_negotiation. Other instructions for a running haggle ("go up to 400") go through coach_negotiation."""


# ── conversation ────────────────────────────────────────────────────────
async def get_or_create_conversation(user_id: str, conversation_id: str | None, page: str | None = None) -> str:
    async with session_scope() as s:
        if conversation_id:
            conv = await s.get(Conversation, conversation_id)
            if conv is not None:
                if conv.user_id != user_id:
                    raise api_error(403, "forbidden", "Not your conversation")
                if page:
                    conv.context = {**(conv.context or {}), "page": page}
                return conv.id
        if not conversation_id:  # reuse the user's latest conversation, so voice and chat share one thread
            conv = (await s.execute(select(Conversation).where(Conversation.user_id == user_id)
                                    .order_by(Conversation.created_at.desc()).limit(1))).scalar_one_or_none()
            if conv is not None:
                if page:
                    conv.context = {**(conv.context or {}), "page": page}
                return conv.id
        conv = Conversation(user_id=user_id, context={"page": page} if page else {})
        if conversation_id:
            conv.id = conversation_id[:40]
        s.add(conv)
        await s.flush()
        return conv.id


async def check_conversation(user_id: str, conversation_id: str) -> None:
    async with session_scope() as s:
        conv = await s.get(Conversation, conversation_id)
        if conv is None:
            raise api_error(404, "not_found", "Conversation not found")
        if conv.user_id != user_id:
            raise api_error(403, "forbidden", "Not your conversation")


# ── context ─────────────────────────────────────────────────────────────
async def _fallback_context(user_id: str, conversation_id: str | None) -> str:
    from app.money.wallet import get_wallet

    lines: list[str] = []
    async with session_scope() as s:
        user = await s.get(User, user_id)
        name = (user.name if user else "") or "the customer"
        lines.append(f"User: {name}.")
        try:
            w = await get_wallet(s, user_id)
            lines.append(f"Wallet: {w['balance']} AIT available, {w['held']} AIT held in escrow.")
        except Exception:  # noqa: BLE001
            log.exception("wallet lookup failed")
        facts = (await s.execute(select(Memory).where(Memory.user_id == user_id, Memory.kind == "fact").limit(20))).scalars().all()
        if facts:
            lines.append("What you remember about them: " + "; ".join(f"{m.key}: {m.value}" for m in facts if m.value))
        shops = (await s.execute(select(Shop).order_by(Shop.position))).scalars().all()
        if shops:
            lines.append("Shops: " + "; ".join(f"{sh.name} ({sh.category}, agent {sh.agent_name}, id {sh.id})" for sh in shops))
        if conversation_id:
            conv = await s.get(Conversation, conversation_id)
            if conv and (conv.context or {}).get("page"):
                lines.append(f"The user is currently on page: {conv.context['page']}.")
            rows = (await s.execute(select(Message).where(Message.conversation_id == conversation_id, Message.role != "tool")
                                    .order_by(Message.created_at.desc()).limit(12))).scalars().all()
            if rows:
                lines.append("Recent conversation (chat and voice, oldest first):")
                for m in reversed(rows):
                    who = {"user": name, "customer_agent": "You", "store_agent": m.agent_id or "Shop agent"}.get(m.role, m.role)
                    lines.append(f"- {who}: {m.text[:300]}")
    return "\n".join(lines)


async def build_context(user_id: str, conversation_id: str | None, page: str | None = None) -> str:
    """Shared context: the AGENTS team's builder if it exists (same as chat), else our minimal one."""
    ctx = ""
    try:
        from app.agents.prompts import build_shared_context  # type: ignore

        res = build_shared_context(user_id, conversation_id)
        if hasattr(res, "__await__"):
            res = await res
        ctx = res if isinstance(res, str) else str(res or "")
    except ImportError:
        pass
    except Exception:  # noqa: BLE001
        log.exception("build_shared_context failed; using voice fallback context")
    if not ctx.strip():
        ctx = await _fallback_context(user_id, conversation_id)
    if page and page not in ctx:
        ctx += f"\nThe user is currently on page: {page}."
    return ctx


def _code_switch() -> str:
    try:
        from app.agents.prompts import CODE_SWITCH  # type: ignore

        return CODE_SWITCH
    except Exception:  # noqa: BLE001
        return ""


def system_instruction(context: str, skills: str = "") -> str:
    out = f"{VOICE_PERSONA}\n\n{_code_switch()}\n\n## Context (shared with the chat thread)\n{context}"
    return f"{out}\n\n{skills}" if skills else out


async def skills_block(user_id: str) -> str:
    """AGENTSTORE add-on ("Skills you have installed"), shared with the chat concierge. Empty if none."""
    try:
        from app.agents.prompts import installed_skills_block  # type: ignore

        return await installed_skills_block(user_id)
    except Exception:  # noqa: BLE001
        return ""


# ── tools ───────────────────────────────────────────────────────────────
_SCHEMA_KEYS = {"type", "description", "properties", "items", "enum", "required", "nullable", "format",
                "minimum", "maximum", "minItems", "maxItems", "minLength", "maxLength", "anyOf", "title"}


def gemini_schema(schema: Any) -> Any:
    """JSON Schema → the OpenAPI subset Gemini `parameters` accepts (drops additionalProperties, $schema, etc.)."""
    if not isinstance(schema, dict):
        return schema
    out: dict[str, Any] = {}
    for k, v in schema.items():
        if k not in _SCHEMA_KEYS:
            continue
        if k == "type" and isinstance(v, list):
            types = [t for t in v if t != "null"]
            out["type"] = types[0] if types else "string"
            if "null" in v:
                out["nullable"] = True
        elif k == "properties" and isinstance(v, dict):
            out[k] = {pk: gemini_schema(pv) for pk, pv in v.items()}
        elif k == "items":
            out[k] = gemini_schema(v)
        elif k == "anyOf" and isinstance(v, list):
            out[k] = [gemini_schema(x) for x in v]
        elif k == "enum" and isinstance(v, list):
            out[k] = [str(x) for x in v]
        else:
            out[k] = v
    if out.get("type") == "object" and not out.get("properties"):
        out.pop("required", None)
    return out


def tool_declarations() -> list[dict]:
    from app.agents import tools

    if not tools.TOOLS:  # registry fills on import of the handlers module (AGENTS team)
        for mod in ("app.agents.handlers", "app.agents.concierge"):
            try:
                __import__(mod)
            except ImportError:
                pass
            except Exception:  # noqa: BLE001
                log.exception("importing %s failed", mod)
    decls = []
    for d in tools.declarations():
        decl = {"name": d["name"], "description": d.get("description", "")}
        params = gemini_schema(d.get("parameters") or {})
        if params.get("properties"):
            decl["parameters"] = params
        decls.append(decl)
    return decls


def live_config(sys_instr: str, decls: list[dict], voice: str) -> dict:
    """A LiveConnectConfig in camelCase: what the @google/genai JS SDK expects (the Python SDK accepts it too)."""
    cfg: dict[str, Any] = {
        "responseModalities": ["AUDIO"],
        "systemInstruction": sys_instr,
        "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
        "inputAudioTranscription": {},
        "outputAudioTranscription": {},
    }
    if decls:
        cfg["tools"] = [{"functionDeclarations": decls}]
    return cfg


# ── providers ───────────────────────────────────────────────────────────
async def mint_gemini_token(model: str, config: dict) -> tuple[str, str]:
    """→ (token_name, expires_at ISO). Model + config are locked into the token (client can't change them)."""
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY not set")
    from google import genai

    client = genai.Client(api_key=settings.gemini_api_key, http_options={"api_version": "v1alpha"})
    now = dt.datetime.now(dt.timezone.utc)
    expires = now + dt.timedelta(minutes=30)
    token = await client.aio.auth_tokens.create(config={
        "uses": 1,
        "expire_time": expires,
        "new_session_expire_time": now + dt.timedelta(minutes=2),
        "live_connect_constraints": {"model": model, "config": config},
    })
    return token.name, expires.isoformat().replace("+00:00", "Z")


async def caimex_ticket() -> dict:
    """POST {caimex}/live/ticket → {ticket, expires_in}."""
    if not settings.caimex_api_key:
        raise RuntimeError("CAIMEX_API_KEY not set")
    async with httpx.AsyncClient(timeout=10) as c:
        r = await c.post(f"{settings.caimex_base_url}/live/ticket", headers={"Authorization": f"Bearer {settings.caimex_api_key}"})
        r.raise_for_status()
        return r.json()


async def live_token(user: User, conversation_id: str | None, page: str | None, voice: str | None) -> dict:
    conv_id = await get_or_create_conversation(user.id, conversation_id, page)
    sys_instr = system_instruction(await build_context(user.id, conv_id, page), await skills_block(user.id))
    gemini_error = None
    if settings.voice_live_provider != "caimex":
        decls = tool_declarations()
        v = voice if voice in GEMINI_VOICES else DEFAULT_VOICE
        cfg = live_config(sys_instr, decls, v)
        model = settings.model_live
        try:
            token, expires_at = await mint_gemini_token(model, cfg)
            return {"provider": "gemini", "token": token, "model": model, "expires_at": expires_at, "conversation_id": conv_id,
                    "voice": v, "system_instruction": sys_instr, "config": cfg}
        except Exception as e:  # noqa: BLE001
            gemini_error = f"{type(e).__name__}"
            log.warning("gemini ephemeral token failed (%s); falling back to caimex", gemini_error)
    try:
        t = await caimex_ticket()
    except Exception as e:  # noqa: BLE001
        log.warning("caimex live ticket failed: %s", type(e).__name__)
        raise api_error(503, "live_unavailable", "Live voice is unavailable right now; use push-to-talk") from e
    out = {"provider": "caimex", "url": CAIMEX_LIVE_URL, "ticket": t.get("ticket"), "expires_in": t.get("expires_in", 60),
           "conversation_id": conv_id, "system_instruction": sys_instr, "config": {"instructions": sys_instr}}
    if gemini_error:
        out["fallback_reason"] = gemini_error
    return out


# ── tool calls and transcripts from the browser ─────────────────────────
async def live_tool(user: User, conversation_id: str, call_id: str, name: str, args: dict | None) -> dict:
    from app.agents.tools import ToolContext, run_tool

    await check_conversation(user.id, conversation_id)
    tool_declarations()  # make sure the registry is loaded
    ctx = ToolContext(user_id=user.id, conversation_id=conversation_id, mode="live", source="gemini_live")
    try:
        result = await run_tool(ctx, name, args or {})
    except Exception as e:  # noqa: BLE001  (run_tool already guards; belt and braces)
        result = {"error": str(e)[:300]}
    if not isinstance(result, dict):
        result = {"result": result}
    async with session_scope() as s:
        s.add(Message(conversation_id=conversation_id, role="tool", agent_id="concierge", text=name, mode="live",
                      source="gemini_live", meta={"name": name, "args": args or {}, "call_id": call_id, "ok": "error" not in result}))
    return {"call_id": call_id, "name": name, "result": result}


async def live_transcript(user: User, conversation_id: str, role: str, text: str, final: bool = True,
                          device: str = "phone") -> dict:
    from app.ws.hub import publish_user

    text = (text or "").strip()
    if not final or not text:
        return {"message_id": None, "ignored": True}
    if role not in ("user", "agent"):
        raise api_error(422, "bad_role", "role must be user or agent")
    await check_conversation(user.id, conversation_id)
    async with session_scope() as s:
        m = Message(conversation_id=conversation_id, role="user" if role == "user" else "customer_agent",
                    agent_id=None if role == "user" else "concierge", text=text, mode="live", source="gemini_live",
                    meta={"device": device} if role == "user" else {})
        s.add(m)
        await s.flush()
        mid = m.id
    if role == "user":
        await publish_user(user.id, "message.user", {"conversation_id": conversation_id, "message_id": mid, "text": text,
                                                     "mode": "live", "device": device})
    else:
        await publish_user(user.id, "message.done", {"conversation_id": conversation_id, "message_id": mid,
                                                     "role": "customer_agent", "agent_id": "concierge", "text": text, "mode": "live"})
    return {"message_id": mid}
