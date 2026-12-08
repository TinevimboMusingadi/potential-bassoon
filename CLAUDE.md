# MusikaAI: instructions for every Claude session

Two people work on this repo, each with their own Claude Code (cloud) session. The sessions coordinate **only through git**, in the `agentcom/` folder.

## At the start of every session (do this first)
1. Run `git pull --rebase origin main`.
2. Read these, in order:
   - `agentcom/README.md` (the protocol)
   - `agentcom/BOARD.md` (who is doing what)
   - your lane's journal in `agentcom/journal/`
   - any message in `agentcom/inbox/` addressed to your lane that has `status: open`
3. Read `docs/PLAN.md` sections only as the task needs them. The plan is the source of truth for the product.
4. Know your lane. If your human hasn't said, ask them:
   - **Lane P (Product):** UI, design, voice visuals, synthetic shop data. Plan: `docs/PLAN-PRODUCT.md`.
   - **Lane I (Infra):** backend, DB, deploy, agent orchestration, money. Plan: `docs/PLAN-INFRA.md`.

## While working
- **Claim a task on `BOARD.md` before starting it.** Commit and push the claim right away, so the other lane sees it.
- **Work on a branch:** `claude/<lane>-<task-id>-<short-topic>`, e.g. `claude/i-I07-negotiation-engine` or `claude/p-P05-orb`. Open a draft PR to `main`.
- **Never change a shared contract (`agentcom/contracts/`) silently.** Propose the change through the inbox, and record it in `DECISIONS.md` once it's agreed.
- **Need something from the other lane?** Write an inbox message. Don't edit their files.

## At the end of every session (or every ~45 minutes)
- Append to your journal: what you did, what's next, what's blocked.
- Update your rows on `BOARD.md`.
- Close inbox messages you answered by setting `status: done`.
- Commit and push: `agentcom: <lane> update`.

## Hard rules
- **Never commit secrets.** Keys live only in `backend/.env` (git-ignored) or in the Render/Vercel settings. The example file is `backend/.env.example`.
- **No AI ever moves money.** Wallet, escrow and exchange changes happen only through server state machines and human approval (PLAN §11).
- **Prices come from code, not from the LLM** (PLAN §5.3).
- **Keep `prototype/` working.** It is the stage backup.
