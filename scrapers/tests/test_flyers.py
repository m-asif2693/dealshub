"""Weekly flyers in the DealsHub feed format: read, validated and sent before their offers."""

from datetime import UTC, date, datetime

import httpx
import pytest
from pydantic import ValidationError

from core.base_scraper import Rejection, RunContext
from core.duplicate_detector import DuplicateDetector
from core.scraper_manager import create_collector
from models.flyer import FlyerRecord
from models.offer import CandidateRecord
from services.api_client import CollectorApi
from services.sync_service import run_claimed
from tests.test_feed_and_sync import FEED, SETTINGS, FakeApi, claimed, http_factory, offer

NOW = datetime(2026, 11, 26, 15, tzinfo=UTC)


def flyer(flyer_id: str, **overrides: object) -> dict[str, object]:
    data: dict[str, object] = {
        "id": flyer_id,
        "title": "Weekly flyer",
        "url": "https://www.example.com/flyer/w48",
        "validFrom": "2026-11-20",
        "validTo": "Nov 26, 2026",
        "scope": "region",
        "region": "CA-ON",
    }
    data.update(overrides)
    return data


PAGES = {
    FEED: {
        "format": "dealshub-feed/1",
        "offers": [offer("a", flyer="w48", flyerPage=2), offer("b")],
        "flyers": [
            flyer("w48", document="https://www.example.com/flyer/w48.pdf"),
            flyer("bad", validTo=None),
        ],
        "next": "?page=2",
    },
    f"{FEED}?page=2": {
        "format": "dealshub-feed/1",
        # The same flyer listed again on a later page is not sent twice.
        "flyers": [flyer("w48", document="https://www.example.com/flyer/w48.pdf")],
        "offers": [offer("c", flyer="w48")],
        "next": None,
    },
}


def records() -> list[object]:
    http = http_factory(PAGES)(claimed(), SETTINGS)
    context = RunContext(claimed=claimed(), settings=SETTINGS, http=http, now=NOW)
    return list(create_collector(context).records())


def test_reads_flyers_before_the_offers_of_each_page() -> None:
    items = records()
    kinds = [
        ("flyer" if isinstance(item, FlyerRecord) else "offer" if isinstance(item, CandidateRecord) else "x")
        + ":"
        + str(getattr(item, "external_id", None))
        for item in items
    ]
    assert kinds == ["flyer:w48", "x:bad", "offer:a", "offer:b", "flyer:w48", "offer:c"]
    first = items[0]
    assert isinstance(first, FlyerRecord)
    assert first.to_api() == {
        "kind": "flyer",
        "externalId": "w48",
        "title": "Weekly flyer",
        "url": "https://www.example.com/flyer/w48",
        "documentUrl": "https://www.example.com/flyer/w48.pdf",
        "startDate": "2026-11-20",
        "expiryDate": "2026-11-26",
        "scope": "region",
        "regionCode": "CA-ON",
        "observedAt": "2026-11-26T15:00:00Z",
    }
    rejected = items[1]
    assert isinstance(rejected, Rejection) and "dates printed" in str(rejected.reasons[0]["message"])
    linked = items[2]
    assert isinstance(linked, CandidateRecord)
    assert (linked.to_api()["flyerId"], linked.to_api()["flyerPage"]) == ("w48", 2)


def test_validates_flyers_like_the_api() -> None:
    base = {
        "externalId": "w48",
        "title": "Weekly flyer",
        "url": "https://www.example.com/flyer",
        "startDate": date(2026, 11, 20),
        "expiryDate": date(2026, 11, 26),
        "scope": "city",
        "cityCode": "CA-ON-TORONTO",
        "observedAt": NOW,
    }
    assert FlyerRecord.model_validate(base).kind == "flyer"
    for overrides, message in [
        ({"expiryDate": date(2026, 11, 19)}, "ends before it starts"),
        ({"expiryDate": date(2027, 1, 30)}, "at most 45 days"),
        ({"scope": "store"}, "externalStoreId"),
        ({"url": "ftp://example.com/flyer"}, "URL scheme"),
        ({"title": "W"}, "at least 3 characters"),
    ]:
        with pytest.raises(ValidationError, match=message):
            FlyerRecord.model_validate({**base, **overrides})
    with pytest.raises(ValidationError, match="flyer page needs the flyer id"):
        CandidateRecord.model_validate(
            {
                "externalId": "a",
                "product": {"name": "Milk"},
                "scope": "city",
                "cityCode": "CA-ON-TORONTO",
                "salePrice": "3.99",
                "currencyCode": "CAD",
                "url": "https://www.example.com/a",
                "flyerPage": 2,
                "observedAt": NOW,
            }
        )


def test_offers_and_flyers_have_separate_ids_in_the_duplicate_filter() -> None:
    items = [item for item in records() if isinstance(item, CandidateRecord | FlyerRecord)]
    detector = DuplicateDetector()
    flyer_a = FlyerRecord.model_validate({**items[0].to_api(), "externalId": "a"})
    sent = [item for item in [*items, flyer_a] if detector.is_new(item)]
    # The repeated flyer w48 is dropped; a flyer sharing an offer's id is not.
    assert [(type(item).__name__, item.external_id) for item in sent] == [
        ("FlyerRecord", "w48"),
        ("CandidateRecord", "a"),
        ("CandidateRecord", "b"),
        ("CandidateRecord", "c"),
        ("FlyerRecord", "a"),
    ]
    assert detector.duplicates == 1


def test_sends_each_flyer_in_an_earlier_or_the_same_batch_as_its_offers() -> None:
    fake = FakeApi()
    api = CollectorApi(SETTINGS, transport=httpx.MockTransport(fake.handler), sleep=lambda _: None)
    summary = run_claimed(claimed(), api, SETTINGS, http_factory(PAGES))
    assert summary.outcome == "succeeded"
    assert (summary.fetched, summary.sent, summary.rejected, summary.duplicates) == (6, 4, 1, 1)
    sent = [record for call in fake.calls if call[0].endswith("/records") for record in call[1]["records"]]
    assert [(record.get("kind", "offer"), record["externalId"]) for record in sent] == [
        ("flyer", "w48"),
        ("offer", "a"),
        ("offer", "b"),
        ("offer", "c"),
    ]
    complete = fake.calls[-1][1]
    assert complete["rejected"][0]["externalId"] == "bad"
