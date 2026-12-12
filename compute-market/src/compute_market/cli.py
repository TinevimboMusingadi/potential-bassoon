"""Rich CLI for running, spawning agents in, inspecting, and verifying the Future-Compute Market."""

from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path
import sys
from typing import Any

from dotenv import load_dotenv
from rich.console import Console
from rich.panel import Panel
from rich.table import Table

from compute_market.ledger import ComputeLedger
from compute_market.llm import LiveLLMClient
from compute_market.market import MarketEngine
from compute_market.models import AgentRecord, MIH_PER_IH, ModelTier, fmt_ih

console = Console()


def _load_env() -> None:
    """Load compute-market/.env (if present) without overriding explicit shell env vars."""
    here = Path.cwd() / ".env"
    pkg_env = Path(__file__).resolve().parents[2] / ".env"
    for p in (here, pkg_env):
        if p.exists():
            load_dotenv(p, override=False)
            break


def _latest_run_json(runs_dir: Path) -> Path | None:
    files = sorted(runs_dir.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    return files[0] if files else None


def _render_snapshot(snap: dict[str, Any]) -> None:
    console.print(
        Panel.fit(
            f"[bold cyan]Future-Compute Agent Marketplace[/bold cyan]\n"
            f"Run ID: [bold]{snap['run_id']}[/bold] · Status: {snap['stopped_reason']} · "
            f"Live LLM calls: {snap['llm_calls_made']}/{snap['llm_max_calls']}",
            border_style="cyan",
        )
    )

    # Contracts & Compute Leverage table
    c_tbl = Table(title="Settled Contracts & Compute Leverage (1 IH Burn -> N IH Value)", show_lines=False)
    c_tbl.add_column("Epoch", justify="right")
    c_tbl.add_column("Contract")
    c_tbl.add_column("Producer")
    c_tbl.add_column("Agreed Price", justify="right")
    c_tbl.add_column("Metered Burn", justify="right")
    c_tbl.add_column("CLR", justify="right", style="bold green")
    c_tbl.add_column("Status")

    agent_names = {a["id"]: a["name"] for a in snap["agents"]}
    for c in snap["contracts"]:
        c_tbl.add_row(
            str(c["epoch"]),
            c["id"],
            agent_names.get(c["producer_id"], c["producer_id"]),
            fmt_ih(c["agreed_price_mih"]),
            fmt_ih(c["actual_burn_mih"]),
            f"{c['compute_leverage_ratio']:.2f}x",
            c["status"],
        )
    console.print(c_tbl)

    # Compute Futures Desk table
    if snap["futures"]:
        f_tbl = Table(title="Compute Futures Desk (Spot Advance -> Future Compute Repayment)")
        f_tbl.add_column("Future ID")
        f_tbl.add_column("Producer")
        f_tbl.add_column("Spot Advance", justify="right")
        f_tbl.add_column("Future Repay", justify="right")
        f_tbl.add_column("Spread", justify="right")
        f_tbl.add_column("Status")
        for f in snap["futures"]:
            f_tbl.add_row(
                f["id"],
                agent_names.get(f["producer_id"], f["producer_id"]),
                fmt_ih(f["spot_advance_mih"]),
                fmt_ih(f["future_repay_mih"]),
                f"{int(round(f['discount_rate'] * 100))}%",
                f["status"],
            )
        console.print(f_tbl)

    # Producer Evolution & Leaderboard
    p_tbl = Table(title="Agent Population, Compute Wallets & Evolution State")
    p_tbl.add_column("Agent")
    p_tbl.add_column("Role")
    p_tbl.add_column("Gen", justify="right")
    p_tbl.add_column("Tier")
    p_tbl.add_column("Spot Balance", justify="right")
    p_tbl.add_column("Earned", justify="right")
    p_tbl.add_column("Burned", justify="right")
    p_tbl.add_column("Rolling CLR", justify="right", style="bold yellow")
    p_tbl.add_column("Status")
    for a in snap["agents"]:
        p_tbl.add_row(
            a["name"],
            a["role"],
            str(a["generation"]),
            a["tier"],
            fmt_ih(a["spot_balance_mih"]),
            fmt_ih(a["total_earned_mih"]),
            fmt_ih(a["total_burned_mih"]),
            f"{a['rolling_clr']:.2f}x" if a["role"] == "producer" else "—",
            a["status"],
        )
    console.print(p_tbl)

    # Evolution Events
    evo_actions = [e for e in snap["evolutions"] if e["action"] != "hold_reserve"]
    if evo_actions:
        e_tbl = Table(title="Evolutionary Reinvestment Events (Funded by Future-Compute Surplus)")
        e_tbl.add_column("Epoch", justify="right")
        e_tbl.add_column("Agent")
        e_tbl.add_column("Action", style="bold magenta")
        e_tbl.add_column("Cost", justify="right")
        e_tbl.add_column("Rationale")
        for e in evo_actions:
            e_tbl.add_row(
                str(e["epoch"]),
                e["agent_name"],
                e["action"],
                fmt_ih(e["cost_mih"]),
                e["rationale"],
            )
        console.print(e_tbl)

    # Ledger verification banner
    v = snap["ledger_verify"]
    badge = "[bold green]PASS[/bold green]" if (v["ok"] and v["zero_sum"]) else "[bold red]FAIL[/bold red]"
    console.print(
        Panel.fit(
            f"Ledger Integrity: {badge} · Entries: {v['entries']} · Zero-Sum: {v['zero_sum']} "
            f"(sum={v.get('total_sum_mih', 0)} mIH)\nHead SHA-256: [dim]{v['head_hash']}[/dim]",
            border_style="green" if v["ok"] else "red",
        )
    )


async def _cmd_run(args: argparse.Namespace) -> int:
    llm = LiveLLMClient(max_calls=args.max_llm_calls)
    engine = MarketEngine(run_id=args.run_id, runs_dir=args.runs_dir, llm=llm)
    engine.seed_default_market()
    try:
        snap = await engine.run(epochs=args.epochs, tasks_per_epoch=args.tasks_per_epoch)
        _render_snapshot(snap)
        console.print(f"\nSaved audit JSON: [bold]{engine.json_path}[/bold]")
        console.print(f"Saved ledger DB:  [bold]{engine.db_path}[/bold]")
        return 0 if snap["ledger_verify"]["ok"] else 1
    finally:
        engine.ledger.close()


async def _cmd_spawn_producer(args: argparse.Namespace) -> int:
    llm = LiveLLMClient(max_calls=args.max_llm_calls)
    engine = MarketEngine(run_id=args.run_id, runs_dir=args.runs_dir, llm=llm)
    engine.seed_default_market()
    custom = AgentRecord(
        name=args.name,
        role="producer",
        specialty=args.specialty,
        human_principal=args.owner,
        tier=ModelTier.TIER_1_FLASH,
        strategy_prompt=args.strategy,
    )
    engine.register_agent(custom, initial_spot_mih=int(round(args.seed_ih * MIH_PER_IH)))
    console.print(f"Spawned custom Producer [bold cyan]{custom.name}[/bold cyan] ({custom.specialty}, seed={args.seed_ih} IH)")
    try:
        snap = await engine.run(epochs=args.epochs, tasks_per_epoch=args.tasks_per_epoch)
        _render_snapshot(snap)
        return 0 if snap["ledger_verify"]["ok"] else 1
    finally:
        engine.ledger.close()


async def _cmd_spawn_consumer(args: argparse.Namespace) -> int:
    llm = LiveLLMClient(max_calls=args.max_llm_calls)
    engine = MarketEngine(run_id=args.run_id, runs_dir=args.runs_dir, llm=llm)
    engine.seed_default_market()
    custom = AgentRecord(
        name=args.name,
        role="consumer",
        specialty=args.specialty,
        human_principal=args.human,
        mandate=args.mandate,
    )
    budget_mih = int(round(args.budget_ih * MIH_PER_IH))
    engine.register_agent(custom, initial_spot_mih=budget_mih)
    custom_task = {
        "title": args.task_title,
        "specialty": args.specialty,
        "description": args.mandate,
        "acceptance_criteria": [
            "Directly fulfills the human principal's stated mandate",
            "Provides concrete, actionable, structured output with zero filler",
            "Includes explicit trade-offs or numbers where relevant",
        ],
        "reference_value_mih": int(round(args.value_ih * MIH_PER_IH)),
        "max_budget_mih": min(budget_mih, int(round(args.value_ih * 1.1 * MIH_PER_IH))),
    }
    console.print(f"Spawned custom Consumer [bold cyan]{custom.name}[/bold cyan] for human {args.human} (budget={args.budget_ih} IH)")
    try:
        summary = await engine.run_epoch(1, custom_tasks=[custom_task])
        snap = engine.build_snapshot(epoch_summaries=[summary], stopped_reason="completed")
        engine.json_path.write_text(json.dumps(snap, indent=2), encoding="utf-8")
        _render_snapshot(snap)
        return 0 if snap["ledger_verify"]["ok"] else 1
    finally:
        engine.ledger.close()


def _cmd_inspect(args: argparse.Namespace) -> int:
    runs_dir = Path(args.runs_dir)
    path = _latest_run_json(runs_dir) if args.latest else (runs_dir / f"{args.run_id}.json")
    if not path or not path.exists():
        console.print(f"[red]Run JSON not found: {path}[/red]")
        return 1
    snap = json.loads(path.read_text(encoding="utf-8"))
    _render_snapshot(snap)
    return 0


def _cmd_verify(args: argparse.Namespace) -> int:
    runs_dir = Path(args.runs_dir)
    if args.latest:
        j = _latest_run_json(runs_dir)
        if not j:
            console.print("[red]No runs found.[/red]")
            return 1
        db_path = j.with_suffix(".db")
    else:
        db_path = runs_dir / f"{args.run_id}.db"
    if not db_path.exists():
        console.print(f"[red]Ledger DB not found: {db_path}[/red]")
        return 1
    ledger = ComputeLedger(db_path)
    try:
        res = ledger.verify()
        console.print_json(data=res)
        return 0 if (res["ok"] and res["zero_sum"]) else 1
    finally:
        ledger.close()


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="compute-market",
        description="Live LLM Future-Compute Agent Marketplace (Inference-Hours currency + Compute Futures + Evolution)",
    )
    p.add_argument("--runs-dir", default="runs", help="Directory for SQLite ledgers & JSON run snapshots")
    sub = p.add_subparsers(dest="command", required=True)

    r = sub.add_parser("run", help="Run live multi-epoch Future-Compute market")
    r.add_argument("--epochs", type=int, default=3)
    r.add_argument("--tasks-per-epoch", type=int, default=2)
    r.add_argument("--max-llm-calls", type=int, default=45)
    r.add_argument("--run-id", default=None)

    sp = sub.add_parser("spawn-producer", help="Spawn a custom Producer Agent and run live market epochs")
    sp.add_argument("--name", required=True)
    sp.add_argument("--specialty", default="python-security")
    sp.add_argument("--owner", default="Human Developer")
    sp.add_argument("--seed-ih", type=float, default=1.0)
    sp.add_argument("--strategy", default="Maximize Compute Leverage with concise, high-precision deliverables.")
    sp.add_argument("--epochs", type=int, default=2)
    sp.add_argument("--tasks-per-epoch", type=int, default=2)
    sp.add_argument("--max-llm-calls", type=int, default=35)
    sp.add_argument("--run-id", default=None)

    sc = sub.add_parser("spawn-consumer", help="Spawn a custom human-mandated Consumer Agent for a live task")
    sc.add_argument("--name", default="Custom-Consumer")
    sc.add_argument("--human", required=True)
    sc.add_argument("--task-title", required=True)
    sc.add_argument("--mandate", required=True)
    sc.add_argument("--specialty", default="python-security")
    sc.add_argument("--value-ih", type=float, default=8.0)
    sc.add_argument("--budget-ih", type=float, default=12.0)
    sc.add_argument("--max-llm-calls", type=int, default=20)
    sc.add_argument("--run-id", default=None)

    ins = sub.add_parser("inspect", help="Inspect a completed run snapshot")
    ins.add_argument("run_id", nargs="?", default=None)
    ins.add_argument("--latest", action="store_true")

    ver = sub.add_parser("verify", help="Cryptographically verify a run's sha256 Compute Ledger")
    ver.add_argument("run_id", nargs="?", default=None)
    ver.add_argument("--latest", action="store_true")

    return p


def main(argv: list[str] | None = None) -> int:
    _load_env()
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command == "run":
        return asyncio.run(_cmd_run(args))
    if args.command == "spawn-producer":
        return asyncio.run(_cmd_spawn_producer(args))
    if args.command == "spawn-consumer":
        return asyncio.run(_cmd_spawn_consumer(args))
    if args.command == "inspect":
        return _cmd_inspect(args)
    if args.command == "verify":
        return _cmd_verify(args)
    parser.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())
