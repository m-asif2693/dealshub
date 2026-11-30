"""Barcode (GTIN) validation and canonicalisation, following the GS1 General Specifications.

Mirrors backend/src/modules/catalogue/normalization/gtin.ts (contracts/normalization/vectors.json).
Every accepted barcode becomes a 14-digit GTIN so that UPC-A, EAN-13 and UPC-E spellings of the
same trade item compare equal.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

BarcodeFormat = Literal["EAN-8", "UPC-E", "UPC-A", "EAN-13", "GTIN-14"]
BarcodeProblem = Literal["empty", "not_digits", "length", "check_digit", "restricted"]

MESSAGES: dict[str, str] = {
    "empty": "Enter a barcode",
    "not_digits": "A barcode contains digits only",
    "length": "Barcodes have 8, 12, 13 or 14 digits (UPC-E, UPC-A, EAN-13, GTIN-14)",
    "check_digit": "The last digit (check digit) does not match. Check the number for typos.",
    "restricted": (
        "This is an in-store, coupon or variable-weight code, not a product barcode. "
        "Enter the barcode printed on the packaging."
    ),
}


@dataclass(frozen=True)
class Barcode:
    code: str
    format: BarcodeFormat
    gtin: str


@dataclass(frozen=True)
class BarcodeError:
    problem: BarcodeProblem

    @property
    def message(self) -> str:
        return MESSAGES[self.problem]


def gtin_check_digit(body: str) -> int:
    """GS1 check digit for the digits that precede it (weights 3,1,3,1... from the right)."""
    total = 0
    for position, char in enumerate(reversed(body)):
        total += int(char) * (3 if position % 2 == 0 else 1)
    return (10 - total % 10) % 10


def _has_valid_check_digit(code: str) -> bool:
    return gtin_check_digit(code[:-1]) == int(code[-1])


def expand_upc_e(code: str) -> str | None:
    """Expands an 8-digit UPC-E code (number system 0 or 1) into UPC-A, or None when invalid."""
    if not re.fullmatch(r"[01]\d{7}", code, re.ASCII):
        return None
    ns, d, check = code[0], code[1:7], code[7]
    last = int(d[5])
    if last <= 2:
        body = f"{d[0]}{d[1]}{d[5]}0000{d[2]}{d[3]}{d[4]}"
    elif last == 3:
        body = f"{d[0]}{d[1]}{d[2]}00000{d[3]}{d[4]}"
    elif last == 4:
        body = f"{d[0]}{d[1]}{d[2]}{d[3]}00000{d[4]}"
    else:
        body = f"{d[0]}{d[1]}{d[2]}{d[3]}{d[4]}0000{d[5]}"
    upc_a = f"{ns}{body}{check}"
    return upc_a if _has_valid_check_digit(upc_a) else None


def _is_restricted(gtin14: str) -> bool:
    """In-store (random weight), coupon and other restricted-circulation numbers."""
    gtin13 = gtin14[1:]
    return (
        gtin14[0] == "9"
        or re.match(r"0[245]", gtin13) is not None
        or gtin13.startswith("2")
        or re.match(r"9[89]", gtin13) is not None
        or re.match(r"0{6}[02]", gtin14) is not None
    )


def normalize_barcode(value: str) -> Barcode | BarcodeError:
    """Validates and canonicalises a barcode read from a listing or typed by a person."""
    trimmed = value.strip()
    if trimmed == "":
        return BarcodeError("empty")
    if not re.fullmatch(r"[\d\s-]+", trimmed, re.ASCII):
        return BarcodeError("not_digits")
    code = re.sub(r"[\s-]", "", trimmed)

    fmt: BarcodeFormat
    if len(code) == 8:
        upc_a = expand_upc_e(code)
        if upc_a:
            fmt, gtin = "UPC-E", f"00{upc_a}"
        else:
            if not _has_valid_check_digit(code):
                return BarcodeError("check_digit")
            fmt, gtin = "EAN-8", f"000000{code}"
    elif len(code) in (12, 13, 14):
        if not _has_valid_check_digit(code):
            return BarcodeError("check_digit")
        fmt = "UPC-A" if len(code) == 12 else "EAN-13" if len(code) == 13 else "GTIN-14"
        gtin = code.zfill(14)
    else:
        return BarcodeError("length")

    if _is_restricted(gtin):
        return BarcodeError("restricted")
    return Barcode(code=code, format=fmt, gtin=gtin)
