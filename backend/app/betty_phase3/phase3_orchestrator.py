"""Betty Phase 3: orchestrator (implemented, synthetic only).

Pure Python, no external calls, no client/private data, no secrets.
Hard rule: agents draft; named owner roles sign off. There is no autonomous
commit path -- ``commit`` refuses anything not signed off by its named
owner with timestamp and rationale, and ``orchestrate`` only ever produces
a draft brief.

Sequence: validate -> apply accepted rules only -> three reconciliations ->
route exceptions to owners -> assemble draft brief with per-figure
provenance -> decision-log entries stay draft until owner sign-off.
"""

import logging
import re
from dataclasses import dataclass, field
from enum import Enum

logger = logging.getLogger(__name__)

PILOT_RPS = frozenset({"SAP", "Oracle"})
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
# Spine totals the reconciliations read. Missing revenue key => placeholder.
SPINE_KEYS = (
    "revenue_supported_fte",
    "official_atp_fte",
    "ambition_fte",
    "rp_line_fte",
    "skill_demand_fte",
)


class CommitmentState(Enum):
    DRAFT = "draft"
    SIGNED_OFF = "signed_off"
    REJECTED = "rejected"


@dataclass(frozen=True)
class Rule:
    rule_id: str
    description: str
    input_fields: tuple[str, ...]
    logic: str
    example_sap_line: str
    example_oracle_line: str
    owner: str
    accepted: bool
    date: str

    def __post_init__(self) -> None:
        if not self.rule_id or not self.owner or not self.date:
            raise ValueError("rule_id, owner and date are required (versioned rules)")
        if not isinstance(self.accepted, bool):
            raise TypeError("accepted must be boolean (accepted Y/N)")


@dataclass
class DecisionLogEntry:
    decision_id: str
    spine_ref: str
    owner: str
    state: CommitmentState = CommitmentState.DRAFT
    sign_off: str = ""
    timestamp: str = ""
    rationale: str = ""


@dataclass
class Reconciliation:
    name: str
    matched_total: float
    unmatched_total: float
    variance_pct: float
    exceptions: list[str] = field(default_factory=list)


@dataclass
class Brief:
    rp: str
    month: str
    reconciliations: list[Reconciliation]
    decisions: list[DecisionLogEntry]
    affordability_placeholder: bool
    provenance_note: str
    state: str = "draft"
    active_rule_ids: list[str] = field(default_factory=list)
    rejected_rule_ids: list[str] = field(default_factory=list)
    exceptions: list[str] = field(default_factory=list)
    figure_provenance: dict[str, str] = field(default_factory=dict)
    steps: list[str] = field(default_factory=list)

    def acceptance_evidence(self, input_files: list[str]) -> dict[str, object]:
        """Evidence pack shape: inputs, brief, variance, sign-off log."""
        return {
            "input_files": list(input_files),
            "brief_rp_month": f"{self.rp}/{self.month}",
            "brief_state": self.state,
            "affordability_placeholder": self.affordability_placeholder,
            "reconciliation_variance_pct": {r.name: r.variance_pct for r in self.reconciliations},
            "exceptions": list(self.exceptions),
            "sign_off_log": [
                {
                    "decision_id": d.decision_id,
                    "owner": d.owner,
                    "state": d.state.value,
                    "sign_off": d.sign_off,
                    "timestamp": d.timestamp,
                    "rationale": d.rationale,
                }
                for d in self.decisions
            ],
        }


class DecisionLog:
    """Append-only log; entries change state only via owner sign-off/reject."""

    def __init__(self) -> None:
        self._entries: list[DecisionLogEntry] = []

    def add_draft(self, entry: DecisionLogEntry) -> DecisionLogEntry:
        if entry.state is not CommitmentState.DRAFT:
            raise ValueError("new decision-log entries must start as draft")
        if any(e.decision_id == entry.decision_id for e in self._entries):
            raise ValueError(f"duplicate decision_id {entry.decision_id}")
        self._entries.append(entry)
        return entry

    @property
    def entries(self) -> list[DecisionLogEntry]:
        return list(self._entries)


