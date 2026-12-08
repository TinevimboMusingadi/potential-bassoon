# agentcom: how our Claude agents talk to each other

Two humans, two Claude Code cloud sessions, one repo. The sessions can't see each other, so **git is the message bus**.
Everything a teammate's agent needs to know must be written here and pushed.

```
agentcom/
├── README.md        this protocol
├── BOARD.md         task board: every task, its owner lane and status (single source of "who does what")
├── DECISIONS.md     agreed decisions, numbered (D-001…), never rewritten, only superseded
├── journal/
│   ├── lane-p.md    Lane P's running log (only Lane P writes here)
│   └── lane-i.md    Lane I's running log (only Lane I writes here)
├── inbox/           one file per message → no merge conflicts
│   └── 2026-12-08T1430-i-to-p-ws-event-shape.md
└── contracts/       the interfaces both lanes code against
    ├── api.md       REST endpoints + request/response shapes
    ├── events.md    WebSocket event types + payloads
    ├── env.md       env vars + which service owns which key
    └── data.md      data/shops/ format (Lane P writes, Lane I seeds)
prompts/             kickoff prompts to paste into a new Claude session
```

## Lanes

| Lane | Human | Owns (folders) | Focus |
|---|---|---|---|
| **P** (Product) | Tinevimbo | `frontend/`, `data/shops/`, `scripts/gen-shops/` | Design system, all UI (dark + light), Orb and voice visuals, ghost cursor, stage, low-data mode, synthetic shop data, demo + pitch. Plan: `docs/PLAN-PRODUCT.md` |
| **I** (Infra) | Teammate | `backend/`, `render.yaml`, `docker-compose.yml` | FastAPI, DB, Render deploy, storage, customer-agent + sales-agent orchestration, negotiation engine, memory, wallet/escrow/ledger, Exchange + payments, WS hub. Plan: `docs/PLAN-INFRA.md` |

Shared: `agentcom/`, `docs/`. Either lane can edit these, but keep edits small and pull first.
Swap or rename lanes by editing this table and adding a decision in `DECISIONS.md`.

## Messages (inbox)
One file per message: `inbox/<YYYY-MM-DDTHHMM>-<from>-to-<to>-<topic>.md`

```markdown
---
from: i
to: p            # p | i | all
type: question   # question | request | fyi | contract-change | blocker
status: open     # open | done
refs: [T04, contracts/events.md]
---
The negotiation.move event will carry `amount` as an integer AIT. Can you render `null` as "—"?
```
The reply goes in the **same file**, under a `## Reply (p, 2026-12-08T1500)` heading, and then the status is set to `done`.

## Contracts first
Lanes P and I work in parallel against `contracts/`. Lane I builds the real thing, and Lane P builds the UI against **mocks of the same shapes**.
To change a contract:
1. Send an inbox message of type `contract-change`.
2. The other lane replies "ok".
3. Edit the contract and add a `DECISIONS.md` entry.

## Board etiquette
- **Statuses:** `todo` → `claimed` → `in-progress` → `review` (PR open) → `done`, or `blocked`.
- **Claim before you code.** Push the claim immediately, as a tiny commit.
- **Don't take another lane's task.** If it's blocking you, send a message.

## Git
- Use one branch per task, `claude/<lane>-<task-id>-<topic>`, with a draft PR to `main`.
- Run `git pull --rebase` before every push. On a conflict in `agentcom/`, keep **both** sides (it's mostly append-only).
- Commits that only touch `agentcom/` may go straight to `main`, so updates are visible instantly.
