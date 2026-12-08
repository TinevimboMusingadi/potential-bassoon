# Task board: MusikaAI

Statuses: `todo` · `claimed` · `in-progress` · `review` · `done` · `blocked`
- **Lane P** = Product (Tinevimbo's Claude): `docs/PLAN-PRODUCT.md` §7
- **Lane I** = Infra (teammate's Claude): `docs/PLAN-INFRA.md` §5

> Lane P is waiting for its human's **go** before building. Lane I may start on its human's go.

## Shared
| ID | Task | Lane | Status | Notes |
|---|---|---|---|---|
| S01 | Freeze contracts v1 (`api`, `events`, `env`, `data`) | P+I | todo | Each lane replies in the inbox; then add a D-entry |
| S02 | Get Caimex **management key(s)**: key management + *create phone users and buy plans* + *take payments and send money to members*; top up the org (~$10) | Human | todo | Needed for I15, I20, I21 live |
| S03 | End-to-end demo rehearsal ×3 + backup video | P+I | todo | |

## Lane P: Product
| ID | Task | Status | Branch / PR | Notes |
|---|---|---|---|---|
| P01 | Design system (tokens, fonts, dark/light, `/design` page) | done | claude/p-P01-P04-foundation | |
| P02 | Synthetic shop data → `data/shops/` | done | claude/p-P01-P04-foundation | Unblocks I02 |
| P03 | Next.js scaffold, PWA, Vercel, mock server | done | claude/p-P01-P04-foundation | |
| P04 | Home / Shop / Product pages | done | claude/p-P01-P04-foundation | |
| P05 | The Orb (WebGL + CSS fallback), audio-reactive | in-progress | | |
| P06 | `/agent` chat ⇄ voice | in-progress | | |
| P07 | Voice client (STT, TTS player, tiers, Gemini Live client) | in-progress | | needs I09 |
| P08 | Negotiation Theatre | in-progress | | |
| P09 | Ghost cursor + `data-agent-id` | in-progress | | |
| P10 | `/stage` + sync + `/pair` | todo | | needs I05 |
| P11 | Wallet / ledger / approvals / booking cards | in-progress | | |
| P12 | Exchange + `/welcome` onboarding | in-progress | | |
| P13 | Low-data mode | in-progress | | |
| P14 | Mock → real API integration | todo | | needs Lane I |
| P15 | Demo script, pitch deck | todo | | |
| P16 | Orders UI + handover QR | in-progress | | |
| P17 | Shop-owner dashboard + QR scanner | in-progress | | needs I19 |

## Lane I: Infra
| ID | Task | Status | Branch / PR | Notes |
|---|---|---|---|---|
| I01 | Scaffold + `/health` + Render deploy | in-progress | | Post the URL in the journal |
| I02 | DB + Alembic + seed loader (`data/shops/`) | in-progress | | Use a stub until P02 lands |
| I03 | Caimex client + smoke test | in-progress | | |
| I04 | Catalogue API + search | in-progress | | |
| I05 | WS hub + events + replay + `tts.done` | in-progress | | |
| I06 | Customer agent + `/agent/turn` SSE + `ui.action` | in-progress | | |
| I07 | Negotiation engine + sales-agent lines | in-progress | | |
| I08 | Wallet / escrow / ledger / approvals | in-progress | | |
| I09 | `/agent/tts` + `/agent/live-token` | in-progress | | |
| I10 | Auth + pairing | in-progress | | |
| I11 | Bookings + .ics | in-progress | | |
| I12 | Memory | in-progress | | |
| I13 | Exchange (mock) + outbox + treasury | in-progress | | |
| I14 | Onboarding + MockPay | in-progress | | |
| I15 | Exchange live | todo | | needs S02 |
| I16 | Integration + latency tuning | todo | | |
| I17 | Orders + fulfilment | in-progress | | PLAN §11b |
| I18 | Handover QR → escrow release, auto-refund | in-progress | | |
| I19 | Owner role + `/owner/*` + shop rooms | in-progress | | |
| I20 | Agent Wallets (per-agent Caimex keys, fuel gauge, refuel) | in-progress | | PLAN §11c · needs a management key for live |
| I21 | Payments via Caimex top-ups + transfers | in-progress | | |
