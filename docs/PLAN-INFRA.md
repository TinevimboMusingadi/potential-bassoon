# MusikaAI: Infra plan (Lane I · the Infra agent)

> **Owner:** Lane I, the teammate's Claude session. **Pairs with:** [PLAN-PRODUCT.md](PLAN-PRODUCT.md) (Lane P, which owns the UI and the demo data).
> **Master overview:** [PLAN.md](PLAN.md): read §5 (agents), §6 (voice), §7 (sync), §10 (AI providers) and §11 (Token Exchange) in full.
> **Shared interfaces you must implement exactly:** [`agentcom/contracts/`](../agentcom/contracts/).

---

## 1. What Lane I owns

| Area | Folder | Summary |
|---|---|---|
| **API server** | `backend/app/` | FastAPI: REST + SSE + WebSocket, matching `contracts/api.md` and `contracts/events.md` |
| **Database** | `backend/app/db/` | SQLAlchemy 2 + Alembic; SQLite locally, Postgres (+pgvector) on Render |
| **Seed loader** | `backend/app/db/seed.py` | Loads `data/shops/**` (made by Lane P) into the DB, then embeds the products |
| **Agent orchestration** | `backend/app/agents/` | **Customer agent** (tool loop), **sales agents** (one persona per shop), **negotiation engine**, memory |
| **AI clients** | `backend/app/services/` | Caimex (chat, tools, embeddings, TTS, STT, images), Caimex management (provisioning), Gemini Live tokens |
| **Money** | `backend/app/{wallet,exchange,payments}/` | Wallet, escrow, hash-chained ledger, Token Exchange state machine, MockPay/Paynow, outbox worker |
| **Realtime** | `backend/app/ws/` | Rooms per user, events table, replay `since=`, presence |
| **Deployment** | `render.yaml`, `backend/Dockerfile`, `docker-compose.yml` | Render web service + Render Postgres; local one-command run |
| **Storage** | `backend/app/storage/` | BlobStore interface (local disk / S3-compatible) for **user uploads and voice clips only**. Demo shop images are served by Vercel from `frontend/public/shops/` (see PLAN-PRODUCT §5.3) |

Lane I does **not** build UI.

- The one exception is a plain-HTML `/admin/treasury` page (optional).
- If the API needs a UI change, send Lane P a message in `agentcom/inbox/`.

---

## 2. Service architecture

```
FastAPI (uvicorn, async, single service on Render)
├── api/            auth · onboard · shops · products · agent · negotiations · approvals · wallet · ledger · bookings · payments · exchange · health
├── ws/hub.py       room registry; publish(event) → persist to `events` → fan-out; replay since=
├── agents/
│   ├── customer_agent.py    Caimex tool loop (stream) → emits message.delta / ui.action / search.results
│   ├── sales_agent.py       builds the persona from the shop row; writes lines; never sees floor_price
│   ├── negotiation.py       state machine + strategies (code sets prices) → negotiation.move events
│   ├── tools.py             tool schemas + handlers (search_catalog, open_shop, open_product, compare,
│   │                        start_negotiation, check_wallet, request_approval, book_call, exchange_quote, remember)
│   └── prompts.py           system prompts (voice mode: ≤25 words per turn)
├── memory/         profile facts + episodic (embeddings), retrieval per turn
├── services/
│   ├── caimex.py            AsyncOpenAI(base_url=CAIMEX_BASE_URL): chat/stream/tools/embeddings/tts/stt
│   ├── caimex_mgmt.py       provisioning API (CAIMEX_MGMT_KEY), used only by exchange/ and onboard
│   └── gemini_live.py       ephemeral tokens for the browser (google-genai)
├── wallet/         wallets, escrow, ledger (sha256 hash chain), verify
├── exchange/       quotes, orders state machine, treasury guard
├── payments/       PaymentProvider: MockPay | Paynow (EcoCash); webhook verify
├── worker/         outbox runner (asyncio background task in the same process)
├── storage/        BlobStore: LocalDisk | S3
└── db/             models, session, alembic, seed
```

