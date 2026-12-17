"""Scheduled refresh (analytical) — scaffold. Synthetic data only, stdlib only.
Spec: ../specs/phase3-scheduled-refresh-analytical.md
In-memory partitions/ledger stand in for the analytical store.
"""
from __future__ import annotations
import hashlib, json
from dataclasses import dataclass, field

@dataclass
class Job:
    job_id: str; extract: str; cadence: str  # monthly|daily
    max_staleness_days: int = 35
    depends_on: tuple = ()
    required_cols: tuple = ("id", "rp", "month", "fte")

@dataclass
class Ledger:
    runs: list = field(default_factory=list)
    current: dict = field(default_factory=dict)      # extract -> partition id
    partitions: dict = field(default_factory=dict)   # partition id -> rows
    last_hash: dict = field(default_factory=dict)

    def run(self, job: Job, cycle: str, rows: list, extract_age_days: int = 0,
            variance_pct: float = 0.0, variance_threshold: float = 5.0,
            override: dict | None = None) -> dict:
        digest = hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()
        rec = dict(job=job.job_id, cycle=cycle, received=len(rows), accepted=0,
                   quarantined=0, hash=digest[:12], override=override)
        def finish(status):
            rec["status"] = status; self.runs.append(rec); return rec
        if self.last_hash.get(job.extract) == digest:
            return finish("SKIPPED_UNCHANGED")
        # Reject whole file: missing cols / duplicate PK / invalid month
        ids = [r.get("id") for r in rows]
        if any(any(c not in r for c in job.required_cols) for r in rows) \
                or len(set(ids)) != len(ids) \
                or any(len(str(r.get("month", ""))) != 7 for r in rows):
            return finish("REJECTED")
        accepted, quarantined = [], []
        for r in rows:
            if r["fte"] < 0 or extract_age_days > job.max_staleness_days or not r.get("skill_id"):
                quarantined.append({**r, "reason": "NEGATIVE_FTE" if r["fte"] < 0
                                    else "STALE" if extract_age_days > job.max_staleness_days
                                    else "UNMATCHED_SKILL"})
            else:
                accepted.append({**r, "source_extract": job.extract, "cycle": cycle})
        rec.update(accepted=len(accepted), quarantined=len(quarantined),
                   quarantine=quarantined)
        if abs(variance_pct) > variance_threshold and not (
                override and override.get("owner") and override.get("rationale")):
            return finish("BLOCKED")  # current pointer untouched
        pid = f"{job.extract}:{cycle}:{digest[:8]}"
        self.partitions[pid] = accepted
        self.current[job.extract] = pid
        self.last_hash[job.extract] = digest
        return finish("QUARANTINED_PARTIAL" if quarantined else "SUCCEEDED")

    def freshness(self, ages: dict) -> dict:
        return {e: ("STALE" if d > 35 else "FRESH") for e, d in ages.items()}

def synthetic_rows():
    return [dict(id="L1", rp="RP-A", month="2027-01", fte=10.0, skill_id="SK-1"),
            dict(id="L2", rp="RP-A", month="2027-01", fte=-1.0, skill_id="SK-1"),
            dict(id="L3", rp="RP-B", month="2027-01", fte=3.0, skill_id=None)]

if __name__ == "__main__":
    led, job = Ledger(), Job("atp-monthly", "atp", "monthly")
    r1 = led.run(job, "2027-01", synthetic_rows())
    assert r1["status"] == "QUARANTINED_PARTIAL" and r1["accepted"] == 1 and r1["quarantined"] == 2
    assert led.run(job, "2027-01", synthetic_rows())["status"] == "SKIPPED_UNCHANGED"
    dup = synthetic_rows() + [synthetic_rows()[0]]
    assert led.run(job, "2027-02", dup)["status"] == "REJECTED"
    cur = led.current["atp"]
    blocked = led.run(job, "2027-02", [dict(id="L9", rp="RP-A", month="2027-02",
                                            fte=1.0, skill_id="SK-1")], variance_pct=9.0)
    assert blocked["status"] == "BLOCKED" and led.current["atp"] == cur
    ok = led.run(job, "2027-02", [dict(id="L9", rp="RP-A", month="2027-02",
                                       fte=1.0, skill_id="SK-1")], variance_pct=9.0,
                 override={"owner": "role:finance-lead", "rationale": "synthetic"})
    assert ok["status"] == "SUCCEEDED" and led.current["atp"] != cur
    assert led.freshness({"atp": 40}) == {"atp": "STALE"}
    for r in led.runs: print({k: r[k] for k in ("job", "cycle", "status", "accepted", "quarantined")})
    print("OK")
