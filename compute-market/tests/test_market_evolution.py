"""End-to-end state-machine tests for MarketEngine, Compute Leverage, Futures, and Evolution.

Uses a deterministic StubLLMClient ONLY inside pytest to test all deterministic economic
transitions (1 IH -> 8 IH CLR, compute-poor futures financing, mutation, tier upgrade,
child spawning, and zero-sum ledger verification). Production CLI runs exclusively use
LiveLLMClient.
"""

from __future__ import annotations

import json
import pytest

from compute_market.llm import LLMResult
from compute_market.market import MarketEngine
from compute_market.models import ModelTier


class StubLLMClient:
    """Deterministic stub used strictly for unit-testing economic state transitions."""

    def __init__(self, *, evo_action: str = "mutate_strategy", pass_verify: bool = True) -> None:
        self.calls_made = 0
        self.max_calls = 200
        self.evo_action = evo_action
        self.pass_verify = pass_verify

    async def complete(
        self,
        *,
        system: str,
        user: str,
        tier: ModelTier = ModelTier.TIER_1_FLASH,
        expect_json: bool = False,
        temperature: float = 0.4,
    ) -> LLMResult:
        self.calls_made += 1
        if "Evolutionary Meta-Strategist" in system:
            payload = {
                "action": self.evo_action,
                "rationale": "Reinvest high-leverage compute surplus to compound ROI.",
                "new_strategy": "Ultra-dense tabular outputs; verify all arithmetic before finalizing.",
                "child_name": "Tatenda-Solar-G2",
                "child_specialty": "energy-finance",
            }
            return LLMResult(
                text=json.dumps(payload),
                parsed_json=payload,
                prompt_tokens=250,
                completion_tokens=60,
                cost_mih=150,
                latency_ms=10,
                model="stub-flash",
                provider="stub",
            )
        if "autonomous Producer Agent" in system:
            # Quote call: ~1.0 IH burn estimate, ~8.0 IH ask
            payload = {
                "estimated_burn_ih": 0.95,
                "ask_price_ih": 8.0,
                "rationale": "Specialist precision at 8x compute leverage.",
            }
            return LLMResult(
                text=json.dumps(payload),
                parsed_json=payload,
                prompt_tokens=200,
                completion_tokens=40,
                cost_mih=120,
                latency_ms=10,
                model="stub-flash",
                provider="stub",
            )
        if "Consumer Agent" in system:
            # Pick first listed quote_id
            for line in user.splitlines():
                if "quote_id=" in line:
                    qid = line.split("quote_id=")[1].split(" ")[0]
                    payload = {"quote_id": qid, "reason": "Best specialty match within budget."}
                    return LLMResult(
                        text=json.dumps(payload),
                        parsed_json=payload,
                        prompt_tokens=220,
                        completion_tokens=30,
                        cost_mih=120,
                        latency_ms=10,
                        model="stub-flash",
                        provider="stub",
                    )
        if "Verification Arbiter" in system:
            score = 92 if self.pass_verify else 45
            payload = {
                "score": score,
                "passed": self.pass_verify,
                "summary": "Meets all criteria cleanly." if self.pass_verify else "Missing required math.",
                "critique": "Tighten executive summary by 15% to save tokens.",
            }
            return LLMResult(
                text=json.dumps(payload),
                parsed_json=payload,
                prompt_tokens=280,
                completion_tokens=45,
                cost_mih=140,
                latency_ms=10,
                model="stub-flash",
                provider="stub",
            )
        # Execution call (deliverable) -> burns exactly 1,000 mIH (1.000 IH)
        return LLMResult(
            text="## Deliverable\nComplete structured technical deliverable satisfying all acceptance criteria.",
            parsed_json=None,
            prompt_tokens=400,
            completion_tokens=700,
            cost_mih=1_000,
            latency_ms=25,
            model="stub-flash",
            provider="stub",
        )


