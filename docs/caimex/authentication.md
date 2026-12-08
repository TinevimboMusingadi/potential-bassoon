---
url: https://api.caimex.ai/authentication.md
description: >-
  API keys, the headers the gateway accepts, workspaces, and which keys can
  reach which models.
---

# Authentication

Every `/v1` request authenticates with an **API key**. Keys start with `sk-or-`. Create them in the app under **API keys**.

## Headers

The gateway accepts the key in any of these headers. It checks them in the order shown and uses the first one that is set.

| Header | Example | Used by |
|---|---|---|
| `Authorization` | `Authorization: Bearer sk-or-...` | OpenAI SDKs, most tools |
| `X-Authorization` | `X-Authorization: Bearer sk-or-...` | Proxies that rewrite `Authorization` |
| `X-API-Key` | `X-API-Key: sk-or-...` | Anthropic SDKs, Claude Code |

The `Bearer ` prefix is optional, but it is case-sensitive: `bearer sk-or-...` in lowercase is rejected.

```bash
curl https://api.caimex.ai/v1/chat/completions \
  -H "Authorization: Bearer $CAIMEX_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "caimex/auto", "messages": [{"role": "user", "content": "ping"}]}'
```

## Keys belong to a workspace

Every key is bound to one workspace. Usage, budgets, model access and the data policy all come from that workspace. You may send `X-Workspace-Id`, but it must be the key's own workspace (a UUID). A different workspace returns `403 API key does not belong to requested workspace`. It cannot be used to switch workspaces.

## Billing the person a request is for

A key is billed to its owner. When one key is shared, for example by an internal app that many colleagues use, every request is billed to whoever created the key.

A workspace owner or admin (or an organization role that manages keys) can let a key **bill other members**. Then each request can name the member it is for, by email:

```bash
curl https://api.caimex.ai/v1/chat/completions \
  -H "Authorization: Bearer $CAIMEX_API_KEY" \
  -H "X-CAIMEx-User: tendai@example.com" \
  -H "Content-Type: application/json" \
  -d '{"model": "caimex/auto", "messages": [{"role": "user", "content": "Hello"}]}'
```

That member is billed exactly as if they had called with their own key: their own balance, or the organization wallet within their spending limit, depending on how the organization bills its members. Their usage shows under their name, and `/v1/models` lists what they may use. The key's own budget, rate limit and model list still apply. Without the header, or with an empty one, the key's owner is billed as usual.

The header is refused when:

* the key may not bill other members: `403 This API key can't bill other members, so X-CAIMEx-User can't be used with it. A workspace owner or admin can allow it on the key.`
* the email is not an active member of the key's workspace: `403 X-CAIMEx-User does not name an active member of this API key's workspace`
* it is not an email address: `400 X-CAIMEx-User must be the email address of a member of this API key's workspace`
* it is sent with a signed-in session instead of an API key: `400 X-CAIMEx-User can only be used with an API key`
* it is sent to anything but a model call: `400 X-CAIMEx-User only applies to model calls (...)`. It works on chat completions, messages, responses, embeddings, rerank, moderations, images, speech, transcription, music, translations, decisions, OCR and video (and polling a video it made). Chat history, logs, memory, assistants' threads, stored responses and the realtime sockets refuse it, because there the member's name would decide whose data you see, not only who pays
* it is combined with something the member has stored (`conversation_id` or `project_id` on chat completions, `previous_response_id` or `conversation` on responses): `400`. Send the whole conversation in the request instead

Whoever holds such a key can bill any member of the workspace (it never lets them read or act on a member's data), so give it only to an app you trust, and keep it server-side.

Building a platform whose own users use Caimex on your organization's money? [Platform integration](/platform-integration) covers a key per user, budgets, and showing each person what they have left.

Only a key owned by the workspace can bill other members, never a person's key: the power to charge every colleague should not follow one person. To allow it, a workspace owner or admin (or an organization role that manages keys) creates a workspace key with `"owner": "workspace", "bills_members": true` (`POST /api/api-keys`), or sends `"bills_members": true` for an existing workspace key (`PATCH /api/api-keys/{id}`). Transferring such a key to a person switches it off. Each change is recorded in the organization's audit log. Widget and management keys can't bill other members, and a platform admin can't be named.

## What a key may call

A request has to pass every one of these checks:

* **The key's model allow-list**, if one is set on the key.
* **The workspace's model access** and the workspace data policy.
* **The key's budget and rate limit**, and the workspace or organization balance. See [Rate limits & budgets](/rate-limits-and-budgets).

Keys minted by **Caimex Code's browser sign-in** (`caimex auth login`) are CLI keys. They can only use models an admin has enabled for CLI access, and that limit still applies if you paste the key into another tool. Keys created on the API keys page do not have this limit.

Management keys administer an organization and cannot make inference calls. They get `403 Management keys cannot be used for inference`.

## Endpoints that need no key

* `GET /v1/models` and `GET /v1/models/{id}`: the public catalog. With a key, the list is filtered to what that key may use.
* `GET /v1/openapi.json`: the public OpenAPI schema.

## WebSockets

Browsers cannot set headers on a WebSocket handshake. To authenticate one, first call `POST /v1/live/ticket` with your key, then send the one-time ticket as the socket's first frame. Server-side clients can pass `?api_key=` instead. See [Realtime](/media/realtime).

## Key hygiene

* Keys are shown once at creation, so store them in a secret manager.
* Give each app or environment its own key, so you can rotate or revoke one without touching the others. A rotated key keeps working for a short grace period and then stops.
* An expired or revoked key returns `401`. A key stops working as soon as its owner loses access to the organization or workspace.
