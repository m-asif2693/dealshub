from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from pydantic import ValidationError

from core.date_normalizer import parse_date
from core.duplicate_detector import DuplicateDetector
from core.price_normalizer import PriceError, parse_amount, parse_price
from models.offer import CandidateRecord


@pytest.mark.parametrize(
    ("label", "amount", "quantity", "unit"),
    [
        ("$3.99", "3.99", None, "item"),
        ("3,99 $", "3.99", None, "item"),
        ("99¢", "0.99", None, "item"),
        ("2 for $5", "5", 2, "item"),
        ("2/$5.00", "5.00", 2, "item"),
        ("$1.99/lb", "1.99", None, "lb"),
        ("4.39 /kg", "4.39", None, "kg"),
        ("3 pour 10 $", "10", 3, "item"),
    ],
)
def test_reads_printed_prices(label: str, amount: str, quantity: int | None, unit: str) -> None:
    parsed = parse_price(label)
    assert parsed.amount == Decimal(amount)
    assert parsed.quantity == quantity
    assert parsed.unit == unit


@pytest.mark.parametrize(
    "label", ["from $2.99", "$2.99 - $4.99", "as low as $1", "", "free", "1 for $3", "2 for $5/kg", "$0.00"]
)
def test_refuses_prices_that_are_not_one_definite_price(label: str) -> None:
    with pytest.raises(PriceError):
        parse_price(label)


def test_formats_amounts_for_the_api() -> None:
    assert parse_price("2 for $5").as_text() == "5.00"
    assert parse_amount("$12.5") == Decimal("12.5")


def test_reads_dates_and_leaves_unclear_ones_unknown() -> None:
    reference = date(2026, 11, 26)
    assert parse_date("2026-12-01", reference) == date(2026, 12, 1)
    assert parse_date("Dec 1, 2026", reference) == date(2026, 12, 1)
    assert parse_date("December 1st", reference) == date(2026, 12, 1)
    assert parse_date("1 décembre 2026", reference) == date(2026, 12, 1)
    # Without a year, the nearest one: a flyer read in late December for early January.
    assert parse_date("Jan 3", date(2026, 12, 29)) == date(2027, 1, 3)
    for unclear in ("12/01/2026", "next week", "Feb 30", "", None):
        assert parse_date(unclear, reference) is None


def _record(**overrides: object) -> CandidateRecord:
    data: dict[str, object] = {
        "externalId": "o-1",
        "product": {"name": "2% Milk", "brand": "Natrel", "size": "2 L"},
        "scope": "store",
        "externalStoreId": "1234",
        "salePrice": "3.99",
        "currencyCode": "CAD",
        "url": "https://feeds.example.com/o-1",
        "observedAt": datetime(2026, 11, 26, 12, tzinfo=UTC),
    }
    data.update(overrides)
    return CandidateRecord.model_validate(data)


def test_offer_records_are_checked_before_sending() -> None:
    assert _record().to_api()["salePrice"] == "3.99"
    with pytest.raises(ValidationError, match="externalStoreId"):
        _record(externalStoreId=None)
    with pytest.raises(ValidationError, match="conditions"):
        _record(promotionType="member_price")
    with pytest.raises(ValidationError, match="ends before it starts"):
        _record(startDate="2026-12-05", expiryDate="2026-12-01")
    with pytest.raises(ValidationError):
        _record(salePrice="3.999.1")


def test_duplicate_offers_in_a_run_are_sent_once() -> None:
    detector = DuplicateDetector()
    assert detector.is_new(_record())
    assert not detector.is_new(_record(observedAt=datetime(2026, 11, 26, 13, tzinfo=UTC)))
    # Same offer id with a new price is sent: the API keeps the latest price.
    assert detector.is_new(_record(salePrice="3.49"))
    assert detector.duplicates == 1
