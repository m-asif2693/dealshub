"""The offer format sent to the API (`POST /api/v1/scraping/runs/{id}/records`).

Mirrors `backend/src/modules/collection/ingestion.validation.ts`. The API validates everything
again; validating here lets a collector report bad records without sending them.
"""

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator

PRICE_PATTERN = r"^\d{1,6}(\.\d{1,4})?$"

Scope = Literal["store", "city", "region", "national"]
PromotionType = Literal["sale", "multi_buy", "member_price"]
PriceUnit = Literal["item", "kg", "lb"]


class ProductRef(BaseModel):
    """How the source describes the product (matched to the catalogue by the API)."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    external_product_id: str | None = Field(default=None, alias="externalProductId", max_length=200)
    name: str = Field(min_length=2, max_length=300)
    brand: str | None = Field(default=None, max_length=120)
    size: str | None = Field(default=None, max_length=60)
    barcode: str | None = Field(default=None, max_length=20)


class CandidateRecord(BaseModel):
    """One offer as read from a source, normalised and validated."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, populate_by_name=True)

    external_id: str = Field(alias="externalId", min_length=1, max_length=200)
    product: ProductRef
    scope: Scope
    external_store_id: str | None = Field(default=None, alias="externalStoreId", max_length=64)
    city_code: str | None = Field(default=None, alias="cityCode", max_length=40)
    region_code: str | None = Field(default=None, alias="regionCode", max_length=10)
    promotion_type: PromotionType = Field(default="sale", alias="promotionType")
    price_unit: PriceUnit | None = Field(default=None, alias="priceUnit")
    regular_price: str | None = Field(default=None, alias="regularPrice", pattern=PRICE_PATTERN)
    sale_price: str = Field(alias="salePrice", pattern=PRICE_PATTERN)
    multi_buy_quantity: int | None = Field(default=None, alias="multiBuyQuantity", ge=2, le=99)
    currency_code: Literal["CAD", "USD"] = Field(alias="currencyCode")
    title: str | None = Field(default=None, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    conditions: str | None = Field(default=None, max_length=200)
    start_date: date | None = Field(default=None, alias="startDate")
    expiry_date: date | None = Field(default=None, alias="expiryDate")
    url: HttpUrl
    #: The source's id of the flyer the offer is printed in (the flyer is sent first).
    flyer_id: str | None = Field(default=None, alias="flyerId", max_length=200)
    flyer_page: int | None = Field(default=None, alias="flyerPage", ge=1, le=500)
    observed_at: datetime = Field(alias="observedAt")

    @field_validator("observed_at")
    @classmethod
    def _aware(cls, value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=UTC)

    @model_validator(mode="after")
    def _consistent(self) -> "CandidateRecord":
        if self.scope == "store" and not self.external_store_id:
            raise ValueError("store offers need externalStoreId")
        if self.scope == "city" and not self.city_code:
            raise ValueError("city offers need cityCode")
        if self.scope == "region" and not self.region_code:
            raise ValueError("region offers need regionCode")
        if self.promotion_type == "multi_buy" and not self.multi_buy_quantity:
            raise ValueError("multi-buy offers need multiBuyQuantity")
        if self.promotion_type == "member_price" and not self.conditions:
            raise ValueError("member prices need conditions (who gets the price)")
        if Decimal(self.sale_price) <= 0:
            raise ValueError("the sale price must be positive")
        if self.start_date and self.expiry_date and self.expiry_date < self.start_date:
            raise ValueError("the offer ends before it starts")
        if self.flyer_page is not None and not self.flyer_id:
            raise ValueError("a flyer page needs the flyer id")
        return self

    def to_api(self) -> dict[str, object]:
        """JSON for the API (camelCase, no empty fields)."""
        return self.model_dump(mode="json", by_alias=True, exclude_none=True)
