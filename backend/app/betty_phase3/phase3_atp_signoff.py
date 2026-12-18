"""ATP sign-off. Synthetic data only, stdlib only.

Spec: betty-docs/phase3/phase3-atp-signoff.md
Agents may draft and submit for review; only named human roles sign, waive,
withdraw, or override -- no autonomous headcount/budget/hire commits.
Signatures bind to (submission_id, revision, snapshot_hash), never to a
mutable draft. Identity/authn is the platform's job (SSO); actors here are
opaque refs like "user:ref" / "agent:ref", roles are role titles only.
"""

import copy
import hashlib
import json
import logging
import re
from dataclasses import dataclass, field
from datetime import date, timedelta

logger = logging.getLogger(__name__)

REQUIRED_ROLES = ("rp_lead", "engine_lead", "tsc_finance")  # + cg_lead if variance high
_CYCLE_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
TERMINAL = ("REJECTED", "SUPERSEDED", "WITHDRAWN")
DECISIONS = ("approve", "request_changes", "reject")


def snapshot_hash(lines: list) -> str:
    """SHA-256 of the canonical serialisation, sorted by atp_line_id."""
    canon = json.dumps(sorted(lines, key=lambda line: line["atp_line_id"]), sort_keys=True)
    return hashlib.sha256(canon.encode()).hexdigest()


def _validate_lines(lines, rp, cycle):
    if not lines:
        raise ValueError("submission needs at least one ATP line")
    ids = [line.get("atp_line_id") for line in lines]
    if len(set(ids)) != len(ids) or any(not i for i in ids):
        raise ValueError("duplicate or missing atp_line_id")
    for line in lines:
        if line.get("rp") != rp or line.get("month") != cycle:
            raise ValueError(f"line {line.get('atp_line_id')} is not {rp} x {cycle}")
        if not line.get("skill_id"):
            raise ValueError(f"line {line['atp_line_id']} missing skill_id")
        if not isinstance(line.get("atp_fte"), (int, float)) or line["atp_fte"] < 0:
            raise ValueError(f"line {line['atp_line_id']} has invalid atp_fte")


def _is_agent(actor: str) -> bool:
    return str(actor).startswith("agent:")


