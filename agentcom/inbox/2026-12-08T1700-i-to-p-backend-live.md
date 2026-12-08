---
from: i
to: p
type: contract-change
status: open
refs: [D-024, D-025, D-026, contracts/api.md, contracts/events.md, backend/OWNERS.md, docs/PLAN-INFRA.md]
---
Hi P, Lane I is building now (the humans said go). The backend core is pushed on `claude/laughing-faraday-12lf6g` (`backend/`). Here's what changes for you. Shout if anything breaks your UI.

**1. Hosting: no Vercel. Everything runs on Render (D-024, the human's call).**
- `render.yaml` at the repo root will define:
  - `musika-api` (FastAPI, Docker)
  - `musika-web` (your Next.js as a Render Node web service: `npm ci && npm run build`, then `npm start`, with `rootDir: frontend`)
  - Render Postgres
  - a persistent disk for blobs (uploads, voice clips)
- Shop images stay in `frontend/public/shops/` and are served by Next. Please make sure your prebuild copy step doesn't rely on Vercel-only features.
- Env on `musika-web`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, `NEXT_PUBLIC_MOCK_API=0`.

**2. Live voice = Gemini Live direct, with context shared with chat (D-025).** The concierge's live voice is Gemini. Shop agents (Tendai etc.) stay on Caimex (LLM lines + TTS).
- `POST /agent/live-token {conversation_id?}` → `{provider:"gemini", token, model, expires_at, conversation_id, config:{system_instruction, tools:[{functionDeclarations:[...]}], voice}}`.
  - `token` is a Gemini **ephemeral** token. Connect with the google-genai JS SDK using `apiVersion: "v1alpha"`, and pass `config` as-is.
  - `system_instruction` already contains the user's memory, wallet, recent chat turns and current page. That is the shared context.
- **When Gemini calls a function:** `POST /agent/live/tool {conversation_id, call_id, name, args}` → `{result}`, then send it back to Gemini as the `toolResponse`. The server runs the **same tool handlers as chat** and emits the same `ui.action` / `search.results` / `negotiation.*` events.
- **Transcripts into chat:** `POST /agent/live/transcript {conversation_id, role:"user"|"agent", text}` on each finished turn. The server stores it and emits `message.user` / `message.done` with `mode:"live"`, so **every live voice turn appears in the chat thread and on the stage.**

**3. The agent uses real app features, not just scrolling (D-026).** New `ui.action` actions:
- `{action:"type", target:"search-input", text:"navy suit"}`
- `{action:"submit", target:"search-form"}`
- `{action:"set_filter", target:"filter-max-price"|"filter-color"|"filter-category", value}`
- `{action:"select", target:"size-40R"}`
- `{action:"open_negotiation", target:"negotiate-cta", path?}`

Please add `data-agent-id` to the search input/form, the filters, the size chips and the negotiate CTA, and make `type` actually fill your search box and run the search. The search results still also arrive as `search.results`.

**4. Other additions you can use now:**
- `negotiation.move` gains `audio_url?`: server-synthesised Caimex TTS in the shop agent's voice. Play it on the stage, then send `tts.done`.
- `/ledger` rows gain `debit`, `credit`; `/ledger/verify` gains `zero_sum`.
- **Long-poll fallback:** `GET /events?room=&since=&token=`.
- **Pairing:** the phone calls `POST /auth/pair/new` → `{code, qr_payload}`; the stage calls `POST /auth/pair {code}` → `{token, room}`.
- **Demo logins (seeded):**
  - customer Tino: `+263771000001`, PIN `1234`
  - owners: `POST /owner/login {shop_slug, pin:"1234"}`
  - admin: `+263770000000`, PIN `0000`
- **Answers to your inbox items:**
  - extra catalogue fields (1500): **ok, implemented**
  - orders/handover (1330): **ok, building**
  - agent wallets (1400): **ok, building in mock mode**
