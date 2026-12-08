---
url: https://api.caimex.ai/platform-integration.md
description: >-
  Give the users of your own platform Caimex models paid for by your
  organization, with a budget each, a key each, and an API to show each person
  what they have left.
---

# Platform integration

This guide is for you if you run a platform (a notebook service, a course, an internal portal, a SaaS product) and want **your users** to use Caimex models while **your organization pays**. Each user gets a budget, can see what is left of it, and can never see what your organization holds.

::: tip The short version

1. Put your users in one Caimex **organization**, with **Who pays for members' work** set to the shared balance.
2. Set a **Budget for new members** (for example $5).
3. Give each user **their own API key**, minted by a **management key** with `"owner": "member"` so the key belongs to them and their budget limits it. Never share one key between users.
4. Show each user their balance with `GET /api/v1/key` (with their key) or `GET /api/organizations/{id}/allowance` (with their Caimex session).
   :::

::: info Selling plans to people you know by phone number?
If your customers pay you and you want each of them on their own Caimex Builder plan, rather than in your organization, see [Selling Builder plans to your customers](/phone-provisioning).
:::

## How the money works

| Thing | What it is | Who sees it |
|---|---|---|
| **Organization wallet** | The money your organization holds. Members' work is paid from it. | Owners, admins and billing admins only |
| **Member budget** | How much one person may spend from the wallet: once (`lifetime`) or `monthly`. No budget means "until the wallet runs out". | The person themselves, and the organization's owners, admins, billing admins and people admins |
| **Key budget** | How much one API key may spend, whoever holds it. | Whoever holds the key |
| **Personal balance** | The person's own money. Not used for work in your organization while it pays for members' work (the shared balance). | The person themselves |

A request is paid from the wallet only while **every** layer that applies has room: the key's budget, the key owner's member budget, the wallet (plus any open credit line), and the workspace's monthly cap if it has a hard one. See [Limits & spend](/rate-limits-and-budgets) for the full list.

::: info Plan credits and AI bundles pay outside member budgets
If your organization has a team plan with a credit pool, or an AI bundle, those pay for token usage **before** the wallet, and a member budget does not limit them: it limits wallet money only. A member whose budget shows `"0.00"` left can still work while the pool or bundle lasts, and `can_spend` says so. To limit each person on such an organization, set key budgets.
:::

**Plain members never see the wallet.** They are told their own budget, what they have used, what is left, and a yes or no on whether the organization can currently pay for it. The wallet amount, the credit line and the plan or bundle figures are only shown to owners, admins and billing admins.

## 1. Set up your organization (once)

Do this in the Caimex app as an owner, admin or billing admin.

1. **Create the organization** and add money to its wallet: **Organization → Billing → Top up the shared balance**.
2. **Who pays for members' work**: choose **The shared balance**.
3. **Budget for new members**: enter an amount, choose **Once** or **Every month**, and save. Everyone who joins as a member from then on gets it.

The same setting through the API (with an owner's, admin's or billing admin's session):

```bash
curl -X PATCH https://api.caimex.ai/api/organizations/$ORG_ID/billing \
  -H "Authorization: Bearer $ADMIN_SESSION_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"new_member_spend_limit": "5.00", "new_member_spend_period": "lifetime"}'
```

Send `"new_member_spend_limit": null` to remove it. Only the fields you send change.

### How the new-member budget is given

* It applies to people who join **as members** after you set it. Owners and admins are never capped by it, and people who were already members keep their budgets (a suspension and reactivation does not change that). An admin who is later made a plain member gets it then, starting unspent.
* Every way of joining gets it: invitations, an email-domain auto-join, single sign-on and SCIM provisioning, and being added by an administrator. A membership that is waiting for the person to verify their email gets it when it becomes active.
* **Once per person.** Caimex keeps each person's budget and spend when they leave. When they come back:

  * their limit is the current budget for new members, or, if none is set, the limit they had before;
  * for a `lifetime` budget, everything they spent in the organization before counts as spent, including spend from before they had any budget;
  * for a `monthly` budget, their earlier spend counts only if they spent it and left in the current calendar month (UTC), and return in that same month.

  So leaving never refills a budget, and someone who never spent anything comes back with their budget untouched.
* Each grant is recorded in the organization's audit log as `member.allowance_granted`, and each return as `member.allowance_restored`.
* To give one person more, change their budget on **People**, or call `PATCH /api/organizations/{id}/members/{member_id}/entitlements` with `spend_limit`, `spend_period` and, to start them fresh, `"reset_spend_used": true`.

## 2. Give each user access to models

### Recommended: one key per user

Give every user their own API key that **belongs to them**. Their member budget then limits it, usage shows under their name, and the key stops working when they leave the organization. If a key leaks, you revoke one key.

1. As a workspace owner or admin, create a **management key** in the app under **Management keys**. A management key can create, change and revoke keys, but it cannot call models. Keep it on your server.
2. The user must be a member of your organization with a seat in the management key's workspace, so add them first (an invitation, or your email domain's auto-join).
3. When they start using your platform, create a key for them:

