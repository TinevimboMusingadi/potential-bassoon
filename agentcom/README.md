# agentcom: how our Claude agents talk to each other

Two humans, two Claude Code cloud sessions, one repo. The sessions can't see each other, so **git is the message bus**.
Everything a teammate's agent needs to know must be written here and pushed.

```
agentcom/
├── README.md        this protocol
├── BOARD.md         task board: every task, its owner lane and status (single source of "who does what")
├── DECISIONS.md     agreed decisions, numbered (D-001…), never rewritten, only superseded
├── journal/
│   ├── lane-a.md    Lane A's running log (only Lane A writes here)
│   └── lane-b.md    Lane B's running log (only Lane B writes here)
├── inbox/           one file per message → no merge conflicts
│   └── 2026-12-08T1430-a-to-b-ws-event-shape.md
└── contracts/       the interfaces both lanes code against
    ├── api.md       REST endpoints + request/response shapes
    ├── events.md    WebSocket event types + payloads
    └── env.md       env vars + which service owns which key
```

## Lanes

| Lane | Human | Owns (folders) | Focus |
|---|---|---|---|
| **A** | Tinevimbo | `backend/` | FastAPI, DB, agents + negotiation engine, Caimex/Gemini clients, Exchange + payments, WebSocket hub |
| **B** | Teammate | `frontend/` | Next.js screens, voice (STT/TTS/Gemini Live in the browser), ghost cursor, stage view, low-data mode, PWA, demo + pitch |

Shared: `agentcom/`, `docs/`. Either lane can edit these, but keep edits small and pull first.
Swap or rename lanes by editing this table and adding a decision in `DECISIONS.md`.

## Messages (inbox)
One file per message: `inbox/<YYYY-MM-DDTHHMM>-<from>-to-<to>-<topic>.md`

```markdown
---
from: a
to: b            # a | b | all
type: question   # question | request | fyi | contract-change | blocker
status: open     # open | done
refs: [T04, contracts/events.md]
---
The negotiation.move event will carry `amount` as an integer AIT. Can you render `null` as "—"?
```
The reply goes in the **same file**, under a `## Reply (b, 2026-12-08T1500)` heading, and then the status is set to `done`.

## Contracts first
Lanes A and B work in parallel against `contracts/`. Lane A builds the real thing, and Lane B builds against **mocks of the same shapes**.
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
