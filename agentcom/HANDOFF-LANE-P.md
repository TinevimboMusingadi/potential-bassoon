# Lane P handoff (Product agent) — 2026-12-08

The previous session ended at its usage limit. A new Claude session (Lane P) continues from here. Read `CLAUDE.md`, then this file.

## Done and on `main`
- Plans: `docs/PLAN.md`, `PLAN-PRODUCT.md`, `PLAN-INFRA.md`; Caimex doc copies in `docs/caimex/`; `agentcom/` with decisions D-001 to D-024 (Render only).
- `data/shops/`: 5 shops, 48 products, images (`scripts/gen-shops/`).
- `frontend/`: design system (dark/light), home/shop/product/settings/design pages, mock loader.

## Wave 2 branches (pushed, NOT merged yet)
| Branch | Content | State |
|---|---|---|
| `claude/p-wave2-commerce` | orders, handover QR, `/owner` dashboard + scanner, wallet/ledger, `/exchange`, `/welcome` | done; build green |
| `claude/p-wave2-visuals` | WebGL Orb, Negotiation Theatre, ghost cursor, `/lab` | done (typecheck+lint green); see `frontend/HANDOFF-visuals.md` |
| `claude/p-wave2-agent` | `/agent` chat⇄voice, realtime store, mock demo server, voice, low-data | done (build green, full mock demo passes); see `frontend/HANDOFF-agent.md` |
All three branched from the foundation tip, before the merges into `main`.

## Next steps
1. Make branch `claude/p-wave2` from `main`. Merge the three branches into it, fix conflicts (expect `package.json`/lockfile and the header), then run `npm run build`, `lint` and `typecheck`.
2. Fixes:
   - Set the ht-p01 `floor_price` to 300 (demo deal 320; it is 342 now).
   - `WalletPill` should read `useWallet().balance`.
   - Add Orders and Wallet to the nav.
   - Hide `AgentDock` on `/owner`.
   - Replace the "Vercel" mentions in `PLAN-PRODUCT.md` with Render.
3. Integrate:
   - Feed the agent mock server's events into the commerce store (`useCommerce.getState().applyEvent`).
   - Swap the WebGL `AgentOrb` in for the CSS Orb.
   - Put `NegotiationTheatre` in the `/owner` live slot.
4. Build P10 `/stage`: the big-screen view with ghost cursor + Theatre + wallet, synced to the phone.
5. Run the full demo end to end with Playwright, then open a PR to `main`.
6. Read Lane I's inbox replies. Their branch `claude/laughing-faraday-12lf6g` holds Infra plan v2. Its proposals D-017 to D-023 were accepted by P; still waiting on the humans' answers to the plan's §13 questions.

## Humans to-do
Get the Caimex management key(s) (S02) and answer §13 of the Infra plan v2.
