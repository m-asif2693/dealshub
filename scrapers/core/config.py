"""Validated runtime configuration for the data-collection workers."""

import socket
from functools import lru_cache
from typing import Literal

from pydantic import AnyHttpUrl, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Read from environment variables (or a local `.env`); invalid values fail fast."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    backend_api_url: AnyHttpUrl = Field(default=AnyHttpUrl("http://localhost:4000"))
    # Service credential for the API's collection endpoints (COLLECTOR_API_TOKEN on the API side).
    scraper_api_token: SecretStr | None = None
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    # Identifies our traffic honestly to source websites; set a contact URL in production.
    user_agent: str = Field(
        default="DealsHubBot/0.1 (+https://dealshub.example/bot)", min_length=3, max_length=200
    )
    request_timeout_seconds: float = Field(default=20.0, gt=0, le=120)
    # Conservative default; each source's settings can only lower it (never raise it).
    default_requests_per_minute: int = Field(default=6, ge=1, le=600)
    # Name of this collector in run history (defaults to the host name).
    collector_id: str = Field(
        default_factory=lambda: socket.gethostname()[:100] or "collector", min_length=1, max_length=120
    )
    # How often an idle collector asks the API for work.
    poll_interval_seconds: float = Field(default=30.0, ge=1, le=3600)
    # Records per batch sent to the API (the API accepts at most 200).
    batch_size: int = Field(default=100, ge=1, le=200)
    # Feeds and sites are read page by page; never more than this in one run.
    max_pages_per_run: int = Field(default=200, ge=1, le=10_000)
    # Largest response accepted from a source (bytes).
    max_response_bytes: int = Field(default=10_000_000, ge=10_000, le=100_000_000)
    # Private, loopback and link-local addresses are refused unless this is set (local tests only):
    # a source address can never be used to reach internal services.
    allow_private_network: bool = False

    @property
    def backend_base_url(self) -> str:
        return str(self.backend_api_url).rstrip("/")


@lru_cache
def get_settings() -> Settings:
    return Settings()
