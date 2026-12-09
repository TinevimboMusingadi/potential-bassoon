"""The Director: one asyncio task per negotiation, voice-paced (PLAN-INFRA §5.4, D-012).

    res = await start_negotiation(user_id, "ht-p01", 380, ["tie"], conversation_id)   # -> {negotiation_id, ...}
    await human_update(negotiation_id, max_budget=400)                                 # from POST /negotiations/{id}/human
    ack_tts(negotiation_id, seq)                                                       # client "tts.done" (WS) or POST

Per move: engine computes it (instant) → the LLM writes the line (sales persona on ("sales", slug), concierge on
("customer", user_id)), validated to contain exactly the engine's amount, else a persona template → optional server TTS
(VOICE team's app.voice.tts.synthesize_to_url) → NegotiationMove + Message rows → message.done + negotiation.move →
wait for tts.done(seq) or clamp(len(text)·60 ms, 1.5 s, 8 s). The next line is prepared while the current one plays.
"""
from __future__ import annotations

import asyncio
import copy
import importlib
import inspect
import logging
import random
import re
from dataclasses import dataclass, field

from sqlalchemy import select

from app.agents.prompts import CONCIERGE_VOICE, buyer_line_messages, detect_language, seller_line_messages
from app.catalogue import product_card
from app.db.models import Conversation, Message, Negotiation, NegotiationMove, Product, Shop, new_id
from app.db.session import session_scope
from app.negotiation.engine import Engine, Move
from app.ws import hub
from app.ws.hub import publish_user

log = logging.getLogger("director")

# Test / rehearsal knobs (settings-free on purpose): multiply every wait by this.
DIRECTOR_TIMEOUT_SCALE = 1.0
HUMAN_WAIT_S = 10.0
LINE_TIMEOUT_S = 9.0
LINE_MAX_TOKENS = 900  # glm-5.3-flash reasons first (~500 tokens) even for one line
LINE_MODEL: str | None = None  # None = settings.model_agent
LOOKAHEAD = 2  # moves prepared ahead of the one being spoken
LINE_EXTRA = {"reasoning_effort": "minimal"}
TTS_ENABLED = True

RUNNERS: dict[str, "Runner"] = {}


class NegotiationError(Exception):
    pass


@dataclass
class Prepared:
    move: Move
    text: str
    audio_url: str | None = None


@dataclass
class Runner:
    negotiation_id: str
    user_id: str
    conversation_id: str
    engine: Engine
    shop: Shop
    product_title: str
    product_card: dict
    list_price: int
    extras_catalog: list[dict]
    acks: dict[int, asyncio.Event] = field(default_factory=dict)
    human_event: asyncio.Event = field(default_factory=asyncio.Event)
    task: asyncio.Task | None = None
    customer_name: str = ""
    lang: str = "mixed"  # en | mixed | sn | nd: the customer's language, mirrored by both agents' lines
    owner_note: str = ""  # the shop owner's latest instruction, woven into the agent's next line (no numbers)
    rev: int = 0  # bumps on every human/owner change: speculative lines prepared before it are re-written
    settling: bool = False
    stopped: bool = False

    def ack(self, seq: int) -> asyncio.Event:
        return self.acks.setdefault(seq, asyncio.Event())


def _scale(s: float) -> float:
    return max(0.0, s * DIRECTOR_TIMEOUT_SCALE)


def speak_timeout(text: str) -> float:
    return _scale(min(8.0, max(1.5, len(text) * 0.06)))


# Events that the shop owner's live view (room shop:{shop_id}) also gets. Never the customer's budget or
# their private instructions; never the floor (the engine doesn't expose it).
SHOP_EVENTS = {"negotiation.started", "negotiation.move", "negotiation.settled", "negotiation.ended"}


