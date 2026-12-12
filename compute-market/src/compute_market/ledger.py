"""SQLite-backed double-entry, sha256 hash-chained Compute Ledger.

Every posting debits one account (`-amount_mih`) and credits another (`+amount_mih`),
so the global sum of all accounts is mathematically guaranteed to equal `0` at every entry.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sqlite3
from typing import Any

from compute_market.models import utc_now

GENESIS_HASH = "0" * 64

# Accounts that are legitimately negative (sources of supply or liabilities).
CREDIT_ORIGIN_PREFIXES = (
    "treasury:",
    "futures:payable:",
)


class InsufficientComputeError(RuntimeError):
    """Raised when a non-mint spot/escrow account lacks enough mIH for a debit."""


class ComputeLedger:
    """Append-only double-entry hash-chained ledger denominated in integer mIH."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(self.db_path))
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS ledger_entries (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                debit_account TEXT NOT NULL,
                credit_account TEXT NOT NULL,
                amount_mih INTEGER NOT NULL CHECK (amount_mih > 0),
                kind TEXT NOT NULL,
                ref_id TEXT NOT NULL,
                memo TEXT NOT NULL DEFAULT '',
                prev_hash TEXT NOT NULL,
                entry_hash TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS account_balances (
                account TEXT PRIMARY KEY,
                balance_mih INTEGER NOT NULL DEFAULT 0
            );
            """
        )
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()

    @staticmethod
    def _compute_hash(
        seq: int,
        created_at: str,
        debit_account: str,
        credit_account: str,
        amount_mih: int,
        kind: str,
        ref_id: str,
        memo: str,
        prev_hash: str,
    ) -> str:
        payload = json.dumps(
            [seq, created_at, debit_account, credit_account, amount_mih, kind, ref_id, memo, prev_hash],
            separators=(",", ":"),
            ensure_ascii=True,
        ).encode("utf-8")
        return hashlib.sha256(payload).hexdigest()

    def balance(self, account: str) -> int:
        row = self._conn.execute(
            "SELECT balance_mih FROM account_balances WHERE account = ?", (account,)
        ).fetchone()
        return int(row["balance_mih"]) if row else 0

    def all_balances(self) -> dict[str, int]:
        rows = self._conn.execute(
            "SELECT account, balance_mih FROM account_balances ORDER BY account ASC"
        ).fetchall()
        return {str(r["account"]): int(r["balance_mih"]) for r in rows}

    def spot_balance(self, agent_id: str) -> int:
        return self.balance(f"agent:{agent_id}:spot")

    def _allows_negative(self, account: str) -> bool:
        return account.startswith(CREDIT_ORIGIN_PREFIXES)

    def post(
        self,
        debit: str,
        credit: str,
        amount_mih: int,
        *,
        kind: str,
        ref_id: str,
        memo: str = "",
    ) -> dict[str, Any]:
        if not isinstance(amount_mih, int) or amount_mih <= 0:
            raise ValueError(f"amount_mih must be a positive int, got {amount_mih!r}")
        if debit == credit:
            raise ValueError(f"debit and credit accounts must differ ({debit!r})")

        cur = self._conn.cursor()
        cur.execute("BEGIN IMMEDIATE")
        try:
            debit_bal = self.balance(debit)
            if not self._allows_negative(debit) and debit_bal < amount_mih:
                raise InsufficientComputeError(
                    f"Account {debit} has {debit_bal} mIH, cannot debit {amount_mih} mIH ({kind})"
                )

            last = cur.execute(
                "SELECT seq, entry_hash FROM ledger_entries ORDER BY seq DESC LIMIT 1"
            ).fetchone()
            next_seq = (int(last["seq"]) + 1) if last else 1
            prev_hash = str(last["entry_hash"]) if last else GENESIS_HASH
            created_at = utc_now()
            entry_hash = self._compute_hash(
                next_seq, created_at, debit, credit, amount_mih, kind, ref_id, memo, prev_hash
            )

            cur.execute(
                """
                INSERT INTO ledger_entries
                    (seq, created_at, debit_account, credit_account, amount_mih, kind, ref_id, memo, prev_hash, entry_hash)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (next_seq, created_at, debit, credit, amount_mih, kind, ref_id, memo, prev_hash, entry_hash),
            )
            cur.execute(
                """
                INSERT INTO account_balances (account, balance_mih) VALUES (?, ?)
                ON CONFLICT(account) DO UPDATE SET balance_mih = balance_mih - ?
                """,
                (debit, -amount_mih, amount_mih),
            )
            cur.execute(
                """
                INSERT INTO account_balances (account, balance_mih) VALUES (?, ?)
                ON CONFLICT(account) DO UPDATE SET balance_mih = balance_mih + ?
                """,
                (credit, amount_mih, amount_mih),
            )
            self._conn.commit()
            return {
                "seq": next_seq,
                "created_at": created_at,
                "debit": debit,
                "credit": credit,
                "amount_mih": amount_mih,
                "kind": kind,
                "ref_id": ref_id,
                "memo": memo,
                "prev_hash": prev_hash,
                "entry_hash": entry_hash,
            }
        except Exception:
            self._conn.rollback()
            raise

    def mint_spot(self, agent_id: str, amount_mih: int, *, ref_id: str = "seed", memo: str = "initial compute grant") -> dict[str, Any]:
        return self.post("treasury:mint", f"agent:{agent_id}:spot", amount_mih, kind="mint", ref_id=ref_id, memo=memo)

    def burn_inference(self, agent_id: str, amount_mih: int, *, ref_id: str, memo: str = "") -> dict[str, Any]:
        """Debit metered live-LLM inference cost from agent spot wallet (capped to available balance if last call slightly overshoots)."""
        avail = self.spot_balance(agent_id)
        if avail <= 0:
            raise InsufficientComputeError(f"Agent {agent_id} has 0 mIH spot compute left for inference")
        charge = min(amount_mih, avail)
        return self.post(f"agent:{agent_id}:spot", "burn:inference", charge, kind="inference_burn", ref_id=ref_id, memo=memo)

    def entries(self, limit: int | None = None) -> list[dict[str, Any]]:
        sql = "SELECT * FROM ledger_entries ORDER BY seq ASC"
        if limit is not None:
            sql += f" LIMIT {int(limit)}"
        rows = self._conn.execute(sql).fetchall()
        return [dict(r) for r in rows]

    def verify(self) -> dict[str, Any]:
        """Verify sha256 chain integrity, replayed account balances, and global zero-sum invariant."""
        rows = self._conn.execute("SELECT * FROM ledger_entries ORDER BY seq ASC").fetchall()
        expected_prev = GENESIS_HASH
        replayed: dict[str, int] = {}
        expected_seq = 1
        head_hash = GENESIS_HASH

        for row in rows:
            seq = int(row["seq"])
            if seq != expected_seq:
                return {"ok": False, "error": f"sequence gap at {seq}", "entries": len(rows), "zero_sum": False}
            if row["prev_hash"] != expected_prev:
                return {"ok": False, "error": f"broken prev_hash at seq {seq}", "entries": len(rows), "zero_sum": False}
            recomputed = self._compute_hash(
                seq,
                row["created_at"],
                row["debit_account"],
                row["credit_account"],
                int(row["amount_mih"]),
                row["kind"],
                row["ref_id"],
                row["memo"],
                row["prev_hash"],
            )
            if recomputed != row["entry_hash"]:
                return {"ok": False, "error": f"hash mismatch at seq {seq}", "entries": len(rows), "zero_sum": False}

            amt = int(row["amount_mih"])
            replayed[row["debit_account"]] = replayed.get(row["debit_account"], 0) - amt
            replayed[row["credit_account"]] = replayed.get(row["credit_account"], 0) + amt
            expected_prev = recomputed
            head_hash = recomputed
            expected_seq += 1

        stored = self.all_balances()
        balances_match = replayed == stored
        total_sum = sum(replayed.values())
        zero_sum = total_sum == 0

        return {
            "ok": balances_match and zero_sum,
            "entries": len(rows),
            "zero_sum": zero_sum,
            "total_sum_mih": total_sum,
            "balances_match": balances_match,
            "head_hash": head_hash,
        }
