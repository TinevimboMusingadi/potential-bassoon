# musika AI · frontend

Next.js 15 (App Router, TypeScript) · Tailwind CSS v4 · framer-motion · next-themes · zustand · zod · Radix.
Phone-first PWA; also built for the 1440 px laptop and the stage.

## Run

```bash
cd frontend
npm install
npm run dev          # http://localhost:3000 (predev syncs shop images first)
npm run build        # prebuild syncs shop images, then next build
npm start
npm run lint         # eslint
npm run typecheck    # tsc --noEmit
```

## Env vars

Copy `.env.example` to `.env.local` if you need to change anything.

| Var | Default | Meaning |
|---|---|---|
| `NEXT_PUBLIC_MOCK_API` | `1` | `1` = mock mode: the Next server reads `../data/shops` directly and serves contract-shaped data. `0` = call the real backend. |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend base URL (used when mock mode is off). |
| `NEXT_PUBLIC_WS_URL` | derived from the API URL | Realtime events (not used yet). |
| `MUSIKA_DATA_DIR` | `../data/shops` | Optional override for the mock catalogue folder. |

## Mock mode and shop data

- `src/api/` is the catalogue client: `getShops()`, `getShop(slug)`, `getProduct(id)`, `searchProducts({q, max_price, category, color})`.
  The shapes are zod schemas in `src/api/types.ts`, taken from `agentcom/contracts/`.
  - `src/api/mock/loader.ts` (server-only) reads `data/shops/<slug>/shop.json` and `products.json`.
  - `src/api/http.ts` calls the REST API.
  - `src/api/index.ts` picks one of the two.
- **`floor_price` never leaves the server.** The loader doesn't declare it, zod strips it, and products are built field by field.
- Image paths follow `contracts/data.md`: `images/p01.webp` becomes `/shops/<slug>/p01.webp`.
  - `scripts/sync-shop-images.mjs` (run by `predev` and `prebuild`, or on its own with `npm run sync-shops`) copies `data/shops/*/images/*` into `public/shops/<slug>/`, which git ignores.
  - The same script writes `public/shops/manifest.json`. In production the loader only sends image URLs that are listed there. In dev it checks the disk and copies any image that appears later.
- A missing or half-written `data/shops` is fine. Bad files are skipped, and pages show their empty states or studio placeholders.

## Layout

```
src/
├── app/            routes: / · /shop/[slug] · /product/[id] · /agent (stub) · /settings · /design
├── design/         tokens.css (PLAN-PRODUCT §2.2), orb.css, motion.ts, providers (theme + reduced motion)
├── components/     ui/ (Button, Badge, Card, Chip, Switch, Sheet), catalogue/ (ShopCard, ProductCard, …), header, dock
├── visuals/        Orb (CSS version; the WebGL one comes in P05)
├── api/            contract types + mock / http clients
├── stores/         zustand (settings: low-data mode, persisted to localStorage)
└── lib/            utils, catalogue helpers
```

## Conventions

- **Colour:** use the tokens (`bg-bg`, `bg-surface`, `text-fg`, `text-muted`, `border-border`, …). Avoid `dark:` utilities, because tokens switch with `.light` and `.dark` on any subtree. `/design` relies on this to show both themes side by side.
- **Musika Glow** (`bg-glow`, `text-glow`, `ai-ring`, `<Orb/>`, `Button variant="agent"`) is only for AI presence.
- **`data-agent-id`:** every interactive element carries one, for example `shop-<slug>`, `product-<id>`, `wallet`, `agent-dock`, `negotiate-cta` or `size-<size>`. The ghost cursor targets these (`contracts/events.md`).
- **Motion:** use `FadeIn`, `Stagger` and `StaggerItem` from `components/motion`. Routes fade and rise 8 px through `app/template.tsx`. `MotionConfig reducedMotion="user"` and a CSS media query respect reduced motion.
- **Fonts:** Geist Sans and Geist Mono come from the `geist` package, and Instrument Serif from `@fontsource`. We don't use `next/font/google` because Google Fonts is blocked on the dev network.
