"""Server-side research publication (#222). The only path to storable findings and briefs.

Nothing a graph or a stored row says is trusted. Both modes recompute from observations the node
loads itself, in the current organization, from a table whose schema was checked:

1. Observations pass through the real guard (kind="observation"); only storable, valued rows are used.
2. Corroboration: observations are grouped by claim identity (metric, country, period, unit). A group
   becomes a finding only with >= MIN_DISTINCT distinct pieces of underlying support, meaning distinct
   source-record lineage (a refetch or re-export of the same record is one piece of support, whatever its row ID
   or checksum). They must agree on the
   structured measure and the source. The finding carries the agreed SOURCE n; counts, sums and
   averages are never used as population n. Disagreement is review: no finding.
3. Identity is stable: a finding's row ID is derived from its claim identity, measure and support, so an
   unchanged rerun writes the same row, and identical support under new row IDs cannot make a new finding.
4. Revocation: when a stored finding is no longer corroborated (evidence changed, withdrawn or dropped
   by the guard), findings mode emits a revocation for it BEFORE any replacement. A partial write then
   leaves stale findings disputed, never verified.
5. Verification is server-owned: status "verified" is set only for findings built here. Stored
   status, check, privacy or figure flags are never read as evidence.
6. Briefs cite only findings this step recomputes AND that the stored table holds. Citations are
   deduplicated by underlying support.
7. Each mode passes its whole batch to the guard ONCE, so batch differencing sees every row.
Any guard error propagates; the node turns it into a failed step. Stdlib plus the guard only.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
from collections.abc import Mapping, Sequence

from app.services import betty_research_guard as guard

MIN_DISTINCT = 5
CLAIM = "Corroborated by collected observations; figures are in structured fields."
BRIEF_SUMMARY = "Daily research brief. Figures are in the structured finding fields."
REVOKED_NOTE = "superseded: evidence changed or withdrawn"
FINDING_GROUP_KEYS = ("period_start", "period_end", "unit")
BRIEF_GROUP_KEYS = ("brief_date",)
SINGAPORE = dt.timezone(dt.timedelta(hours=8))
GUARD_FIELDS = frozenset(guard.GUARD_OUTPUT_FIELDS)
LIST_KEYS = ("observation_ids", "finding_ids")
KEY_VERSION = 1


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


def _encoded(row: Mapping[str, object]) -> dict[str, object]:
    """Citation lists are stored as JSON text: the table's citation columns are long text."""
    out = dict(row)
    for key in LIST_KEYS:
        if isinstance(out.get(key), list):
            out[key] = json.dumps(out[key], ensure_ascii=False)
    return out


def stable_key(kind: str, organization_id: str, identity: Mapping[str, object]) -> str:
    """Stable row key: SHA-256 of canonical, versioned JSON, first 32 hex. Scoped to the organization.

    The key is the row's identity. Evidence revisions (support changes) are NOT part of it: a changed
    revision replaces the same row, so citations never multiply.
    """
    canonical = json.dumps({"v": KEY_VERSION, "org": organization_id, "kind": kind, **identity},
                           sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:32]


LINEAGE_FIELDS = ("source_group", "binding_key", "source_url", "as_of_month", "period_start", "period_end",
                  "metric", "country", "unit")


def _lineage(row: Mapping[str, object]) -> str | None:
    """Underlying support: the source record's lineage. Not the checksum, which covers fetch and export
    metadata and changes on a refetch. A row missing any lineage field has no support and is not counted."""
    values = [row.get(field) for field in LINEAGE_FIELDS]
    if any(v is None or v == "" for v in values):
        return None
    return json.dumps([str(v) for v in values], ensure_ascii=False)


def validated_observations(rows: Sequence[Mapping[str, object]]) -> list[dict]:
    """Observations the guard stores as valued rows. Graph-supplied guard fields are dropped first."""
    prepared = [_lists({k: v for k, v in r.items() if k not in GUARD_FIELDS}) for r in rows]
    stored = guard.publish_research_rows(prepared, kind="observation", batch_group_keys=None)
    return [dict(r) for r in stored if r.get("figure_status") == "value" and r.get("row_id")]


def corroborate(observations: Sequence[Mapping[str, object]],
                organization_id: str = "") -> tuple[list[dict], list[dict]]:
    """Finding candidates (stable row IDs, verified status) and review records for disagreement."""
    pairs, reviews = _corroborate(observations, organization_id)
    return [candidate for candidate, _support_set in pairs], reviews