def _require_owner_transition(
    entry: DecisionLogEntry, owner: str, timestamp: str, rationale: str
) -> None:
    if entry.state is not CommitmentState.DRAFT:
        raise ValueError(f"{entry.decision_id} is {entry.state.value}, not draft")
    if not owner.strip() or not timestamp.strip() or not rationale.strip():
        raise ValueError("transition requires named owner, timestamp and rationale")
    if owner != entry.owner:
        raise ValueError(f"only named owner {entry.owner!r} may decide {entry.decision_id}")


def sign_off(
    entry: DecisionLogEntry, owner: str, timestamp: str, rationale: str
) -> DecisionLogEntry:
    _require_owner_transition(entry, owner, timestamp, rationale)
    entry.state, entry.sign_off = CommitmentState.SIGNED_OFF, owner
    entry.timestamp, entry.rationale = timestamp, rationale
    return entry


def reject(entry: DecisionLogEntry, owner: str, timestamp: str, rationale: str) -> DecisionLogEntry:
    _require_owner_transition(entry, owner, timestamp, rationale)
    entry.state, entry.sign_off = CommitmentState.REJECTED, owner
    entry.timestamp, entry.rationale = timestamp, rationale
    return entry


def commit(entry: DecisionLogEntry) -> DecisionLogEntry:
    """The only commit path, and it is owner-gated: drafts cannot commit."""
    if (
        entry.state is not CommitmentState.SIGNED_OFF
        or not entry.sign_off
        or not entry.timestamp
        or not entry.rationale
    ):
        raise ValueError(
            "no autonomous commits: signed-off owner, timestamp and "
            "rationale are required before any commitment"
        )
    return entry


def _reconcile(name: str, left: float, right: float, exceptions: list[str]) -> Reconciliation:
    variance = 0.0 if left == 0 else abs(left - right) / left * 100
    return Reconciliation(
        name,
        round(min(left, right), 2),
        round(abs(left - right), 2),
        round(variance, 2),
        list(exceptions),
    )


def run_reconciliations(
    spine: dict[str, float],
    *,
    exceptions: dict[str, list[str]] | None = None,
    owner: str = "TP&O mapping owner",
) -> list[Reconciliation]:
    """Three reconciliations over spine totals.

    Keys: revenue_supported_fte, official_atp_fte, ambition_fte,
    rp_line_fte, skill_demand_fte. Missing keys default to 0 and are
    surfaced as exceptions (never silently dropped); unmatched/quarantined
    rows passed via ``exceptions`` are attached with owners.
    """
    exceptions = exceptions or {}
    for key, value in spine.items():
        if value < 0:
            raise ValueError(f"spine total {key} must be >= 0")
    missing = [f"missing spine total {k} owner={owner}" for k in SPINE_KEYS if k not in spine]
    get = lambda k: float(spine.get(k, 0.0))  # noqa: E731

    def routed(name):
        return [e if "owner=" in e else f"{e} owner={owner}" for e in exceptions.get(name, [])]

    return [
        _reconcile(
            "revenue->official ATP",
            get("revenue_supported_fte"),
            get("official_atp_fte"),
            routed("revenue->official ATP") + missing,
        ),
        _reconcile(
            "account ambition->RP line",
            get("ambition_fte"),
            get("rp_line_fte"),
            routed("account ambition->RP line"),
        ),
        _reconcile(
            "capability/skill demand->RP line",
            get("skill_demand_fte"),
            get("rp_line_fte"),
            routed("capability/skill demand->RP line"),
        ),
    ]


