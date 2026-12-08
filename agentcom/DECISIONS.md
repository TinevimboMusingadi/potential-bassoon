# Decisions

Append only. To change a decision, add a new one that says `supersedes D-00x`.

| ID | Date | Decision | Why |
|---|---|---|---|
| D-001 | 2026-12-08 | Challenge **T3 AI Agent Store**, product name **Agent Bazaar** (renamed in D-009) | Voice + agent-to-agent haggling + tokens |
| D-002 | 2026-12-08 | Stack: **FastAPI (Render)** + **Next.js (Vercel)**; SQLite locally, Postgres in the cloud | Both teammates know it; deploys fast |
| D-003 | 2026-12-08 | AI: **Caimex for everything**, except **Gemini Live direct** for speech-to-speech | Caimex has no Gemini Live model (checked with `/v1/models`) |
| D-004 | 2026-12-08 | Agent model `glm-5.3-flash`, fallback `deepseek-v4-flash`; **never `caimex/auto` with tools** | Tested: 1.5 s with correct tool calls; `auto` routed to a model without tool support → 400 |
| D-005 | 2026-12-08 | Prices are decided by code; the LLM only writes the spoken lines | Safety and reliability |
| D-006 | 2026-12-08 | Token Exchange: AIT ↔ Caimex Builder plans via provisioning API; `EXCHANGE_MODE=mock` until a management key exists | Real-backed tokens; key returned 403 for now |
| D-007 | 2026-12-08 | "Computer use" = agent-driven UI actions + ghost cursor (real Playwright later) | Reliable on stage |
| D-008 | 2026-12-08 | Agents coordinate through `agentcom/` in git; Lane A = backend, Lane B = frontend/voice/demo | Two humans, two Claude sessions |
| D-009 | 2026-12-08 | Product renamed **MusikaAI** (*musika* = "market" in Shona). Western, premium design; **dark + light mode** | Human's call |
| D-010 | 2026-12-08 | Lanes re-cut, superseding D-008: **Lane P (Product, Tinevimbo)** = UI, design, voice visuals, synthetic data, demo; **Lane I (Infra, teammate)** = backend, DB, deploy, agent orchestration, money | Human's call |
| D-011 | 2026-12-08 | Demo shop data is synthetic and lives in git at `data/shops/` (format in `contracts/data.md`); images are served by Vercel from `frontend/public/shops/` | No blob storage needed for the demo; both lanes share one source |
| D-012 | 2026-12-08 | Negotiation pacing uses a client `tts.done` ack with a timeout fallback | Voices never overlap on stage |
| D-013 | 2026-12-08 | **Escrow releases at handover, not at approval.** Approval creates an order; the customer's one-time handover QR, scanned by the shop owner or rider, releases the tokens. Auto-refund on timeout | Proof of delivery; stronger trust story |
| D-014 | 2026-12-08 | Add a **shop-owner dashboard** (`/owner`) with orders, QR scanner, agent studio and earnings; owners get the WS room `shop:{id}` | Two-sided marketplace; demo handover moment |
| D-015 | 2026-12-08 | Demo focus: **suits (Harare Tailoring) + wristwatches (Sable & Steel)**, 12 products each; other shops get 8 | Human's call |
| D-016 | 2026-12-08 | **Agent Wallets:** each agent gets its own restricted Caimex key (workspace-owned, budget + model allow-list + rpm) minted by a management key; agent compute is metered per agent, and refuelling = raising the key budget. Shop-owner payments can use Caimex's own EcoCash/Paynow/Sasai top-ups + transfers | Makes "agents paid for with AI tokens" literally true, on the sponsor's platform |
| D-024 | 2026-12-08 | **Hosting: Render only** (replaces Vercel). Frontend = a Next.js Render web service (`npm run build && npm start`; the prebuild copies shop images to `public/shops/`); backend = a FastAPI Render web service + Render Postgres + a persistent disk for blobs. **Lane I owns all deploy config** (`render.yaml` blueprint for both services) | Humans' call: one platform |
| D-025 | 2026-12-08 | The concierge's **live voice uses Gemini Live direct** (ephemeral token minted by the backend), sharing one tool registry and one conversation with chat; live transcripts are posted back and appear in the chat thread. Shop agents stay on Caimex (lines + TTS) | Human's call; Gemini Live models verified (`gemini-3.1-flash-live-preview`, `gemini-3.8-live`, `gemini-4-live`) |
| D-026 | 2026-12-08 | `ui.action` gains `type`, `submit`, `set_filter`, `select`, `open_negotiation`: the agent drives real app features (search box, filters), not just scrolling | Human's call: "computer use" must be real |