async def pub(r: "Runner", type: str, data: dict) -> None:
    await publish_user(r.user_id, type, data)
    if type in SHOP_EVENTS:
        shop_data = {k: v for k, v in data.items() if k not in ("max_budget", "conversation_id")}
        if type == "negotiation.started":
            shop_data["customer_name"] = r.customer_name
        try:
            await hub.publish_shop(r.shop.id, type, shop_data)
        except Exception:  # the owner's view must never break the customer's negotiation
            log.exception("shop publish failed")


# ── lines ───────────────────────────────────────────────────────────────
_NUM = re.compile(r"\d[\d,]*")


def line_ok(text: str, amount: int | None) -> bool:
    text = (text or "").strip()
    if not text or len(text.split()) > 28:
        return False
    nums = {int(n.replace(",", "")) for n in _NUM.findall(text) if n.replace(",", "").isdigit()}
    if amount is None:
        return not nums
    return nums == {amount}


def template_line(actor: str, move: Move, shop: Shop, title: str) -> str:
    a = move.amount
    catch = (shop.agent_catchphrases or ["Quality speaks for itself."])[0]
    if actor == "seller":
        return {
            "ASK": f"Mhoro! The {title} is {a} tokens. {catch}",
            "COUNTER": f"Eish, {a} tokens, final offer!" if move.t >= 6 else f"For you, my friend, {a} tokens.",
            "ACCEPT": f"You drive a hard bargain. {a} tokens, deal!",
            "WALK": "No problem, my door is always open.",
        }.get(move.move, f"{a} tokens.")
    return {
        "OPEN": f"Mhoro {shop.agent_name}! My customer loves the {title}. What's your best price?",
        "OFFER": f"That's steep. I can do {a} tokens.",
        "ACCEPT": f"Deal at {a} tokens! Locking it in escrow now.",
        "WALK": "Sorry, that's over my customer's budget. We'll pass for now.",
        "ASK_HUMAN": f"They won't go below {a} tokens. Want to raise your budget?",
    }.get(move.move, f"{a} tokens.")


async def write_line(r: Runner, move: Move) -> str:
    from app.services.caimex import llm

    note = ""
    if move.move == "ACCEPT" and move.extras_granted:
        by_id = {str(x.get("id")): x.get("label", x.get("id")) for x in r.extras_catalog}
        labels = [str(by_id.get(g, g)) for g in move.extras_granted]
        note = f"Mention that {', '.join(labels)} is included."
    if move.actor == "seller" and r.owner_note:
        note = (note + " " + r.owner_note).strip()
    if move.actor == "seller":
        msgs, agent = seller_line_messages(r.shop, r.product_title, move.move, move.amount, note, lang=r.lang), ("sales", r.shop.slug)
    else:
        msgs, agent = buyer_line_messages(r.shop, r.product_title, move.move, move.amount, note, lang=r.lang), ("customer", r.user_id)
    try:
        res = await asyncio.wait_for(llm.chat(msgs, agent=agent, max_tokens=LINE_MAX_TOKENS, timeout=LINE_TIMEOUT_S,
                                              temperature=0.9, model=LINE_MODEL, extra_body=LINE_EXTRA), LINE_TIMEOUT_S + 1)
        text = res.text.strip().strip('"').strip()
        if res.finish_reason != "length" and line_ok(text, move.amount):
            return text
        log.info("line rejected for %s seq %s: %r", r.negotiation_id, move.seq, text[:80])
    except Exception as e:
        log.info("line LLM failed (%s); using template", type(e).__name__)
    return template_line(move.actor, move, r.shop, r.product_title)


async def synth(r: Runner, move: Move, text: str) -> str | None:
    if not TTS_ENABLED:
        return None
    try:
        mod = importlib.import_module("app.voice.tts")
    except Exception:
        return None
    fn = getattr(mod, "synthesize_to_url", None)
    if fn is None:
        return None
    voice = r.shop.agent_voice_id if move.actor == "seller" else CONCIERGE_VOICE
    agent = ("sales", r.shop.slug) if move.actor == "seller" else ("customer", r.user_id)
    try:
        kw = {"agent": agent} if "agent" in inspect.signature(fn).parameters else {}
        return await asyncio.wait_for(fn(text, voice, **kw), 10)
    except Exception as e:
        log.info("tts failed (%s)", type(e).__name__)
        return None


