"""Bookings: GET /bookings/{ref}.ics (calendar file). Public by ref (refs are random; calendar apps can't send headers)."""
from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Booking, Shop
from app.db.session import get_db
from app.errors import api_error
from app.money.orders import aware

router = APIRouter(tags=["bookings"])

KIND_LABEL = {"fitting": "Fitting call", "call": "Call", "pickup": "Pickup", "delivery": "Delivery"}


def _fmt(dt) -> str:
    return aware(dt).strftime("%Y%m%dT%H%M%SZ")


def _esc(t: str) -> str:
    for a, b in (("\\", "\\\\"), (";", "\\;"), (",", "\\,"), ("\n", "\\n")):
        t = t.replace(a, b)
    return t


def booking_ics(b: Booking, shop: Shop) -> str:
    start = aware(b.starts_at)
    end = start + timedelta(minutes=b.minutes or 20)
    label = KIND_LABEL.get(b.kind, b.kind.title())
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MusikaAI//Bookings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:{b.id}@musika.ai",
        f"DTSTAMP:{_fmt(start)}",
        f"DTSTART:{_fmt(start)}",
        f"DTEND:{_fmt(end)}",
        f"SUMMARY:{_esc(f'{label} with {shop.name}')}",
        f"DESCRIPTION:{_esc(f'{label} ({b.minutes} min). Booking ref {b.ref}' + (f', order {b.order_id}' if b.order_id else ''))}",
        f"LOCATION:{_esc(shop.city or shop.name)}",
        "END:VEVENT", "END:VCALENDAR",
    ]
    return "\r\n".join(lines) + "\r\n"


@router.get("/bookings/{ref}.ics")
async def get_ics(ref: str, db: AsyncSession = Depends(get_db)):
    b = (await db.execute(select(Booking).where(Booking.ref == ref))).scalar_one_or_none()
    if b is None:
        raise api_error(404, "not_found", "No such booking")
    shop = await db.get(Shop, b.shop_id)
    return Response(booking_ics(b, shop), media_type="text/calendar",
                    headers={"Content-Disposition": f'attachment; filename="{ref}.ics"'})
