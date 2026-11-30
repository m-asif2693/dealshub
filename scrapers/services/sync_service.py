"""Runs one claimed collection: read the source, validate, deduplicate, send in batches, report."""

import time
from collections.abc import Callable
from dataclasses import dataclass

from core.base_scraper import Record, Rejection, RunContext
from core.config import Settings
from core.duplicate_detector import DuplicateDetector
from core.http_client import PoliteClientOptions, PoliteHttpClient
from core.scraper_manager import adapter_keys, create_collector
from models.run import ClaimedRun
from services.api_client import CollectorApi, RunStopped
from services.logging_service import get_logger

logger = get_logger(__name__)

HEARTBEAT_EVERY_SECONDS = 60.0


@dataclass
class RunSummary:
    run_id: str
    outcome: str  # succeeded | failed | stopped
    fetched: int = 0
    sent: int = 0
    rejected: int = 0
    duplicates: int = 0
    error: str | None = None


HttpFactory = Callable[[ClaimedRun, Settings], PoliteHttpClient]


def polite_client(claimed: ClaimedRun, settings: Settings) -> PoliteHttpClient:
    """The source's own rate limit, never above this collector's default."""
    return PoliteHttpClient(
        PoliteClientOptions(
            requests_per_minute=min(claimed.source.requests_per_minute, settings.default_requests_per_minute),
            obey_robots_txt=claimed.source.obey_robots_txt,
            user_agent=settings.user_agent,
            timeout_seconds=settings.request_timeout_seconds,
            max_response_bytes=settings.max_response_bytes,
            allow_private_network=settings.allow_private_network,
        )
    )


def run_claimed(
    claimed: ClaimedRun,
    api: CollectorApi,
    settings: Settings,
    http_factory: HttpFactory = polite_client,
    clock: Callable[[], float] = time.monotonic,
) -> RunSummary:
    run_id = claimed.run.id
    summary = RunSummary(run_id=run_id, outcome="succeeded")
    rejections: list[dict[str, object]] = []
    detector = DuplicateDetector()
    # Order is kept: a flyer is always sent before (or with) the offers printed in it.
    batch: list[Record] = []
    batch_index = 0
    last_contact = clock()

    def flush() -> None:
        nonlocal batch, batch_index, last_contact
        if not batch:
            return
        api.send_records(run_id, batch, batch_index)
        summary.sent += len(batch)
        batch_index += 1
        batch = []
        last_contact = clock()

    log = {"run": run_id, "source": claimed.source.name, "adapter": claimed.source.adapter_key}
    logger.info("Collection started", extra={"context": log})
    http = http_factory(claimed, settings)
    try:
        collector = create_collector(RunContext(claimed=claimed, settings=settings, http=http))
        for item in collector.records():
            summary.fetched += 1
            if isinstance(item, Rejection):
                rejections.append(item.to_api())
                continue
            if not detector.is_new(item):
                continue
            batch.append(item)
            if len(batch) >= settings.batch_size:
                flush()
            elif clock() - last_contact > HEARTBEAT_EVERY_SECONDS:
                api.heartbeat(run_id)
                last_contact = clock()
        flush()
        summary.rejected = len(rejections)
        summary.duplicates = detector.duplicates
        api.complete(run_id, "succeeded", summary.fetched, rejections)
    except RunStopped as stopped:
        summary.outcome, summary.error = "stopped", str(stopped)
        logger.warning("Collection stopped by the API", extra={"context": {**log, "reason": str(stopped)}})
    except Exception as error:  # noqa: BLE001 - every failure is reported on the run
        summary.outcome, summary.error = "failed", f"{type(error).__name__}: {error}"
        summary.rejected = len(rejections)
        logger.exception("Collection failed", extra={"context": log})
        try:
            api.complete(run_id, "failed", summary.fetched, rejections, summary.error)
        except RunStopped:
            pass
        except Exception:  # noqa: BLE001 - the API sweep marks the run failed later
            logger.exception("Could not report the failure", extra={"context": log})
    finally:
        http.close()
    logger.info("Collection finished", extra={"context": {**log, **summary.__dict__}})
    return summary


def process_next(
    api: CollectorApi, settings: Settings, http_factory: HttpFactory = polite_client
) -> RunSummary | None:
    """Claims and runs the oldest queued run this collector can handle; None when there is none."""
    claimed = api.claim(settings.collector_id, adapter_keys())
    if claimed is None:
        return None
    return run_claimed(claimed, api, settings, http_factory)
