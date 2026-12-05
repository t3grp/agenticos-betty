"""BEE staging accepts a payload and returns only opaque execution metadata."""

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import Field

from app.schemas.base import BaseSchema


class BeePayloadStageCreate(BaseSchema):
    """The catalog/pages document consumed by bee.intake, never workflow run input.

    Values stay untyped at this boundary so validation errors cannot echo nested
    source keys. The service validates the shape with fixed refusal messages.
    """

    payload: dict[str, Any] = Field(repr=False)


class BeePayloadStageRead(BaseSchema):
    """Use payload_ref, checked_at and run_id as the existing workflow run input."""

    payload_ref: UUID
    checked_at: datetime
    expires_at: datetime
    run_id: UUID
