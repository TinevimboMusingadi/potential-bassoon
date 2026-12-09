"""The Concierge loop (PLAN-INFRA §5.1): the customer's own agent, streaming, with tools.

    async def emit(event: str, data: dict): ...          # "delta" {text} | "tool" {name,args} | "done" {...}
    await run_turn(user_id, text, conversation_id=None, mode="chat", net="normal", page=None, emit=emit)

Per turn: persist the user Message + message.user → system prompt (persona, memory, wallet, page) + history →
stream glm-5.3-flash with tools (≤ 6 hops, 25 s wall clock) → run tools (they move the ghost cursor first) →
persist the customer_agent Message + message.delta / message.done → fire-and-forget fact extraction.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any, Awaitable, Callable

from sqlalchemy import select

from app.agents import handlers as _handlers  # noqa: F401  (registers the tools)
from app.agents import memory
from app.agents.prompts import CONCIERGE_NAME, concierge_system_prompt
from app.agents.tools import ToolContext, openai_tools, run_tool
from app.db.models import Conversation, Message, new_id
from app.db.session import session_scope
from app.services.caimex import llm
from app.ws.hub import publish_user

log = logging.getLogger("concierge")

Emit = Callable[[str, dict], Awaitable[None]]
MAX_HOPS = 6
WALL_CLOCK_S = 25.0
HISTORY = 16
NARRATION_HOLD = 160  # chars of a hop's text held back until we know it isn't pre-tool narration
AGENT_ID = "concierge"
MAX_TOKENS = 1500  # includes glm's reasoning tokens; the reply itself is kept short by the prompt
REASONING = {"reasoning_effort": "low"}

FALLBACK_TEXT = "Sorry, I lost my train of thought for a second. Could you say that again?"
STOPPED_TEXT = "Okay, I stopped."
OUT_OF_FUEL_TEXT = "I'm out of fuel right now. Top up my agent wallet and I'll be right back."


class TurnError(Exception):
    pass


async def _noop(event: str, data: dict) -> None:
    return None


async def get_or_create_conversation(user_id: str, conversation_id: str | None, page: Any = None) -> str:
    async with session_scope() as s:
        conv = await s.get(Conversation, conversation_id) if conversation_id else None
        if conversation_id and (conv is None or conv.user_id != user_id):
            raise TurnError("no such conversation")
        if conv is None:
            conv = Conversation(user_id=user_id, context={})
            s.add(conv)
            await s.flush()
        if page:
            conv.context = {**(conv.context or {}), "page": page}
        return conv.id


async def _history(conversation_id: str, exclude_id: str) -> list[dict]:
    async with session_scope() as s:
        rows = (await s.execute(select(Message).where(Message.conversation_id == conversation_id, Message.id != exclude_id)
                                .order_by(Message.created_at.desc()).limit(HISTORY))).scalars().all()
    out: list[dict] = []
    for m in reversed(rows):
        if not m.text:
            continue
        if m.role == "user":
            out.append({"role": "user", "content": m.text})
        elif m.role == "customer_agent" and m.source != "engine":
            out.append({"role": "assistant", "content": m.text})
        else:  # negotiation lines / shop agents: context, not our own words
            who = CONCIERGE_NAME if m.role == "customer_agent" else (m.agent_id or "shop agent")
            out.append({"role": "user", "content": f"[negotiation transcript] {who}: {m.text}"})
    # merge consecutive same-role messages (some providers reject them)
    merged: list[dict] = []
    for m in out:
        if merged and merged[-1]["role"] == m["role"]:
            merged[-1]["content"] += "\n" + m["content"]
        else:
            merged.append(dict(m))
    return merged


def _args(tc: dict) -> dict:
    try:
        a = json.loads(tc.get("function", {}).get("arguments") or "{}")
        return a if isinstance(a, dict) else {}
    except ValueError:
        return {}


async def run_turn(user_id: str, text: str, *, conversation_id: str | None = None, mode: str = "chat", net: str = "normal",
                   page: Any = None, device: str = "phone", emit: Emit = _noop) -> dict:
    t0 = time.monotonic()
    conv_id = await get_or_create_conversation(user_id, conversation_id, page)

    user_msg_id = new_id("m")
    async with session_scope() as s:
        s.add(Message(id=user_msg_id, conversation_id=conv_id, role="user", text=text, mode=mode if mode in ("chat", "voice") else "chat",
                      source="caimex"))
    await publish_user(user_id, "message.user", {"conversation_id": conv_id, "message_id": user_msg_id, "text": text,
                                                 "mode": mode, "device": device})

    msg_id = new_id("m")
    system = await concierge_system_prompt(user_id, conv_id, mode=mode, net=net, query=text)
    messages: list[dict] = [{"role": "system", "content": system}, *await _history(conv_id, user_msg_id),
                            {"role": "user", "content": text}]
    ctx = ToolContext(user_id=user_id, conversation_id=conv_id, mode=mode, source="caimex", net=net)
    tools = openai_tools()
    spoken: list[str] = []
    used_tools: list[str] = []

    async def say(delta: str) -> None:
        if not delta:
            return
        spoken.append(delta)
        await emit("delta", {"text": delta})
        await publish_user(user_id, "message.delta", {"conversation_id": conv_id, "message_id": msg_id, "role": "customer_agent",
                                                      "agent_id": AGENT_ID, "text_delta": delta})

    error: str | None = None
    try:
        for hop in range(MAX_HOPS):
            remaining = WALL_CLOCK_S - (time.monotonic() - t0)
            if remaining < 2:
                break
            held: list[str] = []
            if spoken and not spoken[-1].endswith(("\n", " ")):
                held.append("\n\n")  # separate this hop's text from the previous hop's
            flushed = False
            saw_tool = False
            done_ev: dict | None = None
            final_hop = hop == MAX_HOPS - 1
            async for ev in llm.stream_chat(messages, agent=("customer", user_id), tools=None if final_hop else tools,
                                            max_tokens=MAX_TOKENS, timeout=min(15.0, remaining), extra_body=REASONING):
                if ev["type"] == "delta":
                    if flushed:
                        await say(ev["text"])
                    elif not saw_tool:
                        held.append(ev["text"])
                        if sum(map(len, held)) >= NARRATION_HOLD:
                            flushed = True
                            await say("".join(held))
                            held = []
                elif ev["type"] == "tool_call_start":
                    saw_tool = True
                elif ev["type"] == "done":
                    done_ev = ev
            if done_ev is None:
                break
            tool_calls = done_ev.get("tool_calls") or []
            if not tool_calls:  # held text (if any) was the real answer
                if "".join(held).strip():
                    await say("".join(held))
                break
            # held text that ended in tool calls was narration: dropped
            messages.append(done_ev["message"])  # unchanged: keeps extra_content / thought_signature
            for tc in tool_calls:
                name = tc.get("function", {}).get("name", "")
                args = _args(tc)
                used_tools.append(name)
                await emit("tool", {"name": name, "args": args})
                result = await run_tool(ctx, name, args)
                messages.append({"role": "tool", "tool_call_id": tc.get("id") or "", "content": json.dumps(result, default=str)[:6000]})
    except asyncio.CancelledError:  # the customer pressed Stop (POST /agent/turn/cancel)
        error = "stopped"
        cur = asyncio.current_task()
        if cur is not None and hasattr(cur, "uncancel"):
            cur.uncancel()  # finish persisting the partial reply below
    except llm.OutOfFuel:
        error = "out_of_fuel"
        await publish_user(user_id, "agent.fuel", {"agent_type": "customer", "agent_ref": user_id, "remaining_usd": "0",
                                                   "can_spend": False})
    except Exception as e:
        error = "llm_error"
        log.warning("concierge turn failed: %s: %s", type(e).__name__, str(e)[:200])

    text_out = "".join(spoken).strip()
    if error == "stopped":
        text_out = text_out or STOPPED_TEXT
    elif not text_out:
        text_out = OUT_OF_FUEL_TEXT if error == "out_of_fuel" else ("Done, have a look." if used_tools and not error else FALLBACK_TEXT)
        await say(text_out)
    if error == "stopped" and not "".join(spoken).strip():
        await say(text_out)

    async with session_scope() as s:
        s.add(Message(id=msg_id, conversation_id=conv_id, role="customer_agent", agent_id=AGENT_ID, text=text_out,
                      mode=mode if mode in ("chat", "voice") else "chat", source="caimex",
                      meta={"tools": used_tools, **({"error": error} if error else {})}))
    done_ev = {"conversation_id": conv_id, "message_id": msg_id, "role": "customer_agent", "agent_id": AGENT_ID, "text": text_out}
    if error == "stopped":
        done_ev["stopped"] = True
    await publish_user(user_id, "message.done", done_ev)
    done = {"message_id": msg_id, "conversation_id": conv_id, "text": text_out, "tools": used_tools}
    if error:
        done["error"] = error
    await emit("done", done)
    if not error:
        memory.extract_facts_bg(user_id, text, text_out)
    log.info("turn user=%s hops tools=%s %dms", user_id, used_tools, int((time.monotonic() - t0) * 1000))
    return done


def spawn_turn(**kw) -> asyncio.Task:
    return memory.spawn(run_turn(**kw))