```bash
curl -X POST https://api.caimex.ai/api/v1/keys \
  -H "Authorization: Bearer $CAIMEX_MANAGEMENT_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "notebook: ada@example.com",
    "owner": "member",
    "member_email": "ada@example.com",
    "budget_limit": "10.00",
    "budget_period": "lifetime",
    "allowed_models": ["caimex/auto"],
    "rate_limit_rpm": 60
  }'
```

The response has the key once, in `key` (`sk-or-...`). Store it for that user; Caimex does not show it again. Put it where only that user can read it, for example their own notebook environment.

| Field | Meaning |
|---|---|
| `name` | Your label. Use something you can trace back to the user. |
| `owner` | `member` (with `member_email`): the key is the member's. It bills them, their member budget limits it, and it stops when they leave. Only plain members can be named; owners, admins and anyone without a seat in the workspace get `403`. `workspace`: the workspace's service account owns it; **no member budget applies**, only the key's own budget. `me`: the management key's creator owns it. |
| `member_email` | The member, with `"owner": "member"` only (`400` otherwise). |
| `budget_limit`, `budget_period` | The key's own budget in USD, `lifetime` or `monthly` (resets in the first request of each calendar month, UTC), on top of the member's budget. Omit for no key budget. |
| `allowed_models` | Model ids this key may use. Omit for whatever the workspace allows. |
| `rate_limit_rpm` | Requests per minute. |
| `expires_at` | When the key stops working (ISO 8601). |

4. Manage the user's key later with the same management key:

| Action | Request |
|---|---|
| List keys | `GET /api/v1/keys` |
| Change budget, models, limits, or pause (`"is_active": false`) | `PATCH /api/v1/keys/{key_id}` |
| Revoke when the user leaves | `DELETE /api/v1/keys/{key_id}` |

::: warning Don't put one shared key in every user's environment
If every user holds the same key, any of them can copy it and spend your whole wallet from anywhere, nobody's usage can be told apart, no per-person budget applies to it, and revoking it cuts everyone off.
:::

### When your server sits in between: one key that bills members

