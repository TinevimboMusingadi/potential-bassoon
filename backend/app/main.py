"""MusikaAI API (FastAPI). Run: uvicorn app.main:app --reload  (from backend/)."""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import admin, auth, catalogue, console, errors
from app.agents import router as agents_router
from app.agentstore import router as agentstore_router  # Agent Store (also registers its tables before create_all)
from app.config import settings
from app.db.session import create_all
from app.money import rail_router, router as money_router
from app.negotiation import router as negotiation_router
from app.storage import router as storage_router
from app.voice import router as voice_router
from app.ws import hub

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("musika")

# Background tasks (outbox worker, auto-refund job, treasury poll...) register here at import time:
#   from app.main import BACKGROUND; BACKGROUND.append(my_coroutine_fn)
BACKGROUND: list = []

from app.money.orders import auto_refund_loop  # noqa: E402  (refund orders past their handover window)
from app.money.outbox import outbox_loop  # noqa: E402  (exchange purchases, top-up polling)

BACKGROUND += [outbox_loop, auto_refund_loop]


@asynccontextmanager
async def lifespan(app: FastAPI):
    await create_all()
    if settings.seed_on_start:
        from app.db.seed import seed

        log.info("seed: %s", await seed())
    tasks = [asyncio.create_task(fn()) for fn in BACKGROUND] if settings.run_background else []
    yield
    for t in tasks:
        t.cancel()


app = FastAPI(title="MusikaAI API", version=settings.version, lifespan=lifespan)
errors.install(app)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_list, allow_origin_regex=r"https://.*\.onrender\.com",
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

for r in (auth.router, catalogue.router, hub.router, agents_router.router, negotiation_router.router, voice_router.router,
          money_router.router, rail_router.router, storage_router.router, admin.router, console.router,
          agentstore_router.router):
    app.include_router(r)


@app.get("/health")
async def health():
    return {"ok": True, "version": settings.version, "llm": settings.model_agent, "exchange_mode": settings.exchange_mode,
            "agent_keys_mode": settings.agent_keys_mode, "payments_provider": settings.payments_provider,
            "voice_live_provider": settings.voice_live_provider}
