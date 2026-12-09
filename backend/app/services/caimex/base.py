"""Caimex management gateway: shared HTTP client, audit log, typed errors and the chaos knob (PLAN-INFRA §4).

Owner: RAIL. Only `services/caimex/*` talks to Caimex management APIs.

    from app.services.caimex.base import CaimexError, mgmt_request, arm_chaos, consume_chaos

- `mgmt_request(module, method, path, key=..., json=..., reference=...)` calls `{caimex_origin}{path}` with a
  per-call management key, a 20 s timeout, and writes one `caimex_audit` row (never the key).
- Chaos (rehearsals): `MOCK_FAIL="provisioning.purchase:402,payments.transfer:503"` arms one-shot failures for the
  next mock call of each op. `arm_chaos(spec)` arms more at runtime (PLATFORM's /admin/demo/chaos calls it).
  Mock classes call `consume_chaos("provisioning.purchase")` and raise `CaimexError` if it returns a status.
"""
from __future__ import annotations

import logging
import time
from typing import Any

import httpx

from app.config import settings

log = logging.getLogger("caimex.mgmt")

MGMT_TIMEOUT_S = 20.0

_ERROR_CODES = {
    400: "bad_request", 401: "unauthorized", 402: "insufficient_balance", 403: "forbidden", 404: "not_found",
    409: "conflict", 413: "too_large", 422: "unprocessable", 429: "rate_limited", 500: "server_error",
    502: "bad_gateway", 503: "unavailable", 504: "timeout",
}


class CaimexError(Exception):
    """A Caimex call failed. `status` is the HTTP status (504 for our own timeout, 0 for a network error)."""

    def __init__(self, status: int, code: str | None = None, message: str = ""):
        self.status = status
        self.code = code or _ERROR_CODES.get(status, "error")
        self.message = message or self.code
        super().__init__(f"caimex {status} {self.code}: {self.message}")

    @property
    def retryable(self) -> bool:
        """Timeouts, network errors, 429 and 5xx are worth retrying with the same reference."""
        return self.status in (0, 429) or self.status >= 500

    def public(self) -> str:
        return f"{self.status} {self.code}"


# ── chaos knob ──────────────────────────────────────────────────────────
_chaos: dict[str, list[int]] = {}
_chaos_loaded = False


def _load_env_chaos() -> None:
    global _chaos_loaded
    if not _chaos_loaded:
        _chaos_loaded = True
        if settings.mock_fail:
            arm_chaos(settings.mock_fail)


def arm_chaos(spec: str) -> dict[str, list[int]]:
    """Arm one-shot failures: "provisioning.purchase:402" or several, comma separated. Returns what's armed."""
    for part in (spec or "").split(","):
        part = part.strip()
        if not part:
            continue
        op, _, status = part.rpartition(":")
        if not op or not status.isdigit():
            raise ValueError(f"bad chaos spec {part!r}; expected module.op:status")
        _chaos.setdefault(op, []).append(int(status))
    return armed_chaos()


def armed_chaos() -> dict[str, list[int]]:
    _load_env_chaos()
    return {k: list(v) for k, v in _chaos.items() if v}


def clear_chaos() -> None:
    global _chaos_loaded
    _chaos.clear()
    _chaos_loaded = True


def consume_chaos(op: str) -> int | None:
    """Pop the next armed failure status for `op` (e.g. "provisioning.purchase"), or None."""
    _load_env_chaos()
    q = _chaos.get(op)
    if q:
        return q.pop(0)
    return None


def raise_if_chaos(op: str) -> None:
    status = consume_chaos(op)
    if status is not None:
        raise CaimexError(status, None, f"chaos: {op} armed to fail with {status}")


# ── audit ───────────────────────────────────────────────────────────────
async def audit(module: str, method: str, path: str, status: int, *, reference: str | None = None,
                latency_ms: int = 0, mode: str = "mock") -> None:
    """One caimex_audit row. Never pass keys or bodies here. Audit failures never break the money flow."""
    try:
        from app.db.models import CaimexAudit
        from app.db.session import session_scope

        async with session_scope() as s:
            s.add(CaimexAudit(module=module[:20], method=method[:8], path=_redact(path)[:200], status=status,
                              reference=(reference or None) and reference[:120], latency_ms=latency_ms, mode=mode[:6]))
    except Exception:  # pragma: no cover
        log.exception("caimex audit write failed")


def _redact(path: str) -> str:
    # phone numbers / emails can sit in query strings; keep the path, drop the query
    return path.split("?", 1)[0]


# ── HTTP ────────────────────────────────────────────────────────────────
_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(base_url=settings.caimex_origin, timeout=httpx.Timeout(MGMT_TIMEOUT_S))
    return _client


def _error_from(resp: httpx.Response) -> CaimexError:
    code, message = None, ""
    try:
        body = resp.json()
        err = body.get("error") if isinstance(body, dict) else None
        if isinstance(err, dict):
            code, message = err.get("code"), err.get("message", "")
        elif isinstance(body, dict):
            code = body.get("code") or (err if isinstance(err, str) else None)
            message = body.get("message") or body.get("detail") or ""
            if isinstance(message, (dict, list)):
                message = str(message)
    except ValueError:
        message = resp.text[:200]
    return CaimexError(resp.status_code, code, str(message)[:300])


async def mgmt_request(module: str, method: str, path: str, *, key: str, json: dict | None = None,
                       params: dict | None = None, reference: str | None = None) -> Any:
    """Call a Caimex management (or key-info) endpoint. Returns parsed JSON (None on 204). Raises CaimexError."""
    if not key:
        await audit(module, method, path, 401, reference=reference, mode="live")
        raise CaimexError(401, "missing_key", f"no Caimex key configured for {module}")
    t0 = time.perf_counter()
    status = 0
    try:
        resp = await client().request(method, path, json=json, params=params,
                                       headers={"Authorization": f"Bearer {key}", "Accept": "application/json"})
        status = resp.status_code
    except httpx.TimeoutException as e:
        status = 504
        raise CaimexError(504, "timeout", f"{method} {path} timed out") from e
    except httpx.HTTPError as e:
        status = 0
        raise CaimexError(0, "network", type(e).__name__) from e
    finally:
        await audit(module, method, path, status, reference=reference,
                    latency_ms=int((time.perf_counter() - t0) * 1000), mode="live")
    if status >= 400:
        raise _error_from(resp)
    if status == 204 or not resp.content:
        return None
    try:
        return resp.json()
    except ValueError as e:
        raise CaimexError(502, "bad_json", "Caimex returned a non-JSON body") from e


async def chaos_gate(module: str, op: str, method: str, path: str, *, reference: str | None = None) -> None:
    """Mock prelude: if chaos is armed for module.op, audit the failure and raise it."""
    try:
        raise_if_chaos(f"{module}.{op}")
    except CaimexError as e:
        await audit(module, method, path, e.status, reference=reference, mode="mock")
        raise


async def mock_ok(module: str, method: str, path: str, *, reference: str | None = None, status: int = 200) -> None:
    await audit(module, method, path, status, reference=reference, mode="mock")


async def mock_error(module: str, method: str, path: str, status: int, code: str, message: str, *,
                     reference: str | None = None) -> CaimexError:
    """Audit a simulated failure and return the error for the caller to raise."""
    await audit(module, method, path, status, reference=reference, mode="mock")
    return CaimexError(status, code, message)
