"""Caimex model calls (chat, streaming chat with tools, embeddings, TTS, STT). PLAN-INFRA §4.

Every call runs on the calling agent's own key and is metered:

    from app.services.caimex import llm
    res = await llm.chat(msgs, agent=("customer", user.id), json=True)        # -> ChatResult
    async for ev in llm.stream_chat(msgs, agent=("sales", "harare-tailoring"), tools=openai_tools()):
        ev["type"] == "delta"     -> ev["text"]
        ev["type"] == "tool_call_start" -> a tool call began streaming (text before it is usually narration)
        ev["type"] == "tool_call" -> ev["tool_call"] (fully assembled, openai shape, extra fields kept)
        ev["type"] == "done"      -> ev["message"] (assistant message to append UNCHANGED), ev["text"],
                                     ev["tool_calls"], ev["model"], ev["cost_usd"]
    vecs = await llm.embed(["navy suit"], agent=...)
    mp3 = await llm.tts("Mhoro!", "onyx", agent=("sales", slug))
    text = await llm.stt(audio_bytes, "clip.webm", agent=("customer", uid))

Behaviour:
- Key: `await app.money.fuel.get_agent_key(agent_type, agent_ref)`; one AsyncOpenAI client per key.
- Cost: `await app.money.fuel.record_cost(agent_type, agent_ref, cost_usd)` after each call
  (non-stream: header x-caimex-cost-usd; stream: usage.cost in the final usage chunk).
- Fallback chain settings.model_agent -> settings.fallback_models on 5xx / timeout / connection errors.
  Never `caimex/auto` with tools (D-004).
- 429: exponential backoff from 1 s (3 retries). 402 mentioning a budget: raise OutOfFuel.
"""
from __future__ import annotations

import asyncio
import json as _json
import logging
import time
from dataclasses import dataclass, field
from typing import Any, AsyncIterator

import openai
from openai import AsyncOpenAI

from app.config import settings

log = logging.getLogger("llm")

Agent = tuple[str, str]  # ("customer", user_id) | ("sales", shop_slug)
DEFAULT_AGENT: Agent = ("platform", "musika")

CHAT_TIMEOUT_S = 15.0
FIRST_TOKEN_TIMEOUT_S = 8.0
TTS_TIMEOUT_S = 10.0
STT_TIMEOUT_S = 20.0
EMBED_TIMEOUT_S = 10.0
MAX_429_RETRIES = 3


class LLMError(Exception):
    """A model call failed on every model in the chain."""


class OutOfFuel(LLMError):
    """The agent's key has no budget left (Caimex 402). The agent should ask to be refuelled."""

    def __init__(self, agent: Agent, message: str = "out of fuel"):
        super().__init__(message)
        self.agent = agent


@dataclass
class ChatResult:
    text: str
    message: dict[str, Any]
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    model: str = ""
    cost_usd: float | None = None
    latency_ms: int = 0
    finish_reason: str | None = None

    def json(self) -> Any:
        """Parse the text as JSON (tolerates ```json fences and leading prose)."""
        return parse_json(self.text)


# ── clients + metering ───────────────────────────────────────────────────
_clients: dict[str, AsyncOpenAI] = {}


def _client(key: str) -> AsyncOpenAI:
    c = _clients.get(key)
    if c is None:
        c = AsyncOpenAI(api_key=key or "missing", base_url=settings.caimex_base_url, max_retries=0)
        _clients[key] = c
    return c


async def _key_for(agent: Agent) -> str:
    from app.money import fuel

    try:
        key = await fuel.get_agent_key(*agent)
    except Exception as e:  # fuel module raising (e.g. its own OutOfFuel) must surface as ours
        if "fuel" in type(e).__name__.lower() or "budget" in str(e).lower():
            raise OutOfFuel(agent, str(e)) from e
        log.warning("get_agent_key(%s) failed (%s); using platform key", agent, type(e).__name__)
        key = ""
    return key or settings.caimex_api_key


async def _record(agent: Agent, cost: float | None) -> None:
    from app.money import fuel

    try:
        await fuel.record_cost(agent[0], agent[1], cost)
    except Exception:  # metering is best-effort; never break a turn on it
        log.exception("record_cost failed")


def _cost_from_headers(headers: Any) -> float | None:
    try:
        v = headers.get("x-caimex-cost-usd")
        return float(v) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _models(model: str | None) -> list[str]:
    chain = [model or settings.model_agent] + [m for m in settings.fallback_models if m != (model or settings.model_agent)]
    return [m for m in chain if m != "caimex/auto"] or [settings.model_agent]


def _is_retryable(e: Exception) -> bool:
    if isinstance(e, (openai.APITimeoutError, openai.APIConnectionError, asyncio.TimeoutError)):
        return True
    return isinstance(e, openai.APIStatusError) and e.status_code >= 500


def _check_fuel(e: Exception, agent: Agent) -> None:
    if isinstance(e, openai.APIStatusError) and e.status_code == 402:
        msg = str(e)
        if "budget" in msg.lower():
            raise OutOfFuel(agent, msg[:200]) from e


