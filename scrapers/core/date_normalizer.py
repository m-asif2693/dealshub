"""Reads offer dates as printed. Unknown stays unknown: nothing is guessed.

"2026-12-01", "Dec 1, 2026", "December 1 2026", "1 décembre 2026" are read. A date without a
year ("Dec 1") gets the year that puts it within half a year of the reference date, which is how
weekly flyers are read; anything else ambiguous returns None.
"""

import re
from datetime import date, timedelta

_MONTHS = {
    "jan": 1, "january": 1, "janvier": 1, "janv": 1,
    "feb": 2, "february": 2, "fevrier": 2, "février": 2, "fevr": 2, "févr": 2,
    "mar": 3, "march": 3, "mars": 3,
    "apr": 4, "april": 4, "avril": 4, "avr": 4,
    "may": 5, "mai": 5,
    "jun": 6, "june": 6, "juin": 6,
    "jul": 7, "july": 7, "juillet": 7, "juil": 7,
    "aug": 8, "august": 8, "aout": 8, "août": 8,
    "sep": 9, "sept": 9, "september": 9, "septembre": 9,
    "oct": 10, "october": 10, "octobre": 10,
    "nov": 11, "november": 11, "novembre": 11,
    "dec": 12, "december": 12, "decembre": 12, "décembre": 12, "déc": 12,
}  # fmt: skip

_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_MONTH_FIRST = re.compile(r"^([a-zéû]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?$", re.IGNORECASE)
_DAY_FIRST = re.compile(r"^(\d{1,2})(?:er)?\s+([a-zéû]+)\.?,?(?:\s+(\d{4}))?$", re.IGNORECASE)


def _build(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def parse_date(text: str | None, reference: date) -> date | None:
    """Returns the date, or None when the text does not state one clearly."""
    if not text or not text.strip():
        return None
    value = " ".join(text.strip().lower().split())
    iso = _ISO.match(value)
    if iso:
        return _build(int(iso.group(1)), int(iso.group(2)), int(iso.group(3)))
    for pattern, month_group, day_group in ((_MONTH_FIRST, 1, 2), (_DAY_FIRST, 2, 1)):
        match = pattern.match(value)
        if not match:
            continue
        month = _MONTHS.get(match.group(month_group).rstrip("."))
        if month is None:
            return None
        day = int(match.group(day_group))
        if match.group(3):
            return _build(int(match.group(3)), month, day)
        # No year printed: the year that puts the date nearest the reference date.
        candidates = [d for d in (_build(reference.year + offset, month, day) for offset in (-1, 0, 1)) if d]
        best = min(candidates, key=lambda d: abs(d - reference), default=None)
        return best if best and abs(best - reference) <= timedelta(days=183) else None
    return None