async def prepare(r: Runner, move: Move) -> Prepared:
    text = await write_line(r, move)
    return Prepared(move, text, await synth(r, move, text))


# ── emitting ────────────────────────────────────────────────────────────
async def emit_move(r: Runner, p: Prepared) -> None:
    m = p.move
    voice_id = r.shop.agent_voice_id if m.actor == "seller" else CONCIERGE_VOICE
    role = "store_agent" if m.actor == "seller" else "customer_agent"
    agent_id = f"sales:{r.shop.slug}" if m.actor == "seller" else "concierge"
    msg_id = new_id("m")
    async with session_scope() as s:
        s.add(NegotiationMove(negotiation_id=r.negotiation_id, seq=m.seq, actor=m.actor, move=m.move, amount=m.amount,
                              text=p.text, audio_url=p.audio_url))
        s.add(Message(id=msg_id, conversation_id=r.conversation_id, role=role, agent_id=agent_id, text=p.text, mode="voice",
                      source="engine", meta={"negotiation_id": r.negotiation_id, "seq": m.seq, "move": m.move,
                                             "amount": m.amount, "voice_id": voice_id, "audio_url": p.audio_url}))
        if m.move == "ASK_HUMAN":
            neg = await s.get(Negotiation, r.negotiation_id)
            if neg is not None:
                neg.status = "ask_human"
    await publish_user(r.user_id, "message.done", {"conversation_id": r.conversation_id, "message_id": msg_id, "role": role,
                                                  "agent_id": agent_id, "text": p.text, "voice_id": voice_id})
    if m.actor == "seller" and r.owner_note:
        r.owner_note = ""  # said once
    data = {"negotiation_id": r.negotiation_id, "seq": m.seq, "actor": m.actor, "move": m.move, "amount": m.amount,
            "text": p.text, "voice_id": voice_id}
    if p.audio_url:
        data["audio_url"] = p.audio_url
    if m.extras_granted or m.extras_declined:
        data["extras_granted"], data["extras_declined"] = m.extras_granted, m.extras_declined
    await pub(r, "negotiation.move", data)


async def wait_spoken(r: Runner, p: Prepared) -> None:
    ev = r.ack(p.move.seq)
    try:
        await asyncio.wait_for(ev.wait(), speak_timeout(p.text))
    except asyncio.TimeoutError:
        pass


async def settle(r: Runner) -> None:
    r.settling = True
    eng = r.engine
    status = "settled" if eng.status == "settled" else "walked"
    async with session_scope() as s:
        neg = await s.get(Negotiation, r.negotiation_id)
        if neg is not None:
            neg.status = status
            neg.final_price = eng.final_price
            if status == "settled":
                granted = eng.moves[-1].extras_granted if eng.moves else []
                neg.extras = [x for x in r.extras_catalog if x.get("id") in granted]
    data: dict = {"negotiation_id": r.negotiation_id, "status": status}
    if status == "settled" and eng.final_price is not None:
        data["final_price"] = eng.final_price
        data["saved"] = r.list_price - eng.final_price
        if eng.moves and eng.moves[-1].extras_granted:
            data["extras"] = eng.moves[-1].extras_granted
    await pub(r, "negotiation.settled", data)
    await pub(r, "negotiation.ended", {"negotiation_id": r.negotiation_id, "status": status, "reason": status})
    if status != "settled":
        return
    from app.agents import memory

    memory.spawn(memory.add_episode(r.user_id, f"Bought {r.product_title} from {r.shop.name} ({r.shop.agent_name}) for "
                                                f"{eng.final_price} AIT, list {r.list_price}, saved {r.list_price - (eng.final_price or 0)}."))
    from app.money import escrow
    from app.money.ledger import InsufficientFunds

    try:
        await escrow.lock_for_negotiation(r.negotiation_id)
    except NotImplementedError:
        await publish_user(r.user_id, "error", {"code": "escrow_unavailable", "message": "Escrow isn't available yet.", "retry": True})
    except InsufficientFunds:
        await publish_user(r.user_id, "error", {"code": "insufficient_funds", "message": "Not enough AIT in your wallet to lock this deal."})
    except Exception as e:
        log.exception("escrow lock failed for %s", r.negotiation_id)
        await publish_user(r.user_id, "error", {"code": "escrow_failed", "message": str(e)[:200]})


