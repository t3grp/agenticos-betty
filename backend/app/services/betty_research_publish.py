"""The research publication step: the only path from workflow rows to storable research rows (#222).

Everything a graph supplies is untrusted input here:
- guard-owned fields (figure_status, withheld_reason, privacy_status) are dropped, so no pass
  flag from the graph is ever stored;
- a new row gets an opaque row ID from the server, and a brief gets its date from the server
  (Singapore date) - never from the graph;
- held names load server-side inside publish_research_rows; nothing here accepts them;
- only the rows that the guard lets through are returned. Any guard error propagates, so no
  write or notification runs downstream.

Stdlib only apart from the guard module, so it can be exercised without the app's dependencies.
"""

from __future__ import annotations

import datetime as dt
import json
import uuid
from collections.abc import Mapping, Sequence

from app.services import betty_research_guard as guard

FINDING_GROUP_KEYS = ("period_start", "period_end", "unit")
BRIEF_GROUP_KEYS = ("brief_date",)
SINGAPORE = dt.timezone(dt.timedelta(hours=8))
KINDS = ("finding", "brief")


def drop_guard_owned(row: Mapping[str, object]) -> dict[str, object]:
    """A copy of the row without any field the guard owns. Graph input never sets these."""
    return {key: value for key, value in row.items() if key not in guard.GUARD_OUTPUT_FIELDS}


LIST_KEYS = ("observation_ids", "finding_ids")


def parse_list_fields(row: Mapping[str, object]) -> dict[str, object]:
    """ID-list fields as lists. The table stores them as JSON text; the guard reads real lists.

    A value that is not a JSON list is left as it is, and the guard then refuses the row.
    """
    out = dict(row)
    for key in LIST_KEYS:
        value = out.get(key)
        if isinstance(value, str):
            try:
                parsed = json.loads(value)
            except ValueError:
                continue
            if isinstance(parsed, list):
                out[key] = parsed
    return out


def stamp_new_rows(
    rows: Sequence[Mapping[str, object]], *, kind: str, today: str
) -> list[dict[str, object]]:
    """Server-stamp each new row: a fresh opaque row ID, and for a brief the server's date."""
    stamped: list[dict[str, object]] = []
    for row in rows:
        clean = parse_list_fields(drop_guard_owned(row))
        clean["row_id"] = uuid.uuid4().hex
        if kind == "brief":
            clean["brief_date"] = today
        stamped.append(clean)
    return stamped


def publish(
    rows: Sequence[Mapping[str, object]],
    *,
    kind: str,
    findings: Sequence[Mapping[str, object]] = (),
    stamp: bool = True,
    today: str | None = None,
) -> list[dict[str, object]]:
    """The storable rows among `rows`, as the guard returns them. Raises on any guard error.

    `stamp=True` is for new rows (analyst findings, a brief). `stamp=False` is for re-reviewing
    stored rows: their IDs are kept, and only the guard-owned fields are removed before review.
    A brief must cite stored findings of the same batch; with none, it fails closed.
    """
    if kind not in KINDS:
        raise guard.ResearchGuardError("Unknown research row kind")
    if kind == "brief" and not findings:
        raise guard.ResearchGuardError("Briefs need the stored findings of the same batch")
    when = today or dt.datetime.now(SINGAPORE).date().isoformat()
    prepared = (
        stamp_new_rows(rows, kind=kind, today=when)
        if stamp
        else [parse_list_fields(drop_guard_owned(row)) for row in rows]
    )
    findings_by_id = (
        {str(row["row_id"]): parse_list_fields(row) for row in findings if row.get("row_id")}
        if kind == "brief"
        else None
    )
    group_keys = FINDING_GROUP_KEYS if kind == "finding" else BRIEF_GROUP_KEYS
    return publish_guarded(prepared, kind=kind, findings_by_id=findings_by_id, group_keys=group_keys)


def publish_guarded(
    prepared: list[dict[str, object]],
    *,
    kind: str,
    findings_by_id: Mapping[str, Mapping[str, object]] | None,
    group_keys: Sequence[str],
) -> list[dict[str, object]]:
    """The one call into the guard. Held names are loaded inside it, server-side."""
    return guard.publish_research_rows(
        prepared,
        kind=kind,  # type: ignore[arg-type]
        findings_by_id=findings_by_id,
        batch_group_keys=tuple(group_keys),
    )
