"""Pure steps of the BEE research chain. No I/O; the nodes read and stage the rows.

Each step consumes the guard's storable rows. An observation the guard withheld has no figure and
yields no finding, so a macro row without an integer `n` can never be cited. The cross-check
recomputes each figure from its observation rather than trusting the analyst's copy. A brief is
released only with its full citation list: the guard drops an id list under its publish minimum,
and a brief that lost its citations is refused (`citation_withheld`), never published uncited.
"""

import hashlib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from app.services import betty_research_guard as guard

Row = dict[str, object]

RESEARCH_REVISION = "research-v1"
STAGE_OBSERVATIONS = "research_observations"
STAGE_RELEASED = "research_released"
STAGE_FINDINGS = "research_findings"
STAGE_CHECKED = "research_checked"
STAGE_CITED = "research_cited"
STAGE_BRIEFS = "research_briefs"


def _derived_id(*parts: str) -> str:
    """A 32-hex id derived from its inputs, so a rerun of the same batch gives the same rows."""
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:32]


def _value_rows(observations: Sequence[Mapping[str, object]]) -> dict[str, Mapping[str, object]]:
    return {str(row["row_id"]): row for row in observations if row.get("figure_status") == "value"}


def _is_count(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def withheld_reason(row: Mapping[str, object]) -> str:
    """Why the guard withheld a row, stated from the input row: no integer count, or a small one.

    The guard's own label for both is `small_count`; this names the case it cannot name.
    """
    return "small_count" if _is_count(row.get("n")) else "missing_count"


@dataclass(frozen=True)
class Release:
    """The guard's verdict on one batch of observations, with the reasons for withheld rows."""

    rows: list[Row]
    dropped: int
    withheld: dict[str, int] = field(default_factory=dict)


def release_observations(rows: Sequence[Mapping[str, object]]) -> Release:
    """Run the observations through the guard. Withheld rows keep no figure; blocked rows drop."""
    released = guard.publish_research_rows([dict(row) for row in rows], kind="observation")
    by_id = {str(row.get("row_id")): row for row in rows}
    withheld: dict[str, int] = {}
    for row in released:
        if row.get("figure_status") != "withheld":
            continue
        reason = withheld_reason(by_id.get(str(row.get("row_id")), {}))
        withheld[reason] = withheld.get(reason, 0) + 1
    return Release(rows=released, dropped=len(rows) - len(released), withheld=withheld)


def analyse(observations: Sequence[Mapping[str, object]]) -> list[Row]:
    """One draft finding per observation whose figure the guard released. Withheld rows give none."""
    findings: list[Row] = []
    for observation in _value_rows(observations).values():
        observation_id = str(observation["row_id"])
        finding: Row = {
            "row_id": _derived_id("finding", observation_id),
            "claim": "A count was observed in the synthetic sample",
            "figure": observation["raw_value"],
            "n": observation["n"],
            "unit": observation["unit"],
            "observation_ids": [observation_id],
            "status": "draft",
            "check_status": "pending",
        }
        for key in ("source_url", "retrieved_at", "content_sha256"):
            if key in observation:
                finding[key] = observation[key]
        findings.append(finding)
    return findings


def cross_check(
    findings: Sequence[Mapping[str, object]], observations: Sequence[Mapping[str, object]]
) -> list[Row]:
    """Recheck each finding against its own observation. Verified only when both figures match."""
    by_id = _value_rows(observations)
    checked: list[Row] = []
    for finding in findings:
        ids = finding.get("observation_ids")
        observation = by_id.get(str(ids[0])) if isinstance(ids, list) and len(ids) == 1 else None
        matches = (
            observation is not None
            and finding.get("figure") == observation.get("raw_value")
            and finding.get("n") == observation.get("n")
        )
        verdict = "verified" if matches else "disputed"
        checked.append(
            {
                **finding,
                "status": verdict,
                "check_status": verdict,
                "check_note": "Matches its observation" if matches else "Does not match",
            }
        )
    return checked


def verified_only(findings: Sequence[Mapping[str, object]]) -> list[Row]:
    """The findings the cross-check verified. A disputed or draft finding is never released."""
    return [dict(row) for row in findings if row.get("status") == "verified"]


@dataclass(frozen=True)
class BriefOutcome:
    """`ok` with the released briefs, or `refused` with a code and no brief at all."""

    status: str
    code: str
    rows: list[Row]
    cited: int


def publish_brief(findings: Sequence[Mapping[str, object]]) -> BriefOutcome:
    """Draft one brief over the cited findings and release it only with its full citation list."""
    if not findings:
        return BriefOutcome(status="ok", code="", rows=[], cited=0)
    ids = [str(row["row_id"]) for row in findings]
    draft: Row = {
        "row_id": _derived_id("brief", *ids),
        "summary": "Verified findings from this synthetic batch",
        "finding_ids": ids,
        "status": "draft",
    }
    released = guard.publish_research_rows(
        [draft], kind="brief", findings_by_id={str(row["row_id"]): dict(row) for row in findings}
    )
    if not released:
        return BriefOutcome(status="refused", code="brief_blocked", rows=[], cited=len(ids))
    if any("finding_ids" not in row for row in released):
        return BriefOutcome(status="refused", code="citation_withheld", rows=[], cited=len(ids))
    return BriefOutcome(status="ok", code="", rows=released, cited=len(ids))


def release_findings(rows: Sequence[Mapping[str, object]]) -> Release:
    """Run the verified findings through the guard. Anything not verified never reaches it."""
    verified = verified_only(rows)
    released = guard.publish_research_rows(verified, kind="finding")
    return Release(rows=released, dropped=len(verified) - len(released))
