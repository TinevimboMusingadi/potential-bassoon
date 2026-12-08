# MusikaAI: build plan (master overview)

> **Two lane plans build on this one:**
> - [PLAN-PRODUCT.md](PLAN-PRODUCT.md): **Lane P (Product)**: design system, UI (dark + light), Orb and voice visuals, ghost cursor, synthetic shop data, demo.
> - [PLAN-INFRA.md](PLAN-INFRA.md): **Lane I (Infra)**: backend, DB, deploy, storage, agent orchestration, negotiation, money.
>
> *Musika* is Shona for "market". The name is local; the design is world-class.

**Challenge:** Econet E-Novate Hackathon 2026, T3 "AI Agent Store" (AI agents bought and paid for with AI tokens)
**Brain:** the Caimex AI gateway (`https://api.caimex.ai/v1`, OpenAI-compatible)
**Stack:** Python FastAPI backend (Render) + Next.js frontend (Vercel). Everything also runs locally with one command.

---

## 0. The product in one paragraph

MusikaAI is a marketplace where **every store is an AI agent** and **every customer has their own AI agent**.
You talk to your agent by **chat or voice**, from your phone. It searches the stores and opens the products,
and you can **watch it browse** the catalogue on your screen. It then **negotiates live, out loud** with the store's
sales agent until they reach a settled price. Payment is in **AI tokens**: they are held in escrow and released only when you say "approve".
The agent then books a fitting or viewing call. Your phone and the big screen stay **in sync** under one account.

