"""Realtime hub (contracts/events.md).

    from app.ws.hub import publish
    await publish(f"user:{user.id}", "wallet.updated", {"balance": 900, "held": 100})

publish() persists the event (so reconnects can replay with since=) and then fans out to every
socket in the room. Call it AFTER your own DB transaction has committed.

Client → server messages are routed to handlers registered with `on_client_message(type, fn)`;
e.g. the negotiation Director registers "tts.done".
"""
from __future__ import annotations

import asyncio
import json
import logging
from collections import defaultdict
from typing import Any, Awaitable, Callable

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.db.models import Event
from app.db.session import session_scope

log = logging.getLogger("ws")
router = APIRouter()

ClientHandler = Callable[[dict, "Conn"], Awaitable[None]]


class Conn:
    def __init__(self, ws: WebSocket, room: str, user_id: str | None, device: str = "unknown"):
        self.ws, self.room, self.user_id, self.device = ws, room, user_id, device
        self.id = f"{device}-{id(ws)}"

    async def send(self, payload: dict) -> None:
        await self.ws.send_text(json.dumps(payload, default=str))


class Hub:
    def __init__(self) -> None:
        self.rooms: dict[str, set[Conn]] = defaultdict(set)
        self.handlers: dict[str, list[ClientHandler]] = defaultdict(list)
        self.lock = asyncio.Lock()

    def envelope(self, ev: Event) -> dict:
        return {"id": ev.id, "type": ev.type, "room": ev.room, "ts": ev.ts.isoformat().replace("+00:00", "Z"), "data": ev.data}

    async def publish(self, room: str, type: str, data: dict[str, Any]) -> dict:
        async with session_scope() as s:
            ev = Event(room=room, type=type, data=json.loads(json.dumps(data, default=str)))
            s.add(ev)
            await s.flush()
            env = self.envelope(ev)
        await self.fanout(room, env)
        return env

    async def fanout(self, room: str, env: dict) -> None:
        dead = []
        for c in list(self.rooms.get(room, ())):
            try:
                await c.send(env)
            except Exception:
                dead.append(c)
        for c in dead:
            self.rooms[room].discard(c)

    async def replay(self, conn: Conn, since: int) -> None:
        async with session_scope() as s:
            rows = (await s.execute(select(Event).where(Event.room == conn.room, Event.id > since).order_by(Event.id).limit(500))).scalars().all()
            envs = [self.envelope(e) for e in rows]
        for env in envs:
            await conn.send(env)

    async def presence(self, room: str) -> None:
        devices = [{"id": c.id, "label": c.device} for c in self.rooms.get(room, ())]
        await self.fanout(room, {"id": None, "type": "presence", "room": room, "ts": None, "data": {"devices": devices}})


hub = Hub()


async def publish(room: str, type: str, data: dict[str, Any]) -> dict:
    return await hub.publish(room, type, data)


async def publish_user(user_id: str, type: str, data: dict[str, Any]) -> dict:
    return await hub.publish(f"user:{user_id}", type, data)


async def publish_shop(shop_id: str, type: str, data: dict[str, Any]) -> dict:
    return await hub.publish(f"shop:{shop_id}", type, data)


def on_client_message(type: str, fn: ClientHandler) -> None:
    hub.handlers[type].append(fn)


@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket, room: str, token: str = "", since: int | None = None):
    from app.auth import room_allowed, user_from_token

    user = await user_from_token(token) if token else None
    if not room_allowed(user, room):
        # accept first so the browser actually sees code 1008 (a pre-accept close is a bare HTTP 403 → code 1006),
        # which tells the client to drop its stale token and sign in again instead of retrying forever.
        await ws.accept()
        await ws.close(code=1008)
        return
    await ws.accept()
    conn = Conn(ws, room, user.id if user else None)
    async with hub.lock:
        hub.rooms[room].add(conn)
    try:
        if since is not None:
            await hub.replay(conn, since)
        await hub.presence(room)
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            t = msg.get("type")
            if t == "ping":
                await conn.send({"type": "pong"})
            elif t == "hello":
                conn.device = msg.get("device", "unknown")
                await hub.presence(room)
            elif t == "net.mode":
                await publish(room, "net.mode", {"mode": msg.get("mode", "normal"), "device": conn.device})
            for h in hub.handlers.get(t, []):
                try:
                    await h(msg, conn)
                except Exception:  # a bad handler must never kill the socket
                    log.exception("ws handler %s failed", t)
    except WebSocketDisconnect:
        pass
    finally:
        hub.rooms[room].discard(conn)
        await hub.presence(room)


@router.get("/events")
async def poll_events(room: str, since: int = 0, token: str = ""):
    """Long-poll fallback for hostile venue networks (returns immediately; client polls ~1 s)."""
    from app.auth import room_allowed, user_from_token
    from app.errors import api_error

    user = await user_from_token(token) if token else None
    if not room_allowed(user, room):
        raise api_error(403, "forbidden", "Not your room")
    async with session_scope() as s:
        rows = (await s.execute(select(Event).where(Event.room == room, Event.id > since).order_by(Event.id).limit(200))).scalars().all()
        return [hub.envelope(e) for e in rows]
