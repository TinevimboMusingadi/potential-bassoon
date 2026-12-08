# MusikaAI: Infra plan v2 (Lane I · the Infra agent)

> **Owner:** Lane I. **Pairs with:** [PLAN-PRODUCT.md](PLAN-PRODUCT.md) (Lane P: UI, design, voice visuals, demo data).
> **Master overview:** [PLAN.md](PLAN.md). **Shared interfaces:** [`agentcom/contracts/`](../agentcom/contracts/). **Caimex docs (copies):** [`docs/caimex/`](caimex/).
> **Status:** v2, planning. Nothing gets built until the humans say **go**.
> **v2 changes v1 by adding:** a proper money architecture (the **Musika Money Rail**), the **closed-loop demo** where shops' sales fund their own agents, one **Caimex Gateway** with mock/live per capability, the negotiation maths in full, server-side voice pacing with audio prefetch, and the tasks reordered into milestones.

---

## 0. The one-line pitch for the infra

**MusikaAI is a Caimex organization that runs a marketplace.**
- Real money (EcoCash, card) lands in our Caimex org wallet.
- We issue **AIT** against it, 1 AIT = US$0.01, fully backed and kept in a hash-chained double-entry ledger.
- Agents trade in AIT, and each agent runs on its **own Caimex key with a budget** (its "fuel").
- AIT exits back into Caimex as **real AI**: a Builder plan for a phone customer, credit in a shop owner's Caimex balance, or more fuel for an agent.

> **"The suit Tendai sold today paid for Tendai's brain tomorrow."** Every token in the demo is real, metered and auditable on the sponsor's own platform.

---

## 1. Verified facts (probed live on 2026-12-08 with the team's key)

| Check | Result | What it means |
|---|---|---|
| `GET /v1/key` | 200 · `paid_by: organization` · org "Tinevimbo Musingadi's Organization" · no key budget · `can_spend: true` | The org already exists and pays. Tinevimbo is (very likely) its owner, so she can mint management keys |
| `GET /api/v1/provisioning/plans`, `/api/v1/keys`, `/api/v1/organization/balance` | 403 `Valid management key required` | Everything in the Money Rail needs **management keys** (human task S02). We build mock-first |
| `GET /v1/models` | 62 models, including `glm-5.3-flash`, `deepseek-v4-flash`, `gpt-4o-mini-tts`, `gemini-3.8-flash-tts`, `gpt-4o-mini-transcribe`, `text-embedding-3-small`, `gpt-realtime-mini` | Everything the agents need is on one gateway |
| Caimex realtime (docs) | `wss://api.caimex.ai/v1/live/simple?provider=gemini\|openai` with a one-time browser **ticket** from `POST /v1/live/ticket` | **Tier A live voice can run on Caimex.** The direct `GEMINI_API_KEY` becomes a fallback only (proposed D-017) |
| Caimex audio (docs) | dubbing into `Shona` / `Ndebele` | Stretch goal: Tendai greets in real Shona |

---

## 2. Architecture

```
                       ┌──────────────────── Vercel (Lane P) ────────────────────┐
   phone /agent ───────┤ Next.js · event store (Zustand) · Orb · Theatre · Ghost  ├─── /stage (projector)
   owner /owner ───────┤                                                          ├─── /pair QR
                       └──────────┬─────────────── REST + SSE + WS ───────────────┘
                                  │
┌─────────────────────────── Render web service (FastAPI, 1 worker, asyncio) ─────────────────────────┐
│                                                                                                     │
│  api/  (routers, Pydantic contract models)        ws/hub  (rooms · replay since= · presence · acks)  │
│     │                                                ▲                                              │
│     ▼                                                │ publish(event)  = persist → fan-out          │
│  ┌──────────── Agent Runtime ────────────┐   ┌──────┴────── Event Store (events table) ─────┐       │
│  │ Concierge (customer agent tool loop)  │   └──────────────────────────────────────────────┘       │
│  │ Sales agents (persona per shop)       │                                                         │
│  │ Negotiation Engine (pure maths)       │──▶ Director (voice pacing · tts.done · audio prefetch)  │
│  │ Memory (facts + episodes)             │                                                         │
│  └───────────────┬───────────────────────┘                                                         │
│                  │ every LLM/TTS/embed call, with the calling agent's own key                      │
│  ┌───────────────▼──────────────── Caimex Gateway (the only module that talks to Caimex) ─────────┐ │
│  │ llm · tts · stt · embed · live-ticket │ keys (mgmt) │ provisioning (mgmt) │ payments (mgmt)    │ │
│  │ each capability: Mock ⇄ Live, chosen by env · cost capture · timeouts · fallbacks · audit log │ │
│  └───────────────▲──────────────────────────────────────────────────────────────────────────────┘ │
│                  │ outbox (idempotent references, retries, backoff)                                │
│  ┌───────────────┴──────────── Musika Money Rail ─────────────────────────────────────────────┐   │
│  │ Ledger (double-entry + sha256 chain) · Escrow · Orders/Handover · Exchange · Fuel · Treasury │   │
│  └──────────────────────────────────────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────┬──────────────────────────────────────────────────────────────┘
                                       │
                          Render Postgres (+pgvector)  ·  SQLite locally
                                       │
                     ┌─────────────────┴──────────────────┐
                     │ api.caimex.ai  (the sponsor)        │
                     │  /v1/*  models · /v1/key · live     │
                     │  /api/v1/keys        (mgmt key A)   │
                     │  /api/v1/provisioning (mgmt key B)  │
                     │  /api/v1/organization (mgmt key C)  │
                     └─────────────────────────────────────┘
```

