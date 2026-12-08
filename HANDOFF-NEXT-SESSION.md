# MusikaAI: handoff for the next session (any AI or human)

Written 2026-12-08 by the Lane I (Infra) Claude session, which stopped partway through the work. Read `CLAUDE.md`, then `agentcom/README.md`, then this file.

## What it is
MusikaAI is a voice-first Zimbabwean AI marketplace, built for the Econet E-Novate 2026 hackathon (T3 "AI Agent Store"; sponsor Caimex). A customer's AI concierge searches shops and drives the app UI: a ghost cursor types into search and sets filters. It then negotiates out loud with each shop's AI sales agent (for example Tendai at Harare Tailoring). The price is locked in escrow in AIT tokens (1 AIT = $0.01). The human approves. A handover QR or 6-digit code releases the escrow to the shop, minus 3% commission. AIT exchanges into Caimex AI plans, credit and "fuel".

The product plan is in `docs/PLAN.md`. The lane plans are `docs/PLAN-INFRA.md` and `docs/PLAN-PRODUCT.md`.

## Branch / PR
- All work is on branch `claude/laughing-faraday-12lf6g`. Draft PR: https://github.com/TinevimboMusingadi/potential-bassoon/pull/3
- Render auto-deploys both services from this branch.

## Backend (`backend/`, FastAPI): DONE and tested
- Tests: 57 passed, 2 skipped (`cd backend && .venv/bin/pytest -q`). Ownership and interfaces are in `backend/OWNERS.md`.
- Per-area notes: `backend/NOTES-{AGENTS,VOICE,COMMERCE,RAIL,PLATFORM}.md`.
- The API contract is in `agentcom/contracts/api.md` and `events.md`, plus `agentcom/inbox/2026-12-08T1700-i-to-p-backend-live.md`.
- Shop agents use Caimex (`glm-5.3-flash`, fallback `deepseek-v4-flash`). The customer concierge's live voice uses Gemini Live via ephemeral tokens.
  - `POST /agent/live-token`, `/agent/live/tool`, `/agent/live/transcript`.
  - Live voice and chat share one tool registry, and every live utterance is saved into the chat.
- **`GET /console`** is a working single-page test client covering every feature, written in vanilla JS (`backend/app/console.py`). It's the reference implementation for the frontend.
- Run locally:

  ```bash
  cd backend && .venv/bin/uvicorn app.main:app --port 8000
  ```

  Demo logins (PIN 1234 for all of them):
  - customer `+263771000001`
  - owners via `POST /owner/login {shop_slug, pin}`
  - admin `+263770000000` / `ADMIN_PIN`

## Frontend (`frontend/`, Next 15): IN PROGRESS
- Lane P built the UI against a mock (`NEXT_PUBLIC_MOCK_API=1`).
- Three subagents were wiring it to the real API when they were stopped. Their partial work is committed. `tsc --noEmit` passes, but nothing has been checked end to end.

| Area | Done (partly) | Left |
|---|---|---|
| **Agent** (`src/realtime`, `src/voice`, `components/agent`, `app/login`) | `/login` page and session in localStorage `musika-auth`; real `/agent/turn` SSE; tolerant event schemas; Gemini Live Tier A in `src/voice/gemini-live.ts` | Tier B server STT (MediaRecorder → `/agent/stt`); e2e test of chat → search → haggle → approve |
| **Commerce** (`src/commerce/real/adapter.ts`, `components/commerce`, `components/owner`) | Real adapter for wallet, ledger, orders, owner, handover, refuel | `ExchangeView`, `WelcomeFlow` (exchange quote/approve, onboarding, top-up) |
| **Visuals** (`app/search`, `app/stage`, `app/pair`, `visuals/live`, ghost cursor) | `/search` page with `data-agent-id` hooks; ghost cursor on `ui.action`; `/stage`; `/pair` | Dock sizing; e2e check of `/stage` with a real negotiation |

Next steps:
1. `cd frontend && npm run build` with `NEXT_PUBLIC_MOCK_API=0 NEXT_PUBLIC_API_URL=http://localhost:8000`, then Playwright the full flow and fix what breaks.
2. Finish the items in the "Left" column.
3. Push. Render redeploys.

## Render (workspace "3sigma's workspace", region frankfurt, free plans)
- **API** `musika-api`: https://musika-api-onka.onrender.com (`srv-dcbtlasipgvc7388usag`). Docker image from `backend/`. SQLite on `/var/data` (ephemeral).
- **Web** `musika-web`: https://musika-web-g9j9.onrender.com (`srv-dcbtofnlk1mc73fm3de0`).
  - Env: `NEXT_PUBLIC_MOCK_API=0`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`.
  - Consider adding `NEXT_PUBLIC_DEMO_AUTOLOGIN=1`.
- **DB** `musika-db` (`dpg-dcbtl4e7bikc738tfc70-a`). Not wired yet: set the API's `DATABASE_URL` to its Internal Database URL.
- **The human must add these in the dashboard** (musika-api → Environment): `CAIMEX_API_KEY`, `GEMINI_API_KEY`, `JWT_SECRET`, `ADMIN_PIN`. Never commit keys; locally they live in `backend/.env` (git-ignored).

## Hard rules
- No AI moves money: only human-approved endpoints do.
- Prices come from code, not from the LLM.
- `floor_price` never leaves the server.
- Never commit secrets.
- Keep `prototype/` working.
- Coordinate with Lane P via `agentcom/inbox`.
- Gemini through the sandbox proxy: send the key in the `x-goog-api-key` header, not `?key=`.
