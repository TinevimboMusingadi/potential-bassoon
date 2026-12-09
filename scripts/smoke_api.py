#!/usr/bin/env python3
"""Smoke-test a running MusikaAI API.

    python scripts/smoke_api.py                          # http://localhost:8000
    python scripts/smoke_api.py https://musika-api.onrender.com
    BASE=http://localhost:8041 python scripts/smoke_api.py

Needs only httpx (backend/requirements.txt). The WebSocket check uses `websockets` if installed
(it comes with uvicorn[standard]); otherwise it is skipped. Exit code 1 if any required check fails.
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import time

import httpx

BASE = (sys.argv[1] if len(sys.argv) > 1 else os.environ.get("BASE", "http://localhost:8000")).rstrip("/")
CUSTOMER = {"phone": "+263771000001", "pin": "1234"}
results: list[tuple[str, str, str]] = []  # (check, PASS|FAIL|SKIP|WARN, detail)


def record(name: str, status: str, detail: str = "") -> None:
    results.append((name, status, detail[:90]))


def check(c: httpx.Client, name: str, method: str, path: str, *, ok=(200,), tolerate=(), **kw):
    t = time.perf_counter()
    try:
        r = c.request(method, path, **kw)
    except Exception as e:  # noqa: BLE001
        record(name, "FAIL", f"{type(e).__name__}: {e}")
        return None
    ms = int((time.perf_counter() - t) * 1000)
    if r.status_code in ok:
        record(name, "PASS", f"{r.status_code} in {ms} ms")
        return r
    if r.status_code in tolerate:
        record(name, "WARN", f"{r.status_code} (not built yet?)")
        return None
    record(name, "FAIL", f"{r.status_code}: {r.text[:60]}")
    return None


async def ws_check(token: str, user_id: str) -> None:
    try:
        import websockets
    except ImportError:
        record("ws /ws", "SKIP", "pip install websockets")
        return
    url = BASE.replace("https://", "wss://").replace("http://", "ws://") + f"/ws?room=user:{user_id}&token={token}"
    try:
        async with websockets.connect(url, open_timeout=10) as ws:
            await ws.send(json.dumps({"type": "ping"}))
            for _ in range(5):  # presence may arrive before pong
                msg = json.loads(await asyncio.wait_for(ws.recv(), 10))
                if msg.get("type") == "pong":
                    record("ws /ws ping", "PASS", "pong")
                    return
            record("ws /ws ping", "FAIL", "no pong")
    except Exception as e:  # noqa: BLE001
        record("ws /ws ping", "FAIL", f"{type(e).__name__}: {e}")


def main() -> int:
    print(f"Smoke test against {BASE}\n")
    with httpx.Client(base_url=BASE, timeout=30) as c:
        r = check(c, "GET /health", "GET", "/health")
        if r is not None and not r.json().get("ok"):
            record("health ok=true", "FAIL", r.text[:60])
        r = check(c, "GET /shops", "GET", "/shops")
        if r is not None:
            n = len(r.json())
            record("shops seeded", "PASS" if n >= 1 else "FAIL", f"{n} shops")
            if "floor" in r.text:
                record("no floor_price leak", "FAIL", "/shops")
        r = check(c, "GET /products/search?q=suit", "GET", "/products/search", params={"q": "suit"})
        if r is not None:
            if "floor" in r.text:
                record("no floor_price leak", "FAIL", "/products/search")
            record("search finds suits", "PASS" if r.json().get("products") else "FAIL", f"{len(r.json().get('products', []))} hits")
        r = check(c, "POST /auth/login (Tino)", "POST", "/auth/login", json=CUSTOMER)
        token = user_id = None
        if r is not None:
            token, user_id = r.json()["token"], r.json()["user"]["id"]
            h = {"Authorization": f"Bearer {token}"}
            check(c, "GET /auth/me", "GET", "/auth/me", headers=h)
            check(c, "GET /wallet", "GET", "/wallet", headers=h, tolerate=(404,))
            check(c, "GET /ledger/verify", "GET", "/ledger/verify", headers=h, tolerate=(404,))
    if token:
        asyncio.run(ws_check(token, user_id))
    else:
        record("ws /ws ping", "SKIP", "no token")

    w = max(len(n) for n, _, _ in results)
    for name, status, detail in results:
        print(f"  {status:<4}  {name:<{w}}  {detail}")
    failed = sum(1 for _, s, _ in results if s == "FAIL")
    print(f"\n{len(results) - failed}/{len(results)} ok" + (f", {failed} FAILED" if failed else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