def _corroborate(observations: Sequence[Mapping[str, object]],
                 organization_id: str) -> tuple[list[tuple[dict, frozenset]], list[dict]]:
    """As corroborate, each candidate paired with its underlying support (its distinct lineages)."""
    groups: dict[tuple, list[Mapping[str, object]]] = {}
    for obs in observations:
        if obs.get("figure_status") != "value" or _lineage(obs) is None:
            continue
        key = (obs.get("metric"), obs.get("country"), obs.get("period_start"),
               obs.get("period_end"), obs.get("unit"))
        groups.setdefault(key, []).append(obs)
    candidates: list[tuple[dict, frozenset]] = []
    reviews: list[dict] = []
    for key, members in groups.items():
        distinct: dict[str, Mapping[str, object]] = {}
        for row in sorted(members, key=lambda r: str(r["row_id"])):
            distinct.setdefault(_lineage(row), row)
        if len(distinct) < MIN_DISTINCT:
            continue
        rows = [distinct[s] for s in sorted(distinct)]
        measures = {(r.get("figure"), r.get("n"), r.get("raw_value")) for r in members}
        bindings = {r.get("binding_key") for r in members}
        if len(measures) != 1 or len(bindings) != 1:
            reviews.append({"reason": "disagreement", "distinct": len(distinct)})
            continue
        figure, n, raw = next(iter(measures))
        binding_key = next(iter(bindings))
        first = rows[0]
        metric, country, period_start, period_end, unit = key
        candidates.append(({
            "row_id": stable_key("finding", organization_id, {
                "metric": metric, "country": country, "period_start": period_start,
                "period_end": period_end, "unit": unit, "binding_key": binding_key,
            }),
            "claim": CLAIM,
            "period_start": first.get("period_start"), "period_end": first.get("period_end"),
            "unit": first.get("unit"), "figure": figure, "raw_value": raw, "n": n,
            "observation_ids": sorted(str(r["row_id"]) for r in rows),
            "source_url": first.get("source_url"), "binding_key": binding_key,
            "retrieved_at": first.get("retrieved_at"), "exported_at": first.get("exported_at"),
            "content_sha256": first.get("content_sha256"), "checksum_sha256": first.get("checksum_sha256"),
            "status": "verified", "check_status": "verified", "check_note": "corroborated",
        }, frozenset(distinct)))
    return candidates, reviews


def _when(today: str | None) -> str:
    return today or dt.datetime.now(SINGAPORE).date().isoformat()


def publish_findings(observations: Sequence[Mapping[str, object]], stored_findings: Sequence[Mapping[str, object]],
                     *, organization_id: str) -> list[dict]:
    """Rows to write, revocations first: stored findings no longer corroborated, then the guard's findings.

    One guard call for the whole batch. Output is empty only when nothing is stored and nothing is corroborated.
    """
    candidates, _reviews = corroborate(validated_observations(observations), organization_id)
    stored_findings = [_lists(f) for f in stored_findings]  # decode citation text on read; flags unused
    stored_rows: list[dict] = []
    if candidates:
        prepared = [{k: v for k, v in row.items() if k not in GUARD_FIELDS} for row in candidates]
        stored_rows = guard.publish_research_rows(prepared, kind="finding", batch_group_keys=FINDING_GROUP_KEYS)
    current = {str(r["row_id"]) for r in stored_rows}
    revocations = [
        {"row_id": str(f["row_id"]), "status": "disputed", "check_status": "disputed", "check_note": REVOKED_NOTE}
        for f in stored_findings if f.get("row_id") and str(f["row_id"]) not in current
    ]
    return [_encoded(r) for r in revocations] + [_encoded(r) for r in stored_rows]


def publish_briefs(observations: Sequence[Mapping[str, object]], stored_findings: Sequence[Mapping[str, object]],
                   *, organization_id: str, today: str | None = None) -> list[dict]:
    """A brief citing only findings recomputed here from observations AND present in the stored findings."""
    pairs, _reviews = _corroborate(validated_observations(observations), organization_id)
    support_of = {c["row_id"]: support for c, support in pairs}
    candidates = [c for c, _support in pairs]
    # A stored row counts as present unless it is marked disputed. Stored flags are only read to deny.
    stored_ids = {str(f["row_id"]) for f in stored_findings
                  if f.get("row_id") and f.get("status") != "disputed" and f.get("check_status") != "disputed"}
    prepared = [{k: v for k, v in c.items() if k not in GUARD_FIELDS}
                for c in candidates if c["row_id"] in stored_ids]
    if not prepared:
        raise guard.ResearchGuardError("Briefs need current findings that are stored in this batch")
    checked = guard.publish_research_rows(prepared, kind="finding", batch_group_keys=FINDING_GROUP_KEYS)
    by_support: dict[frozenset, dict] = {}
    for row in checked:
        if row.get("status") == "verified" and row.get("privacy_status") == "pass" \
                and row.get("figure_status") == "value":
            by_support.setdefault(support_of[row["row_id"]], row)  # one citation per underlying support
    cited = list(by_support.values())
    if not cited:
        raise guard.ResearchGuardError("No finding in this batch can be cited")
    by_id = {str(r["row_id"]): r for r in cited}
    brief_date = _when(today)
    brief = {
        "row_id": stable_key("brief", organization_id, {"brief_date": brief_date, "source_group": "daily"}),
        "brief_date": brief_date,
        "source_group": "daily",
        "summary": BRIEF_SUMMARY,
        "finding_ids": sorted(by_id),
        "status": "draft",
    }
    out = guard.publish_research_rows([brief], kind="brief", findings_by_id=by_id,
                                      batch_group_keys=BRIEF_GROUP_KEYS)
    if any("finding_ids" not in row for row in out):
        raise guard.ResearchGuardError("A brief must keep its finding citations")
    return [_encoded(r) for r in out]
