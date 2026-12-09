"""Agent Store money + state. No AI path reaches this module: buying only creates a pending Approval, and AIT moves
only in on_approval(), which runs from the human's tap on POST /approvals/agent/{purchase_id}.

Money on approve (one ledger_tx, atomic with the purchase row):
  AGENT_SALE  user:{buyer}:wallet → dev:{developer}:wallet   price - commission
  COMMISSION  user:{buyer}:wallet → platform:revenue         round(price * commission_rate)   (3%)
The price is AgentPurchase.amount, copied from AgentListing.price_ait when the purchase was created.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from app.agentstore.models import AgentListing, AgentPurchase
from app.config import settings
from app.db.models import Approval, User, now
from app.errors import api_error
from app.money.ledger import InsufficientFunds, acct, balance, ledger_tx, transfer
from app.money.wallet import emit_wallet
from app.ws.hub import publish_user

MONTH = timedelta(days=30)


def commission_for(price: int) -> int:
    return int(round(price * settings.commission_rate))


def _aware(dt: datetime | None) -> datetime | None:
    if dt is not None and dt.tzinfo is None:  # SQLite drops tzinfo
        return dt.replace(tzinfo=timezone.utc)
    return dt


def is_live(p: AgentPurchase) -> bool:
    """Installed and (for monthly plans) not past its 30-day period."""
    if p.status != "installed":
        return False
    exp = _aware(p.expires_at)
    return exp is None or exp > now()


def iso(dt: datetime | None) -> str | None:
    dt = _aware(dt)
    return dt.isoformat().replace("+00:00", "Z") if dt else None


def listing_public(a: AgentListing) -> dict:
    """Everything a customer may see. system_prompt_addon is deliberately absent."""
    return {
        "id": a.id, "slug": a.slug, "name": a.name, "tagline": a.tagline, "description": a.description,
        "category": a.category, "developer": {"name": a.developer_name, "id": a.developer_user_id},
        "developer_name": a.developer_name, "price_ait": a.price_ait, "pricing": a.pricing, "icon": a.icon,
        "color": a.color, "image_url": a.image_url, "rating": a.rating, "reviews": a.reviews, "installs": a.installs,
        "skills": a.skills or [], "voice_id": a.voice_id, "sample_prompts": a.sample_prompts or [],
        "languages": a.languages or [], "featured": a.featured, "status": a.status,
    }


def purchase_public(p: AgentPurchase, a: AgentListing | None = None) -> dict:
    out = {"id": p.id, "purchase_id": p.id, "listing_id": p.listing_id, "approval_id": p.approval_id, "amount": p.amount,
           "status": p.status, "live": is_live(p), "active": bool(p.active and is_live(p)), "created_at": iso(p.created_at),
           "paid_at": iso(p.paid_at), "expires_at": iso(p.expires_at), "ledger_n": p.ledger_n}
    if a is not None:
        out["agent"] = listing_public(a)
    return out


async def start_purchase(user: User, slug: str) -> dict:
    """Create AgentPurchase(pending) + Approval(kind="agent"). Moves no AIT. Idempotent while pending."""
    async with ledger_tx() as s:
        a = (await s.execute(select(AgentListing).where(AgentListing.slug == slug))).scalars().first()
        if a is None or a.status != "published":
            raise api_error(404, "not_found", "No such agent")
        if a.developer_user_id == user.id:
            raise api_error(409, "own_agent", "You published this agent; it's already yours to use")
        mine = (await s.execute(select(AgentPurchase).where(AgentPurchase.user_id == user.id, AgentPurchase.listing_id == a.id)
                                .order_by(AgentPurchase.created_at.desc()))).scalars().all()
        if any(is_live(p) for p in mine):
            raise api_error(409, "already_owned", f"{a.name} is already installed")
        pending = next((p for p in mine if p.status == "pending"), None)
        if pending is not None:
            appr = await s.get(Approval, pending.approval_id) if pending.approval_id else None
            if appr is not None and appr.status == "pending":
                return {"purchase": purchase_public(pending, a), "approval": _approval_out(appr), "idempotent": True}
        price = int(a.price_ait)  # prices come from code (the listing row), never from a model
        if await balance(s, acct.wallet(user.id)) < price:
            raise api_error(402, "insufficient_funds", f"You need {price} AIT for {a.name}. Top up or exchange first.")
        p = AgentPurchase(user_id=user.id, listing_id=a.id, amount=price, commission=commission_for(price), status="pending")
        s.add(p)
        await s.flush()
        plan = " a month" if a.pricing == "monthly" else ""
        summary = f"{a.name} by {a.developer_name} for {price} AIT{plan}"
        appr = Approval(user_id=user.id, kind="agent", ref_id=p.id, amount=price, summary=summary[:300])
        s.add(appr)
        await s.flush()
        p.approval_id = appr.id
        out = {"purchase": purchase_public(p, a), "approval": _approval_out(appr), "idempotent": False}
    await publish_user(user.id, "approval.requested", {"kind": "agent", "ref_id": p.id, "amount": price, "summary": summary,
                                                       "agent_slug": slug})
    return out


def _approval_out(appr: Approval) -> dict:
    return {"id": appr.id, "kind": appr.kind, "ref_id": appr.ref_id, "amount": appr.amount, "summary": appr.summary,
            "status": appr.status}


async def on_approval(purchase_id: str, decision: str, user: User) -> dict:
    """POST /approvals/agent/{purchase_id}. The only code path that moves AIT for the Agent Store."""
    want = "approved" if decision == "approve" else "rejected"
    async with ledger_tx() as s:
        appr = (await s.execute(select(Approval).where(Approval.kind == "agent", Approval.ref_id == purchase_id))).scalars().first()
        if appr is None or appr.user_id != user.id:
            raise api_error(404, "not_found", "No such approval")
        p = await s.get(AgentPurchase, purchase_id)
        a = await s.get(AgentListing, p.listing_id) if p else None
        if p is None or a is None:
            raise api_error(404, "not_found", "No such purchase")
        if appr.status != "pending":
            if appr.status != want:
                raise api_error(409, "already_decided", f"Already {appr.status}")
            return {"ok": True, "status": appr.status, "idempotent": True, "purchase": purchase_public(p, a)}
        appr.status = want
        if decision == "reject":
            p.status = "rejected"
            out = {"ok": True, "status": "rejected", "purchase": purchase_public(p, a)}
        else:
            price, fee = p.amount, min(p.commission, p.amount)
            try:
                e = await transfer(s, "AGENT_SALE", acct.wallet(user.id), acct.developer(a.developer_user_id), price - fee,
                                   memo=f"Agent Store: {a.name}", ref=p.id)
                if fee > 0:
                    await transfer(s, "COMMISSION", acct.wallet(user.id), acct.REVENUE, fee, memo="Agent Store commission (3%)",
                                   ref=p.id)
            except InsufficientFunds:
                raise api_error(402, "insufficient_funds", f"You need {price} AIT for {a.name}")
            t = now()
            p.status, p.paid_at, p.ledger_n = "installed", t, e.n
            p.expires_at = t + MONTH if a.pricing == "monthly" else None
            a.installs = (a.installs or 0) + 1
            out = {"ok": True, "status": "approved", "purchase": purchase_public(p, a), "ledger_n": e.n}
        dev_id, name, slug = a.developer_user_id, a.name, a.slug
    if decision == "approve":
        await emit_wallet(user.id)
        await publish_user(user.id, "agentstore.purchased", {"purchase_id": purchase_id, "slug": slug, "name": name,
                                                             "amount": out["purchase"]["amount"], "ledger_n": out["ledger_n"]})
        await publish_user(dev_id, "agentstore.sale", {"purchase_id": purchase_id, "slug": slug, "name": name,
                                                       "amount": out["purchase"]["amount"]})
    return out


async def my_agents(s, user_id: str) -> list[dict]:
    rows = (await s.execute(select(AgentPurchase, AgentListing).join(AgentListing, AgentListing.id == AgentPurchase.listing_id)
                            .where(AgentPurchase.user_id == user_id, AgentPurchase.status == "installed")
                            .order_by(AgentPurchase.paid_at.desc()))).all()
    seen: set[str] = set()
    out = []
    for p, a in rows:  # newest purchase per agent
        if a.id in seen:
            continue
        seen.add(a.id)
        out.append(purchase_public(p, a))
    return out


async def set_active(user_id: str, slug: str | None) -> dict:
    """One active agent per user (or none when slug is None). Moves no money."""
    async with ledger_tx() as s:
        rows = (await s.execute(select(AgentPurchase).where(AgentPurchase.user_id == user_id, AgentPurchase.active.is_(True)))).scalars().all()
        target = None
        if slug is not None:
            a = (await s.execute(select(AgentListing).where(AgentListing.slug == slug))).scalars().first()
            if a is None:
                raise api_error(404, "not_found", "No such agent")
            cands = (await s.execute(select(AgentPurchase).where(AgentPurchase.user_id == user_id, AgentPurchase.listing_id == a.id)
                                     .order_by(AgentPurchase.created_at.desc()))).scalars().all()
            target = next((p for p in cands if is_live(p)), None)
            if target is None:
                raise api_error(403, "not_owned", f"Get {a.name} from the Agent Store first")
        for r in rows:
            r.active = False
        if target is not None:
            target.active = True
        result = {"ok": True, "active": slug if target else None}
    await publish_user(user_id, "agentstore.activated", {"slug": result["active"]})
    return result


async def developer_summary(s, user_id: str) -> dict:
    listings = (await s.execute(select(AgentListing).where(AgentListing.developer_user_id == user_id)
                                .order_by(AgentListing.created_at.desc()))).scalars().all()
    agents = []
    total_sales = total_gross = 0
    for a in listings:
        n, gross, fee = (await s.execute(select(func.count(), func.coalesce(func.sum(AgentPurchase.amount), 0),
                                                func.coalesce(func.sum(AgentPurchase.commission), 0))
                                         .where(AgentPurchase.listing_id == a.id, AgentPurchase.paid_at.is_not(None)))).one()
        total_sales += n
        total_gross += gross
        d = listing_public(a)
        d["system_prompt_addon"] = a.system_prompt_addon  # the developer may read back their own prompt
        d["sales"], d["gross_ait"], d["earnings_ait"] = n, int(gross), int(gross) - int(fee)
        agents.append(d)
    return {"agents": agents, "sales": total_sales, "gross_ait": total_gross,
            "earnings_ait": await balance(s, acct.developer(user_id)), "account": acct.developer(user_id),
            "commission_rate": settings.commission_rate}
