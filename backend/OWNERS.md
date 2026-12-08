# Backend ownership map (Lane I subagents)

Five subagents build the backend in parallel, in one working tree. **Only edit the files you own.** If you need a change in someone else's file, put a note in `backend/NOTES-<your-team>.md` and use the documented interface instead.

**Core** (`config.py`, `db/models.py`, `db/session.py`, `db/seed.py`, `auth.py`, `errors.py`, `ws/hub.py`, `money/ledger.py`, `money/wallet.py`, `catalogue.py`, `main.py`, `agents/tools.py` registry mechanics) belongs to the Lane I lead.
- You MAY add columns or tables to `db/models.py`, as long as they're additive (nullable or with a default).
- You MAY append to `BACKGROUND` from your module, and add settings fields to `config.py`, as long as they're additive.
- Don't refactor core.

| Team | Owns | Endpoints |
|---|---|---|
| **AGENTS** | `services/caimex/llm.py`, `agents/*` (except the registry mechanics in `tools.py`, though it fills in `TOOLS`), `negotiation/*`, `tests/test_agents_*.py`, `tests/test_engine*.py` | `/agent/turn` (SSE), `/negotiations`, `/negotiations/{id}`, `/negotiations/{id}/human`, `/conversations/{id}/messages` |
| **VOICE** | `voice/*`, `tests/test_voice_*.py` | `/agent/live-token`, `/agent/live/tool`, `/agent/live/transcript`, `/agent/tts`, `/agent/audio/{id}.mp3`, `/agent/stt` |
| **COMMERCE** | `money/escrow.py`, `money/router.py`, `money/orders.py`, `money/owner.py`, `money/bookings.py`, `money/approvals.py`, `tests/test_commerce_*.py` | `/wallet`, `/ledger`, `/ledger/verify`, `/approvals/{kind}/{ref}`, `/orders*`, `/owner/*` (except `/owner/login`, which is core), `/bookings/{ref}.ics` |
| **RAIL** | `services/caimex/{base,keys,provisioning,payments}.py`, `money/{fuel,exchange,treasury,outbox,payments_flow}.py`, `money/rail_router.py`, `tests/test_rail_*.py` | `/exchange/*`, `/payments/*`, `/onboard*`, `/agents/fuel`, `/agents/{type}/{ref}/refuel`, `/admin/treasury` |
| **PLATFORM** | `render.yaml` (repo root), `backend/Dockerfile`, `docker-compose.yml`, `backend/.env.example`, `backend/README.md`, `storage/*`, `admin.py`, `scripts/` (repo root `scripts/smoke*`), `tests/test_platform_*.py` | `/uploads`, `/blobs/{key}`, `/admin/demo/reset`, `/admin/demo/chaos`, `/admin/metrics` |

## Cross-team interfaces (the signatures are fixed; the bodies get filled in)
- **Tools** (`agents/tools.py`): AGENTS registers tools. VOICE calls `declarations()` and `run_tool(ToolContext(..., source="gemini_live"), name, args)`, so live voice and chat share one tool set.
- **Escrow** (`money/escrow.py`): `lock_for_negotiation(negotiation_id) -> {escrow_id, approval_id, amount}`. COMMERCE implements it; AGENTS calls it on ACCEPT.
- **Fuel** (`money/fuel.py`): `get_agent_key(agent_type, agent_ref) -> str` and `record_cost(agent_type, agent_ref, cost_usd)`. RAIL implements them; AGENTS' `llm.py` calls them around every model call. VOICE's TTS calls go through `llm.py` too.
- **Exchange approval** (`money/exchange.py`): `on_approval(ref_id, decision, user_id)`. RAIL implements it; COMMERCE's `/approvals/exchange/{ref}` calls it.
- **Events:** always `from app.ws.hub import publish, publish_user, publish_shop`. Shapes are in `agentcom/contracts/events.md`.
- **Messages in chat:** every utterance (typed, Caimex voice, Gemini Live, negotiation line) is a `Message` row plus a `message.done` event (and `message.user` for the human). This is how live voice shows up in the chat thread.
- **Client WS messages:** register with `hub.on_client_message("tts.done", handler)`.
- **Money:** only via `money.ledger.ledger_tx()` + `transfer()`. There is no other way to change a balance.

## Rules
- Never run `git` (the lead commits). Never print or commit secrets (`backend/.env` holds real keys).
- Tests: `cd backend && .venv/bin/pytest -q tests/<your files>`. The shared fixtures (`client`, `auth`, `owner_auth`) are in `tests/conftest.py`.
- `floor_price` must never appear in any response, event or prompt.
- No AI tool moves money. Only human-triggered endpoints (`/approvals`, handover scan, refuel or cash-out taps) do.
