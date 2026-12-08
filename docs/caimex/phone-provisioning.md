---
url: https://api.caimex.ai/phone-provisioning.md
description: >-
  Create Caimex accounts for your customers by phone number and buy Builder
  plans for them from your organization's balance.
---

# Selling Builder plans to your customers

This guide is for you if you sell Caimex **Builder** plans (the personal plans on the pricing page) as part of your own bundles. Your customers pay you, and you know them by their **phone number**. They may have no email.

From your server you:

1. list the Builder plans with their names and prices;
2. send a customer's phone number. Caimex creates their account, texts them how to sign in, and returns their **user ID**;
3. buy a plan for that user ID. Caimex takes the price from **your organization's balance**.

::: tip The short version

1. Top up your Caimex organization's balance. Every plan you buy is paid from it.
2. Create a **management key** with **Can create phone users and buy plans** turned on.
3. `GET /api/v1/provisioning/plans` lists the plans.
4. `POST /api/v1/provisioning/users` with `{"phone": "+263771234567"}` returns the `user_id`.
5. `POST /api/v1/provisioning/users/{user_id}/purchases` with `{"plan": "starter", "reference": "<your sale id>"}` buys the plan.
   :::

## 1. Set up (once)

1. **Your organization's balance pays.** Top it up in the app under your organization's **Billing**. A purchase is refused with `402` when the balance is too low. It is never bought on credit.
2. **Create the key.** Under **Management keys**, create a key and turn on **Can create phone users and buy plans**. Only an owner, admin or billing admin of the organization can turn this on, because the key spends the organization's balance. With the API it is `POST /api/management-keys` with `{"name": "Bundles", "can_provision_users": true}`, sent with your Caimex session.
3. **Keep the key on your server.** It can create accounts and spend your balance. If the person who created it loses billing rights, the key stops working, and you will need to create a new one.

Send the key on every call:

```http
Authorization: Bearer sk-or-...
```

A management key without the permission gets `403`.

## 2. List the plans

```http
GET /api/v1/provisioning/plans
```

```json
[
  {
    "id": "6f0c…",
    "slug": "starter",
    "name": "Starter",
    "description": "Everyday AI",
    "price_usd": "5.00",
    "period": "monthly",
    "is_package": false,
    "credits_granted": "500.00",
    "usage_usd": "5.56",
    "validity_days": null,
    "listed": true
  }
]
```

These are the same plans and prices as the pricing page. `is_package: true` is a one-off top-up of credits that can be bought any number of times. Otherwise it's a plan for one `period`. `listed: false` means the plan is hidden from the pricing page but still on sale.

## 3. Create a customer

```http
POST /api/v1/provisioning/users
Content-Type: application/json

{"phone": "+263771234567"}
```

```json
{"user_id": "9b2e…", "phone": "+263771234567", "created": true, "credentials_sent": true}
```

* **A new number:** Caimex creates an account and texts the customer:

  > Your CAIMEx account is ready. Sign in at https://caimex.ai/login with +263771234567 and the temporary password Xy7…. You'll choose your own password when you sign in.

  Their username is their phone number. They must choose their own password the first time they sign in. You never see the temporary password.
* **A number that already has a Caimex account:** refused with `409` (`account_exists`). The person signed up on their own, or another business created their account, so you can't see or change it. They can sign in and buy a plan themselves.
* **The same number again:** you get the same `user_id` with `"created": false`. It is safe to retry.

Store the `user_id`. You need it for every other call.

| Status | Meaning |
|---|---|
| `400` | Not a valid mobile number. Send it with its country code. |
| `403` | Numbers in that country can't be used yet. |
| `409` | The number already has a Caimex account you didn't create (`account_exists`). Nothing was created or changed. |
| `503` | Text messages can't be sent right now, so new accounts can't be created. Nothing was created. Try again later. |

### When the text doesn't arrive

`"credentials_sent": false` means the account was created but the text failed. Send a new temporary password:

```http
POST /api/v1/provisioning/users/{user_id}/credentials
```

This works only for accounts you created whose owner has not signed in and changed their password yet. Any older temporary password stops working. Otherwise the answer is `409`, because a customer with their own password is never reset by you. They can recover it themselves from the sign-in page. At most 3 texts go to one number per hour.

## 4. Buy a plan

```http
POST /api/v1/provisioning/users/{user_id}/purchases
Content-Type: application/json

{"plan": "starter", "reference": "INV-2026-000123"}
```

```json
{
  "purchase_id": "c41d…",
  "reference": "INV-2026-000123",
  "user_id": "9b2e…",
  "plan": {"id": "6f0c…", "name": "Starter", "price_usd": "5.00"},
  "charged_usd": "5.00",
  "created_at": "2026-11-24T09:12:03Z",
  "new": true
}
```

* `plan` is the plan's `id` or `slug` from the plans list.
* `reference` is your own ID for the sale, unique within your organization. Sending the same reference again returns the first result with `"new": false` and charges nothing, so retry freely after a timeout. A reference already used for a different customer gets `409`.
* The plan's price comes off your organization's balance, and the plan is active on the customer's account straight away.
* **Plans you buy don't renew on their own.** Your customer paid you for one period, so buy the next period when they pay you again. The customer is never charged by Caimex.
* If the customer was on another plan with time left, its unused value stays in their own Caimex balance.

| Status | Meaning |
|---|---|
| `402` | Your organization's balance is too low. Top it up and try again. Nothing was charged. |
| `404` | No such user for your organization. You can only act on customers you created. |
| `409` | The customer is already on this plan (`already_on_plan`; buy it again once it ends), or the reference was used for someone else. |
| `422` | Unknown plan, or not a Builder plan. |

## 5. Look a customer up

```http
GET /api/v1/provisioning/users/{user_id}
```

```json
{
  "user_id": "9b2e…",
  "phone": "+263771234567",
  "created_by_you": true,
  "pending_first_sign_in": false,
  "subscription": {
    "plan": {"id": "6f0c…", "name": "Starter", "price_usd": "5.00"},
    "status": "active",
    "current_period_end": "2026-12-24T09:12:03Z",
    "auto_renew": false
  },
  "packages": []
}
```

Use `current_period_end` to know when to sell the next period. `pending_first_sign_in: true` means the customer hasn't signed in and chosen a password yet. You can see the customer's plan and packages, but not their balance or usage.

## Checklist

* \[ ] Your organization's balance is topped up, and you watch it.
* \[ ] The provisioning key stays on your server.
* \[ ] Store the `user_id` for each phone number.
* \[ ] Send a unique `reference` with every purchase, and retry with the same one.
* \[ ] Buy the next period yourself when the customer pays you: plans don't renew on their own.

## Quick reference

All under `https://api.caimex.ai`, with `Authorization: Bearer <management key with can_provision_users>`. Money is a decimal string in USD.

| Goal | Method and path | Body | Returns |
|---|---|---|---|
| List the Builder plans | `GET /api/v1/provisioning/plans` | | `id`, `slug`, `name`, `price_usd`, `period`, `is_package` |
| Create a customer | `POST /api/v1/provisioning/users` | `phone` | `user_id`, `created`, `credentials_sent` |
| Send a new temporary password | `POST /api/v1/provisioning/users/{user_id}/credentials` | | `credentials_sent` |
| Buy a plan | `POST /api/v1/provisioning/users/{user_id}/purchases` | `plan`, `reference` | `purchase_id`, `charged_usd`, `new` |
| See a customer's plan | `GET /api/v1/provisioning/users/{user_id}` | | `subscription`, `packages`, `pending_first_sign_in` |
