"""The collector side of the API's collection protocol (backend/src/modules/collection)."""

import hashlib
import json
import time
from collections.abc import Callable, Sequence
from typing import Any

import httpx

from core.config import Settings
from models.flyer import FlyerRecord
from models.offer import CandidateRecord
from models.run import ClaimedRun
from services.logging_service import get_logger

logger = get_logger(__name__)


class RunStopped(Exception):
    """The API says this run is no longer active (source disabled, permission revoked, cancelled)."""


class ApiError(Exception):
    def __init__(self, status: int, body: Any) -> None:
        super().__init__(f"API answered HTTP {status}: {body}")
        self.status = status
        self.body = body


def batch_key(run_id: str, batch_index: int, records: Sequence[CandidateRecord | FlyerRecord]) -> str:
    """Stable for the same batch, so a resent batch is recognised by the API (Idempotency-Key)."""
    content = json.dumps([record.to_api() for record in records], sort_keys=True, default=str)
    digest = hashlib.sha256(content.encode("utf-8")).hexdigest()[:24]
    return f"{run_id}-{batch_index:05d}-{digest}"


class CollectorApi:
    def __init__(
        self,
        settings: Settings,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        max_retries: int = 3,
    ) -> None:
        if settings.scraper_api_token is None:
            raise ValueError("SCRAPER_API_TOKEN is not set: the collector cannot talk to the API")
        self._sleep = sleep
        self._max_retries = max_retries
        self._client = httpx.Client(
            base_url=f"{settings.backend_base_url}/api/v1/scraping",
            transport=transport,
            timeout=settings.request_timeout_seconds + 40,
            headers={
                "Authorization": f"Bearer {settings.scraper_api_token.get_secret_value()}",
                "User-Agent": settings.user_agent,
                "Accept": "application/json",
            },
        )

    def close(self) -> None:
        self._client.close()

    def claim(self, collector_id: str, adapters: list[str]) -> ClaimedRun | None:
        response = self._post("/runs/claim", {"collectorId": collector_id, "adapters": adapters})
        if response.status_code == 204:
            return None
        return ClaimedRun.model_validate(response.json()["data"])

    def heartbeat(self, run_id: str) -> None:
        self._post(f"/runs/{run_id}/heartbeat", {})

    def send_records(
        self, run_id: str, records: Sequence[CandidateRecord | FlyerRecord], batch_index: int
    ) -> dict[str, Any]:
        body = {"records": [record.to_api() for record in records]}
        response = self._post(
            f"/runs/{run_id}/records",
            body,
            headers={"Idempotency-Key": batch_key(run_id, batch_index, records)},
        )
        return response.json()["data"]

    def complete(
        self,
        run_id: str,
        outcome: str,
        fetched: int,
        rejected: list[dict[str, object]],
        error_message: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, object] = {"outcome": outcome, "fetched": fetched, "rejected": rejected[:500]}
        if error_message:
            body["errorMessage"] = error_message[:1000]
        return self._post(f"/runs/{run_id}/complete", body).json()["data"]

    def _post(
        self, path: str, body: dict[str, object], headers: dict[str, str] | None = None
    ) -> httpx.Response:
        last: Exception | None = None
        for attempt in range(self._max_retries + 1):
            try:
                response = self._client.post(path, json=body, headers=headers)
            except (httpx.TimeoutException, httpx.TransportError) as error:
                last = error
            else:
                if response.status_code < 400:
                    return response
                payload = self._json(response)
                if (
                    response.status_code == 409
                    and payload.get("error", {}).get("context", {}).get("reason") == "run_not_active"
                ):
                    raise RunStopped(payload["error"].get("message", "The run is no longer active"))
                if response.status_code < 500 and response.status_code != 429:
                    raise ApiError(response.status_code, payload)
                last = ApiError(response.status_code, payload)
            if attempt < self._max_retries:
                delay = min(2.0 * (2**attempt), 60.0)
                logger.warning(
                    "API call failed; retrying",
                    extra={"context": {"path": path, "error": str(last), "wait": delay}},
                )
                self._sleep(delay)
        raise last if last is not None else ApiError(0, "no response")

    @staticmethod
    def _json(response: httpx.Response) -> dict[str, Any]:
        try:
            data = response.json()
        except ValueError:
            return {}
        return data if isinstance(data, dict) else {}
