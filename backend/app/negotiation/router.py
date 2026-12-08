"""Negotiation endpoints (contracts/api.md). Moves stream over WS (negotiation.*).

POST /negotiations {product_id, max_budget, extras?} -> {negotiation_id, max_budget, ...}
GET  /negotiations/{id}                               -> {id, status, product, shop, max_budget, final_price, moves[]}
POST /negotiations/{id}/human {instruction}           -> {ok, parsed}
POST /negotiations/{id}/tts-done {seq}                -> {ok}   (HTTP twin of the WS "tts.done" message)
"""
from __future__ import annotations

import logging
import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_user
from app.catalogue import product_card
from app.db.models import Message, Negotiation, NegotiationMove, Product, Shop, User, new_id
from app.db.session import get_db, session_scope
from app.errors import api_error
from app.negotiation import director
from app.ws.hub import publish_user

log = logging.getLogger("negotiation")
router = APIRouter(tags=["negotiation"])


class StartIn(BaseModel):
    product_id: str
    max_budget: int = Field(gt=0)
    extras: list[str] | None = None
    conversation_id: str | None = None


@router.post("/negotiations")
async def start(body: StartIn, user: User = Depends(current_user)):
    try:
        return await director.start_negotiation(user.id, body.product_id, body.max_budget, body.extras, body.conversation_id)
    except director.NegotiationError as e:
        raise api_error(400 if "product" not in str(e) else 404, "bad_negotiation", str(e))


async def _own(db: AsyncSession, nid: str, user: User) -> Negotiation:
    neg = await db.get(Negotiation, nid)
    if neg is None or (neg.user_id != user.id and user.role != "admin"):
        raise api_error(404, "not_found", "No such negotiation")
    return neg


@router.get("/negotiations/{nid}")
async def get_negotiation(nid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    neg = await _own(db, nid, user)
    p, shop = await db.get(Product, neg.product_id), await db.get(Shop, neg.shop_id)
    moves = (await db.execute(select(NegotiationMove).where(NegotiationMove.negotiation_id == nid)
                              .order_by(NegotiationMove.seq))).scalars().all()
    return {"id": neg.id, "status": neg.status, "max_budget": neg.max_budget, "final_price": neg.final_price,
            "saved": (p.list_price - neg.final_price) if (p and neg.final_price is not None) else None,
            "extras": neg.extras or [], "conversation_id": neg.conversation_id, "running": nid in director.RUNNERS,
            "product": product_card(p, shop) if p else None,
            "shop": {"id": shop.id, "slug": shop.slug, "name": shop.name, "agent_name": shop.agent_name,
                     "voice_id": shop.agent_voice_id, "theme_color": shop.theme_color} if shop else None,
            "moves": [{"seq": m.seq, "actor": m.actor, "move": m.move, "amount": m.amount, "text": m.text,
                       "audio_url": m.audio_url, "ts": m.ts} for m in moves]}


# ── human interrupt ─────────────────────────────────────────────────────
_UNITS = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
                                     "fifteen sixteen seventeen eighteen nineteen".split())}