**Five rules hold everything together:**
1. **Event-sourced UI.** Every state change goes through `publish(event)`: write to `events`, then fan out. Phone, stage and owner dashboard render only from events, so they can't disagree. A reconnect replays `since=`.
2. **Code decides money and prices; LLMs only write words.** No agent tool can move money. The engine sets every amount, and the LLM line is checked to contain the exact amount (otherwise a template line is used).
3. **One door to Caimex.** Only `services/caimex/` holds keys and URLs. Each capability has a `Mock` and a `Live` class behind one interface, switched by env, so the demo can go live one capability at a time.
4. **Every external money call is an outbox job with an idempotent `reference`.** Caimex dedupes on it (purchases, transfers), so a retry never double-charges.
5. **`floor_price` is unrepresentable outside the engine.** Public Pydantic models have no such field, prompt builders accept only public models, and a test scans every response and event for floor values.

---

## 3. The Musika Money Rail 💱 (the part that wins)

### 3.1 Accounts (double-entry, integer AIT)
Every ledger row is one transfer `debit_account → credit_account` with an amount. **The sum of all balances is always zero**, which is a one-line verify on stage, alongside the hash chain.

| Account | Meaning |
|---|---|
| `user:{id}:wallet` / `user:{id}:held` | A customer's spendable and escrowed AIT |
| `shop:{id}:wallet` | A shop's earnings |
| `platform:revenue` | 3% commission + 5% exchange spread |
| `platform:promo` | Welcome grants (a marketing expense, capped) |
| `treasury:backing` | The negative of all AIT in circulation (AIT is issued against it) |
| `burn:caimex` | AIT that left as real Caimex value (plans, transfers, fuel) |

**Row:** `{n, ts, type, debit, credit, amount, memo, ref, caimex_ref?, prev_hash, hash}` where `hash = sha256(prev_hash ‖ canonical_json(row))`.
**Types:** `MINT` (pay-in), `PROMO`, `ESCROW_LOCK`, `ESCROW_RELEASE`, `ESCROW_REFUND`, `COMMISSION`, `EXCHANGE_HOLD`, `EXCHANGE_BURN`, `EXCHANGE_REFUND`, `FUEL_BURN`, `CASHOUT_BURN`.

### 3.2 The four rails

**Rail 1: Pay-in (money → AIT)**
| Mode | How |
|---|---|
| `PAYMENTS_PROVIDER=mock` (default) | "Approve on your phone" sheet, paid after 3 s |
| `PAYMENTS_PROVIDER=caimex` (for org members, e.g. shop owners) | `POST /api/v1/organization/top-ups {for_user_id, amount, method:"ecocash", phone_number}`, then poll `GET …/top-ups/{ref}` until `completed` (for EcoCash, polling is what completes it) |

- On `completed`: `MINT treasury:backing → user:wallet` with `ref = top-up reference`, then `payment.paid` and `wallet.updated`.
- Phone-only customers can't use the Caimex route (it needs org membership by email), so they stay on mock for the demo, with Paynow direct as the post-hackathon path.

