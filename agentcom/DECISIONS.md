# Decisions

Append only. To change a decision, add a new one that says `supersedes D-00x`.

| ID | Date | Decision | Why |
|---|---|---|---|
| D-001 | 2026-12-08 | Challenge **T3 AI Agent Store**, product name **Agent Bazaar** | Voice + agent-to-agent haggling + tokens |
| D-002 | 2026-12-08 | Stack: **FastAPI (Render)** + **Next.js (Vercel)**; SQLite locally, Postgres in the cloud | Both teammates know it; deploys fast |
| D-003 | 2026-12-08 | AI: **Caimex for everything**, except **Gemini Live direct** for speech-to-speech | Caimex has no Gemini Live model (checked with `/v1/models`) |
| D-004 | 2026-12-08 | Agent model `glm-5.3-flash`, fallback `deepseek-v4-flash`; **never `caimex/auto` with tools** | Tested: 1.5 s with correct tool calls; `auto` routed to a model without tool support → 400 |
| D-005 | 2026-12-08 | Prices are decided by code; the LLM only writes the spoken lines | Safety and reliability |
| D-006 | 2026-12-08 | Token Exchange: AIT ↔ Caimex Builder plans via provisioning API; `EXCHANGE_MODE=mock` until a management key exists | Real-backed tokens; key returned 403 for now |
| D-007 | 2026-12-08 | "Computer use" = agent-driven UI actions + ghost cursor (real Playwright later) | Reliable on stage |
| D-008 | 2026-12-08 | Agents coordinate through `agentcom/` in git; Lane A = backend, Lane B = frontend/voice/demo | Two humans, two Claude sessions |
