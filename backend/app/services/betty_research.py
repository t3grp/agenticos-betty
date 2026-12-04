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


def value_observations(
    released: Sequence[Mapping[str, object]],
) -> dict[str, Mapping[str, object]]:
    """The observations the guard released with a figure, keyed by row id. Withheld rows are out."""
    return _value_rows(released)


def analyst_findings(
    answer: Sequence[Mapping[str, object]], released: Sequence[Mapping[str, object]]
) -> list[Row]:
    """Turn the analyst model's answer into draft findings, keeping only what the batch supports.

    An answer that cites an observation the guard did not release with a figure, or that states
    a count other than the observation's own `n`, is dropped. The claim text is the model's and is
    checked by the privacy review, not here.
    """
    by_id = value_observations(released)
    findings: list[Row] = []
    for item in answer:
        observation = by_id.get(str(item.get("observation_id")))
        if observation is None or item.get("n") != observation.get("n"):
            continue
        observation_id = str(observation["row_id"])
        finding: Row = {
            "row_id": _derived_id("finding", observation_id),
            "claim": item.get("claim"),
            "figure": item.get("figure"),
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


def cited_observations(
    findings: Sequence[Mapping[str, object]], released: Sequence[Mapping[str, object]]
) -> dict[str, list[dict[str, object]]]:
    """What the cross-checker is shown: each cited observation's count, figure and unit, and each
    finding's id with the observation it cites. No claim and no figure from the analyst."""
    by_id = value_observations(released)
    observations: dict[str, dict[str, object]] = {}
    pairs: list[dict[str, object]] = []
    for finding in findings:
        ids = finding.get("observation_ids")
        if not (isinstance(ids, list) and len(ids) == 1 and str(ids[0]) in by_id):
            continue
        observation = by_id[str(ids[0])]
        observations[str(ids[0])] = {
            "observation_id": str(ids[0]),
            "n": observation.get("n"),
            "figure": observation.get("raw_value"),
            "unit": observation.get("unit"),
        }
        pairs.append({"row_id": str(finding["row_id"]), "observation_id": str(ids[0])})
    if not pairs:
        return {}
    return {"observations": list(observations.values()), "findings": pairs}


def cross_check_verdicts(
    verdicts: Sequence[Mapping[str, object]],
    findings: Sequence[Mapping[str, object]],
    released: Sequence[Mapping[str, object]],
) -> list[Row]:
    """Mark each finding verified only when the cross-checker recomputed it from its observation.

    The checker sees the observations and the figures, never the analyst's claim. A finding with
    no verdict, or whose recomputed figure or count differs from the observation, is disputed.
    The check is fail closed: a missing or malformed verdict never verifies a finding.
    """
    by_id = value_observations(released)
    by_finding = {str(v.get("row_id")): v for v in verdicts}
    checked: list[Row] = []
    for finding in findings:
        ids = finding.get("observation_ids")
        observation = by_id.get(str(ids[0])) if isinstance(ids, list) and len(ids) == 1 else None
        verdict = by_finding.get(str(finding.get("row_id")), {})
        # The analyst's own figure must also equal the observation: a correct checker does not
        # verify a finding whose claimed figure the observation does not carry.
        matches = (
            observation is not None
            and finding.get("figure") == observation.get("raw_value")
            and verdict.get("recomputed_figure") == observation.get("raw_value")
            and verdict.get("recomputed_n") == observation.get("n")
        )
        outcome = "verified" if matches else "disputed"
        checked.append(
            {
                **finding,
                "status": outcome,
                "check_status": outcome,
                "check_note": "Recomputed from its observation" if matches else "Not recomputed",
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
        "summary": "Verified findings from this batch are listed by id",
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
