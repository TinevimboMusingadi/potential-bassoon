"""Settings (contracts/env.md). Read from env vars and backend/.env. Never log secret values."""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    version: str = "0.1.0"
    env: str = "dev"  # dev | prod

    # Caimex (the sponsor). Model calls.
    caimex_api_key: str = ""
    caimex_base_url: str = "https://api.caimex.ai/v1"
    caimex_origin: str = "https://api.caimex.ai"  # management APIs live under /api/v1 here
    # Management keys (PLAN-INFRA §3.4): A = key management, B = provisioning, C = payments
    caimex_mgmt_key: str = ""  # B (legacy name, provisioning)
    caimex_keys_mgmt_key: str = ""  # A
    caimex_payments_key: str = ""  # C

    # Gemini direct: Live voice only. Send the key in the x-goog-api-key header (the proxy strips ?key=).
    gemini_api_key: str = ""
    model_live: str = "gemini-3.8-live"
    voice_live_provider: str = "gemini"  # gemini | caimex

    model_agent: str = "glm-5.3-flash"
    model_fallbacks: str = "deepseek-v4-flash"
    model_tts: str = "gpt-4o-mini-tts"
    tts_provider: str = "gemini"  # gemini | caimex  (negotiation + agent voices; Caimex is the fallback)
    model_tts_gemini: str = "gemini-3.8-flash-tts"
    model_stt: str = "gpt-4o-mini-transcribe"
    model_embed: str = "text-embedding-3-small"

    # Modes (mock until the humans provide management keys)
    agent_keys_mode: str = "mock"  # mock | live
    exchange_mode: str = "mock"  # mock | live
    payments_provider: str = "mock"  # mock | caimex | paynow
    mock_fail: str = ""  # e.g. "provisioning.purchase:402" (chaos knob for rehearsals)

    # Money
    ait_usd: float = 0.01
    exchange_spread: float = 0.05
    commission_rate: float = 0.03
    welcome_ait: int = 2000
    promo_budget_ait: int = 200_000
    treasury_low_watermark_usd: float = 5.0
    key_encryption_secret: str = ""
    # Money Rail knobs (RAIL team, additive)
    exit_daily_count: int = 2  # exits per user per day
    exit_daily_usd: float = 20.0  # USD per user per day
    exit_global_daily_usd: float = 200.0  # USD per day across everyone
    exchange_quote_ttl_s: int = 600
    mock_topup_delay_s: float = 3.0  # mock EcoCash: pending -> completed after this
    fuel_default_budget_usd: str = "2.00"
    fuel_live_probe: bool = True  # GET /v1/key on the shared key for the real gauge in mock-keys mode

    # Infra
    database_url: str = f"sqlite+aiosqlite:///{BACKEND_DIR / 'local.db'}"
    jwt_secret: str = "dev-only-change-me-please-32-bytes-min!!"
    cors_origins: str = "http://localhost:3000"
    blob_backend: str = "local"  # local | s3
    blob_dir: str = str(BACKEND_DIR / "blobs")
    public_api_url: str = "http://localhost:8000"
    public_web_url: str = ""  # frontend origin; /console loads shop images from it
    data_dir: str = str(REPO_DIR / "data" / "shops")
    seed_on_start: bool = True
    run_background: bool = True  # outbox worker, auto-refund; tests turn this off
    admin_pin: str = "0000"

    @property
    def fallback_models(self) -> list[str]:
        return [m.strip() for m in self.model_fallbacks.split(",") if m.strip()]

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def async_database_url(self) -> str:
        url = self.database_url
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://"):]
        if url.startswith("postgresql://"):
            url = "postgresql+asyncpg://" + url[len("postgresql://"):]
        if url.startswith("postgresql+asyncpg://") and "?" in url:
            # asyncpg rejects libpq-only params: sslmode → ssl, drop the rest (channel_binding, ...)
            from urllib.parse import parse_qsl, urlencode

            base, _, query = url.partition("?")
            params = []
            for k, v in parse_qsl(query, keep_blank_values=True):
                if k == "sslmode":
                    params.append(("ssl", v))
                elif k in ("ssl", "server_settings", "timeout", "command_timeout", "prepared_statement_cache_size"):
                    params.append((k, v))
            url = base + ("?" + urlencode(params) if params else "")
        if url.startswith("sqlite:///"):
            url = "sqlite+aiosqlite:///" + url[len("sqlite:///"):]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
