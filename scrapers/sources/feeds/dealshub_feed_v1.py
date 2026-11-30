"""The DealsHub feed format, version 1: offers supplied by an authorised source as JSON.

A retailer, partner or licensed data provider that agrees to share its offers can publish them
in this documented format (docs/DATA_COLLECTION.md, "Feed format"). It is not tied to any
retailer: a source uses it only once its permission record is approved in the admin.

    {
      "format": "dealshub-feed/1",
      "offers": [
        {
          "id": "w48-1001",
          "product": {"id": "sku-1001", "name": "2% Milk", "brand": "Natrel", "size": "2 L",
                      "barcode": "..."},
          "store": "1234",                       # the retailer's own store id, or null with "scope"
          "scope": "store",                      # store | city | region | national
          "city": "CA-ON-TORONTO", "region": "CA-ON",
          "type": "sale",                        # sale | multi_buy | member_price
          "price": "3.99",                       # also "2 for $5", "$1.99/lb"
          "regularPrice": "5.49",
          "conditions": "Limit 4", "title": "...", "description": "...",
          "validFrom": "2026-11-25", "validTo": "2026-12-01",
          "url": "https://...",
          "flyer": "w48", "flyerPage": 3         # optional: the flyer the offer is printed in
        }
      ],
      "flyers": [                                # optional; read before the page's offers
        {
          "id": "w48", "title": "Weekly flyer",
          "url": "https://...",                  # the original flyer (always linked)
          "document": "https://.../w48.pdf",     # optional authorised document
          "validFrom": "2026-11-20", "validTo": "2026-11-26",
          "store": null, "scope": "region", "region": "CA-ON"
        }
      ],
      "next": "https://.../offers.json?page=2"   # or null
    }
"""

from collections.abc import Iterable, Iterator
from typing import Any
from urllib.parse import urljoin, urlsplit

from core.base_scraper import BaseCollector, Page
from core.date_normalizer import parse_date
from core.price_normalizer import parse_amount, parse_price
from core.scraper_manager import register
from models.flyer import FlyerRecord
from models.offer import CandidateRecord

FEED_FORMAT = "dealshub-feed/1"


class FeedError(Exception):
    """The feed itself is unusable (the whole run fails)."""


def _text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


@register
class DealsHubFeedV1(BaseCollector):
    key = "dealshub_feed_v1"
    methods = ("official_api", "authorized_feed", "partner_feed")

    def fetch_pages(self) -> Iterator[Page]:
        url = self.context.claimed.source.endpoint_url
        if not url:
            raise FeedError("The source has no feed address")
        seen: set[str] = set()
        for _ in range(self.context.settings.max_pages_per_run):
            if url in seen:
                raise FeedError(f"The feed pages loop back to {url}")
            seen.add(url)
            response = self.context.http.get(url)
            try:
                data = response.json()
            except ValueError as error:
                raise FeedError(f"{url} is not JSON") from error
            if not isinstance(data, dict) or data.get("format") != FEED_FORMAT:
                raise FeedError(f"{url} is not a {FEED_FORMAT} document")
            yield Page(url=url, data=data)
            following = data.get("next")
            if not following:
                return
            url = urljoin(url, str(following))
            if urlsplit(url).scheme not in ("http", "https"):
                raise FeedError("The next page address must be http(s)")
        raise FeedError(f"The feed has more than {self.context.settings.max_pages_per_run} pages")

    def parse(self, page: Page) -> Iterable[Any]:
        offers = page.data.get("offers")
        if not isinstance(offers, list):
            raise FeedError(f"{page.url} has no offers list")
        flyers = page.data.get("flyers", [])
        if not isinstance(flyers, list):
            raise FeedError(f"{page.url} has a flyers entry that is not a list")
        # Flyers first: the API links offers to flyers it already knows.
        for item in flyers:
            yield {**item, "_kind": "flyer"} if isinstance(item, dict) else item
        for item in offers:
            yield {**item, "_page": page.url} if isinstance(item, dict) else item

    def normalize(self, raw: Any) -> CandidateRecord | FlyerRecord:
        if not isinstance(raw, dict):
            raise ValueError("Each offer and flyer must be an object")
        if raw.get("_kind") == "flyer":
            return self._flyer(raw)
        retailer = self.context.claimed.retailer
        product = raw.get("product") if isinstance(raw.get("product"), dict) else {}
        price = parse_price(str(raw.get("price") or ""))
        regular = _text(raw.get("regularPrice"))
        store = _text(raw.get("store"))
        scope = _text(raw.get("scope")) or ("store" if store else None)
        promotion = _text(raw.get("type")) or ("multi_buy" if price.quantity else "sale")
        today = self.context.local_today
        valid_from, valid_to = _text(raw.get("validFrom")), _text(raw.get("validTo"))
        start, expiry = parse_date(valid_from, today), parse_date(valid_to, today)
        if valid_from and not start:
            raise ValueError(f"Unreadable start date {valid_from!r}")
        if valid_to and not expiry:
            raise ValueError(f"Unreadable end date {valid_to!r}")
        return CandidateRecord.model_validate(
            {
                "externalId": _text(raw.get("id")),
                "product": {
                    "externalProductId": _text(product.get("id")),
                    "name": _text(product.get("name")),
                    "brand": _text(product.get("brand")),
                    "size": _text(product.get("size")),
                    "barcode": _text(product.get("barcode")),
                },
                "scope": scope,
                "externalStoreId": store,
                "cityCode": _text(raw.get("city")),
                "regionCode": _text(raw.get("region")),
                "promotionType": promotion,
                "priceUnit": _text(raw.get("unit")) or price.unit,
                "regularPrice": f"{parse_amount(regular):.2f}" if regular else None,
                "salePrice": price.as_text(),
                "multiBuyQuantity": price.quantity,
                "currencyCode": _text(raw.get("currency")) or retailer.currency_code,
                "title": _text(raw.get("title")),
                "description": _text(raw.get("description")),
                "conditions": _text(raw.get("conditions")),
                "startDate": start,
                "expiryDate": expiry,
                "url": _text(raw.get("url")) or raw["_page"],
                "flyerId": _text(raw.get("flyer")),
                "flyerPage": raw.get("flyerPage"),
                "observedAt": self.context.now,
            }
        )

    def _flyer(self, raw: dict[str, Any]) -> FlyerRecord:
        today = self.context.local_today
        valid_from, valid_to = _text(raw.get("validFrom")), _text(raw.get("validTo"))
        if not valid_from or not valid_to:
            raise ValueError("A flyer needs the dates printed on it (validFrom and validTo)")
        start, expiry = parse_date(valid_from, today), parse_date(valid_to, today)
        if not start or not expiry:
            raise ValueError(f"Unreadable flyer dates {valid_from!r} to {valid_to!r}")
        store = _text(raw.get("store"))
        return FlyerRecord.model_validate(
            {
                "externalId": _text(raw.get("id")),
                "title": _text(raw.get("title")),
                "url": _text(raw.get("url")),
                "documentUrl": _text(raw.get("document")),
                "startDate": start,
                "expiryDate": expiry,
                "scope": _text(raw.get("scope")) or ("store" if store else None),
                "externalStoreId": store,
                "cityCode": _text(raw.get("city")),
                "regionCode": _text(raw.get("region")),
                "observedAt": self.context.now,
            }
        )
