"""Betty Phase 3: workshop join-key decision (implemented, synthetic only).

Pure Python, no external calls, no client/private data, no secrets.
Agents draft; named owner roles sign off. No autonomous commits: this module
only joins, reconciles and queues exceptions for human review.

Decision model (workshop still owns the actual decision):
  A composite natural key (recommended MVP): ambition rp+skill_id+month+
    account_id; ATP rp+skill_id+month; roles account_id+rp+skill_id.
  B spine surrogate ``spine_line_id`` + source cross-reference. The surrogate
    is assigned deterministically from day one even under A, so a later
    migration to B needs no re-keying.
  C canonical IDs only -- recordable only when alignment is proven.
"""

import hashlib
import logging
import re
from dataclasses import dataclass, field, replace
from enum import Enum

logger = logging.getLogger(__name__)

PILOT_RPS = frozenset({"SAP", "Oracle"})
MONTH_GRAINS = frozenset({"calendar", "fiscal"})
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


class JoinKeyOption(Enum):
    A_COMPOSITE = "A"
    B_SURROGATE = "B"
    C_CANONICAL = "C"


def _check_month(month: str) -> None:
    if not _MONTH_RE.match(month or ""):
        raise ValueError(f"invalid month {month!r}; expected YYYY-MM")


def _check_rp(rp: str) -> None:
    if rp not in PILOT_RPS:
        raise ValueError(f"rp {rp!r} outside pilot {sorted(PILOT_RPS)}")


def _check_fte(value: float, label: str) -> None:
    if value < 0:
        raise ValueError(f"{label} must be >= 0, got {value}")


@dataclass(frozen=True)
class AmbitionLine:
    ambition_line_id: str
    account_id: str
    rp: str
    skill_id: str
    month: str
    demand_fte: float
    spine_line_id: str = ""

    def __post_init__(self) -> None:
        _check_rp(self.rp)
        _check_month(self.month)
        _check_fte(self.demand_fte, "demand_fte")
        if not self.ambition_line_id or not self.account_id or not self.skill_id:
            raise ValueError("ambition_line_id/account_id/skill_id required")


@dataclass(frozen=True)
class AtpLine:
    atp_line_id: str
    rp: str
    skill_id: str
    month: str
    atp_fte: float
    official_submission_flag: bool

    def __post_init__(self) -> None:
        _check_rp(self.rp)
        _check_month(self.month)
        _check_fte(self.atp_fte, "atp_fte")
        if not isinstance(self.official_submission_flag, bool):
            raise TypeError("official_submission_flag must be boolean")


@dataclass(frozen=True)
class OpenRole:
    role_id: str
    account_id: str
    rp: str
    skill_id: str
    level: str
    location: str
    channel: str
    ageing_days: int

    def __post_init__(self) -> None:
        _check_rp(self.rp)
        if self.ageing_days < 0:
            raise ValueError("ageing_days must be >= 0")


@dataclass
class Reconciliation:
    name: str
    matched_total: float
    unmatched_total: float
    variance_pct: float
    exceptions: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class ExceptionItem:
    source_id: str
    reason: str
    owner: str  # owner role, never a personal name in synthetic data


@dataclass(frozen=True)
class JoinKeyDecision:
    option: JoinKeyOption
    account_mapping_owner: str
    skill_mapping_owner: str
    month_grain: str
    rationale: str
    sign_off_owner: str
    timestamp: str = ""
    alignment_proven: bool = False  # required for option C
    pilot_rps: tuple[str, ...] = ("SAP", "Oracle")


@dataclass
class JoinResult:
    matched: list[tuple[AmbitionLine, AtpLine]]
    exceptions: list[ExceptionItem]
    roles_matched: list[tuple[AmbitionLine, OpenRole]] = field(default_factory=list)


def ambition_key(line: AmbitionLine) -> tuple[str, str, str, str]:
    return (line.rp, line.skill_id, line.month, line.account_id)


def atp_key(line: AtpLine) -> tuple[str, str, str]:
    return (line.rp, line.skill_id, line.month)


def role_key(role: OpenRole) -> tuple[str, str, str]:
    return (role.account_id, role.rp, role.skill_id)


def canonicalise(value: str, mapping: dict[str, str]) -> str | None:
    """Map a source variant to canonical form; None => exception queue.

    Deterministic: exact hit, then stripped case-insensitive hit against
    mapping keys. Ambiguous case-insensitive keys return None rather than
    guessing.
    """
    if value in mapping:
        return mapping[value]
    needle = (value or "").strip().casefold()
    if not needle:
        return None
    hits = {v for k, v in mapping.items() if k.strip().casefold() == needle}
    return hits.pop() if len(hits) == 1 else None