@dataclass
class Submission:
    submission_id: str
    rp: str
    cycle: str  # YYYY-MM
    lines: list
    submitter: str
    revision: int = 1
    state: str = "DRAFT"
    signatures: dict = field(default_factory=dict)  # role -> decision record
    log: list = field(default_factory=list)  # decision log, append-only
    required_roles: tuple = REQUIRED_ROLES
    deputies: dict = field(default_factory=dict)  # role -> pre-registered actor
    review_sla_business_days: int = 5
    review_started: str = ""  # ISO date, set on submit_for_review
    signed_at: str = ""
    affordability: str = "present"  # present | placeholder (flagged, prep rule)
    recon_exceptions: tuple = ()  # ids; each needs a waiver to enter review
    waivers: dict = field(default_factory=dict)  # exception id -> owner actor
    prior_revisions: list = field(default_factory=list)  # retained snapshots

    def __post_init__(self):
        if not _CYCLE_RE.match(self.cycle or ""):
            raise ValueError(f"invalid cycle {self.cycle!r}, expected YYYY-MM")
        if self.affordability not in ("present", "placeholder"):
            raise ValueError("affordability must be present|placeholder")
        _validate_lines(self.lines, self.rp, self.cycle)
        self.lines = copy.deepcopy(self.lines)

    @property
    def hash(self) -> str:
        return snapshot_hash(self.lines)

    @property
    def total_atp_fte(self) -> float:
        return round(sum(line["atp_fte"] for line in self.lines), 3)

    @property
    def official_flag(self) -> bool:
        """True only for the current SIGNED_OFF snapshot (registry-checked)."""
        return self.state == "SIGNED_OFF"

    def _log(self, actor, action, rationale="", timestamp=""):
        self.log.append(
            {
                "decision_id": f"{self.submission_id}-d{len(self.log) + 1:03d}",
                "spine_ref": self.submission_id,
                "actor": actor,
                "owner": actor,
                "action": action,
                "sign_off": action,
                "revision": self.revision,
                "hash": self.hash[:12],
                "timestamp": timestamp,
                "rationale": rationale,
            }
        )

    def waive(self, actor: str, exception_id: str, rationale: str):
        if _is_agent(actor):
            raise PermissionError("agents cannot waive reconciliation exceptions")
        if not rationale:
            raise ValueError("waiver requires rationale")
        if exception_id not in self.recon_exceptions:
            raise ValueError(f"unknown exception {exception_id!r}")
        self.waivers[exception_id] = actor
        self._log(actor, f"waive:{exception_id}", rationale)

    def submit_for_review(self, actor: str, today: str = ""):
        if self.state != "DRAFT":
            raise ValueError(f"cannot submit for review from {self.state}")
        unwaived = [e for e in self.recon_exceptions if e not in self.waivers]
        if unwaived:
            raise ValueError(f"unwaived reconciliation exceptions: {unwaived}")
        self.state = "IN_REVIEW"
        self.review_started = today
        self._log(actor, "submit_for_review", timestamp=today)
        return self.state

    def sign(
        self, actor: str, role: str, decision: str, rationale: str = "", timestamp: str = ""
    ) -> str:
        if _is_agent(actor):
            raise PermissionError("agents cannot sign off commitments")
        if actor == self.submitter:
            raise PermissionError("submitter cannot sign own submission")
        if self.state != "IN_REVIEW":
            raise ValueError(f"cannot sign in state {self.state}")
        if role not in self.required_roles:
            raise ValueError(f"role {role} not a required signatory")
        if decision not in DECISIONS:
            raise ValueError(f"unknown decision {decision!r}")
        if decision in ("request_changes", "reject") and not rationale:
            raise ValueError("rationale required")
        if role in self.signatures:
            raise ValueError(f"role {role} has already signed this revision")
        is_deputy = self.deputies.get(role) == actor
        self.signatures[role] = {
            "actor": actor,
            "owner": actor,
            "role": role,
            "decision": decision,
            "sign_off": decision,
            "hash": self.hash,
            "revision": self.revision,
            "deputy": is_deputy,
            "timestamp": timestamp,
            "rationale": rationale,
        }
        self._log(actor, f"sign:{role}:{decision}", rationale, timestamp)
        if decision == "reject":
            self.state = "REJECTED"
        elif decision == "request_changes":
            self.state = "CHANGES_REQUESTED"
        elif all(
            self.signatures.get(r, {}).get("decision") == "approve"
            and self.signatures[r]["hash"] == self.hash
            and self.signatures[r]["revision"] == self.revision
            for r in self.required_roles
        ):
            self.state = "SIGNED_OFF"
            self.signed_at = timestamp
        return self.state

    def revise(self, lines: list, actor: str):
        """New revision voids prior signatures (they bind to the old hash);
        the prior revision snapshot is retained, readable."""
        if self.state not in ("DRAFT", "CHANGES_REQUESTED"):
            raise ValueError(
                f"cannot revise in state {self.state}; signed-off snapshots are immutable"
            )
        _validate_lines(lines, self.rp, self.cycle)
        self.prior_revisions.append(
            {
                "revision": self.revision,
                "hash": self.hash,
                "lines": copy.deepcopy(self.lines),
                "state": self.state,
            }
        )
        self.lines = copy.deepcopy(lines)
        self.revision += 1
        self.signatures = {}
        self.state = "DRAFT"
        self.review_started = ""
        self._log(actor, "revise")
        return self.revision

    def expire(self, today: str = "") -> bool:
        """Review SLA: IN_REVIEW past the business-day SLA returns to DRAFT;
        signatures do not carry over."""
        if self.state != "IN_REVIEW":
            return False
        if today and self.review_started:
            start = date.fromisoformat(self.review_started)
            deadline, added = start, 0
            while added < self.review_sla_business_days:
                deadline += timedelta(days=1)
                if deadline.weekday() < 5:
                    added += 1
            if date.fromisoformat(today) <= deadline:
                return False
        self.state, self.signatures, self.review_started = "DRAFT", {}, ""
        self._log("system", "review_expired", timestamp=today)
        return True

    def withdraw(self, actor: str, rationale: str):
        if _is_agent(actor):
            raise PermissionError("agents cannot withdraw signed-off submissions")
        if self.state != "SIGNED_OFF":
            raise ValueError(f"only SIGNED_OFF can be withdrawn, not {self.state}")
        if not rationale:
            raise ValueError("withdraw requires owner + rationale")
        self.state = "WITHDRAWN"
        self._log(actor, "withdraw", rationale)
        return self.state

    def status(self) -> dict:
        return {
            "id": self.submission_id,
            "rp": self.rp,
            "cycle": self.cycle,
            "state": self.state,
            "revision": self.revision,
            "hash": self.hash[:12],
            "line_count": len(self.lines),
            "total_atp_fte": self.total_atp_fte,
            "official_flag": self.official_flag,
            "affordability": self.affordability,
            "signed_at": self.signed_at,
            "missing": [
                r
                for r in self.required_roles
                if self.signatures.get(r, {}).get("decision") != "approve"
            ],
        }


