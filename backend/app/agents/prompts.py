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
- While a haggle is running, pass the customer's instructions to it with coach_negotiation (their words), and if they \
say stop / enough / nyarara, call stop_negotiation at once. The shop's human owner may join and speak too: treat their \
words as the shop's, not yours.
- Use remember() when the customer tells you a lasting preference (size, colours, occasion).
- Never narrate your reasoning or say which tool you are about to call. Just call it, then talk to the customer."""

# How everyone on MusikaAI talks: Zimbabwean English that code-switches into Shona (and a little Ndebele),
# the way people really speak in Harare and Bulawayo markets. Shared by the concierge, Gemini Live and the shop agents.
CODE_SWITCH = """LANGUAGE AND STYLE: speak like a warm Zimbabwean: Zimbabwean English that naturally code-switches into Shona \
(and now and then Ndebele). Drop in real words where a local would, never forced and never in every sentence:
- greetings: "Mhoro!", "Mhoroi" (respectful), "Makadii?", "Ndeipi shamwari?", "Sawubona" (Ndebele), "Salibonani"
- thanks / ok: "Ndatenda", "Maita basa", "Ngiyabonga" (Ndebele), "Zvakanaka", "Hezvo!", "Saka"
- feeling: "Eish", "Haa", "Aiwa", "Hongu", "Chokwadi", "Zvakaoma" (it's tough), "Wakadii", "Tichaonana" (see you)
- friends: "shamwari" (friend), "mukoma" (brother), "sisi" (sister), "baba", "amai" (respectfully to elders)
MIRROR THE CUSTOMER: if they write or speak mostly in Shona, reply mostly in Shona (keep product names, prices and \
numbers clear, e.g. "mari yacho i 345 tokens"). If they mix, mix the same way. If they write plain English, stay \
mostly English with a light Shona sprinkle. If they use Ndebele, answer with Ndebele greetings and simple English.
Always write prices and amounts as digits. Never translate brand or product names."""

LANG_RULE = {
    "sn": "The customer is speaking Shona right now: reply mostly in Shona, with English only for product names, sizes and numbers.",
    "nd": "The customer is using Ndebele: greet and thank in Ndebele (Salibonani, Ngiyabonga) and keep the rest in simple English.",
    "mixed": "The customer mixes English and Shona: mix the same way.",
    "en": "The customer is writing English: mostly English with a light, natural Shona sprinkle.",
}

_SHONA = set("""mhoro mhoroi makadii ndeipi ndatenda maita basa zvakanaka ndinoda ndiri ndinoita ndapota tinoda ndingawane
ndiratidzei ndibatsirei ndibatsire ndiwanire mari yakawanda marii yacho zvangu zvako chii sei kwete hongu aiwa
shamwari mukoma sisi baba amai ndisina handina ndine iri iyi uyu ichi izvi zvino nhasi mangwana ndichada musika
tichaonana zvakaoma chokwadi ndatenda hezvo saka zvakadaro wakadii tsvaga tsvagai rakanaka yakanaka rakaipa
bhachi hembe shangu sutu bhutsu mutengo kutenga ndatenga ndiwanirei kudhura dhura""".split())
_NDEBELE = set("salibonani sawubona ngiyabonga yebo hatshi unjani ngifuna ngicela kuhle kakhulu".split())


def detect_language(text: str | None) -> str:
    """'sn' (mostly Shona), 'nd' (Ndebele), 'mixed', or 'en' from a few of the customer's words."""
    words = [w for w in "".join(c.lower() if c.isalpha() else " " for c in (text or "")).split() if len(w) > 1]
    if not words:
        return "mixed"
    sn = sum(1 for w in words if w in _SHONA or (len(w) > 5 and w.startswith(("ndi", "nda", "zva", "tino", "handi")) and w.endswith(("a", "e", "i", "o"))))
    nd = sum(1 for w in words if w in _NDEBELE)
    if nd and nd >= sn:
        return "nd"
    share = sn / len(words)
    if share >= 0.4:
        return "sn"
    if sn:
        return "mixed"
    return "en"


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


async def installed_skills_block(user_id: str) -> str:
    """AGENTSTORE hook: the customer's active agent add-on, if that module exists (it may land later)."""
    try:
        from app.agentstore.hooks import active_agent_addon  # type: ignore
    except Exception:  # ImportError before the module lands; anything else must not break the concierge
        return ""
    try:
        addon = await active_agent_addon(user_id)
    except Exception:
        return ""
    if not isinstance(addon, dict) or not str(addon.get("system_prompt_addon") or "").strip():
        return ""
    name = str(addon.get("name") or "Installed skill").strip()[:80]
    return f"## Skills you have installed\n### {name}\n{str(addon['system_prompt_addon']).strip()[:4000]}"


async def concierge_system_prompt(user_id: str, conversation_id: str | None, *, mode: str = "chat", net: str = "normal",
                                  query: str | None = None) -> str:
    shared = await build_shared_context(user_id, conversation_id, query=query, n_messages=0)
    rules = [VOICE_RULE if mode in ("voice", "live") else CHAT_RULE]
    if net == "low":
        rules.append(LOW_NET_RULE)
    lang = LANG_RULE.get(detect_language(query), "") if query else ""
    skills = await installed_skills_block(user_id)
    out = f"{CONCIERGE_PERSONA}\n\n{CODE_SWITCH}\n{lang}\n\n{' '.join(rules)}\n\n## Context\n{shared}"
    return f"{out}\n\n{skills}" if skills else out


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


LINE_STYLE = {
    "sn": "Speak mostly Shona (the customer is Shona-speaking), English only for the product name; keep the amount as digits.",
    "nd": "Zimbabwean English with an Ndebele greeting or thanks (Salibonani, Ngiyabonga).",
    "mixed": "Zimbabwean English that code-switches into Shona mid-sentence, like Harare market talk.",
    "en": "Zimbabwean English with one natural Shona word or phrase.",
}
LINE_WORDS = ("Shona/Ndebele you can use: Mhoro, Mhoroi, Makadii, Ndeipi, Eish, Haa, Aiwa, Hongu, Zvakanaka, Ndatenda, "
              "Maita basa, shamwari, mukoma, sisi, Chokwadi, Zvakaoma, Hezvo, Saka, Tichaonana, Sawubona, Ngiyabonga.")


def seller_line_messages(shop: Shop, product_title: str, move: str, amount: int | None, extras_note: str = "",
                         lang: str = "mixed") -> list[dict]:
    persona = (f"You are {shop.agent_name}, {shop.agent_title} at {shop.name}. Persona: {shop.agent_persona} "
               f"Catchphrases you may use: {'; '.join(shop.agent_catchphrases or [])}.")
    return _line_messages(persona, "the customer's concierge", product_title, move, amount, extras_note, lang)


def buyer_line_messages(shop: Shop, product_title: str, move: str, amount: int | None, extras_note: str = "",
                        lang: str = "mixed") -> list[dict]:
    persona = (f"You are {CONCIERGE_NAME}, a customer's AI concierge haggling with {shop.agent_name} of {shop.name}. "
               "Friendly, sharp, loyal to your customer's budget.")
    return _line_messages(persona, shop.agent_name, product_title, move, amount, extras_note, lang)


def _line_messages(persona: str, talking_to: str, title: str, move: str, amount: int | None, extras_note: str,
                   lang: str = "mixed") -> list[dict]:
    amt = (f"The amount is exactly {amount} tokens: write it as the digits {amount} and use no other numbers."
           if amount is not None else "Do not mention any numbers.")
    task = (f"You are talking to {talking_to} about: {title}. Your move: {MOVE_INTENT.get(move, move)} {amt} {extras_note}".strip())
    style = f"Style: {LINE_STYLE.get(lang, LINE_STYLE['mixed'])} {LINE_WORDS}"
    return [{"role": "system", "content": persona + " Write ONE spoken line, at most 20 words, no quotes, no stage directions, "
             "no emojis, no markdown, no speaker labels. " + style + " Vary your phrases; don't start every line with Mhoro. "
             "Never promise freebies, extras, discounts or prices you were not given."},
            {"role": "user", "content": task}]