**Rail 2: Trade (AIT ↔ AIT)**
1. Negotiation settles → `ESCROW_LOCK user:wallet → user:held`.
2. The human approves → an order is created; the escrow stays locked (D-013).
3. The handover QR is scanned → `ESCROW_RELEASE user:held → shop:wallet` (97%) + `COMMISSION user:held → platform:revenue` (3%).
4. Cancel or timeout → `ESCROW_REFUND`.

**Rail 3: Cash-out to AI (AIT → real Caimex value).** One state machine, three destinations:
```
QUOTED ─approve─▶ HELD (AIT locked) ─outbox─▶ EXECUTING ─2xx─▶ COMPLETED (AIT burned)
                                                  └─402/409/422/timeout×N─▶ FAILED ─▶ REFUNDED
```
| Destination | Who | Caimex call (with an idempotent `reference = exchange_order.id`) |
|---|---|---|
| **Builder plan** | phone customer | `POST /api/v1/provisioning/users {phone}` (once) → `POST …/users/{id}/purchases {plan, reference}` |
| **Caimex credit** | shop owner (org member) | `POST /api/v1/organization/members/{user_id}/transfers {amount, reference}`: real USD in their own Caimex balance |
| **Agent fuel** | shop owner or customer | `PATCH /api/v1/keys/{key_id} {budget_limit: old + usd}` |

- **Quote:** `usd = ait × AIT_USD × (1 − spread)` for credit and fuel, and `ait = ceil(price_usd / AIT_USD × (1 + spread))` for plans. Spread 5% to `platform:revenue`. Valid for 10 minutes.

**Rail 4: Fuel (agent compute metering)**
- Each agent key has `budget_limit` (Caimex enforces it: `402 API key budget exhausted`).
- After every call, the Gateway reads the cost (`x-caimex-cost-usd`, or `usage.cost` in the last stream chunk) and adds it to `agent_keys.spent_usd`.
- At most every 5 s it emits `agent.fuel {remaining_usd, can_spend}`, reconciled against `GET /v1/key` (free, 60/min).
- Fuel is tracked in USD, not AIT, so no fractional tokens. AIT only moves when someone refuels (Rail 3).

### 3.3 The closed loop (the demo story)
```
 EcoCash ──▶ org wallet ──▶ AIT ──haggle──▶ escrow ──QR──▶ shop AIT ──cash-out──▶ Tendai's fuel / owner's Caimex balance
   (real)       (real)       (backed)                      (minus 3%)              (real, visible in caimex.ai)
```
**On stage:**
1. Tendai's fuel gauge reads **$1.84** (from `GET /v1/key` on his own key).
2. The haggle runs, and the gauge ticks down to **$1.83**: that haggle had a real cost.
3. The handover QR is scanned, and Harare Tailoring receives 310 AIT.
4. The owner taps **"Refuel Tendai · 200 AIT"**. The gauge jumps to **$3.73** ($1.83 + 200 AIT × $0.01 × 0.95), and the ledger shows `FUEL_BURN`.
5. The customer says "exchange my savings": a Starter plan is bought, and their phone buzzes with the real Caimex SMS.

### 3.4 Treasury and safety
- **Backing invariant**, checked on every mint and every exit, and shown on `/admin/treasury`:
  `AIT in circulation × AIT_USD ≤ caimex_org_balance − reserved_usd`
- **Live balance:** in live mode, `caimex_org_balance` comes from `GET /api/v1/organization/balance` (payments key), polled every 60 s and before every exit. In mock mode it's an admin-set number.
- **Below `TREASURY_LOW_WATERMARK_USD`:** exits pause and the UI says "Exchange paused". The customer never sees a raw 402.
- **Promo AIT:** capped by `PROMO_BUDGET_AIT` and counted in the invariant like any other AIT.
- **Limits per user per day:** 2 exits and $20, plus a global daily cap.
- **Keys:**
  - Three management keys (A: keys · B: provisioning · C: payments), each read by exactly one Gateway module.
  - Agent keys are Fernet-encrypted at rest (`KEY_ENCRYPTION_SECRET`) and never reach the browser.
  - Every management call is written to the `caimex_audit` table (method, path, status, reference, latency).
- **No agent tool can execute an exit.** The concierge can only call `exchange_quote`. A human tap or the voice word "approve" goes to `POST /approvals/exchange/{id}`, and only that endpoint moves a quote to HELD.

---

## 4. The Caimex Gateway (`backend/app/services/caimex/`)

