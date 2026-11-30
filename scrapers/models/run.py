"""A collection run handed out by the API (`POST /api/v1/scraping/runs/claim`)."""

from pydantic import BaseModel, ConfigDict, Field


class _ApiModel(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class RunInfo(_ApiModel):
    id: str
    trigger: str


class SourceInfo(_ApiModel):
    id: str
    name: str
    adapter_key: str = Field(alias="adapterKey")
    collection_method: str = Field(alias="collectionMethod")
    endpoint_url: str | None = Field(default=None, alias="endpointUrl")
    requests_per_minute: int = Field(alias="requestsPerMinute", ge=1)
    # Website collection obeys robots.txt; feeds and APIs follow their written agreement instead.
    obey_robots_txt: bool = Field(alias="obeyRobotsTxt")


class RetailerInfo(_ApiModel):
    id: str
    name: str
    country_code: str = Field(alias="countryCode")
    currency_code: str = Field(alias="currencyCode")
    timezone: str


class ClaimedRun(_ApiModel):
    run: RunInfo
    source: SourceInfo
    retailer: RetailerInfo
