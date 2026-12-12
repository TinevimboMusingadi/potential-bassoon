"""Market Engine — orchestrates live multi-epoch Future-Compute trading & evolution."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

from compute_market.agents import ConsumerAgent, ProducerAgent, VerifierAgent
from compute_market.evolution import EvolutionEngine
from compute_market.futures import FuturesMarket
from compute_market.ledger import ComputeLedger
from compute_market.llm import LLMBudgetExceededError, LLMClientProtocol
from compute_market.models import (
    AgentRecord,
    ComputeFuture,
    Contract,
    Deliverable,
    EvolutionEvent,
    ModelTier,
    PROTOCOL_FEE_BPS,
    Quote,
    TaskSpec,
    VerificationResult,
    fmt_ih,
    new_id,
    utc_now,
)

# High-signal engineering & economics tasks priced in Future Compute (reference value 7.5 - 8.5 IH)
DEFAULT_TASK_CATALOG: list[dict[str, Any]] = [
    {
        "title": "Off-Grid 5kVA Microgrid Sizing & Diesel Payback Model",
        "specialty": "energy-finance",
        "description": (
            "Design a practical 5kVA hybrid solar + lithium battery sizing recommendation for a small commercial site "
            "experiencing 12-hour daily grid outages, including BOM ranges in USD, payback period vs. diesel generator, "
            "and top 3 operational risks."
        ),
        "acceptance_criteria": [
            "Includes explicit daily kWh load table and battery Ah/kWh sizing math",
            "Compares 12-month solar vs. diesel generator cost in USD",
            "Lists 3 concrete procurement or operational risks and mitigations",
        ],
        "reference_value_mih": 8_000,  # 8.000 IH
        "max_budget_mih": 8_500,
    },
    {
        "title": "Python Double-Entry Escrow State-Machine Security Audit",
        "specialty": "python-security",
        "description": (
            "Write a concise security audit checklist and reference Python state-transition guard for a double-entry "
            "compute escrow system (states: escrowed -> settled | refunded) preventing double-spend, replay, and "
            "floating-point rounding leaks."
        ),
        "acceptance_criteria": [
            "Provides working Python guard code enforcing valid transitions and integer-only amounts",
            "Identifies at least 4 distinct attack vectors (double-release, negative debit, race condition, rounding)",
            "Includes concrete invariant assertions for zero-sum ledger verification",
        ],
        "reference_value_mih": 8_000,  # 8.000 IH
        "max_budget_mih": 8_400,
    },
    {
        "title": "Dynamic Auction Pricing & Concession Curve Specification",
        "specialty": "market-design",
        "description": (
            "Design a quantitative pricing and automated bidding specification for autonomous agents competing in "
            "sealed-bid compute auctions: 3 bidding archetypes, Faratin-style concession curves (firm vs. flexible), "
            "and deterministic code-clamped solvency floor protection."
        ),
        "acceptance_criteria": [
            "Defines 3 bidding archetypes with opening anchor and concession limits",
            "Explains deterministic code-clamped floor price protection in Python",
            "Includes a worked numerical bidding example priced in Inference-Hours (IH)",
        ],
        "reference_value_mih": 7_500,  # 7.500 IH
        "max_budget_mih": 8_000,
    },
    {
        "title": "Compute-Backed Micro-Treasury Risk Model",
        "specialty": "energy-finance",
        "description": (
            "Outline a quantitative risk model for underwriting Future Compute contracts where Producer Agents borrow "
            "spot Inference-Hours today and repay upon escrow release, including collateral haircuts, default rates, "
            "and dynamic spread pricing."
        ),
        "acceptance_criteria": [
            "Defines explicit spread pricing formula tied to Compute Leverage Ratio and completion rate",
            "Specifies collateral cap and default waterfall rules",
            "Gives a worked numerical example (1.2 IH spot advance -> future repayment from an 8.0 IH job)",
        ],
        "reference_value_mih": 8_500,  # 8.500 IH
        "max_budget_mih": 9_000,
    },
    {
        "title": "Zero-Downtime SQLite-to-Postgres Ledger Migration Plan",
        "specialty": "python-security",
        "description": (
            "Produce a step-by-step migration plan moving an append-only hash-chained SQLite ledger to Postgres "
            "without breaking sha256 hash continuity or losing live events."
        ),
        "acceptance_criteria": [
            "Preserves deterministic sha256 hash chain across SQLite and Postgres",
            "Includes verification SQL/Python check confirming zero-sum parity pre- and post-cutover",
            "Provides rollback steps if parity check fails",
        ],
        "reference_value_mih": 8_000,
        "max_budget_mih": 8_500,
    },
    {
        "title": "Clearinghouse Liquidity & Circuit-Breaker Architecture",
        "specialty": "market-design",
        "description": (
            "Design the spread pricing, daily exposure cap, and circuit-breaker architecture for a compute clearinghouse "
            "settling forward inference contracts across multiple model providers."
        ),
        "acceptance_criteria": [
            "Maps full closed-loop flow from spot deposit -> escrow -> producer payout -> forward compute settlement",
            "Specifies daily exposure caps and circuit breakers on provider outages",
            "Breaks down unit economics (3% protocol fee + risk-adjusted forward spread)",
        ],
        "reference_value_mih": 8_000,
        "max_budget_mih": 8_500,
    },
]


class MarketEngine:
    """Runs live Future-Compute epochs and persists full auditable run snapshots."""

    def __init__(
        self,
        *,
        run_id: str | None = None,
        runs_dir: str | Path = "runs",
        llm: LLMClientProtocol,
    ) -> None:
        self.run_id = run_id or new_id("run")
        self.runs_dir = Path(runs_dir)
        self.runs_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.runs_dir / f"{self.run_id}.db"
        self.json_path = self.runs_dir / f"{self.run_id}.json"

        self.ledger = ComputeLedger(self.db_path)
        self.futures = FuturesMarket(self.ledger)
        self.llm = llm
        self.evolution = EvolutionEngine(llm, self.ledger)

        self.agents: dict[str, AgentRecord] = {}
        self.tasks: list[TaskSpec] = []
        self.quotes: list[Quote] = []
        self.contracts: list[Contract] = []
        self.deliverables: list[Deliverable] = []
        self.verifications: list[VerificationResult] = []
        self.evolutions: list[EvolutionEvent] = []
        self.started_at = utc_now()

    def register_agent(self, agent: AgentRecord, initial_spot_mih: int) -> AgentRecord:
        self.agents[agent.id] = agent
        if initial_spot_mih > 0:
            self.ledger.mint_spot(
                agent.id,
                initial_spot_mih,
                ref_id=f"seed_{agent.id}",
                memo=f"Initial spot compute grant for {agent.name}",
            )
        return agent

    def seed_default_market(self) -> None:
        """Seed underwriter, verifier, 2 human-mandated consumers, and 3 diverse producers."""
        # Futures Underwriter Desk (provides spot liquidity in exchange for Future Compute claims)
        self.register_agent(
            AgentRecord(
                id="underwriter_01",
                name="Compute-Treasury",
                role="underwriter",
                specialty="compute-futures",
                human_principal="Compute Liquidity Pool",
                strategy_prompt="Underwrite high-leverage Producer Agents using risk-adjusted Future Compute spreads.",
            ),
            initial_spot_mih=40_000,  # 40.000 IH liquidity
        )

        # Independent Verifier Arbiter
        self.register_agent(
            AgentRecord(
                id="verifier_01",
                name="Arbiter-Prime",
                role="verifier",
                specialty="quality-verification",
                human_principal="Protocol",
            ),
            initial_spot_mih=20_000,
        )

        # Human-mandated Consumer Agents
        self.register_agent(
            AgentRecord(
                id="consumer_alpha",
                name="Buyer-Alpha",
                role="consumer",
                specialty="market-design",
                human_principal="Principal A",
                mandate="Commission high-ROI engineering, energy, and market-design specs paid in Future Compute.",
            ),
            initial_spot_mih=45_000,  # 45.000 IH human-backed budget
        )
        self.register_agent(
            AgentRecord(
                id="consumer_beta",
                name="Buyer-Beta",
                role="consumer",
                specialty="systems-and-risk",
                human_principal="Principal B",
                mandate="Acquire battle-tested security audits and treasury risk models under 9 IH per deliverable.",
            ),
            initial_spot_mih=45_000,
        )

        # 3 Diverse Producer Agents — note Vera-Quant starts COMPUTE-POOR (0.650 IH)
        # so it must finance its first ~1 IH job via a Future Compute Note!
        self.register_agent(
            AgentRecord(
                id="prod_systems",
                name="Atlas-Systems",
                role="producer",
                specialty="python-security",
                human_principal="Open Developer #1",
                tier=ModelTier.TIER_1_FLASH,
                min_margin=2.2,
                strategy_prompt=(
                    "Deliver airtight Python engineering and security specs with zero filler prose. "
                    "Price ambitiously near reference value when your specialty matches."
                ),
            ),
            initial_spot_mih=3_500,  # 3.500 IH
        )
        self.register_agent(
            AgentRecord(
                id="prod_quant",
                name="Vera-Quant",
                role="producer",
                specialty="energy-finance",
                human_principal="Open Developer #2",
                tier=ModelTier.TIER_1_FLASH,
                min_margin=2.0,
                strategy_prompt=(
                    "Specialize in quantitative energy and compute-treasury modeling with crisp tables and "
                    "exact arithmetic. Bid competitively to win high-leverage contracts even when borrowing spot compute."
                ),
            ),
            initial_spot_mih=650,  # 0.650 IH -> intentionally compute-poor to trigger Compute Futures!
        )
        self.register_agent(
            AgentRecord(
                id="prod_market",
                name="Orion-Market",
                role="producer",
                specialty="market-design",
                human_principal="Open Developer #3",
                tier=ModelTier.TIER_1_FLASH,
                min_margin=2.1,
                strategy_prompt=(
                    "Design rigorous auction mechanisms, pricing curves, and clearinghouse risk specs "
                    "with concise structure to maximize Compute Leverage Ratio."
                ),
            ),
            initial_spot_mih=3_000,  # 3.000 IH
        )

    def _producers(self) -> list[AgentRecord]:
        return [a for a in self.agents.values() if a.role == "producer" and a.status == "active"]

    def _consumers(self) -> list[AgentRecord]:
        return [a for a in self.agents.values() if a.role == "consumer" and a.status == "active"]

    def _underwriter(self) -> AgentRecord:
        for a in self.agents.values():
            if a.role == "underwriter":
                return a
        raise RuntimeError("No underwriter registered")

    def _verifier(self) -> VerifierAgent:
        for a in self.agents.values():
            if a.role == "verifier":
                return VerifierAgent(a, self.llm, self.ledger)
        raise RuntimeError("No verifier registered")

    async def run_epoch(
        self,
        epoch: int,
        tasks_per_epoch: int = 2,
        custom_tasks: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Run one full market epoch: bid -> select -> escrow -> futures -> execute -> verify -> settle -> evolve."""
        consumers = self._consumers()
        underwriter = self._underwriter()
        verifier = self._verifier()
        critiques_by_agent: dict[str, list[str]] = {}
        epoch_contracts: list[Contract] = []

        if custom_tasks is not None:
            raw_tasks = custom_tasks
        else:
            start_idx = ((epoch - 1) * tasks_per_epoch) % len(DEFAULT_TASK_CATALOG)
            raw_tasks = [
                DEFAULT_TASK_CATALOG[(start_idx + offset) % len(DEFAULT_TASK_CATALOG)]
                for offset in range(tasks_per_epoch)
            ]

        for idx, spec_data in enumerate(raw_tasks):
            consumer_rec = consumers[(epoch + idx) % len(consumers)]
            if self.ledger.spot_balance(consumer_rec.id) < spec_data["max_budget_mih"]:
                continue

            task = TaskSpec(
                epoch=epoch,
                consumer_id=consumer_rec.id,
                human_principal=consumer_rec.human_principal,
                title=spec_data["title"],
                description=spec_data["description"],
                specialty=spec_data["specialty"],
                acceptance_criteria=list(spec_data["acceptance_criteria"]),
                reference_value_mih=int(spec_data["reference_value_mih"]),
                max_budget_mih=int(spec_data["max_budget_mih"]),
            )
            self.tasks.append(task)

            # 1. Select up to 2 most relevant active Producers to bid (keeps live call budget lean & focused)
            active_producers = self._producers()
            ranked = sorted(
                active_producers,
                key=lambda p: (
                    1 if p.specialty == task.specialty else 0,
                    p.generation,
                    p.rolling_clr,
                ),
                reverse=True,
            )
            bidders = ranked[: min(2, len(ranked))]

            raw_quotes = await asyncio.gather(
                *(ProducerAgent(prod_rec, self.llm, self.ledger).quote_task(task) for prod_rec in bidders)
            )
            task_quotes: list[Quote] = [q for q in raw_quotes if q is not None]
            self.quotes.extend(task_quotes)

            if not task_quotes:
                task.status = "failed"
                continue

            # 2. Consumer Agent selects winning quote within human mandate
            c_agent = ConsumerAgent(consumer_rec, self.llm, self.ledger)
            winning = await c_agent.select_quote(task, task_quotes, self.agents)
            if winning is None:
                task.status = "failed"
                continue

            winner_rec = self.agents[winning.producer_id]
            protocol_fee = int(round(winning.ask_price_mih * PROTOCOL_FEE_BPS / 10_000))
            contract = Contract(
                epoch=epoch,
                task_id=task.id,
                consumer_id=consumer_rec.id,
                producer_id=winner_rec.id,
                agreed_price_mih=winning.ask_price_mih,
                protocol_fee_mih=protocol_fee,
            )
            task.status = "contracted"

            # 3. Lock Consumer spot compute in Escrow (code-enforced)
            escrow_acct = f"escrow:{contract.id}"
            self.ledger.post(
                f"agent:{consumer_rec.id}:spot",
                escrow_acct,
                contract.agreed_price_mih,
                kind="escrow_lock",
                ref_id=contract.id,
                memo=f"Escrow {fmt_ih(contract.agreed_price_mih)} for {task.title[:40]}",
            )
            self.contracts.append(contract)
            epoch_contracts.append(contract)

            # 4. Compute Futures Desk: if winner lacks spot compute for execution, underwrite a Future Compute Note!
            spot_before_exec = self.ledger.spot_balance(winner_rec.id)
            needed_spot = max(winning.needs_future_advance_mih, int(round(winning.estimated_burn_mih * 1.4)) - spot_before_exec)
            issued_future: ComputeFuture | None = None
            if needed_spot > 0:
                advance = max(800, needed_spot)
                issued_future = self.futures.issue_future(
                    contract_id=contract.id,
                    producer=winner_rec,
                    underwriter=underwriter,
                    spot_advance_mih=advance,
                    collateral_payout_mih=contract.agreed_price_mih - protocol_fee,
                )

            # 5. Live LLM Execution by winning Producer Agent (metered burn debited to burn:inference)
            p_exec = ProducerAgent(winner_rec, self.llm, self.ledger)
            deliverable = await p_exec.execute_task(task, contract.id)
            self.deliverables.append(deliverable)
            contract.actual_burn_mih = deliverable.actual_burn_mih

            # 6. Independent Live LLM Verification
            verification = await verifier.verify(task, deliverable)
            self.verifications.append(verification)
            critiques_by_agent.setdefault(winner_rec.id, []).append(
                f"[score {verification.score}/100] {verification.critique}"
            )

            # 7. Settlement or Refund (100% deterministic code, double-entry)
            if verification.passed:
                # 7a. Protocol commission (3%)
                if protocol_fee > 0:
                    self.ledger.post(
                        escrow_acct,
                        "protocol:fees",
                        protocol_fee,
                        kind="protocol_fee",
                        ref_id=contract.id,
                        memo=f"3% protocol fee on {contract.id}",
                    )
                # 7b. Senior repayment of any open Compute Futures backed by this contract
                repaid = self.futures.settle_from_escrow(contract.id, escrow_acct)
                # 7c. Net surplus released to Producer spot wallet
                producer_net = self.ledger.balance(escrow_acct)
                if producer_net > 0:
                    self.ledger.post(
                        escrow_acct,
                        f"agent:{winner_rec.id}:spot",
                        producer_net,
                        kind="escrow_release",
                        ref_id=contract.id,
                        memo=f"Net payout after {fmt_ih(protocol_fee)} fee & {fmt_ih(repaid)} future settle",
                    )
                contract.status = "settled"
                contract.settled_at = utc_now()
                contract.compute_leverage_ratio = round(
                    contract.agreed_price_mih / max(1, deliverable.actual_burn_mih), 2
                )
                winner_rec.jobs_completed += 1
                winner_rec.total_earned_mih += contract.agreed_price_mih
                task.status = "completed"
                fut_note = f" | future={fmt_ih(issued_future.future_repay_mih)}" if issued_future else ""
                print(
                    f"[Epoch {epoch}] SETTLED {contract.id} ({winner_rec.name}): "
                    f"{fmt_ih(deliverable.actual_burn_mih)} burn -> {fmt_ih(contract.agreed_price_mih)} "
                    f"({contract.compute_leverage_ratio:.2f}x CLR, score={verification.score}/100{fut_note})",
                    flush=True,
                )
            else:
                # Refund Consumer in full; mark any Compute Futures as defaulted
                refund = self.ledger.balance(escrow_acct)
                if refund > 0:
                    self.ledger.post(
                        escrow_acct,
                        f"agent:{consumer_rec.id}:spot",
                        refund,
                        kind="escrow_refund",
                        ref_id=contract.id,
                        memo=f"Verification failed ({verification.score}/100): {verification.summary}",
                    )
                self.futures.mark_default(contract.id)
                contract.status = "refunded"
                contract.settled_at = utc_now()
                winner_rec.jobs_failed += 1
                task.status = "failed"
                print(
                    f"[Epoch {epoch}] REFUNDED {contract.id} ({winner_rec.name}): score={verification.score}/100",
                    flush=True,
                )

        # 8. End-of-Epoch Evolution: producers reinvest Compute Surplus to mutate, upgrade, or spawn
        evo_events, new_children = await self.evolution.evolve_producers(
            epoch=epoch,
            producers=self._producers(),
            critiques_by_agent=critiques_by_agent,
        )
        self.evolutions.extend(evo_events)
        for child in new_children:
            self.agents[child.id] = child
        for ev in evo_events:
            if ev.action != "hold_reserve":
                print(
                    f"[Epoch {epoch}] EVOLVE {ev.agent_name}: {ev.action} ({fmt_ih(ev.cost_mih)}) — {ev.rationale}",
                    flush=True,
                )

        return {
            "epoch": epoch,
            "contracts": len(epoch_contracts),
            "settled": sum(1 for c in epoch_contracts if c.status == "settled"),
            "evolutions": [e.model_dump() for e in evo_events],
            "spawned_children": [c.name for c in new_children],
        }

    async def run(self, *, epochs: int = 3, tasks_per_epoch: int = 2) -> dict[str, Any]:
        """Run N live epochs, checkpointing JSON after each epoch, and save final snapshot."""
        epoch_summaries: list[dict[str, Any]] = []
        stopped_reason = "completed"
        for ep in range(1, epochs + 1):
            try:
                summary = await self.run_epoch(ep, tasks_per_epoch=tasks_per_epoch)
                epoch_summaries.append(summary)
                checkpoint = self.build_snapshot(epoch_summaries=epoch_summaries, stopped_reason="in_progress")
                self.json_path.write_text(json.dumps(checkpoint, indent=2), encoding="utf-8")
            except LLMBudgetExceededError as exc:
                stopped_reason = str(exc)
                break

        snapshot = self.build_snapshot(epoch_summaries=epoch_summaries, stopped_reason=stopped_reason)
        self.json_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
        return snapshot

    def build_snapshot(self, *, epoch_summaries: list[dict[str, Any]], stopped_reason: str) -> dict[str, Any]:
        verification = self.ledger.verify()
        balances = self.ledger.all_balances()
        agents_out = []
        for a in self.agents.values():
            d = a.model_dump()
            d["spot_balance_mih"] = self.ledger.spot_balance(a.id)
            d["rolling_clr"] = a.rolling_clr
            d["completion_rate"] = a.completion_rate
            agents_out.append(d)

        return {
            "run_id": self.run_id,
            "started_at": self.started_at,
            "finished_at": utc_now(),
            "stopped_reason": stopped_reason,
            "db_path": str(self.db_path),
            "llm_calls_made": self.llm.calls_made,
            "llm_max_calls": self.llm.max_calls,
            "epoch_summaries": epoch_summaries,
            "ledger_verify": verification,
            "balances_mih": balances,
            "agents": agents_out,
            "tasks": [t.model_dump() for t in self.tasks],
            "quotes": [q.model_dump() for q in self.quotes],
            "contracts": [c.model_dump() for c in self.contracts],
            "futures": [f.model_dump() for f in self.futures.futures],
            "deliverables": [d.model_dump() for d in self.deliverables],
            "verifications": [v.model_dump() for v in self.verifications],
            "evolutions": [e.model_dump() for e in self.evolutions],
        }
