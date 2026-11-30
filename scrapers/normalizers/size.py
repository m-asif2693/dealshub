"""Package sizes: parsing ("2 x 500 mL", "750g", "64 fl oz", "a dozen") and conversion to a base
unit (grams, millilitres or a count). US customary units use their US definitions.

Mirrors backend/src/modules/catalogue/normalization/size.ts (contracts/normalization/vectors.json).
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from normalizers.text import fold_text, format_number

SizeUnit = Literal["mg", "g", "kg", "oz", "lb", "ml", "cl", "l", "fl_oz", "pt", "qt", "gal", "each"]
NetUnit = Literal["g", "ml", "each"]
SizeProblem = Literal["empty", "format", "zero", "too_large"]

# unit -> (base unit, factor to the base unit, label)
UNITS: dict[str, tuple[NetUnit, str, str]] = {
    "mg": ("g", "0.001", "mg"),
    "g": ("g", "1", "g"),
    "kg": ("g", "1000", "kg"),
    "oz": ("g", "28.349523125", "oz"),
    "lb": ("g", "453.59237", "lb"),
    "ml": ("ml", "1", "mL"),
    "cl": ("ml", "10", "cL"),
    "l": ("ml", "1000", "L"),
    "fl_oz": ("ml", "29.5735295625", "fl oz"),
    "pt": ("ml", "473.176473", "pt"),
    "qt": ("ml", "946.352946", "qt"),
    "gal": ("ml", "3785.411784", "gal"),
    "each": ("each", "1", "ct"),
}

UNIT_ALIASES: dict[str, str] = {
    "fluid ounces": "fl_oz", "fluid ounce": "fl_oz", "fl oz": "fl_oz", "floz": "fl_oz",
    "milligrams": "mg", "milligram": "mg", "mg": "mg",
    "kilograms": "kg", "kilogram": "kg", "kilogrammes": "kg", "kilogramme": "kg", "kilos": "kg", "kilo": "kg",
    "kgs": "kg", "kg": "kg",
    "grams": "g", "gram": "g", "grammes": "g", "gramme": "g", "grs": "g", "gr": "g", "g": "g",
    "pounds": "lb", "pound": "lb", "lbs": "lb", "lb": "lb",
    "ounces": "oz", "ounce": "oz", "oz": "oz",
    "millilitres": "ml", "millilitre": "ml", "milliliters": "ml", "milliliter": "ml", "mls": "ml", "ml": "ml",
    "centilitres": "cl", "centilitre": "cl", "centiliters": "cl", "centiliter": "cl", "cl": "cl",
    "litres": "l", "litre": "l", "liters": "l", "liter": "l", "ltr": "l", "lt": "l", "l": "l",
    "gallons": "gal", "gallon": "gal", "gal": "gal",
    "quarts": "qt", "quart": "qt", "qt": "qt",
    "pints": "pt", "pint": "pt", "pt": "pt",
    "count": "each", "ct": "each", "each": "each", "ea": "each", "pieces": "each", "piece": "each",
    "pcs": "each", "pc": "each", "units": "each", "unit": "each", "un": "each",
}  # fmt: skip

_UNIT = (
    "("
    + "|".join(alias.replace(" ", r"\s*") for alias in sorted(UNIT_ALIASES, key=len, reverse=True))
    + ")(?![a-z])"
)
_NUM = r"(\d+(?:\.\d+)?)"
_INT = r"(\d+)"
_START = r"(?<![\d.])"
_PACK_WORD = r"(?:pk|pack|packs)"

# Size patterns in priority order (same order and group layout as the API).
_PATTERNS: list[tuple[str, str]] = [
    ("multi", rf"{_START}{_INT}\s*(?:x|{_PACK_WORD}\s+of)\s*{_NUM}\s*{_UNIT}"),
    ("reverse", rf"{_START}{_NUM}\s*{_UNIT}\s*x\s*{_INT}(?![\d.])"),
    ("pack", rf"{_START}{_INT}\s*{_PACK_WORD}\s*(?:of\s*)?(?:x\s*)?{_NUM}\s*{_UNIT}"),
    ("pack_after", rf"{_START}{_NUM}\s*{_UNIT}\s*(?:x\s*)?{_INT}\s*{_PACK_WORD}(?![a-z])"),
    ("single", rf"{_START}{_NUM}\s*{_UNIT}"),
    ("dozen", rf"(?:{_START}{_INT}\s*|half\s+|a\s+)?dozen(?![a-z])"),
]

MESSAGES: dict[str, str] = {
    "empty": "Enter the package size",
    "format": 'Use a size like "2 L", "750 g", "6 x 355 mL" or "12 ct"',
    "zero": "The size must be greater than zero",
    "too_large": "This size is too large for a grocery product",
}

MAX_PACK_COUNT = 500
MAX_NET: dict[str, int] = {"g": 100_000, "ml": 100_000, "each": 10_000}
MULTIPLY_SIGN = chr(0xD7)
FRACTION_SLASH = chr(0x2044)
_FRACTION = re.compile(r"(?<![\d.])(\d+)\s*/\s*(\d+)(?![\d.])", re.ASCII)


@dataclass(frozen=True)
class Size:
    pack_count: int
    quantity: float
    unit: str
    net_value: float
    net_unit: NetUnit
    display: str


@dataclass(frozen=True)
class SizeError:
    problem: SizeProblem

    @property
    def message(self) -> str:
        return MESSAGES[self.problem]


def _prepare(value: str) -> str:
    """Fractions ("1/2 gal", one-half sign) become decimals before folding drops the slash."""
    text = unicodedata.normalize("NFKC", value).replace(FRACTION_SLASH, "/")

    def to_decimal(match: re.Match[str]) -> str:
        denominator = int(match.group(2))
        if denominator == 0:
            return match.group(0)
        return f" {format_number(int(match.group(1)) / denominator, 4)} "

    return fold_text(_FRACTION.sub(to_decimal, text))


def build_size(pack_count: int, quantity: float, unit: str) -> Size | SizeError:
    base, factor, label = UNITS[unit]
    if not quantity > 0 or not pack_count > 0:
        return SizeError("zero")
    if pack_count != int(pack_count) or pack_count > MAX_PACK_COUNT:
        return SizeError("too_large")
    exact = Decimal(repr(quantity)) * Decimal(pack_count) * Decimal(factor)
    net = exact.quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    if net > MAX_NET[base]:
        return SizeError("too_large")
    if net <= 0:
        return SizeError("zero")
    single = f"{format_number(quantity)} {label}"
    display = f"{pack_count} {MULTIPLY_SIGN} {single}" if pack_count > 1 else single
    return Size(int(pack_count), quantity, unit, float(net), base, display)


def _unit(alias: str) -> str | None:
    return UNIT_ALIASES.get(re.sub(r"\s+", " ", alias))


def _from_match(shape: str, groups: tuple[str | None, ...], matched: str) -> Size | SizeError | None:
    a, b, c = (groups + (None, None, None))[:3]
    if shape in ("multi", "pack"):
        unit = _unit(c or "")
        return build_size(int(a or 0), float(b or 0), unit) if unit else None
    if shape in ("reverse", "pack_after"):
        unit = _unit(b or "")
        return build_size(int(c or 0), float(a or 0), unit) if unit else None
    if shape == "single":
        unit = _unit(b or "")
        return build_size(1, float(a or 0), unit) if unit else None
    count = int(a) * 12 if a else 6 if matched.startswith("half") else 12
    return build_size(1, float(count), "each")


def _number(value: float) -> float | int:
    return int(value) if value == int(value) else value


def parse_size(value: str) -> Size | SizeError:
    """Parses a size field: the whole text must be a size expression."""
    folded = _prepare(value)
    if folded == "":
        return SizeError("empty")
    for shape, source in _PATTERNS:
        match = re.fullmatch(source, folded, re.ASCII)
        if match:
            result = _from_match(shape, match.groups(), match.group(0))
            if result is not None:
                return result
    return SizeError("format")


@dataclass(frozen=True)
class ExtractedSize:
    size: Size
    rest: str


def extract_size(text: str) -> ExtractedSize | None:
    """Finds a size inside a product name; multipacks first, then the last single size."""
    folded = _prepare(text)
    for shape, source in _PATTERNS:
        matches = list(re.finditer(source, folded, re.ASCII))
        if shape == "single":
            matches.reverse()
        for match in matches:
            result = _from_match(shape, match.groups(), match.group(0))
            if isinstance(result, Size):
                rest = f"{folded[: match.start()]} {folded[match.end() :]}"
                return ExtractedSize(result, re.sub(r"\s+", " ", rest).strip())
    return None


def size_as_dict(size: Size) -> dict[str, object]:
    """The API's JSON shape (camelCase, whole numbers without a fraction)."""
    return {
        "packCount": size.pack_count,
        "quantity": _number(size.quantity),
        "unit": size.unit,
        "netValue": _number(size.net_value),
        "netUnit": size.net_unit,
        "display": size.display,
    }
