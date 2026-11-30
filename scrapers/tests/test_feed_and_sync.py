import json
from datetime import UTC, datetime

import httpx
import pytest

from core.base_scraper import Rejection, RunContext
from core.config import Settings
from core.http_client import PoliteClientOptions, PoliteHttpClient
from core.scraper_manager import adapter_keys, create_collector
from models.offer import CandidateRecord
from models.run import ClaimedRun
from services import agent
from services.api_client import CollectorApi
from services.sync_service import process_next, run_claimed

FEED = "https://feeds.example.com/offers.json"
SETTINGS = Settings(scraper_api_token="t" * 40, batch_size=2, backend_api_url="http://api.example.test")


def claimed(endpoint: str = FEED) -> ClaimedRun:
    return ClaimedRun.model_validate(
        {
            "run": {"id": "run-1", "trigger": "manual"},
            "source": {
                "id": "src-1",
                "name": "Weekly feed",
                "adapterKey": "dealshub_feed_v1",
                "collectionMethod": "authorized_feed",
                "endpointUrl": endpoint,
                "requestsPerMinute": 600,
                "obeyRobotsTxt": False,
            },
            "retailer": {
                "id": "r-1",
                "name": "Feed Grocer",
                "countryCode": "CA",
                "currencyCode": "CAD",
                "timezone": "America/Toronto",
            },
        }
    )


def offer(offer_id: str, **overrides: object) -> dict[str, object]:
    data: dict[str, object] = {
        "id": offer_id,
        "product": {"id": f"sku-{offer_id}", "name": "2% Milk", "brand": "Natrel", "size": "2 L"},
        "store": "1234",
        "price": "$3.99",
        "regularPrice": "5.49",
        "validFrom": "2026-11-25",
        "validTo": "Dec 1, 2026",
    }
    data.update(overrides)
    return data


def feed_transport(pages: dict[str, dict[str, object]]) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        page = pages.get(str(request.url))
        return httpx.Response(200, json=page) if page is not None else httpx.Response(404)

    return httpx.MockTransport(handler)


def http_factory(pages: dict[str, dict[str, object]]):
    def make(run: ClaimedRun, settings: Settings) -> PoliteHttpClient:
        options = PoliteClientOptions(
            requests_per_minute=600, obey_robots_txt=False, user_agent=settings.user_agent
        )
        return PoliteHttpClient(
            options,
            transport=feed_transport(pages),
            sleep=lambda _: None,
            resolver=lambda host, port: ["93.184.216.34"],
        )

    return make


PAGES = {
    FEED: {
        "format": "dealshub-feed/1",
        "offers": [
            offer("a"),
            offer("b", price="2 for $5", regularPrice="3.49"),
            offer("bad", price="from $2.99"),
        ],
        "next": "?page=2",
    },
    f"{FEED}?page=2": {
        "format": "dealshub-feed/1",
        "offers": [
            offer(
                "c",
                price="$1.99/lb",
                product={"name": "Bananas"},
                store=None,
                scope="city",
                city="CA-ON-TORONTO",
            ),
            offer("a"),
        ],
        "next": None,
    },
}


def test_reads_every_page_of_the_feed_into_validated_offers() -> None:
    http = http_factory(PAGES)(claimed(), SETTINGS)
    context = RunContext(
        claimed=claimed(), settings=SETTINGS, http=http, now=datetime(2026, 11, 26, 15, tzinfo=UTC)
    )
    items = list(create_collector(context).records())
    offers = [item for item in items if isinstance(item, CandidateRecord)]
    rejected = [item for item in items if isinstance(item, Rejection)]
    assert [o.external_id for o in offers] == ["a", "b", "c", "a"]
    assert offers[0].to_api() == {
        "externalId": "a",
        "product": {"externalProductId": "sku-a", "name": "2% Milk", "brand": "Natrel", "size": "2 L"},
        "scope": "store",
        "externalStoreId": "1234",
        "promotionType": "sale",
        "priceUnit": "item",
        "regularPrice": "5.49",
        "salePrice": "3.99",
        "currencyCode": "CAD",
        "startDate": "2026-11-25",
        "expiryDate": "2026-12-01",
        "url": FEED,
        "observedAt": "2026-11-26T15:00:00Z",
    }
    assert (offers[1].promotion_type, offers[1].multi_buy_quantity, offers[1].sale_price) == (
        "multi_buy",
        2,
        "5.00",
    )
    assert (offers[2].price_unit, offers[2].scope, offers[2].city_code) == ("lb", "city", "CA-ON-TORONTO")
    assert [(r.external_id, r.reasons[0]["message"]) for r in rejected] == [
        ("bad", "not a single price: 'from $2.99'")
    ]
    assert adapter_keys() == ["dealshub_feed_v1"]


