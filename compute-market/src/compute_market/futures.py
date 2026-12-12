"""Compute Futures Desk — financing spot inference with Future Compute contracts.

When a Producer Agent has a verified contract (or strong Compute Leverage track record)
but lacks enough spot Inference-Hours to execute the live LLM work, it issues a
Future Compute Note to an Underwriter Agent (or another compute-rich agent):

  Spot advance now (e.g. 1.200 IH)  <-->  Future repayment at settlement (e.g. 1.560 IH)

Discount rates are priced deterministically from rolling Compute Leverage Ratio (CLR)
and job completion rate — high-leverage reliable agents earn cheaper compute credit.
"""

from __future__ import annotations

from compute_market.ledger import ComputeLedger, InsufficientComputeError
from compute_market.models import AgentRecord, ComputeFuture, utc_now


class FuturesMarket:
    """Manages pricing, issuance, settlement, and default of Future Compute contracts."""

    def __init__(self, ledger: ComputeLedger) -> None:
        self.ledger = ledger
        self.futures: list[ComputeFuture] = []

    @staticmethod
    def price_discount_rate(producer: AgentRecord) -> float:
        """Return forward premium rate (e.g. 0.25 => repay 1.25x spot advance).

        - Unproven agent (0 completed jobs): 0.45 (45% forward spread)
        - High CLR (>= 5.0x) and reliable (>= 0.85): down to 0.15 (15% spread)
        - Risky / low completion rate: up to 0.75 (75% spread)
        """
        if producer.jobs_completed == 0 and producer.jobs_failed == 0:
            return 0.40
        base = 0.50
        # Reward proven Compute Leverage
        clr_bonus = min(producer.rolling_clr, 8.0) * 0.035  # up to -0.28
        # Penalize failures
        fail_penalty = (1.0 - producer.completion_rate) * 0.45
        rate = base - clr_bonus + fail_penalty
        return round(max(0.15, min(0.75, rate)), 3)

    def issue_future(
        self,
        *,
        contract_id: str,
        producer: AgentRecord,
        underwriter: AgentRecord,
        spot_advance_mih: int,
        collateral_payout_mih: int,
    ) -> ComputeFuture | None:
        """Advance spot compute from underwriter to producer against a future compute claim.

        Returns None if underwriter lacks spot balance or repayment would exceed 65%
        of expected collateral payout (solvency guardrail).
        """
        if spot_advance_mih <= 0:
            return None
        rate = self.price_discount_rate(producer)
        future_repay_mih = int(round(spot_advance_mih * (1.0 + rate)))
        # Solvency guardrail: future debt may never exceed 65% of escrowed contract value
        if future_repay_mih > int(collateral_payout_mih * 0.65):
            return None
        if self.ledger.spot_balance(underwriter.id) < spot_advance_mih:
            return None

        future = ComputeFuture(
            contract_id=contract_id,
            producer_id=producer.id,
            underwriter_id=underwriter.id,
            spot_advance_mih=spot_advance_mih,
            future_repay_mih=future_repay_mih,
            discount_rate=rate,
        )

        # Leg 1: Transfer spot compute from underwriter -> producer
        self.ledger.post(
            f"agent:{underwriter.id}:spot",
            f"agent:{producer.id}:spot",
            spot_advance_mih,
            kind="future_spot_advance",
            ref_id=future.id,
            memo=f"Advance {spot_advance_mih} mIH for contract {contract_id} @ {int(rate * 100)}% spread",
        )
        # Leg 2: Record future compute obligation (zero-sum receivable/payable pair)
        self.ledger.post(
            f"futures:payable:{producer.id}",
            f"futures:receivable:{underwriter.id}",
            future_repay_mih,
            kind="future_obligation_open",
            ref_id=future.id,
            memo=f"Future obligation {future_repay_mih} mIH due at settlement of {contract_id}",
        )
        self.futures.append(future)
        return future

    def open_futures_for_contract(self, contract_id: str) -> list[ComputeFuture]:
        return [f for f in self.futures if f.contract_id == contract_id and f.status == "open"]

    def settle_from_escrow(self, contract_id: str, escrow_account: str) -> int:
        """Repay all open Compute Futures backed by `contract_id` directly from escrow.

        Returns total mIH paid out of escrow to underwriters.
        """
        total_repaid = 0
        for fut in self.open_futures_for_contract(contract_id):
            avail = self.ledger.balance(escrow_account)
            repay = min(fut.future_repay_mih, avail)
            if repay <= 0:
                continue
            # Pay underwriter in spot IH from escrow
            self.ledger.post(
                escrow_account,
                f"agent:{fut.underwriter_id}:spot",
                repay,
                kind="future_spot_repay",
                ref_id=fut.id,
                memo=f"Settle Future Compute note {fut.id} from escrow {contract_id}",
            )
            # Extinguish future obligation receivable/payable
            self.ledger.post(
                f"futures:receivable:{fut.underwriter_id}",
                f"futures:payable:{fut.producer_id}",
                fut.future_repay_mih,
                kind="future_obligation_close",
                ref_id=fut.id,
                memo=f"Extinguish settled future obligation {fut.id}",
            )
            fut.status = "settled"
            fut.settled_at = utc_now()
            total_repaid += repay
        return total_repaid

    def mark_default(self, contract_id: str) -> list[ComputeFuture]:
        """Write off open Compute Futures if the backing contract fails verification."""
        defaulted: list[ComputeFuture] = []
        for fut in self.open_futures_for_contract(contract_id):
            # Extinguish uncollectible future receivable/payable cleanly on the ledger
            self.ledger.post(
                f"futures:receivable:{fut.underwriter_id}",
                f"futures:payable:{fut.producer_id}",
                fut.future_repay_mih,
                kind="future_default_writeoff",
                ref_id=fut.id,
                memo=f"Default write-off for failed contract {contract_id}",
            )
            fut.status = "defaulted"
            fut.settled_at = utc_now()
            defaulted.append(fut)
        return defaulted