_TENS = {w: 10 * i for i, w in enumerate("_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()) if w != "_"}
_WALK = re.compile(r"\b(walk( away)?|forget it|cancel|stop|leave it|no deal|never ?mind)\b", re.I)


def words_to_int(text: str) -> int | None:
    """'three hundred twenty' -> 320, 'one thousand and fifty' -> 1050. None if no number words."""
    total, cur, seen = 0, 0, False
    for w in re.findall(r"[a-z]+", text.lower()):
        if w in _UNITS:
            cur += _UNITS[w]
            seen = True
        elif w in _TENS:
            cur += _TENS[w]
            seen = True
        elif w == "hundred" and seen:
            cur = max(cur, 1) * 100
        elif w == "thousand" and seen:
            total += max(cur, 1) * 1000
            cur = 0
        elif w == "and":
            continue
        elif seen:
            break
    return (total + cur) if seen else None


def parse_instruction_fallback(text: str) -> dict:
    out: dict = {}
    if _WALK.search(text):
        out["walk"] = True
    m = re.search(r"\d[\d,]*", text)
    n = int(m.group().replace(",", "")) if m else words_to_int(text)
    if n and n > 0:
        out["max_budget"] = n
    return out


async def parse_instruction(user_id: str, text: str, extras_ids: list[str]) -> dict:
    from app.services.caimex import llm

    prompt = ("Parse the customer's instruction to their negotiating agent into JSON with optional keys: "
              "max_budget (integer AIT tokens, their new ceiling), extras (list of ids chosen from "
              f"{extras_ids or []}), walk (true if they want to stop). Return {{}} if none apply.")
    try:
        res = await llm.chat([{"role": "system", "content": prompt}, {"role": "user", "content": text[:500]}],
                             agent=("customer", user_id), json=True, max_tokens=900, timeout=8,
                             extra_body={"reasoning_effort": "minimal"})
        data = res.json()
        if not isinstance(data, dict):
            raise ValueError
        out: dict = {}
        if isinstance(data.get("max_budget"), (int, float)) and data["max_budget"] > 0:
            out["max_budget"] = int(data["max_budget"])
        if isinstance(data.get("extras"), list):
            out["extras"] = [str(x) for x in data["extras"] if str(x) in extras_ids]
        if data.get("walk") is True:
            out["walk"] = True
        fb = parse_instruction_fallback(text)  # trust digits the human actually said over the model
        if "max_budget" in fb:
            out["max_budget"] = fb["max_budget"]
        return out
    except Exception as e:
        log.info("instruction LLM parse failed (%s); regex fallback", type(e).__name__)
        return parse_instruction_fallback(text)


class HumanIn(BaseModel):
    instruction: str = Field(min_length=1, max_length=500)


@router.post("/negotiations/{nid}/human")
async def human(nid: str, body: HumanIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from app.money.wallet import get_wallet

    neg = await _own(db, nid, user)
    r = director.RUNNERS.get(nid)
    if r is None or neg.status in ("settled", "walked", "cancelled"):
        raise api_error(409, "not_running", "This negotiation is already over")
    parsed = await parse_instruction(user.id, body.instruction, [str(x.get("id")) for x in r.extras_catalog])
    if "max_budget" in parsed:
        async with session_scope() as s:
            bal = (await get_wallet(s, user.id))["balance"]
        parsed["max_budget"] = min(parsed["max_budget"], bal)
    msg_id = new_id("m")
    async with session_scope() as s:
        s.add(Message(id=msg_id, conversation_id=r.conversation_id, role="user", text=body.instruction, mode="voice",
                      source="engine", meta={"negotiation_id": nid}))
    await publish_user(user.id, "message.user", {"conversation_id": r.conversation_id, "message_id": msg_id,
                                                 "text": body.instruction, "mode": "voice", "device": "phone"})
    try:
        res = await director.human_update(nid, parsed.get("max_budget"), parsed.get("extras"), bool(parsed.get("walk")))
    except director.NegotiationError as e:
        raise api_error(409, "not_running", str(e))
    ev = {"negotiation_id": nid, "instruction": body.instruction}
    if "max_budget" in parsed:
        ev["new_max_budget"] = res["max_budget"]
    if parsed.get("walk"):
        ev["walk"] = True
    if parsed.get("extras") is not None:
        ev["extras"] = res["extras"]
    await publish_user(user.id, "negotiation.human", ev)
    return {"ok": True, "parsed": parsed}


class TtsDoneIn(BaseModel):
    seq: int


@router.post("/negotiations/{nid}/tts-done")
async def tts_done(nid: str, body: TtsDoneIn, user: User = Depends(current_user)):
    return {"ok": director.ack_tts(nid, body.seq, user.id)}
