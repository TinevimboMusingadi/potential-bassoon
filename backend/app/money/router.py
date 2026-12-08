"""Commerce routes: wallet, ledger, approvals, orders, owner, bookings. Owner: commerce subagent.

main.py includes `router`; the sub-routers live in approvals.py, orders.py, owner.py and bookings.py.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_user
from app.db.models import User
from app.db.session import get_db
from app.money import approvals, bookings, orders, owner
from app.money.ledger import acct, entries_for, entry_public, verify
from app.money.wallet import get_wallet

router = APIRouter(tags=["money"])


@router.get("/wallet")
async def wallet(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await get_wallet(db, user.id)


@router.get("/ledger")
async def ledger(limit: int = 20, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    accounts = [acct.wallet(user.id), acct.held(user.id)]
    if user.role == "owner" and user.shop_id:
        accounts.append(acct.shop(user.shop_id))
    rows = await entries_for(db, accounts, max(1, min(limit, 200)))
    return [entry_public(e) for e in rows]


@router.get("/ledger/verify")
async def ledger_verify(db: AsyncSession = Depends(get_db)):
    return await verify(db)


for _r in (approvals.router, orders.router, owner.router, bookings.router):
    router.include_router(_r)
