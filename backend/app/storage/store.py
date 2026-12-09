"""BlobStore interface + backends. Keys are relative paths like "uploads/u_123/abc.png"."""
from __future__ import annotations

import asyncio
import re
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from app.config import settings

_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._\-/]{0,199}$")


def valid_key(key: str) -> bool:
    return bool(_KEY.match(key)) and ".." not in key.split("/") and "//" not in key


def public_url(key: str) -> str:
    return f"{settings.public_api_url.rstrip('/')}/blobs/{key}"


class BlobStore(Protocol):
    async def put(self, key: str, data: bytes, content_type: str) -> str: ...  # returns the public URL
    async def get(self, key: str) -> bytes | None: ...
    async def delete(self, key: str) -> None: ...
    def local_path(self, key: str) -> Path | None: ...  # for streaming; None if not on local disk


class LocalDiskStore:
    def __init__(self, root: str | Path):
        self.root = Path(root).resolve()

    def local_path(self, key: str) -> Path | None:
        if not valid_key(key):
            return None
        p = (self.root / key).resolve()
        return p if p.is_relative_to(self.root) else None

    async def put(self, key: str, data: bytes, content_type: str) -> str:
        p = self.local_path(key)
        if p is None:
            raise ValueError(f"bad blob key {key!r}")

        def _write() -> None:
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp = p.with_suffix(p.suffix + ".part")
            tmp.write_bytes(data)
            tmp.replace(p)

        await asyncio.to_thread(_write)
        return public_url(key)

    async def get(self, key: str) -> bytes | None:
        p = self.local_path(key)
        if p is None or not p.is_file():
            return None
        return await asyncio.to_thread(p.read_bytes)

    async def delete(self, key: str) -> None:
        p = self.local_path(key)
        if p is not None and p.is_file():
            await asyncio.to_thread(p.unlink)


class S3Store:
    """S3-compatible storage (R2 / B2 / S3). TODO: not implemented — boto3 isn't a dependency and the
    Render persistent disk covers the demo. Implement with SigV4 over httpx if we ever scale past one instance."""

    def __init__(self, *_, **__):
        raise NotImplementedError("BLOB_BACKEND=s3 is not implemented yet; use BLOB_BACKEND=local")

    async def put(self, key: str, data: bytes, content_type: str) -> str:  # pragma: no cover
        raise NotImplementedError

    async def get(self, key: str) -> bytes | None:  # pragma: no cover
        raise NotImplementedError

    async def delete(self, key: str) -> None:  # pragma: no cover
        raise NotImplementedError

    def local_path(self, key: str) -> Path | None:  # pragma: no cover
        return None


@lru_cache
def get_store() -> BlobStore:
    if settings.blob_backend == "s3":
        return S3Store()
    return LocalDiskStore(settings.blob_dir)