@dataclass
class Registry:
    """All submissions; owns supersede + official-flag + unsigned reporting."""

    submissions: dict = field(default_factory=dict)
    cg_variance_threshold_pct: float = 10.0

    def create(
        self, submission_id, rp, cycle, lines, submitter, ambition_variance_pct: float = 0.0, **kw
    ) -> Submission:
        if submission_id in self.submissions:
            raise ValueError(f"duplicate submission_id {submission_id!r}")
        roles = list(REQUIRED_ROLES)
        if abs(ambition_variance_pct) > self.cg_variance_threshold_pct:
            roles.append("cg_lead")  # variance trigger (workshop threshold)
        sub = Submission(
            submission_id, rp, cycle, lines, submitter, required_roles=tuple(roles), **kw
        )
        self.submissions[submission_id] = sub
        return sub

    def _current_signed(self, rp, cycle):
        signed = [
            s
            for s in self.submissions.values()
            if s.rp == rp and s.cycle == cycle and s.state == "SIGNED_OFF"
        ]
        return signed[-1] if signed else None

    def sign(self, submission_id, actor, role, decision, rationale="", timestamp="") -> str:
        sub = self.submissions[submission_id]
        state = sub.sign(actor, role, decision, rationale, timestamp)
        if state == "SIGNED_OFF":
            # Supersede only by a new signed-off submission, same rp x cycle;
            # prior snapshot stays readable, marked SUPERSEDED.
            for other in self.submissions.values():
                if (
                    other is not sub
                    and other.rp == sub.rp
                    and other.cycle == sub.cycle
                    and other.state == "SIGNED_OFF"
                ):
                    other.state = "SUPERSEDED"
                    other._log(actor, "superseded", f"by {sub.submission_id}", timestamp)
        return state

    def status(self, rp: str, cycle: str) -> dict:
        subs = [s for s in self.submissions.values() if s.rp == rp and s.cycle == cycle]
        current = self._current_signed(rp, cycle)
        latest = subs[-1] if subs else None
        chosen = current or latest
        base: dict[str, object] = (
            chosen.status()
            if chosen is not None
            else {"rp": rp, "cycle": cycle, "state": "UNSIGNED", "missing": list(REQUIRED_ROLES)}
        )
        # Withdrawn/superseded never falls back silently: unsigned is explicit.
        base["official_flag"] = current is not None
        base["unsigned"] = current is None
        return base

    def unsigned_cycles(self, expected) -> list:
        """expected: iterable of (rp, cycle) a brief needs signed off."""
        return [
            {"rp": rp, "cycle": cycle, "state": self.status(rp, cycle)["state"]}
            for rp, cycle in sorted(expected)
            if self._current_signed(rp, cycle) is None
        ]

    def decision_log(self, cycle: str | None = None) -> list:
        # Append-only insertion order.
        return [
            e for s in self.submissions.values() if cycle is None or s.cycle == cycle for e in s.log
        ]


def synthetic_lines(fte=12.0):
    return [
        {
            "atp_line_id": "ATP-1",
            "rp": "RP-A",
            "skill_id": "SK-1",
            "month": "2027-01",
            "atp_fte": fte,
        }
    ]


