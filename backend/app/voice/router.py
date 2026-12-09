"""Voice endpoints (owner: VOICE team). See backend/NOTES-VOICE.md for the frontend recipe."""
from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from app.auth import current_user
from app.db.models import User
from app.errors import api_error
from app.voice import live, tts

log = logging.getLogger("voice")
router = APIRouter(tags=["voice"])


class LiveTokenIn(BaseModel):
    conversation_id: str | None = None
    page: str | None = None
    voice: str | None = None


@router.post("/agent/live-token")
async def live_token(body: LiveTokenIn | None = None, user: User = Depends(current_user)):
    body = body or LiveTokenIn()
    return await live.live_token(user, body.conversation_id, body.page, body.voice)


class LiveToolIn(BaseModel):
    conversation_id: str
    call_id: str = ""
    name: str
    args: dict[str, Any] = Field(default_factory=dict)


@router.post("/agent/live/tool")
async def live_tool(body: LiveToolIn, user: User = Depends(current_user)):
    return await live.live_tool(user, body.conversation_id, body.call_id, body.name, body.args)


class LiveTranscriptIn(BaseModel):
    conversation_id: str
    role: str  # user | agent
    text: str = ""
    final: bool = True
    device: str = "phone"


@router.post("/agent/live/transcript")
async def live_transcript(body: LiveTranscriptIn, user: User = Depends(current_user)):
    return await live.live_transcript(user, body.conversation_id, body.role, body.text, body.final, body.device)


class TtsIn(BaseModel):
    text: str
    voice_id: str | None = None


@router.post("/agent/tts")
async def agent_tts(body: TtsIn, user: User = Depends(current_user)):
    if not body.text.strip():
        raise api_error(422, "empty_text", "Nothing to say")
    try:
        url = await tts.synthesize_to_url(body.text, body.voice_id or tts.DEFAULT_VOICE)
    except Exception as e:  # noqa: BLE001
        log.warning("tts failed: %s", type(e).__name__)
        raise api_error(502, "tts_failed", "Speech synthesis failed") from e
    path = tts.audio_path(url.rsplit("/", 1)[-1].removesuffix(".mp3"))
    data = path.read_bytes()
    return Response(data, media_type=tts.audio_media_type(data[:4]), headers={"X-Audio-Url": url, "Cache-Control": "private, max-age=86400"})


@router.get("/agent/audio/{name}")
async def agent_audio(name: str):
    path = tts.audio_path(name.removesuffix(".mp3")) if name.endswith(".mp3") else None
    if path is None or not path.exists():
        raise api_error(404, "not_found", "No such audio")
    with open(path, "rb") as f:
        mt = tts.audio_media_type(f.read(4))
    return FileResponse(path, media_type=mt, headers={"Cache-Control": "public, max-age=31536000, immutable"})


@router.post("/agent/stt")
async def agent_stt(file: UploadFile = File(...), language: str | None = Form(default=None), user: User = Depends(current_user)):
    data = await file.read()
    if not data:
        raise api_error(422, "empty_audio", "No audio received")
    if len(data) > 25 * 1024 * 1024:
        raise api_error(413, "too_large", "Audio too large")
    try:
        text = await tts.stt(data, file.filename or "audio.webm", file.content_type, language)
    except Exception as e:  # noqa: BLE001
        log.warning("stt failed: %s", type(e).__name__)
        raise api_error(502, "stt_failed", "Transcription failed") from e
    return {"text": text}
