"""POST /uploads (signed-in, multipart, ≤5 MB, images/audio) and GET /blobs/{key} (public, by unguessable key)."""
from __future__ import annotations

import mimetypes
import uuid

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_user
from app.db.models import Blob, User
from app.db.session import get_db
from app.errors import api_error
from app.storage.store import get_store, valid_key

router = APIRouter(tags=["storage"])

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
ALLOWED = {
    "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif",
    "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/webm": "webm",
    "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/aac": "aac", "audio/x-m4a": "m4a",
}
CACHE = "public, max-age=31536000, immutable"  # keys are unique, never overwritten


@router.post("/uploads")
async def upload(file: UploadFile = File(...), user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    ctype = (file.content_type or "").split(";")[0].strip().lower()
    if ctype not in ALLOWED:
        raise api_error(415, "unsupported_type", "Only images and audio can be uploaded")
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise api_error(413, "too_large", "Files must be 5 MB or smaller")
    if not data:
        raise api_error(400, "empty", "The file is empty")
    key = f"uploads/{user.id}/{uuid.uuid4().hex}.{ALLOWED[ctype]}"
    url = await get_store().put(key, data, ctype)
    blob = Blob(key=key, content_type=ctype, size=len(data), owner_user_id=user.id)
    db.add(blob)
    await db.commit()
    return {"blob_id": blob.id, "key": key, "url": url, "content_type": ctype, "size": len(data)}


@router.get("/blobs/{key:path}")
async def get_blob(key: str, db: AsyncSession = Depends(get_db)):
    if not valid_key(key):
        raise api_error(404, "not_found", "No such blob")
    row = (await db.execute(select(Blob).where(Blob.key == key))).scalar_one_or_none()
    ctype = row.content_type if row else (mimetypes.guess_type(key)[0] or "application/octet-stream")
    store = get_store()
    path = store.local_path(key)
    if path is not None:
        if not path.is_file():
            raise api_error(404, "not_found", "No such blob")
        return FileResponse(path, media_type=ctype, headers={"Cache-Control": CACHE})
    data = await store.get(key)
    if data is None:
        raise api_error(404, "not_found", "No such blob")
    return Response(data, media_type=ctype, headers={"Cache-Control": CACHE})