# ── the loop ────────────────────────────────────────────────────────────
def lookahead(eng: Engine, n: int) -> list[Move]:
    """The next n moves if nobody interrupts (computed on a copy; the real engine is untouched)."""
    sim, out = copy.deepcopy(eng), []
    while len(out) < n and (m := sim.next_move()) is not None:
        out.append(m)
    return out


class Pipeline:
    """Speculatively prepares (line + audio) the next LOOKAHEAD moves while the current one is spoken."""

    def __init__(self, r: Runner):
        self.r = r
        self.spec: dict[int, tuple[Move, asyncio.Task, int]] = {}

    def schedule(self) -> None:
        wanted = lookahead(self.r.engine, LOOKAHEAD)
        if self.r.engine.status == "ask_human" or (wanted and wanted[-1].move == "ASK_HUMAN"):
            sim = copy.deepcopy(self.r.engine)  # likely outcome if nobody answers: have the WALK line ready
            while sim.next_move() is not None:
                pass
            sim.human_update(walk=True)
            if (w := sim.next_move()) is not None:
                wanted.append(w)
        keep = {m.seq for m in wanted}
        for seq in [k for k in self.spec if k not in keep]:
            self.spec.pop(seq)[1].cancel()
        for m in wanted:
            cur = self.spec.get(m.seq)
            if cur is not None and cur[0].same_as(m) and cur[2] == self.r.rev:
                continue
            if cur is not None:
                cur[1].cancel()
            self.spec[m.seq] = (m, asyncio.create_task(prepare(self.r, m)), self.r.rev)

    async def take(self, move: Move) -> Prepared:
        cur = self.spec.pop(move.seq, None)
        if cur is not None and cur[0].same_as(move) and cur[2] == self.r.rev:
            try:
                p = await cur[1]
                return Prepared(move, p.text, p.audio_url)
            except Exception:
                pass
        elif cur is not None:
            cur[1].cancel()
        return await prepare(self.r, move)

    def cancel(self) -> None:
        for _, t, _rev in self.spec.values():
            t.cancel()
        self.spec.clear()


async def run(r: Runner) -> None:
    eng = r.engine
    pipe = Pipeline(r)
    pipe_rev = r.rev
    try:
        pipe.schedule()
        await pub(r, "negotiation.started", {
            "negotiation_id": r.negotiation_id, "product": r.product_card,
            "shop": {"id": r.shop.id, "slug": r.shop.slug, "name": r.shop.name, "agent_name": r.shop.agent_name,
                     "voice_id": r.shop.agent_voice_id, "theme_color": r.shop.theme_color},
            "max_budget": eng.B, "list_price": r.list_price, "conversation_id": r.conversation_id})
        while not eng.done:
            if r.rev != pipe_rev:  # a human/owner changed something: re-plan the lines
                pipe_rev = r.rev
                pipe.schedule()
            move = eng.next_move()
            if move is None:  # waiting for the human
                r.human_event.clear()
                try:
                    await asyncio.wait_for(r.human_event.wait(), _scale(HUMAN_WAIT_S))
                except asyncio.TimeoutError:
                    eng.human_update(walk=True)
                pipe.schedule()
                continue
            prepared = await pipe.take(move)
            await emit_move(r, prepared)
            pipe.schedule()
            if not eng.done:
                await wait_spoken(r, prepared)
                pipe.schedule()  # a human interrupt during speech changes the future moves
        pipe.cancel()
        await settle(r)
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("director crashed for %s", r.negotiation_id)
        await publish_user(r.user_id, "error", {"code": "negotiation_failed", "message": "The negotiation hit a snag."})
    finally:
        pipe.cancel()
        RUNNERS.pop(r.negotiation_id, None)


