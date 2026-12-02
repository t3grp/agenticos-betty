"""Who may have written a research observation (#222). Stdlib only.

Approvals are server configuration, never graph input and never display names:
- BETTY_RESEARCH_COLLECTOR_USER_IDS: comma-separated member UUIDs approved as collector principals (required);
- BETTY_RESEARCH_COLLECTOR_SOURCE_IDS: comma-separated source IDs (agent, workflow or API key) approved as
  the origin of writes (optional; when set, every record's creating and latest source must be one of them).

A record is trusted only when its creator AND its latest editor are approved principals. The table stamps
updated_by equal to created_by on insert, so an untouched record is checked on its creator alone, and an
edited one on its latest editor. A missing or unknown author fails closed.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

USERS_ENV = "BETTY_RESEARCH_COLLECTOR_USER_IDS"
SOURCES_ENV = "BETTY_RESEARCH_COLLECTOR_SOURCE_IDS"


@dataclass(frozen=True)
class Approved:
    users: frozenset[str]
    source_ids: frozenset[str]


def _ids(raw: str) -> frozenset[str]:
    return frozenset(part.strip().lower() for part in raw.split(",") if part.strip())


def approved_from_env() -> Approved | None:
    """The approved principals, or None when no collector principal is configured (fail closed)."""
    users = _ids(os.environ.get(USERS_ENV, ""))
    if not users:
        return None
    return Approved(users=users, source_ids=_ids(os.environ.get(SOURCES_ENV, "")))


def _norm(value: object) -> str | None:
    return str(value).lower() if value else None


def author_refusal(record: Mapping[str, object], approved: Approved) -> str | None:
    """Why this record's writers are not trusted, or None when they are.

    `record` carries created_by, updated_by (UUID or None) and created_source, updated_source (mappings with
    an `id` key, or None). Display names are never read.
    """
    created_by = _norm(record.get("created_by"))
    if created_by is None or created_by not in approved.users:
        return "creator is not an approved collector"
    updated_by = _norm(record.get("updated_by"))
    if updated_by is None or updated_by not in approved.users:
        return "latest editor is not an approved collector"
    if approved.source_ids:
        for key in ("created_source", "updated_source"):
            source = record.get(key)
            source_id = _norm(source.get("id")) if isinstance(source, Mapping) else None
            if source_id is None or source_id not in approved.source_ids:
                return f"{key} is not an approved source"
    return None