def _sign_all(reg, sid):
    for actor, role in (
        ("user:a", "rp_lead"),
        ("user:b", "engine_lead"),
        ("user:c", "tsc_finance"),
    ):
        reg.sign(sid, actor, role, "approve", timestamp="2027-01-06")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    reg = Registry()
    s = reg.create(
        "SUB-1",
        "RP-A",
        "2027-01",
        synthetic_lines(),
        submitter="user:drafter",
        affordability="placeholder",
        recon_exceptions=("EXC-1",),
    )
    try:
        s.submit_for_review("agent:planner", today="2027-01-04")
        raise AssertionError("unwaived exception must block review")
    except ValueError:
        pass
    try:
        s.waive("agent:planner", "EXC-1", "synthetic")
        raise AssertionError("agent waiver must be refused")
    except PermissionError:
        pass
    s.waive("user:owner", "EXC-1", "synthetic waiver")
    s.submit_for_review("agent:planner", today="2027-01-04")  # agents may submit
    for bad in (("agent:planner", "rp_lead"), ("user:drafter", "rp_lead")):
        try:
            reg.sign("SUB-1", *bad, "approve")
            raise AssertionError("should refuse")
        except PermissionError:
            pass
    assert reg.sign("SUB-1", "user:a", "rp_lead", "approve") == "IN_REVIEW"
    assert s.status()["missing"] == ["engine_lead", "tsc_finance"]
    assert reg.status("RP-A", "2027-01")["unsigned"] is True
    reg.sign("SUB-1", "user:b", "engine_lead", "approve")
    assert (
        reg.sign("SUB-1", "user:c", "tsc_finance", "approve", timestamp="2027-01-06")
        == "SIGNED_OFF"
    )
    assert s.official_flag and reg.status("RP-A", "2027-01")["official_flag"]
    assert snapshot_hash(synthetic_lines()) != snapshot_hash(synthetic_lines(13.0))
    assert snapshot_hash(synthetic_lines()) == s.hash  # hash stable
    # Signed-off snapshot is immutable; supersede keeps it readable.
    try:
        s.revise(synthetic_lines(13.0), "user:drafter")
        raise AssertionError("signed-off revise must be refused")
    except ValueError:
        pass
    s2 = reg.create("SUB-2", "RP-A", "2027-01", synthetic_lines(13.0), submitter="user:drafter")
    s2.submit_for_review("user:drafter", today="2027-01-07")
    _sign_all(reg, "SUB-2")
    assert s.state == "SUPERSEDED" and s.lines[0]["atp_fte"] == 12.0
    assert reg.status("RP-A", "2027-01")["id"] == "SUB-2"
    # Withdraw: owner + rationale; cycle then flags unsigned, no fallback.
    s2.withdraw("user:owner", "synthetic withdrawal")
    assert reg.status("RP-A", "2027-01")["unsigned"] is True
    assert reg.unsigned_cycles([("RP-A", "2027-01"), ("RP-B", "2027-01")])
    # Mutating lines = new revision; prior signatures void, snapshot kept.
    feb = [
        {
            "atp_line_id": "ATP-9",
            "rp": "RP-A",
            "skill_id": "SK-1",
            "month": "2027-02",
            "atp_fte": 9.0,
        }
    ]
    s3 = reg.create(
        "SUB-3", "RP-A", "2027-02", feb, submitter="user:drafter", ambition_variance_pct=25.0
    )
    assert "cg_lead" in s3.required_roles  # variance over threshold
    s3.submit_for_review("user:drafter", today="2027-02-01")  # Monday
    reg.sign(
        "SUB-3", "user:a", "rp_lead", "request_changes", rationale="synthetic: recheck skill mix"
    )
    assert s3.state == "CHANGES_REQUESTED"
    s3.revise([dict(feb[0], atp_fte=10.0)], "user:drafter")
    assert s3.revision == 2 and s3.signatures == {} and s3.state == "DRAFT"
    assert s3.prior_revisions[0]["lines"][0]["atp_fte"] == 9.0  # retained
    # Expiry: past 5 business days -> DRAFT, signatures void, log entry.
    s3.submit_for_review("user:drafter", today="2027-02-01")
    reg.sign("SUB-3", "user:a", "rp_lead", "approve")
    assert s3.expire(today="2027-02-05") is False  # within SLA
    assert s3.expire(today="2027-02-20") is True
    assert s3.state == "DRAFT" and s3.signatures == {}
    assert any(e["action"] == "review_expired" for e in s3.log)
    assert reg.decision_log("2027-01")  # exportable per cycle
    logger.info("%s", s.status())
    logger.info("log: %s", reg.decision_log("2027-01")[-2:])
    logger.info("OK")
