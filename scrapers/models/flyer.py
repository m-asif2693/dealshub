"""The weekly flyer format sent to the API (`kind: "flyer"` records, spec 11).

Mirrors `collectedFlyerSchema` in `backend/src/modules/collection/ingestion.validation.ts`. A flyer
carries its details and the link to the original; collectors never send page images (staff add
them where the source's permission allows it). Flyers are sent before the offers printed in them.
"""

from datetime import UTC, date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator

from models.offer import Scope

#: Weekly and bi-weekly flyers; monthly catalogues at most (same limit as the API).
MAX_FLYER_DAYS = 45


class FlyerRecord(BaseModel):
    """One flyer as read from a source, normalised and validated."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, populate_by_name=True)

    kind: Literal["flyer"] = "flyer"
    external_id: str = Field(alias="externalId", min_length=1, max_length=200)
    title: str = Field(min_length=3, max_length=120)
    url: HttpUrl
    document_url: HttpUrl | None = Field(default=None, alias="documentUrl")
    start_date: date = Field(alias="startDate")
    expiry_date: date = Field(alias="expiryDate")
    scope: Scope
    external_store_id: str | None = Field(default=None, alias="externalStoreId", max_length=64)
    city_code: str | None = Field(default=None, alias="cityCode", max_length=40)
    region_code: str | None = Field(default=None, alias="regionCode", max_length=10)
    observed_at: datetime = Field(alias="observedAt")

    @field_validator("observed_at")
    @classmethod
    def _aware(cls, value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=UTC)

    @model_validator(mode="after")
    def _consistent(self) -> "FlyerRecord":
        if self.scope == "store" and not self.external_store_id:
            raise ValueError("store flyers need externalStoreId")
        if self.scope == "city" and not self.city_code:
            raise ValueError("city flyers need cityCode")
        if self.scope == "region" and not self.region_code:
            raise ValueError("region flyers need regionCode")
        if self.expiry_date < self.start_date:
            raise ValueError("the flyer ends before it starts")
        if (self.expiry_date - self.start_date).days > MAX_FLYER_DAYS:
            raise ValueError(f"a flyer runs for at most {MAX_FLYER_DAYS} days")
        return self

    def to_api(self) -> dict[str, object]:
        """JSON for the API (camelCase, no empty fields)."""
        return self.model_dump(mode="json", by_alias=True, exclude_none=True)