class FakeApi:
    """The API side of the protocol, recorded for assertions."""

    def __init__(self, stop_after_batches: int | None = None) -> None:
        self.calls: list[tuple[str, dict[str, object], str | None]] = []
        self.stop_after = stop_after_batches
        self.batches = 0

    def handler(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content or b"{}")
        self.calls.append((request.url.path, body, request.headers.get("idempotency-key")))
        assert request.headers["authorization"] == "Bearer " + "t" * 40
        if request.url.path.endswith("/runs/claim"):
            return httpx.Response(200, json={"success": True, "data": claimed().model_dump(by_alias=True)})
        if request.url.path.endswith("/records"):
            self.batches += 1
            if self.stop_after is not None and self.batches > self.stop_after:
                return httpx.Response(
                    409,
                    json={
                        "success": False,
                        "error": {
                            "code": "CONFLICT",
                            "message": "stopped",
                            "context": {"reason": "run_not_active"},
                        },
                    },
                )
            return httpx.Response(200, json={"success": True, "data": {"results": [], "counts": {}}})
        return httpx.Response(200, json={"success": True, "data": {}})


def test_claims_a_run_sends_batches_once_and_reports_what_was_refused() -> None:
    fake = FakeApi()
    api = CollectorApi(SETTINGS, transport=httpx.MockTransport(fake.handler), sleep=lambda _: None)
    summary = process_next(api, SETTINGS, http_factory(PAGES))
    assert summary is not None and summary.outcome == "succeeded"
    assert (summary.fetched, summary.sent, summary.rejected, summary.duplicates) == (5, 3, 1, 1)
    paths = [call[0] for call in fake.calls]
    assert paths == [
        "/api/v1/scraping/runs/claim",
        "/api/v1/scraping/runs/run-1/records",
        "/api/v1/scraping/runs/run-1/records",
        "/api/v1/scraping/runs/run-1/complete",
    ]
    keys = [call[2] for call in fake.calls if call[0].endswith("/records")]
    assert all(key and key.startswith("run-1-") for key in keys) and keys[0] != keys[1]
    complete = fake.calls[-1][1]
    assert complete["outcome"] == "succeeded" and complete["fetched"] == 5
    assert complete["rejected"][0]["externalId"] == "bad"


def test_stops_when_the_api_says_the_run_is_no_longer_active() -> None:
    fake = FakeApi(stop_after_batches=0)
    api = CollectorApi(SETTINGS, transport=httpx.MockTransport(fake.handler), sleep=lambda _: None)
    summary = run_claimed(claimed(), api, SETTINGS, http_factory(PAGES))
    assert summary.outcome == "stopped"
    assert not any(call[0].endswith("/complete") for call in fake.calls)


def test_reports_a_failed_run_when_the_feed_cannot_be_read() -> None:
    fake = FakeApi()
    api = CollectorApi(SETTINGS, transport=httpx.MockTransport(fake.handler), sleep=lambda _: None)
    summary = run_claimed(
        claimed("https://feeds.example.com/missing.json"), api, SETTINGS, http_factory(PAGES)
    )
    assert summary.outcome == "failed"
    complete = fake.calls[-1]
    assert complete[0].endswith("/complete") and complete[1]["outcome"] == "failed"
    assert "HTTP 404" in str(complete[1]["errorMessage"])


def test_the_agent_needs_its_credential(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(agent, "get_settings", lambda: Settings(scraper_api_token=None))
    assert agent.main(["--once"]) == 2