def assign_spine_line_id(line: AmbitionLine) -> AmbitionLine:
    """Deterministic surrogate from the Option A key; idempotent."""
    if line.spine_line_id:
        return line
    digest = hashlib.sha256("|".join(ambition_key(line)).encode()).hexdigest()
    return replace(line, spine_line_id=f"SPINE-{digest[:16]}")


def record_decision(decision: JoinKeyDecision) -> JoinKeyDecision:
    """Validate a workshop decision for the decision log.

    This records a human decision; it does not make one. All fields the
    acceptance criteria name (rationale, owners, sign-off, timestamp,
    month grain, pilot RPs) must be present.
    """
    missing = [
        n
        for n in (
            "account_mapping_owner",
            "skill_mapping_owner",
            "rationale",
            "sign_off_owner",
            "timestamp",
        )
        if not getattr(decision, n).strip()
    ]
    if missing:
        raise ValueError(f"decision missing required fields: {missing}")
    if decision.month_grain not in MONTH_GRAINS:
        raise ValueError(f"month_grain must be one of {sorted(MONTH_GRAINS)}")
    if set(decision.pilot_rps) != set(PILOT_RPS):
        raise ValueError("pilot_rps must be exactly SAP and Oracle for the pilot")
    if decision.option is JoinKeyOption.C_CANONICAL and not decision.alignment_proven:
        raise ValueError("option C requires proven canonical-ID alignment")
    return decision


def join_lines(
    ambition: list[AmbitionLine],
    atp: list[AtpLine],
    roles: list[OpenRole],
    *,
    owner: str = "TP&O mapping owner",
    account_mapping: dict[str, str] | None = None,
    skill_mapping: dict[str, str] | None = None,
) -> JoinResult:
    """Join ambition->ATP (rp+skill+month) and ambition->roles.

    Unmatched or unmappable lines go to the exception queue with an owner;
    nothing is silently dropped (matched + exception ambition ids cover
    every input ambition line).
    """
    atp_by_key: dict[tuple[str, str, str], AtpLine] = {}
    for t in atp:
        if atp_key(t) in atp_by_key:
            raise ValueError(f"duplicate ATP key {atp_key(t)}")
        atp_by_key[atp_key(t)] = t
    matched, exceptions, roles_matched = [], [], []
    for raw in ambition:
        line = assign_spine_line_id(raw)
        account = (
            canonicalise(line.account_id, account_mapping)
            if account_mapping is not None
            else line.account_id
        )
        skill = (
            canonicalise(line.skill_id, skill_mapping)
            if skill_mapping is not None
            else line.skill_id
        )
        if account is None or skill is None:
            exceptions.append(
                ExceptionItem(
                    line.ambition_line_id,
                    f"unmapped {'account' if account is None else 'skill'} "
                    f"for spine_line_id={line.spine_line_id}",
                    owner,
                )
            )
            continue
        line = replace(line, account_id=account, skill_id=skill)
        hit = atp_by_key.get((line.rp, line.skill_id, line.month))
        if hit is None:
            exceptions.append(
                ExceptionItem(
                    line.ambition_line_id,
                    f"no ATP line for rp={line.rp} skill={line.skill_id} "
                    f"month={line.month} spine_line_id={line.spine_line_id}",
                    owner,
                )
            )
        else:
            matched.append((line, hit))
        for role in roles:
            if role_key(role) == (line.account_id, line.rp, line.skill_id):
                roles_matched.append((line, role))
    matched_role_ids = {r.role_id for _, r in roles_matched}
    for role in roles:
        if role.role_id not in matched_role_ids:
            exceptions.append(
                ExceptionItem(role.role_id, "open role with no matching ambition line", owner)
            )
    return JoinResult(matched, exceptions, roles_matched)


def reconcile(
    name: str, left_total: float, right_total: float, exceptions: list[str]
) -> Reconciliation:
    variance = 0.0 if left_total == 0 else abs(left_total - right_total) / left_total * 100
    return Reconciliation(
        name,
        round(min(left_total, right_total), 2),
        round(abs(left_total - right_total), 2),
        round(variance, 2),
        list(exceptions),
    )


