# PLATFORM notes for the Lane I lead

## Blocker: core patches the lead must apply (PLATFORM doesn't own these files)

### P1. `db/models.py`: `Product.color` is too short for Postgres (deploy blocker)
`data/shops/sable-and-steel/products.json` `ss-p03` has a 41-character colour ("steel with black dial and white sub-dials").
SQLite ignores VARCHAR lengths. On Postgres the seed crashes at startup with `StringDataRightTruncationError: value too long for type character varying(40)`, so the app never boots on Render.
Seen on a real Postgres 16, with uvicorn directly, with the Docker image, and with `docker compose up`.
```diff
-    color: Mapped[str] = mapped_column(String(40), default="")
+    color: Mapped[str] = mapped_column(String(80), default="")
```
- Fresh DB: nothing else to do.
- DB that was already created with the old schema: `ALTER TABLE products ALTER COLUMN color TYPE varchar(80);`
- I checked every other seeded string field against its column length. This is the only overflow.

### P2. `config.py` `async_database_url`: asyncpg rejects `?sslmode=`
`postgresql+asyncpg://...?sslmode=require` fails at startup with `TypeError: connect() got an unexpected keyword argument 'sslmode'` (reproduced).
- Render's **internal** connection string (the one `render.yaml` uses) has no query string, so it works today.
- An external URL, or any URL someone pastes with `?sslmode=require`, will break the app.

Patch (tested with `?sslmode=disable&channel_binding=prefer`: it boots and the smoke test passes):
```diff
         if url.startswith("postgresql://"):
             url = "postgresql+asyncpg://" + url[len("postgresql://"):]
+        if url.startswith("postgresql+asyncpg://") and "?" in url:
+            # asyncpg rejects libpq-only params: sslmode → ssl, drop the rest (channel_binding, ...)
+            from urllib.parse import parse_qsl, urlencode
+            base, _, query = url.partition("?")
+            params = []
+            for k, v in parse_qsl(query, keep_blank_values=True):
+                if k == "sslmode":
+                    params.append(("ssl", v))
+                elif k in ("ssl", "server_settings", "timeout", "command_timeout", "prepared_statement_cache_size"):
+                    params.append((k, v))
+            url = base + ("?" + urlencode(params) if params else "")
```

### P3. `KEY_ENCRYPTION_SECRET` vs Render `generateValue` (for RAIL's `money/fuel.py`)
`render.yaml` uses `generateValue: true`. Render generates a random base64 string, which is not guaranteed to be a valid Fernet key (32 url-safe base64 bytes).
RAIL should derive the Fernet key like this rather than call `Fernet(settings.key_encryption_secret)` directly:
```python
import base64, hashlib
def fernet_key(secret: str) -> bytes:
    try:
        raw = base64.urlsafe_b64decode(secret)
        if len(raw) == 32:
            return base64.urlsafe_b64encode(raw)  # already a real Fernet key
    except Exception:
        pass
    return base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest())  # any string → valid key
```
The other option is to paste a real Fernet key in the Render dashboard. Either way, never rotate it once agent keys are stored, because the stored keys become unreadable.

### P4 (optional). Root `.dockerignore`
- The Render/compose build context is the repo root.
- The Dockerfile COPYs only `backend/requirements.txt`, `backend/app` and `data/shops`, so no secret or `.venv` can get into the image.
- Locally, though, the build context still uploads `backend/.venv`, `frontend/node_modules` and so on, which is slow.
- If you want it faster, add a root `.dockerignore`. I don't own the root, so this is your call:
  ```
  **/.venv
  **/node_modules
  **/.next
  **/.env
  **/*.db
  backend/blobs
  prototype
  ```

### P5 (FYI). `test_core.py` on Postgres
`test_ledger_chain_and_zero_sum` fails when the suite runs against Postgres: asyncpg connections in the pool are bound to the TestClient's event loop.
My platform test works around it with `await engine.dispose(close=False)` before touching the DB from a pytest-loop test. On SQLite (the default) everything passes.

