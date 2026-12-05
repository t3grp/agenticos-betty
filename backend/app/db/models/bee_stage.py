/data/.profile: line 29: /tmp/agenticos-ci-tools/bin/env: No such file or directory
"""BEE staged rows: one table's rows for one revision, held until they expire.

A workflow step hands on only an opaque ref to a batch, never the rows, so the rows stay out of
node outputs, errors and logs. A batch is bound to its organization and revision, and it expires.
Staging is written only by `bee.intake`; the write and pointer steps read it and refuse a ref that
is for another organization, another revision or past its expiry.
"""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class BeeStageBatch(Base):
    """One table's staged BEE rows for one revision."""

    __tablename__ = "bee_stage_batches"
    __table_args__ = (
        Index("ix_bee_stage_batches_organization_id", "organization_id"),
        Index("ix_bee_stage_batches_expires_at", "expires_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    revision: Mapped[str] = mapped_column(String(128), nullable=False)
    table_name: Mapped[str] = mapped_column(String(64), nullable=False)
    row_count: Mapped[int] = mapped_column(Integer, nullable=False)
    rows: Mapped[list] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def __repr__(self) -> str:
        return f"<BeeStageBatch {self.table_name} {self.revision} {self.row_count} rows>"