| Module | Auth | Mock behaviour | Env switch |
|---|---|---|---|
| `llm.py`: chat, stream, tools, embeddings, TTS, STT | the agent's own key (or `CAIMEX_API_KEY` in mock-keys mode) | none: always live (it's cheap) | `MODEL_*` |
| `live.py`: `POST /v1/live/ticket` | `CAIMEX_API_KEY` | — | `VOICE_LIVE_PROVIDER=caimex\|gemini` |
| `keys.py`: create/patch/delete/list keys, `GET /v1/key` | mgmt key A | an in-memory key table with budgets; `/v1/key` computed from captured costs | `AGENT_KEYS_MODE=mock\|live` |
| `provisioning.py`: plans, users, purchases, credentials, lookup | mgmt key B | a fixture plan list; simulated 200/402/409/503 | `EXCHANGE_MODE=mock\|live` |
| `payments.py`: lookup, top-ups, transfers, balance | mgmt key C | a "pending → completed after 3 s" top-up; transfers echo `new:false` on a repeated reference | `PAYMENTS_PROVIDER=mock\|caimex` |

**Shared behaviour:**
- **Timeouts:** chat 15 s, first token 4 s, TTS 10 s, management 20 s.
- **Model fallback:** `glm-5.3-flash` → `deepseek-v4-flash` on 5xx or timeout. Never `caimex/auto` with tools (D-004).
- **`429`:** exponential backoff from 1 s (Caimex sends no `Retry-After`).
- **`402` on an agent key:** raise `OutOfFuel`. The agent then says "I'm out of fuel, ask the shop to top me up", and `agent.fuel{can_spend:false}` is emitted.
- **Chaos knob for rehearsal:** `MOCK_FAIL=provisioning.purchase:402` makes the next mock call fail, to prove that refunds work.
- **Gemini 3 tool calls:** append the assistant message unchanged, so `extra_content.thought_signature` survives.

---

## 5. Agent runtime (`backend/app/agents/`)

### 5.1 The Concierge (the customer's agent)
- **Model:** `glm-5.3-flash`, streaming, with tools, on the customer's own agent key.
- **Context:**
  - the profile facts and top-5 episodes
  - the wallet `{balance, held}`
  - the current route
  - `mode` (chat/voice) and `net`
  In voice mode its turns are ≤ 25 words.
- **Loop:**
  1. Stream deltas.
  2. On a tool call, emit `ui.action` first, then run the tool, then emit the result events.
  3. Feed the result back to the model.
  4. Stop after at most 6 hops, with a 25 s wall clock.
- **Tools come in permission tiers**, enforced in the handler, not in the prompt:

| Tier | Tools | Effect |
|---|---|---|
| Read | `search_catalog`, `open_shop`, `open_product`, `compare`, `check_wallet`, `check_fuel`, `exchange_quote`, `recall` | No state change; emits `ui.action` / `search.results` |
| Propose | `start_negotiation(product_id, max_budget, extras[])`, `request_approval`, `book_call`, `remember(fact)` | Creates intents. `max_budget` is clamped to the wallet balance |
| Never | release escrow, buy a plan, transfer, refuel | Not exposed. Only `/approvals` (a human) can trigger these |

- **Tool → `ui.action` mapping:**
  - `open_shop` → `navigate /shop/{slug}`
  - `open_product` → `scroll_to product-{id}`, then `click`, then `navigate`
  - `search_catalog` → `search.results` + `highlight` on each card it "reads"

### 5.2 Sales agents (one per shop)
- **Persona** comes from the shop row: name, title, persona, style, greeting, catchphrases, voice_id.
- They answer product questions with RAG over their own catalogue, using only public fields.
- They **voice** the engine's moves. They never choose a number.
- **Each one runs on its own Caimex key** (`musika:shop:{slug}:sales`), so its fuel is real.

### 5.3 Negotiation Engine (`negotiation/engine.py`: pure, deterministic given a seed)

**Inputs:**
- `L` = list price
- `F` = floor price (server only)
- `B` = the buyer's max budget
- `T` = 6 rounds
- the seller's `style`, the buyer's `pacing`, and `extras[]`

**Concession curve (time-dependent, Faratin-style):** `c(t) = (t/T)^(1/e)`

| Side | Price at round t | Starting point |
|---|---|---|
| Buyer | `b_t = b_0 + (B − b_0) · c_b(t)` | `b_0 = min(round5(0.6·L), B)` |
| Seller | `s_t = L − (L − F) · c_s(t)` | starts at `L` |