def three_reconciliations(
    ambition: list[AmbitionLine],
    atp: list[AtpLine],
    roles: list[OpenRole],
    *,
    revenue_supported_fte: float,
    owner: str = "TP&O mapping owner",
) -> list[Reconciliation]:
    """(1) revenue->official ATP, (2) ambition->RP/ATP, (3) skill demand->RP/ATP."""
    _check_fte(revenue_supported_fte, "revenue_supported_fte")
    joined = join_lines(ambition, atp, roles, owner=owner)
    official = sum(t.atp_fte for t in atp if t.official_submission_flag)
    unofficial = [
        f"{t.atp_line_id} not in official submission owner={owner}"
        for t in atp
        if not t.official_submission_flag
    ]
    ambition_total = sum(a.demand_fte for a in ambition)
    matched_fte = sum(a.demand_fte for a, _ in joined.matched)
    exc = [f"{e.source_id}: {e.reason} owner={e.owner}" for e in joined.exceptions]
    # (3) grouped by skill: demand whose (rp,skill,month) exists in ATP.
    atp_keys = {atp_key(t) for t in atp}
    skill_matched = sum(a.demand_fte for a in ambition if (a.rp, a.skill_id, a.month) in atp_keys)
    return [
        reconcile("revenue->official ATP", revenue_supported_fte, official, unofficial),
        Reconciliation(
            "account ambition->RP line",
            round(matched_fte, 2),
            round(ambition_total - matched_fte, 2),
            round(
                0.0
                if ambition_total == 0
                else (ambition_total - matched_fte) / ambition_total * 100,
                2,
            ),
            exc,
        ),
        Reconciliation(
            "capability/skill demand->RP line",
            round(skill_matched, 2),
            round(ambition_total - skill_matched, 2),
            round(
                0.0
                if ambition_total == 0
                else (ambition_total - skill_matched) / ambition_total * 100,
                2,
            ),
            exc,
        ),
    ]


def synthetic_example() -> tuple[list[AmbitionLine], list[AtpLine], list[OpenRole]]:
    ambition = [
        AmbitionLine("AL-1", "ACCT-SYN-1", "SAP", "SK-SYN-1", "2027-02", 10.0),
        AmbitionLine("AL-2", "ACCT-SYN-2", "Oracle", "SK-SYN-2", "2027-02", 5.0),
        AmbitionLine("AL-3", "ACCT-SYN-3", "Oracle", "SK-SYN-3", "2027-02", 4.0),
    ]
    atp = [
        AtpLine("ATP-1", "SAP", "SK-SYN-1", "2027-02", 9.0, True),
        AtpLine("ATP-2", "Oracle", "SK-SYN-3", "2027-02", 4.0, False),
    ]
    roles = [
        OpenRole("ROLE-1", "ACCT-SYN-1", "SAP", "SK-SYN-1", "L3", "SG", "buy", 30),
        OpenRole("ROLE-2", "ACCT-SYN-9", "SAP", "SK-SYN-9", "L3", "SG", "buy", 10),
    ]
    return ambition, atp, roles  # AL-2 + ROLE-2 are planted mismatches


def _self_check() -> None:
    a, t, r = synthetic_example()
    assert ambition_key(a[0]) == ("SAP", "SK-SYN-1", "2027-02", "ACCT-SYN-1")
    assert canonicalise(" acct-syn-1 ", {"ACCT-SYN-1": "ACCT-SYN-1"}) == "ACCT-SYN-1"
    assert canonicalise("ACCT-UNKNOWN", {"ACCT-SYN-1": "ACCT-SYN-1"}) is None
    keyed = assign_spine_line_id(a[0])
    assert keyed.spine_line_id.startswith("SPINE-")
    assert assign_spine_line_id(keyed) == keyed  # idempotent, day-one surrogate
    assert assign_spine_line_id(a[0]).spine_line_id == keyed.spine_line_id
    joined = join_lines(a, t, r)
    assert [x.ambition_line_id for x, _ in joined.matched] == ["AL-1", "AL-3"]
    exc_ids = {e.source_id for e in joined.exceptions}
    assert exc_ids == {"AL-2", "ROLE-2"}, exc_ids  # nothing silently dropped
    assert all(e.owner for e in joined.exceptions)
    recs = three_reconciliations(a, t, r, revenue_supported_fte=10.0)
    assert [x.name for x in recs] == [
        "revenue->official ATP",
        "account ambition->RP line",
        "capability/skill demand->RP line",
    ]
    assert recs[0].matched_total == 9.0 and recs[0].variance_pct == 10.0
    assert recs[1].matched_total == 14.0 and recs[1].unmatched_total == 5.0
    decision = record_decision(
        JoinKeyDecision(
            JoinKeyOption.A_COMPOSITE,
            "TP&O mapping owner",
            "TP&O mapping owner",
            "calendar",
            "synthetic rationale",
            "TP&O sign-off owner",
            timestamp="2027-01-15T00:00:00Z",
        )
    )
    assert decision.option is JoinKeyOption.A_COMPOSITE
    for bad in (
        JoinKeyDecision(
            JoinKeyOption.C_CANONICAL,
            "o",
            "o",
            "calendar",
            "r",
            "s",
            timestamp="2027-01-15T00:00:00Z",
        ),
        JoinKeyDecision(
            JoinKeyOption.A_COMPOSITE,
            "",
            "o",
            "calendar",
            "r",
            "s",
            timestamp="2027-01-15T00:00:00Z",
        ),
    ):
        try:
            record_decision(bad)
            raise AssertionError("bad decision accepted")
        except ValueError:
            pass
    logger.info("join-key self-check OK")
    for rec in recs:
        logger.info("%s", rec)
    logger.info("exceptions: %s", joined.exceptions)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    _self_check()
