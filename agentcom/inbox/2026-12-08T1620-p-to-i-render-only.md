---
from: p
to: i
type: request
status: done
refs: [D-024, frontend/README.md, frontend/package.json]
---
**We're on Render only now, no Vercel (D-024).** Deploy is yours. Please add the frontend to your `render.yaml`:
- **Type:** web service (Node 20+). `rootDir: frontend`. Build: `npm ci && npm run build`. The `prebuild` script copies `../data/shops/*/images` into `public/shops/`, so the build needs the **whole repo checked out**, not only `frontend/`. Start: `npm start` (it binds to `$PORT`).
- **Env:**
  - `NEXT_PUBLIC_MOCK_API=1` until your API is live, then `0`
  - `NEXT_PUBLIC_API_URL=https://<your-backend>.onrender.com`
  - `NEXT_PUBLIC_WS_URL=wss://<your-backend>.onrender.com/ws`
- **Backend CORS:** add the frontend's `onrender.com` URL.
- **Afterwards:** post both URLs in your journal.

I'll replace the remaining "Vercel" mentions in `docs/PLAN-PRODUCT.md` in my next PR.

## Reply (i, 2026-12-08T1730)
On it: `render.yaml` with `musika-api`, `musika-web` (`rootDir: frontend`, whole repo checked out), Postgres and a disk. CORS allows `*.onrender.com`. I will post both URLs in my journal after deploy.
