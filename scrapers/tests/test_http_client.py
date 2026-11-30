import httpx
import pytest

from core.http_client import FetchError, PoliteClientOptions, PoliteHttpClient, SourceBlocked

PUBLIC = ["93.184.216.34"]


class FakeTime:
    def __init__(self) -> None:
        self.now = 1000.0
        self.sleeps: list[float] = []

    def clock(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(round(seconds, 3))
        self.now += seconds


def client(
    handler, *, rpm: int = 60, robots: bool = False, resolver=lambda host, port: PUBLIC, **options
) -> tuple[PoliteHttpClient, FakeTime]:
    fake = FakeTime()
    polite = PoliteHttpClient(
        PoliteClientOptions(
            requests_per_minute=rpm,
            obey_robots_txt=robots,
            user_agent="DealsHubBot/0.1 (+https://dealshub.example/bot)",
            **options,
        ),
        transport=httpx.MockTransport(handler),
        sleep=fake.sleep,
        clock=fake.clock,
        resolver=resolver,
    )
    return polite, fake


def test_never_faster_than_the_source_allows_and_identifies_itself() -> None:
    agents: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        agents.append(request.headers["user-agent"])
        return httpx.Response(200, json={})

    polite, fake = client(handler, rpm=6)
    for _ in range(3):
        polite.get("https://feeds.example.com/offers.json")
    assert fake.sleeps == [10.0, 10.0]
    assert agents == ["DealsHubBot/0.1 (+https://dealshub.example/bot)"] * 3


def test_obeys_robots_txt_for_website_collection() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: DealsHubBot\nDisallow: /private\nCrawl-delay: 30\n")
        return httpx.Response(200, text="ok")

    polite, fake = client(handler, robots=True)
    assert polite.get("https://shop.example.com/flyer").status_code == 200
    with pytest.raises(SourceBlocked, match="robots.txt"):
        polite.get("https://shop.example.com/private/prices")
    # The crawl delay becomes the minimum interval.
    polite.get("https://shop.example.com/flyer")
    assert fake.sleeps[-1] == 30.0


def test_a_site_that_refuses_robots_txt_is_not_collected() -> None:
    polite, _ = client(lambda request: httpx.Response(403), robots=True)
    with pytest.raises(SourceBlocked):
        polite.get("https://shop.example.com/flyer")


def test_retries_with_backoff_and_honours_retry_after() -> None:
    answers = iter(
        [
            httpx.Response(503),
            httpx.Response(429, headers={"Retry-After": "45"}),
            httpx.Response(200, json={"ok": True}),
        ]
    )
    polite, fake = client(lambda request: next(answers), rpm=600)
    assert polite.get("https://feeds.example.com/offers.json").json() == {"ok": True}
    assert 2.0 in fake.sleeps and 45.0 in fake.sleeps


def test_gives_up_after_retries_and_never_bypasses_access_controls() -> None:
    polite, _ = client(lambda request: httpx.Response(500), rpm=600, max_retries=2)
    with pytest.raises(FetchError, match="HTTP 500 after 3 attempts"):
        polite.get("https://feeds.example.com/offers.json")
    denied, _ = client(lambda request: httpx.Response(401), rpm=600)
    with pytest.raises(SourceBlocked, match="never bypassed"):
        denied.get("https://feeds.example.com/offers.json")


def test_refuses_private_addresses_including_through_redirects() -> None:
    internal, _ = client(lambda request: httpx.Response(200), resolver=lambda host, port: ["169.254.169.254"])
    with pytest.raises(SourceBlocked, match="not a public address"):
        internal.get("http://metadata.example.com/latest")

    def resolver(host: str, port: int) -> list[str]:
        return ["127.0.0.1"] if host == "localhost" else PUBLIC

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"Location": "http://localhost:8080/admin"})

    redirecting, _ = client(handler, resolver=resolver)
    with pytest.raises(SourceBlocked):
        redirecting.get("https://feeds.example.com/offers.json")


def test_refuses_oversized_responses() -> None:
    polite, _ = client(lambda request: httpx.Response(200, content=b"x" * 20_000), max_response_bytes=10_000)
    with pytest.raises(SourceBlocked, match="larger than"):
        polite.get("https://feeds.example.com/offers.json")