# ── public API ──────────────────────────────────────────────────────────
async def _conversation_for(s, user_id: str, conversation_id: str | None) -> str:
    if conversation_id:
        c = await s.get(Conversation, conversation_id)
        if c is not None and c.user_id == user_id:
            return c.id
    c = (await s.execute(select(Conversation).where(Conversation.user_id == user_id)
                         .order_by(Conversation.created_at.desc()).limit(1))).scalar_one_or_none()
    if c is None:
        c = Conversation(user_id=user_id, context={})
        s.add(c)
        await s.flush()
    return c.id


async def start_negotiation(user_id: str, product_id: str, max_budget: int, extras: list[str] | None = None,
                            conversation_id: str | None = None) -> dict:
    """Create the Negotiation row and start its Director task. max_budget is clamped to the wallet balance."""
    from app.agents import memory
    from app.money.wallet import get_wallet

    if max_budget is None or int(max_budget) <= 0:
        raise NegotiationError("max_budget must be positive")
    pacing = (await memory.get_facts(user_id)).get("budget_style", "normal")
    async with session_scope() as s:
        p = await s.get(Product, product_id)
        if p is None:
            raise NegotiationError("no such product")
        shop = await s.get(Shop, p.shop_id)
        wallet = await get_wallet(s, user_id)
        budget = min(int(max_budget), int(wallet["balance"]))
        if budget <= 0:
            raise NegotiationError("wallet is empty: top up first")
        conv_id = await _conversation_for(s, user_id, conversation_id)
        from app.db.models import User as _User
        cust = await s.get(_User, user_id)
        recent = (await s.execute(select(Message.text).where(Message.conversation_id == conv_id, Message.role == "user")
                                  .order_by(Message.created_at.desc()).limit(4))).scalars().all()
        cat = list(p.extras or [])
        wanted = [x for x in cat if str(x.get("id")) in set(extras or []) or str(x.get("label", "")).lower() in {e.lower() for e in extras or []}]
        seed = random.randrange(1, 2**31 - 1)
        neg = Negotiation(user_id=user_id, product_id=p.id, shop_id=shop.id, conversation_id=conv_id, max_budget=budget,
                          extras=wanted, seed=seed)
        s.add(neg)
        await s.flush()
        eng = Engine(p.list_price, p.floor_price, budget, style=shop.agent_style, pacing=pacing, seed=seed, extras=wanted)
        s.expunge(shop)
        r = Runner(negotiation_id=neg.id, user_id=user_id, conversation_id=conv_id, engine=eng, shop=shop,
                   product_title=p.title, product_card=product_card(p, shop), list_price=p.list_price, extras_catalog=cat,
                   customer_name=(cust.name if cust else "") or "A customer", lang=detect_language(" ".join(recent)))
        nid = neg.id
    RUNNERS[nid] = r
    r.task = asyncio.create_task(run(r))
    return {"negotiation_id": nid, "max_budget": budget, "list_price": r.list_price, "product_id": product_id,
            "shop": shop.slug, "extras_requested": [x.get("id") for x in wanted], "conversation_id": conv_id}


