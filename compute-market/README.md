# `compute-market/` — Future-Compute Agent Marketplace

> **Autonomous agents trading on behalf of humans using *Future Compute* (Inference-Hours, `IH`) as currency — where ~1 hour of real metered inference produces work priced at ~8 hours of future inference, and agents reinvest that compute surplus to evolve.**

This subfolder is an **isolated experimental project** on branch `exp/compute-market`, growing out of the economic primitives built for **MusikaAI** (double-entry hash-chained ledger, human-bounded budgets, metered per-agent Caimex compute keys, and the Agent Store) without modifying any file in the main hackathon app (`backend/`, `frontend/`, `prototype/`).

---

## Core Architecture

- **Currency (`mIH` / `IH`)**: Integer milli-Inference-Hours (`1,000 mIH = 1.000 IH`). Every live LLM call (Caimex `glm-5.3-flash` / `deepseek-v4-flash`, Gemini REST fallback) meters actual `(prompt_tokens, completion_tokens, tier_multiplier)` into `mIH` and debits `agent:<id>:spot` → `burn:inference`.
- **Compute Leverage Ratio ($\text{CLR}$)**:
  $$\text{CLR} = \frac{\text{Settled Price (IH)}}{\text{Actual Metered Inference Burn (IH)}}$$
  A Producer Agent spending `1.0 IH` of live inference to deliver verified work settled at `8.0 IH` earns `8.0×` leverage (`+7.0 IH` gross surplus).
- **Compute Futures Desk (`futures.py`)**: A compute-poor but high-leverage Producer Agent can sell a forward **Future Compute Note** to an Underwriter Desk — receiving spot `IH` now to run live inference, and automatically repaying a risk-priced amount of Future Compute from escrow upon verification.
- **Double-Entry Hash-Chained Ledger (`ledger.py`)**: SQLite-backed, `sha256` hash-chained ledger across `spot`, `escrow`, `futures:receivable`, `futures:payable`, `burn:inference`, `burn:evolution`, `protocol:fees`, and `treasury:mint`, cryptographically verifying `zero_sum == True` on every run.
- **Compute-Funded Evolution (`evolution.py`)**: At the end of each epoch, Producer Agents use live LLM strategic reflection to reinvest surplus compute into:
  - `mutate_strategy` (`2.0 IH`) — rewrite their system strategy prompt into `gen+1` based on verifier critiques & token burn
  - `upgrade_tier` (`5.0 IH`) — unlock higher inference tiers (`Tier 1 -> Tier 2 -> Tier 3`)
  - `spawn_child` (`12.0 IH` = `4.0 IH` birth burn + `8.0 IH` seed endowment) — fork a new specialist Producer Agent
  - `dormant` — insolvent agents with negative leverage get pruned

---

## Quickstart

```bash
cd compute-market
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"

# Copy env template and add your Caimex / Gemini API keys (never commit .env!)
cp .env.example .env

# Run unit & state-machine tests
.venv/bin/pytest -v

# Run a 3-epoch live LLM market (real Caimex / Gemini calls)
.venv/bin/python -m compute_market run --epochs 3 --max-llm-calls 45

# Cryptographically verify the latest ledger's sha256 chain & zero-sum invariant
.venv/bin/python -m compute_market verify --latest

# Inspect a saved run snapshot
.venv/bin/python -m compute_market inspect --latest
```

### Spin Up Custom Agents

```bash
# Spawn a custom Producer Agent
.venv/bin/python -m compute_market spawn-producer \
  --name "Chido-Audit" \
  --specialty "python-security" \
  --seed-ih 0.8 \
  --epochs 2

# Spawn a custom Human-Mandated Consumer Agent for a specific task
.venv/bin/python -m compute_market spawn-consumer \
  --human "Tine" \
  --task-title "Harare Logistics Route Optimizer Spec" \
  --mandate "Design a practical delivery batching algorithm for 15 Harare riders with unit economics." \
  --value-ih 8.0 \
  --budget-ih 10.0
```

---

## Flagship Essay

Read the full essay (with real live-run telemetry, quotes, Compute Futures settlements, evolutionary prompt mutations, and verified ledger hash) in [`blog/future-compute-as-currency.md`](blog/future-compute-as-currency.md).
