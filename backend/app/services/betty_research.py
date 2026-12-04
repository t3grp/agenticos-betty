"""Pure steps of the BEE research chain: analyse, cross-check and brief. No I/O.

Each step consumes the guard's storable rows. An observation the guard withheld has no figure
and yields no finding, so a macro row without an integer `n` can never be cited. The cross-check
recomputes each figure from its observation rather than trusting the analyst's copy.
"""

import hashlib
from collections.abc import Mapping, Sequence

Row = dict[str, object]


def _derived_id(*parts: str) -> str:
    """A 32-hex id derived from its inputs, so a rerun of the same batch gives the same rows."""
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:32]


def _value_rows(observations: Sequence[Mapping[str, object]]) -> dict[str, Mapping[str, object]]:
    return {str(row["row_id"]): row for row in observations if row.get("figure_status") == "value"}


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


def brief(findings: Sequence[Mapping[str, object]]) -> list[Row]:
    """One draft brief over the given findings, with no figures in its text. Empty for none."""
    if not findings:
        return []
    ids = [str(finding["row_id"]) for finding in findings]
    return [
        {
            "row_id": _derived_id("brief", *ids),
            "summary": "Verified findings from this synthetic batch",
            "finding_ids": ids,
            "status": "draft",
        }
    ]