**Key design rules:**
1. **Contract-exact.** Every response and event validates against Pydantic models generated from `contracts/`. If you need a change, send a `contract-change` inbox message first.
2. **Every state change → `publish(event)`.** It is persisted, then broadcast. The UI renders only from events, which keeps the phone and the stage in sync.
3. **Prices come from code; the LLM writes only words.** `floor_price` never leaves the server and never enters a prompt.
4. **Money moves only through state machines plus human approval.** No tool lets an LLM release escrow or buy a plan.
5. **Provider resilience:** use `MODEL_AGENT` with `fallback_models`, and never `caimex/auto` with tools (D-004). Every Caimex call has a timeout: 15 s for chat, 10 s for TTS.
6. **Gemini 3 tool calls:** append the assistant message unchanged so that `extra_content.thought_signature` survives.

---

## 3. Agent orchestration (the heart of Lane I)

### 3.1 Customer agent ("your concierge")
- **Model:** `glm-5.3-flash` (fallback `deepseek-v4-flash`), `stream:true`, with tools.
- **System prompt:** a MusikaAI concierge loyal to the user and protective of their budget. Its context:
  - the user's profile facts and top-5 memories
  - the wallet balance
  - the current page
  - the net mode
  In voice mode its turns are ≤ 25 words.
- **Loop:**
  1. Stream text deltas to the SSE response and as WS `message.delta` events.
  2. On a tool call, run the handler and emit its `ui.action` (ghost cursor) **before** the result, so the UI moves while the agent "thinks".
  3. Feed the result back to the model.
  4. Stop after at most 6 tool hops.
- **Tool → `ui.action` mapping** (see PLAN §5.1): `open_shop` → `navigate /shop/{slug}`; `open_product` → `scroll_to product-{id}` + `click` + `navigate`; `search_catalog` → `search.results` + `highlight`.

