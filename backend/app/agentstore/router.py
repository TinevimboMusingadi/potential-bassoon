"""Agent Store endpoints.

Public:     GET /agent-store?category=&q=      GET /agent-store/{slug}
Customer:   POST /agent-store/{slug}/buy       (→ pending Approval kind "agent"; approve via POST /approvals/agent/{ref})
            GET /me/agents                     POST /me/agents/{slug}/activate     POST /me/agents/deactivate
Developer:  POST /developer/agents             GET /developer/agents               PUT /developer/agents/{slug}
"""
from __future__ import annotations

import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agentstore import service
from app.agentstore.models import AgentListing
from app.auth import current_user
from app.db.models import User, now
from app.db.session import get_db
from app.errors import api_error

router = APIRouter(tags=["agent-store"])

CATEGORIES = ["Shopping", "Language", "Business", "Farming", "Events", "Education", "Finance", "Tech", "Other"]
MIN_PRICE, MAX_PRICE = 10, 100_000


@router.get("/agent-store")
async def list_agents(category: str | None = None, q: str | None = None, db: AsyncSession = Depends(get_db)):
    stmt = select(AgentListing).where(AgentListing.status == "published")
    if category and category.lower() != "all":
        stmt = stmt.where(AgentListing.category == category)
    if q and q.strip():
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(func.lower(AgentListing.name).like(like), func.lower(AgentListing.tagline).like(like),
                              func.lower(AgentListing.description).like(like), func.lower(AgentListing.developer_name).like(like),
                              func.lower(AgentListing.category).like(like)))
    rows = (await db.execute(stmt.order_by(AgentListing.featured.desc(), AgentListing.installs.desc()))).scalars().all()
    cats = (await db.execute(select(AgentListing.category).where(AgentListing.status == "published").distinct())).scalars().all()
    return {"agents": [service.listing_public(a) for a in rows],
            "categories": [c for c in CATEGORIES if c in cats] + sorted(c for c in cats if c not in CATEGORIES)}


@router.get("/agent-store/{slug}")
async def get_agent(slug: str, db: AsyncSession = Depends(get_db)):
    a = (await db.execute(select(AgentListing).where(AgentListing.slug == slug))).scalars().first()
    if a is None or a.status == "hidden":
        raise api_error(404, "not_found", "No such agent")
    return service.listing_public(a)


@router.post("/agent-store/{slug}/buy")
async def buy(slug: str, user: User = Depends(current_user)):
    return await service.start_purchase(user, slug)


@router.get("/me/agents")
async def me_agents(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    agents = await service.my_agents(db, user.id)
    active = next((a["agent"]["slug"] for a in agents if a["active"]), None)
    return {"agents": agents, "active": active}


@router.post("/me/agents/deactivate")
async def deactivate(user: User = Depends(current_user)):
    return await service.set_active(user.id, None)


@router.post("/me/agents/{slug}/activate")
async def activate(slug: str, user: User = Depends(current_user)):
    return await service.set_active(user.id, slug)


# ── developer console ───────────────────────────────────────────────────
class ListingIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    tagline: str = Field(default="", max_length=200)
    description: str = Field(default="", max_length=4000)
    category: str = "Other"
    developer_name: str | None = Field(default=None, max_length=80)
    price_ait: int = Field(ge=MIN_PRICE, le=MAX_PRICE)
    pricing: str = "one_time"
    icon: str = Field(default="✦", max_length=16)
    color: str = Field(default="#7c5cff", max_length=8)
    image_url: str = Field(default="", max_length=300)
    system_prompt_addon: str = Field(default="", max_length=6000)
    skills: list[str] = Field(default_factory=list, max_length=12)
    voice_id: str = Field(default="", max_length=40)
    sample_prompts: list[str] = Field(default_factory=list, max_length=8)
    languages: list[str] = Field(default_factory=list, max_length=6)
    slug: str | None = Field(default=None, max_length=60)
    status: str = "published"


class ListingPatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    tagline: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    category: str | None = None
    developer_name: str | None = Field(default=None, max_length=80)
    price_ait: int | None = Field(default=None, ge=MIN_PRICE, le=MAX_PRICE)
    pricing: str | None = None
    icon: str | None = Field(default=None, max_length=16)
    color: str | None = Field(default=None, max_length=8)
    image_url: str | None = Field(default=None, max_length=300)
    system_prompt_addon: str | None = Field(default=None, max_length=6000)
    skills: list[str] | None = Field(default=None, max_length=12)
    voice_id: str | None = Field(default=None, max_length=40)
    sample_prompts: list[str] | None = Field(default=None, max_length=8)
    languages: list[str] | None = Field(default=None, max_length=6)
    status: str | None = None


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60] or "agent"


def _check(pricing: str | None, status: str | None) -> None:
    if pricing is not None and pricing not in ("one_time", "monthly"):
        raise api_error(422, "bad_pricing", "pricing must be one_time or monthly")
    if status is not None and status not in ("published", "draft", "hidden"):
        raise api_error(422, "bad_status", "status must be published, draft or hidden")


def _clean_list(xs: list[str], n: int, width: int) -> list[str]:
    return [x.strip()[:width] for x in xs if x and x.strip()][:n]


@router.post("/developer/agents")
async def publish(body: ListingIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    _check(body.pricing, body.status)
    base = slugify(body.slug or body.name)
    slug, i = base, 2
    while (await db.execute(select(AgentListing.id).where(AgentListing.slug == slug))).first() is not None:
        slug, i = f"{base}-{i}"[:60], i + 1
    a = AgentListing(slug=slug, name=body.name.strip(), tagline=body.tagline.strip(), description=body.description.strip(),
                     category=body.category if body.category in CATEGORIES else "Other",
                     developer_name=(body.developer_name or user.name or "Independent developer").strip(),
                     developer_user_id=user.id, price_ait=body.price_ait, pricing=body.pricing, icon=body.icon or "✦",
                     color=body.color, image_url=body.image_url, system_prompt_addon=body.system_prompt_addon.strip(),
                     skills=_clean_list(body.skills, 12, 40), voice_id=body.voice_id,
                     sample_prompts=_clean_list(body.sample_prompts, 8, 200), languages=_clean_list(body.languages, 6, 30),
                     status=body.status)
    db.add(a)
    await db.commit()
    out = service.listing_public(a)
    out["system_prompt_addon"] = a.system_prompt_addon
    return out


@router.get("/developer/agents")
async def developer_agents(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await service.developer_summary(db, user.id)


@router.put("/developer/agents/{slug}")
async def update(slug: str, body: ListingPatch, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = (await db.execute(select(AgentListing).where(AgentListing.slug == slug))).scalars().first()
    if a is None:
        raise api_error(404, "not_found", "No such agent")
    if a.developer_user_id != user.id and user.role != "admin":
        raise api_error(403, "forbidden", "Only the developer can edit this agent")
    _check(body.pricing, body.status)
    patch = body.model_dump(exclude_unset=True, exclude_none=True)
    if "category" in patch and patch["category"] not in CATEGORIES:
        patch["category"] = "Other"
    for k in ("skills", "sample_prompts", "languages"):
        if k in patch:
            patch[k] = _clean_list(patch[k], 12 if k == "skills" else 8, 200)
    for k, v in patch.items():
        setattr(a, k, v.strip() if isinstance(v, str) else v)
    a.updated_at = now()
    await db.commit()
    out = service.listing_public(a)
    out["system_prompt_addon"] = a.system_prompt_addon
    return out
