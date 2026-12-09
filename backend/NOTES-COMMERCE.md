# COMMERCE team notes (Lane I)

Files: `app/money/{escrow,router,orders,owner,bookings,approvals}.py`, `tests/test_commerce_flow.py`.
`main.py` already includes `app.money.router.router`; it mounts the approvals/orders/owner/bookings sub-routers.

## Lead must wire
1. **Auto-refund job:** in `app/main.py` add
   ```python
   from app.money.orders import auto_refund_loop
   BACKGROUND.append(auto_refund_loop)
   ```
   Every 60 s it cancels and refunds `placed`/`ready_for_pickup` orders whose `expires_at` (approval + 48 h) has passed.
   `out_for_delivery` orders are deliberately not auto-refunded, because a rider is already en route.
2. No model changes were needed. The existing `Order.handover_hash`, `code6_hash`, `handover_used` and `expires_at` are enough.

## Endpoints
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/wallet` | user | `{balance, held}` |
| GET | `/ledger?limit=20` | user | wallet+held entries (owners also get `shop:{id}:wallet`), `entry_public` shape |
| GET | `/ledger/verify` | public | `{ok, entries, zero_sum, broken_at}` |
| POST | `/approvals/{kind}/{ref_id}` | the approval's user | `{decision}`. escrow approve → `{ok, status, order_id, booking}`; reject → refund. Repeating the same decision is idempotent; a different decision → 409 `already_decided`. `exchange` → `exchange.on_approval` (501 `not_implemented` until RAIL lands) |
| GET | `/orders` | customer | `[Order]`, newest first |
| GET | `/orders/{id}` | customer, or the shop's owner/admin | Order + `timeline`; `handover {qr_payload, code6, expires_at}` only for the customer and only while open |
| POST | `/orders/{id}/fulfilment` | customer | `{mode, address?, slot_at?}`; only while `placed` → Order |
| POST | `/orders/{id}/handover` | owner (admin: any shop) | `{token}` accepts the full `musika://handover/<id>.<tok>`, `<id>.<tok>`, the bare token, or code6 → `{ok, order, ledger_n}`. 409 codes: `bad_token`, `wrong_shop`, `used`, `cancelled`, `expired` |
| POST | `/orders/{id}/cancel` | customer | before handover → refund; final status `refunded` (timeline: cancelled, refunded) |
| GET | `/owner/orders?status=a,b` | owner | `[Order]` |
| POST | `/owner/orders/{id}/status` | owner | `ready_for_pickup` (from placed), `out_for_delivery` (from placed/ready); else 409 `bad_transition` |
| GET/PUT | `/owner/agent` | owner | `{name, persona, greeting, style, voice_id, title}`; style ∈ firm/friendly/flexible |
| GET | `/owner/products` | owner | **the only response with `floor_price`** (own shop only) |
| PUT | `/owner/products/{id}` | owner | `{floor_price?, stock?}`; 0 < floor < list_price → `{ok:true}` |
| GET | `/owner/earnings` | owner | `{shop, balance, deals, avg_discount_pct, by_day:[{date, ait}]}` |
| GET | `/bookings/{ref}.ics` | public by random ref | text/calendar VEVENT |

Admins may call `/owner/*` with `?shop=<slug>`.

## Design choices
- **Handover secrets are derived, not stored.** `token = b64url(HMAC(jwt_secret, "handover:"+order_id))[:22]` and `code6 = HMAC(jwt_secret, "code6:"+order_id) mod 10^6`. The DB stores only their sha256. GET `/orders/{id}` recomputes them for the customer. Single use comes from `handover_used`. Caveat: if `JWT_SECRET` rotates, older open orders show a QR that no longer verifies, so don't rotate it mid-demo.
- **Money atomicity:** every state change that moves money (approve/reject, fulfilment fee, handover, cancel, auto-refund) runs inside one `ledger_tx()`, together with the order/escrow/approval rows. That also serialises double taps. Events are published after commit.
- **Escrow helpers** (`escrow.py`): `lock_for_negotiation` (idempotent per negotiation), `release(escrow_id)`, `refund(escrow_id, reason)`, plus the in-transaction variants `release_in` and `refund_in`.
- **Commission** = `round(Order.price * commission_rate)` (3% of 320 = 10, so the shop gets 310). It is charged on the goods price only. The delivery fee goes to the shop in full.
- **Delivery fee:** `DELIVERY_FEE` wallet→held for `shop.delivery_fee_ait`, added to `escrow.amount` and `order.delivery_fee`. Switching back to pickup refunds it (`ESCROW_REFUND`).
- **Order creation on approve:** `size` is taken from a `{"size": ...}` entry in `negotiation.extras` if one exists. The Booking is a fitting call (`policies.fitting_call_minutes`) when the shop has one, otherwise a 15-min call. It is set for the next day at 08:00 UTC (10:00 Harare). Its ref looks like `MK-XXXXXX`. `booking.created` goes to the user room.
- **Events:** `escrow.locked`, `wallet.updated`, `approval.requested` (lock); `order.updated` (user and shop rooms); `escrow.released` (both rooms); `handover.completed` (both rooms); `escrow.refunded` and `wallet.updated` (refunds); `booking.created`.
- The `code6` brute-force surface is small: it needs owner auth for the same shop and a known order id. Rate limiting is a later hardening item.

## Tests
`tests/test_commerce_flow.py` (9 tests): the full flow (320 → shop +310, revenue +10, verify ok and zero_sum), idempotent/conflicting approvals, reused QR → 409 `used`, code6 handover with delivery fee, cancel and reject refunds, wrong-shop owner → 409, insufficient funds, auto-refund, owner agent/products, the exchange delegation, and `floor_price` absent from every customer-facing response.
