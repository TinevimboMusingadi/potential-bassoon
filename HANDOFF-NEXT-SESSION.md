# MusikaAI: full handoff (for Gemini, Claude, or a human)

Last updated 2026-12-08 by the Lane I (Infra) Claude session.

- Branch `claude/laughing-faraday-12lf6g`; draft PR https://github.com/TinevimboMusingadi/potential-bassoon/pull/3
- Read in this order: `CLAUDE.md`, `agentcom/README.md`, then this file.
- Everything below was **checked by actually running it**: a local backend plus a production build of the frontend in real mode, driven by Playwright, on 2026-12-08. Anything not run is labelled "untested".

---

## 1. The product in one paragraph
MusikaAI is a voice-first Zimbabwean marketplace for the Econet E-Novate 2026 hackathon (track T3 "AI Agent Store"; sponsor Caimex).

A customer talks or types to **their AI concierge**. The concierge drives the app the way a person would: a ghost cursor types into search, sets filters and opens products. It then **negotiates out loud** with each shop's AI sales agent; Tendai at Harare Tailoring is the star.

The negotiated price is locked in **escrow** in AIT tokens (1 AIT = US$0.01). The human approves. The shop scans a **handover QR or 6-digit code**, and that releases the escrow to the shop minus 3% commission. AIT can be exchanged for Caimex AI plans, credit, or "fuel" for a shop's agent.

Rules that must never break:
- No AI moves money; only human-approved endpoints do.
- Prices come from code (seeded negotiation maths), never from the LLM.
- A product's `floor_price` never leaves the server.
- Never commit secrets.

---

## 2. Architecture (what talks to what)
```
Phone browser (Next.js)  ──HTTP/SSE──►  FastAPI backend  ──►  Caimex (OpenAI-compatible): shop agents, concierge text, TTS, STT
        │  ▲                               │   │
        │  └──── WebSocket /ws?room=user:{id}&since=N ◄── event bus (every event persisted in `events` table, replayable)
        │                                  │
        └──WebRTC-ish WS──► Gemini Live (direct, ephemeral token from POST /agent/live-token) ── tool calls ──► POST /agent/live/tool
Stage/projector browser ──(paired with a 6-digit code)──► same WS room ──► sees the same events, plays negotiation audio
Shop-owner browser ──► WS room shop:{shop_id} ──► orders, handover, earnings
```
- **Event-sourced UI.** The backend `publish()`es typed events (`message.delta/done`, `ui.action`, `search.results`, `negotiation.*`, `approval.requested`, `wallet.updated`, `order.updated`, `handover.completed`, `exchange.status`, `agent.fuel`). Every screen (phone, stage, owner) renders from those events. Shapes are in `agentcom/contracts/events.md`.
- **One tool registry** (`backend/app/agents/tools.py`, handlers in `agents/handlers.py`) is shared by the typed concierge (Caimex) and Gemini Live voice. Live transcripts are saved as chat messages, so voice shows up in the chat.
- **The negotiation engine** (`backend/app/negotiation/engine.py`) is pure and seeded: Faratin concession curves (firm e=0.4 / friendly 1.0 / flexible 2.5), and it settles when the gap is ≤5%. The LLM only writes the *words* of each move, never the number.
- **The Director** (`negotiation/director.py`) paces the voice. Each line is pre-synthesised to an `audio_url`. The next move waits for the client's `tts.done` (WS) or a timeout of clamp(len·60 ms, 1.5–8 s).
- **Money** (`money/ledger.py`) is a double-entry, sha256 hash-chained ledger. `GET /ledger/verify` proves the chain is intact and the books sum to zero.

---

## 3. How the phone ↔ stage sync works (important for the demo)
1. The phone signs in: `POST /auth/login` → JWT, saved in localStorage `musika-auth` as `{token, user, room:"user:<id>"}`.
   - With `NEXT_PUBLIC_DEMO_AUTOLOGIN=1` it auto-signs in the demo customer Tino (+263771000001 / 1234).
