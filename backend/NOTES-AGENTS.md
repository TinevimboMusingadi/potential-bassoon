# AGENTS team notes (Lane I)

## What's built
| File | What |
|---|---|
| `app/services/caimex/llm.py` | Async Caimex wrapper: `chat`, `stream_chat`, `embed`, `tts`, `stt`, `parse_json`, `OutOfFuel`, `LLMError`, `ChatResult` |
| `app/agents/prompts.py` | Concierge persona ("Musa", voice `nova`), `build_shared_context`, `concierge_system_prompt`, negotiation line prompts |
| `app/agents/handlers.py` | The 11 tools, registered into `tools.TOOLS` at import |
| `app/agents/concierge.py` | The streaming tool loop (`run_turn`) |
| `app/agents/memory.py` | Facts, episodes, retrieval, background fact extraction, `spawn()` helper |
| `app/agents/router.py` | `POST /agent/turn` (SSE), `POST/GET /conversations`, `GET /conversations/{id}/messages` |
| `app/negotiation/engine.py` | Pure, seeded Faratin engine (`Engine`, `Move`, `run_to_end`) |
| `app/negotiation/director.py` | One task per negotiation: lines, TTS, pacing, persistence, settle, escrow lock |
| `app/negotiation/router.py` | `POST /negotiations`, `GET /negotiations/{id}`, `POST /negotiations/{id}/human`, `POST /negotiations/{id}/tts-done` |
| `tests/test_engine.py`, `tests/test_agents_turn.py` | Hypothesis properties (3000 examples) + SSE/tools/director with a fake LLM, plus a live smoke test (`RUN_LIVE=1`) |

## Interfaces other teams use
- **LLM:** `await llm.chat(msgs, agent=("customer", uid) | ("sales", slug), tools=None, json=False, max_tokens=400, timeout=15, model=None, extra_body=None) -> ChatResult(text, message, tool_calls, model, cost_usd, finish_reason)`.
  - `llm.stream_chat(...)` yields `delta {text}`, `tool_call_start`, `tool_call {tool_call}` and finally `done {text, message, tool_calls, model, cost_usd}`. Append `message` unchanged to the history: it keeps `extra_content` / thought signatures.
  - `llm.tts(text, voice, agent=...) -> mp3 bytes` (10 s timeout). `llm.stt(bytes, filename, agent=...) -> str`. `llm.embed(texts, agent=...) -> list[list[float]]`.
  - Key: `fuel.get_agent_key`. Cost: `fuel.record_cost` after every call. Fallback `glm-5.3-flash` → `deepseek-v4-flash` on 5xx/timeout. 429: backoff 1/2/4 s. 402 with "budget" in it → `OutOfFuel`.
- **glm-5.3-flash reasons before it answers, using about 500 completion tokens even for one line.** Give it `max_tokens` ≥ 900. `reasoning_effort: "none"` is ignored, `minimal`/`low` help a little. With `max_tokens=200` you get `content=''` and `finish_reason="length"`.
- **Shared context for Gemini Live:** `await prompts.build_shared_context(user_id, conversation_id, query=None) -> str`. It covers memory facts, episodes, wallet, current page, the shops, and the last 12 messages. VOICE's `live.py` already calls it.
- **Tools:** `handlers.py` registers the tools into `tools.TOOLS`. `app.agents.router` imports it, and `main` imports that router. They emit `ui.action` (type/set_filter/submit/highlight/navigate/scroll_to/click/select/show_compare/open_negotiation; each carries `source`) and `search.results` before they return.
- **Director:**
  - `await director.start_negotiation(user_id, product_id, max_budget, extras_ids, conversation_id)`. It clamps `max_budget` to the wallet balance.
  - `director.ack_tts(nid, seq, user_id)`. The WS `tts.done` handler is registered at import.
  - Test knobs: `DIRECTOR_TIMEOUT_SCALE`, `TTS_ENABLED`, `HUMAN_WAIT_S`, `LOOKAHEAD`, `LINE_MODEL`.

