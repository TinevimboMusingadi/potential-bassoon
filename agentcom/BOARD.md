# Task board

Statuses: `todo` · `claimed` · `in-progress` · `review` · `done` · `blocked`
Phases: see `docs/PLAN.md` §13. **Nothing is being built yet: we're still iterating on the plan.**

## Phase 0: Foundation
| ID | Task | Lane | Status | Branch / PR | Notes |
|---|---|---|---|---|---|
| T00 | Freeze v1 contracts (`contracts/api.md`, `events.md`) | A+B | todo | — | Both lanes review, then D-entry |
| T01 | Backend scaffold: FastAPI, config, SQLite, `/health`, Render deploy | A | todo | | |
| T02 | Frontend scaffold: Next.js, PWA manifest, API/WS client with mock mode, Vercel deploy | B | todo | | |
| T03 | Seed data: 4–5 stores × 8 products + photos (`backend/media/seed/`) | A | todo | | Photos generated once (Caimex `flux-3-image-klein`) or free stock |
| T04 | Get a Caimex **management key** + top up the org balance (~$10) | Human (A) | todo | | Needed only for Exchange `live` |

## Phase 1: Demo critical path
| ID | Task | Lane | Status | Branch / PR | Notes |
|---|---|---|---|---|---|
| T10 | Store + product pages (catalogue grid, store branding, agent name) | B | todo | | |
| T11 | Customer agent tool loop + SSE `/agent/turn` (Caimex `glm-5.3-flash`) | A | todo | | Don't use `caimex/auto` with tools |
| T12 | Product search (embeddings `text-embedding-3-small` + filters) | A | todo | | |
| T13 | Chat UI: streaming bubbles, product cards inline | B | todo | | |
| T14 | Voice Tier B: push-to-talk STT → agent → TTS by sentence (+ browser fallback) | B | todo | | `/agent/tts` from A |
| T15 | `/agent/tts` endpoint (Caimex `/v1/audio/speech`, voice per store) | A | todo | | |
| T16 | Negotiation engine (state machine, code-set prices, LLM lines) + WS moves | A | todo | | Port logic from `prototype/server.js` |
| T17 | Negotiation theatre UI: two agents, price ticker, per-agent voices | B | todo | | |
| T18 | Wallet, escrow, approve/refund, hash-chained ledger | A | todo | | |
| T19 | WS hub: rooms per user, events table, replay `since=` | A | todo | | |
| T20 | Phone `/agent` ↔ laptop `/stage` sync UI | B | todo | | |

## Phase 2: Wow layer
| ID | Task | Lane | Status | Branch / PR | Notes |
|---|---|---|---|---|---|
| T30 | Ghost cursor: replay `ui.action` events | B | todo | | |
| T31 | Agent emits `ui.action` events from tool calls | A | todo | | |
| T32 | Exchange (mock): plans, quote, hold, approve, purchase state machine, outbox | A | todo | | PLAN §11 |
| T33 | Exchange UI + approve card + live status | B | todo | | |
| T34 | Phone-first onboarding (mock provisioning) + MockPay top-up | A+B | todo | | |
| T35 | Low-data mode: detection, badge, degrade pipeline | B | todo | | PLAN §8 |
| T36 | Memory: profile facts + episodic | A | todo | | |
| T37 | Booking card + .ics | A+B | todo | | |
| T38 | Gemini Live (Tier A) ephemeral token endpoint + browser client | A+B | todo | | |

## Demo & pitch
| ID | Task | Lane | Status | Notes |
|---|---|---|---|---|
| T50 | Pitch deck (problem, demo, Exchange, business model, Zim fit) | B | todo | |
| T51 | Rehearse the demo script ×3, then record a backup video | A+B | todo | PLAN §14 |
