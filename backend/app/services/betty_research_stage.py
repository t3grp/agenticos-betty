"""Staged research batches, read and written under one organization and the research revision.

Each step reads its input through the ref it was given and stages its output as a new ref, so no
row reaches a run input, output, error or node record. Reads use `bee_stage.read`: another
organization's ref, an expired batch or a wrong table is refused, and the retention sweep deletes
expired batches.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.services import bee_stage
from app.services.betty_research import RESEARCH_REVISION


def parse_ref(value: str) -> uuid.UUID:
    """A ref as the node received it. A value that is not a UUID is refused as not found."""
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise bee_stage.StageRefError("STAGE_NOT_FOUND") from exc


async def read_rows(
    db: AsyncSession,
    *,
    organization_id: uuid.UUID,
    stage_ref: str,
    table: str,
    now: datetime,
) -> list[dict[str, Any]]:
    """The rows behind a research ref. Raises `bee_stage.StageRefError` for an unusable ref."""
    return await bee_stage.read(
        db,
        organization_id=organization_id,
        stage_ref=parse_ref(stage_ref),
        revision=RESEARCH_REVISION,
        table_name=table,
        now=now,
    )


async def stage_rows(
    db: AsyncSession,
    *,
    organization_id: uuid.UUID,
    table: str,
    rows: list[dict[str, Any]],
    now: datetime,
) -> str:
    """Hold `rows` for one hour and return their ref, as a string for the next node."""
    ref = await bee_stage.stage(
        db,
        organization_id=organization_id,
        revision=RESEARCH_REVISION,
        table_name=table,
        rows=rows,
        now=now,
    )
    return str(ref)
