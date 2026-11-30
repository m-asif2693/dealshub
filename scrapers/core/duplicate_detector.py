"""Drops exact duplicates within one run before they are sent (the API deduplicates across runs)."""

import hashlib
import json

from models.flyer import FlyerRecord
from models.offer import CandidateRecord


def content_key(record: CandidateRecord | FlyerRecord) -> str:
    """Hash of what makes a record what it is: not when it was read, nor which page listed an offer."""
    data = record.to_api()
    data.pop("observedAt", None)
    if isinstance(record, CandidateRecord):
        data.pop("url", None)
    return hashlib.sha256(json.dumps(data, sort_keys=True, default=str).encode("utf-8")).hexdigest()


def identity(record: CandidateRecord | FlyerRecord) -> str:
    """Offers and flyers have separate id spaces at a source."""
    return f"{'flyer' if isinstance(record, FlyerRecord) else 'offer'}:{record.external_id}"


class DuplicateDetector:
    def __init__(self) -> None:
        self._seen_ids: dict[str, str] = {}
        self.duplicates = 0

    def is_new(self, record: CandidateRecord | FlyerRecord) -> bool:
        """False when this exact record was already seen in the run (same id and content)."""
        key = content_key(record)
        if self._seen_ids.get(identity(record)) == key:
            self.duplicates += 1
            return False
        # A changed offer with an id seen before is sent: the API keeps the latest price.
        self._seen_ids[identity(record)] = key
        return True
