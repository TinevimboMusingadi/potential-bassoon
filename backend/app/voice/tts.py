"""Caimex TTS / STT for shop agents (Tendai etc.) and the Tier B push-to-talk fallback.

    from app.voice.tts import synthesize_to_url
    move.audio_url = await synthesize_to_url("Eish, 900 tokens, final offer!", shop.agent_voice_id)
    # → "/agent/audio/<sha1>.mp3"  (cached on disk; same text+voice is synthesised once)

`key` (optional) is the speaking agent's own Caimex API key (fuel, PLAN-INFRA §3), used only if it looks
like a Caimex key ("sk-..."); otherwise the default CAIMEX_API_KEY is used.
"""
from __future__ import annotations

import asyncio
import re
import hashlib
import inspect
import logging
from pathlib import Path

import httpx

from app.config import settings

log = logging.getLogger("voice.tts")

VOICES = {"alloy", "ash", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer"}
# Gemini TTS prebuilt voices; shop voice_ids may use these names directly, or an OpenAI name mapped below.
GEMINI_VOICES = {"Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede", "Callirrhoe", "Autonoe",
                 "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib", "Rasalgethi",
                 "Laomedeia", "Achernar", "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird",
                 "Zubenelgenubi", "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat"}
GEMINI_MAP = {"alloy": "Kore", "ash": "Iapetus", "coral": "Zephyr", "echo": "Puck", "fable": "Fenrir",
              "onyx": "Charon", "nova": "Aoede", "sage": "Orus", "shimmer": "Leda"}
# Short style direction so every agent sounds like a lively Harare market voice.
GEMINI_STYLE = "Say this naturally and warmly, in a lively Zimbabwean English market voice, at a brisk pace: "
DEFAULT_VOICE = "alloy"
_locks: dict[str, asyncio.Lock] = {}


def audio_dir() -> Path:
    d = Path(settings.blob_dir) / "audio"
    d.mkdir(parents=True, exist_ok=True)
    return d


def audio_hash(text: str, voice: str) -> str:
    return hashlib.sha1(f"{settings.tts_provider}:v2:{voice}{text}".encode()).hexdigest()  # provider in key: new engine = new audio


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


def _wav(pcm: bytes, rate: int = 24000) -> bytes:
    import struct
    return (b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16)
            + b"data" + struct.pack("<I", len(pcm)) + pcm)


async def _gemini_tts(text: str, voice: str) -> bytes:
    import base64
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY not set")
    name = voice if voice in GEMINI_VOICES else GEMINI_MAP.get(voice, "Kore")
    async with httpx.AsyncClient(timeout=25) as c:
        r = await c.post(f"https://generativelanguage.googleapis.com/v1beta/models/{settings.model_tts_gemini}:generateContent",
                         headers={"x-goog-api-key": settings.gemini_api_key},  # header, not ?key= (proxy-safe)
                         json={"contents": [{"parts": [{"text": text}]}],  # plain text only: a style prefix gets read aloud
                               "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {
                                   "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": name}}}}})
        r.raise_for_status()
        part = r.json()["candidates"][0]["content"]["parts"][0]["inlineData"]
        data = base64.b64decode(part["data"])
        mime = part.get("mimeType", "")
        if data[:4] == b"RIFF" or "wav" in mime:
            return data
        rate = 24000
        if "rate=" in mime:
            try:
                rate = int(mime.split("rate=")[1].split(";")[0])
            except ValueError:
                pass
        return _wav(data, rate)  # raw L16 PCM -> wav


_STYLE_PREFIX = re.compile(r"^\s*(?:\[[^\]]{0,120}\]|\([^)]{0,120}\)|(?:say|speak|read)\b[^:]{0,160}:)\s*", re.I)
_SPEAKER = re.compile(r"^\s*[A-Z][\w' ]{0,30}:\s+(?=\S)")
_MD = re.compile(r"(\*\*|__|\*|`|#+\s|^>\s?|^\s*[-•]\s+)", re.M)
_EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]")


def plain_text(text: str) -> str:
    """What TTS gets: plain words only. Strips style prefixes ("Say this warmly: …", "[cheerful]"),
    speaker labels ("Tendai: …"), markdown and emojis, so none of it is read aloud."""
    t = (text or "").strip()
    for _ in range(3):
        nt = _STYLE_PREFIX.sub("", t, count=1)
        if nt == t:
            break
        t = nt
    t = _SPEAKER.sub("", t, count=1)
    t = _MD.sub("", t)
    t = _EMOJI.sub("", t)
    t = re.sub(r"\[(.*?)\]\((?:https?://)?[^)]*\)", r"\1", t)  # [label](url) → label
    return re.sub(r"\s+", " ", t).strip().strip('"').strip()


def audio_media_type(data_head: bytes) -> str:
    return "audio/wav" if data_head[:4] == b"RIFF" else "audio/mpeg"


async def tts(text: str, voice: str, key: str | None = None) -> bytes:
    """mp3 bytes. Prefers the AGENTS team's llm.tts (fuel accounting); direct Caimex if it's missing/fails
    or if an explicit agent key ("sk-...") is given."""
    text = plain_text(text)[:4000]
    if settings.tts_provider == "gemini" and settings.gemini_api_key:
        try:
            return await _gemini_tts(text, voice)
        except Exception:  # noqa: BLE001
            log.exception("gemini tts failed; falling back to Caimex")
    voice = voice if voice in VOICES else (DEFAULT_VOICE if voice not in GEMINI_VOICES else
                                           next((k for k, v in GEMINI_MAP.items() if v == voice), DEFAULT_VOICE))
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
    """Synthesise (once) and cache under blob_dir/audio/<sha1(voice+text)>.mp3 → "/agent/audio/<hash>.mp3".
    (The file may hold WAV from Gemini TTS; the route sniffs and sets the right content type.)"""
    voice = voice if (voice in VOICES or voice in GEMINI_VOICES) else DEFAULT_VOICE
    text = plain_text(text)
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
