"""All tables (PLAN-INFRA §7). One file, so every subagent sees the same schema.

Rules:
- Money amounts are integer AIT (`int`). USD amounts are decimal strings in `*_usd` columns.
- `Product.floor_price` is server-only. Never put it in a response, an event or a prompt.
- Add columns freely (nullable or with defaults). Don't rename or remove without telling Lane I's lead.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


# ── people ──────────────────────────────────────────────────────────────
class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("u"))
    phone: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(80), default="")
    email: Mapped[str | None] = mapped_column(String(120), nullable=True)  # needed for Caimex org-member flows
    pin_hash: Mapped[str] = mapped_column(String(200), default="")
    role: Mapped[str] = mapped_column(String(16), default="customer")  # customer | owner | admin
    shop_id: Mapped[str | None] = mapped_column(String(40), nullable=True)  # for owners
    caimex_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    caimex_status: Mapped[str] = mapped_column(String(24), default="none")  # none|created|pending_sign_in|active|exists_elsewhere
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Device(Base):
    __tablename__ = "devices"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("d"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    label: Mapped[str] = mapped_column(String(16), default="phone")  # phone | stage | laptop
    pair_code: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    paired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


# ── catalogue ───────────────────────────────────────────────────────────
class Shop(Base):
    __tablename__ = "shops"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # = slug
    slug: Mapped[str] = mapped_column(String(60), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    tagline: Mapped[str] = mapped_column(String(200), default="")
    category: Mapped[str] = mapped_column(String(40), default="")
    city: Mapped[str] = mapped_column(String(60), default="")
    theme_color: Mapped[str] = mapped_column(String(8), default="#000000")
    position: Mapped[int] = mapped_column(Integer, default=0)
    agent_name: Mapped[str] = mapped_column(String(60), default="")
    agent_title: Mapped[str] = mapped_column(String(80), default="")
    agent_voice_id: Mapped[str] = mapped_column(String(40), default="alloy")
    agent_persona: Mapped[str] = mapped_column(Text, default="")
    agent_style: Mapped[str] = mapped_column(String(16), default="friendly")  # firm | friendly | flexible
    agent_greeting: Mapped[str] = mapped_column(Text, default="")
    agent_catchphrases: Mapped[list] = mapped_column(JSON, default=list)
    policies: Mapped[dict] = mapped_column(JSON, default=dict)
    delivery_fee_ait: Mapped[int] = mapped_column(Integer, default=20)
    owner_user_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    owner_pin_hash: Mapped[str] = mapped_column(String(200), default="")


class Product(Base):
    __tablename__ = "products"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey("shops.id"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(40), default="")
    color: Mapped[str] = mapped_column(String(80), default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    sizes: Mapped[list] = mapped_column(JSON, default=list)
    highlights: Mapped[list] = mapped_column(JSON, default=list)
    materials: Mapped[str] = mapped_column(Text, default="")
    extras: Mapped[list] = mapped_column(JSON, default=list)  # [{id,label,cost_ait}] (D-023, proposed)
    list_price: Mapped[int] = mapped_column(Integer)
    floor_price: Mapped[int] = mapped_column(Integer)  # SERVER ONLY
    stock: Mapped[int] = mapped_column(Integer, default=0)
    rating: Mapped[float] = mapped_column(Float, default=0)
    reviews: Mapped[int] = mapped_column(Integer, default=0)
    image_url: Mapped[str] = mapped_column(String(200), default="")
    thumb_url: Mapped[str] = mapped_column(String(200), default="")
    hero: Mapped[bool] = mapped_column(Boolean, default=False)
    embedding: Mapped[list | None] = mapped_column(JSON, nullable=True)  # list[float]; pgvector later


# ── conversation ────────────────────────────────────────────────────────
class Conversation(Base):
    __tablename__ = "conversations"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("c"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    context: Mapped[dict] = mapped_column(JSON, default=dict)  # current route, last shop, etc.


class Message(Base):
    __tablename__ = "messages"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("m"))
    conversation_id: Mapped[str] = mapped_column(ForeignKey("conversations.id"), index=True)
    role: Mapped[str] = mapped_column(String(20))  # user | customer_agent | store_agent | tool
    agent_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    text: Mapped[str] = mapped_column(Text, default="")
    mode: Mapped[str] = mapped_column(String(8), default="chat")  # chat | voice | live
    source: Mapped[str] = mapped_column(String(16), default="caimex")  # caimex | gemini_live | engine
    meta: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


# ── negotiation ─────────────────────────────────────────────────────────
class Negotiation(Base):
    __tablename__ = "negotiations"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("n"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"))
    shop_id: Mapped[str] = mapped_column(ForeignKey("shops.id"))
    conversation_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    max_budget: Mapped[int] = mapped_column(Integer)
    extras: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(16), default="open")  # open|settled|walked|ask_human|cancelled
    final_price: Mapped[int | None] = mapped_column(Integer, nullable=True)
    seed: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class NegotiationMove(Base):
    __tablename__ = "negotiation_moves"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    negotiation_id: Mapped[str] = mapped_column(ForeignKey("negotiations.id"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    actor: Mapped[str] = mapped_column(String(8))  # buyer | seller
    move: Mapped[str] = mapped_column(String(12))
    amount: Mapped[int | None] = mapped_column(Integer, nullable=True)
    text: Mapped[str] = mapped_column(Text, default="")
    audio_url: Mapped[str | None] = mapped_column(String(200), nullable=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


# ── money ───────────────────────────────────────────────────────────────
class LedgerEntry(Base):
    """Double-entry, hash-chained. The source of truth for every balance."""

    __tablename__ = "ledger"
    n: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    type: Mapped[str] = mapped_column(String(24))
    debit: Mapped[str] = mapped_column(String(80), index=True)  # account the AIT leaves
    credit: Mapped[str] = mapped_column(String(80), index=True)  # account the AIT enters
    amount: Mapped[int] = mapped_column(Integer)
    memo: Mapped[str] = mapped_column(String(200), default="")
    ref: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    caimex_ref: Mapped[str | None] = mapped_column(String(120), nullable=True)
    prev_hash: Mapped[str] = mapped_column(String(64))
    hash: Mapped[str] = mapped_column(String(64))


class Balance(Base):
    """Cache of sum(credits) - sum(debits) per account. Rebuildable from the ledger."""

    __tablename__ = "balances"
    account: Mapped[str] = mapped_column(String(80), primary_key=True)
    amount: Mapped[int] = mapped_column(Integer, default=0)


class Escrow(Base):
    __tablename__ = "escrows"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("e"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey("shops.id"))
    negotiation_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    amount: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="locked")  # locked | released | refunded
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Approval(Base):
    __tablename__ = "approvals"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("a"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(16))  # escrow | exchange
    ref_id: Mapped[str] = mapped_column(String(40), index=True)
    amount: Mapped[int] = mapped_column(Integer)
    summary: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(16), default="pending")  # pending | approved | rejected | expired
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Order(Base):
    __tablename__ = "orders"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("o"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey("shops.id"), index=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"))
    escrow_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    negotiation_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    size: Mapped[str | None] = mapped_column(String(16), nullable=True)
    price: Mapped[int] = mapped_column(Integer)
    extras: Mapped[list] = mapped_column(JSON, default=list)
    fulfilment: Mapped[str | None] = mapped_column(String(12), nullable=True)  # pickup | delivery
    delivery_fee: Mapped[int] = mapped_column(Integer, default=0)
    address: Mapped[str | None] = mapped_column(String(300), nullable=True)
    slot_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="placed")
    handover_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    code6_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    handover_used: Mapped[bool] = mapped_column(Boolean, default=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class OrderEvent(Base):
    __tablename__ = "order_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), index=True)
    status: Mapped[str] = mapped_column(String(20))
    actor: Mapped[str] = mapped_column(String(20))
    note: Mapped[str] = mapped_column(String(300), default="")
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Booking(Base):
    __tablename__ = "bookings"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("b"))
    ref: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey("shops.id"))
    order_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    kind: Mapped[str] = mapped_column(String(20), default="fitting")
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    minutes: Mapped[int] = mapped_column(Integer, default=20)


class Memory(Base):
    __tablename__ = "memories"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # fact | episode
    key: Mapped[str] = mapped_column(String(80), default="")
    value: Mapped[str] = mapped_column(Text, default="")
    embedding: Mapped[list | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    __table_args__ = (UniqueConstraint("user_id", "kind", "key", name="uq_memory_fact"),)


class AgentKey(Base):
    __tablename__ = "agent_keys"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    agent_type: Mapped[str] = mapped_column(String(10))  # sales | customer
    agent_ref: Mapped[str] = mapped_column(String(60), index=True)  # shop slug or user id
    caimex_key_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    key_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    budget_usd: Mapped[str] = mapped_column(String(20), default="2.00")
    spent_usd: Mapped[str] = mapped_column(String(20), default="0.000000")
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    __table_args__ = (UniqueConstraint("agent_type", "agent_ref", name="uq_agent_key"),)


class ExchangeOrder(Base):
    __tablename__ = "exchange_orders"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("x"))
    kind: Mapped[str] = mapped_column(String(10))  # plan | credit | fuel
    user_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    shop_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    account: Mapped[str] = mapped_column(String(80))  # ledger account the AIT comes from
    ait: Mapped[int] = mapped_column(Integer)
    usd: Mapped[str] = mapped_column(String(20))
    plan_slug: Mapped[str | None] = mapped_column(String(40), nullable=True)
    agent_ref: Mapped[str | None] = mapped_column(String(60), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="quoted")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    caimex_ref: Mapped[str | None] = mapped_column(String(120), nullable=True)
    error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Invoice(Base):
    __tablename__ = "invoices"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("inv"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    provider: Mapped[str] = mapped_column(String(12))  # mock | caimex | paynow
    provider_ref: Mapped[str | None] = mapped_column(String(120), nullable=True)
    usd: Mapped[str] = mapped_column(String(20))
    ait: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(12), default="pending")  # pending | paid | failed
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class OutboxJob(Base):
    __tablename__ = "outbox"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    kind: Mapped[str] = mapped_column(String(40), index=True)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    reference: Mapped[str] = mapped_column(String(120), index=True)
    status: Mapped[str] = mapped_column(String(12), default="pending")  # pending | done | failed
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_run_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)


class CaimexAudit(Base):
    __tablename__ = "caimex_audit"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    module: Mapped[str] = mapped_column(String(20))
    method: Mapped[str] = mapped_column(String(8))
    path: Mapped[str] = mapped_column(String(200))
    status: Mapped[int] = mapped_column(Integer)
    reference: Mapped[str | None] = mapped_column(String(120), nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    mode: Mapped[str] = mapped_column(String(6), default="mock")


class CaimexMember(Base):
    """RAIL: a user's Caimex org-member id (payments key: lookup by email). Separate table so old DBs need no migration."""

    __tablename__ = "caimex_members"
    user_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    email: Mapped[str] = mapped_column(String(120))
    member_id: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Treasury(Base):
    __tablename__ = "treasury"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    caimex_balance_usd: Mapped[str] = mapped_column(String(20), default="50.00")
    reserved_usd: Mapped[str] = mapped_column(String(20), default="0.00")
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Event(Base):
    __tablename__ = "events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    room: Mapped[str] = mapped_column(String(80), index=True)
    type: Mapped[str] = mapped_column(String(40))
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Blob(Base):
    __tablename__ = "blobs"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("blob"))
    key: Mapped[str] = mapped_column(String(200), unique=True)
    content_type: Mapped[str] = mapped_column(String(80))
    size: Mapped[int] = mapped_column(Integer, default=0)
    owner_user_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
