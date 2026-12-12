"""Domain models for the Future-Compute Agent Marketplace.

All currency quantities are stored as integer milli-Inference-Hours (`mIH`) where
`1,000 mIH = 1.000 IH` (1 Inference-Hour of standard Tier-1 compute).
"""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Literal
import uuid

from pydantic import BaseModel, Field

MIH_PER_IH: int = 1_000


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def fmt_ih(mih: int) -> str:
    """Format integer milli-Inference-Hours as e.g. '8.000 IH'."""
    return f"{mih / MIH_PER_IH:.3f} IH"


class ModelTier(str, Enum):
    TIER_1_FLASH = "tier_1_flash"
    TIER_2_PRO = "tier_2_pro"
    TIER_3_APEX = "tier_3_apex"

    @property
    def label(self) -> str:
        return {
            ModelTier.TIER_1_FLASH: "Tier 1 (Flash)",
            ModelTier.TIER_2_PRO: "Tier 2 (Specialist)",
            ModelTier.TIER_3_APEX: "Tier 3 (Apex)",
        }[self]

    @property
    def burn_multiplier(self) -> float:
        return {
            ModelTier.TIER_1_FLASH: 1.0,
            ModelTier.TIER_2_PRO: 1.4,
            ModelTier.TIER_3_APEX: 2.0,
        }[self]

    @property
    def max_tokens(self) -> int:
        return {
            ModelTier.TIER_1_FLASH: 2400,
            ModelTier.TIER_2_PRO: 3200,
            ModelTier.TIER_3_APEX: 4000,
        }[self]

    @property
    def next_tier(self) -> ModelTier | None:
        if self == ModelTier.TIER_1_FLASH:
            return ModelTier.TIER_2_PRO
        if self == ModelTier.TIER_2_PRO:
            return ModelTier.TIER_3_APEX
        return None


# Evolution cost constants (in mIH)
COST_MUTATE_STRATEGY_MIH: int = 2_000  # 2.000 IH
COST_UPGRADE_TIER_MIH: int = 5_000  # 5.000 IH
COST_SPAWN_BIRTH_BURN_MIH: int = 4_000  # 4.000 IH burned on fork
COST_SPAWN_CHILD_SEED_MIH: int = 8_000  # 8.000 IH endowed to child spot wallet
COST_SPAWN_TOTAL_MIH: int = COST_SPAWN_BIRTH_BURN_MIH + COST_SPAWN_CHILD_SEED_MIH  # 12.000 IH
PROTOCOL_FEE_BPS: int = 300  # 3.00% protocol commission on settled escrow


class AgentRecord(BaseModel):
    id: str = Field(default_factory=lambda: new_id("ag"))
    name: str
    role: Literal["consumer", "producer", "underwriter", "verifier"]
    specialty: str = "general"
    human_principal: str = "system"
    mandate: str = ""
    generation: int = 1
    parent_id: str | None = None
    tier: ModelTier = ModelTier.TIER_1_FLASH
    strategy_prompt: str = ""
    min_margin: float = 2.0  # minimum target price / estimated cost multiplier
    status: Literal["active", "dormant"] = "active"
    jobs_completed: int = 0
    jobs_failed: int = 0
    total_earned_mih: int = 0
    total_burned_mih: int = 0
    created_at: str = Field(default_factory=utc_now)

    @property
    def rolling_clr(self) -> float:
        """Compute Leverage Ratio = total settled earnings / total metered inference burn."""
        if self.total_burned_mih <= 0:
            return 0.0
        return round(self.total_earned_mih / self.total_burned_mih, 2)

    @property
    def completion_rate(self) -> float:
        total = self.jobs_completed + self.jobs_failed
        if total == 0:
            return 0.75  # prior for unproven agents
        return round(self.jobs_completed / total, 3)


class TaskSpec(BaseModel):
    id: str = Field(default_factory=lambda: new_id("tsk"))
    epoch: int
    consumer_id: str
    human_principal: str
    title: str
    description: str
    specialty: str
    acceptance_criteria: list[str]
    reference_value_mih: int  # human-equivalent compute value (e.g. 8,000 mIH = 8.0 IH)
    max_budget_mih: int  # hard ceiling set by human mandate
    status: Literal["open", "contracted", "completed", "failed"] = "open"
    created_at: str = Field(default_factory=utc_now)


class Quote(BaseModel):
    id: str = Field(default_factory=lambda: new_id("qt"))
    task_id: str
    producer_id: str
    producer_name: str
    estimated_burn_mih: int
    ask_price_mih: int
    rationale: str
    needs_future_advance_mih: int = 0
    created_at: str = Field(default_factory=utc_now)


class Contract(BaseModel):
    id: str = Field(default_factory=lambda: new_id("ctr"))
    epoch: int
    task_id: str
    consumer_id: str
    producer_id: str
    agreed_price_mih: int
    protocol_fee_mih: int
    status: Literal["escrowed", "settled", "refunded"] = "escrowed"
    actual_burn_mih: int = 0
    compute_leverage_ratio: float = 0.0
    created_at: str = Field(default_factory=utc_now)
    settled_at: str | None = None


class ComputeFuture(BaseModel):
    id: str = Field(default_factory=lambda: new_id("fut"))
    contract_id: str
    producer_id: str
    underwriter_id: str
    spot_advance_mih: int
    future_repay_mih: int
    discount_rate: float  # e.g. 0.25 => repay 1.25x spot advance
    status: Literal["open", "settled", "defaulted"] = "open"
    created_at: str = Field(default_factory=utc_now)
    settled_at: str | None = None


class Deliverable(BaseModel):
    id: str = Field(default_factory=lambda: new_id("dlv"))
    contract_id: str
    task_id: str
    producer_id: str
    content: str
    prompt_tokens: int
    completion_tokens: int
    actual_burn_mih: int
    model_used: str
    latency_ms: int
    created_at: str = Field(default_factory=utc_now)


class VerificationResult(BaseModel):
    contract_id: str
    verifier_id: str
    score: int  # 0..100
    passed: bool
    summary: str
    critique: str
    verified_at: str = Field(default_factory=utc_now)


class EvolutionEvent(BaseModel):
    id: str = Field(default_factory=lambda: new_id("evo"))
    epoch: int
    agent_id: str
    agent_name: str
    action: Literal["mutate_strategy", "upgrade_tier", "spawn_child", "hold_reserve", "dormant"]
    cost_mih: int
    rationale: str
    old_strategy: str | None = None
    new_strategy: str | None = None
    new_tier: str | None = None
    child_agent_id: str | None = None
    created_at: str = Field(default_factory=utc_now)
