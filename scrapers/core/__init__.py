"""Shared, retailer-agnostic scraping infrastructure.

Phase 1 provides configuration and an API health check. Phase 5 adds the base scraper,
scraper manager, validators, normalizers and duplicate detection described in
docs/DATA_COLLECTION.md. Retailer-specific logic never lives in this package.
"""
