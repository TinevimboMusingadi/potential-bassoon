# AGENTSTORE notes

The AI Agent Store: developers list agents, customers buy them with AIT (approval only by a human tap) and switch one on for their concierge.

## Files
- `app/agentstore/models.py`: `AgentListing`, `AgentPurchase` (tables `agent_listings`, `agent_purchases`, made by create_all because `app.main` imports the router).
- `app/agentstore/service.py`: purchase state machine and money. `on_approval()` is the only code that moves AIT for the store.
- `app/agentstore/router.py`: endpoints (below).
- `app/agentstore/hooks.py`: `active_agent_addon(user_id)` for the concierge.
- `app/agentstore/seed.py`: 4 studios, 10 agents, idempotent (upsert by slug).
- `tests/test_agentstore.py`.

## Minimal edits outside my package
- `app/main.py`: import `agentstore_router` and include `agentstore_router.router`.
- `app/db/seed.py`: `seed()` calls `seed_agentstore()` and merges its counts into the result.
- `app/money/approvals.py`: `kind == "agent"` is sent to `app.agentstore.service.on_approval`.
- `app/money/ledger.py`: ledger type `AGENT_SALE` and `acct.developer(user_id)`, which gives `dev:{user_id}:wallet`.

## Endpoints
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/agent-store?category=&q=` | none | `{agents:[...], categories:[...]}`. Featured agents first, then by installs. |
| GET | `/agent-store/{slug}` | none | Public listing. |
| POST | `/agent-store/{slug}/buy` | user | Creates `AgentPurchase(pending)` and `Approval(kind="agent", ref_id=purchase_id)`, then publishes `approval.requested {kind:"agent", ref_id, amount, summary, agent_slug}`. **No AIT moves.** Repeating the call while pending returns the same approval. Errors: 402 `insufficient_funds`, 409 `already_owned`, 409 `own_agent`. |
| POST | `/approvals/agent/{purchase_id}` `{decision}` | the buyer | Approve: in one `ledger_tx`, `AGENT_SALE` buyer wallet → `dev:{dev}:wallet` (price − 3%) and `COMMISSION` buyer wallet → `platform:revenue` (3%, `settings.commission_rate`). The purchase becomes `installed` (monthly plans expire after 30 days), installs go up by 1, then events `wallet.updated`, `agentstore.purchased` (buyer) and `agentstore.sale` (developer). Reject: nothing moves. The call is idempotent; a conflicting decision gives 409. |
| GET | `/me/agents` | user | `{agents:[purchase+agent], active: slug or null}` |
| POST | `/me/agents/{slug}/activate` | user | One active agent per user. Returns 403 `not_owned` if the user has not bought it. Publishes `agentstore.activated`. |
| POST | `/me/agents/deactivate` | user | Turns off the active agent. |
| POST | `/developer/agents` | user | Any signed-in user can publish; that makes them a developer. Returns the listing, including its own `system_prompt_addon`. |
| GET | `/developer/agents` | user | `{agents:[...+sales, gross_ait, earnings_ait, system_prompt_addon], sales, gross_ait, earnings_ait (dev account balance), account, commission_rate}` |
| PUT | `/developer/agents/{slug}` | the developer (or an admin) | Partial update, including `status`: published, draft or hidden. |

The price is always `AgentListing.price_ait`, copied into `AgentPurchase.amount` when the purchase is created. It never comes from an LLM. `system_prompt_addon` appears in no public response or event. It is returned only to its developer and to `hooks.active_agent_addon`. The tests check this.

## Concierge hook (already wired by AGENTUX)
`app/agents/prompts.py::installed_skills_block(user_id)` already imports `app.agentstore.hooks.active_agent_addon` and appends the addon to `concierge_system_prompt`, so nothing more is needed. The hook returns `{name, slug, developer_name, system_prompt_addon, voice_id}` or `None`. It never raises. `hooks.addon_prompt_block(addon)` is an optional ready-made section that restates the money and price rules.
**Not yet wired (for the lead or AGENTUX):** `voice_id` (e.g. use `addon["voice_id"]` for TTS when it is set).

## Contract follow-ups (need an inbox message and a DECISIONS.md entry, which the lead does because I don't run git)
- `agentcom/contracts/events.md`: `approval.requested.kind` gains `"agent"`. There are also new events: `agentstore.purchased {purchase_id, slug, name, amount, ledger_n}`, `agentstore.sale` (to the developer) and `agentstore.activated {slug|null}`.
- `frontend/src/realtime/events.ts` (owned by AGENTUX) has `kind: z.enum(["escrow","exchange"])`, so agent approvals don't show in the concierge thread. The store page shows its own approval card and is not affected. Add `"agent"` there to show it in chat too.
- Developer earnings sit in `dev:{user_id}:wallet`. There is no cash-out or transfer path for it yet. That belongs to RAIL's cash-out flow, and a human must approve it.

## Seeded studios (stage logins, PIN 1234)
Mbira Labs +263776000001, Kopje Code +263776000002, Chimurenga AI +263776000003, Victoria Falls Digital +263776000004.
