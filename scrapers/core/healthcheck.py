"""Checks configuration and that the DealsHub API is reachable.

Usage:  python -m core.healthcheck      (exit code 0 = healthy)
"""

import sys

import httpx

from core.config import Settings, get_settings
from services.logging_service import configure_logging, get_logger

logger = get_logger(__name__)


def check_backend(settings: Settings, client: httpx.Client | None = None) -> bool:
    """Returns True when GET /health/live answers with status "ok"."""
    url = f"{settings.backend_base_url}/health/live"
    owns_client = client is None
    http = client or httpx.Client(
        timeout=settings.request_timeout_seconds,
        headers={"User-Agent": settings.user_agent},
    )
    try:
        response = http.get(url)
        healthy = response.status_code == 200 and response.json().get("data", {}).get("status") == "ok"
        if not healthy:
            logger.warning("API health check failed", extra={"context": {"status": response.status_code}})
        return healthy
    except (httpx.HTTPError, ValueError) as error:
        logger.warning("API is unreachable", extra={"context": {"url": url, "error": str(error)}})
        return False
    finally:
        if owns_client:
            http.close()


def main() -> int:
    settings = get_settings()
    configure_logging(settings.log_level)
    healthy = check_backend(settings)
    logger.info("Scraper health check finished", extra={"context": {"api_healthy": healthy}})
    return 0 if healthy else 1


if __name__ == "__main__":
    sys.exit(main())
