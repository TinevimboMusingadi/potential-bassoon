# Agent Bazaar: build plan

**Challenge:** Econet E-Novate Hackathon 2026, T3 "AI Agent Store" (AI agents bought and paid for with AI tokens)
**Brain:** the Caimex AI gateway (`https://api.caimex.ai/v1`, OpenAI-compatible)
**Stack:** Python FastAPI backend (Render) + Next.js frontend (Vercel). Everything also runs locally with one command.

---

## 0. The product in one paragraph

Agent Bazaar is a marketplace where **every store is an AI agent** and **every customer has their own AI agent**.
You talk to your agent by **chat or voice**, from your phone. It searches the stores and opens the products,
and you can **watch it browse** the catalogue on your screen. It then **negotiates live, out loud** with the store's
sales agent until they reach a settled price. Payment is in **AI tokens**: they are held in escrow and released only when you say "approve".
The agent then books a fitting or viewing call. Your phone and the big screen stay **in sync** under one account.

### What makes the demo memorable
1. Two AI agents haggle out loud with different voices, and the price ticker moves live.
2. The agent "uses the computer": a visible cursor opens stores, scrolls the catalogue and clicks "the navy suit".
3. You speak into your phone, and the laptop on the projector reacts instantly (shared session).
4. If the internet drops, the app gracefully switches to text mode, which shows it was built for Zimbabwe.

---

## 1. Capabilities to build

| # | Capability | What the user sees | How it works |
|---|---|---|---|
| C1 | **Agent Store** | Stores, each with its own name, brand, sales-agent persona and catalogue with product photos (suits, watches…) | Postgres tables `stores`, `products`, with images in blob storage |
| C2 | **Customer agent: chat mode** | ChatGPT-style chat with streaming replies and product cards inline | Caimex `/v1/chat/completions` `stream:true` + tools |
| C3 | **Customer agent: voice mode** | Tap the mic, talk, and it answers in a voice. Barge-in. | Tier A: realtime/live audio via Caimex (VERIFY). Tier B: browser STT → LLM stream → TTS. Tier C: text. |
| C4 | **Smart store search** | "Find me a blue suit under 300 tokens" returns ranked products | Embeddings (Caimex embeddings + rerank) in pgvector, plus structured filters |
| C5 | **Live negotiation** | Customer agent ↔ store agent talk turn by turn until they settle; you can interrupt ("don't go above 250") | Negotiation engine: a state machine with protocol moves. LLMs speak; code enforces prices. |
| C6 | **"Computer use"** | Ghost cursor navigates the real UI: opens store → scrolls → opens product → "I found the blue suit" | Agent tool calls produce **UI actions** streamed over WebSocket and replayed by the frontend (see §5) |
| C7 | **Tokens, escrow, ledger** | Wallet, escrow lock, approve/refund, tamper-evident ledger | Postgres ledger with a SHA-256 hash chain |
| C8 | **Book a call** | "Fitting call booked Wed 10:00" card, also added to the calendar | `bookings` table, slot generator, .ics download |
| C9 | **Cross-device sync** | Phone and laptop show the same live session | User account + WebSocket "room" per user, QR pairing |
| C10 | **Agent memory** | "Last time you liked slim fit, size 40R" | Profile facts + episodic memory with embeddings |
| C11 | **Low-bandwidth mode** | Auto-switches voice → text, light images, queued messages | Network detection + degraded pipeline (see §8) |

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
     ├── services/caimex.py      one client: chat, stream, tools, embeddings, audio, images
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
                 Caimex gateway  https://api.caimex.ai/v1
     chat/completions · streaming · embeddings & rerank · audio · images · realtime(VERIFY)
