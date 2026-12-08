"""Blob storage (PLAN-INFRA §8). Owned by PLATFORM.

    from app.storage import get_store
    url = await get_store().put("audio/moves/abc.mp3", data, "audio/mpeg")   # → public URL
    data = await get_store().get("audio/moves/abc.mp3")                      # → bytes | None

Local disk (settings.blob_dir; on Render a persistent disk at /var/data/blobs) is the default.
Every stored key is served by GET /blobs/{key}.
"""
from app.storage.store import BlobStore, LocalDiskStore, S3Store, get_store, public_url

__all__ = ["BlobStore", "LocalDiskStore", "S3Store", "get_store", "public_url"]