| e | Behaviour | Used for |
|---|---|---|
| 0.4 | Boulware (concedes late) | buyer when `pacing=careful`; seller `firm` |
| 1.0 | linear | buyer default; seller `friendly` |
| 2.5 | conceder (concedes early) | seller `flexible` |

- **Round 5:** add ±5 AIT of jitter, and enforce monotone moves (buyer offers never go down, seller asks never go up).

**Termination, checked after each move:**
| Condition | Result |
|---|---|
| `s_t ≤ b_t` | ACCEPT at `s_t` |
| `s_t − b_t ≤ 0.05·L` | ACCEPT at `round5((s_t+b_t)/2)`, clamped to `[F, B]` |
| `t = T` and `s_T > B` | ASK_HUMAN (raise the budget?). With no answer in 10 s, WALK |

**Extras** ("throw in a tie"): each extra has `cost_ait` in the catalogue. The seller grants it only if `price − F ≥ cost_ait`. Otherwise it counters "tie for +20".

**Human interrupt:** `POST /negotiations/{id}/human {instruction}` → one small LLM call in JSON mode → `{max_budget?, extras?[], walk?}`. The engine updates `B` and `extras`, recomputes the remaining curve from the current round, and emits `negotiation.human`.

**Property tests** (Hypothesis, run on thousands of random `L, F, B, style, seed`):
- the final price is ≥ F and ≤ B
- moves are monotone
- the negotiation always ends in ≤ T + 1 moves
- `floor_price` never appears in any emitted event

### 5.4 The Director (voice pacing that feels live)
- **One asyncio task per negotiation.** Each move is a pipeline:
  1. The engine computes the move instantly.
  2. The sales or buyer LLM writes the line (≤ 20 words, the amount spelled out, then validated).
  3. **The Director pre-synthesises the TTS server-side** and caches it at `/agent/audio/{move_id}.mp3`.
  4. It emits `negotiation.move` **with `audio_url`** (a proposed contract addition).
  5. It waits for the stage's `tts.done(seq)` or a timeout of `clamp(len(text)·60 ms, 1.5 s, 8 s)`.
- **Pipelining:** while move *n* is being spoken, moves *n+1*'s line and audio are already being generated. Haggling then sounds back-to-back with no LLM pause.
- **LLM failure:** use a template line in the persona's voice ("Eish, {amount} tokens, final offer!").

### 5.5 Memory
- **Facts:** an upserted key → value per user (`size: 40R`, `colours: navy`, `budget_style: careful`), extracted after each conversation with one JSON call.
- **Episodes:** one row per deal or conversation, embedded with `text-embedding-3-small`.
  - On Postgres: pgvector.
  - On SQLite: cosine similarity in numpy (the data is tiny).
- **Retrieval** per turn: all facts + the top 5 episodes.

---

## 6. Realtime (`backend/app/ws/`)
- **Rooms:**
  - `user:{id}`: the phone and the paired stage
  - `shop:{id}`: the owner dashboard
  - `admin`
- **Events table:** `id` (global bigserial), `room`, `type`, `data`, `ts`. A client reconnects with `since=<last id>`, and the server replays from the DB, then streams.
- **Hub:** in memory, since there's one Render worker. Redis pub/sub is the scale-out path (not needed for the demo).
- **Client → server:** `hello`, `ping`, `tts.done`, `net.mode`. Presence is derived from the open sockets.
- **WS fallback:** `GET /events?room=&since=` for long-polling on hostile venue networks.

---

