"""Unit tests for double-entry sha256 ComputeLedger and FuturesMarket invariants."""

from __future__ import annotations

import sqlite3

import pytest

from compute_market.futures import FuturesMarket
from compute_market.ledger import ComputeLedger, InsufficientComputeError
from compute_market.models import AgentRecord


def test_ledger_zero_sum_and_hash_chain(tmp_path):
    db = tmp_path / "ledger.db"
    ledger = ComputeLedger(db)
    try:
        ledger.mint_spot("consumer_1", 10_000, ref_id="seed")
        ledger.post("agent:consumer_1:spot", "escrow:ctr_1", 8_000, kind="escrow_lock", ref_id="ctr_1")
        ledger.post("escrow:ctr_1", "protocol:fees", 240, kind="protocol_fee", ref_id="ctr_1")
        ledger.post("escrow:ctr_1", "agent:prod_1:spot", 7_760, kind="escrow_release", ref_id="ctr_1")
        ledger.burn_inference("prod_1", 1_000, ref_id="ctr_1")

        assert ledger.spot_balance("consumer_1") == 2_000
        assert ledger.spot_balance("prod_1") == 6_760
        assert ledger.balance("escrow:ctr_1") == 0
        assert ledger.balance("protocol:fees") == 240
        assert ledger.balance("burn:inference") == 1_000

        res = ledger.verify()
        assert res["ok"] is True
        assert res["zero_sum"] is True
        assert res["total_sum_mih"] == 0
        assert res["entries"] == 5
    finally:
        ledger.close()


def test_ledger_detects_tampering(tmp_path):
    db = tmp_path / "tamper.db"
    ledger = ComputeLedger(db)
    try:
        ledger.mint_spot("a1", 5_000)
        ledger.post("agent:a1:spot", "burn:inference", 1_000, kind="burn", ref_id="r1")
        assert ledger.verify()["ok"] is True
    finally:
        ledger.close()

    # Tamper directly with SQLite row
    conn = sqlite3.connect(str(db))
    conn.execute("UPDATE ledger_entries SET amount_mih = 999 WHERE seq = 2")
    conn.commit()
    conn.close()

    ledger2 = ComputeLedger(db)
    try:
        res = ledger2.verify()
        assert res["ok"] is False
        assert "hash mismatch" in res["error"]
    finally:
        ledger2.close()


def test_ledger_blocks_overdraft(tmp_path):
    ledger = ComputeLedger(tmp_path / "overdraft.db")
    try:
        ledger.mint_spot("p1", 500)
        with pytest.raises(InsufficientComputeError):
            ledger.post("agent:p1:spot", "agent:p2:spot", 600, kind="transfer", ref_id="x")
    finally:
        ledger.close()


def test_futures_pricing_settlement_and_default(tmp_path):
    ledger = ComputeLedger(tmp_path / "futures.db")
    try:
        fm = FuturesMarket(ledger)
        uw = AgentRecord(id="uw1", name="Desk", role="underwriter")
        prod_new = AgentRecord(id="p_new", name="Rookie", role="producer")
        prod_pro = AgentRecord(
            id="p_pro",
            name="Veteran",
            role="producer",
            jobs_completed=5,
            jobs_failed=0,
            total_earned_mih=40_000,
            total_burned_mih=5_000,  # 8.0x CLR
        )
        # Proven high-CLR producer gets cheaper spread than unproven rookie
        assert fm.price_discount_rate(prod_pro) < fm.price_discount_rate(prod_new)

        ledger.mint_spot("uw1", 20_000)
        ledger.mint_spot("c1", 20_000)
        ledger.post("agent:c1:spot", "escrow:ctr_ok", 8_000, kind="escrow_lock", ref_id="ctr_ok")

        fut = fm.issue_future(
            contract_id="ctr_ok",
            producer=prod_new,
            underwriter=uw,
            spot_advance_mih=1_200,
            collateral_payout_mih=7_760,
        )
        assert fut is not None
        assert ledger.spot_balance("p_new") == 1_200
        assert ledger.balance("futures:receivable:uw1") == fut.future_repay_mih
        assert ledger.balance("futures:payable:p_new") == -fut.future_repay_mih

        # Settle from escrow
        repaid = fm.settle_from_escrow("ctr_ok", "escrow:ctr_ok")
        assert repaid == fut.future_repay_mih
        assert fut.status == "settled"
        assert ledger.balance("futures:receivable:uw1") == 0
        assert ledger.balance("futures:payable:p_new") == 0
        # Underwriter earned the forward spread
        assert ledger.spot_balance("uw1") == 20_000 - 1_200 + fut.future_repay_mih

        # Default path
        ledger.post("agent:c1:spot", "escrow:ctr_bad", 8_000, kind="escrow_lock", ref_id="ctr_bad")
        fut_bad = fm.issue_future(
            contract_id="ctr_bad",
            producer=prod_new,
            underwriter=uw,
            spot_advance_mih=1_000,
            collateral_payout_mih=7_760,
        )
        assert fut_bad is not None
        defaulted = fm.mark_default("ctr_bad")
        assert len(defaulted) == 1 and defaulted[0].status == "defaulted"
        assert ledger.balance("futures:receivable:uw1") == 0
        assert ledger.verify()["ok"] is True
        assert ledger.verify()["zero_sum"] is True
    finally:
        ledger.close()
