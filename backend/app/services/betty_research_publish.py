"""Server-side research publication (#222). The only path to storable findings and briefs.

Nothing a graph supplies is trusted. The adapter works from rows it loads itself, in the current
organization (see the node), and:
1. validates observations through the real guard (kind="observation"); only storable, valued
   observations are used;
2. corroborates: groups distinct validated observations by claim identity (metric, country,
   period, unit). A group becomes a finding only with >= MIN_DISTINCT distinct observation IDs that
   agree on the structured measure (figure, source n, raw value) and source (source_url, binding_key).
   The finding carries the agreed SOURCE n. Counts, sums and averages are never taken as population n,
   and the number of observations is never a count. Disagreement goes to review: no finding;
3. sets verification server-side: status and check_status are "verified" only for findings this
   step built from validated evidence. Graph-supplied verification or pass flags are dropped;
4. passes the whole publication batch to publish_research_rows ONCE, so batch differencing sees every
   row, not each foreach item. Returns only the rows the guard lets through.
Briefs cite only stored findings that are verified, pass and valued, as loaded by the node.
Any guard error propagates; the node turns it into a failed step.
Stdlib plus the guard module only.
"""

from __future__ import annotations

import datetime as dt
import json
import uuid
from collections.abc import Mapping, Sequence

from app.services import betty_research_guard as guard

MIN_DISTINCT = 5
CLAIM = "Corroborated by collected observations; figures are in structured fields."
BRIEF_SUMMARY = "Daily research brief. Figures are in the structured finding fields."
FINDING_GROUP_KEYS = ("period_start", "period_end", "unit")
BRIEF_GROUP_KEYS = ("brief_date",)
SINGAPORE = dt.timezone(dt.timedelta(hours=8))
SERVER_OWNED = frozenset({"status", "check_status", "check_note", "privacy_status", "figure_status",
                          "withheld_reason"})
LIST_KEYS = ("observation_ids", "finding_ids")


def _lists(row: Mapping[str, object]) -> dict[str, object]:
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


def validated_observations(rows: Sequence[Mapping[str, object]], *, today: str | None = None) -> list[dict]:
    """Observations that the guard stores as valued rows. Collector rows keep their IDs."""
    prepared = [_lists({k: v for k, v in r.items() if k not in guard.GUARD_OUTPUT_FIELDS}) for r in rows]
    stored = guard.publish_research_rows(prepared, kind="observation", batch_group_keys=None)
    return [dict(r) for r in stored if r.get("figure_status") == "value" and r.get("row_id")]


def corroborate(observations: Sequence[Mapping[str, object]]) -> tuple[list[dict], list[dict]]:
    """Finding candidates from validated observations, and review records for disagreement."""
    groups: dict[tuple, dict[str, Mapping[str, object]]] = {}
    for obs in observations:
        if obs.get("figure_status") != "value":
            continue
        key = (obs.get("metric"), obs.get("country"), obs.get("period_start"),
               obs.get("period_end"), obs.get("unit"))
        groups.setdefault(key, {})[str(obs["row_id"])] = obs  # distinct IDs only
    candidates: list[dict] = []
    reviews: list[dict] = []
    for key, members in groups.items():
        if len(members) < MIN_DISTINCT:
            continue
        rows = [members[rid] for rid in sorted(members)]
        measures = {(r.get("figure"), r.get("n"), r.get("raw_value")) for r in rows}
        sources = {(r.get("source_url"), r.get("binding_key")) for r in rows}
        if len(measures) != 1 or len(sources) != 1:
            reviews.append({"reason": "disagreement", "distinct": len(rows)})
            continue
        figure, n, raw = next(iter(measures))
        source_url, binding_key = next(iter(sources))
        first = rows[0]
        candidates.append({
            "claim": CLAIM,
            "period_start": first.get("period_start"), "period_end": first.get("period_end"),
            "unit": first.get("unit"), "figure": figure, "raw_value": raw, "n": n,
            "observation_ids": [str(r["row_id"]) for r in rows],
            "source_url": source_url, "binding_key": binding_key,
            "retrieved_at": first.get("retrieved_at"), "exported_at": first.get("exported_at"),
            "content_sha256": first.get("content_sha256"), "checksum_sha256": first.get("checksum_sha256"),
            "status": "verified", "check_status": "verified", "check_note": "corroborated",
        })
    return candidates, reviews


def _when(today: str | None) -> str:
    return today or dt.datetime.now(SINGAPORE).date().isoformat()


def publish_findings(observations: Sequence[Mapping[str, object]], *, today: str | None = None) -> list[dict]:
    """Storable findings from loaded observations. One guard call for the whole batch."""
    valid = validated_observations(observations, today=today)
    candidates, _reviews = corroborate(valid)
    if not candidates:
        return []
    prepared = []
    for row in candidates:
        clean = {k: v for k, v in row.items() if k not in guard.GUARD_OUTPUT_FIELDS}
        clean["row_id"] = uuid.uuid4().hex
        prepared.append(clean)
    return guard.publish_research_rows(prepared, kind="finding", batch_group_keys=FINDING_GROUP_KEYS)


def publish_briefs(findings: Sequence[Mapping[str, object]], *, today: str | None = None) -> list[dict]:
    """A brief citing only loaded findings that are verified, pass and valued. One guard call."""
    cited = [
        _lists(f) for f in findings
        if f.get("status") == "verified" and f.get("privacy_status") == "pass"
        and f.get("figure_status") == "value" and f.get("row_id")
    ]
    if not cited:
        raise guard.ResearchGuardError("Briefs need the stored findings of the same batch")
    by_id = {str(f["row_id"]): f for f in cited}
    brief = {
        "row_id": uuid.uuid4().hex,
        "brief_date": _when(today),
        "source_group": "daily",
        "summary": BRIEF_SUMMARY,
        "finding_ids": sorted(by_id),
        "status": "draft",
    }
    out = guard.publish_research_rows([brief], kind="brief", findings_by_id=by_id,
                                      batch_group_keys=BRIEF_GROUP_KEYS)
    # The guard drops an ID list under five entries. A brief whose citations are dropped is not auditable.
    if any("finding_ids" not in row for row in out):
        raise guard.ResearchGuardError("A brief must keep its finding citations")
    return out
