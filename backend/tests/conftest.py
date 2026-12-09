"""Each test session gets a fresh SQLite DB. Set env BEFORE app modules import settings."""
import os
import tempfile

_db = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ.setdefault("DATABASE_URL", f"sqlite+aiosqlite:///{_db}")
os.environ.setdefault("SEED_ON_START", "true")
os.environ.setdefault("RUN_BACKGROUND", "false")
os.environ.setdefault("TTS_PROVIDER", "caimex")  # tests mock the Caimex path; no real Gemini calls
os.environ.setdefault("WELCOME_AIT", "1000")  # test fixtures assume 1000

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture(scope="session")
def client():
    from app.main import app

    with TestClient(app) as c:  # runs lifespan: create tables + seed
        yield c


@pytest.fixture(scope="session")
def customer_token(client):
    r = client.post("/auth/login", json={"phone": "+263771000001", "pin": "1234"})
    return r.json()["token"]


@pytest.fixture(scope="session")
def auth(customer_token):
    return {"Authorization": f"Bearer {customer_token}"}


@pytest.fixture(scope="session")
def owner_auth(client):
    r = client.post("/owner/login", json={"shop_slug": "harare-tailoring", "pin": "1234"})
    return {"Authorization": f"Bearer {r.json()['token']}"}
