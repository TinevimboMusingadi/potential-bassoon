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

from app.auth import current_owner, current_user
from app.catalogue import product_card
from app.db.models import Message, Negotiation, NegotiationMove, Product, Shop, User, new_id
from app.db.session import get_db, session_scope
from app.errors import api_error
from app.negotiation import director
from app.ws.hub import publish_shop, publish_user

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
    ev = {"negotiation_id": nid, "instruction": body.instruction, "by": "customer"}
    if "max_budget" in parsed:
        ev["new_max_budget"] = res["max_budget"]
    if parsed.get("walk"):
        ev["walk"] = True
    if parsed.get("extras") is not None:
        ev["extras"] = res["extras"]
    await publish_user(user.id, "negotiation.human", ev)
    return {"ok": True, "parsed": parsed}


@router.post("/negotiations/{nid}/stop")
async def stop_negotiation(nid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """The customer's Stop button. A running negotiation ends cleanly (walked, a polite closing line,
    negotiation.settled {stopped} + negotiation.ended); nothing is locked. If it already settled and the escrow
    is still waiting for approval, Stop is the customer's own "reject": the escrow is refunded."""
    neg = await _own(db, nid, user)
    if nid in director.RUNNERS:
        try:
            return await director.stop(nid, user.id)
        except director.NegotiationError as e:
            if "settled" not in str(e):
                raise api_error(409, "not_running", str(e))
            import asyncio

            for _ in range(40):  # settling right now: wait for the escrow lock, then refund it below
                if nid not in director.RUNNERS:
                    break
                await asyncio.sleep(0.1)
            await db.refresh(neg)
    if neg.status in ("walked", "cancelled"):
        return {"ok": True, "status": neg.status, "already": True}
    if neg.status == "settled":
        from app.db.models import Approval, Escrow
        from app.money.approvals import _decide_escrow

        esc = (await db.execute(select(Escrow).where(Escrow.negotiation_id == nid))).scalars().first()
        if esc is not None and esc.status == "locked":
            appr = (await db.execute(select(Approval).where(Approval.kind == "escrow", Approval.ref_id == esc.id))).scalars().first()
            if appr is not None and appr.status == "pending":
                esc_id = esc.id
                await db.rollback()  # release our read transaction before the ledger write
                res = await _decide_escrow(esc_id, "reject", user)
                return {"ok": True, "status": "settled", "refunded": res.get("status") == "rejected", "escrow_id": esc_id}
        raise api_error(409, "already_settled", "This deal is already agreed. Reject or approve it instead.")
    raise api_error(409, "not_running", "This negotiation is not running")


class TtsDoneIn(BaseModel):
    seq: int


@router.post("/negotiations/{nid}/tts-done")
async def tts_done(nid: str, body: TtsDoneIn, user: User = Depends(current_user)):
    return {"ok": director.ack_tts(nid, body.seq, user.id)}


# ── the shop owner joins (D-0xx: the other human) ────────────────────────
OWNER_NAMES = {"harare-tailoring": "Rudo", "kopje-kicks": "Tsitsi", "mbare-leather": "Chipo", "sable-and-steel": "Tatenda",
               "zuva-atelier": "Vimbai", "avenues-tech": "Kuda", "borrowdale-motors": "Munya", "highfield-fabrics": "Shamiso",
               "kumusha-home": "Ruvimbo", "pulse-wearables": "Thandeka", "ruva-hair-beauty": "Nyarai"}
_GIFT = re.compile(r"\b(?:throw in|add|include|give (?:them |him |her )?|chuck in|offer)\s+(?:a |an |the |some )?(free\s+)?"
                   r"([a-z][a-z\- ]{1,40}?)(?=\s*(?:$|[.,!;]|\bfor free\b|\bfree\b|\bon the house\b|\band\b|\bif\b|\bto\b))", re.I)
_FREE = re.compile(r"\bfree\s+([a-z][a-z\-]{2,30}(?:\s+[a-z\-]{3,30})?)", re.I)
_CLOSE = re.compile(r"\b(close (?:the |it|this)?\s*(?:deal)?|seal (?:the |it)|accept (?:their|the|his|her) offer|take (?:their|the) offer|"
                    r"just sell|let (?:it|them) have it|deal done)\b", re.I)
_HOLD = re.compile(r"\b(?:below|under|less than|hold(?: at| firm at)?|at least|minimum|min|floor|final|firm at|no lower than|"
                   r"not a cent under|stay at|keep it at)\b", re.I)


def parse_owner_instruction(text: str, mode: str = "instruct") -> dict:
    """Deterministic: {hold_at?, gifts?, close?}. Prices still come from the engine, which clamps hold_at."""
    out: dict = {}
    t = text.strip()
    nums = [int(n.replace(",", "")) for n in re.findall(r"\d[\d,]*", t) if n.replace(",", "").isdigit()]
    if nums and (_HOLD.search(t) or mode == "say"):
        out["hold_at"] = nums[0]
    gifts: list[str] = []
    for m in _GIFT.finditer(t):
        g = re.sub(r"\s+", " ", m.group(2)).strip().lower()
        if g and not re.search(r"\d|discount|price|tokens?|ait", g):
            gifts.append(g)
    for m in _FREE.finditer(t):
        g = re.sub(r"\s+", " ", m.group(1)).strip().lower()
        if g not in gifts and not any(g in x or x in g for x in gifts) and not re.search(r"\d|discount|price|tokens?", g):
            gifts.append(g)
    if gifts:
        out["gifts"] = [g if g.startswith("free ") else f"free {g}" for g in gifts[:3]]
    if _CLOSE.search(t):
        out["close"] = True
    return out


def owner_display_name(user: User, shop: Shop) -> str:
    n = (user.name or "").strip()
    if n and not n.lower().endswith(" owner") and user.role == "owner":
        return n.split()[0]
    return OWNER_NAMES.get(shop.slug, "")


def _public_summary(owner: str, agent: str, parsed: dict) -> str:
    """What the CUSTOMER sees of a private owner→agent instruction (never a hold price)."""
    bits = []
    if parsed.get("gifts"):
        bits.append(f"throw in {' and '.join(parsed['gifts'])}")
    if parsed.get("close"):
        bits.append("close the deal")
    if not bits:
        return f"{owner} gave {agent} a quiet word."
    return f"{owner} told {agent} to {' and '.join(bits)}."


def _owner_note(owner: str, parsed: dict, said: str | None = None) -> str:
    bits = []
    if said:
        bits.append(f"Your shop owner {owner} just spoke to the customer directly; agree with your owner warmly.")
    if parsed.get("gifts"):
        bits.append(f"Your owner {owner} says to throw in {' and '.join(parsed['gifts'])} at no charge: mention it.")
    if parsed.get("close"):
        bits.append(f"Your owner {owner} wants to close the deal now.")
    if parsed.get("hold_at") and not parsed.get("close"):
        bits.append("Your owner wants you to hold firm on price.")
    return " ".join(bits)


owner_router = APIRouter(tags=["owner"])


def _neg_public(neg: Negotiation, p: Product | None, shop: Shop, moves: list, customer: str) -> dict:
    """Owner view of a negotiation: no customer budget, no floor."""
    return {"id": neg.id, "status": neg.status, "final_price": neg.final_price, "running": neg.id in director.RUNNERS,
            "created_at": neg.created_at, "customer_name": customer,
            "product": product_card(p, shop) if p else None,
            "shop": {"id": shop.id, "slug": shop.slug, "name": shop.name, "agent_name": shop.agent_name,
                     "voice_id": shop.agent_voice_id, "theme_color": shop.theme_color},
            "moves": [{"seq": m.seq, "actor": m.actor, "move": m.move, "amount": m.amount, "text": m.text,
                       "audio_url": m.audio_url, "ts": m.ts} for m in moves]}


@owner_router.get("/owner/negotiations")
async def owner_negotiations(status: str | None = None, shop: str | None = None, limit: int = 20,
                             user: User = Depends(current_owner), db: AsyncSession = Depends(get_db)):
    """?status=live → the shop's running negotiations (what the owner can join). Else the latest ones."""
    from app.money.owner import owner_shop

    sh = await owner_shop(db, user, shop)
    q = select(Negotiation).where(Negotiation.shop_id == sh.id)
    if status == "live":
        q = q.where(Negotiation.id.in_(list(director.RUNNERS.keys()) or ["-"]))
    elif status:
        q = q.where(Negotiation.status.in_([x.strip() for x in status.split(",") if x.strip()]))
    rows = (await db.execute(q.order_by(Negotiation.created_at.desc()).limit(min(max(limit, 1), 100)))).scalars().all()
    out = []
    for neg in rows:
        p = await db.get(Product, neg.product_id)
        cust = await db.get(User, neg.user_id)
        moves = (await db.execute(select(NegotiationMove).where(NegotiationMove.negotiation_id == neg.id)
                                  .order_by(NegotiationMove.seq))).scalars().all()
        out.append(_neg_public(neg, p, sh, list(moves), (cust.name if cust else "") or "A customer"))
    return out


class OwnerHumanIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    mode: str = Field(default="instruct", pattern="^(instruct|say)$")  # instruct = to my agent · say = to the customer


@owner_router.post("/owner/negotiations/{nid}/human")
async def owner_human(nid: str, body: OwnerHumanIn, shop: str | None = None, user: User = Depends(current_owner),
                      db: AsyncSession = Depends(get_db)):
    """The shop owner joins a live negotiation: an instruction to their own agent, or a line said straight to the
    customer. Clamped by code (engine.seller_update): never below floor_price, never above list or the last ask."""
    from app.money.owner import owner_shop

    sh = await owner_shop(db, user, shop)
    neg = await db.get(Negotiation, nid)
    if neg is None or neg.shop_id != sh.id:
        raise api_error(404, "not_found", "No such negotiation in your shop")
    r = director.RUNNERS.get(nid)
    if r is None or neg.status in ("settled", "walked", "cancelled"):
        raise api_error(409, "not_running", "This negotiation is already over")
    agent = sh.agent_name or "your agent"
    owner_name = owner_display_name(user, sh)
    owner = owner_name or f"{agent}'s owner"
    parsed = parse_owner_instruction(body.text, body.mode)
    try:
        res = await director.owner_update(nid, hold_at=parsed.get("hold_at"), gifts=parsed.get("gifts"),
                                          close=bool(parsed.get("close")),
                                          note=_owner_note(owner, parsed, body.text if body.mode == "say" else None))
    except director.NegotiationError as e:
        raise api_error(409, "not_running", str(e))
    label = f"{agent}'s owner ({owner_name})" if owner_name else f"{agent}'s owner"
    public = body.text if body.mode == "say" else _public_summary(owner, agent, parsed)
    text = f"{label} says: {body.text}" if body.mode == "say" else public
    msg_id = new_id("m")
    async with session_scope() as s:
        s.add(Message(id=msg_id, conversation_id=r.conversation_id, role="store_agent", agent_id=f"owner:{sh.slug}",
                      text=text, mode="chat", source="owner",
                      meta={"negotiation_id": nid, "by": "owner", "owner_name": owner, "owner_mode": body.mode}))
    await publish_user(r.user_id, "message.done", {"conversation_id": r.conversation_id, "message_id": msg_id,
                                                   "role": "store_agent", "agent_id": f"owner:{sh.slug}", "text": text,
                                                   "by": "owner", "speaker": label})
    ev = {"negotiation_id": nid, "by": "owner", "mode": body.mode, "owner_name": owner, "agent_name": agent,
          "instruction": public}
    if parsed.get("gifts"):
        ev["gifts"] = parsed["gifts"]
    if res.get("close"):
        ev["close"] = True
    await publish_user(r.user_id, "negotiation.human", ev)
    # the owner's own room sees their exact words (and whether a hold was applied; never the floor itself)
    await publish_shop(sh.id, "negotiation.human", {**ev, "instruction": body.text, "hold": bool(res.get("hold"))})
    return {"ok": True, "parsed": {k: v for k, v in parsed.items() if k != "hold_at"}, "hold_applied": bool(res.get("hold")),
            "gifts": res.get("gifts", []), "close": bool(res.get("close")), "owner_name": owner}


router.include_router(owner_router)  # /owner/negotiations* live with the negotiation code (main includes `router`)
