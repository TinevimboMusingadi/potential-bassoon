"""Live LLM client with metered Inference-Hour (mIH) accounting.

Routes primarily through Caimex (OpenAI-compatible: glm-5.3-flash -> deepseek-v4-flash)
with Gemini REST API fallback (using `x-goog-api-key` header). Every real API call
meters exact token usage into integer milli-Inference-Hours (`mIH`).
"""

from __future__ import annotations

from dataclasses import dataclass
import json
import os
import re
import time
from typing import Any, Protocol

import httpx

from compute_market.models import MIH_PER_IH, ModelTier


class LLMBudgetExceededError(RuntimeError):
    """Raised when a run hits its configured max_llm_calls guardrail."""


@dataclass
class LLMResult:
    text: str
    parsed_json: dict[str, Any] | None
    prompt_tokens: int
    completion_tokens: int
    cost_mih: int
    latency_ms: int
    model: str
    provider: str


class LLMClientProtocol(Protocol):
    calls_made: int
    max_calls: int

    async def complete(
        self,
        *,
        system: str,
        user: str,
        tier: ModelTier = ModelTier.TIER_1_FLASH,
        expect_json: bool = False,
        temperature: float = 0.4,
    ) -> LLMResult: ...


def extract_json_object(text: str) -> dict[str, Any] | None:
    """Best-effort extraction of a JSON object from raw or markdown-fenced LLM output."""
    if not text:
        return None
    cleaned = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, re.DOTALL)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        obj = json.loads(cleaned)
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        pass
    # Fallback: find first balanced {...}
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        try:
            obj = json.loads(cleaned[start : end + 1])
            return obj if isinstance(obj, dict) else None
        except json.JSONDecodeError:
            return None
    return None


def meter_tokens_to_mih(
    prompt_tokens: int,
    completion_tokens: int,
    tier: ModelTier,
    units_per_ih: int = 6_000,
) -> int:
    """Convert real API token counts + tier weight into integer milli-Inference-Hours.

    Formula:
        weighted_units = (prompt_tokens + 3 * completion_tokens) * tier.burn_multiplier
        mIH = max(50, round(weighted_units / units_per_ih * 1000))

    At default `units_per_ih = 6000` (calibrated for reasoning models like glm-5.3-flash /
    deepseek-v4-flash where completion_tokens includes reasoning tokens):
      - Short JSON bid/select/verify calls (~350-500 comp tok) burn ~0.20-0.30 IH
      - Full deliverable execution turns (~1,500-2,000 comp tok) burn ~0.85-1.15 IH
        while delivering work valued at 6.5-8.5 IH (~6x-8x Compute Leverage).
    """
    weighted = (max(1, prompt_tokens) + 3 * max(1, completion_tokens)) * tier.burn_multiplier
    mih = int(round((weighted / max(1, units_per_ih)) * MIH_PER_IH))
    return max(50, mih)