## Behaviour worth knowing
- **Pre-tool narration is dropped.** GLM writes "The user wants X, let me search" as content before a tool call. The concierge holds back up to 160 characters of each hop. If a tool call follows, that text is dropped; otherwise it is streamed.
- **`search_catalog` treats the budget as negotiable.** `max_price` is multiplied by 1.25, so a 400 budget still finds the 450 suit. The tool tells the model this in a `note`. The UI `set_filter` value is that widened cap. It also accepts `suit`/`suits` and widens the search if nothing matches.
- **Engine move order:**
  - The buyer opens (OPEN), then the seller asks the list price (ASK).
  - After that come up to 6 priced moves: buyer OFFER at t = 1, 3, 5 and seller COUNTER at t = 2, 4, 6. The last one is ACCEPT or ASK_HUMAN.
  - The seller's curve aims at the floor rounded **up** to 5, so the exact floor is never spoken unless it is already a multiple of 5.
  - Each counter moves by at least 5 AIT.
  - After an ASK_HUMAN: if the human raises the budget to at least the seller's last ask, the buyer ACCEPTs. If the budget is still short, the buyer sends ASK_HUMAN again. With no answer within `HUMAN_WAIT_S`, the buyer WALKs.
- **Line safety:** a line is used only if the set of numbers in it equals `{amount}` (or it has no numbers when there's no amount), it has at most 28 words, and `finish_reason != "length"`. Otherwise the director uses a persona template ("Eish, 345 tokens, final offer!").
- **The pipeline prepares the next 2 moves**, line and audio, while the current one is spoken. Before an ASK_HUMAN it also prepares the likely WALK line. A human interrupt invalidates these by `(seq, actor, move, amount)`.
- **Each move becomes:** a `NegotiationMove` row, a `Message` (`store_agent`/`customer_agent`, mode `voice`, source `engine`, meta has `negotiation_id`/`seq`/`amount`/`audio_url`), a `message.done` event and a `negotiation.move` event. `negotiation.move` carries `audio_url` from VOICE's `synthesize_to_url`, plus `extras_granted`/`extras_declined` on ACCEPT.
- **On settle:** `negotiation.settled {status, final_price, saved, extras?}`, then a memory episode, then `escrow.lock_for_negotiation`. Errors are published as `error {code: escrow_unavailable | insufficient_funds | escrow_failed}`.

## Results
- `pytest -q` (whole backend): 57 passed, 2 skipped. Ours: `test_engine.py` 6 passed, `test_agents_turn.py` 6 passed, 1 live test (passes with `RUN_LIVE=1`).
- **Live check** on :8021, as the demo customer:
  - **Chat turn** "navy suit for a wedding, budget 400": 3 tools (search_catalog → open_shop → open_product), about 8 s, streamed deltas.
  - **Voice turn:** a 25-word reply that recalled the earlier deal from memory.
  - **Negotiation** ht-p01 at 380: settled at 365, saved 85, hem granted. Then escrow.locked, wallet.updated and approval.requested from COMMERCE.
  - **ASK_HUMAN path:** "ok go up to 415" was parsed as 415, then ACCEPT at 410 and escrow locked. With no answer, it WALKs.
  - Every line was written by the LLM and passed validation. Every move had an `audio_url`.

## Known gaps / asks
- **VOICE:** `synthesize_to_url(text, voice, key=None)` has no `agent=` parameter, so negotiation TTS cost isn't metered per agent. If you add `agent: tuple[str, str] | None = None` and pass it to `llm.tts(..., agent=agent)`, the director will use it automatically, because it checks the signature.
- **Speculative lines cost money when they are invalidated.** At most 2 short calls per interrupt.
- **`book_call` is a stub** that returns a proposal. COMMERCE's bookings should create the real booking.
- **`exchange_quote`** returns `{"todo":"rail"}` until `money.exchange.quote_preview(user_id, plan)` exists.
- **`check_fuel` (PLAN §5.1) isn't exposed yet.** It's trivial once RAIL's fuel status function is final.
- **Runners live in memory.** A restart mid-negotiation leaves the row `open`, and `/human` returns 409.
- **My live check left escrows pending in `backend/local.db`** for the demo customer: about 775 AIT held, from 2 settled deals. Reset with the demo reset or approve/cancel them.
