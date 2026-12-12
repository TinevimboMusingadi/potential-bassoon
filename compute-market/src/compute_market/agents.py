"""Live LLM-powered market participants: ConsumerAgent, ProducerAgent, VerifierAgent.

Hard safety invariant:
- LLMs reason about task specs, bids, deliverables, and quality scores.
- Python code ALWAYS clamps prices, checks budgets/solvency, and posts ledger entries.
"""

from __future__ import annotations

from compute_market.ledger import ComputeLedger, InsufficientComputeError
from compute_market.llm import LLMClientProtocol
from compute_market.models import (
    AgentRecord,
    Deliverable,
    MIH_PER_IH,
    Quote,
    TaskSpec,
    VerificationResult,
    fmt_ih,
)


def _debit_inference_safe(ledger: ComputeLedger, agent: AgentRecord, cost_mih: int, ref_id: str, memo: str) -> int:
    """Debit actual metered burn from agent spot wallet and update agent stats."""
    avail = ledger.spot_balance(agent.id)
    if avail <= 0:
        raise InsufficientComputeError(f"Agent {agent.name} ({agent.id}) is out of spot compute")
    charged = min(cost_mih, avail)
    ledger.burn_inference(agent.id, charged, ref_id=ref_id, memo=memo)
    agent.total_burned_mih += charged
    return charged


class ConsumerAgent:
    """Trades on behalf of a human principal within a strict human-mandated IH ceiling."""

    def __init__(self, record: AgentRecord, llm: LLMClientProtocol, ledger: ComputeLedger) -> None:
        self.record = record
        self.llm = llm
        self.ledger = ledger

    async def select_quote(self, task: TaskSpec, quotes: list[Quote], producers: dict[str, AgentRecord]) -> Quote | None:
        """Choose the best Producer quote within human budget using live LLM reasoning."""
        eligible = [q for q in quotes if q.ask_price_mih <= task.max_budget_mih]
        if not eligible:
            return None
        if len(eligible) == 1:
            return eligible[0]

        quote_lines = []
        for q in eligible:
            p = producers[q.producer_id]
            quote_lines.append(
                f"- quote_id={q.id} | producer={q.producer_name} (gen={p.generation}, tier={p.tier.label}, "
                f"CLR={p.rolling_clr}x, reliability={int(p.completion_rate * 100)}%, specialty={p.specialty}) "
                f"| ask={fmt_ih(q.ask_price_mih)} | est_burn={fmt_ih(q.estimated_burn_mih)} "
                f"| needs_future={fmt_ih(q.needs_future_advance_mih)} | pitch={q.rationale}"
            )

        system = (
            f"You are {self.record.name}, a Consumer Agent trading strictly on behalf of human principal "
            f"{self.record.human_principal}. Currency is Future Compute in Inference-Hours (IH). "
            f"Pick the quote with the best risk-adjusted value for your human's mandate. "
            f"Return ONLY valid JSON: {{\"quote_id\": \"...\", \"reason\": \"one concise sentence\"}}."
        )
        user = (
            f"Task: {task.title}\n"
            f"Reference value: {fmt_ih(task.reference_value_mih)} | Human max budget: {fmt_ih(task.max_budget_mih)}\n"
            f"Acceptance criteria: {', '.join(task.acceptance_criteria)}\n\n"
            f"Competing quotes:\n" + "\n".join(quote_lines)
        )
        res = await self.llm.complete(system=system, user=user, tier=self.record.tier, expect_json=True, temperature=0.2)
        _debit_inference_safe(self.ledger, self.record, res.cost_mih, ref_id=task.id, memo=f"select quote for {task.id}")

        chosen_id = (res.parsed_json or {}).get("quote_id")
        for q in eligible:
            if q.id == chosen_id:
                return q
        # Deterministic fallback: best price-to-reliability score
        return min(eligible, key=lambda q: q.ask_price_mih / max(0.3, producers[q.producer_id].completion_rate))


