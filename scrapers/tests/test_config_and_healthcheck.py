import json
import logging

import httpx
import pytest
from pydantic import ValidationError

from core.config import Settings
from core.healthcheck import check_backend
from services.logging_service import JsonFormatter


def make_settings(**overrides: object) -> Settings:
    return Settings(_env_file=None, **overrides)  # type: ignore[call-arg]


def test_defaults_are_safe() -> None:
    settings = make_settings()
    assert settings.backend_base_url == "http://localhost:4000"
    assert settings.scraper_api_token is None
    assert settings.default_requests_per_minute == 6


def test_reads_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BACKEND_API_URL", "http://backend:4000/")
    monkeypatch.setenv("SCRAPER_API_TOKEN", "secret-token")
    settings = make_settings()
    assert settings.backend_base_url == "http://backend:4000"
    # Secrets are never printed by accident.
    assert "secret-token" not in repr(settings)


@pytest.mark.parametrize(
    "overrides",
    [
        {"backend_api_url": "not a url"},
        {"log_level": "VERBOSE"},
        {"request_timeout_seconds": 0},
        {"default_requests_per_minute": 0},
    ],
)
def test_rejects_invalid_configuration(overrides: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        make_settings(**overrides)


def client_returning(status: int, body: object) -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/health/live"
        return httpx.Response(status, json=body)

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_healthy_api() -> None:
    client = client_returning(200, {"success": True, "data": {"status": "ok"}})
    assert check_backend(make_settings(), client) is True


def test_unhealthy_api() -> None:
    client = client_returning(503, {"success": False, "error": {"code": "SERVICE_UNAVAILABLE"}})
    assert check_backend(make_settings(), client) is False


def test_unreachable_api() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    assert check_backend(make_settings(), client) is False


def test_logs_are_structured_json() -> None:
    record = logging.LogRecord("test", logging.INFO, __file__, 1, "hello", None, None)
    record.context = {"source": "example"}
    payload = json.loads(JsonFormatter().format(record))
    assert payload["msg"] == "hello"
    assert payload["level"] == "info"
    assert payload["service"] == "dealshub-scrapers"
    assert payload["source"] == "example"
