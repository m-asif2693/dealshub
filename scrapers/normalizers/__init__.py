"""Product normalisers shared with the API (contracts/normalization/vectors.json).

Collectors normalise what they read (barcodes, sizes, brand keys) before submitting records, so
the API and the collectors always agree on what "the same product" means.
"""

from normalizers.gtin import Barcode, BarcodeError, normalize_barcode
from normalizers.size import ExtractedSize, Size, SizeError, extract_size, parse_size
from normalizers.text import brand_key, fold_text, tokenize

__all__ = [
    "Barcode",
    "BarcodeError",
    "ExtractedSize",
    "Size",
    "SizeError",
    "brand_key",
    "extract_size",
    "fold_text",
    "normalize_barcode",
    "parse_size",
    "tokenize",
]
