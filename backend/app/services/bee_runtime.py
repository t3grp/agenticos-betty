"""Authenticated, default-off BEE payload ingress for one configured organization.

BETTY_BEE_WORKFLOWS_ENABLED must be exactly 1 and BETTY_BEE_ORGANIZATION_ID
must name the nonpersonal Betty organization. Staging neither fetches sources nor
publishes or executes a workflow. Import, publication and run admission continue
through the existing workflow APIs and their resource authorization.
"""

import json
import os
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, AuthorizationError, NotFoundError, ValidationError
from app.core.permissions import AuthContext, Perm
from app.repositories import organization as organization_repo
from app.schemas.bee_runtime import BeePayloadStageRead
from app.services import bee_stage

MAX_PAYLOAD_BYTES = 8 * 1024 * 1024


class BeePayloadTooLargeError(AppException):
    message = "The BEE payload exceeds the staging limit"
    code = "BEE_PAYLOAD_TOO_LARGE"
    status_code = 413


class BeeStageUnavailableError(AppException):
    message = "BEE staging is temporarily unavailable"
    code = "BEE_STAGE_UNAVAILABLE"
    status_code = 503


def _runtime_organization() -> UUID:
    """An exact opt-in and an explicit tenant pin; no default organization."""
    if os.environ.get("BETTY_BEE_WORKFLOWS_ENABLED") != "1":
        raise NotFoundError(message="BEE staging is not available", code="BEE_RUNTIME_UNAVAILABLE")
    try:
        return UUID(os.environ.get("BETTY_BEE_ORGANIZATION_ID", ""))
    except ValueError:
        raise NotFoundError(
            message="BEE staging is not available", code="BEE_RUNTIME_UNAVAILABLE"
        ) from None


def _validate_payload(payload: dict[str, Any]) -> None:
    """Bound the stored document and reject malformed shape without source details."""
    if (
        set(payload) - {"catalog", "pages"}
        or not isinstance(payload.get("catalog"), dict)
        or not isinstance(payload.get("pages", {}), dict)
    ):
        raise ValidationError(message="The BEE payload is malformed", code="BEE_PAYLOAD_MALFORMED")
    pages = payload.get("pages", {})
    if any(
        not isinstance(group, list) or any(not isinstance(page, dict) for page in group)
        for group in pages.values()
    ):
        raise ValidationError(message="The BEE payload is malformed", code="BEE_PAYLOAD_MALFORMED")
    try:
        encoded = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
    except TypeError, ValueError, RecursionError, UnicodeError:
        raise ValidationError(
            message="The BEE payload is malformed", code="BEE_PAYLOAD_MALFORMED"
        ) from None
    if len(encoded) > MAX_PAYLOAD_BYTES:
        raise BeePayloadTooLargeError()


async def stage_payload(
    db: AsyncSession, auth: AuthContext, payload: dict[str, Any]
) -> BeePayloadStageRead:
    """Stage for one hour under the authenticated organization, returning no source fields.

    Permission checks use the effective context so an issuer's role cannot widen
    a restricted API key. Intake and promotion retain all deterministic checks.
    """
    organization_id = _runtime_organization()
    if auth.organization_id != organization_id:
        raise NotFoundError(message="BEE staging is not available", code="BEE_RUNTIME_UNAVAILABLE")
    if not auth.has(Perm.TABLES_EDIT):
        raise AuthorizationError(message="You cannot stage BEE data in this organization")
    org = await organization_repo.get_by_id(db, organization_id)
    if org is None or org.is_personal:
        raise NotFoundError(message="BEE staging is not available", code="BEE_RUNTIME_UNAVAILABLE")
    _validate_payload(payload)
    now = datetime.now(UTC)
    try:
        ref = await bee_stage.stage_payload(db, auth, payload, now=now)
    except SQLAlchemyError:
        raise BeeStageUnavailableError() from None
    return BeePayloadStageRead(
        payload_ref=ref,
        checked_at=now,
        expires_at=now + bee_stage.DEFAULT_TTL,
        run_id=uuid4(),
    )
