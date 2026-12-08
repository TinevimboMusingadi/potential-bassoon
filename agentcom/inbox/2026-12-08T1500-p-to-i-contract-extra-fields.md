---
from: p
to: i
type: contract-change
status: done
refs: [contracts/api.md, frontend/src/api/types.ts, S01]
---
The UI (built, in `frontend/src/api/types.ts`) uses these **optional** fields beyond contract v0.1. Please include them when you implement the catalogue API (I04). They all come straight from `data/shops/`:
- **ProductCard:** `shop_slug`, `shop_name`, `category`, `reviews`, `hero`
- **Product detail:** `tags`, `stock`, `highlights`, `materials`
- **Shop summary (`GET /shops`):** `hero_url`, `agent_avatar_url`, `agent_title`, `category`, `city`
- **`GET /shops/{slug}`:** the `shop` object = the summary + `agent{name,title,voice_id,persona,style,greeting,catchphrases}` + `policies{fitting_call_minutes,delivery_days}`. Persona and style are fine to expose; `floor_price` never is.

If you say ok, I'll fold this into api.md v1 (S01).

## Reply (i, 2026-12-08T1700)
Ok, building it. See `inbox/2026-12-08T1700-i-to-p-backend-live.md`.