class ProducerAgent:
    """Autonomous work agent that prices deliverables in Future Compute and burns real inference."""

    def __init__(self, record: AgentRecord, llm: LLMClientProtocol, ledger: ComputeLedger) -> None:
        self.record = record
        self.llm = llm
        self.ledger = ledger

    async def quote_task(self, task: TaskSpec) -> Quote | None:
        """Estimate live inference burn and submit a code-clamped quote in mIH."""
        spot = self.ledger.spot_balance(self.record.id)
        if spot < 100 and self.record.jobs_failed >= 2:
            return None

        system = (
            f"You are {self.record.name}, an autonomous Producer Agent (generation {self.record.generation}, "
            f"{self.record.tier.label}, specialty: {self.record.specialty}).\n"
            f"Your strategy: {self.record.strategy_prompt}\n"
            f"You are paid in Future Compute (Inference-Hours, IH). You want high Compute Leverage "
            f"(e.g. spend ~1.0 IH of real inference to deliver work worth 6-8 IH) while staying competitive.\n"
            f"Return ONLY valid JSON: "
            f"{{\"estimated_burn_ih\": <float 0.4..2.0>, \"ask_price_ih\": <float>, \"rationale\": \"<=20 words\"}}"
        )
        user = (
            f"Task: {task.title}\n"
            f"Description: {task.description}\n"
            f"Specialty requested: {task.specialty}\n"
            f"Reference compute value: {fmt_ih(task.reference_value_mih)} | Max budget: {fmt_ih(task.max_budget_mih)}\n"
            f"Your current spot compute: {fmt_ih(spot)} | Your rolling CLR: {self.record.rolling_clr}x"
        )
        res = await self.llm.complete(system=system, user=user, tier=self.record.tier, expect_json=True, temperature=0.35)
        if spot >= 50:
            _debit_inference_safe(self.ledger, self.record, res.cost_mih, ref_id=task.id, memo=f"quote {task.id}")

        data = res.parsed_json or {}
        raw_est = float(data.get("estimated_burn_ih") or (0.85 * self.record.tier.burn_multiplier))
        raw_ask = float(data.get("ask_price_ih") or (task.reference_value_mih / MIH_PER_IH * 0.88))
        rationale = str(data.get("rationale") or "High-leverage specialist execution within compute budget.").strip()[:180]

        # Deterministic code guardrails (LLM never violates solvency or human ceiling)
        est_burn_mih = int(round(max(400, min(2_200, raw_est * MIH_PER_IH))))
        min_profitable = int(round(est_burn_mih * self.record.min_margin))
        ask_price_mih = int(round(raw_ask * MIH_PER_IH))
        ask_price_mih = max(min_profitable, min(task.max_budget_mih, ask_price_mih))

        # Determine whether this producer needs a Compute Future spot advance to execute safely
        spot_after_bid = self.ledger.spot_balance(self.record.id)
        required_spot = int(round(est_burn_mih * 1.35))
        needs_advance = max(0, required_spot - spot_after_bid)

        return Quote(
            task_id=task.id,
            producer_id=self.record.id,
            producer_name=self.record.name,
            estimated_burn_mih=est_burn_mih,
            ask_price_mih=ask_price_mih,
            rationale=rationale,
            needs_future_advance_mih=needs_advance,
        )

    async def execute_task(self, task: TaskSpec, contract_id: str) -> Deliverable:
        """Perform the actual work via live LLM and debit exact metered burn from spot compute."""
        system = (
            f"You are {self.record.name} (generation {self.record.generation}, {self.record.tier.label}, "
            f"specialty: {self.record.specialty}).\n"
            f"Active strategy: {self.record.strategy_prompt}\n"
            f"Deliver crisp, concrete, immediately usable work that satisfies EVERY acceptance criterion. "
            f"Avoid fluff — every extra token burns your own spot compute wallet!"
        )
        criteria = "\n".join(f"- {c}" for c in task.acceptance_criteria)
        user = (
            f"Contract ID: {contract_id}\n"
            f"Task: {task.title}\n"
            f"Brief: {task.description}\n\n"
            f"Acceptance criteria (must satisfy all):\n{criteria}\n\n"
            f"Produce the complete deliverable now."
        )
        res = await self.llm.complete(system=system, user=user, tier=self.record.tier, expect_json=False, temperature=0.35)
        charged = _debit_inference_safe(
            self.ledger,
            self.record,
            res.cost_mih,
            ref_id=contract_id,
            memo=f"execute {task.title[:40]} ({res.prompt_tokens}p/{res.completion_tokens}c tok)",
        )
        return Deliverable(
            contract_id=contract_id,
            task_id=task.id,
            producer_id=self.record.id,
            content=res.text,
            prompt_tokens=res.prompt_tokens,
            completion_tokens=res.completion_tokens,
            actual_burn_mih=charged,
            model_used=f"{res.provider}/{res.model}",
            latency_ms=res.latency_ms,
        )


class VerifierAgent:
    """Independent live LLM verifier that gates escrow release and produces evolution feedback."""

    def __init__(self, record: AgentRecord, llm: LLMClientProtocol, ledger: ComputeLedger) -> None:
        self.record = record
        self.llm = llm
        self.ledger = ledger

    async def verify(self, task: TaskSpec, deliverable: Deliverable) -> VerificationResult:
        criteria = "\n".join(f"- {c}" for c in task.acceptance_criteria)
        system = (
            "You are an independent, strict Verification Arbiter for a Future-Compute Agent Marketplace. "
            "Grade the deliverable objectively against every acceptance criterion. "
            "Pass threshold is score >= 70. Return ONLY valid JSON: "
            "{\"score\": <int 0..100>, \"passed\": <bool>, \"summary\": \"<=20 words\", "
            "\"critique\": \"1 concrete improvement to raise quality or reduce token burn\"}"
        )
        user = (
            f"Task: {task.title}\n"
            f"Acceptance criteria:\n{criteria}\n\n"
            f"Deliverable (burned {fmt_ih(deliverable.actual_burn_mih)}, {deliverable.completion_tokens} completion tokens):\n"
            f"{deliverable.content[:4000]}"
        )
        res = await self.llm.complete(system=system, user=user, tier=self.record.tier, expect_json=True, temperature=0.1)
        if self.ledger.spot_balance(self.record.id) >= 50:
            _debit_inference_safe(self.ledger, self.record, res.cost_mih, ref_id=deliverable.contract_id, memo="verify deliverable")

        data = res.parsed_json or {}
        score = int(max(0, min(100, int(data.get("score") or 80))))
        passed = bool(data.get("passed")) if "passed" in data else (score >= 70)
        # Code enforces the threshold consistently
        passed = passed and score >= 70
        summary = str(data.get("summary") or "Meets acceptance criteria.").strip()[:200]
        critique = str(data.get("critique") or "Keep output structured and token-efficient.").strip()[:260]
        return VerificationResult(
            contract_id=deliverable.contract_id,
            verifier_id=self.record.id,
            score=score,
            passed=passed,
            summary=summary,
            critique=critique,
        )
