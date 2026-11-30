"""Reads prices as retailers print them, with decimal arithmetic (never floats).

Handles "$3.99", "3,99 $", "99¢", "2 for $5", "2/$5.00", "$1.99/lb", "$4.39 /kg". Ranges and
"from $x" prices are refused: they do not say what a given product costs, and guessing is not
allowed.
"""

import re
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Literal

PriceUnit = Literal["item", "kg", "lb"]


class PriceError(ValueError):
    """The text is not a single, definite price."""


@dataclass(frozen=True)
class ParsedPrice:
    """`amount` is what the shopper pays (the bundle total for multi-buy offers)."""

    amount: Decimal
    quantity: int | None = None
    unit: PriceUnit = "item"

    def as_text(self) -> str:
        """ "3.99": the decimal string format the API expects."""
        return format(self.amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP), "f")


_REFUSED = re.compile(
    r"\b(from|starting at|as low as|up to|ou plus|à partir de|des)\b|[–-]\s*\$?\d", re.IGNORECASE
)
_MULTI = re.compile(r"^(?P<qty>\d{1,2})\s*(?:for|/|pour)\s*(?P<price>.+)$", re.IGNORECASE)
_UNIT = re.compile(r"\s*/\s*(?P<unit>kg|lb|lbs|ea|each|item)\.?\s*$", re.IGNORECASE)
_CENTS = re.compile(r"^(?P<cents>\d{1,3})\s*(?:¢|c)$", re.IGNORECASE)
_AMOUNT = re.compile(r"^\$?\s*(?P<number>\d{1,6}(?:[.,]\d{1,2})?)\s*\$?$")


def parse_amount(text: str) -> Decimal:
    """ "$3.99" / "3,99 $" / "99¢" -> Decimal("3.99")."""
    cleaned = text.strip().replace("\u00a0", " ")
    cents = _CENTS.match(cleaned)
    if cents:
        return Decimal(cents.group("cents")) / 100
    match = _AMOUNT.match(cleaned.replace("CAD", "").replace("USD", "").strip())
    if not match:
        raise PriceError(f"not a price: {text!r}")
    try:
        value = Decimal(match.group("number").replace(",", "."))
    except InvalidOperation as error:
        raise PriceError(f"not a price: {text!r}") from error
    if value <= 0:
        raise PriceError("prices must be positive")
    return value


def parse_price(text: str) -> ParsedPrice:
    """Reads a price label: single price, multi-buy and per-weight prices."""
    if not text or not text.strip():
        raise PriceError("no price")
    if _REFUSED.search(text):
        raise PriceError(f"not a single price: {text!r}")
    rest = text.strip()
    unit: PriceUnit = "item"
    unit_match = _UNIT.search(rest)
    if unit_match:
        raw = unit_match.group("unit").lower()
        unit = "kg" if raw == "kg" else "lb" if raw in ("lb", "lbs") else "item"
        rest = rest[: unit_match.start()]
    multi = _MULTI.match(rest)
    if multi:
        if unit != "item":
            raise PriceError("multi-buy prices are for items, not by weight")
        quantity = int(multi.group("qty"))
        if quantity < 2:
            raise PriceError("a multi-buy needs at least 2 items")
        return ParsedPrice(amount=parse_amount(multi.group("price")), quantity=quantity)
    return ParsedPrice(amount=parse_amount(rest), unit=unit)
