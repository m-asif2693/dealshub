"""The collector process: asks the API for queued runs and performs them.

Usage:
    python -m services.agent            # keep running (container / service)
    python -m services.agent --once     # one run if one is waiting, then exit (cron, tests)

Collections are queued by the API (schedules and "Collect now" in the admin); this process
never decides on its own what or when to collect.
"""

import argparse
import signal
import sys
import threading

from core.config import get_settings
from services.api_client import CollectorApi
from services.logging_service import configure_logging, get_logger
from services.sync_service import process_next

logger = get_logger(__name__)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="DealsHub collector")
    parser.add_argument("--once", action="store_true", help="process at most one queued run, then exit")
    args = parser.parse_args(argv)

    settings = get_settings()
    configure_logging(settings.log_level)
    if settings.scraper_api_token is None:
        logger.error("SCRAPER_API_TOKEN is not set: nothing can be collected")
        return 2

    stop = threading.Event()
    if threading.current_thread() is threading.main_thread():
        for signum in (signal.SIGTERM, signal.SIGINT):
            signal.signal(signum, lambda *_: stop.set())

    api = CollectorApi(settings)
    logger.info(
        "Collector started", extra={"context": {"collector": settings.collector_id, "once": args.once}}
    )
    try:
        while not stop.is_set():
            try:
                summary = process_next(api, settings)
            except Exception:  # noqa: BLE001 - keep serving; the next poll retries
                logger.exception("Could not get work from the API")
                summary = None
            if args.once:
                return 0 if summary is None or summary.outcome != "failed" else 1
            if summary is None:
                stop.wait(settings.poll_interval_seconds)
    finally:
        api.close()
    logger.info("Collector stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
