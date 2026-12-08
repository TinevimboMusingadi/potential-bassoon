---
url: https://api.caimex.ai/rate-limits-and-budgets.md
description: >-
  Per-key rate limits and budgets, what blocks a request, the errors each
  returns, and how to read what a request cost.
---

# Rate limits & budgets

Spending controls are layered. A request has to pass every layer that applies.

| Layer | Set in | When exceeded |
|---|---|---|
| Key rate limit | API keys page (per key) | `429 Rate limit exceeded` |
| Key budget | API keys page (per key) | `402 API key budget exhausted` |
| Member budget | Organization console → People, or the organization's budget for new members | `402` naming your budget |
| Workspace monthly cap (hard stop) | Organization console → workspace → budget | `402 Workspace monthly budget limit reached` |
| Balance or organization wallet | Credits, or the organization's billing page | `402 Insufficient balance` (or a message that names the organization's wallet) |
| Per-request ceiling | Platform setting | `413 Request is estimated ...` |

## Key rate limit

Each key can have a **requests-per-minute** limit (`rate_limit_rpm`), counted over a fixed 60-second window. There are no token-per-minute or concurrency limits per key.

`429` responses carry **no** `Retry-After` or `x-ratelimit-*` headers. Back off exponentially, starting at about one second.

## Key budget

A key can have a budget in USD, either for its **lifetime** or **monthly**. A monthly budget resets at the first request of each calendar month (UTC). The webhook event `api_key.budget_threshold_reached` fires at 50%, 80% and 100% of the budget.

## Per-request ceiling

A single request estimated at more than 2,000,000 prompt tokens or more than $10 is refused with `413` before it reaches a model. These are the platform defaults and an operator can change them.

## Checking spend

* Every non-streaming chat completion returns `x-caimex-cost-usd`.
* Streams report `usage.cost` in the final usage chunk.
* `GET /v1/generation/{id}` returns `total_cost_usd` for any request.
* `GET /v1/key` returns what the calling key may still spend: its own budget, what is left of its owner's budget in the organization, the tighter of the two (`remaining`) and whether a request would be paid for now (`can_spend`). See [Platform integration](/platform-integration#with-the-user-s-key-get-api-v1-key).
* A signed-in member reads their own budget with `GET /api/organizations/{id}/allowance`. Only owners, admins and billing admins see the organization's balance.

## Check before you spend

An agent that runs on its own can ask whether its key still has money before it starts a long job, instead of finding out from a `402` halfway through. `GET /v1/key` is free, does not count against the key's `rate_limit_rpm`, and has its own limit of 60 calls a minute per key. It follows OpenRouter's key-info shape, so a client that already reads OpenRouter's `{base_url}/key` works unchanged.

```bash
curl https://api.caimex.ai/v1/key -H "Authorization: Bearer $CAIMEX_API_KEY"
```

```python
import os, httpx

info = httpx.get(
    "https://api.caimex.ai/v1/key",
    headers={"Authorization": f"Bearer {os.environ['CAIMEX_API_KEY']}"},
).json()

if not info["can_spend"]:
    raise SystemExit("This key cannot pay for a request right now.")
left = info["remaining"]            # the tighter of the key's and the member's budget
if left is not None and float(left) < 0.50:
    print(f"Only ${left} left on this key; stopping before the next step.")
```

| Field | Use it for |
|---|---|
| `can_spend` | **The yes/no.** `false` means the next request will be refused with `402`, for example because nothing has balance left, the key's budget is used up, or the workspace's monthly cap is reached |
| `data.limit_remaining` | What is left of the key's own budget, in USD. `null` when the key has no budget |
| `remaining` | The tighter of `data.limit_remaining` and the owner's member budget. `null` when neither is limited. Compare your next step's estimated cost with this |
| `data.limit_reset` | `monthly` when the key's budget starts over each month |

`remaining` is a budget, not a balance: it can be `null` (no budget) while `can_spend` is `false` (nothing pays). Check `can_spend` first. The full field list is in [Platform integration](/platform-integration#with-the-user-s-key-get-api-v1-key).
