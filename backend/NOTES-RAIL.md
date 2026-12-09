# RAIL team notes: the Musika Money Rail

Files (RAIL-owned): `app/services/caimex/{base,keys,provisioning,payments}.py`, `app/money/{fuel,exchange,treasury,outbox,payments_flow,rail_router}.py`, `tests/test_rail_*.py`.

Tests: `cd backend && .venv/bin/pytest -q tests/test_rail_*.py tests/test_core.py`. These run in mock mode with no network. `RUN_LIVE=1` adds one live `GET /api/v1/key` test.

## Action for the lead
1. **Register the outbox worker** in `app/main.py`. Without it, approved exchanges stay `held` and background top-up polling never runs. The worker can't register itself, because `main` imports the routers before `BACKGROUND` exists.
   ```python
   from app.money.outbox import outbox_loop
   BACKGROUND.append(outbox_loop)
   ```
2. **Additive schema/settings I added** (please keep them):
   - `db/models.py`: a new table, `CaimexMember` (`caimex_members`: user_id, email, member_id). It caches the org-member id found by email. I used a new table rather than a `users` column, so the existing `local.db` needs no migration.
   - `config.py`: `exit_daily_count=2`, `exit_daily_usd=20`, `exit_global_daily_usd=200`, `exchange_quote_ttl_s=600`, `mock_topup_delay_s=3.0`, `fuel_default_budget_usd="2.00"`, `fuel_live_probe=True`.
3. The ledger types used are `EXCHANGE_HOLD`, `EXCHANGE_BURN` (plan), `FUEL_BURN` (fuel), `CASHOUT_BURN` (credit), `EXCHANGE_SPREAD`, `EXCHANGE_REFUND` and `MINT`. All of them already exist in `ledger.TYPES`.

## Interfaces for other teams
| Function | Who calls it |
|---|---|
| `fuel.get_agent_key(agent_type, agent_ref) -> str` | AGENTS `llm.py`. In mock keys mode it returns the shared `CAIMEX_API_KEY`. In live mode it mints `musika:{type}:{ref}` on first use: workspace-owned, $2.00 monthly, allowed models = agent + fallbacks + tts + embed + stt, 60 rpm. The key is stored Fernet-encrypted. If minting fails, it falls back to the shared key and logs an error. |
| `fuel.record_cost(agent_type, agent_ref, cost_usd)` | AGENTS `llm.py`. It never raises. It adds to `agent_keys.spent_usd` and emits `agent.fuel` at most once per 5 s per agent (`sales` → `shop:{slug}`, `customer` → `user:{id}`). |
| `fuel.fuel_status(type, ref)` | `{agent_type, agent_ref, budget_usd, spent_usd, remaining_usd, can_spend, mode, source, shared_key?}`. In mock mode the `shared_key` field is the REAL gauge of the team key (`GET /api/v1/key`, cached 30 s). |
| `exchange.on_approval(ref_id, decision, user_id)` | COMMERCE `/approvals/exchange/{ref}`, which is already wired. Approve = HOLD + queue the job. It is idempotent. It raises `ApiError` with 402 `insufficient_funds`, 410 `quote_expired`, 429 `exit_limit` or 503 `exchange_paused`. |
| `exchange.quote_preview(user_id, plan=None)` | AGENTS `exchange_quote` tool. Read-only. Returns `{balance, plan, ait_cost, can_afford, exits_paused, caimex_status, plans}`. |
| `base.arm_chaos(spec)` / `consume_chaos(op)` / `armed_chaos()` / `clear_chaos()` | PLATFORM `/admin/demo/chaos`. `spec` looks like `"provisioning.purchase:402"` (several can be comma-separated). Each armed failure is used once. `MOCK_FAIL` env arms them at start. Ops are named `{module}.{method}`: `provisioning.{list_plans,create_user,resend_credentials,purchase,get_user}`, `payments.{lookup_member,start_top_up,get_top_up,transfer}`, `keys.{create_key,patch_key,delete_key}`. |
| `outbox.enqueue(session, kind, payload, reference)`, `register(kind, handler, on_fail)`, `run_job(id)`, `run_pending_once()`, `outbox_loop()` | A generic job runner with 5 attempts and 1/2/4/8 s backoff. Use `RetryLater` and `PermanentError` to control retries. A non-retryable `CaimexError` (4xx except 429) fails at once and runs `on_fail`. |
| `treasury.snapshot()`, `can_exit(usd)`, `adjust_mock_balance(delta)` | Treasury reads and the exit guard. |

**Mock rehearsal hooks:**
- **Phones:**
  - ending `0409` → 409 `account_exists`
  - ending `0503` → 503 (SMS down; the job stays queued)
  - ending `0000` → `credentials_sent:false`
- **Top-up numbers:** an msisdn ending `0402` is declined.
- **Member lookup:** emails ending `@nonmember.test` get 404.

## Endpoints
- `GET /exchange/plans` → `[{slug, name, price_usd, period, is_package, ait_cost}]`
- `POST /exchange/quote {kind:"plan"|"credit"|"fuel", plan?, ait?, agent_ref?, agent_type?, email?}` → `{quote_id, kind, ait_cost, usd, price_usd?, plan, agent_ref, expires_at}`
  - Plan: `ait = ceil(price/AIT_USD×1.05)` (Starter $5 → 525 AIT).
  - Credit/fuel: `usd = ait×AIT_USD×0.95`, rounded down to the cent.
  - Owners exit from `shop:{id}:wallet`; everyone else from their own wallet.
  - `credit` is for owners only and needs an email (pass `email` once).
