"""Admin-managed Betty viewer scopes and the current member's own entitlement."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

ScopeValue = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]


class BettyViewerScopeUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role_code: Literal["viewer", "admin"]
    country_scopes: list[ScopeValue] = Field(max_length=100)
    industry_scopes: list[ScopeValue] = Field(max_length=100)
    role_family_scopes: list[ScopeValue] = Field(max_length=100)
    feature_scopes: list[ScopeValue] = Field(max_length=100)
    environment_scopes: list[ScopeValue] = Field(min_length=1, max_length=100)
    field_redaction_policy: Literal["admin", "aggregate_only", "default_deny", "scoped_detail"]
    export_policy: Literal["enabled", "disabled"]

    @field_validator(
        "country_scopes",
        "industry_scopes",
        "role_family_scopes",
        "feature_scopes",
        "environment_scopes",
    )
    @classmethod
    def _normalized_unique_scopes(cls, values: list[str]) -> list[str]:
        normalized = [value.strip().casefold() for value in values]
        if len(normalized) != len(set(normalized)):
            raise ValueError("Scope values must be unique, ignoring case")
        return normalized


DetailScalar = str | int | float | bool | None


class BettyDetailGroup(BaseModel):
    """One country group of a detail view; a group under five eligible records is never sent."""

    group: str | None
    items: list[dict[str, DetailScalar]]


class BettyDetailRead(BaseModel):
    feature: str
    groups: list[BettyDetailGroup]


class BettyViewerScopeRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    organization_id: UUID
    user_id: UUID
    role_code: Literal["viewer", "admin"]
    country_scopes: list[str]
    industry_scopes: list[str]
    role_family_scopes: list[str]
    feature_scopes: list[str]
    environment_scopes: list[str]
    field_redaction_policy: str
    export_policy: str
    created_at: datetime
    updated_at: datetime | None