## 7. Data model (SQLAlchemy 2 + Alembic)
```
users(id, phone, name, pin_hash, caimex_user_id?, caimex_status, caimex_email?, role: customer|owner|admin)
devices(id, user_id, label, paired_at)
shops(id, slug, name, …, agent_* persona columns, owner_user_id, delivery_fee_ait)
products(id, shop_id, title, …, list_price, floor_price, extras_json, stock, embedding)
conversations, messages(role, agent_id, text, mode)
negotiations(id, user_id, product_id, max_budget, status, final_price, seed)   negotiation_moves(seq, actor, move, amount, text, audio_url)
ledger(n, ts, type, debit, credit, amount, memo, ref, caimex_ref, prev_hash, hash)        -- the source of truth for balances
balances(account, amount)                                                              -- a cache, rebuildable from ledger
escrows(id, negotiation_id, amount, status)     orders(id, …, status, handover_hash, code6_hash, expires_at)   order_events(...)
bookings(id, ref, shop_id, starts_at, kind)
memories(user_id, kind: fact|episode, key, value, embedding)
agent_keys(agent_type, agent_ref, caimex_key_id, key_ciphertext, budget_usd, spent_usd, last_checked_at)
exchange_orders(id, kind: plan|credit|fuel, user_id|shop_id, ait, usd, plan_slug?, status, caimex_ref, error)
invoices(id, provider, provider_ref, usd, ait, status)
outbox(id, kind, payload, reference, status, attempts, next_run_at, last_error)
caimex_audit(id, ts, module, method, path, status, reference, latency_ms)
treasury(id, caimex_balance_usd, reserved_usd, checked_at)   events(id, room, type, data, ts)
```

---

## 8. Deploy and local run
- **Render:**
  - One **web service** (Docker, `uvicorn --workers 1`, health check at `/health`) on the **paid Starter** plan, so there's no cold start on stage.
  - One **Render Postgres** with `CREATE EXTENSION vector`.
  - `render.yaml` blueprint in the repo.
  - Seeding (`python -m app.db.seed`) runs on every deploy and is idempotent.
- **Local:** `docker compose up` (api + postgres), or `uvicorn app.main:app --reload` with SQLite.
- **CORS:** `localhost:3000` + the Vercel domains.
- **Observability:** JSON logs with `request_id`, `agent`, `model_served`, `latency_ms`, `cost_usd` and `negotiation_id`. `/admin/metrics` shows the p50/p95 of LLM first token and the cost per negotiation (for the unit-economics slide).
- **Demo controls (admin only):**
  - `POST /admin/demo/reset`: restore wallets, fuel and orders to the rehearsal state in one tap.
  - `POST /admin/demo/chaos`: arm a mock failure for the next call.

---

## 9. Milestones and tasks (the critical path comes first)

**M0 · Foundation**
| ID | Task | Notes |
|---|---|---|
| I01 | Scaffold: FastAPI, settings, `/health`, Dockerfile, `render.yaml`, compose; **deploy to Render on day one** and post the URL | |
| I22 | **Caimex Gateway** skeleton: `llm` live; `keys` / `provisioning` / `payments` mocks + chaos knob + audit | new |
| I03 | Smoke script: chat + tools + stream + TTS + embed + `/v1/key` + cost capture | |
| I02 | DB models + Alembic + seed loader (one-shop stub until P02 lands) | |

**M1 · Demo spine** (must work)
| ID | Task |
|---|---|
| I05 | WS hub, events table, replay, presence, `tts.done` |
| I04 | Catalogue API + search (embeddings + filters) |
| I10 | Auth (phone + PIN, JWT), `/auth/pair` |
| I06 | Concierge tool loop + `/agent/turn` SSE + `ui.action` |
| I07 | Negotiation engine + Director + sales-agent lines + `/negotiations*` (property tests) |
| I08 | Ledger (double-entry + chain), wallet, escrow, `/approvals`, `/ledger/verify` |

**M2 · Orders and voice**
| ID | Task |
|---|---|
| I17 | Orders + fulfilment |
| I18 | Handover token → escrow release + commission; auto-refund job |
| I19 | Owner role, `/owner/*`, `shop:{id}` room |
| I09 | `/agent/tts`, server TTS cache for moves, `/agent/live-token` (Caimex ticket, Gemini fallback) |

**M3 · Money Rail (mock)**
| ID | Task | Notes |
|---|---|---|
| I20 | Agent Wallets: per-agent keys (mock), fuel metering, `agent.fuel`, refuel | |
| I13 | Exit state machine (plan · credit · fuel) + outbox + quotes | |
| I23 | **Treasury:** invariant, watermark, limits, `/admin/treasury` | new |
| I14 | Onboarding `/onboard` (mock provisioning) + MockPay top-up | |
| I12 | Memory | |
| I11 | Bookings + `.ics` | |

**M4 · Go live, one capability at a time** (each needs S02)
| ID | Task | Notes |
|---|---|---|
| I20L | `AGENT_KEYS_MODE=live`: mint the 5 sales-agent keys + 1 concierge key | the gauge is real |
| I21 | `PAYMENTS_PROVIDER=caimex`: EcoCash top-up for owners, **shop cash-out by transfer** | |
| I15 | `EXCHANGE_MODE=live`: one real Builder plan purchase with a fresh phone number | |
| I24 | `/admin/demo/reset` + rehearsal script | new |
| I16 | Integration with Lane P, latency tuning, three end-to-end rehearsals | |

