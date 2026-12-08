# WebSocket events: contract v0.1 (DRAFT; freeze in T00)

Connect: `WS {API}/ws?room=user:{user_id}&token={jwt}&since={last_event_id?}` (owners connect with `room=shop:{shop_id}`)
The server first replays any events after `since`, then streams live events.

**Client → server messages:**
- `{"type":"ping"}` → `pong`
- `{"type":"tts.done","negotiation_id","seq"}`: the stage finished speaking a move, so the engine can send the next one. The engine falls back to a timeout.
- `{"type":"net.mode","mode"}`
- `{"type":"hello","device":"phone"|"stage"}`

**Envelope (every event):**
```json
{ "id": 1042, "type": "negotiation.move", "room": "user:u_123", "ts": "2026-12-08T14:30:01Z", "data": { } }
```
- `id` is monotonic per room. Clients keep the last one to use as `since`.
- **All amounts are integer AIT.**

## Conversation
| type | data |
|---|---|
| `message.delta` | `{conversation_id, message_id, role:"customer_agent"\|"store_agent", agent_id, text_delta}` |
| `message.done` | `{conversation_id, message_id, role, agent_id, text, voice_id?}` |
| `message.user` | `{conversation_id, message_id, text, mode:"chat"\|"voice", device}`, echoed so the other device shows it |
| `search.results` | `{query, products:[ProductCard]}` |

## Computer use (ghost cursor)
| type | data |
|---|---|
| `ui.action` | `{action:"navigate"\|"scroll_to"\|"highlight"\|"click"\|"open_stage"\|"show_compare", target:string, path?:string, say?:string, ms?:number}` |

`target` is a DOM `data-agent-id`, for example `shop-harare-tailoring`, `product-ht-p01` or `wallet`. Lane P adds these attributes to elements.

## Negotiation
| type | data |
|---|---|
| `negotiation.started` | `{negotiation_id, product:ProductCard, shop:{id,slug,name,agent_name,voice_id,theme_color}, max_budget}` |
| `negotiation.move` | `{negotiation_id, seq, actor:"buyer"\|"seller", move:"OPEN"\|"ASK"\|"OFFER"\|"COUNTER"\|"ACCEPT"\|"WALK"\|"ASK_HUMAN", amount:int\|null, text, voice_id}` |
| `negotiation.human` | `{negotiation_id, instruction, new_max_budget?}` |
| `negotiation.settled` | `{negotiation_id, status:"settled"\|"walked", final_price?, saved?}` |

## Money
| type | data |
|---|---|
| `wallet.updated` | `{balance, held}` |
| `escrow.locked` | `{escrow_id, negotiation_id, amount}` |
| `escrow.released` / `escrow.refunded` | `{escrow_id, amount, ledger_n}` |
| `approval.requested` | `{kind:"escrow"\|"exchange", ref_id, amount, summary}`: show the approve card; the voice word is "approve" |
| `order.updated` | `{order:Order}` (see api.md). Sent to the customer's room **and** to the shop room `shop:{shop_id}` |
| `handover.completed` | `{order_id, amount, shop_id, ledger_n}`: drives the "seal" animation on both screens |
| `agent.fuel` | `{agent_type:"sales"\|"customer", agent_ref, remaining_usd:string\|null, can_spend, cost_usd_last?:string}`: emitted after each agent call (throttled to 1/5 s) and after a refuel |
| `booking.created` | `{booking_id, ref, shop_name, starts_at, kind}` |
| `payment.paid` | `{invoice_id, usd, ait}` |
| `exchange.status` | `{order_id, plan:{slug,name,price_usd}, ait_cost, status:"quoted"\|"held"\|"purchasing"\|"completed"\|"failed"\|"refunded", error?}` |
| `caimex.account` | `{status:"created"\|"pending_sign_in"\|"active"\|"exists_elsewhere", credentials_sent}` |

## System
| type | data |
|---|---|
| `presence` | `{devices:[{id,label:"phone"\|"stage"\|"laptop"}]}` |
| `net.mode` | `{mode:"normal"\|"low"\|"offline", device}`, sent by the client and fanned out |
| `error` | `{code, message, retry?}` |

## Shared shapes
```ts
type ProductCard = { id: string; shop_id: string; title: string; price: number; color?: string;
                     image_url: string; thumb_url: string; rating?: number }
```