## What PLATFORM built
| File | What |
|---|---|
| `render.yaml` | `musika-api` (Docker, starter, frankfurt, `/health`, 1 GB disk at `/var/data`), `musika-web` (Node 22, `rootDir: frontend`), `musika-db` (Postgres 16, basic-256mb). Secrets are `sync: false`; JWT and key-encryption values are generated. |
| `backend/Dockerfile` | python:3.13-slim, context = repo root, copies `data/shops`. Starts as root only to chown the Render disk, then runs uvicorn as uid 10001 via `setpriv` (1 worker, proxy headers). |
| `backend/.dockerignore`, `docker-compose.yml` | db (postgres:16) + api, plus optional `--profile web` (Next dev server sharing the api's network, so `localhost:8000` works for both SSR and the browser). |
| `app/storage/` | `BlobStore` protocol; `LocalDiskStore` (atomic writes, path-traversal safe); `S3Store` = `NotImplementedError` stub; `get_store()`, `public_url()`. `POST /uploads` (auth, ≤5 MB, images/audio allowlist, writes a `Blob` row) → `{blob_id,key,url,content_type,size}`. `GET /blobs/{key}` (content type from the `Blob` row, else guessed; immutable cache). |
| `app/admin.py` | `POST /admin/demo/reset`, `POST /admin/demo/chaos`, `GET /admin/metrics`, plus `RESET_HOOKS` for other teams. |
| `scripts/smoke_api.py` | health, shops, search, login, me, wallet, ledger/verify, WS ping. Pass/fail table, exit code 1 on failure. |
| `backend/.env.example`, `backend/README.md` | Every config var, local/Docker/test/deploy steps, demo logins. |
| `tests/test_platform_storage_admin.py` | Upload + fetch a PNG, upload rules (401/415/413), traversal 404, admin 401/403, reset + metrics + chaos arm/clear/400, clean ledger after reset. |

### Demo reset semantics
- **Deleted:** events, messages, conversations, negotiation_moves, negotiations, escrows, approvals, order_events, orders, bookings, exchange_orders, invoices, outbox, memories, ledger, balances. Deletion runs under the ledger lock, children before parents.
- **Reset:** `agent_keys.spent_usd` goes to 0 and chaos is cleared.
- **Re-granted:** `grant_welcome` for every customer, so the ledger restarts from genesis.
- **Kept:** users, shops, products, devices, treasury, caimex_audit.
- **Gotchas:**
  - On SQLite, event ids restart after the reset, so clients must reconnect with `since=0`.
  - If RAIL needs agent wallets re-fuelled, append a coroutine to `app.admin.RESET_HOOKS`.
  - `treasury.reserved_usd` is left alone because it's admin-set.

## Test results
- `pytest -q tests/test_platform_*.py tests/test_core.py`: 10 passed. Full suite: 57 passed, 2 skipped.
- **Real Postgres 16** (local `postgres` binary), on a scratch copy with P1 + P2 applied:
  - the app boots
  - `create_all` + seed (5 shops, 48 products) work
  - the smoke test passes 10/10
  - the platform tests pass 6/6 on Postgres, including the FK-ordered reset
- **Docker image:**
  - Built with the real Dockerfile; the only test-only addition was the sandbox proxy CA for pip.
  - Ran it against Postgres with a root-owned volume on `/var/data`: smoke test 10/10, process uid 10001, blobs dir owned by `app`.
  - This caught a real bug, now fixed: `setpriv` kept `HOME=/root`, and asyncpg crashed reading `~/.postgresql/postgresql.key`. The Dockerfile now sets `HOME=/home/app`.
- **`docker compose up`:** db becomes healthy and the api connects. On a fresh DB it then hits P1 during the seed, as expected.
- **Frontend Render build** (`npm ci && npm run build` in a copy of `frontend/` + `data/shops`, `NEXT_PUBLIC_MOCK_API=0`):
  - the prebuild copied 106 images
  - **the build fails if the API isn't reachable** (`generateStaticParams` fetches it) and succeeds when it is
  - `PORT=3041 npm start` serves `/`, `/shop/harare-tailoring` and `/shops/.../hero.webp` (200)
  - So on the first Blueprint sync, redeploy `musika-web` once `musika-api` is healthy. Lane P could also make `generateStaticParams` tolerate a down API.

## Render account (read-only check, nothing created)
- One workspace: "3sigma's workspace" (`tea-dc69f1vf3r2c739c2fg0`).
- Existing services: `hallucination-hunt` (web_service, unrelated). No Postgres instances. No Musika services yet.
- To deploy (needs the human's OK): New → Blueprint on this repo. Steps are in `backend/README.md`.
- Before the first deploy, set a real `ADMIN_PIN`. Also confirm the actual `*.onrender.com` names, because the URLs in `render.yaml` assume `musika-api` / `musika-web` are free.