```

**Rules that keep it fast to build:**
- **One backend service** in the hackathon. No microservices.
- **The frontend never holds the Caimex key.** All AI calls go through FastAPI. If a browser needs realtime audio, the backend mints a short-lived token (VERIFY that Caimex supports this) or proxies the socket.
- **Every state change is an event** (`event` table + WebSocket broadcast). Phone, laptop and ledger all render from the same events, which is what makes the sync work.
- **Local = cloud:** the same code runs with `DATABASE_URL=sqlite:///local.db`, `BLOB=local`, `REDIS=memory`.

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
│   │   ├── services/caimex.py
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
- On ACCEPT, the escrow locks, the store agent confirms and books the call, the customer agent asks for approval, and the payment is released.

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
| **A: Live** | Speech-to-speech realtime model via Caimex Realtime (Gemini Live-style or the gpt-realtime family) over WebSocket/WebRTC, with barge-in | ~0.5 s | Good internet, **VERIFY** the Caimex realtime endpoint, models and browser auth |
| **B: Pipeline** (default) | Browser Web Speech STT (free, on-device in Chrome) → `/agent/turn` SSE text stream → TTS by sentence (Caimex `gpt-audio` voices, **VERIFY** the dedicated `/audio/speech` endpoint) | 1–2 s | Moderate internet |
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
POST /escrow/{id}/approve | /refund
GET  /wallet  ·  GET /ledger  ·  GET /ledger/verify
POST /bookings  ·  GET /bookings/{ref}.ics
GET  /health
WS   /ws?room=user:{id}&since={event_id}
```

**WebSocket event types:** `message.delta`, `message.done`, `ui.action`, `search.results`, `negotiation.move`, `negotiation.settled`, `escrow.locked`, `escrow.released`, `wallet.updated`, `booking.created`, `presence`, `net.mode`.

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

## 11. Pricing model (for the pitch and the demo)

**The token:** 1 AI Token (AIT) = US$0.01, topped up by EcoCash or card (mocked in the demo). New users get 1,000 free AIT.

| Revenue stream | Who pays | Price (demo) |
|---|---|---|
| Deal commission | Store | 3% of each settled deal, taken at escrow release (shown in the ledger) |
| Store agent subscription | Store | Starter $9/mo (1 agent, 50 products), Pro $29/mo (custom voice, memory, analytics), Enterprise |
| Agent usage | Customer | Chat free; voice/live mode costs 1 AIT/min, which covers the Caimex audio cost |
| Featured placement | Store | Pay AIT to appear first in search (clearly labelled "Sponsored") |
| Agent templates | Builders | Developers sell store-agent personas/skills in the store and get 70% |

**Unit economics slide:** show what an average negotiation costs in Caimex tokens, measured from `usage` in the responses during testing, against the 3% commission. Also show the cost saving from the text-mode fallback.

---

## 12. Phases (be ruthless; the demo path comes first)

### Phase 0: Foundation (0:00–0:30)
- [ ] Confirm the Caimex key works: `GET /v1/models`; pick the chat model, TTS voice and embeddings model. **Check the VERIFY items.**
- [ ] Scaffold `backend/` (FastAPI, SQLite, seed) and `frontend/` (Next.js).
- [ ] Seed 4 stores × 8 products with photos.
- [ ] Deploy hello-world to Render + Vercel **now**, so deployment surprises surface early.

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

### Phase 3: After the hackathon / if time allows
- Tier A live voice (Caimex realtime), barge-in.
- Real Playwright computer use on external store websites.
- Real EcoCash payments, store onboarding portal ("create your store agent in 5 minutes").
- Shona/Ndebele voice, WhatsApp/USSD entry, Redis for multiple instances, analytics for stores.

### Cut-line (if behind at 2:00)
Drop Phase 2 entirely except the ghost cursor. **Never cut:** voice, live negotiation, escrow/approve, phone→screen sync.

### Suggested team split (4 people)
| Person | Owns |
|---|---|
| A: Backend | FastAPI, DB, seed, wallet/ledger, WebSocket hub, deploy to Render |
| B: Agents | Caimex client, customer-agent tool loop, negotiation engine, memory |
| C: Frontend | Next.js stores/product/chat, stage view, ghost cursor, Vercel |
| D: Voice + demo | STT/TTS pipeline, voices, low-data mode, pitch deck, demo rehearsal, backup video |

---

## 13. Demo script (3 minutes), with voice notes

**Setup:**
- Laptop on the projector shows `/stage`, with audio to the venue speakers.
- Phone shows `/agent`, logged in as "Tino".
- Wallet: 1,000 AIT.

| Time | You do / say (on the phone) | Audience sees / hears |
|---|---|---|
| 0:00 | "Every shop in Zim will have an AI salesperson. Every customer will have an AI that shops for them. Watch them meet." | Stage view: the Agent Bazaar mall, 4 branded stores |
| 0:15 | 🎙️ *"Hey, I've got a wedding on Saturday and no suit. I need a suit and a watch. Budget 600 tokens."* | The words appear live. The agent replies by voice: *"Congrats! Let me look."* |
| 0:30 | — | **Ghost cursor** opens *Harare Tailors* → scrolls → clicks the navy suit: *"I found a navy slim-fit suit. Last time you were a 40R, still right?"* (**memory**) |
| 0:45 | 🎙️ *"Yes. And get me a silver watch too."* | The cursor opens *TimeKeeper* → silver watch card |
| 1:00 | — | **Negotiation theatre:** the customer agent and *Tendai from Harare Tailors* haggle out loud in two voices. The price ticker drops from 450 → 380 → 340… |
| 1:30 | 🎙️ *"Don't go above 320, and ask for a free tie."* (interrupt) | The agent adapts live: *"My human says 320 max, with the tie."* Tendai: *"Eish… deal at 320 with the tie."* |
| 1:50 | — | 🔒 Escrow locks 320 AIT. The wallet animates. The fitting call is booked for Thursday 10:00. |
| 2:05 | 🎙️ *"Approve."* | ✅ Released to Harare Tailors. The ledger row appears, with 3% commission to the platform. |
| 2:15 | Tap **Low data** | Badge 📶. The watch negotiation continues in **text + on-device voice**: *"Built for Zimbabwean networks."* |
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

## 14. Risks

| Risk | Mitigation |
|---|---|
| Caimex realtime differs from what we assume | Tier B pipeline is the default; Tier A is a bonus |
| Latency makes the haggling feel slow | Code decides the numbers; one short streamed LLM line per turn; start TTS per sentence; pre-generate the opening lines |
| LLM agrees to a price that's too low | Impossible: prices come from the engine, and the LLM only voices them. The server validates escrow against the budget. |
| Render cold start (free tier sleeps) | Paid starter instance, or ping it 5 min before the demo |
| WebSocket blocked by venue network | SSE + polling fallback in `lib/ws.ts` |
| Noisy hall breaks STT | Push-to-talk, close mic, typed fallback |
| Running over time | Cut-line in §12; the prototype is the fallback |

---

## 15. Environment variables

```
# backend
CAIMEX_API_KEY=...
CAIMEX_BASE_URL=https://api.caimex.ai/v1
GEMINI_API_KEY=...                      # Gemini Live only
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