async def human_update(negotiation_id: str, max_budget: int | None = None, extras: list[str] | None = None,
                       walk: bool = False) -> dict:
    r = RUNNERS.get(negotiation_id)
    if r is None:
        raise NegotiationError("negotiation is not running")
    new_extras = None
    if extras is not None:
        new_extras = [x for x in r.extras_catalog if str(x.get("id")) in set(extras)]
    r.engine.human_update(max_budget=max_budget, extras=new_extras, walk=walk)
    r.rev += 1
    r.human_event.set()
    async with session_scope() as s:
        neg = await s.get(Negotiation, negotiation_id)
        if neg is not None:
            if max_budget:
                neg.max_budget = r.engine.B
            if neg.status == "ask_human":
                neg.status = "open"
    return {"max_budget": r.engine.B, "walk": walk, "extras": [x.get("id") for x in r.engine.extras]}


async def owner_update(negotiation_id: str, hold_at: int | None = None, gifts: list[str] | None = None,
                       close: bool = False, note: str = "") -> dict:
    """The shop owner steps in. The engine clamps everything (never below floor_price, never above list).
    `note` (no numbers) is woven into the agent's next line, e.g. "Your owner says: throw in free hemming."
    Returns owner-only info; never send it to the customer's room."""
    r = RUNNERS.get(negotiation_id)
    if r is None or r.settling or r.stopped:
        raise NegotiationError("negotiation is not running")
    res = r.engine.seller_update(hold_at=hold_at, gifts=gifts, close=close)
    if note:
        r.owner_note = _NUM.sub("", note).strip()[:200]
    r.rev += 1
    if close and r.engine.status == "open":
        r.human_event.set()  # the owner closed while we waited on the customer: carry on now
    return res


STOP_LINE = "No problem, {agent}. My customer has decided to stop here for now. Maita basa, thank you for your time!"


async def stop(negotiation_id: str, user_id: str, reason: str = "stopped_by_customer") -> dict:
    """The customer pressed Stop. Ends the Director task cleanly: no more lines, status walked, a polite closing
    line from the concierge, negotiation.settled {status: walked, stopped: true} + negotiation.ended.
    Nothing is locked (escrow only locks inside settle(), which a stop can't interrupt)."""
    r = RUNNERS.get(negotiation_id)
    if r is None or r.user_id != user_id:
        raise NegotiationError("negotiation is not running")
    if r.settling:
        raise NegotiationError("negotiation already settled")
    r.stopped = True
    if r.task is not None and r.task is not asyncio.current_task():
        r.task.cancel()
        try:
            await asyncio.wait_for(asyncio.shield(r.task), 2)
        except (asyncio.CancelledError, asyncio.TimeoutError, Exception):
            pass
    RUNNERS.pop(negotiation_id, None)
    seq = len(r.engine.moves) + 1
    text = STOP_LINE.format(agent=r.shop.agent_name or "my friend")
    await emit_move(r, Prepared(Move(seq=seq, actor="buyer", move="WALK", amount=None, t=r.engine.t), text, None))
    async with session_scope() as s:
        neg = await s.get(Negotiation, negotiation_id)
        if neg is not None and neg.status not in ("settled",):
            neg.status = "walked"
            neg.final_price = None
    await pub(r, "negotiation.settled", {"negotiation_id": negotiation_id, "status": "walked", "stopped": True})
    await pub(r, "negotiation.ended", {"negotiation_id": negotiation_id, "status": "walked", "reason": reason})
    return {"ok": True, "status": "walked", "stopped": True}


def ack_tts(negotiation_id: str, seq: int, user_id: str | None = None) -> bool:
    r = RUNNERS.get(negotiation_id)
    if r is None or (user_id is not None and r.user_id != user_id):
        return False
    r.ack(int(seq)).set()
    return True


async def _on_tts_done(msg: dict, conn) -> None:
    try:
        ack_tts(str(msg.get("negotiation_id")), int(msg.get("seq")), conn.user_id)
    except (TypeError, ValueError):
        pass


hub.on_client_message("tts.done", _on_tts_done)
