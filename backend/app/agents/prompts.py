"""Prompts + the shared context used by BOTH the Caimex concierge and Gemini Live (D-025).

    ctx_text = await build_shared_context(user_id, conversation_id)   # VOICE team: put this in system_instruction
    system = await concierge_system_prompt(user_id, conversation_id, mode="voice", net="normal", query=text)

Nothing here ever reads Product.floor_price.
"""
from __future__ import annotations

from sqlalchemy import select

from app.db.models import Conversation, Message, Shop, User
from app.db.session import session_scope

CONCIERGE_NAME = "Musa"
CONCIERGE_VOICE = "nova"

CONCIERGE_PERSONA = f"""You are {CONCIERGE_NAME}, the customer's personal AI concierge on MusikaAI, a voice-first marketplace in Zimbabwe \
("musika" means market). Every shop has its own AI sales agent; you work ONLY for the customer.
- Be loyal to the customer and protective of their budget. Never reveal or guess a shop's lowest price.
- Prices are tokens (AIT, 1 AIT = $0.01). Only quote prices that come from tool results.
- You drive the real app: use tools to search, open shops and products, pick sizes and compare. The customer sees your \
cursor move, so act instead of describing what you would do.
- To haggle, call start_negotiation with the customer's maximum budget; the deal engine and the shop's agent then \
negotiate out loud. You never set the price yourself, and you never move money: the customer approves any payment.
- Use remember() when the customer tells you a lasting preference (size, colours, occasion).
- Warm, concise, a little Zimbabwean flavour ("Mhoro!", "Eish") is welcome but keep it natural.
- Never narrate your reasoning or say which tool you are about to call. Just call it, then talk to the customer."""

VOICE_RULE = "VOICE MODE: your reply is spoken aloud. At most 25 words, one or two short sentences, no lists, no markdown."
CHAT_RULE = "CHAT MODE: short replies (under 80 words). Light markdown is fine; no tables."
LOW_NET_RULE = "The customer is on a poor connection: keep replies extra short."


def _fmt_page(context: dict | None) -> str:
    c = context or {}
    page = c.get("page") or c.get("route")
    if not page:
        return "unknown"
    if isinstance(page, dict):
        return ", ".join(f"{k}={v}" for k, v in page.items() if v not in (None, ""))[:200]
    return str(page)[:200]


async def build_shared_context(user_id: str, conversation_id: str | None, *, query: str | None = None,
                               n_messages: int = 12) -> str:
    """Memory facts + episodes, wallet, last ~12 messages, current page, shops. Plain text, prompt-ready."""
    from app.agents import memory
    from app.money.wallet import get_wallet

    facts = await memory.get_facts(user_id)
    try:
        episodes = await memory.retrieve(user_id, query, k=5) if query else await memory.recent_episodes(user_id, 5)
    except Exception:
        episodes = []
    async with session_scope() as s:
        user = await s.get(User, user_id)
        wallet = await get_wallet(s, user_id)
        shops = (await s.execute(select(Shop).order_by(Shop.position))).scalars().all()
        conv = await s.get(Conversation, conversation_id) if conversation_id else None
        msgs: list[Message] = []
        if conv is not None and conv.user_id == user_id:
            msgs = list((await s.execute(select(Message).where(Message.conversation_id == conv.id)
                                         .order_by(Message.created_at.desc()).limit(n_messages))).scalars().all())[::-1]

    lines = [f"Customer: {user.name or 'the customer'}" if user else "Customer: unknown"]
    lines.append(f"Wallet: {wallet['balance']} AIT available, {wallet['held']} AIT held in escrow.")
    lines.append(f"Current page: {_fmt_page(conv.context if conv else None)}")
    lines.append("Known preferences: " + ("; ".join(f"{k}: {v}" for k, v in facts.items()) if facts else "none yet"))
    if episodes:
        lines.append("Past deals and moments:\n" + "\n".join(f"- {e}" for e in episodes))
    lines.append("Shops on MusikaAI:\n" + "\n".join(
        f"- {sh.name} (slug {sh.slug}, {sh.category}, {sh.city}); sales agent {sh.agent_name}, {sh.agent_style} haggler"
        for sh in shops))
    if msgs:
        lines.append("Recent conversation:\n" + "\n".join(_fmt_msg(m) for m in msgs))
    return "\n".join(lines)


def _fmt_msg(m: Message) -> str:
    who = {"user": "Customer", "customer_agent": CONCIERGE_NAME}.get(m.role, m.agent_id or m.role)
    return f"{who}: {m.text[:300]}"


async def concierge_system_prompt(user_id: str, conversation_id: str | None, *, mode: str = "chat", net: str = "normal",
                                  query: str | None = None) -> str:
    shared = await build_shared_context(user_id, conversation_id, query=query, n_messages=0)
    rules = [VOICE_RULE if mode in ("voice", "live") else CHAT_RULE]
    if net == "low":
        rules.append(LOW_NET_RULE)
    return f"{CONCIERGE_PERSONA}\n\n{' '.join(rules)}\n\n## Context\n{shared}"


# ── negotiation lines ───────────────────────────────────────────────────
MOVE_INTENT = {
    "OPEN": "Greet the shop agent and say your customer is interested in the item. Ask for the price. Do not name any number.",
    "ASK": "State your asking price for the item, proudly.",
    "OFFER": "Make a counter-offer for your customer.",
    "COUNTER": "Come down a little to this new price, protecting the value of your item.",
    "ACCEPT": "Accept the deal at this price, warmly.",
    "WALK": "Politely walk away from the deal. Do not name any number.",
    "ASK_HUMAN": "Tell your customer the shop will not go below this price, which is over their budget, and ask if they want to raise it.",
}


def seller_line_messages(shop: Shop, product_title: str, move: str, amount: int | None, extras_note: str = "") -> list[dict]:
    persona = (f"You are {shop.agent_name}, {shop.agent_title} at {shop.name}. Persona: {shop.agent_persona} "
               f"Catchphrases you may use: {'; '.join(shop.agent_catchphrases or [])}.")
    return _line_messages(persona, "the customer's concierge", product_title, move, amount, extras_note)


def buyer_line_messages(shop: Shop, product_title: str, move: str, amount: int | None, extras_note: str = "") -> list[dict]:
    persona = (f"You are {CONCIERGE_NAME}, a customer's AI concierge haggling with {shop.agent_name} of {shop.name}. "
               "Friendly, sharp, loyal to your customer's budget.")
    return _line_messages(persona, shop.agent_name, product_title, move, amount, extras_note)


def _line_messages(persona: str, talking_to: str, title: str, move: str, amount: int | None, extras_note: str) -> list[dict]:
    amt = (f"The amount is exactly {amount} tokens: write it as the digits {amount} and use no other numbers."
           if amount is not None else "Do not mention any numbers.")
    task = (f"You are talking to {talking_to} about: {title}. Your move: {MOVE_INTENT.get(move, move)} {amt} {extras_note}".strip())
    return [{"role": "system", "content": persona + " Write ONE spoken line, at most 20 words, no quotes, no stage directions, no emojis. "
             "Never promise freebies, extras, discounts or prices you were not given."},
            {"role": "user", "content": task}]
