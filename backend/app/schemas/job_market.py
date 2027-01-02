"""Schemas for the job market extractor's runs, postings and sources."""

from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.base import BaseSchema

JobMarketSourceLiteral = Literal["glassdoor", "linkedin"]


class JobMarketRunCreate(BaseModel):
    """Ask the worker to collect one source now."""

    model_config = ConfigDict(extra="forbid")

    source: JobMarketSourceLiteral


class JobMarketRunRead(BaseSchema):
    id: UUID
    source: str
    status: str
    requested_by_user_id: UUID | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    pages_fetched: int
    postings_found: int
    postings_saved: int
    error: str | None = None
    created_at: datetime


class JobMarketRunList(BaseModel):
    items: list[JobMarketRunRead]
    total: int


class JobMarketPostingRead(BaseSchema):
    id: UUID
    source: str
    source_job_id: str | None = None
    url: str
    title: str
    company: str | None = None
    location: str | None = None
    country_code: str
    salary_min: Decimal | None = None
    salary_max: Decimal | None = None
    currency: str | None = None
    employment_type: str | None = None
    posted_at: datetime | None = None
    description: str | None = None
    first_seen_at: datetime
    last_seen_at: datetime


class JobMarketPostingList(BaseModel):
    items: list[JobMarketPostingRead]
    total: int


class JobMarketSourceRead(BaseModel):
    """A source the extractor knows about, and whether this deployment can run it."""

    key: str
    label: str
    listing_url: str
    enabled: bool = Field(description="Operator allowed collection (JOB_MARKET_ENABLED).")
    configured: bool = Field(description="A CloakBrowser CDP endpoint is set.")
    active_run_id: UUID | None = None