### 3.2 Sales agents (one per shop)
- The persona comes from `shops.agent_*` columns: name, title, persona, style (`firm|friendly|flexible`), greeting, catchphrases, voice_id.
- They answer product questions (with RAG over the shop's catalogue) and **voice** the negotiation moves that the engine decides.

### 3.3 Negotiation engine (live, turn by turn, until settled)
- **States:** `OPEN → ASK → (OFFER ↔ COUNTER)* → ACCEPT | WALK | ASK_HUMAN`. At most 6 rounds.
- **Buyer strategy:** open at 60% of list (capped by budget), then concede by a curve toward `max_budget`. Use **Boulware** pacing (concede late) for `careful` users and linear otherwise.
- **Seller strategy:** start at list and concede toward `floor_price`, at a rate set by `style`:
  - firm = small steps
  - friendly = medium
  - flexible = big
  - plus ±5 AIT of jitter
- **Settle** when the gap ≤ 5% of list, or when the seller's offer ≤ the buyer's limit.
- **Human interrupt:** `POST /negotiations/{id}/human` is parsed by one small LLM call into `{max_budget?, extras?[], walk?}`. The engine updates its constraints and continues, and emits `negotiation.human`.
- **Pacing for voice:** the engine emits one move, then **waits** before the next. It waits for the client's `tts.done` ack (via WS) or a timeout of `len(text) × 60 ms`, so the voices never overlap.
- **Lines:** one short streamed call per move with persona + move + amount, ≤ 20 words, and the amount spelled out exactly. If the LLM fails, use a template line.
- **On ACCEPT:**
  1. `escrow.locked`
  2. `approval.requested`
  3. On approve, **create an order** (escrow stays locked), then `order.updated(placed)` and `booking.created` (a fitting/viewing call).
  4. **Escrow releases only on a valid handover QR scan** (`POST /orders/{id}/handover`), which emits `escrow.released` and `order.updated(handed_over)`, and writes a memory episode.
  5. Auto-refund on timeout. See PLAN §11b.

### 3.4 Memory
- After each conversation, one extraction call writes profile facts (size, colours, budget style) as upserts.
- Each deal is stored as an episode.
- Retrieval: all profile facts + the top 5 episodes by embedding similarity (`text-embedding-3-small`), added to the system prompt.

---

## 4. Data, deployment, local run

- **DB tables:** PLAN §4 + §11 (users, devices, wallets, shops, products, conversations, messages, negotiations, negotiation_moves, escrows, ledger, bookings, memories, events, caimex_accounts, invoices, exchange_orders, outbox, treasury).
- **Seed:** run `python -m app.db.seed` on every deploy (idempotent).
  - It reads `data/shops/index.json` and each `shop.json` / `products.json`.
  - It sets image URLs to `/shops/{slug}/{file}`.
  - It computes the product embeddings.
- **Local:** `docker compose up`, or `uvicorn app.main:app --reload` with `DATABASE_URL=sqlite:///./local.db`.
- **Render:**
  - One **web service** (Docker, `uvicorn --workers 1`; WebSockets work on Render web services).
  - One **Render Postgres** with the `vector` extension.
  - Health check at `/health`.
  - Env vars from `contracts/env.md`.
  - A **paid starter instance**, or a ping before the demo, to avoid the cold start.
- **CORS:** `http://localhost:3000` and the Vercel domain(s).
- **Observability:** structured logs that include `caimex_routing.served_model`, latency per Caimex call, and the negotiation id.

---

## 5. Lane I tasks (mirror of `agentcom/BOARD.md`)

| ID | Task | Depends on |
|---|---|---|
| I01 | Scaffold: FastAPI, config (pydantic-settings), `/health`, Dockerfile, render.yaml, docker-compose; **deploy to Render on day one** | — |
| I02 | DB models + Alembic + seed loader for `data/shops/` (use a 1-shop stub until Lane P's P02 lands) | I01 |
| I03 | Caimex client (chat/stream/tools/embeddings/tts) + a smoke-test script | I01 |
| I04 | Catalogue API: `/shops`, `/shops/{slug}`, `/products/{id}`, `/products/search` (embeddings + filters) | I02, I03 |
| I05 | WS hub: rooms, `events` table, `publish()`, replay `since=`, presence, `tts.done` ack | I01 |
| I06 | Customer agent tool loop + `/agent/turn` SSE + `ui.action` emission | I03, I04, I05 |
| I07 | Negotiation engine + sales-agent lines + `/negotiations` + `/negotiations/{id}/human` | I05, I06 |
| I08 | Wallet, escrow, ledger hash chain, `/approvals`, `/wallet`, `/ledger`, `/ledger/verify` | I05 |
| I09 | `/agent/tts` (voice per shop) + `/agent/live-token` (Gemini Live ephemeral token) | I03 |
| I10 | Auth (phone + PIN, JWT), `/auth/pair` QR codes | I02 |
| I11 | Bookings + `.ics` | I08 |
| I12 | Memory (facts + episodes) | I06 |
| I13 | Exchange (mock mode): plans, quote, orders state machine, outbox worker, treasury guard | I08 |
| I14 | Onboarding `/onboard` (mock provisioning) + MockPay `/payments/topup` | I13 |
| I15 | Exchange **live** with `CAIMEX_MGMT_KEY` (needs the management key: human task) | I13 |
| I17 | Orders state machine + fulfilment (pickup/delivery, slots, fee) + `order.updated` events | I08 |
| I18 | Handover token (one-time, hashed) + `POST /orders/{id}/handover` → escrow release; auto-refund timeout job | I17 |
| I19 | Owner role + `/owner/*` endpoints (orders, status updates, agent persona/style/floor prices, earnings); owner WS room `shop:{id}` | I10, I17 |
| I20 | **Agent Wallets** (PLAN §11c): mint a restricted Caimex key per agent (management key), encrypted `agent_keys` table, route each agent's calls through its own key, `GET /v1/key` fuel gauge, cost → `AGENT_COMPUTE` ledger, refuel = `PATCH` budget, `402` handling. Mock mode until the management key exists | I03, I08 |
| I21 | Payments via Caimex top-ups (EcoCash/Paynow/Sasai) for org-member shop owners + transfers (idempotent `reference`) | I20 |
| I16 | Integration with Lane P: CORS, end-to-end demo run, latency tuning | all |

**Definition of done:**
- It matches the contracts, and the Pydantic models validate.
- There is a pytest for the negotiation engine maths, the ledger chain and the exchange state machine.
- It works on SQLite locally **and** on Render Postgres.
- No secret is in git.

---

## 6. What Lane P (Product) needs from you, in priority order
1. `/health` deployed on Render, with the URL posted in your journal (so the frontend can point at it).
2. WS hub + exact contract events (I05).
3. `/agent/turn` SSE + `ui.action` (I06).
4. Negotiation moves with `voice_id` + `tts.done` pacing (I07).
5. `/agent/tts` + `/agent/live-token` (I09).
6. Approvals / wallet / ledger (I08).
7. Exchange + onboarding (I13–I14).

## 7. What you need from Lane P
- `data/shops/` + `agentcom/contracts/data.md` (P02). Until it lands, use a stub shop.
- Agreement on any contract change (inbox).