class LiveLLMClient:
    """Real async LLM client backed by Caimex (primary) and Gemini REST (fallback)."""

    def __init__(
        self,
        *,
        caimex_api_key: str | None = None,
        caimex_base_url: str | None = None,
        gemini_api_key: str | None = None,
        primary_model: str | None = None,
        fallback_model: str | None = None,
        gemini_model: str | None = None,
        max_calls: int | None = None,
        units_per_ih: int | None = None,
        timeout_s: float = 35.0,
    ) -> None:
        self.caimex_api_key = caimex_api_key if caimex_api_key is not None else os.getenv("CAIMEX_API_KEY", "").strip()
        self.caimex_base_url = (
            caimex_base_url if caimex_base_url is not None else os.getenv("CAIMEX_BASE_URL", "https://api.caimex.ai/v1")
        ).rstrip("/")
        self.gemini_api_key = gemini_api_key if gemini_api_key is not None else os.getenv("GEMINI_API_KEY", "").strip()
        self.primary_model = primary_model or os.getenv("CM_PRIMARY_MODEL", "glm-5.3-flash")
        self.fallback_model = fallback_model or os.getenv("CM_FALLBACK_MODEL", "deepseek-v4-flash")
        self.gemini_model = gemini_model or os.getenv("CM_GEMINI_MODEL", "gemini-3-flash-preview")
        self.max_calls = max_calls if max_calls is not None else int(os.getenv("CM_MAX_LLM_CALLS", "45"))
        self.units_per_ih = units_per_ih if units_per_ih is not None else int(os.getenv("CM_UNITS_PER_IH", "6000"))
        self.timeout_s = timeout_s
        self.calls_made = 0
        self.total_prompt_tokens = 0
        self.total_completion_tokens = 0
        self.total_cost_mih = 0

        if not self.caimex_api_key and not self.gemini_api_key:
            raise RuntimeError(
                "No live LLM API keys found. Set CAIMEX_API_KEY and/or GEMINI_API_KEY in compute-market/.env"
            )

    async def _call_caimex(
        self,
        *,
        model: str,
        system: str,
        user: str,
        max_tokens: int,
        temperature: float,
    ) -> tuple[str, int, int]:
        url = f"{self.caimex_base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.caimex_api_key}",
            "Content-Type": "application/json",
        }
        payload: dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        async with httpx.AsyncClient(timeout=self.timeout_s) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            raise RuntimeError(f"Caimex returned empty choices: {data}")
        msg = choices[0].get("message") or {}
        # Never treat raw reasoning_content as the final deliverable/JSON answer
        text = str(msg.get("content") or "").strip()
        usage = data.get("usage") or {}
        pt = int(usage.get("prompt_tokens") or max(1, (len(system) + len(user)) // 4))
        ct = int(usage.get("completion_tokens") or max(1, len(text) // 4))
        return text, pt, ct

    async def _call_gemini(
        self,
        *,
        model: str,
        system: str,
        user: str,
        max_tokens: int,
        temperature: float,
        expect_json: bool,
    ) -> tuple[str, int, int]:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        headers = {
            "x-goog-api-key": self.gemini_api_key,
            "Content-Type": "application/json",
        }
        gen_cfg: dict[str, Any] = {
            "temperature": temperature,
            "maxOutputTokens": max_tokens,
        }
        if expect_json:
            gen_cfg["responseMimeType"] = "application/json"
        payload: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": gen_cfg,
        }
        async with httpx.AsyncClient(timeout=self.timeout_s) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            raise RuntimeError(f"Gemini returned no candidates: {data}")
        parts = (candidates[0].get("content") or {}).get("parts") or []
        text = "".join(str(p.get("text") or "") for p in parts).strip()
        usage = data.get("usageMetadata") or {}
        pt = int(usage.get("promptTokenCount") or max(1, (len(system) + len(user)) // 4))
        ct = int(usage.get("candidatesTokenCount") or max(1, len(text) // 4))
        return text, pt, ct

    async def complete(
        self,
        *,
        system: str,
        user: str,
        tier: ModelTier = ModelTier.TIER_1_FLASH,
        expect_json: bool = False,
        temperature: float = 0.4,
    ) -> LLMResult:
        if self.calls_made >= self.max_calls:
            raise LLMBudgetExceededError(
                f"Reached max_llm_calls guardrail ({self.max_calls}). Pass --max-llm-calls to raise it."
            )

        self.calls_made += 1
        t0 = time.perf_counter()
        errors: list[str] = []

        # Provider route order: Caimex primary -> Caimex fallback -> Gemini REST
        attempts: list[tuple[str, str]] = []
        if self.caimex_api_key:
            attempts.append(("caimex", self.primary_model))
            if self.fallback_model and self.fallback_model != self.primary_model:
                attempts.append(("caimex", self.fallback_model))
        if self.gemini_api_key:
            attempts.append(("gemini", self.gemini_model))

        text = ""
        parsed: dict[str, Any] | None = None
        pt = 0
        ct = 0
        used_provider = ""
        used_model = ""

        for provider, model in attempts:
            try:
                if provider == "caimex":
                    cand_text, cand_pt, cand_ct = await self._call_caimex(
                        model=model,
                        system=system,
                        user=user,
                        max_tokens=tier.max_tokens,
                        temperature=temperature,
                    )
                else:
                    cand_text, cand_pt, cand_ct = await self._call_gemini(
                        model=model,
                        system=system,
                        user=user,
                        max_tokens=tier.max_tokens,
                        temperature=temperature,
                        expect_json=expect_json,
                    )
                if not cand_text:
                    errors.append(f"{provider}/{model}: empty content")
                    continue
                cand_parsed = extract_json_object(cand_text) if expect_json else None
                if expect_json and cand_parsed is None:
                    errors.append(f"{provider}/{model}: non-JSON content")
                    continue
                text, parsed, pt, ct = cand_text, cand_parsed, cand_pt, cand_ct
                used_provider, used_model = provider, model
                break
            except Exception as exc:
                errors.append(f"{provider}/{model}: {exc}")

        if not used_model:
            raise RuntimeError(f"All live LLM providers failed: {' | '.join(errors)}")

        latency_ms = int((time.perf_counter() - t0) * 1000)
        cost_mih = meter_tokens_to_mih(pt, ct, tier, units_per_ih=self.units_per_ih)
        self.total_prompt_tokens += pt
        self.total_completion_tokens += ct
        self.total_cost_mih += cost_mih

        return LLMResult(
            text=text,
            parsed_json=parsed,
            prompt_tokens=pt,
            completion_tokens=ct,
            cost_mih=cost_mih,
            latency_ms=latency_ms,
            model=used_model,
            provider=used_provider,
        )