- `POST /exchange/orders {quote_id}` → `{order_id (= quote_id), status:"approval", approval:"pending", ...}` and publishes `approval.requested {kind:"exchange", ref_id, amount, summary}`.
  - **Deviation from api.md:** the contract says `status:"held"`. Here **nothing is held until the human approves**, as the task asked. Lane P should show the approve card on `approval.requested`.
- `GET /exchange/orders/{id}` → `{order_id, kind, status, plan?, ait_cost, usd, error?, caimex_ref, ...}`
- `GET /exchange/preview` → the same as `quote_preview`.
- `GET /agents/fuel?agent_type=&agent_ref=`. Defaults: an owner gets their shop's sales agent; a customer gets their own concierge.
- `POST /agents/{type}/{ref}/refuel {ait}`. The tap is the approval. It runs quote → order → approve → hold → execute inline and returns the order plus `fuel`.
- `POST /payments/topup {usd, method:"ecocash", msisdn}` → `{invoice_id, status:"pending", usd, ait, checkout_url?, message}`
- `GET /payments/invoices/{id}`. This polls the provider. On `completed` it mints `MINT treasury:backing → user wallet` exactly once (`ref` = invoice id, `caimex_ref` = top-up reference), then sends `payment.paid {invoice_id, usd, ait}` + `wallet.updated`. An outbox job `topup_poll` also polls every 2 s for up to 15 min.
- `POST /onboard {phone, name}` → `{user, caimex:{status, credentials_sent}}`. The `caimex_user` job is tried inline. A 503 stays queued (status `queued`). A 409 gives `exists_elsewhere`. It publishes `caimex.account`. `POST /onboard/resend` → `{credentials_sent}`.
- `GET /admin/treasury` (admin) → `{caimex_balance_usd, reserved_usd, available_usd, circulating_ait, circulating_usd, backing_ok, low_watermark_usd, exits_paused, source, mode, recent_caimex_audit[20]}`. `PUT /admin/treasury {caimex_balance_usd, reserved_usd?}` works in mock mode only.

**Exchange states:**
- Main path: `quoted → approval → held → purchasing → completed`.
- Failure path: `failed → refunded`.
- Side exits: `rejected`, `expired`.

`purchasing` is PLAN-INFRA's EXECUTING; I kept the word from events.md. The `exchange.status` event is `{order_id, kind, plan?, ait_cost, usd, status, agent_ref?, error?}`. It goes to `user:{id}`, and also to `shop:{id}` for shop-account exits.

**Guards** (checked on quote, order and approve):
- A treasury with `available − usd < TREASURY_LOW_WATERMARK_USD` gives 503 `exchange_paused`.
- 2 exits and $20 per user per day, and $200 global per day.

The backing invariant is reported (`backing_ok`) and logged after mints, but it does not block anything: promo AIT is unbacked by design.

**Mock treasury:** mock pay-ins add to the admin-set balance, and completed exits subtract from it. In live mode the balance comes from `GET /api/v1/organization/balance`, cached 60 s and re-read before every exit.

## Flipping each capability to live (env on Render; never in git)
| Capability | Env | Key needed (human task S02) |
|---|---|---|
| Per-agent keys + refuel (`PATCH budget_limit`) | `AGENT_KEYS_MODE=live` | `CAIMEX_KEYS_MGMT_KEY` (mgmt key A) + `KEY_ENCRYPTION_SECRET` (any long random string, or a Fernet key). **Never change it after keys exist**, or the stored keys can't be decrypted. |
| Plans, phone users, purchases | `EXCHANGE_MODE=live` | `CAIMEX_MGMT_KEY` (mgmt key B: *Can create phone users and buy plans*) + a topped-up org wallet |
| Top-ups, transfers (cash-out), live org balance | `PAYMENTS_PROVIDER=caimex` | `CAIMEX_PAYMENTS_KEY` (mgmt key C: *Can take payments and send money to members*). The owners must be **org members**, and the user needs `email` set (the quote's `email` field does it). Phone-only customers then get 400 `member_required` on top-up, so keep `mock` for them or add a per-user rule. |

The capabilities are independent, so you can flip one at a time. Every live management call is audited in `caimex_audit`, recording module, method, path (without the query), status, reference, latency and mode. Keys and bodies are never logged.

## Verified live today (2026-12-08)
- `GET /api/v1/key` with the team key → 200.
  - `paid_by: organization`, org "Tinevimbo Musingadi's Organization".
  - `can_spend: true`, `remaining: null` (no key budget).
  - `data.usage: "10.75"`.
  - Label `hallucination_key`, no rpm limit, no model restriction.
- `GET /api/v1/provisioning/plans` with the team key → 403 "Valid management key required". This comes through as a clean `CaimexError(403)`.

## Open items / what the humans must provide
- Management keys A, B and C, the org wallet top-up, the owner emails as org members, and a fresh phone number (PLAN-INFRA §12).
- **V1:** check that a workspace-owned key minted with a budget reports `limit_remaining` on `GET /v1/key`. The fuel code reads `remaining`, falling back to `data.limit_remaining`.
- **V4:** the real plan slugs and prices. The mock plans (starter $5, builder $15, boost-1 $2 package) are illustrative.
- The response shape of `GET /api/v1/organization/balance` is undocumented. `payments.parse_balance` accepts `balance_usd` / `available_usd` / `balance` / `amount_usd` / `amount`. `payments.org_balance()` also returns `raw_keys`, which shows the real shape once live.
- Plans don't renew themselves, so a renewal reminder (`GET users/{id}` → `current_period_end`) is not built yet.
- `paynow` as a provider returns 501.