2. The phone asks for a pairing code: `POST /auth/pair/new` → `{code:"847771", qr_payload:"musika://pair/847771"}`.
3. On the projector laptop, open **`/pair`** and type the 6 digits. That calls `POST /auth/pair {code}` → a token for the **same room**, then redirects to **`/stage`**. *(Checked: works.)*
4. From then on, both browsers hold a WS on `room=user:<id>`. Every event the phone causes (chat, ghost-cursor actions, search results, negotiation moves, wallet) appears on the stage as well. *(Checked: typing on the phone/API made the stage show the search URL bar, captions and wallet.)*
5. **Audio rule:** only one device plays negotiation audio. If a stage is connected the stage plays it, otherwise the phone does. The device that plays sends `{"type":"tts.done","negotiation_id","seq"}` back on the WS, and that paces the next line.
6. On reconnect, the WS uses `since=<last event id>`, so the stage catches up on anything it missed.
7. ⚠ Browsers block autoplay. On `/stage` **click "Tap for sound" once** before the demo starts.

---

## 4. Feature status (✅ checked live · 🟡 partly / untested · ❌ missing)

### Backend (FastAPI): ✅ done, 57 tests pass
| Area | Status | Notes |
|---|---|---|
| Auth, owner login, admin, pairing | ✅ | |
| Catalogue, search | ✅ | 5 shops, 48 products, seeded from `data/shops` |
| Concierge chat (`/agent/turn` SSE, Caimex glm-5.3-flash) | ✅ | Real tool use: search, open product, ui.action |
| Gemini Live voice | ✅ via `/console` | Token, tools, transcripts into chat |
| Negotiation + Director + TTS audio | ✅ | Settled 450 → 345 in the test |
| Escrow → approval → order → handover | ✅ | |
| Ledger verify | ✅ | |
| Exchange, fuel, refuel, top-up, onboarding | ✅ in mock mode | Live mode needs Caimex management keys (S02) |
| `/console` | ✅ | A single-page test client for **everything**, at `<api>/console`. The fallback demo. |

### Frontend (Next.js 15, real mode `NEXT_PUBLIC_MOCK_API=0`): production build passes
| Area | Status | Notes |
|---|---|---|
| Sign-in, auto demo login, `/login` (customer + owner tabs) | ✅ | |
| `/agent` typed chat (streaming), action chips, search cards, "Haggle for me" | ✅ | |
| `/agent` negotiation panel (Theatre card → "Deal. 345 · saved 105"), wallet + escrow | ✅ | |
| Approval | 🟡 | Only bare **Approve / Reject** chips: see bug B2 |
| `/orders`, `/orders/[id]` with handover pass + backup code, live update to "Handed over" | ✅ | |
| `/owner`: shop picker + PIN (auto-submits on the 4th digit), kanban, Scan QR / code entry → escrow released, balance 335, fuel gauge | ✅ | |
| `/owner` Agent studio, Earnings tabs | 🟡 untested | |
| `/wallet`, `/search`, `/shop/*`, `/product/*` | ✅ render | |
| `/exchange`, `/welcome` | 🟡 | Pages render; the real-API actions (quote, approve, onboard, top-up) are **unfinished/untested** |
| `/pair` → `/stage` | ✅ | |
| Stage visuals (theatre, ghost cursor) | 🟡 | Theatre during a negotiation untested on stage |
| Ghost cursor on the phone | 🟡 | Emits on `ui.action`; not checked visually |
| Gemini Live Tier A in the real UI (`src/voice/gemini-live.ts`) | 🟡 untested | Headless has no mic. The protocol is proven in `/console`. |
| Tier B voice (server STT via MediaRecorder → `/agent/stt`) | ❌ | Not written |
| "Pair a screen" button on the phone | ❌ | No UI; the code comes only from the API (B5) |

---