If your users never hold a key and every model call goes through your own server, your server can use one workspace key that **bills members** and name the user per request with `X-CAIMEx-User: <their email>`. Each person is then billed, budgeted and shown in usage as themselves. See [Billing the person a request is for](/authentication#billing-the-person-a-request-is-for).

Only use this when the key never leaves your server: whoever holds it can bill any member.

## 3. Show each user their balance

### With the user's key: `GET /api/v1/key`

Works with any standard key, so a CLI, a notebook or your backend can ask "what may this key still spend?" The shape follows OpenRouter's key-info route, so tools that already read it work unchanged; it also answers at `GET /v1/key`, where OpenRouter clients look (`{base_url}/key`).

```bash
curl https://api.caimex.ai/api/v1/key -H "Authorization: Bearer $CAIMEX_API_KEY"
```

```json
{
  "data": {
    "label": "notebook: ada@example.com",
    "key_prefix": "sk-or-5847cd",
    "usage": "2.00",
    "limit": "10.00",
    "limit_remaining": "8.00",
    "limit_reset": null,
    "rate_limit_rpm": 60,
    "expires_at": null,
    "allowed_models": ["caimex/auto"]
  },
  "paid_by": "organization",
  "organization_id": "d81b4834-117c-41ec-a0a9-ffea77839fba",
  "organization_name": "ZAI",
  "member_budget": {
    "remaining": "3.75",
    "spend_period": "lifetime",
    "resets_at": null
  },
  "remaining": "3.75",
  "can_spend": true,
  "workspace_budget_reached": false,
  "currency": "USD"
}
```

| Field | Meaning |
|---|---|
| `data.usage` | Spent through this key: in the current period if it has a budget, since it was created if not. |
| `data.limit`, `data.limit_remaining` | The key's own budget and what is left. `null` when the key has none. |
| `data.limit_reset` | `monthly` when the key's budget starts over each month. |
| `paid_by` | `organization`: the organization pays (its wallet, plan credits or AI bundle). `personal`: the key owner's own money pays. |
| `member_budget` | What is left of the key owner's budget in this organization, which limits the key's wallet spending. `null` when the owner has none, which is always the case for a workspace-owned key. |
| `remaining` | **The number to show**: the tighter of the key's and the member's remaining budget. `null` when neither is limited. |
| `can_spend` | Whether a request through this key would be paid for right now: the gateway's own funding check (plan credits, AI bundles and the free allowance included), the key's budget, and the workspace's hard monthly cap. |
| `workspace_budget_reached` | The key's workspace has hit its hard monthly cap. |

This route never returns your organization's wallet, anyone's personal balance, or how much the key's owner has spent, because the person holding a key may not be the person who owns it.

| Refused | Status |
|---|---|
| Widget keys and management keys | `403` |
| `X-CAIMEx-User` (it names a member for model calls only) | `400` |
| More than 60 checks a minute for one key | `429` (counted apart from the key's model-call limit, so polling never uses it up). If the rate limiter itself is unavailable the check is allowed, unless the deployment is set to refuse, in which case it is `503`. |

### With the user's Caimex session: `GET /api/organizations/{id}/allowance`

If your users also have Caimex accounts in your organization and your platform signs them in (`POST /api/auth/login` returns `access_token` and `refresh_token`), ask with their session:

```bash
curl https://api.caimex.ai/api/organizations/$ORG_ID/allowance \
  -H "Authorization: Bearer $USER_SESSION_TOKEN"
```

```json
{
  "organization_id": "d81b4834-117c-41ec-a0a9-ffea77839fba",
  "organization_name": "ZAI",
  "role": "member",
  "member_status": "active",
  "billing_mode": "org",
  "org_pays": true,
  "spend_limit": "5.00",
  "spend_period": "lifetime",
  "spend_used": "1.25",
  "remaining": "3.75",
  "resets_at": null,
  "can_spend": true,
  "wallet_covers_you": true,
  "can_see_wallet": false,
  "wallet_balance": null,
  "personal_balance": "0.00",
  "currency": "USD"
}
```

| Field | Meaning |
|---|---|
| `billing_mode` | `org`: the organization pays for members' work. `personal`: members pay from their own balance (`personal_balance`) and no budget applies. |
| `org_pays` | The organization is paying for this person's work right now. |
| `spend_limit`, `spend_used`, `remaining` | Their budget, what they used this period, and what is left. `spend_limit` and `remaining` are `null` when they have no personal limit. |
| `resets_at` | When a monthly budget starts over. |
| `can_spend` | The gateway's own verdict for their work in this organization: something pays (the wallet within their budget, plan credits or an AI bundle). Unlike `/api/v1/key`, it does not know which workspace a request will run in, so a workspace's hard monthly cap can still stop a request, and it does not count the platform's free allowance. |
| `wallet_covers_you` | `false` when nothing that pays can cover their remaining budget. Tell them to ask an organization admin to top up. The amount is not shown. |
| `wallet_balance` | Only filled in for owners, admins and billing admins (`can_see_wallet: true`). |

Session tokens are short-lived. Refresh them with `POST /api/auth/refresh` and the `refresh_token`.

| Status | Meaning |
|---|---|
| `401` | The session expired: refresh it or sign in again. |
| `403` | Signed in, but the membership is pending or suspended, or the organization is suspended. |
| `404` | The person is not a member of this organization. |

### What to show your user

Money is a decimal string (`"3.75"`, `"0.00"`). Check the rows **in order** and use the first that matches; then add the `resets_at` line if it is set.

| # | Response | Show |
|---|---|---|
| 1 | `workspace_budget_reached` is `true` (`/api/v1/key` only) | "This workspace has reached its monthly budget. Ask an admin." |
| 2 | `can_spend` is `false` and `remaining` is `"0.00"` | "You've used your budget. Ask an admin to raise it." |
| 3 | `can_spend` is `false` | "Your organization can't pay for this right now. Ask an admin to top it up." |
| 4 | `can_spend` is `true` and `remaining` is `"0.00"` | "Your budget is used, but your organization's plan or bundle is covering your usage." |
| 5 | `remaining` is a string | "$3.75 left" (with `/allowance`, add "of your $5.00 budget" from `spend_limit`) |
| 6 | `remaining` is `null` | "No personal limit" |
| - | `resets_at` is set | add "Starts over on {date}" |

A model call that cannot be paid for is refused with `402` and a message that says which limit was hit (their budget, the organization's balance, the credit line, the AI bundle, or the workspace's monthly cap). The messages never include the organization's figures.

## 4. Let your users pay, then send them money

Use this when your users **pay for their own credit** through your platform, rather than spending a budget your organization gives them. Your server starts a payment for a user, the user pays (card, EcoCash, Sasai), the money lands in **your organization's balance**, and your server then **sends money from that balance into the user's own Caimex balance**, in whatever amount you decide. The same transfer gives a sign-up grant such as "$50 for new builders".

::: warning Set who pays to the members themselves
Money you send lands in the user's **own balance**. If **Who pays for members' work** is set to **The shared balance**, members' work is paid only from the organization's balance and their own balance is never used. Set it to the members' own balances:

```bash
curl -X PATCH https://api.caimex.ai/api/organizations/$ORG_ID/billing \
  -H "Authorization: Bearer $ADMIN_SESSION_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"member_billing_mode": "personal"}'
```

:::

### The key

Under **Management keys**, create a key with **Can take payments and send money to members** turned on (`POST /api/management-keys` with `{"name": "Payments", "can_handle_member_payments": true}`). Only an owner, admin or billing admin can turn this on, and the key stops working if its creator loses that role. Keep it on your server. Every call below sends it as `Authorization: Bearer $PAYMENTS_KEY`.

### 1. Find the user

Your users must be members of your organization. If you only have their email, look them up once and **store the `user_id`**: emails can change, the id never does.

```bash
curl "https://api.caimex.ai/api/v1/organization/members/lookup?email=ada@example.com" \
  -H "Authorization: Bearer $PAYMENTS_KEY"
```

```json
{"user_id": "5f1c…", "email": "ada@example.com", "role": "member", "status": "active"}
```

Anyone who isn't a member of your organization gets `404`, whether or not they have a Caimex account.

### 2. Start a payment for the user

```bash
curl -X POST https://api.caimex.ai/api/v1/organization/top-ups \
  -H "Authorization: Bearer $PAYMENTS_KEY" \
  -H "Content-Type: application/json" \
  -d '{"for_user_id": "5f1c…", "amount": "10.00", "currency": "USD", "method": "paynow",
       "return_url": "https://your-platform.example/topup/done"}'
```

```json
{"reference": "pn-8c2e…", "status": "pending", "method": "paynow", "for_user_id": "5f1c…",
 "checkout_url": "https://www.paynow.co.zw/payment/…", "checkout_code": null, "message": null}
```

| `method` | What the user does | What comes back |
|---|---|---|
| `paynow` | Pays by card, ZimSwitch, InnBucks or OneMoney on Paynow's page. `return_url` is required. | Send them to `checkout_url`. Afterwards they land on `return_url?paynow_ref=<reference>`. |
| `spg` | Pays on Sasai's page. `return_url` is optional. | Send them to `checkout_url`. Afterwards they land on `return_url?spg_ref=<reference>`. |
| `ecocash` | Approves a PIN prompt on the phone in `phone_number`. | No page and no redirect: show "approve the payment on your phone" and check the status. |

`currency` is any currency CAIMEx takes payments in. The amount is credited in USD at the current rate. The payment is the user's (`for_user_id`); the money goes to your organization's balance, not theirs.

### 3. Check the payment

```bash
curl https://api.caimex.ai/api/v1/organization/top-ups/pn-8c2e… -H "Authorization: Bearer $PAYMENTS_KEY"
```

```json
{"reference": "pn-8c2e…", "status": "completed", "for_user_id": "5f1c…", "email": "ada@example.com",
 "amount_usd": "10.00", "currency": "USD", "fx_amount": null, "method": "Paynow",
 "created_at": "2026-11-24T10:02:11Z", "transferred_usd": "0.00"}
```

Check every few seconds until `status` is `completed` or `failed`. For EcoCash, checking is what completes it. Landing on your `return_url` is not proof of payment, since a user can land there after cancelling, so always check. `transferred_usd` is what you have already sent the user against this payment.

### 4. Send the user money

```bash
curl -X POST https://api.caimex.ai/api/v1/organization/members/5f1c…/transfers \
  -H "Authorization: Bearer $PAYMENTS_KEY" \
  -H "Content-Type: application/json" \
  -d '{"amount": "10.00", "reference": "pn-8c2e…"}'
```

```json
{"transfer_id": "e07a…", "reference": "pn-8c2e…", "user_id": "5f1c…", "amount_usd": "10.00",
 "created_at": "2026-11-24T10:02:30Z", "new": true}
```

* The money comes off your organization's balance and lands in the user's own balance straight away.
* `reference` makes it safe to retry: the same reference again returns the first transfer with `"new": false` and moves nothing.
* **To pass on a payment, use the payment's reference.** That payment must be `completed`, must have been started for this user, and you can send no more than its `amount_usd`. Otherwise you get `409` (`payment_not_completed`, `wrong_member` or `more_than_paid`).
* **For anything else, use your own reference**, for example `signup-<user_id>` for a sign-up grant. The amount is yours to choose.
* `GET /api/v1/organization/members/{user_id}/transfers` lists what you have sent a user. `GET /api/v1/organization/balance` is your organization's balance.

| Status | Meaning |
|---|---|
| `402` | Your organization's balance is too low. Nothing moved. |
| `404` | Not a member of your organization (or not your payment). |
| `409` | The payment isn't completed, it was for another user, or the reference was used for another user. |
| `403` | The key can't do this, or its creator no longer manages billing. |

The user sees their balance in the Caimex app, or you can show it with their session: `GET /api/billing/balance`.

## Who sees what

| | Member | People admin | Billing admin | Admin / owner |
|---|---|---|---|---|
| Their own budget and what's left | ✓ | ✓ | ✓ | ✓ |
| Other members' budgets | | ✓ | ✓ | ✓ |
| Organization wallet balance | | | ✓ | ✓ |
| Credit line, plan credits, AI bundle figures | | | ✓ | ✓ |
| Organization billing pages and the wallet ledger | | | ✓ | ✓ |
| Wallet and credit-line entries in the audit log | | | ✓ | ✓ |
| Set member budgets and the new-member budget | | | ✓ | ✓ |
| Invite and remove people | | ✓ | | ✓ |

## Checklist

* \[ ] One key per user, minted with `"owner": "member"`, never one key in everyone's environment.
* \[ ] Each member has a budget (the new-member budget does this); give keys a budget too if you want a tighter cap per key, or if a plan credit pool or AI bundle pays.
* \[ ] Management keys and bill-members keys stay on your server.
* \[ ] Revoke a user's key (`DELETE /api/v1/keys/{id}`) the moment you remove them.
* \[ ] Show `remaining` and `can_spend`; never try to show the wallet to members.
* \[ ] Handle `402` from model calls by showing the message the gateway returns.
* \[ ] If users pay through you: send money only after the payment is `completed`, citing its reference, so each payment is passed on once.

## Quick reference

For scripts and AI agents. All money is a decimal string in USD; `null` means "no limit" or "not shown to you". Base origin: `https://api.caimex.ai`.

| Goal | Method and path | Auth | Returns |
|---|---|---|---|
| What may this key still spend | `GET /api/v1/key` (also `GET /v1/key`) | API key | `remaining`, `can_spend`, `data.limit_remaining`, `member_budget` |
| What may this member still spend | `GET /api/organizations/{org_id}/allowance` | Member's session | `remaining`, `can_spend`, `wallet_covers_you`, `resets_at` |
| Create a key for a user | `POST /api/v1/keys` with `"owner": "member"`, `member_email` | Management key | `key` (shown once), `api_key.id` |
| Change or pause a user's key | `PATCH /api/v1/keys/{key_id}` | Management key | the key |
| Revoke a user's key | `DELETE /api/v1/keys/{key_id}` | Management key | `204` |
| Set the new-member budget | `PATCH /api/organizations/{org_id}/billing` with `new_member_spend_limit`, `new_member_spend_period` | Owner, admin or billing admin session | billing settings |
| Change one member's budget | `PATCH /api/organizations/{org_id}/members/{member_id}/entitlements` with `spend_limit`, `spend_period`, `reset_spend_used` | Owner, admin or billing admin session | the member |
| Bill a member from your server | any model call with `X-CAIMEx-User: <email>` | Workspace key with `bills_members` | normal model response |
| Find a member by email | `GET /api/v1/organization/members/lookup?email=` | Management key with `can_handle_member_payments` | `user_id` |
| Start a payment for a member | `POST /api/v1/organization/top-ups` with `for_user_id`, `amount`, `method`, `return_url` / `phone_number` | Management key with `can_handle_member_payments` | `reference`, `checkout_url` |
| Check a payment | `GET /api/v1/organization/top-ups/{reference}` | Management key with `can_handle_member_payments` | `status`, `for_user_id`, `amount_usd` |
| Send a member money | `POST /api/v1/organization/members/{user_id}/transfers` with `amount`, `reference` | Management key with `can_handle_member_payments` | `transfer_id`, `new` |

Decision rule: if the user holds a key, read `GET /api/v1/key`; if you hold their session, read `/allowance`. Pick the message with the ordered table in [What to show your user](#what-to-show-your-user). `can_spend` is the answer to "will a request be paid for now"; `remaining` is only the budget.