**Cut-line:** if behind, M4 ships only I20L, because the live fuel gauge is the cheapest real moment. Exits stay in mock with the identical UI. Never cut M1.

**Definition of done:**
- The contract models validate.
- pytest covers the engine (property tests), the ledger (chain + zero-sum), the exit state machine (every Caimex error → refund) and the floor-price leak scan.
- It runs on SQLite and on Render Postgres.
- No secret is in git.

---

## 10. Proposed contract changes and decisions (sent to Lane P only after the humans OK this plan)
| # | Change | Why |
|---|---|---|
| D-017 | Tier A live voice via **Caimex `/v1/live/simple` + ticket**. `/agent/live-token` returns `{provider:"caimex", url, ticket, expires_in}`; Gemini direct is the fallback (`provider:"gemini"`) | One vendor (the sponsor), one key |
| D-018 | `negotiation.move` gains optional `audio_url` (pre-synthesised server-side) | Zero-gap haggling; the stage just plays it |
| D-019 | The ledger is **double-entry**: `/ledger` rows gain `debit, credit`; `/ledger/verify` returns `{ok, entries, zero_sum, broken_at?}` | A stronger audit story on stage |
| D-020 | Exit kinds: `/exchange/quote {kind:"plan"\|"credit"\|"fuel", plan?, ait?, agent_ref?}`; `exchange.status` gains `kind` | Shop cash-out and refuel use the same flow |
| D-021 | Payments: `PAYMENTS_PROVIDER=mock\|caimex\|paynow`; `/payments/topup` returns `{invoice_id, status, checkout_url?}` | Caimex top-ups for members |
| D-022 | Admin: `/admin/treasury`, `/admin/demo/reset`, `/admin/demo/chaos` | Safe rehearsals |
| D-023 | Product gains optional `extras: [{id, label, cost_ait}]` in `products.json` | "Throw in a tie" becomes real logic, not just words |

---

## 11. To verify once the management keys exist (spike before building M4)
- **V1:** Can a **workspace-owned** key (`owner:"workspace"`) be minted with a budget, and does `GET /v1/key` on it return `limit_remaining`?
- **V2:** Does a **transfer** land while the org's `member_billing_mode` stays "shared balance"? The docs say members' own balances are only used in `personal` mode. That matters only if owners spend it *inside our org*; on their own Caimex account it's fine.
- **V3:** Do workspace-owned agent keys keep billing the org wallet if we switch to `personal` billing mode?
- **V4:** Which Builder plans exist and at what `price_usd` (sets the exchange AIT price)?
- **V5:** Is `x-caimex-cost-usd` present on TTS and embeddings responses, or only on chat?
- **V6:** `/v1/live/simple?provider=gemini`: latency and voices vs Gemini direct.

---

## 12. Human to-dos (S02, owner of the Caimex org: Tinevimbo)
1. **Confirm you are the owner/admin of "Tinevimbo Musingadi's Organization"** in caimex.ai (Organization → People).
2. **Create three management keys** (Build → Management keys), and send them to Lane I's human privately, never in git:
   - **A** · key management (mint agent keys)
   - **B** · *Can create phone users and buy plans*
   - **C** · *Can take payments and send money to members*
3. **Top up the organization wallet** by about $15. Note that the $89 shown is the *personal workspace* balance, which may be separate from the org wallet.
4. **Add the shop-owner demo accounts** (teammates' emails) as **members** of the org, needed for transfers and Caimex top-ups.
5. **Keep a fresh phone number** that has never had a Caimex account, for the live plan purchase + SMS.
6. **Render:** an account, a paid Starter instance, and the env vars from `contracts/env.md`.
7. **Rotate every key after the hackathon**, since they were shared in chat.

## 13. Open questions for the humans
1. Is the **closed-loop demo** (§3.3) the money moment we commit to? It replaces "exchange only" with "fuel + cash-out + exchange".
2. How many hours do we have? This sets where the M4 cut-line falls.
3. OK to move live voice to Caimex (D-017), keeping Gemini direct as a fallback?
4. Should shop owners in the demo be real org members (needed for live transfers), or stay mock?