## 5. Bugs and risks (found by running it; fix in this order)
| # | Severity | What | Where / fix idea |
|---|---|---|---|
| B1 | 🔴 deploy | **The live Render API has no secrets.** Without `CAIMEX_API_KEY` / `GEMINI_API_KEY` / `JWT_SECRET` / `ADMIN_PIN` the agents can't talk and JWTs use the dev secret | Human: Render → musika-api → Environment |
| B2 | 🔴 demo | **The approval UI is weak and lost on reload.** After a deal the chat shows only "Approve / Reject" chips with no amount, product or shop. After a page reload the pending approval is gone, while the escrow stays locked (held 345) until the 48 h auto-refund | Frontend: render a proper approval card from `approval.requested` (amount, item, shop, "Pay 345 from escrow"). On load, fetch pending approvals (add `GET /approvals?status=pending` in the backend if missing) |
| B3 | 🟠 | **Negotiation lines don't appear in the chat thread**, only in the side panel. There's also no closing message from the concierge after a deal ("Deal at 345, approve?") | Render `negotiation.move` / `message.done` with roles `store_agent` / `customer_agent` in the Thread. Have the backend Director post a summary message on settle |
| B4 | 🟠 | **Markdown is not rendered** in agent bubbles (`**Navy Slim-Fit**` shows the asterisks) | `components/agent/Thread.tsx`: a tiny markdown renderer (bold, lists) |
| B5 | 🟠 | **No "Pair a screen" button** on the phone | Add a button in AgentDock or settings → `POST /auth/pair/new` → show the 6 digits big |
| B6 | 🟡 | **The budget is loosened in search.** "Budget 400" searched with max_price 500; "under 300" searched max_price **375**. `NEGOTIABLE_HEADROOM = 1.25` in `agents/handlers.py:24` | Intentional (lets it find items it can haggle down), but "under X" reads wrong on stage. Show "searching up to 375 so I can haggle" or lower it to 1.15 |
| B7 | 🟡 | The concierge re-ran the search before opening the negotiation (duplicate action chips) | Prompt tweak in `agents/prompts.py`: "if a product is already open, call start_negotiation directly" |
| B8 | 🟡 | A **React hydration error #418** appeared once (a production page error). It wasn't reproducible per page; probably the header (name/wallet from localStorage) rendered differently on server and client | Render the session-dependent header bits only after mount (`useEffect` / a `mounted` flag) |
| B9 | 🟡 | **Render free tier:** the API sleeps after ~15 min idle, and the cold start is ~50 s. SQLite on `/var/data` is wiped on redeploy | Before the demo, open `<api>/health`. Set `DATABASE_URL` to the musika-db Internal URL |
| B10 | 🟡 | **The web build calls the API at build time** (`generateStaticParams` for shops/products). If the API is asleep or down while musika-web builds, the build fails or bakes errors. Only 12 of 48 products are pre-built; the rest render on demand (fine) | Wake the API before deploying the web, or make `generateStaticParams` return `[]` on fetch error |
| B11 | 🟡 | The log shows `memory fact extraction skipped (ValueError)`: memory facts are not saved | `agents/memory.py`: the model's JSON output isn't being parsed |
| B12 | ⚪ | Commission rounding: 345 → shop gets 335 (3% = 10.35 → 10) | Document it, or show "fee 10" on the owner card |
| B13 | ⚪ | The stage needs one click ("Tap for sound") because of autoplay rules | Do it before going on stage |
| B14 | ⚪ | Exchange is live only with Caimex management keys. Mock mode is fine for the demo; say "simulated" if asked | S02 in `docs/PLAN-INFRA.md` §12 |

---

## 6. Deploy (Render, workspace "3sigma's workspace", frankfurt, free plans)
Both services auto-deploy on push to `claude/laughing-faraday-12lf6g`.

| Service | URL | ID |
|---|---|---|
| API `musika-api` (Docker, `backend/`) | https://musika-api-onka.onrender.com (try `/health`, `/console`) | `srv-dcbtlasipgvc7388usag` |
| Web `musika-web` (node; build `cd frontend && npm ci && npm run build`; start `cd frontend && npm start`) | https://musika-web-g9j9.onrender.com | `srv-dcbtofnlk1mc73fm3de0` |
| Postgres `musika-db` | not wired yet | `dpg-dcbtl4e7bikc738tfc70-a` |

- Web env: `NODE_VERSION=22`, `NEXT_PUBLIC_MOCK_API=0`, `NEXT_PUBLIC_API_URL=https://musika-api-onka.onrender.com`, `NEXT_PUBLIC_WS_URL=wss://musika-api-onka.onrender.com`, `NEXT_PUBLIC_DEMO_AUTOLOGIN=1`.
- API env already set:
  - `ENV`, the mock modes, `VOICE_LIVE_PROVIDER=gemini`, `CAIMEX_BASE_URL`
  - `DATA_DIR=/app/data/shops`, `BLOB_DIR=/var/data/blobs`, `SEED_ON_START`
  - `DATABASE_URL=sqlite:////var/data/musika.db`
  - `PUBLIC_WEB_URL`, `PUBLIC_API_URL`, `CORS_ORIGINS`
