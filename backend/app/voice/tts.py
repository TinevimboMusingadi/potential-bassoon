"""Caimex TTS / STT for shop agents (Tendai etc.) and the Tier B push-to-talk fallback.

    from app.voice.tts import synthesize_to_url
    move.audio_url = await synthesize_to_url("Eish, 900 tokens, final offer!", shop.agent_voice_id)
    # → "/agent/audio/<sha1>.mp3"  (cached on disk; same text+voice is synthesised once)

`key` (optional) is the speaking agent's own Caimex API key (fuel, PLAN-INFRA §3), used only if it looks
like a Caimex key ("sk-..."); otherwise the default CAIMEX_API_KEY is used.
"""
from __future__ import annotations

import asyncio
import hashlib
import inspect
import logging
from pathlib import Path

import httpx

from app.config import settings

log = logging.getLogger("voice.tts")

VOICES = {"alloy", "ash", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer"}
DEFAULT_VOICE = "alloy"
_locks: dict[str, asyncio.Lock] = {}


def audio_dir() -> Path:
    d = Path(settings.blob_dir) / "audio"
    d.mkdir(parents=True, exist_ok=True)
    return d


def audio_hash(text: str, voice: str) -> str:
    return hashlib.sha1(f"{voice}{text}".encode()).hexdigest()


def audio_path(h: str) -> Path | None:
    if not h or len(h) != 40 or any(c not in "0123456789abcdef" for c in h):
        return None
    return audio_dir() / f"{h}.mp3"


async def _caimex_tts(text: str, voice: str, api_key: str | None = None) -> bytes:
    key = api_key if (api_key and api_key.startswith("sk-")) else settings.caimex_api_key
    if not key:
        raise RuntimeError("CAIMEX_API_KEY not set")
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(f"{settings.caimex_base_url}/audio/speech", headers={"Authorization": f"Bearer {key}"},
                         json={"model": settings.model_tts, "voice": voice, "input": text, "response_format": "mp3",
                               "stream": False})
        r.raise_for_status()
        if not r.content:
            raise RuntimeError("empty TTS response")
        return r.content


async def tts(text: str, voice: str, key: str | None = None) -> bytes:
    """mp3 bytes. Prefers the AGENTS team's llm.tts (fuel accounting); direct Caimex if it's missing/fails
    or if an explicit agent key ("sk-...") is given."""
    text = (text or "").strip()[:4000]
    voice = voice if voice in VOICES else DEFAULT_VOICE
    fn = _llm_fn("tts") if not (key and key.startswith("sk-")) else None
    if fn is not None:
        try:
            res = fn(text, voice)
            if inspect.isawaitable(res):
                res = await res
            if isinstance(res, (bytes, bytearray)) and res:
                return bytes(res)
        except Exception:  # noqa: BLE001
            log.exception("llm.tts failed; using direct Caimex TTS")
    return await _caimex_tts(text, voice, key)


def _llm_fn(name: str):
    try:
        from app.services.caimex import llm  # type: ignore
    except Exception:  # noqa: BLE001
        return None
    return getattr(llm, name, None)


async def synthesize_to_url(text: str, voice: str, key: str | None = None) -> str:
    """Synthesise (once) and cache under blob_dir/audio/<sha1(voice+text)>.mp3 → "/agent/audio/<hash>.mp3"."""
    voice = voice if voice in VOICES else DEFAULT_VOICE
    text = (text or "").strip()
    h = audio_hash(text, voice)
    path = audio_dir() / f"{h}.mp3"
    if not path.exists():
        lock = _locks.setdefault(h, asyncio.Lock())
        async with lock:
            if not path.exists():
                data = await tts(text, voice, key)
                tmp = path.with_suffix(".tmp")
                tmp.write_bytes(data)
                tmp.replace(path)
        _locks.pop(h, None)
    return f"/agent/audio/{h}.mp3"


async def stt(data: bytes, filename: str = "audio.webm", content_type: str | None = None, language: str | None = None) -> str:
    """Tier B fallback → text. Prefers llm.stt (fuel accounting); direct Caimex otherwise."""
    fn = _llm_fn("stt")
    if fn is not None:
        try:
            return ((await fn(data, filename or "audio.webm", language=language)) or "").strip()
        except Exception:  # noqa: BLE001
            log.exception("llm.stt failed; using direct Caimex STT")
    return await _caimex_stt(data, filename, content_type, language)


async def _caimex_stt(data: bytes, filename: str, content_type: str | None, language: str | None) -> str:
    if not settings.caimex_api_key:
        raise RuntimeError("CAIMEX_API_KEY not set")
    form = {"model": settings.model_stt}
    if language:
        form["language"] = language
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(f"{settings.caimex_base_url}/audio/transcriptions",
                         headers={"Authorization": f"Bearer {settings.caimex_api_key}"},
                         data=form, files={"file": (filename or "audio.webm", data, content_type or "application/octet-stream")})
        r.raise_for_status()
        return (r.json().get("text") or "").strip()