async def _with_retries(agent: Agent, model_chain: list[str], call):
    """Run `call(model)` with 429 backoff per model and fallback on 5xx/timeouts."""
    last: Exception | None = None
    for model in model_chain:
        for attempt in range(MAX_429_RETRIES + 1):
            try:
                return model, await call(model)
            except openai.RateLimitError as e:
                last = e
                if attempt == MAX_429_RETRIES:
                    break
                await asyncio.sleep(2 ** attempt)
            except Exception as e:
                _check_fuel(e, agent)
                last = e
                if _is_retryable(e):
                    log.warning("llm %s failed on %s (%s); falling back", agent[0], model, type(e).__name__)
                    break
                raise LLMError(f"{type(e).__name__}: {str(e)[:200]}") from e
    raise LLMError(f"all models failed: {type(last).__name__ if last else 'unknown'}") from last


def _log(kind: str, agent: Agent, model: str, t0: float, cost: float | None) -> int:
    ms = int((time.monotonic() - t0) * 1000)
    log.info("llm %s agent=%s:%s model=%s %dms cost=%s", kind, agent[0], agent[1], model, ms, f"{cost:.6f}" if cost is not None else "?")
    return ms


# ── chat ────────────────────────────────────────────────────────────────
async def chat(messages: list[dict], *, agent: Agent = DEFAULT_AGENT, tools: list[dict] | None = None, json: bool = False,
               max_tokens: int = 400, timeout: float = CHAT_TIMEOUT_S, model: str | None = None,
               temperature: float | None = None, extra_body: dict | None = None) -> ChatResult:
    key = await _key_for(agent)
    client = _client(key)
    t0 = time.monotonic()

    async def call(m: str):
        kw: dict[str, Any] = {"model": m, "messages": messages, "max_tokens": max_tokens, "timeout": timeout}
        if tools:
            kw["tools"] = tools
        if json:
            kw["response_format"] = {"type": "json_object"}
        if temperature is not None:
            kw["temperature"] = temperature
        if extra_body:
            kw["extra_body"] = extra_body
        return await client.chat.completions.with_raw_response.create(**kw)

    served, raw = await _with_retries(agent, _models(model), call)
    comp = raw.parse()
    cost = _cost_from_headers(raw.headers)
    msg = comp.choices[0].message if comp.choices else None
    message = msg.model_dump(exclude_none=True) if msg else {"role": "assistant", "content": ""}
    message.setdefault("role", "assistant")
    text = (msg.content or "") if msg else ""
    tool_calls = message.get("tool_calls") or []
    ms = _log("chat", agent, comp.model or served, t0, cost)
    await _record(agent, cost)
    return ChatResult(text=text, message=message, tool_calls=tool_calls, model=comp.model or served, cost_usd=cost, latency_ms=ms,
                      finish_reason=comp.choices[0].finish_reason if comp.choices else None)


def _merge_tool_delta(acc: dict[int, dict], tc: Any) -> None:
    idx = getattr(tc, "index", None)
    idx = len(acc) if idx is None else idx
    cur = acc.setdefault(idx, {"id": "", "type": "function", "function": {"name": "", "arguments": ""}})
    if getattr(tc, "id", None):
        cur["id"] = tc.id
    fn = getattr(tc, "function", None)
    if fn is not None:
        if getattr(fn, "name", None):
            cur["function"]["name"] += fn.name
        if getattr(fn, "arguments", None):
            cur["function"]["arguments"] += fn.arguments
        for k, v in (getattr(fn, "model_extra", None) or {}).items():
            if v is not None:
                cur["function"][k] = v
    for k, v in (getattr(tc, "model_extra", None) or {}).items():  # e.g. extra_content.thought_signature
        if v is not None:
            cur[k] = v