- **The human must add:** `CAIMEX_API_KEY`, `GEMINI_API_KEY`, `JWT_SECRET` (Generate), `ADMIN_PIN`, and optionally `DATABASE_URL` = the musika-db Internal URL.

### Run locally
API on port 8000 (keys come from `backend/.env`, git-ignored):

```bash
cd backend && .venv/bin/uvicorn app.main:app --port 8000
```

Web on port 3000, in real mode:

```bash
cd frontend && NEXT_PUBLIC_MOCK_API=0 NEXT_PUBLIC_API_URL=http://localhost:8000 NEXT_PUBLIC_WS_URL=ws://localhost:8000 NEXT_PUBLIC_DEMO_AUTOLOGIN=1 npm run dev
```

Backend tests:

```bash
cd backend && .venv/bin/pytest -q
```

Logins (PIN 1234 unless noted):
- customer Tino `+263771000001`
- owners: pick the shop on `/owner`
- admin `+263770000000` with `ADMIN_PIN`

Reset the demo data: `POST /admin/demo/reset` (admin token).

---

## 7. Demo scripts
Setup for every demo:
- Phone: `/agent`, signed in as Tino.
- Projector laptop: `/pair` → enter the phone's code → `/stage` → click **Tap for sound**.
- Second laptop or tab: `/owner` signed in as the shop.
- Open `<api>/health` 2 minutes before to wake the free-tier API.
- Run `POST /admin/demo/reset` before going on.

### Demo 1: "The wedding suit" (main demo, ~3 min). Checked end to end except voice.
1. **Say or type** on the phone: *"I have a wedding on Saturday, find me a navy suit, budget 400."*
2. **What happens:**
   - The concierge streams a reply.
   - The ghost cursor types "navy suit" into search and sets the colour and category filters. The stage URL bar shows `/search?q=navy suit…`.
   - A result card appears: Navy Slim-Fit Two-Piece, Harare Tailoring, 450 AIT.
3. Tap **Haggle for me**, or say *"negotiate it for me, max 380."*
4. The **Negotiation Theatre** opens on the stage: two orbs, a price thread, a gap meter. Tendai (firm) and your agent trade offers out loud; each line is audio from Caimex TTS.
5. It settles: **"Deal. 345 AIT · You saved 105."** The wallet shows 655 available, 345 in escrow.
6. Approve on the phone. The order is created and a fitting booking `MK-…` is made at the shop.
7. The phone shows the **handover pass**: a QR and the backup code (e.g. `250 827`).
8. The owner laptop goes to Scan QR (or types the code). The order moves to **Done · Handed over · escrow released**, and the shop balance becomes **335** (3% commission). The customer's order page updates live.
9. Closer: open `<api>/ledger/verify` → `ok:true, zero_sum:true`. *"Every token is accounted for, hash-chained."*

### Demo 2: "Voice-only, hands in pockets" (Gemini Live). Protocol checked in `/console`; the real UI is untested.
1. On the phone, switch to **Voice** (Live, tier A), allow the mic, and say: *"Mhoro! I need black leather boots, around 300."*
2. **What happens:**
   - Gemini Live answers within ~1 s.
   - Its tool call `search_catalog` runs on the backend and the ghost cursor moves on the stage.
   - Both sides' transcripts land in the chat (mode `live`).
   - The concierge is honest when nothing matches: *"no true black leather boots under 300… closest: Black Leather High-Top 265, Tan Suede Chelsea 270"* (seen in testing).
3. Say *"get me the Chelsea, but haggle it."* A negotiation starts with Kopje Kicks' agent Tafadzwa.
4. **Barge in:** speak while the agent talks and it stops. Show this on purpose.
- Fallback if voice fails on the venue Wi-Fi: type the same words; it's the same tools and context.

