"""HTTP access to sources, with the rules of docs/DATA_COLLECTION.md built in once.

* Never faster than the source's requests-per-minute (and a robots.txt Crawl-delay).
* robots.txt is obeyed for website collection; feeds and APIs follow their written agreement.
* Honest User-Agent; no identity rotation; nothing that bypasses logins, CAPTCHAs or anti-bot
  measures (a 401/403 stops the run).
* Retries with exponential backoff for timeouts, 429 and 5xx answers, honouring Retry-After.
* Only public addresses: a source address can never be used to reach internal services.
"""

import ipaddress
import socket
import time
import urllib.robotparser
from collections.abc import Callable
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from urllib.parse import urljoin, urlsplit

import httpx

from services.logging_service import get_logger

logger = get_logger(__name__)


class SourceBlocked(Exception):
    """The request is not allowed (robots.txt, a private address, access refused by the source)."""


class FetchError(Exception):
    """The source could not be read, even after retries."""


@dataclass(frozen=True)
class PoliteClientOptions:
    requests_per_minute: int
    obey_robots_txt: bool
    user_agent: str
    timeout_seconds: float = 20.0
    max_response_bytes: int = 10_000_000
    allow_private_network: bool = False
    max_retries: int = 3
    backoff_seconds: float = 2.0
    max_backoff_seconds: float = 120.0
    max_redirects: int = 5


Resolver = Callable[[str, int], list[str]]


def resolve_addresses(host: str, port: int) -> list[str]:
    return sorted({str(info[4][0]) for info in socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)})


def _retry_after_seconds(response: httpx.Response) -> float | None:
    value = response.headers.get("retry-after")
    if not value:
        return None
    if value.strip().isdigit():
        return float(value.strip())
    try:
        return max(0.0, parsedate_to_datetime(value).timestamp() - time.time())
    except (TypeError, ValueError):
        return None


class PoliteHttpClient:
    def __init__(
        self,
        options: PoliteClientOptions,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        resolver: Resolver = resolve_addresses,
    ) -> None:
        self.options = options
        self._sleep = sleep
        self._clock = clock
        self._resolver = resolver
        self._interval = 60.0 / max(1, options.requests_per_minute)
        self._last_request: float | None = None
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self.requests_made = 0
        self._client = httpx.Client(
            transport=transport,
            timeout=options.timeout_seconds,
            follow_redirects=False,
            headers={"User-Agent": options.user_agent},
        )

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> "PoliteHttpClient":
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()

    @property
    def robot_name(self) -> str:
        """The product token robots.txt rules are matched against ("DealsHubBot")."""
        return self.options.user_agent.split("/", 1)[0].strip() or "*"

    def get(self, url: str, accept: str = "application/json") -> httpx.Response:
        for _ in range(self.options.max_redirects + 1):
            self._check_url(url)
            if self.options.obey_robots_txt:
                self._check_robots(url)
            response = self._request(url, accept)
            if response.is_redirect and response.headers.get("location"):
                url = urljoin(url, response.headers["location"])
                continue
            return response
        raise FetchError(f"Too many redirects from {url}")

    # ------------------------------------------------------------------ internals

    def _check_url(self, url: str) -> None:
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise SourceBlocked(f"Only http(s) addresses can be collected: {url}")
        if self.options.allow_private_network:
            return
        port = parts.port or (443 if parts.scheme == "https" else 80)
        try:
            addresses = self._resolver(parts.hostname, port)
        except OSError as error:
            raise FetchError(f"Cannot resolve {parts.hostname}: {error}") from error
        for address in addresses:
            ip = ipaddress.ip_address(address)
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_reserved
                or ip.is_multicast
                or ip.is_unspecified
            ):
                raise SourceBlocked(f"{parts.hostname} is not a public address ({address})")

    def _check_robots(self, url: str) -> None:
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in self._robots:
            self._robots[origin] = self._load_robots(origin)
        rules = self._robots[origin]
        if rules is None:
            return
        if not rules.can_fetch(self.robot_name, url):
            raise SourceBlocked(f"robots.txt of {origin} does not allow {url}")
        delay = rules.crawl_delay(self.robot_name)
        if delay:
            self._interval = max(self._interval, float(delay))

    def _load_robots(self, origin: str) -> urllib.robotparser.RobotFileParser | None:
        response = self._request(f"{origin}/robots.txt", "text/plain", allow_client_errors=True)
        rules = urllib.robotparser.RobotFileParser()
        if response.status_code in (401, 403):
            rules.disallow_all = True
            return rules
        if response.status_code >= 400:
            return None  # no robots.txt: nothing is disallowed
        rules.parse(response.text.splitlines())
        return rules

    def _wait_turn(self) -> None:
        now = self._clock()
        if self._last_request is not None:
            wait = self._interval - (now - self._last_request)
            if wait > 0:
                self._sleep(wait)
        self._last_request = self._clock()

    def _backoff(self, attempt: int, retry_after: float | None) -> float:
        delay = self.options.backoff_seconds * (2**attempt)
        if retry_after is not None:
            delay = max(delay, retry_after)
        return min(delay, self.options.max_backoff_seconds)

    def _request(self, url: str, accept: str, allow_client_errors: bool = False) -> httpx.Response:
        last_error = "no response"
        for attempt in range(self.options.max_retries + 1):
            self._wait_turn()
            self.requests_made += 1
            try:
                response = self._client.get(url, headers={"Accept": accept})
            except (httpx.TimeoutException, httpx.TransportError) as error:
                last_error = f"{type(error).__name__}: {error}"
                if attempt < self.options.max_retries:
                    self._sleep(self._backoff(attempt, None))
                    continue
                raise FetchError(f"{url} could not be read: {last_error}") from error
            if response.status_code == 429 or response.status_code >= 500:
                last_error = f"HTTP {response.status_code}"
                if attempt < self.options.max_retries:
                    delay = self._backoff(attempt, _retry_after_seconds(response))
                    logger.info(
                        "Source asked us to slow down or failed; retrying",
                        extra={"context": {"url": url, "status": response.status_code, "wait": delay}},
                    )
                    self._sleep(delay)
                    continue
                raise FetchError(f"{url} answered {last_error} after {attempt + 1} attempts")
            if not allow_client_errors and response.status_code in (401, 403):
                raise SourceBlocked(
                    f"{url} refused access (HTTP {response.status_code}); access controls are never bypassed"
                )
            if not allow_client_errors and response.status_code >= 400:
                raise FetchError(f"{url} answered HTTP {response.status_code}")
            size = int(response.headers.get("content-length") or len(response.content))
            if size > self.options.max_response_bytes:
                raise SourceBlocked(f"{url} is larger than {self.options.max_response_bytes} bytes")
            return response
        raise FetchError(f"{url} could not be read: {last_error}")
