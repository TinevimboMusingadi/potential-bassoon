# REST API: contract v0.1 (DRAFT; freeze in T00)

- **Base:** `NEXT_PUBLIC_API_URL` (local `http://localhost:8000`).
- **Auth:** `Authorization: Bearer <jwt>`, from `/auth/login`.
- **Errors:** `{"error":{"code":"string","message":"string"}}` with a proper HTTP status.
- **Units:** money is integer AIT unless a field ends in `_usd` (decimal string).

## Auth & onboarding
| Method | Path | Body → Response |
|---|---|---|
| POST | `/auth/login` | `{phone, pin}` → `{token, user:{id,name,phone}}` |
| POST | `/auth/pair` | `{code}` → `{token, room}` (QR pairing for `/stage`) |
| POST | `/onboard` | `{phone, name}` → `{user, caimex:{status, credentials_sent}}` |
| POST | `/onboard/resend` | → `{credentials_sent}` |

## Catalogue
| Method | Path | Response |
|---|---|---|
| GET | `/shops` | `[{id, slug, name, tagline, logo_url, theme_color, agent_name, voice_id}]` |
| GET | `/shops/{slug}` | `{shop, products:[ProductCard]}` |
| GET | `/products/search?q=&max_price=&category=&color=` | `{products:[ProductCard]}` |
| GET | `/products/{id}` | `{...ProductCard, description, sizes[], images[]}`. **`floor_price` is never returned** |

## Agent
| Method | Path | Notes |
|---|---|---|
| POST | `/agent/turn` | `{conversation_id?, text, mode:"chat"\|"voice", net:"normal"\|"low"}` → **SSE**: `event: delta {text}` · `event: tool {name,args}` · `event: done {message_id, conversation_id}`. Everything is also broadcast over WS |
| POST | `/agent/tts` | `{text, voice_id}` → `audio/mpeg`. Not called in low-data mode |
| POST | `/agent/live-token` | → `{token, model, expires_at}`: Gemini Live ephemeral token (Tier A) |

## Negotiation & money
| Method | Path | Body → Response |
|---|---|---|
| POST | `/negotiations` | `{product_id, max_budget}` → `{negotiation_id}` (moves stream over WS) |
| POST | `/negotiations/{id}/human` | `{instruction}` → `{ok}` |
| POST | `/approvals/{kind}/{ref_id}` | `{decision:"approve"\|"reject"}` → `{ok}`. One endpoint for escrow and exchange |
| GET | `/wallet` | `{balance, held}` |
| GET | `/ledger?limit=20` | `[{n, ts, type, from, to, amount, memo, hash, prev}]` |
| GET | `/ledger/verify` | `{ok, entries, broken_at?}` |
| GET | `/bookings/{ref}.ics` | calendar file |

## Orders & owner
| Method | Path | Body → Response |
|---|---|---|
| GET | `/orders` | `[Order]` (customer) |
| GET | `/orders/{id}` | `Order` + `timeline:[{status, actor, note, ts}]` + `handover:{qr_payload, code6}` (only to the order's customer, only before handover) |
| POST | `/orders/{id}/fulfilment` | `{mode:"pickup"\|"delivery", address?, slot_at?}` → `Order` |
| POST | `/orders/{id}/handover` | **owner/rider auth** `{token}` (from the QR, or `code6`) → `{ok, order, ledger_n}`; 409 if used, wrong shop or cancelled |
| POST | `/orders/{id}/cancel` | → `Order` (refunds escrow) |
| POST | `/owner/login` | `{shop_slug, pin}` → `{token, shop}` |
| GET | `/owner/orders?status=` | `[Order]` |
| POST | `/owner/orders/{id}/status` | `{status:"ready_for_pickup"\|"out_for_delivery"}` → `Order` |
| GET / PUT | `/owner/agent` | `{name, persona, greeting, style, voice_id}` · floor prices via `PUT /owner/products/{id} {floor_price, stock}` (owner only) |
| GET | `/owner/earnings` | `{balance, deals, avg_discount_pct, by_day:[{date, ait}]}` |

`Order = {id, shop:{slug,name}, product:ProductCard, size?, price, fulfilment:"pickup"|"delivery"|null, delivery_fee, address?, slot_at?, status:"placed"|"ready_for_pickup"|"out_for_delivery"|"handed_over"|"cancelled"|"refunded", created_at}`

## Payments & exchange
| Method | Path | Body → Response |
|---|---|---|
| POST | `/payments/topup` | `{usd, method:"ecocash", msisdn}` → `{invoice_id, status}` |
| POST | `/payments/webhook/paynow` | provider only |
| GET | `/exchange/plans` | `[{slug, name, price_usd, period, is_package, ait_cost}]` |
| POST | `/exchange/quote` | `{plan}` → `{quote_id, ait_cost, price_usd, expires_at}` |
| POST | `/exchange/orders` | `{quote_id}` → `{order_id, status:"held"}`. The approval card follows over WS |
| GET | `/exchange/orders/{id}` | `{order_id, status, plan, ait_cost, error?}` |

## Ops
`GET /health` → `{ok, version, llm:"glm-5.3-flash", exchange_mode:"mock"|"live"}`
