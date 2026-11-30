"""The collectors' normalisers must agree with the API on every shared vector."""

import json
from pathlib import Path

import pytest

from normalizers import (
    Barcode,
    BarcodeError,
    Size,
    SizeError,
    brand_key,
    extract_size,
    fold_text,
    normalize_barcode,
    parse_size,
    tokenize,
)
from normalizers.gtin import expand_upc_e, gtin_check_digit
from normalizers.size import size_as_dict

VECTORS_FILE = Path(__file__).resolve().parents[2] / "contracts" / "normalization" / "vectors.json"
VECTORS = json.loads(VECTORS_FILE.read_text(encoding="utf-8"))


@pytest.mark.parametrize("vector", VECTORS["fold"], ids=lambda v: v["input"])
def test_fold(vector):
    assert fold_text(vector["input"]) == vector["output"]


@pytest.mark.parametrize("vector", VECTORS["tokenize"], ids=lambda v: v["input"])
def test_tokenize(vector):
    assert tokenize(vector["input"]) == vector["output"]


@pytest.mark.parametrize("vector", VECTORS["brandKeys"], ids=lambda v: v["input"])
def test_brand_key(vector):
    assert brand_key(vector["input"]) == vector["output"]


@pytest.mark.parametrize("vector", VECTORS["barcodes"], ids=lambda v: v["input"] or "<empty>")
def test_barcodes(vector):
    result = normalize_barcode(vector["input"])
    if vector["ok"]:
        assert result == Barcode(code=vector["code"], format=vector["format"], gtin=vector["gtin"])
    else:
        assert isinstance(result, BarcodeError)
        assert result.problem == vector["problem"]


@pytest.mark.parametrize("vector", VECTORS["sizes"], ids=lambda v: v["input"] or "<empty>")
def test_sizes(vector):
    result = parse_size(vector["input"])
    if vector["ok"]:
        assert isinstance(result, Size)
        expected = {key: value for key, value in vector.items() if key not in ("input", "ok")}
        assert size_as_dict(result) == expected
    else:
        assert isinstance(result, SizeError)
        assert result.problem == vector["problem"]


@pytest.mark.parametrize("vector", VECTORS["extractSize"], ids=lambda v: v["input"])
def test_extract_size(vector):
    result = extract_size(vector["input"])
    if vector["display"] is None:
        assert result is None
    else:
        assert result is not None
        assert result.size.display == vector["display"]
        assert result.rest == vector["rest"]


def test_check_digits_and_upc_e():
    assert gtin_check_digit("03600029145") == 2
    assert expand_upc_e("01234565") == "012345000065"
    assert expand_upc_e("01234566") is None


def test_error_messages_are_plain_words():
    error = normalize_barcode("212345678909")
    assert isinstance(error, BarcodeError)
    assert "in-store, coupon or variable-weight" in error.message
    size_error = parse_size("large")
    assert isinstance(size_error, SizeError)
    assert size_error.message.startswith("Use a size like")
