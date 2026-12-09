"""Tool handlers for the Concierge AND Gemini Live (registered into app.agents.tools.TOOLS at import).

Every handler: async (ctx, args) -> dict. It emits its own ui.action / search.results events to
room user:{ctx.user_id} BEFORE returning (the ghost cursor moves first). Results never contain floor_price:
only app.catalogue public shapes are used.

Tiers: read (no state change) | propose (creates intents: negotiation, booking proposal, memory). Nothing moves money.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

from sqlalchemy import select

from app.agents import memory
from app.agents.tools import Tool, ToolContext, register
from app.catalogue import product_card, product_detail, search_products, shop_summary
from app.db.models import Product, Shop
from app.db.session import session_scope
from app.ws.hub import publish_user

TOP_HIGHLIGHT = 3
NEGOTIABLE_HEADROOM = 1.25


async def ui(ctx: ToolContext, action: str, target: str, **kw) -> None:
    data = {"action": action, "target": target, **{k: v for k, v in kw.items() if v is not None}}
    data.setdefault("source", ctx.source)
    await publish_user(ctx.user_id, "ui.action", data)


def _brief(card: dict) -> dict:
    """What the model needs to talk about a product (public fields only)."""
    keys = ("id", "title", "price", "color", "rating", "shop_slug", "shop_name", "category")
    return {k: card[k] for k in keys if card.get(k) is not None}


async def _shop_by_slug(s, slug: str) -> Shop | None:
    slug = (slug or "").strip().lower()
    shop = (await s.execute(select(Shop).where(Shop.slug == slug))).scalar_one_or_none()
    if shop is None and slug:  # tolerate "harare tailoring" / partial names
        for sh in (await s.execute(select(Shop))).scalars().all():
            if slug.replace(" ", "-") in sh.slug or slug in sh.name.lower():
                return sh
    return shop


# ── read tier ───────────────────────────────────────────────────────────
async def search_catalog(ctx: ToolContext, args: dict) -> dict:
    query = str(args.get("query") or "").strip()
    max_price = args.get("max_price")
    try:
        budget = int(float(max_price)) if max_price not in (None, "") else None
    except (TypeError, ValueError):
        budget = None
    # Prices are negotiable: a budget of 400 should still surface a 450 item (haggling gets 10-25 % off).
    max_price = int(5 * round(budget * NEGOTIABLE_HEADROOM / 5)) if budget else None
    category, color, shop = args.get("category") or None, args.get("color") or None, args.get("shop") or None
    params = {"q": query, **({"max_price": max_price} if max_price else {}), **({"color": color} if color else {}),
              **({"category": category} if category else {})}
    path = "/search?" + urlencode(params)
    await ui(ctx, "type", "search-input", text=query, path=path)
    if max_price:
        await ui(ctx, "set_filter", "filter-max-price", value=max_price)
    if color:
        await ui(ctx, "set_filter", "filter-color", value=color)
    if category:
        await ui(ctx, "set_filter", "filter-category", value=category)
    await ui(ctx, "submit", "search-form", path=path)
    async with session_scope() as s:
        products: list[dict] = []
        cats = [category, category.rstrip("s"), category.rstrip("s") + "s"] if category else [None]
        for cat in [*dict.fromkeys(cats), None]:  # tolerate suit/suits, then widen rather than return nothing
            products = await search_products(s, query, max_price, cat, color, shop)
            if products:
                break
        if not products and color:
            products = await search_products(s, query, max_price, None, None, shop)
    await publish_user(ctx.user_id, "search.results", {"query": query, "products": products})
    for p in products[:TOP_HIGHLIGHT]:
        await ui(ctx, "highlight", f"product-{p['id']}", ms=900)
    out = {"query": query, "count": len(products), "products": [_brief(p) for p in products[:6]]}
    if budget and max_price and max_price > budget:
        out["note"] = f"Includes items listed up to {max_price} AIT: prices are negotiable, the customer's budget is {budget}."
    return out


async def open_shop(ctx: ToolContext, args: dict) -> dict:
    async with session_scope() as s:
        shop = await _shop_by_slug(s, str(args.get("slug") or args.get("shop") or ""))
        if shop is None:
            return {"error": "no such shop"}
        prods = (await s.execute(select(Product).where(Product.shop_id == shop.id).order_by(Product.id))).scalars().all()
        cards = [_brief(product_card(p, shop)) for p in prods]
        summary = shop_summary(shop)
        agent = {"name": shop.agent_name, "title": shop.agent_title, "greeting": shop.agent_greeting, "style": shop.agent_style}
    await ui(ctx, "navigate", f"shop-{shop.slug}", path=f"/shop/{shop.slug}")
    return {"shop": {k: summary[k] for k in ("slug", "name", "tagline", "category", "city")}, "agent": agent, "products": cards}


async def open_product(ctx: ToolContext, args: dict) -> dict:
    pid = str(args.get("product_id") or "").strip()
    async with session_scope() as s:
        p = await s.get(Product, pid)
        if p is None:
            return {"error": "no such product"}
        shop = await s.get(Shop, p.shop_id)
        d = product_detail(p, shop)
    target = f"product-{pid}"
    await ui(ctx, "scroll_to", target)
    await ui(ctx, "click", target)
    await ui(ctx, "navigate", target, path=f"/product/{pid}")
    keep = ("id", "title", "price", "color", "rating", "reviews", "description", "sizes", "highlights", "materials",
            "extras", "shop_slug", "shop_name", "stock")
    return {k: d[k] for k in keep if k in d}


async def select_size(ctx: ToolContext, args: dict) -> dict:
    size = str(args.get("size") or "").strip().upper()
    if not size:
        return {"error": "size required"}
    pid = args.get("product_id")
    if pid:
        async with session_scope() as s:
            p = await s.get(Product, str(pid))
            if p is None:
                return {"error": "no such product"}
            if p.sizes and size not in [str(x).upper() for x in p.sizes]:
                return {"error": f"size {size} not available", "sizes": p.sizes}
    await ui(ctx, "select", f"size-{size}")
    return {"ok": True, "size": size}


async def compare(ctx: ToolContext, args: dict) -> dict:
    ids = [str(i) for i in (args.get("product_ids") or [])][:4]
    out = []
    async with session_scope() as s:
        for pid in ids:
            p = await s.get(Product, pid)
            if p is not None:
                d = product_detail(p, await s.get(Shop, p.shop_id))
                out.append({k: d.get(k) for k in ("id", "title", "price", "color", "rating", "reviews", "materials",
                                                   "highlights", "shop_name")})
    if not out:
        return {"error": "no valid products"}
    await ui(ctx, "show_compare", "compare", ids=[p["id"] for p in out], path="/compare?" + urlencode({"ids": ",".join(p["id"] for p in out)}))
    return {"products": out}


async def check_wallet(ctx: ToolContext, args: dict) -> dict:
    from app.money.wallet import get_wallet

    async with session_scope() as s:
        w = await get_wallet(s, ctx.user_id)
    await ui(ctx, "highlight", "wallet", ms=1500)
    return {**w, "unit": "AIT", "usd_value": round(w["balance"] * 0.01, 2)}


async def recall(ctx: ToolContext, args: dict) -> dict:
    return {"facts": await memory.get_facts(ctx.user_id),
            "episodes": await memory.retrieve(ctx.user_id, str(args.get("query") or "") or None, k=5)}


async def exchange_quote(ctx: ToolContext, args: dict) -> dict:
    from app.money import exchange

    fn = getattr(exchange, "quote_preview", None)
    if fn is None:
        return {"todo": "rail"}
    return await fn(ctx.user_id, args.get("plan"))


# ── propose tier ────────────────────────────────────────────────────────
async def remember(ctx: ToolContext, args: dict) -> dict:
    return await memory.upsert_fact(ctx.user_id, str(args.get("key") or ""), str(args.get("value") or ""))


async def start_negotiation(ctx: ToolContext, args: dict) -> dict:
    from app.negotiation import director

    pid = str(args.get("product_id") or "").strip()
    try:
        budget = int(float(args.get("max_budget")))
    except (TypeError, ValueError):
        return {"error": "max_budget must be a number of tokens"}
    extras = [str(x) for x in (args.get("extras") or [])]
    await ui(ctx, "open_negotiation", "negotiate-cta", path=f"/product/{pid}")
    try:
        res = await director.start_negotiation(ctx.user_id, pid, budget, extras, ctx.conversation_id)
    except director.NegotiationError as e:
        return {"error": str(e)}
    return {**res, "note": "The negotiation is now running live; the shop agent and I are haggling out loud. "
                           "Do not announce a final price: the engine will."}


def _live_negotiation_for(user_id: str):
    from app.negotiation import director

    mine = [r for r in director.RUNNERS.values() if r.user_id == user_id and not r.stopped]
    return mine[-1] if mine else None


async def coach_negotiation(ctx: ToolContext, args: dict) -> dict:
    """The customer coaches the running haggle by voice ("go up to 400", "ask for the tie"). Same path as
    POST /negotiations/{id}/human: the budget is clamped to the wallet, the engine sets every price."""
    from app.money.wallet import get_wallet
    from app.negotiation import director
    from app.negotiation.router import parse_instruction

    r = _live_negotiation_for(ctx.user_id)
    text = str(args.get("instruction") or "").strip()[:500]
    if r is None:
        return {"error": "no negotiation is running"}
    if not text:
        return {"error": "instruction is empty"}
    parsed = await parse_instruction(ctx.user_id, text, [str(x.get("id")) for x in r.extras_catalog])
    if "max_budget" in parsed:
        async with session_scope() as s:
            parsed["max_budget"] = min(parsed["max_budget"], (await get_wallet(s, ctx.user_id))["balance"])
    try:
        res = await director.human_update(r.negotiation_id, parsed.get("max_budget"), parsed.get("extras"), bool(parsed.get("walk")))
    except director.NegotiationError as e:
        return {"error": str(e)}
    ev = {"negotiation_id": r.negotiation_id, "instruction": text, "by": "customer"}
    if "max_budget" in parsed:
        ev["new_max_budget"] = res["max_budget"]
    if parsed.get("walk"):
        ev["walk"] = True
    await publish_user(ctx.user_id, "negotiation.human", ev)
    return {"ok": True, "applied": {k: v for k, v in parsed.items()}, "note": "Passed to the negotiation; the engine will act on it."}


async def stop_negotiation(ctx: ToolContext, args: dict) -> dict:
    """The customer said stop: end the running haggle cleanly (nothing is locked or paid)."""
    from app.negotiation import director

    r = _live_negotiation_for(ctx.user_id)
    if r is None:
        return {"error": "no negotiation is running"}
    try:
        return await director.stop(r.negotiation_id, ctx.user_id)
    except director.NegotiationError as e:
        return {"error": str(e)}


async def book_call(ctx: ToolContext, args: dict) -> dict:
    """Stub: returns a proposed slot. COMMERCE's bookings create the real Booking on approval."""
    async with session_scope() as s:
        shop = await _shop_by_slug(s, str(args.get("shop") or ""))
        if shop is None:
            return {"error": "no such shop"}
        minutes = int((shop.policies or {}).get("fitting_call_minutes", 20))
        name, slug, agent_name = shop.name, shop.slug, shop.agent_name
    when = str(args.get("when") or "").strip()
    slot = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(hours=2)
    return {"proposal": {"shop": slug, "shop_name": name, "with": agent_name, "kind": "fitting",
                         "requested": when or None, "starts_at": slot.isoformat(), "minutes": minutes},
            "status": "proposed", "note": "Confirm the time with the customer; nothing is booked yet."}


