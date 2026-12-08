# Environment & keys: who owns what

**Secrets never go in git.** Share `backend/.env` between the humans out-of-band, for example in a private message.

| Var | Service | Secret | Notes |
|---|---|---|---|
| `CAIMEX_API_KEY` | backend | ✅ | Agents, TTS, STT, embeddings, images |
| `CAIMEX_BASE_URL` | backend | | `https://api.caimex.ai/v1` |
| `CAIMEX_MGMT_KEY` | backend (exchange only) | ✅✅ | Spends the org balance. Only `services/caimex_mgmt.py` reads it |
| `GEMINI_API_KEY` | backend | ✅ | Gemini Live only. The browser gets **ephemeral** tokens, never this key |
| `MODEL_AGENT` / `MODEL_FALLBACKS` | backend | | `glm-5.3-flash` / `deepseek-v4-flash` |
| `MODEL_TTS` / `MODEL_STT` / `MODEL_EMBED` / `MODEL_LIVE` | backend | | `gpt-4o-mini-tts` · `gpt-4o-mini-transcribe` · `text-embedding-3-small` · `gemini-3.1-flash-live-preview` |
| `EXCHANGE_MODE` | backend | | `mock` (default) / `live` |
| `PAYMENTS_PROVIDER` | backend | | `mock` / `paynow` |
| `DATABASE_URL` | backend | ✅ (cloud) | `sqlite:///./local.db` locally |
| `JWT_SECRET` | backend | ✅ | |
| `CORS_ORIGINS` | backend | | localhost + the Vercel URL |
| `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL` | frontend | | public |
| `NEXT_PUBLIC_MOCK_API` | frontend | | `1` = the frontend runs on mocks that match the contracts (Lane B can work before the backend exists) |

**Cloud sessions:** each Claude cloud environment needs network access to `api.caimex.ai` and `generativelanguage.googleapis.com`.
Lane A's environment is called `potential-bassoon`. Lane B's human should create a similar environment, or ask their Claude to set one up.
