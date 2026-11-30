"""Text folding shared by the product normalisers.

Mirrors backend/src/modules/catalogue/normalization/text.ts; both implementations are held to
contracts/normalization/vectors.json. Change them together.
"""

from __future__ import annotations

import math
import re
import unicodedata

# Characters are built with chr() so the source stays ASCII.
_TRADEMARKS = re.compile("[" + chr(0x2122) + chr(0xAE) + chr(0xA9) + "]")
_COMBINING_MARKS = re.compile("[" + chr(0x300) + "-" + chr(0x36F) + "]")
_MULTIPLY_SIGNS = re.compile("[" + chr(0xD7) + chr(0x2715) + chr(0x2716) + "]")
_APOSTROPHES = re.compile("['" + chr(0x2018) + chr(0x2019) + "`" + chr(0xB4) + "]")

_PERIOD_AFTER_LETTER = re.compile(r"([a-z])\.")
_DECIMAL_COMMA = re.compile(r"(\d),(\d)", re.ASCII)
_OTHER_SYMBOLS = re.compile(r"[^a-z0-9%.]+")
_STRAY_PERIOD = re.compile(r"\.(?!\d)|(?<!\d)\.", re.ASCII)
_SPACE_BEFORE_PERCENT = re.compile(r"(\d)\s+%", re.ASCII)
_WHITESPACE = re.compile(r"\s+")
_TOKEN = re.compile(r"\d+(?:\.\d+)?%?|[a-z]+", re.ASCII)


def fold_text(value: str) -> str:
    """Lowercase ASCII form of product text ("Creme Fraiche & Co." -> "creme fraiche and co")."""
    text = _TRADEMARKS.sub(" ", value)  # before NFKD, which would turn the TM sign into "TM"
    text = unicodedata.normalize("NFKD", text)
    text = _COMBINING_MARKS.sub("", text)
    text = text.lower()
    text = _MULTIPLY_SIGNS.sub(" x ", text)
    text = text.replace("&", " and ")
    text = _APOSTROPHES.sub("", text)
    text = _PERIOD_AFTER_LETTER.sub(r"\1 ", text)
    text = _DECIMAL_COMMA.sub(r"\1.\2", text)
    text = _OTHER_SYMBOLS.sub(" ", text)
    text = _STRAY_PERIOD.sub(" ", text)
    text = _SPACE_BEFORE_PERCENT.sub(r"\1%", text)
    return _WHITESPACE.sub(" ", text).strip()


def tokenize(folded: str) -> list[str]:
    """Words and numbers of folded text; percentages stay attached to their number."""
    return _TOKEN.findall(folded)


def brand_key(brand: str | None) -> str | None:
    """Brand key: folded words joined by single spaces ("Coca-Cola" -> "coca cola")."""
    if not brand:
        return None
    key = " ".join(tokenize(fold_text(brand)))
    return key or None


def format_number(value: float, max_decimals: int = 3) -> str:
    """Formats like the API: 2 -> "2", 1.5 -> "1.5", 0.33333 -> "0.333" (halves round up)."""
    factor = 10**max_decimals
    rounded = math.floor(value * factor + 0.5) / factor
    if rounded == int(rounded):
        return str(int(rounded))
    return repr(rounded)
