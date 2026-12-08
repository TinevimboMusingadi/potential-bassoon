"""Auth: phone + PIN → JWT (contracts/api.md). Demo-friendly: first login with a new phone registers it.

Dependencies for routers:
    user: User = Depends(current_user)        # any signed-in user (customer, owner or admin)
    owner: User = Depends(current_owner)      # role owner (user.shop_id is their shop)
    admin: User = Depends(current_admin)
"""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import time

import jwt
from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db.models import Device, Shop, User, now
from app.db.session import get_db, session_scope
from app.errors import api_error

router = APIRouter(tags=["auth"])


def hash_pin(pin: str) -> str:
    salt = os.urandom(8).hex()
    dk = hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(), 100_000).hex()
    return f"{salt}${dk}"


def check_pin(pin: str, stored: str) -> bool:
    if not stored or "$" not in stored:
        return False
    salt, dk = stored.split("$", 1)
    return hmac.compare_digest(hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(), 100_000).hex(), dk)


def make_token(user: User, ttl_s: int = 7 * 24 * 3600) -> str:
    return jwt.encode({"sub": user.id, "role": user.role, "shop": user.shop_id, "exp": int(time.time()) + ttl_s}, settings.jwt_secret, "HS256")


async def user_from_token(token: str) -> User | None:
    try:
        claims = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    async with session_scope() as s:
        return await s.get(User, claims["sub"])


def room_allowed(user: User | None, room: str) -> bool:
    if user is None:
        return False
    if user.role == "admin":
        return True
    if room == f"user:{user.id}":
        return True
    return user.role == "owner" and room == f"shop:{user.shop_id}"


async def current_user(authorization: str = Header(default="")) -> User:
    token = authorization.removeprefix("Bearer ").strip()
    user = await user_from_token(token) if token else None
    if not user:
        raise api_error(401, "unauthorized", "Sign in first")
    return user


async def current_owner(user: User = Depends(current_user)) -> User:
    if user.role not in ("owner", "admin") or (user.role == "owner" and not user.shop_id):
        raise api_error(403, "forbidden", "Shop owners only")
    return user


async def current_admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise api_error(403, "forbidden", "Admins only")
    return user


def public_user(u: User) -> dict:
    return {"id": u.id, "name": u.name, "phone": u.phone, "role": u.role, "shop_id": u.shop_id}


class LoginIn(BaseModel):
    phone: str
    pin: str
    name: str | None = None


@router.post("/auth/login")
async def login(body: LoginIn, db: AsyncSession = Depends(get_db)):
    user = (await db.execute(select(User).where(User.phone == body.phone))).scalar_one_or_none()
    if user is None:
        from app.money.wallet import grant_welcome  # new customer: register + welcome AIT

        user = User(phone=body.phone, name=body.name or "", pin_hash=hash_pin(body.pin))
        db.add(user)
        await db.commit()
        await grant_welcome(user.id)
    elif not check_pin(body.pin, user.pin_hash):
        raise api_error(401, "bad_pin", "Wrong PIN")
    return {"token": make_token(user), "user": public_user(user)}


class OwnerLoginIn(BaseModel):
    shop_slug: str
    pin: str


@router.post("/owner/login")
async def owner_login(body: OwnerLoginIn, db: AsyncSession = Depends(get_db)):
    shop = (await db.execute(select(Shop).where(Shop.slug == body.shop_slug))).scalar_one_or_none()
    if not shop or not check_pin(body.pin, shop.owner_pin_hash) or not shop.owner_user_id:
        raise api_error(401, "bad_pin", "Wrong shop or PIN")
    owner = await db.get(User, shop.owner_user_id)
    return {"token": make_token(owner), "shop": {"id": shop.id, "slug": shop.slug, "name": shop.name}, "user": public_user(owner)}


@router.get("/auth/me")
async def me(user: User = Depends(current_user)):
    return public_user(user)


# ── QR pairing: the phone creates a code, the stage redeems it ───────────
@router.post("/auth/pair/new")
async def pair_new(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    code = f"{secrets.randbelow(10**6):06d}"
    db.add(Device(user_id=user.id, label="stage", pair_code=code))
    await db.commit()
    return {"code": code, "qr_payload": f"musika://pair/{code}"}


class PairIn(BaseModel):
    code: str


@router.post("/auth/pair")
async def pair(body: PairIn, db: AsyncSession = Depends(get_db)):
    dev = (await db.execute(select(Device).where(Device.pair_code == body.code, Device.paired_at.is_(None)))).scalar_one_or_none()
    if not dev:
        raise api_error(404, "bad_code", "Pairing code not found or already used")
    dev.paired_at, dev.pair_code = now(), None
    user = await db.get(User, dev.user_id)
    await db.commit()
    return {"token": make_token(user, ttl_s=24 * 3600), "room": f"user:{user.id}", "user": public_user(user)}
