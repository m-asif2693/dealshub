"""The contract every source adapter implements; validation and reporting live here, once."""

from abc import ABC, abstractmethod
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any, ClassVar
from zoneinfo import ZoneInfo

from pydantic import ValidationError

from core.config import Settings
from core.http_client import PoliteHttpClient
from core.price_normalizer import PriceError
from models.flyer import FlyerRecord
from models.offer import CandidateRecord
from models.run import ClaimedRun

#: What an adapter produces: offers, and the weekly flyers they are printed in.
Record = CandidateRecord | FlyerRecord


@dataclass
class RunContext:
    claimed: ClaimedRun
    settings: Settings
    http: PoliteHttpClient
    now: datetime = field(default_factory=lambda: datetime.now(UTC))

    @property
    def local_today(self) -> date:
        """Today in the retailer's country (how printed dates are read)."""
        return self.now.astimezone(ZoneInfo(self.claimed.retailer.timezone)).date()


@dataclass
class Page:
    url: str
    data: Any


@dataclass
class Rejection:
    """A record the collector could not use; reported to the API, never sent as an offer."""

    external_id: str | None
    reasons: list[dict[str, str | None]]
    record: Any = None

    def to_api(self) -> dict[str, object]:
        body: dict[str, object] = {"reasons": self.reasons}
        if self.external_id:
            body["externalId"] = self.external_id[:200]
        if self.record is not None:
            body["record"] = self.record
        return body


def _reasons(error: Exception) -> list[dict[str, str | None]]:
    if isinstance(error, ValidationError):
        return [
            {"path": ".".join(str(part) for part in issue["loc"]) or None, "message": issue["msg"][:500]}
            for issue in error.errors()[:10]
        ]
    return [{"path": None, "message": str(error)[:500] or type(error).__name__}]


class BaseCollector(ABC):
    """An adapter reads pages from one kind of source and turns their items into offers."""

    key: ClassVar[str]
    #: The collection methods this adapter may be used for (checked by the API as well).
    methods: ClassVar[tuple[str, ...]]

    def __init__(self, context: RunContext) -> None:
        self.context = context

    @abstractmethod
    def fetch_pages(self) -> Iterator[Page]:
        """Pages of the source, read through `self.context.http` (rate limits, robots.txt)."""

    @abstractmethod
    def parse(self, page: Page) -> Iterable[Any]:
        """Raw items of one page."""

    @abstractmethod
    def normalize(self, raw: Any) -> Record:
        """One validated offer or flyer; raise ValueError (or a pydantic error) for an unusable item."""

    def external_id_of(self, raw: Any) -> str | None:
        return str(raw.get("id")) if isinstance(raw, dict) and raw.get("id") is not None else None

    def records(self) -> Iterator[Record | Rejection]:
        for page in self.fetch_pages():
            for raw in self.parse(page):
                try:
                    yield self.normalize(raw)
                except (ValidationError, ValueError, PriceError) as error:
                    yield Rejection(
                        self.external_id_of(raw), _reasons(error), raw if isinstance(raw, dict) else None
                    )
