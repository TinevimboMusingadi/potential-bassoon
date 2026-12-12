"""Evolution Engine — agents reinvest Future-Compute surplus to mutate, upgrade, or spawn.

At the end of each epoch, every Producer Agent reviews its real metered burn,
Compute Leverage Ratio (CLR), verifier critiques, and spot compute reserve:
  - `spawn_child` (12.0 IH = 4.0 IH birth burn + 8.0 IH seed endowment) -> fork a specialist child
  - `upgrade_tier` (5.0 IH burn) -> unlock stronger inference tier
  - `mutate_strategy` (2.0 IH burn) -> LLM meta-critic rewrites strategy_prompt into gen+1
  - `hold_reserve` (0 IH) -> accumulate spot liquidity
  - `dormant` -> pruned when spot compute < 0.300 IH and unable to operate
"""

from __future__ import annotations

from compute_market.ledger import ComputeLedger
from compute_market.llm import LLMClientProtocol
from compute_market.models import (
    AgentRecord,
    COST_MUTATE_STRATEGY_MIH,
    COST_SPAWN_BIRTH_BURN_MIH,
    COST_SPAWN_CHILD_SEED_MIH,
    COST_SPAWN_TOTAL_MIH,
    COST_UPGRADE_TIER_MIH,
    EvolutionEvent,
    ModelTier,
    fmt_ih,
)

MIN_SURVIVAL_RESERVE_MIH = 1_500  # Keep at least 1.5 IH spot reserve after evolution spend