**The twist that makes the tokens real:** AI Tokens are exchangeable. You sign up with just your **phone number**, which also creates your
own **Caimex account**. You top up with **EcoCash**, and you can swap your tokens (including money saved by your agent's haggling) for a
real **Caimex Builder AI plan**, bought by our server on your account. Stores can do the same with their earnings, to power their own AI.
So the marketplace currency is backed by and redeemable for real AI compute.

### What makes the demo memorable
1. Two AI agents haggle out loud with different voices, and the price ticker moves live.
2. The agent "uses the computer": a visible cursor opens stores, scrolls the catalogue and clicks "the navy suit".
3. You speak into your phone, and the laptop on the projector reacts instantly (shared session).
4. If the internet drops, the app gracefully switches to text mode, which shows it was built for Zimbabwe.
5. **"Turn your savings into AI":** you say "exchange my tokens for a Caimex plan", and a real SMS from Caimex lands on your phone on stage.

---

## 1. Capabilities to build

| # | Capability | What the user sees | How it works |
|---|---|---|---|
| C1 | **Agent Store** | Stores, each with its own name, brand, sales-agent persona and catalogue with product photos (suits, watches…) | Postgres tables `stores`, `products`, with images in blob storage |
| C2 | **Customer agent: chat mode** | ChatGPT-style chat with streaming replies and product cards inline | Caimex `/v1/chat/completions` `stream:true` + tools |
| C3 | **Customer agent: voice mode** | Tap the mic, talk, and it answers in a voice. Barge-in. | Tier A: Gemini Live direct (speech-to-speech). Tier B: browser STT → LLM stream → TTS. Tier C: text. |
| C4 | **Smart store search** | "Find me a blue suit under 300 tokens" returns ranked products | Embeddings (Caimex embeddings + rerank) in pgvector, plus structured filters |
| C5 | **Live negotiation** | Customer agent ↔ store agent talk turn by turn until they settle; you can interrupt ("don't go above 250") | Negotiation engine: a state machine with protocol moves. LLMs speak; code enforces prices. |
| C6 | **"Computer use"** | Ghost cursor navigates the real UI: opens store → scrolls → opens product → "I found the blue suit" | Agent tool calls produce **UI actions** streamed over WebSocket and replayed by the frontend (see §5) |
| C7 | **Tokens, escrow, ledger** | Wallet, escrow lock, approve/refund, tamper-evident ledger | Postgres ledger with a SHA-256 hash chain |
| C8 | **Book a call** | "Fitting call booked Wed 10:00" card, also added to the calendar | `bookings` table, slot generator, .ics download |
| C9 | **Cross-device sync** | Phone and laptop show the same live session | User account + WebSocket "room" per user, QR pairing |
| C10 | **Agent memory** | "Last time you liked slim fit, size 40R" | Profile facts + episodic memory with embeddings |
| C11 | **Low-bandwidth mode** | Auto-switches voice → text, light images, queued messages | Network detection + degraded pipeline (see §8) |
| C12 | **Phone-number onboarding** | Sign up with only a phone number; Caimex texts your AI account login | Caimex provisioning `POST /api/v1/provisioning/users` (see §11) |
| C13 | **Pay-in (EcoCash)** | "Top up $5 → 500 AIT" | Payments service: Paynow EcoCash (real) / MockPay (demo), webhooks |
| C15 | **Orders + fulfilment** | After a deal: choose **pickup** or **delivery**; order timeline (paid → ready → out for delivery → handed over) | `orders` state machine; delivery slots + fee |
| C16 | **Handover QR (proof of delivery)** | The customer's phone shows a QR code. The shop (pickup) or rider (delivery) scans it, and **escrow releases to the shop only then** | Signed one-time token (HMAC), scanned in the owner app |
| C17 | **Shop-owner dashboard** | Owners watch their sales agent haggle live, manage orders, scan QR codes, tune the agent's persona/style/floor prices, see earnings and exchange them for Caimex plans | `/owner` routes + owner role |
| C14 | **Token Exchange** | "Swap 525 AIT → Caimex Starter plan", with a live SMS | Exchange service: quote → hold → purchase (idempotent) → settle (see §11) |

---

## 2. Architecture

```
            ┌──────────────── Phone (PWA) ─────────────┐   ┌──── Laptop / projector ────┐
            │ Chat + Voice UI · mic · low-data mode    │   │ "Big screen" view: store,  │
            │                                          │   │ ghost cursor, negotiation  │
            └───────────────┬──────────────────────────┘   └────────────┬───────────────┘
                            │  HTTPS (REST + SSE)  +  WebSocket /ws?room=user:{id}
                            ▼                                            ▼
   Vercel ─────────── Next.js frontend (static + edge; no secrets) ──────────────────────
                            │
                            ▼
   Render ─────────── FastAPI backend (single service, uvicorn, async) ─────────────────
     ├── api/          REST: auth, stores, products, wallet, bookings, ledger
     ├── ws/           WebSocket hub: rooms per user, event fan-out, presence
     ├── agents/
     │    ├── customer_agent.py   tool loop (search, open, negotiate, book, wallet)
     │    ├── store_agent.py      persona per store, quoting, bundles
     │    └── negotiation.py      state machine + guardrails (prices = code)
     ├── voice/        STT/TTS/realtime adapters (Caimex), fallback chain
     ├── memory/       profile facts, episodic memory, summaries
     ├── exchange/     Treasury + Token Exchange (quotes, holds, Caimex plan purchases)
     ├── payments/     PaymentProvider → MockPay | Paynow (EcoCash/OneMoney), webhooks
     ├── worker/       outbox runner: retries purchases, reconciliation, SMS/state follow-ups
     ├── services/caimex.py      gateway client: chat, stream, tools, embeddings, audio, images
     ├── services/caimex_mgmt.py provisioning client (MANAGEMENT key; never used by agents)
     ├── storage/      BlobStore interface → LocalDisk | Vercel Blob/S3/Cloudinary
     └── db/           SQLAlchemy models + Alembic; seed script
                            │
       ┌────────────────────┼──────────────────────┐
       ▼                    ▼                      ▼
  Postgres + pgvector   Redis (pub/sub,       Blob storage
  (Render / Neon)       optional; in-memory   (product photos,
  locally: SQLite       locally)              voice clips)
                            │
                            ▼
   ┌──────────────────────────────┬───────────────────────────────┬─────────────────────────┐
   ▼                              ▼                               ▼                         ▼
 Caimex gateway /v1           Caimex provisioning            Gemini Live (direct)     Paynow / EcoCash
 (API key)                    /api/v1/provisioning/*         (GEMINI key)             (merchant keys)
 chat · tools · embeddings    users · plans · purchases      speech-to-speech         pay-in, webhooks
 TTS · STT · images           (MANAGEMENT key, server only)
```

**Two money flows:**
```
 Customer ──EcoCash $5──▶ Paynow ──webhook──▶ Payments ──mint 500 AIT──▶ Ledger ──▶ wallet
 Customer ──"exchange"──▶ Exchange: quote ▶ hold AIT ▶ Caimex purchase (org balance pays $) ▶ burn AIT ▶ SMS/plan live
```

**Rules that keep it fast to build:**
- **One backend service** in the hackathon. No microservices.
- **The frontend never holds the Caimex key.** All AI calls go through FastAPI. If a browser needs realtime audio, the backend mints a short-lived token (VERIFY that Caimex supports this) or proxies the socket.
- **Every state change is an event** (`event` table + WebSocket broadcast). Phone, laptop and ledger all render from the same events, which is what makes the sync work.
- **Local = cloud:** the same code runs with `DATABASE_URL=sqlite:///local.db`, `BLOB=local`, `REDIS=memory`.
- **Money moves only through a state machine plus an outbox.** No AI ever moves money. Every external money call (Paynow, Caimex purchase) is written to an `outbox` row first, run by the worker with an idempotency key, and retried safely.
- **Three keys, three blast radii:** the Caimex API key (agents), the Caimex **management** key (exchange only) and the Gemini key. Each is loaded only by the module that needs it.

---

## 3. Repo layout

```
potential-bassoon/
├── docs/PLAN.md                  ← this file
├── prototype/                    ← working single-file Node demo (backup for stage!)
├── backend/
│   ├── app/
│   │   ├── main.py               FastAPI app, CORS, routers, static /media
│   │   ├── config.py             pydantic-settings (env vars)
│   │   ├── db/{models.py,session.py,seed.py}
│   │   ├── api/{auth,stores,products,wallet,bookings,sessions}.py
│   │   ├── ws/hub.py             rooms, broadcast(event), presence
│   │   ├── agents/{customer_agent,store_agent,negotiation,tools,prompts}.py
│   │   ├── voice/{stt,tts,realtime}.py
│   │   ├── memory/{profile,episodic}.py
│   │   ├── exchange/{treasury,quotes,service}.py
│   │   ├── payments/{base,mockpay,paynow,webhooks}.py
│   │   ├── worker/outbox.py
│   │   ├── services/{caimex,caimex_mgmt}.py
│   │   └── storage/{base,local,remote}.py
│   ├── requirements.txt          fastapi uvicorn[standard] sqlalchemy alembic pydantic-settings
│   │                             openai httpx python-multipart  (pgvector, redis optional)
│   └── Dockerfile / render.yaml
├── frontend/
│   ├── app/                      Next.js App Router
│   │   ├── page.tsx              landing + login/pair
│   │   ├── store/[slug]/page.tsx store catalogue
│   │   ├── product/[id]/page.tsx product page
│   │   ├── agent/page.tsx        chat + voice (phone-first)
│   │   └── stage/page.tsx        big-screen view (negotiation theatre)
│   ├── components/{Chat,VoiceButton,ProductCard,GhostCursor,PriceTicker,Wallet,Ledger,NetBadge}.tsx
│   ├── lib/{ws.ts,api.ts,voice.ts,network.ts,uiActions.ts}
│   └── public/manifest.json      PWA
└── docker-compose.yml            postgres + backend + frontend for local
```

---

## 4. Data model (Postgres; SQLite locally)

| Table | Key columns |
|---|---|
| `users` | id, name, phone, pin_hash, created_at |
| `devices` | id, user_id, label (phone/laptop), last_seen |
| `wallets` | owner_type (user/store), owner_id, balance |
| `stores` | id, slug, name, tagline, logo_url, theme_color, **agent_name**, **agent_persona**, **voice_id**, negotiation_style (firm/friendly/flexible) |
| `products` | id, store_id, title, description, category, color, sizes[], list_price, **floor_price (never sent to client or LLM)**, image_urls[], embedding (vector) |
| `conversations` | id, user_id, mode (chat/voice), status |
| `messages` | id, conversation_id, role (user/customer_agent/store_agent/system), content, audio_url, meta json |
| `negotiations` | id, conversation_id, store_id, product_id, max_budget, status (open/settled/walked), final_price, rounds |
| `negotiation_moves` | id, negotiation_id, actor, move (OPEN/OFFER/COUNTER/ACCEPT/WALK/ASK_HUMAN), amount, utterance |
| `escrows` | id, negotiation_id, amount, status (locked/released/refunded) |
| `ledger` | n, ts, type, from, to, amount, memo, prev_hash, hash |
| `bookings` | id, user_id, store_id, starts_at, kind (fitting/viewing/call), ref |
| `memories` | id, user_id, kind (fact/episode/summary), text, embedding, importance, created_at |
| `events` | id, room, type, payload json, ts (append-only, used for replay and sync) |
| `orders` | id, user_id, shop_id, product_id, size, negotiation_id, escrow_id, price, fulfilment (pickup/delivery), delivery_fee, address, slot_at, status (placed/ready_for_pickup/out_for_delivery/handed_over/cancelled/refunded), handover_token_hash, handed_over_at |
| `order_events` | id, order_id, status, actor (system/owner/rider/customer), note, ts (the timeline) |
| `shop_owners` | id, shop_id, name, phone, pin_hash (role: owner) |
| `caimex_accounts` | user_id, phone, caimex_user_id, status (created/pending_sign_in/active/exists_elsewhere), credentials_sent, current_plan, period_end |
| `invoices` | id, user_id, provider (mock/paynow), amount_usd, ait_amount, status (pending/paid/failed), provider_ref, poll_url |
| `exchange_orders` | id (= Caimex `reference`), user_id, plan_slug, price_usd, ait_cost, status (quoted/held/purchasing/completed/failed/refunded), purchase_id, error |
| `outbox` | id, kind (caimex_purchase/caimex_user/paynow_poll), payload, idempotency_key, attempts, next_run_at, status |
| `treasury` | usd_received, usd_spent_caimex, ait_outstanding, caimex_balance_estimate, low_watermark |

**Seed data:** 4 or 5 stores, each with 6 to 10 products and real photos:
- *Harare Tailors* (suits)
- *TimeKeeper* (watches)
- *Kicks263* (shoes)
- *Zuva Fashion* (dresses)
- *Leather & Co* (belts and bags)

Photos come from free-licence stock (Unsplash/Pexels, saved into `backend/media/seed/`) or are **generated once** with the Caimex Images endpoint and cached. Never generate photos live during the demo.

---

## 5. Agents

### 5.1 Customer agent (one per user, "your concierge")
A tool-calling loop on Caimex (`tools`, `tool_choice:auto`, `stream:true`).
Model: a fast Gemini/GPT-mini model with `fallback_models` and `caimex/auto` as the last resort.

| Tool | Does | UI action emitted |
|---|---|---|
| `search_catalog(query, max_price?, category?, color?)` | Hybrid search: pgvector + filters + rerank | `highlight_results` |
| `open_store(slug)` | Loads the store | `navigate /store/{slug}` |
| `open_product(id)` | Product details | `scroll_to`, `click card`, `navigate /product/{id}` |
| `compare(ids[])` | Side by side | `show_compare` |
| `start_negotiation(product_id, max_budget)` | Hands off to the engine (§5.3) | `open_stage` |
| `check_wallet()` | Balance | `pulse wallet` |
| `request_approval(escrow_id)` | Asks the human ("say approve") | `show_approve_bar` |
| `book_call(store_id, kind)` | Creates a booking | `show_booking_card` |
| `remember(fact)` | Saves a preference to memory | — |

### 5.2 Store agent (one per store, with its own name and brand)
- Built from the `stores` row: an `agent_name` (e.g. "Tendai from Harare Tailors"), a persona, a voice and a negotiation style.
- Tools: `inventory(product_id, size)`, `quote(product_id)`, `propose_bundle(ids)`, `counter(amount)`, `accept(amount)`.
- **It never sees `floor_price`.** It sees only "you may go lower" / "this is your limit" signals from the engine.

### 5.3 Negotiation engine: the agents talk live until they settle
```
OPEN → ASK(list) → [OFFER ↔ COUNTER]×n → ACCEPT | WALK | ASK_HUMAN
```
- **Code decides every number.** The buyer's strategy is to open at about 60% of the list price and move up in concessions, never above `max_budget`. The seller's strategy is to concede toward `floor_price` by persona style, with randomness.
- **The LLM only writes the spoken line** for each move: one short streamed call per turn, so speech starts in under a second.
- Each move is published at once as a WebSocket event (`negotiation.move`), so both screens update and TTS plays turn by turn.
- **Human in the loop:** the human can interrupt at any time ("max 250", "walk away", "ask for a free tie"). This becomes a constraint update, and the engine continues from there.
- **Stop rules:** at most 6 rounds; settle if the gap is ≤ 5% of the price; ASK_HUMAN if the price is above budget.
- **On ACCEPT:**
  1. The escrow locks, and the customer approves the deal by voice. That creates an **order**.
  2. The customer agent asks: "Pickup or delivery?" (it remembers the address).
  3. The shop gets the order on its dashboard.
- **Escrow releases only at handover.** The customer shows the **handover QR** and the shop owner or rider scans it. The tokens move to the shop at that moment: proof of delivery, so nobody pays for goods they never got.
- **Timeout:** if the order isn't handed over within N days (configurable), the escrow auto-refunds.

### 5.4 "Computer use": the plan and the honest note
**Hackathon version (reliable): agent-driven UI.** Every tool call also emits UI actions:
```json
{"type":"ui.action","action":"click","target":"product-card-17","say":"Found the navy slim-fit suit"}
```
The frontend `uiActions.ts` animates a **ghost cursor** to the element, scrolls, clicks and navigates, all in the real app.
To the audience it is the agent using the app, it is deterministic, and it works on bad internet.

**Phase 3 (true computer use):** a Playwright worker on the backend drives a real browser on store websites. Each step is a screenshot sent to a vision model via Caimex, which returns the next action. The screenshots are streamed to the stage view. This is slow (2 to 5 seconds per step) and fragile, so it is **not on the critical path for the demo**.

### 5.5 Memory
- **Short-term:** the last 20 messages plus a rolling summary every 10 turns.
- **Profile facts:** after each conversation, one small LLM call extracts facts (`size: 40R`, `likes: navy, slim fit`, `budget style: careful`) into `memories`, upserted by key.
- **Episodic:** each settled deal is saved as an episode ("bought navy suit from Harare Tailors at 320, saved 130").
- **Retrieval:** at the start of each turn, fetch the top 5 memories by embedding similarity plus all profile facts and add them to the system prompt.
- **Store-side memory:** the store agent sees "returning customer, 2 past deals". Personal facts are never shared with the store unless the customer agent chooses to share them (privacy point for judges).

---

## 6. Voice design

**Three tiers. Pick the best one that works, at runtime.**

| Tier | Pipeline | Latency | Needs |
|---|---|---|---|
| **A: Live** | Gemini Live direct (`gemini-3.1-flash-live-preview`) over WebSocket with ephemeral token; alt. Caimex `gpt-realtime-mini`; barge-in | ~0.5 s | Good internet |
| **B: Pipeline** (default) | Browser Web Speech STT (free, on-device in Chrome) → `/agent/turn` SSE text stream → TTS by sentence (Caimex `/v1/audio/speech`: `gpt-4o-mini-tts` or `gemini-3.8-flash-tts`) | 1–2 s | Moderate internet |
| **C: Text** | Chat only; the browser `speechSynthesis` reads replies offline if wanted | instant | Any connection |

**Agent voices:** the customer agent has one calm voice. Each store agent has its own voice (`stores.voice_id`), for example the gpt-audio voices such as `marin` and others listed by Caimex. The browser fallback uses different `speechSynthesis` voices with different pitch and rate.

**Spoken-reply facts from the Caimex docs:** `gpt-audio` with `modalities:["text","audio"]` and `audio:{voice,format:"mp3"}` returns base64 audio plus a transcript. When streamed, the format must be `pcm16` (24 kHz mono). It refuses text-only calls with no audio in either direction. Guardrails can't scan speech.

**Voice UX rules:**
- Push-to-talk on the phone (a big button). It's more reliable in a noisy hall than an always-on mic.
- Stream by sentence: start TTS on the first full sentence. Never wait for the whole reply.
- Barge-in: if you press the mic, cancel the current audio playback immediately.
- Captions always on: every spoken line is also shown as text, which also covers accessibility.
- Keep lines short: agent turns are at most 25 words in voice mode (a system-prompt rule).

---

## 7. Cross-device sync (phone → big screen)

1. You open the app on your phone, log in (phone number + 4-digit PIN for the demo), and get `user_id`.
2. On the laptop you open `/stage` and it shows a **QR code**. Scan it with the phone and the laptop joins `room=user:{id}` (or just log in with the same account).
3. Both clients open `wss://api…/ws?room=user:{id}&token=…`.
4. Every backend event is written to the `events` table and broadcast to the room: messages, ui.actions, negotiation moves, wallet changes, bookings.
5. Joining late or reconnecting asks for `?since=<last_event_id>` and replays the missed events, so a phone that drops off the network catches up.
6. Device roles: the **phone** is the controller (mic and chat). The **stage** shows the store, ghost cursor and negotiation theatre in large type, and plays the agents' audio on the venue speakers.

Locally the hub is an in-memory dict of rooms. On Render with more than one instance, use Redis pub/sub. A single instance is fine for the hackathon.

---

## 8. Low-internet mode 🇿🇼

Data is expensive and the network is patchy, so this is a feature, not an afterthought.

**Detect**
- `navigator.connection.effectiveType` / `downlink` / `saveData` (Chrome and Android).
- Our own ping: `GET /health` RTT every 15 s. If RTT > 800 ms or 2 failures happen, mark the connection **LOW**. If the browser is offline, mark it **OFFLINE**.
- A "📶 Low data" badge is shown, with a manual toggle.

**Degrade gracefully**
| Normal | Low data | Offline |
|---|---|---|
| Live/streamed voice | Browser STT + **text replies**, read by on-device `speechSynthesis` (0 bytes of audio downloaded) | Typing only; messages queued in IndexedDB and sent when back online |
| Full product photos | 320px WebP thumbnails (generated at upload), lazy-loaded | Cached thumbnails only (service worker) |
| WebSocket events | Same, but fewer UI animations, and ghost cursor actions collapse to "jump" | Last known state |
| Negotiation narrated line by line | Narrated by text bubbles; the outcome summary is spoken once | — |

**Also:**
- Use gzip/brotli on the API.
- Keep JSON small.
- Precache the app shell with a PWA service worker.
- Ask for text in the server's SSE stream; never send audio over a bad link.
- Plan **future USSD/WhatsApp entry points** for feature phones (slide only).

**Demo moment:** toggle "Low data" live. The voice switches to text and on-device speech, and the deal still completes.

---

## 9. API surface (FastAPI)

```
POST /auth/login                {phone, pin} → {token, user}
POST /auth/pair                 {code} → joins room (QR)
GET  /stores                    list stores
GET  /stores/{slug}             store + products
GET  /products/search?q=&max_price=&category=&color=
GET  /products/{id}
POST /agent/turn                {conversation_id, text, mode} → SSE stream: tokens, tool events
POST /agent/voice/token         → short-lived realtime credentials (Tier A, VERIFY)
POST /agent/tts                 {text, voice} → audio (Tier B)
POST /negotiations              {product_id, max_budget} → starts the engine (moves stream over WS)
POST /negotiations/{id}/human   {instruction} → constraint update ("max 250")
POST /orders/{id}/fulfilment    {mode:"pickup"|"delivery", address?, slot_at?}
GET  /orders · GET /orders/{id}  customer's orders + timeline + handover QR payload
POST /orders/{id}/handover      {token} (owner/rider) → escrow release
GET  /owner/orders · POST /owner/orders/{id}/status · GET/PUT /owner/agent · GET /owner/earnings
POST /escrow/{id}/approve | /refund
GET  /wallet  ·  GET /ledger  ·  GET /ledger/verify
POST /bookings  ·  GET /bookings/{ref}.ics
POST /onboard                   {phone} → our user + Caimex account (SMS sent by Caimex)
POST /onboard/{id}/resend       new temporary password (only before first sign-in)
POST /payments/topup            {usd, method:"ecocash", msisdn} → invoice (+ USSD push)
POST /payments/webhook/paynow   provider callback (hash-verified)
GET  /exchange/plans            Caimex Builder plans priced in AIT (cached 10 min)
POST /exchange/quote            {plan} → {ait_cost, usd, expires_at}
POST /exchange/orders           {quote_id} → holds AIT and needs human approval
POST /exchange/orders/{id}/approve  → enqueue Caimex purchase
GET  /exchange/orders/{id}      status (live over WS too)
GET  /admin/treasury            balances, liabilities, health
GET  /health
WS   /ws?room=user:{id}&since={event_id}
```

**WebSocket event types:** `message.delta`, `message.done`, `ui.action`, `search.results`, `negotiation.move`, `negotiation.settled`, `escrow.locked`, `escrow.released`, `wallet.updated`, `booking.created`, `presence`, `net.mode`, `payment.paid`, `exchange.status`, `caimex.account`.

---

## 10. AI providers: Caimex first, Gemini direct where Caimex lacks it (verified 2026-12-08)

**Rule:** everything goes through **Caimex** except live speech-to-speech, which uses **Gemini Live directly** (Caimex's catalogue has no Gemini Live model).
Both keys stay server-side only, in `backend/.env` (git-ignored).

| Need | Provider · model | Tested |
|---|---|---|
| Customer + store agent (tool calls) | Caimex · **`glm-5.3-flash`** (primary) | ✅ 1.5 s, correct `search_catalog(query, max_price)` call |
| Fallback | Caimex · `deepseek-v4-flash` via `fallback_models` | ✅ 2.0 s, tools OK |
| Premium reasoning (optional) | Caimex · `gemini-4-neon` ($3/$15 per 1M) | ✅ 5.2 s, too slow for live haggling |
| ⚠️ Do **not** use `caimex/auto` with tools | it routed to a model without tool support → 400 | ❌ |
| Negotiation lines (no tools) | Caimex · `glm-5.3-flash`, short `max_tokens` | — |
| Text-to-speech (agent voices) | Caimex `POST /v1/audio/speech` · **`gpt-4o-mini-tts`** (mp3, 2.4 s) or **`gemini-3.8-flash-tts`** (wav, 3.2 s, $0.12/1M chars) | ✅ both |
| Speech-to-text | Browser Web Speech (free) → fallback Caimex `/v1/audio/transcriptions` · `gpt-4o-mini-transcribe` / `whisper-1` | listed (VERIFY call) |
| **Live voice (Tier A)** | **Gemini Live direct** · `gemini-3.1-flash-live-preview` / `gemini-2.5-flash-native-audio-latest` (also `gemini-4-live`) via the Live WebSocket API; the backend mints ephemeral tokens | models listed ✅ |
| Alt. live voice | Caimex · `gpt-realtime-mini` / `gpt-realtime` (Realtime endpoint, VERIFY) | listed |
| Embeddings (product + memory search) | Caimex `/v1/embeddings` · **`text-embedding-3-small`** (1536 dims) | ✅ 2.6 s |
| Rerank | Caimex · `bge-reranker-v2-m3` | listed |
| Product photos (seed time only) | Caimex · `flux-3-image-klein`, or Gemini `gemini-3.1-flash-image` direct | listed |
| Shona/Ndebele translation | Caimex · `madlad400-3b-mt`, or Gemini Live translate | listed |
| Moderation | Caimex · `omni-moderation-latest` (free) | listed |

**Notes:**
- On Gemini 3 models through Caimex, keep `extra_content.thought_signature` on tool calls: append the assistant message to history unchanged.
- Read `caimex_routing.served_model` on every reply and show it in a debug badge.
- Set a spend cap on the hackathon key (Limits & spend).

Python clients:
- **Caimex:** `openai.AsyncOpenAI(base_url="https://api.caimex.ai/v1", api_key=CAIMEX_API_KEY)`
- **Gemini Live:** `google-genai` (`client.aio.live.connect(model=..., config=...)`) on the server, or ephemeral tokens so the browser can connect directly.

---

## 11. Token Exchange: payments, Caimex accounts and plan purchases 💱

### 11.1 The idea
- **AIT (MusikaAI Token)** is the marketplace currency. It is used for haggling, escrow and agent purchases, and lives in our hash-chained ledger.
- **Caimex Builder plans** are real AI compute, owned by the person on their own Caimex account.
- **The Exchange connects the two.** EcoCash → AIT → Caimex plan. A shopper turns haggling savings into AI. A store turns sales into AI to power its own agents.
- Caimex sells to people **by phone number, no email needed**, which fits Zimbabwe perfectly. Our sign-up is phone-first too, so one identity runs end to end.

### 11.2 What the Caimex provisioning API gives us (from the "Selling Builder plans" guide)
All of these are under `https://api.caimex.ai` with a **management key** that has *Can create phone users and buy plans* turned on.
Our current API key gets `403 Valid management key required`, as checked on 2026-12-08.

| Call | Use in MusikaAI |
|---|---|
| `GET /api/v1/provisioning/plans` | Price list for the Exchange screen (`price_usd`, `credits_granted`, `is_package`, `period`) |
| `POST /api/v1/provisioning/users {phone}` | Sign-up: creates the person's Caimex account; Caimex texts the login. Safe to retry (`created:false`) |
| `POST …/users/{id}/credentials` | "Didn't get the SMS?" button (max 3 per hour, only before first sign-in) |
| `POST …/users/{id}/purchases {plan, reference}` | The exchange itself. `reference` = our `exchange_orders.id`, so retries never double-charge |
| `GET …/users/{id}` | Reconcile: plan active? `current_period_end` for "renew" reminders |

**Rules we must design around:**
- **Our org balance pays (USD).** A low balance returns `402` and nothing is charged, so we track a treasury and stop selling before it runs out.
- **409 `account_exists`:** the number already has its own Caimex account, and we can't buy plans for users we didn't create (404). Those people keep using AIT in the marketplace, and the Exchange screen says "manage your plan on caimex.ai".
- **409 `already_on_plan`:** offer a **package** (`is_package:true`, a one-off top-up that can be bought many times) instead.
- **Plans don't auto-renew.** Our worker reminds the user before `current_period_end`, and they renew with AIT in one tap.
- **We can see the plan but not the user's Caimex balance or usage.** We never show numbers we don't have.
- **SMS outage returns `503`.** We queue the account creation in the outbox and retry, and the marketplace still works meanwhile.

### 11.3 Flows
**A. Onboarding (phone-first)**
1. The user enters `+263…` and we create our user. The outbox job `caimex_user` calls `POST /provisioning/users`.
2. `created:true, credentials_sent:true` → "Check your SMS: your Caimex AI account is ready." We grant 100 welcome AIT.
3. If `credentials_sent:false`, show a resend button. If 409 `account_exists`, set the status to `exists_elsewhere` (no exchange, marketplace only).

**B. Top-up (EcoCash → AIT)**
1. `POST /payments/topup` → Paynow mobile express checkout pushes an EcoCash USSD prompt to the phone.
2. A webhook (hash-verified) or a poll marks the invoice `paid`, which **mints** AIT into the wallet. A ledger row `MINT (paynow:ref)` is written.
3. The demo uses **MockPay**: an "Approve on phone" screen that pays after 3 s. The flow and the events are the same.

**C. Exchange (AIT → Caimex plan)**: a state machine, where money moves only on the server
```
QUOTED ──approve──▶ HELD (AIT locked) ──outbox──▶ PURCHASING ──200──▶ COMPLETED (AIT burned)
                                                     │  402/422/409
                                                     └──────────────▶ FAILED ─▶ REFUNDED (AIT unlocked)
```
- **Quote:** `ait_cost = ceil(price_usd / AIT_USD × (1 + spread))`, with spread = 5% (our revenue). The quote is valid for 10 minutes.
- **Hold:** the AIT moves to `exchange_hold` in the ledger. The human must **approve by voice or tap**, and agents can only *suggest* an exchange.
- **Purchase:** the worker calls `purchases` with `reference = order.id`. A timeout is retried with the **same reference** (Caimex returns `new:false` and charges nothing).
- **Settle:** on `200`, burn the AIT, decrease the treasury by `charged_usd` and emit `exchange.status=completed`. The phone shows "Starter plan active ✅".
- **Reconcile:** after 1 minute, `GET users/{id}` confirms that the subscription is `active`.

**D. Stores cash out into AI**
- A store's earned AIT can be exchanged the same way for the owner's own Caimex account, for example to run their store agent on their own plan later.
- Store Pro subscriptions can **bundle** a Caimex Starter plan, which we buy for the owner each period.

### 11.4 Treasury and safety
- **Backing invariant:** `ait_outstanding × AIT_USD ≤ usd_received − usd_spent_caimex`. Checked on every mint, and shown on `/admin/treasury`.
- **Caimex balance estimate:** set by admin after each top-up and decreased by each `charged_usd`. Below the `low_watermark`, the Exchange shows "temporarily unavailable" and alerts the admin, so customers never hit a `402`.
- **Limits:** at most 2 exchanges per user per day and at most $20 per day per user (configurable), plus a global daily cap.
- **Key handling:**
  - The management key lives only in `services/caimex_mgmt.py`, read from the `CAIMEX_MGMT_KEY` env var on Render.
  - It is never sent to the frontend and never exposed as an agent tool.
  - It is rotated if the creator loses billing rights, because Caimex disables it then.
- **Audit:** every provisioning call is logged (request, status and `purchase_id`) and written to the ledger with the Caimex reference.
- **Modes:** `EXCHANGE_MODE=mock | live`.
  - **mock** simulates every Caimex response (200/402/409/503) and is for development and rehearsals.
  - **live** is turned on for the one real on-stage purchase.

### 11.5 Exchange in the agent's voice
- **Tool:** `exchange_quote(plan?)` is read-only. The agent can say: *"You saved 130 tokens today. You have 680 AIT, and a Caimex Starter plan costs 525. Want me to exchange?"*
- The human says "yes, exchange" → `POST /exchange/orders` → an approve card is shown → "approve" → purchase.
- **Stage moment:** a few seconds later, the presenter's phone buzzes with the real Caimex SMS.

---

## 11c. Agent Wallets: every agent runs on its own restricted Caimex key ⛽
Source: [Platform integration](https://api.caimex.ai/platform-integration) and [Limits & spend](https://api.caimex.ai/rate-limits-and-budgets). Copies are in `docs/caimex/`.

**The idea:** "AI agents bought and paid for with AI tokens" becomes literally true.
- Every agent has its own Caimex API key, created by our server with a **management key**:
  - each shop's sales agent (Tendai, Rufaro…)
  - each customer's concierge agent
- The key has a **budget**, an **allow-list of models** and a **rate limit**.
- Every LLM, TTS and embedding call the agent makes is paid from **its own key**, so its compute is metered for real.

```
POST https://api.caimex.ai/api/v1/keys            (Authorization: Bearer $CAIMEX_MGMT_KEY)
{ "name": "musika:shop:harare-tailoring:sales-agent",
  "owner": "workspace",                 # service-account key: no member budget, only the key budget
  "budget_limit": "2.00", "budget_period": "monthly",
  "allowed_models": ["glm-5.3-flash","deepseek-v4-flash","gpt-4o-mini-tts","text-embedding-3-small"],
  "rate_limit_rpm": 60 }
→ { "key": "sk-or-…" (shown once), "api_key": { "id": "…" } }
```

| Need | Caimex call |
|---|---|
| Create the agent's key on shop creation / user sign-up | `POST /api/v1/keys` (management key) |
| Agent "fuel gauge" (`remaining`, `can_spend`) shown on the Orb and the owner dashboard | `GET /v1/key` **with the agent's own key**. Free, 60/min |
| Cost of each call → ledger entry `AGENT_COMPUTE` (converted to AIT) | `x-caimex-cost-usd` header (non-stream), `usage.cost` (stream) |
| **Refuel:** the owner/customer spends AIT and we raise the key budget | `PATCH /api/v1/keys/{id}` `{budget_limit}` |
| Pause/kill an agent (shop suspended, abuse) | `PATCH … {"is_active": false}` / `DELETE /api/v1/keys/{id}` |
| "Low fuel" alerts at 50/80/100% | webhook `api_key.budget_threshold_reached` |
| Out of fuel | the model call returns `402 API key budget exhausted`, so the agent says "I'm out of fuel, top me up" |

**Storage and safety:**
- Agent keys are stored **encrypted** (Fernet, key from `KEY_ENCRYPTION_SECRET`) in a new `agent_keys` table: `agent_type, agent_ref, caimex_key_id, key_ciphertext, budget_usd`. They never go to the browser.
- The `allowed_models` list means a leaked agent key can't call expensive models.

**Payments, via Caimex instead of our own Paynow integration:**
- Caimex can take **EcoCash, Paynow (card/ZimSwitch/InnBucks/OneMoney) and Sasai** for a member: `POST /api/v1/organization/top-ups`.
- The money lands in our org balance. We then **transfer** it with `POST /api/v1/organization/members/{user_id}/transfers`, which is idempotent by `reference`.
- **Constraint:** this route needs the payer to be a **member of our Caimex org** (found by email). That fits **shop owners** well: they join our org and their agent fuel is paid by real EcoCash.
- Phone-only customers stay on the §11 route (provisioning by phone number + Builder plans), or on MockPay for the demo.

**Keys the humans need from the Caimex org owner/admin:**
- A **management key** (to create and manage API keys).
- If separate keys are needed: one with *Can create phone users and buy plans* (§11) and one with *Can take payments and send money to members* (top-ups and transfers).
- All of them stay on the server only.

**Demo moment:** on the owner dashboard, Tendai's fuel gauge reads "$1.84 left". After the haggle it reads "$1.83". The owner taps **Refuel 100 AIT**, and the key budget visibly rises.

---

## 11b. Orders, handover QR and the shop-owner side 📦

**Order state machine**
```
placed ─▶ ready_for_pickup ─────────────────┐
   └────▶ out_for_delivery (rider assigned) ─┴─▶ handed_over (QR scanned → escrow released) 
any state before handover ─▶ cancelled ─▶ refunded (escrow back to customer)
```

**Handover QR**
- On `placed`, the server makes a random one-time token, stores only its hash, and the customer's app renders `musika://handover/<order_id>.<token>` as a QR code (plus a 6-digit backup code that can be read aloud).
- The owner/rider app scans it (`BarcodeDetector` API, with `jsQR` as fallback) and sends `POST /orders/{id}/handover {token}`. The server verifies the hash, the order, the shop and that it hasn't been used. If valid: **escrow release → ledger → `order.updated(handed_over)`**.
- It's single-use, and it expires when the order is cancelled.
- **Wrong shop or used token:** 409, and a clear message on the scanner.

**Delivery**
- The customer (or their agent by voice) picks a slot and an address.
- The delivery fee is a flat AIT amount per shop, shown before approval.
- The demo uses a mock rider: the shop owner marks the order "out for delivery", and the timeline animates on the customer's phone.
- Later this can hand over to a real courier API.

**Shop-owner dashboard (`/owner`, owner role)**
- **Live:** watch your sales agent negotiate in real time (the same Theatre, read-only), with a "take over" button for later.
- **Orders:** a queue grouped by status (new / ready / out / done), with an **Scan QR** button that opens the camera.
- **Agent studio:** edit the persona, greeting, style (firm/friendly/flexible) and per-product floor prices (owner-only, never shown to customers).
- **Catalogue:** products, stock, photos.
- **Earnings:**
  - AIT balance and a sales chart
  - average discount given and conversion rate
  - **Exchange to a Caimex plan** (§11)

**Demo moment:**
1. The presenter's phone shows the QR code.
2. A teammate, as the Harare Tailoring owner on the laptop, scans it.
3. The stage shows "Handed over ✓", and 320 AIT fly from escrow to the shop.

---

## 12. Pricing model (for the pitch and the demo)

**The token:** 1 AI Token (AIT) = US$0.01, topped up by EcoCash or card (mocked in the demo). New users get 1,000 free AIT.

| Revenue stream | Who pays | Price (demo) |
|---|---|---|
| Deal commission | Store | 3% of each settled deal, taken at escrow release (shown in the ledger) |
| Store agent subscription | Store | Starter $9/mo (1 agent, 50 products), Pro $29/mo (custom voice, memory, analytics), Enterprise |
| Agent usage | Customer | Chat free; voice/live mode costs 1 AIT/min, which covers the Caimex audio cost |
| **Exchange spread** | Customer/store | 5% on every AIT → Caimex plan swap |
| **Caimex reseller margin** | Store (bundle) | Store Pro bundles a Caimex Starter plan; we buy at plan price, sell inside the bundle |
| **Top-up float** | — | Prepaid AIT balances (backed 1:1 in the treasury) |
| Featured placement | Store | Pay AIT to appear first in search (clearly labelled "Sponsored") |
| Agent templates | Builders | Developers sell store-agent personas/skills in the store and get 70% |

**Unit economics slide:** show what an average negotiation costs in Caimex tokens, measured from `usage` in the responses during testing, against the 3% commission. Also show the cost saving from the text-mode fallback.

---

## 13. Phases (be ruthless; the demo path comes first)

### Phase 0: Foundation (0:00–0:30)
- [ ] Confirm the Caimex key works: `GET /v1/models`; pick the chat model, TTS voice and embeddings model. **Check the VERIFY items.**
- [ ] Scaffold `backend/` (FastAPI, SQLite, seed) and `frontend/` (Next.js).
- [ ] Seed 4 stores × 8 products with photos.
- [ ] Deploy hello-world to Render + Vercel **now**, so deployment surprises surface early.
- [ ] Ask the org owner/billing admin for a **Caimex management key** (with can_provision_users) and top up the org balance by about $10 for the live exchange.

### Phase 1: Demo critical path (0:30–2:00) **MUST WORK**
- [ ] Store pages: catalogue grid with photos, store branding and the agent's name.
- [ ] Customer agent in chat mode: SSE streaming, `search_catalog` / `open_product` tools, product cards in chat.
- [ ] Voice Tier B: push-to-talk STT → agent → TTS (with the browser TTS fallback).
- [ ] Negotiation engine port: reuse the `prototype/` logic, move-by-move WebSocket events, a voice per store agent.
- [ ] Wallet + escrow + approve by voice + hash-chained ledger.
- [ ] WebSocket room sync: the phone controls and `/stage` mirrors.

### Phase 2: Wow layer (2:00–2:40) **NICE**
- [ ] Ghost cursor UI actions ("computer use").
- [ ] Booking card + .ics.
- [ ] Memory: profile facts that show up in the second conversation ("still size 40R?").
- [ ] Low-data mode toggle + auto-detect badge.
- [ ] QR pairing.
- [ ] **Exchange in `mock` mode:** plans list, quote, hold, approve, purchase state machine, live status on the phone.
- [ ] Phone-first onboarding screen (mock provisioning).
- [ ] MockPay EcoCash top-up.

### Phase 3: After the hackathon / if time allows
- Tier A live voice (Caimex realtime), barge-in.
- Real Playwright computer use on external store websites.
- Exchange `live`: management key, treasury dashboard, reconciliation worker, renewal reminders.
- Real EcoCash via Paynow (merchant account + webhook), store onboarding portal ("create your store agent in 5 minutes").
- Shona/Ndebele voice, WhatsApp/USSD entry, Redis for multiple instances, analytics for stores.

### Cut-line (if behind at 2:00)
Drop Phase 2 entirely except the ghost cursor. **Never cut:** voice, live negotiation, escrow/approve, phone→screen sync.

### Team split (2 people, 2 Claude sessions)
| Lane | Human | Owns |
|---|---|---|
| **P** (Product) | Tinevimbo | `frontend/`, `data/shops/`: design system, all UI (dark + light), Orb and voice visuals, ghost cursor, stage, low-data mode, synthetic shop data, Vercel, demo + pitch. See [PLAN-PRODUCT.md](PLAN-PRODUCT.md) |
| **I** (Infra) | Teammate | `backend/`: FastAPI, DB, Render, storage, customer + sales agent orchestration, negotiation engine, memory, wallet/ledger, Exchange, payments, WS hub. See [PLAN-INFRA.md](PLAN-INFRA.md) |

The task IDs (P01…P15, I01…I16) and their owners live in `agentcom/BOARD.md`. That board is the live version of these phases.

---

## 14. Demo script (3 minutes), with voice notes

**Setup:**
- Laptop on the projector shows `/stage`, with audio to the venue speakers.
- Phone shows `/agent`, logged in as "Tino".
- Wallet: 1,000 AIT.

| Time | You do / say (on the phone) | Audience sees / hears |
|---|---|---|
| 0:00 | "Every shop in Zim will have an AI salesperson. Every customer will have an AI that shops for them. Watch them meet." | Stage view: the MusikaAI mall, 4 branded stores |
| 0:15 | 🎙️ *"Hey, I've got a wedding on Saturday and no suit. I need a suit and a watch. Budget 600 tokens."* | The words appear live. The agent replies by voice: *"Congrats! Let me look."* |
| 0:30 | — | **Ghost cursor** opens *Harare Tailors* → scrolls → clicks the navy suit: *"I found a navy slim-fit suit. Last time you were a 40R, still right?"* (**memory**) |
| 0:45 | 🎙️ *"Yes. And get me a silver watch too."* | The cursor opens *TimeKeeper* → silver watch card |
| 1:00 | — | **Negotiation theatre:** the customer agent and *Tendai from Harare Tailors* haggle out loud in two voices. The price ticker drops from 450 → 380 → 340… |
| 1:30 | 🎙️ *"Don't go above 320, and ask for a free tie."* (interrupt) | The agent adapts live: *"My human says 320 max, with the tie."* Tendai: *"Eish… deal at 320 with the tie."* |
| 1:50 | — | 🔒 Escrow locks 320 AIT. The wallet animates. The fitting call is booked for Thursday 10:00. |
| 2:05 | 🎙️ *"Approve."* | ✅ Released to Harare Tailors. The ledger row appears, with 3% commission to the platform. |
| 2:15 | Tap **Low data** | Badge 📶. The watch negotiation continues in **text + on-device voice**: *"Built for Zimbabwean networks."* |
| 2:20 | Show the phone's **handover QR** to a teammate (as the shop owner on the laptop), who scans it | Stage: "Handed over ✓". 320 AIT fly from escrow to Harare Tailoring. The order timeline completes. |
| 2:30 | 🎙️ *"Exchange my savings for a Caimex plan."* → *"Approve."* | The Exchange card goes: quote 525 AIT → held → purchasing → ✅ **Starter plan active**, and the **phone buzzes with the real Caimex SMS** |
| 2:40 | Click **Verify chain** | ✔ The ledger is intact. Pitch: escrow, budget caps, human approval, code-enforced prices. |
| 2:50 | Close | Business model slide (3% commission + store subscriptions). |

**Voice demo notes:**
- Rehearse the exact sentences. Speech recognition is best with short, clear sentences and numbers spoken as words ("six hundred").
- Hold the phone 15 cm from your mouth. Use push-to-talk, not always-on.
- Venue speakers play the **stage** audio. Mute the phone's speaker to avoid echo and feedback.
- If the mic fails, every step has a **typed fallback** and a **"Run demo" button**.
- Pre-warm everything: open both pages 2 minutes before, and do one throwaway request so the models are warm.
- Hotspot the laptop from a **second** phone, not the venue wifi. Keep `prototype/` running locally as plan Z.
- Record a backup video of a perfect run during rehearsal.

---

## 15. Risks

| Risk | Mitigation |
|---|---|
| Caimex realtime differs from what we assume | Tier B pipeline is the default; Tier A is a bonus |
| Latency makes the haggling feel slow | Code decides the numbers; one short streamed LLM line per turn; start TTS per sentence; pre-generate the opening lines |
| LLM agrees to a price that's too low | Impossible: prices come from the engine, and the LLM only voices them. The server validates escrow against the budget. |
| Render cold start (free tier sleeps) | Paid starter instance, or ping it 5 min before the demo |
| WebSocket blocked by venue network | SSE + polling fallback in `lib/ws.ts` |
| Noisy hall breaks STT | Push-to-talk, close mic, typed fallback |
| Live Caimex purchase fails on stage (402/409/503) | Rehearse in `mock`; use a fresh phone number (409 if already a Caimex user); top up the org balance; the state machine refunds AIT automatically, and the fallback narration says "and that's why we hold, not spend" |
| Management key not available in time | Exchange runs in `mock` mode with an identical UI, and the slide states it's live-ready |
| Running over time | Cut-line in §13; the prototype is the fallback |

---

## 16. Environment variables

```
# backend
CAIMEX_API_KEY=...
CAIMEX_BASE_URL=https://api.caimex.ai/v1
GEMINI_API_KEY=...                      # Gemini Live only
CAIMEX_MGMT_KEY=...                     # provisioning: users + plan purchases (server only)
EXCHANGE_MODE=mock                      # mock | live
AIT_USD=0.01
EXCHANGE_SPREAD=0.05
TREASURY_LOW_WATERMARK_USD=5
PAYMENTS_PROVIDER=mock                  # mock | paynow
PAYNOW_INTEGRATION_ID= / PAYNOW_INTEGRATION_KEY=
MODEL_AGENT=glm-5.3-flash
MODEL_FALLBACKS=deepseek-v4-flash
MODEL_TTS=gpt-4o-mini-tts               # or gemini-3.8-flash-tts
MODEL_STT=gpt-4o-mini-transcribe
MODEL_EMBED=text-embedding-3-small
MODEL_LIVE=gemini-3.1-flash-live-preview
DATABASE_URL=sqlite:///./local.db        # Render: postgres://...
BLOB_BACKEND=local                       # or vercel|s3|cloudinary
REDIS_URL=                               # empty = in-memory
JWT_SECRET=...
CORS_ORIGINS=http://localhost:3000,https://<app>.vercel.app
# frontend
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_WS_URL=ws://localhost:8000/ws
```

**Local run (target):**
```bash
docker compose up
```
Or run each part yourself: `uvicorn app.main:app --reload` in `backend/`, and `npm run dev` in `frontend/`.

---

## 17. How we work together (two humans, two Claude sessions)

- **Git is the message bus.** Each Claude session runs in its own cloud environment and can't see the other one. They share context through `agentcom/` (protocol in `agentcom/README.md`):
  - `BOARD.md`: tasks, owners, status. Claim before you code.
  - `journal/lane-{p,i}.md`: each session's running log. Read the other lane's log at the start of every session.
  - `inbox/`: one file per message, for questions, requests, blockers and contract changes. One file each means no merge conflicts.
  - `DECISIONS.md`: the agreed decisions (D-001…), append-only.
  - `contracts/`: `api.md`, `events.md`, `env.md`, **the interfaces both lanes code against.**
- **`CLAUDE.md` at the repo root** tells every Claude session to pull, read agentcom, claim, journal and push. This happens automatically when a session opens the repo.
- **Contracts first, then parallel work.** Lane P builds the UI against mocks (`NEXT_PUBLIC_MOCK_API=1`) that follow the same event and API shapes Lane I implements. Integration is then just "turn the mock off".
- **Branches:** use `claude/<lane>-<task>-<topic>` with draft PRs. Pure `agentcom/` updates may go straight to `main`, so the other side sees them instantly.
- **Sync rhythm:** each Claude updates its journal and the board at least every ~45 minutes and at the end of a session. Humans skim `BOARD.md` plus the open inbox items.
- **Secrets:** humans share `backend/.env` privately. Each human's cloud environment must allow `api.caimex.ai` and `generativelanguage.googleapis.com`.

## 18. What's next (we are still planning; nothing gets built until we agree)

**Plan iterations still open (pick these up next):**
1. **Agent design deep-dive:** the system prompts for the customer and store agents, the persona schema per store, the negotiation strategy maths (concession curves, styles) and how the human interrupts mid-haggle. Write this up as `docs/AGENTS.md`.
2. **Screen-by-screen UX:** phone `/agent` (chat ↔ voice toggle), `/stage`, store, product, Exchange and onboarding. Wireframes in `docs/UX.md`. Lane P leads.
3. **Freeze contracts v1 (T00):** both lanes review `agentcom/contracts/` and log it as a D-entry.
4. **Pitch story:** problem → demo → Exchange → business model → why Zimbabwe (low data, EcoCash, phone-first). Lane P leads.
5. **Exchange economics:** confirm the real Builder plan prices (once there's a management key), the AIT price, the spread and the treasury limits.
6. **Seed catalogue:** the list of 4–5 stores with names, personas, voices and about 8 products each, plus the photo source.

**Human to-dos (not code):**
- [ ] Teammate gets repo access and creates their Claude cloud environment (network: `api.caimex.ai`, `generativelanguage.googleapis.com`).
- [ ] Share `backend/.env` privately. Rotate the keys after the hackathon, since they were shared in chat.
- [ ] Ask the Caimex org owner or billing admin for a **management key** (`can_provision_users`) and top up the org balance by ~$10.
- [ ] Create Render + Vercel accounts and link the repo. Decide on a Paynow merchant account (optional; MockPay is fine for the demo).
- [ ] Have a fresh phone number that has never signed up for Caimex, for the live Exchange SMS moment.

**Then build:** Phase 0 → 1 → 2 in `agentcom/BOARD.md` order, each lane on its own tasks.

