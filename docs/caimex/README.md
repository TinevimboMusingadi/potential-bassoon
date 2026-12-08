# Caimex reference docs (copied from https://api.caimex.ai, 2026-12-08)

The live docs are at **https://api.caimex.ai/**. Each page is also available as markdown: add `.md` to the path. The full index is at https://api.caimex.ai/llms.txt.

| Page | Live URL | Why we care |
|---|---|---|
| Platform integration | https://api.caimex.ai/platform-integration | **Per-agent keys with budgets** (§11c), EcoCash/Paynow top-ups, transfers |
| Selling Builder plans | https://api.caimex.ai/phone-provisioning | Phone-number accounts + plan purchases (§11) |
| Limits & spend | https://api.caimex.ai/rate-limits-and-budgets | Key budgets, `GET /v1/key`, cost headers, 402s |
| Authentication | https://api.caimex.ai/authentication | Key types, `X-CAIMEx-User`, `bills_members` |
| Realtime | https://api.caimex.ai/media/realtime | Live voice sockets |
| Audio | https://api.caimex.ai/media/audio | TTS / STT / voices |

These copies are for offline reading. Always check the live page before building on a detail.