### Demo 3: "The human takes the wheel" (interrupt mid-negotiation)
1. Start a haggle as in Demo 1.
2. Halfway through, type or say *"don't go above 360"* or *"ask for the tie included."* This sends `POST /negotiations/{id}/human`, which appears as a **rule chip** in the theatre.
3. The next offers respect the new cap. The engine clamps them, so the number comes from code, not the LLM.
4. Point: *"The AI negotiates, but the human sets the rules, and the AI can never spend money."* Then show that nothing is paid until Approve.

### Demo 4: "Shop owner's view: Tendai works for me"
1. Log in on `/owner` as Harare Tailoring (PIN 1234).
2. **Agent studio:** change the persona (firm → friendly) and set a product's floor price.
   - The floor is visible only to the owner, never to customers or the LLM. Untested in the UI; the backend `PUT /owner/agent` and `/owner/products/{id}` work.
3. Run Demo 1's haggle again: friendlier Tendai concedes faster (the e-value changes from 0.4 to 1.0).
4. **Tendai's fuel** gauge: tap **Refuel** (AIT → Caimex credit for the shop's own agent key). Show the ledger entry.
5. Earnings: 335 AIT from the suit.

### Demo 5: "Tokens become AI" (Caimex exchange, mock mode)
1. `/wallet` → the ledger table and **Verify**.
2. `/exchange`: pick a Caimex Builder plan → quote (spread 5%) → an **approval card** → approve.
   - The status steps through `exchange.status` events: quoted → approval → processing → completed.
   - Frontend actions are 🟡 unfinished; use `<api>/console` "Exchange" if the page misbehaves.
3. `/welcome`: onboard a new phone number → welcome 1,000 AIT → **MockPay top-up** (completes after 3 s).
4. Point: *"Closed loop: shop earnings and customer tokens exit into real Caimex AI value, under daily caps, with treasury checks."*

### Bonus Demo 6: "Chaos rehearsal" (resilience)
- `POST /admin/demo/chaos` (e.g. `provisioning.purchase:402`) makes the next Caimex call fail. The exchange shows a clean failure and the tokens are refunded through the ledger, which still verifies.
- Good for the "what if Caimex is down?" judge question.

### Demo tips
- Rehearse with `/admin/demo/reset` between runs.
- Keep `<api>/console` open in a hidden tab as the **backup stage**. It covers every feature in one page.
- Wi-Fi: Gemini Live needs a WebSocket to Google. Hotspot from a phone if the venue blocks it.
- Keep `prototype/` working; it's the last-resort backup.

---

## 8. Where the code is
- **Backend:** `backend/app/`
  - `agents/` (concierge, prompts, handlers = tools), `negotiation/` (engine, director)
  - `voice/` (Gemini Live token, tool bridge, TTS/STT)
  - `money/` (ledger, escrow, approvals, orders, owner, exchange, fuel, outbox, treasury)
  - `ws/hub.py` (events), `console.py` (test UI)
  - Per-area notes: `backend/NOTES-*.md`. Ownership: `backend/OWNERS.md`.
- **Frontend:** `frontend/src/`
  - `realtime/` (session, ws, events, store, agentApi)
  - `voice/` (gemini-live, controller, tts-player)
  - `commerce/real/adapter.ts` (real API for the shopping screens)
  - `components/{agent,commerce,owner,catalogue}`, `visuals/` (orb, theatre, ghost, live)
  - `app/{agent,search,stage,pair,login,orders,owner,wallet,exchange,welcome}`
- **Contracts:** `agentcom/contracts/{api,events,data,env}.md`. Decisions: `agentcom/DECISIONS.md` (D-024 Render, D-025 Gemini Live, D-026 new ui.actions).
- **Plans:** `docs/PLAN.md` (product), `docs/PLAN-INFRA.md`, `docs/PLAN-PRODUCT.md`.

## 9. Next steps, in priority order
1. The human adds the Render secrets (B1). Wake the API, then open the web.
2. Fix B2 (approval card + reload), B3 (negotiation in chat), B4 (markdown), B5 (pair button).
3. Test Gemini Live in the real UI on a real phone (Demo 2). Write Tier B STT.
4. Finish the `/exchange` and `/welcome` real actions (Demo 5).
5. Fix B8 hydration and B10 build-time API dependency. Wire Postgres (B9).
6. Rehearse Demos 1 → 5 with `/admin/demo/reset` between runs.