def orchestrate(
    rp: str,
    month: str,
    rules: list[Rule],
    spine: dict[str, float],
    *,
    source_system: str = "synthetic spine",
    extract_date: str = "2027-01-08",
    owner: str = "TP&O mapping owner",
    exceptions: dict[str, list[str]] | None = None,
    decisions: list[DecisionLogEntry] | None = None,
    revenue_extract_present: bool | None = None,
) -> Brief:
    """Sequence one run and assemble a *draft* brief. Never commits."""
    if rp not in PILOT_RPS:
        raise ValueError(f"rp {rp!r} outside pilot {sorted(PILOT_RPS)}")
    if not _MONTH_RE.match(month or ""):
        raise ValueError(f"invalid month {month!r}; expected YYYY-MM")
    steps = [
        "validate rp/month",
        "apply accepted rules only",
        "run three reconciliations",
        "route exceptions to owners",
        "assemble draft brief",
        "await named-owner sign-off",
    ]
    active = [r for r in rules if r.accepted]  # rejected rules never run
    rejected = [r for r in rules if not r.accepted]
    reconciliations = run_reconciliations(spine, exceptions=exceptions, owner=owner)
    placeholder = (
        (not revenue_extract_present)
        if revenue_extract_present is not None
        else "revenue_supported_fte" not in spine
    )
    provenance = f"source={source_system} extract_date={extract_date} owner={owner}"
    figure_provenance = dict.fromkeys(SPINE_KEYS, provenance)
    if placeholder:
        figure_provenance["affordability_ratios"] = (
            f"PLACEHOLDER (revenue extract missing) {provenance}"
        )
    log = DecisionLog()
    for entry in decisions or []:
        log.add_draft(entry)
    all_exceptions = [e for r in reconciliations for e in r.exceptions]
    if placeholder:
        all_exceptions.append(f"affordability ratios are placeholders owner={owner}")
    return Brief(
        rp,
        month,
        reconciliations,
        log.entries,
        placeholder,
        provenance,
        state="draft",
        active_rule_ids=[r.rule_id for r in active],
        rejected_rule_ids=[r.rule_id for r in rejected],
        exceptions=all_exceptions,
        figure_provenance=figure_provenance,
        steps=steps,
    )


def synthetic_rules() -> list[Rule]:
    return [
        Rule(
            "RULE-SYN-1",
            "ambition converges to ATP",
            ("ambition_fte", "atp_fte"),
            "flag variance > 0",
            "SAP synthetic line",
            "Oracle synthetic line",
            "TP&O rule owner",
            True,
            "2027-01-15",
        ),
        Rule(
            "RULE-SYN-2",
            "unaccepted contractor rule",
            ("channel",),
            "must not run",
            "SAP synthetic line",
            "Oracle synthetic line",
            "TP&O rule owner",
            False,
            "2027-01-15",
        ),
    ]


def synthetic_example() -> Brief:
    spine = {
        "official_atp_fte": 9.0,
        "ambition_fte": 10.0,
        "rp_line_fte": 9.0,
        "skill_demand_fte": 10.0,
    }  # revenue missing => placeholder
    return orchestrate(
        "SAP",
        "2027-02",
        synthetic_rules(),
        spine,
        exceptions={"account ambition->RP line": ["AL-SYN-2 unmatched"]},
        decisions=[DecisionLogEntry("DEC-SYN-1", "AL-SYN-1", owner="rp-owner-syn")],
    )


def _self_check() -> None:
    brief = synthetic_example()
    assert brief.state == "draft" and brief.affordability_placeholder is True
    assert brief.active_rule_ids == ["RULE-SYN-1"]
    assert brief.rejected_rule_ids == ["RULE-SYN-2"]  # rejected rule did not run
    assert [r.name for r in brief.reconciliations] == [
        "revenue->official ATP",
        "account ambition->RP line",
        "capability/skill demand->RP line",
    ]
    assert brief.reconciliations[1].variance_pct == 10.0
    assert any("AL-SYN-2 unmatched owner=" in e for e in brief.exceptions)
    assert all("extract_date=" in v and "owner=" in v for v in brief.figure_provenance.values())
    assert "PLACEHOLDER" in brief.figure_provenance["affordability_ratios"]
    entry = brief.decisions[0]
    for attempt in (
        lambda: commit(entry),
        lambda: sign_off(entry, "", "2027-01-16T00:00:00Z", "ok"),
        lambda: sign_off(entry, "someone-else", "2027-01-16T00:00:00Z", "ok"),
        lambda: sign_off(entry, "rp-owner-syn", "", "ok"),
        lambda: sign_off(entry, "rp-owner-syn", "2027-01-16T00:00:00Z", ""),
    ):
        try:
            attempt()
            raise AssertionError("owner gate bypassed")
        except ValueError:
            pass
    sign_off(entry, "rp-owner-syn", "2027-01-16T00:00:00Z", "synthetic rationale")
    assert commit(entry).state is CommitmentState.SIGNED_OFF
    evidence = brief.acceptance_evidence(["betty_ap27_20270108.csv"])
    sign_off_log = evidence["sign_off_log"]
    assert isinstance(sign_off_log, list)
    assert sign_off_log[0]["state"] == "signed_off"
    logger.info("orchestrator self-check OK")
    logger.info("%s", brief)
    logger.info("%s", evidence)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    _self_check()
