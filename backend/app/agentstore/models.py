"""Agent Store tables. Registered on db.session.Base, so create_all() picks them up once this module is imported
(app.main imports app.agentstore.router, which imports this)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.models import new_id, now
from app.db.session import Base


class AgentListing(Base):
    __tablename__ = "agent_listings"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("ag"))
    slug: Mapped[str] = mapped_column(String(60), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    tagline: Mapped[str] = mapped_column(String(200), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(40), default="Other", index=True)
    developer_name: Mapped[str] = mapped_column(String(80), default="")
    developer_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    price_ait: Mapped[int] = mapped_column(Integer)
    pricing: Mapped[str] = mapped_column(String(16), default="one_time")  # one_time | monthly
    icon: Mapped[str] = mapped_column(String(16), default="✦")  # emoji
    color: Mapped[str] = mapped_column(String(8), default="#7c5cff")  # tile colour
    image_url: Mapped[str] = mapped_column(String(300), default="")
    rating: Mapped[float] = mapped_column(Float, default=0.0)
    reviews: Mapped[int] = mapped_column(Integer, default=0)
    installs: Mapped[int] = mapped_column(Integer, default=0)
    # SERVER-ONLY: never returned by any public endpoint, event or log line. Only hooks.active_agent_addon reads it.
    system_prompt_addon: Mapped[str] = mapped_column(Text, default="")
    skills: Mapped[list] = mapped_column(JSON, default=list)
    voice_id: Mapped[str] = mapped_column(String(40), default="")
    sample_prompts: Mapped[list] = mapped_column(JSON, default=list)
    languages: Mapped[list] = mapped_column(JSON, default=list)
    featured: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(16), default="published")  # published | draft | hidden
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AgentPurchase(Base):
    __tablename__ = "agent_purchases"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("ap"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    listing_id: Mapped[str] = mapped_column(ForeignKey("agent_listings.id"), index=True)
    approval_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    amount: Mapped[int] = mapped_column(Integer)  # price at the moment of purchase (from the listing, never the LLM)
    commission: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="pending")  # pending | installed | rejected
    active: Mapped[bool] = mapped_column(Boolean, default=False)  # powers this user's concierge (max one per user)
    ledger_n: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # monthly only
