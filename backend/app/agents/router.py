"""Agent endpoints (contracts/api.md).

POST /agent/turn {conversation_id?, text, mode, net, page?} -> SSE: event delta {text} · tool {name,args} · done {message_id, conversation_id}
POST /conversations {page?}                                   -> {id, created_at, context}
GET  /conversations                                           -> [{id, created_at, context}] (own, newest first)
GET  /conversations/{id}/messages?limit=50                    -> [{id, role, agent_id, text, mode, source, meta, created_at}]
Everything the turn does is also broadcast over WS (message.*, ui.action, search.results).
"""
from __future__ import annotations

import asyncio
import json
from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sse_starlette.sse import EventSourceResponse

from app.agents import concierge
from app.auth import current_user
from app.db.models import Conversation, Message, User
from app.db.session import get_db
from app.errors import api_error

router = APIRouter(tags=["agent"])

_DONE = object()
# Running turns per user, so the customer's Stop button can cancel them (POST /agent/turn/cancel).
TURNS: dict[str, set[asyncio.Task]] = {}


class TurnIn(BaseModel):
    conversation_id: str | None = None
    text: str = Field(min_length=1, max_length=2000)
    mode: Literal["chat", "voice"] = "chat"
    net: Literal["normal", "low"] = "normal"
    page: Any = None
    device: str = "phone"


@router.post("/agent/turn")
async def agent_turn(body: TurnIn, user: User = Depends(current_user)):
    try:
        conv_id = await concierge.get_or_create_conversation(user.id, body.conversation_id, body.page)
    except concierge.TurnError as e:
        raise api_error(404, "not_found", str(e))
    q: asyncio.Queue = asyncio.Queue()

    async def emit(event: str, data: dict) -> None:
        await q.put((event, data))

    async def runner() -> None:
        try:
            await concierge.run_turn(user.id, body.text, conversation_id=conv_id, mode=body.mode, net=body.net,
                                     device=body.device, emit=emit)
        except Exception as e:  # pragma: no cover - run_turn handles its own errors
            await q.put(("error", {"code": "turn_failed", "message": str(e)[:200]}))
        finally:
            await q.put(_DONE)

    # The turn keeps running (and is persisted) even if the client disconnects mid-stream (a flaky phone
    # network must not lose the reply). To stop it, the client calls POST /agent/turn/cancel.
    task = concierge.memory.spawn(runner())
    TURNS.setdefault(user.id, set()).add(task)
    task.add_done_callback(lambda t, uid=user.id: TURNS.get(uid, set()).discard(t))

    async def gen():
        while True:
            item = await q.get()
            if item is _DONE:
                return
            event, data = item
            yield {"event": event, "data": json.dumps(data, default=str)}

    return EventSourceResponse(gen(), ping=15)


class CancelIn(BaseModel):
    conversation_id: str | None = None


@router.post("/agent/turn/cancel")
async def agent_turn_cancel(body: CancelIn | None = None, user: User = Depends(current_user)):
    """Stop button: cancel the customer's running concierge turn(s). The partial reply is saved and closed with
    message.done {stopped: true}. Idempotent: nothing running → {cancelled: 0}."""
    tasks = [t for t in TURNS.get(user.id, set()) if not t.done()]
    for t in tasks:
        t.cancel()
    return {"ok": True, "cancelled": len(tasks)}


class ConvIn(BaseModel):
    page: Any = None


def _conv(c: Conversation) -> dict:
    return {"id": c.id, "created_at": c.created_at, "context": c.context or {}}


@router.post("/conversations")
async def create_conversation(body: ConvIn | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    c = Conversation(user_id=user.id, context={"page": body.page} if body and body.page else {})
    db.add(c)
    await db.commit()
    return _conv(c)


@router.get("/conversations")
async def list_conversations(limit: int = 20, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Conversation).where(Conversation.user_id == user.id)
                             .order_by(Conversation.created_at.desc()).limit(min(max(limit, 1), 100)))).scalars().all()
    return [_conv(c) for c in rows]


@router.get("/conversations/{cid}/messages")
async def conversation_messages(cid: str, limit: int = 50, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    c = await db.get(Conversation, cid)
    if c is None or (c.user_id != user.id and user.role != "admin"):
        raise api_error(404, "not_found", "No such conversation")
    rows = (await db.execute(select(Message).where(Message.conversation_id == cid)
                             .order_by(Message.created_at.desc()).limit(min(max(limit, 1), 500)))).scalars().all()
    return [{"id": m.id, "role": m.role, "agent_id": m.agent_id, "text": m.text, "mode": m.mode, "source": m.source,
             "meta": m.meta or {}, "created_at": m.created_at} for m in reversed(rows)]
