# Lane I journal (Infra: backend · DB · deploy · agent orchestration · money)

Newest entry on top. Template:
```
## 2026-12-08 14:30 · <what this session did>
- Done:
- Next:
- Blocked / needs from P:
```

(no entries yet)

## 2026-12-08 · Infra plan v2 (planning only, nothing built)
- Done: probed Caimex with the team key (`/v1/key` 200, org-paid; all management endpoints 403). Rewrote `docs/PLAN-INFRA.md` as v2: Musika Money Rail (double-entry ledger, 4 rails, treasury), closed-loop demo, Caimex Gateway (mock/live per capability), negotiation maths, Director with audio prefetch, milestones M0–M4.
- Next: humans review v2; then send proposed D-017…D-023 to Lane P via inbox and start I01.
- Blocked: management keys A/B/C (S02) for anything live in M4.

## 2026-12-08 10:40 · Backend built (5 subagents) and deployed on Render
- Done: the whole backend on `claude/laughing-faraday-12lf6g` (draft PR #3). `backend/OWNERS.md` maps the modules, and `backend/NOTES-*.md` has each team's notes. 57 tests pass.
  - core: auth, WS hub, double-entry ledger, catalogue
  - commerce: escrow, approvals, orders, handover QR, owner
  - voice: Gemini Live ephemeral token + live tool bridge + transcripts in the chat; Caimex TTS/STT
  - agents: concierge tool loop (real search box typing + filters), negotiation engine + Director with `audio_url`
  - money rail: mock/live Caimex gateway, exchange, fuel, treasury, outbox
- Live-verified:
  - Gemini Live heard "find me a navy suit", called `search_catalog` and answered with the real product.
  - A haggle with Tendai settled at 360, then escrow → approve → order + handover code.
- **Render (free plan, frankfurt):**
  - API: https://musika-api-onka.onrender.com (`/health`, `/docs`, and **`/console`**, a test UI on the real APIs)
  - Web: https://musika-web-g9j9.onrender.com (built from my branch, with `NEXT_PUBLIC_MOCK_API=0`)
  - Postgres `musika-db` exists but isn't wired yet; the API runs on SQLite for now and resets on restart.
- Next: humans set the secrets in the dashboard; wire Postgres; Lane P merges wave-2 and points it at the API.
- Blocked: Caimex management keys (S02) for anything live in the money rail.

## 2026-12-09 · Lane I · post-win wave ("full app")
We won the hackathon. Next: a full public presentation. This wave is driven by the Lane I lead with 4 parallel subagents. Each owns its own files, and the lead commits.
- **Done (lead):** the demo customer is now **Tine**, with **5,000 AIT** welcome. Live voice moved to `gemini-4-live` (tested: tool call in 0.8 s). `MODEL_LIVE` was set on Render.
- **CATALOG:** ~6 new shops (phones/laptops, wearables, cars, fabrics, home electronics, beauty/gaming), photoreal Zimbabwean agent portraits via `gemini-3.1-flash-image`, and code-switching personas.
- **AGENTSTORE:** the developer-built AI agents marketplace: `/agent-store`, `/developer`, buy with AIT through approval + ledger, an active agent that skills up the concierge (`agentstore/hooks.py`).
- **AGENTUX:**
  - Stop: chat, voice and negotiation (`POST /negotiations/{id}/stop`).
  - The shop owner can intervene live: `POST /owner/negotiations/{id}/human`, with code-clamped rules.
  - Richer English/Shona code-switching.
  - Markdown in chat.
  - Pending approvals survive a reload: `GET /approvals?status=pending`.
- **UIPOLISH:** hydration #418, the Agent Store nav link, a rich dynamic home (categories, "Meet the agents"), search categories from the data, the pair-a-screen button, and a build that no longer needs the API to be awake.
- **Next:** integrate, run Playwright e2e, take screenshots, update PR #3 (with screenshots), deploy.
- **2026-12-09, done:** the wave is integrated and pushed, and PR #3 has been updated with screenshots (`docs/screenshots/2026-12-09/`).
  - Commits: catalogue d66a688 (new-shop prices rescaled ÷50 to the demo AIT scale), agent store d8807ac, agent UX 2effb81, UI polish 80b3a77.
  - Results: 70 backend tests pass; the production build passes; the integrated Playwright run had 0 page errors.
  - Still open: B7 (double haggle), `/agent?shop=` is ignored, no developer cash-out, `agentcom/contracts/events.md` needs the `agentstore.*` events, `approval kind=agent`, and `negotiation.ended` (inbox note to Lane P pending).