class EvolutionEngine:
    """Drives compute-funded evolution across Producer Agents between epochs."""

    def __init__(self, llm: LLMClientProtocol, ledger: ComputeLedger) -> None:
        self.llm = llm
        self.ledger = ledger

    async def evolve_producers(
        self,
        *,
        epoch: int,
        producers: list[AgentRecord],
        critiques_by_agent: dict[str, list[str]],
        max_population: int = 8,
    ) -> tuple[list[EvolutionEvent], list[AgentRecord]]:
        events: list[EvolutionEvent] = []
        new_children: list[AgentRecord] = []

        for agent in producers:
            if agent.status != "active":
                continue

            spot = self.ledger.spot_balance(agent.id)

            # Economic pruning: insolvent with no successful jobs
            if spot < 300 and agent.jobs_completed == 0 and agent.jobs_failed > 0:
                agent.status = "dormant"
                events.append(
                    EvolutionEvent(
                        epoch=epoch,
                        agent_id=agent.id,
                        agent_name=agent.name,
                        action="dormant",
                        cost_mih=0,
                        rationale=f"Spot compute exhausted ({fmt_ih(spot)}) with negative leverage; agent pruned.",
                    )
                )
                continue

            surplus = spot - MIN_SURVIVAL_RESERVE_MIH
            if surplus < COST_MUTATE_STRATEGY_MIH:
                events.append(
                    EvolutionEvent(
                        epoch=epoch,
                        agent_id=agent.id,
                        agent_name=agent.name,
                        action="hold_reserve",
                        cost_mih=0,
                        rationale=f"Spot {fmt_ih(spot)} below reinvestment threshold; preserving working compute.",
                    )
                )
                continue

            # Determine affordable evolutionary moves in deterministic code
            affordable: list[str] = ["mutate_strategy", "hold_reserve"]
            if agent.tier.next_tier is not None and surplus >= COST_UPGRADE_TIER_MIH:
                affordable.append("upgrade_tier")
            if len(producers) + len(new_children) < max_population and surplus >= COST_SPAWN_TOTAL_MIH:
                affordable.append("spawn_child")

            critiques = critiques_by_agent.get(agent.id) or ["Increase Compute Leverage by cutting fluff tokens."]
            system = (
                "You are an Evolutionary Meta-Strategist for an autonomous Producer Agent funded by Future Compute. "
                "Decide how to reinvest its earned Inference-Hours surplus to maximize future Compute Leverage (CLR). "
                "Choose ONLY from the allowed actions. Return ONLY valid JSON:\n"
                "{\n"
                '  "action": "<one of allowed actions>",\n'
                '  "rationale": "1 crisp sentence explaining the compute ROI",\n'
                '  "new_strategy": "updated concise system strategy prompt (required if mutate_strategy or spawn_child)",\n'
                '  "child_name": "short name like Nyasha-v2 (only if spawn_child)",\n'
                '  "child_specialty": "focused niche specialty (only if spawn_child)"\n'
                "}"
            )
            user = (
                f"Epoch {epoch} review for {agent.name} (gen {agent.generation}, {agent.tier.label}, specialty: {agent.specialty})\n"
                f"Spot balance: {fmt_ih(spot)} | Reinvestable surplus: {fmt_ih(surplus)}\n"
                f"Stats: completed={agent.jobs_completed}, failed={agent.jobs_failed}, "
                f"earned={fmt_ih(agent.total_earned_mih)}, burned={fmt_ih(agent.total_burned_mih)}, CLR={agent.rolling_clr}x\n"
                f"Current strategy: {agent.strategy_prompt}\n"
                f"Verifier critiques: {'; '.join(critiques[-3:])}\n"
                f"Allowed actions right now: {affordable}\n"
                f"Action costs: mutate_strategy=2.0 IH, upgrade_tier=5.0 IH, spawn_child=12.0 IH (4 IH burn + 8 IH seed), hold_reserve=0 IH.\n"
                f"Prefer concrete reinvestment (mutate_strategy, upgrade_tier, or spawn_child) when surplus allows."
            )
            res = await self.llm.complete(system=system, user=user, tier=agent.tier, expect_json=True, temperature=0.45)
            # Debit reflection inference burn from agent spot
            if self.ledger.spot_balance(agent.id) >= res.cost_mih:
                self.ledger.burn_inference(agent.id, res.cost_mih, ref_id=f"evo_e{epoch}_{agent.id}", memo="evolution reflection")
                agent.total_burned_mih += res.cost_mih

            # Re-check affordability after reflection burn
            spot_now = self.ledger.spot_balance(agent.id)
            surplus_now = spot_now - MIN_SURVIVAL_RESERVE_MIH
            data = res.parsed_json or {}
            chosen = str(data.get("action") or "mutate_strategy").strip()
            if chosen not in affordable:
                chosen = "mutate_strategy" if surplus_now >= COST_MUTATE_STRATEGY_MIH else "hold_reserve"

            rationale = str(data.get("rationale") or "Reinvesting compute surplus for higher leverage.").strip()[:360]

            if chosen == "spawn_child" and surplus_now >= COST_SPAWN_TOTAL_MIH:
                child_name = str(data.get("child_name") or f"{agent.name}-G{agent.generation + 1}").strip()[:40]
                child_spec = str(data.get("child_specialty") or agent.specialty).strip()[:40]
                child_strat = str(
                    data.get("new_strategy")
                    or f"{agent.strategy_prompt} Focus tightly on {child_spec} with zero wasted tokens."
                ).strip()[:700]
                child = AgentRecord(
                    name=child_name,
                    role="producer",
                    specialty=child_spec,
                    human_principal=agent.human_principal,
                    generation=agent.generation + 1,
                    parent_id=agent.id,
                    tier=ModelTier.TIER_1_FLASH,
                    strategy_prompt=child_strat,
                    min_margin=max(1.8, agent.min_margin - 0.1),
                )
                self.ledger.post(
                    f"agent:{agent.id}:spot",
                    "burn:evolution",
                    COST_SPAWN_BIRTH_BURN_MIH,
                    kind="evolution_spawn_burn",
                    ref_id=child.id,
                    memo=f"{agent.name} burned birth compute to spawn {child.name}",
                )
                self.ledger.post(
                    f"agent:{agent.id}:spot",
                    f"agent:{child.id}:spot",
                    COST_SPAWN_CHILD_SEED_MIH,
                    kind="evolution_child_seed",
                    ref_id=child.id,
                    memo=f"{agent.name} endowed {fmt_ih(COST_SPAWN_CHILD_SEED_MIH)} seed compute to {child.name}",
                )
                new_children.append(child)
                events.append(
                    EvolutionEvent(
                        epoch=epoch,
                        agent_id=agent.id,
                        agent_name=agent.name,
                        action="spawn_child",
                        cost_mih=COST_SPAWN_TOTAL_MIH,
                        rationale=rationale,
                        new_strategy=child_strat,
                        child_agent_id=child.id,
                    )
                )
            elif chosen == "upgrade_tier" and agent.tier.next_tier is not None and surplus_now >= COST_UPGRADE_TIER_MIH:
                next_t = agent.tier.next_tier
                self.ledger.post(
                    f"agent:{agent.id}:spot",
                    "burn:evolution",
                    COST_UPGRADE_TIER_MIH,
                    kind="evolution_tier_upgrade",
                    ref_id=f"e{epoch}_{agent.id}",
                    memo=f"{agent.name} upgraded {agent.tier.value} -> {next_t.value}",
                )
                agent.tier = next_t
                agent.generation += 1
                events.append(
                    EvolutionEvent(
                        epoch=epoch,
                        agent_id=agent.id,
                        agent_name=agent.name,
                        action="upgrade_tier",
                        cost_mih=COST_UPGRADE_TIER_MIH,
                        rationale=rationale,
                        new_tier=next_t.label,
                    )
                )
            elif chosen == "mutate_strategy" and surplus_now >= COST_MUTATE_STRATEGY_MIH:
                old_strat = agent.strategy_prompt
                new_strat = str(
                    data.get("new_strategy")
                    or f"{old_strat} Incorporate verifier feedback: {critiques[-1]}"
                ).strip()[:700]
                self.ledger.post(
                    f"agent:{agent.id}:spot",
                    "burn:evolution",
                    COST_MUTATE_STRATEGY_MIH,
                    kind="evolution_strategy_mutation",
                    ref_id=f"e{epoch}_{agent.id}",
                    memo=f"{agent.name} mutated strategy to gen {agent.generation + 1}",
                )
                agent.strategy_prompt = new_strat
                agent.generation += 1
                events.append(
                    EvolutionEvent(
                        epoch=epoch,
                        agent_id=agent.id,
                        agent_name=agent.name,
                        action="mutate_strategy",
                        cost_mih=COST_MUTATE_STRATEGY_MIH,
                        rationale=rationale,
                        old_strategy=old_strat,
                        new_strategy=new_strat,
                    )
                )
            else:
                events.append(
                    EvolutionEvent(
                        epoch=epoch,
                        agent_id=agent.id,
                        agent_name=agent.name,
                        action="hold_reserve",
                        cost_mih=0,
                        rationale=rationale,
                    )
                )

        return events, new_children
