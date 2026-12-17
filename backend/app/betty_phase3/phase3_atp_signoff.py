"""ATP sign-off — scaffold. Synthetic data only, stdlib only.
Spec: ../specs/phase3-atp-signoff.md
Agents may draft/submit; only named human roles sign. Snapshot-bound signatures.
"""
from __future__ import annotations
import hashlib, json
from dataclasses import dataclass, field

REQUIRED_ROLES = ("rp_lead", "engine_lead", "tsc_finance")  # + cg_lead if variance high

def snapshot_hash(lines: list) -> str:
    canon = json.dumps(sorted(lines, key=lambda l: l["atp_line_id"]), sort_keys=True)
    return hashlib.sha256(canon.encode()).hexdigest()

@dataclass
class Submission:
    submission_id: str; rp: str; cycle: str; lines: list; submitter: str
    revision: int = 1; state: str = "DRAFT"
    signatures: dict = field(default_factory=dict)  # role -> decision record
    log: list = field(default_factory=list)
    required_roles: tuple = REQUIRED_ROLES

    @property
    def hash(self): return snapshot_hash(self.lines)

    def _log(self, actor, action, rationale=""):
        self.log.append(dict(actor=actor, action=action, revision=self.revision,
                             hash=self.hash[:12], rationale=rationale))

    def submit_for_review(self, actor: str):
        assert self.state == "DRAFT", self.state
        self.state = "IN_REVIEW"; self._log(actor, "submit_for_review")

    def sign(self, actor: str, role: str, decision: str, rationale: str = "") -> str:
        if actor.startswith("agent:"):
            raise PermissionError("agents cannot sign off commitments")
        if actor == self.submitter:
            raise PermissionError("submitter cannot sign own submission")
        if self.state != "IN_REVIEW":
            raise ValueError(f"cannot sign in state {self.state}")
        if role not in self.required_roles:
            raise ValueError(f"role {role} not a required signatory")
        if decision in ("request_changes", "reject") and not rationale:
            raise ValueError("rationale required")
        self.signatures[role] = dict(actor=actor, decision=decision,
                                     hash=self.hash, rationale=rationale)
        self._log(actor, f"sign:{role}:{decision}", rationale)
        if decision == "reject":
            self.state = "REJECTED"
        elif decision == "request_changes":
            self.state = "CHANGES_REQUESTED"
        elif all(self.signatures.get(r, {}).get("decision") == "approve"
                 and self.signatures[r]["hash"] == self.hash
                 for r in self.required_roles):
            self.state = "SIGNED_OFF"
        return self.state

    def revise(self, lines: list, actor: str):
        """New revision voids prior signatures (they bind to the old hash)."""
        assert self.state in ("DRAFT", "CHANGES_REQUESTED"), self.state
        self.lines, self.revision, self.signatures, self.state = \
            lines, self.revision + 1, {}, "DRAFT"
        self._log(actor, "revise")

    def expire(self):
        if self.state == "IN_REVIEW":
            self.state, self.signatures = "DRAFT", {}
            self._log("system", "review_expired")

    def status(self) -> dict:
        return dict(id=self.submission_id, rp=self.rp, cycle=self.cycle,
                    state=self.state, revision=self.revision, hash=self.hash[:12],
                    missing=[r for r in self.required_roles
                             if self.signatures.get(r, {}).get("decision") != "approve"])

def synthetic_lines(fte=12.0):
    return [dict(atp_line_id="ATP-1", rp="RP-A", skill_id="SK-1",
                 month="2027-01", atp_fte=fte)]

if __name__ == "__main__":
    s = Submission("SUB-1", "RP-A", "2027-01", synthetic_lines(), submitter="user:drafter")
    s.submit_for_review("agent:planner")
    for bad in (("agent:planner", "rp_lead"), ("user:drafter", "rp_lead")):
        try:
            s.sign(*bad, "approve"); raise AssertionError("should refuse")
        except PermissionError:
            pass
    assert s.sign("user:a", "rp_lead", "approve") == "IN_REVIEW"
    assert s.status()["missing"] == ["engine_lead", "tsc_finance"]
    assert s.sign("user:b", "engine_lead", "approve") == "IN_REVIEW"
    assert s.sign("user:c", "tsc_finance", "approve") == "SIGNED_OFF"
    assert snapshot_hash(synthetic_lines()) != snapshot_hash(synthetic_lines(13.0))
    s2 = Submission("SUB-2", "RP-A", "2027-02", synthetic_lines(), submitter="user:drafter")
    s2.submit_for_review("user:drafter"); s2.expire()
    assert s2.state == "DRAFT" and s2.signatures == {}
    print(s.status()); print("log:", s.log); print("OK")