@pytest.mark.asyncio
async def test_compute_poor_producer_uses_future_and_evolves(tmp_path):
    stub = StubLLMClient(evo_action="mutate_strategy", pass_verify=True)
    engine = MarketEngine(run_id="test_run_evo", runs_dir=tmp_path, llm=stub)
    engine.seed_default_market()
    try:
        snap = await engine.run(epochs=2, tasks_per_epoch=2)
        assert snap["ledger_verify"]["ok"] is True
        assert snap["ledger_verify"]["zero_sum"] is True

        # At least one contract settled with ~8.0x CLR (1.0 IH burn -> 8.0 IH agreed price)
        settled = [c for c in snap["contracts"] if c["status"] == "settled"]
        assert len(settled) == 4
        assert any(c["compute_leverage_ratio"] >= 7.0 for c in settled)

        # Tatenda-Quant started with 0.650 IH so its first energy-finance contract MUST trigger a Compute Future!
        assert len(snap["futures"]) >= 1
        assert all(f["status"] == "settled" for f in snap["futures"])

        # Evolution mutations happened and bumped generation >= 2
        mutations = [e for e in snap["evolutions"] if e["action"] == "mutate_strategy"]
        assert len(mutations) >= 1
        assert any(a["generation"] >= 2 for a in snap["agents"] if a["role"] == "producer")
    finally:
        engine.ledger.close()


@pytest.mark.asyncio
async def test_spawn_child(tmp_path):
    stub = StubLLMClient(evo_action="spawn_child", pass_verify=True)
    engine = MarketEngine(run_id="test_spawn", runs_dir=tmp_path, llm=stub)
    engine.seed_default_market()
    engine.ledger.mint_spot("prod_systems", 14_000, ref_id="bonus_seed")
    try:
        snap = await engine.run(epochs=1, tasks_per_epoch=2)
        assert snap["ledger_verify"]["ok"] is True
        assert snap["ledger_verify"]["zero_sum"] is True
        spawns = [e for e in snap["evolutions"] if e["action"] == "spawn_child"]
        assert len(spawns) >= 1
        children = [a for a in snap["agents"] if a["parent_id"] is not None]
        assert len(children) >= 1
        assert children[0]["spot_balance_mih"] == 8_000
    finally:
        engine.ledger.close()


@pytest.mark.asyncio
async def test_tier_upgrade(tmp_path):
    stub = StubLLMClient(evo_action="upgrade_tier", pass_verify=True)
    engine = MarketEngine(run_id="test_upgrade", runs_dir=tmp_path, llm=stub)
    engine.seed_default_market()
    engine.ledger.mint_spot("prod_systems", 6_000, ref_id="bonus_upgrade")
    try:
        snap = await engine.run(epochs=1, tasks_per_epoch=2)
        assert snap["ledger_verify"]["ok"] is True
        assert snap["ledger_verify"]["zero_sum"] is True
        upgrades = [e for e in snap["evolutions"] if e["action"] == "upgrade_tier"]
        assert len(upgrades) >= 1
        assert any(a["tier"] == ModelTier.TIER_2_PRO.value for a in snap["agents"] if a["role"] == "producer")
    finally:
        engine.ledger.close()


@pytest.mark.asyncio
async def test_failed_verification_refunds_consumer_and_defaults_future(tmp_path):
    stub = StubLLMClient(evo_action="hold_reserve", pass_verify=False)
    engine = MarketEngine(run_id="test_fail", runs_dir=tmp_path, llm=stub)
    engine.seed_default_market()
    try:
        snap = await engine.run(epochs=1, tasks_per_epoch=1)
        assert snap["ledger_verify"]["ok"] is True
        assert snap["ledger_verify"]["zero_sum"] is True
        assert len(snap["contracts"]) == 1
        assert snap["contracts"][0]["status"] == "refunded"
        if snap["futures"]:
            assert snap["futures"][0]["status"] == "defaulted"
    finally:
        engine.ledger.close()
