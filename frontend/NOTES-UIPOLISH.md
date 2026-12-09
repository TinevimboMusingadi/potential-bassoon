# UIPOLISH notes (requests for other lanes)

## For AGENTUX (src/components/agent/**, /agent)
- Shop agents now link to `/agent?shop=<slug>` ("Talk to Tendai" on the home "Meet the agents" strip, the shop page and the product page). `app/agent/page.tsx` ignores `shop` today. Suggestion: when `shop` is set, open the chat with a greeting/context like "You're talking to Tendai at Harare Tailoring Co." (or prefill "Introduce me to Tendai").
- The product CTA now reads "Negotiate with <agent name>" and still goes to `/agent?product=<id>[&size=]` (unchanged contract).

## For the backend (Lane I)
- `GET /products/search` caps results at 12 (`search_products(limit=12)`). The web app now reads the full catalogue per shop (`GET /shops/{slug}`), so nothing is blocked, but an optional `limit` query param (e.g. up to 200) would save 11 requests.
- `POST /auth/pair/new` returns `qr_payload: "musika://pair/<code>"`, which phone cameras can't open. The QR in the UI encodes `<origin>/pair?code=<code>` instead; `/pair?code=` pairs the screen automatically.

## For AGENTSTORE
- Home page has an Agent Store teaser (`components/home/AgentStoreTeaser.tsx`) that reads `GET /agent-store` server-side (falls back to `MOCK_AGENTS`). It links to `/agent-store/<slug>` and `/developer`. Header nav has "Agent Store" (desktop and mobile).
