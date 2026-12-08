"""PLATFORM: uploads/blobs + admin demo controls."""
import base64

import pytest

PNG_1PX = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)


@pytest.fixture(autouse=True, scope="module")
def _tmp_blobs(tmp_path_factory):
    """Uploads go to a temp dir, not backend/blobs."""
    from app.config import settings
    from app.storage.store import get_store

    old = settings.blob_dir
    settings.blob_dir = str(tmp_path_factory.mktemp("blobs"))
    get_store.cache_clear()
    yield
    settings.blob_dir = old
    get_store.cache_clear()


def _admin(client):
    from app.config import settings

    r = client.post("/auth/login", json={"phone": "+263770000000", "pin": settings.admin_pin})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_upload_and_fetch_png(client, auth):
    r = client.post("/uploads", headers=auth, files={"file": ("dot.png", PNG_1PX, "image/png")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["blob_id"].startswith("blob_") and body["url"].endswith(body["key"])
    g = client.get(f"/blobs/{body['key']}")
    assert g.status_code == 200
    assert g.headers["content-type"] == "image/png"
    assert g.content == PNG_1PX


def test_upload_rules(client, auth):
    assert client.post("/uploads", files={"file": ("dot.png", PNG_1PX, "image/png")}).status_code == 401
    r = client.post("/uploads", headers=auth, files={"file": ("x.html", b"<script>", "text/html")})
    assert r.status_code == 415
    big = b"\0" * (5 * 1024 * 1024 + 1)
    assert client.post("/uploads", headers=auth, files={"file": ("a.mp3", big, "audio/mpeg")}).status_code == 413


def test_blob_path_traversal_and_missing(client):
    assert client.get("/blobs/../app/config.py").status_code == 404
    assert client.get("/blobs/uploads/%2e%2e/%2e%2e/.env").status_code == 404
    assert client.get("/blobs/uploads/nope.png").status_code == 404


def test_admin_requires_admin(client, auth):
    assert client.post("/admin/demo/reset").status_code == 401
    assert client.post("/admin/demo/reset", headers=auth).status_code == 403
    assert client.get("/admin/metrics", headers=auth).status_code == 403
    assert client.post("/admin/demo/chaos", headers=auth, json={"spec": "x:500"}).status_code == 403


def test_admin_reset_metrics_chaos(client, auth):
    admin = _admin(client)
    r = client.post("/admin/demo/reset", headers=admin)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] and body["customers_regranted"] >= 1
    m = client.get("/admin/metrics", headers=admin).json()
    assert m["counts"]["ledger_entries"] == body["customers_regranted"]  # one welcome grant per customer
    assert isinstance(m["caimex_audit"], list)
    c = client.post("/admin/demo/chaos", headers=admin, json={"spec": "provisioning.purchase:402"})
    assert c.status_code == 200 and c.json()["ok"]
    assert "provisioning.purchase" in str(c.json()["armed"])
    off = client.post("/admin/demo/chaos", headers=admin, json={"spec": ""}).json()
    assert off["cleared"] and off["armed"] == {}
    from app.services.caimex import base

    assert not base.armed_chaos()
    assert client.post("/admin/demo/chaos", headers=admin, json={"spec": "nonsense"}).status_code == 400


async def test_reset_leaves_clean_ledger():
    from sqlalchemy import select

    from app.db.models import User
    from app.money.ledger import acct, balance, ledger_tx, verify
    from app.config import settings
    from app.db.session import engine

    await engine.dispose(close=False)  # pooled asyncpg conns belong to the TestClient loop (matters on Postgres)
    async with ledger_tx() as s:
        v = await verify(s)
        uid = (await s.execute(select(User.id).where(User.phone == "+263771000001"))).scalar_one()
        bal = await balance(s, acct.wallet(uid))
    assert v["ok"] and v["zero_sum"]
    assert bal == settings.welcome_ait