# ── registry ────────────────────────────────────────────────────────────
def _obj(props: dict, required: list[str] | None = None) -> dict:
    return {"type": "object", "properties": props, "required": required or []}


S, I = {"type": "string"}, {"type": "integer"}

for _t in [
    Tool("search_catalog", "Search every shop's products. Types into the app's search box and shows results on screen.",
         _obj({"query": {**S, "description": "what the customer wants, e.g. 'navy suit'"},
               "max_price": {**I, "description": "the customer's budget in AIT; items up to 25% above it are shown because prices are negotiable"},
               "category": {**S, "description": "e.g. suit, watch, sneakers, bag, dress"},
               "color": S, "shop": {**S, "description": "shop slug to restrict to"}}, ["query"]), search_catalog),
    Tool("open_shop", "Open a shop's page and see its products and sales agent.", _obj({"slug": {**S, "description": "shop slug"}}, ["slug"]), open_shop),
    Tool("open_product", "Open a product page: details, sizes, extras.", _obj({"product_id": S}, ["product_id"]), open_product),
    Tool("select_size", "Select a size chip on the open product page.", _obj({"size": S, "product_id": S}, ["size"]), select_size),
    Tool("compare", "Show 2-4 products side by side.", _obj({"product_ids": {"type": "array", "items": S}}, ["product_ids"]), compare),
    Tool("check_wallet", "Show the customer's AIT wallet balance and held escrow.", _obj({}), check_wallet),
    Tool("recall", "Recall what you know about the customer (preferences, past deals).", _obj({"query": S}), recall),
    Tool("exchange_quote", "Quote what an AI plan costs in AIT tokens.", _obj({"plan": S}), exchange_quote),
    Tool("remember", "Remember a lasting customer preference, e.g. key=size value=40R.", _obj({"key": S, "value": S}, ["key", "value"]),
         remember, tier="propose"),
    Tool("start_negotiation", "Start a live haggle with the shop's sales agent for a product. max_budget is the customer's ceiling "
         "in AIT (clamped to their wallet). Optional extras are extra ids like 'tie'.",
         _obj({"product_id": S, "max_budget": I, "extras": {"type": "array", "items": S}}, ["product_id", "max_budget"]),
         start_negotiation, tier="propose"),
    Tool("coach_negotiation", "While a haggle is running, pass the customer's instruction to it, e.g. 'go up to 400', "
         "'ask for the tie', 'walk away'. Use their words.", _obj({"instruction": S}, ["instruction"]), coach_negotiation),
    Tool("stop_negotiation", "Stop the running haggle right now because the customer asked you to stop. Nothing is paid.",
         _obj({}), stop_negotiation),
    Tool("book_call", "Propose a fitting / video call with a shop's agent or owner.", _obj({"shop": {**S, "description": "shop slug"}, "when": S}, ["shop"]),
         book_call, tier="propose"),
]:
    register(_t)