async def stream_chat(messages: list[dict], *, agent: Agent = DEFAULT_AGENT, tools: list[dict] | None = None,
                      max_tokens: int = 600, timeout: float = CHAT_TIMEOUT_S, model: str | None = None,
                      first_token_timeout: float = FIRST_TOKEN_TIMEOUT_S, extra_body: dict | None = None) -> AsyncIterator[dict]:
    """Yield {"type":"delta"|"tool_call"|"done", ...}. Falls back to the next model only before the first chunk."""
    key = await _key_for(agent)
    client = _client(key)
    t0 = time.monotonic()

    async def open_stream(m: str):
        kw: dict[str, Any] = {"model": m, "messages": messages, "max_tokens": max_tokens, "timeout": timeout,
                              "stream": True, "stream_options": {"include_usage": True}}
        if tools:
            kw["tools"] = tools
        if extra_body:
            kw["extra_body"] = extra_body
        stream = await client.chat.completions.create(**kw)
        it = stream.__aiter__()
        first = await asyncio.wait_for(it.__anext__(), first_token_timeout)
        return stream, it, first

    served, (stream, it, first) = await _with_retries(agent, _models(model), open_stream)

    text_parts: list[str] = []
    acc: dict[int, dict] = {}
    msg_extra: dict[str, Any] = {}
    cost: float | None = None
    real_model = served

    async def chunks():
        yield first
        while True:
            try:
                yield await asyncio.wait_for(it.__anext__(), timeout)
            except StopAsyncIteration:
                return

    try:
        async for chunk in chunks():
            if getattr(chunk, "model", None):
                real_model = chunk.model
            usage = getattr(chunk, "usage", None)
            if usage is not None:
                c = getattr(usage, "cost", None)
                if c is None:
                    c = (getattr(usage, "model_extra", None) or {}).get("cost")
                try:
                    cost = float(c) if c is not None else cost
                except (TypeError, ValueError):
                    pass
            for choice in chunk.choices or []:
                d = choice.delta
                if d is None:
                    continue
                if d.content:
                    text_parts.append(d.content)
                    yield {"type": "delta", "text": d.content}
                for tc in d.tool_calls or []:
                    before = len(acc)
                    _merge_tool_delta(acc, tc)
                    if len(acc) > before:
                        yield {"type": "tool_call_start", "index": len(acc) - 1}
                for k, v in (getattr(d, "model_extra", None) or {}).items():
                    if v is not None and k not in ("reasoning_content", "reasoning"):
                        msg_extra[k] = v
    except asyncio.TimeoutError:
        log.warning("llm stream stalled (agent=%s:%s); returning partial", *agent)
    finally:
        try:
            await stream.close()
        except Exception:
            pass

    tool_calls = [acc[i] for i in sorted(acc)]
    for i, tc in enumerate(tool_calls):
        if not tc["id"]:
            tc["id"] = f"call_{i}"
        yield {"type": "tool_call", "tool_call": tc}
    text = "".join(text_parts)
    message: dict[str, Any] = {"role": "assistant", "content": text or None, **msg_extra}
    if tool_calls:
        message["tool_calls"] = tool_calls
    _log("stream", agent, real_model, t0, cost)
    await _record(agent, cost)
    yield {"type": "done", "text": text, "message": message, "tool_calls": tool_calls, "model": real_model, "cost_usd": cost}


# ── embeddings, TTS, STT ─────────────────────────────────────────────────
async def embed(texts: list[str], *, agent: Agent = DEFAULT_AGENT, timeout: float = EMBED_TIMEOUT_S) -> list[list[float]]:
    if not texts:
        return []
    client = _client(await _key_for(agent))
    t0 = time.monotonic()

    async def call(m: str):
        return await client.embeddings.with_raw_response.create(model=m, input=texts, timeout=timeout)

    served, raw = await _with_retries(agent, [settings.model_embed], call)
    res = raw.parse()
    cost = _cost_from_headers(raw.headers)
    _log("embed", agent, served, t0, cost)
    await _record(agent, cost)
    return [d.embedding for d in sorted(res.data, key=lambda d: d.index)]


async def tts(text: str, voice: str = "alloy", *, agent: Agent = DEFAULT_AGENT, instructions: str | None = None,
              timeout: float = TTS_TIMEOUT_S) -> bytes:
    """Synthesize mp3 bytes with settings.model_tts."""
    client = _client(await _key_for(agent))
    t0 = time.monotonic()

    async def call(m: str):
        kw: dict[str, Any] = {"model": m, "voice": voice, "input": text, "response_format": "mp3", "timeout": timeout}
        if instructions:
            kw["instructions"] = instructions
        return await client.audio.speech.with_raw_response.create(**kw)

    served, raw = await _with_retries(agent, [settings.model_tts], call)
    data = raw.http_response.content
    cost = _cost_from_headers(raw.headers)
    _log("tts", agent, served, t0, cost)
    await _record(agent, cost)
    return data


async def stt(audio_bytes: bytes, filename: str = "audio.webm", *, agent: Agent = DEFAULT_AGENT, language: str | None = None,
              timeout: float = STT_TIMEOUT_S) -> str:
    client = _client(await _key_for(agent))
    t0 = time.monotonic()

    async def call(m: str):
        kw: dict[str, Any] = {"model": m, "file": (filename, audio_bytes), "timeout": timeout}
        if language:
            kw["language"] = language
        return await client.audio.transcriptions.with_raw_response.create(**kw)

    served, raw = await _with_retries(agent, [settings.model_stt], call)
    cost = _cost_from_headers(raw.headers)
    try:
        text = _json.loads(raw.http_response.text).get("text", "")
    except ValueError:
        text = raw.http_response.text
    _log("stt", agent, served, t0, cost)
    await _record(agent, cost)
    return text or ""


# ── helpers ─────────────────────────────────────────────────────────────
def parse_json(text: str) -> Any:
    """Best-effort JSON extraction from a model reply. Raises ValueError if nothing parses."""
    t = (text or "").strip()
    if t.startswith("```"):
        t = t.strip("`")
        t = t[4:] if t.lower().startswith("json") else t
    try:
        return _json.loads(t)
    except ValueError:
        pass
    for open_c, close_c in (("{", "}"), ("[", "]")):
        a, b = t.find(open_c), t.rfind(close_c)
        if a != -1 and b > a:
            try:
                return _json.loads(t[a:b + 1])
            except ValueError:
                continue
    raise ValueError("no JSON in model reply")
