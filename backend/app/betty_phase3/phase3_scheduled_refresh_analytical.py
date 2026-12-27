"""Scheduled refresh (analytical store). Synthetic data only, stdlib only.

Spec: betty-docs/phase3/phase3-scheduled-refresh-analytical.md
In-memory versioned partitions + append-only ledger stand in for the
analytical store. Signed-off snapshots are never mutated: a refresh writes a
new partition and flips the `current` pointer only on success. Agents may run
refreshes and draft exception reports; a promotion override needs a named
human owner with rationale (no autonomous commits).
"""

import copy
import hashlib
import json
import logging
import re
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_FILE_RE = re.compile(r"^betty_[a-z0-9_]+_\d{8}\.csv$")
STATUSES = (
    "SUCCEEDED",
    "REJECTED",
    "QUARANTINED_PARTIAL",
    "BLOCKED",
    "SKIPPED_UNCHANGED",
    "FAILED",
)


def _digest(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, default=str).encode()).hexdigest()


@dataclass(frozen=True)
class Job:
    job_id: str
    extract: str
    cadence: str  # monthly|daily
    max_staleness_days: int = 35
    depends_on: tuple = ()
    required_cols: tuple = ("id", "rp", "month", "fte")
    owner_role: str = "role:planning-lead"
    due_by: str = ""  # cycle-relative label, e.g. "day-5"; informational
    known_rps: tuple = ()  # empty = accept any non-empty rp
    known_skills: tuple = ()  # empty = only require a skill_id if present-checked
    known_accounts: tuple = ()

    def __post_init__(self):
        if self.cadence not in ("monthly", "daily"):
            raise ValueError("cadence must be monthly|daily")
        if self.max_staleness_days < 0:
            raise ValueError("max_staleness_days must be >= 0")
        if self.job_id in self.depends_on:
            raise ValueError("job cannot depend on itself")


@dataclass
class Ledger:
    runs: list = field(default_factory=list)  # append-only
    current: dict = field(default_factory=dict)  # extract -> partition id
    partitions: dict = field(default_factory=dict)  # partition id -> rows
    last_hash: dict = field(default_factory=dict)  # extract -> file hash
    last_success_age: dict = field(default_factory=dict)  # extract -> age days
    _seq: int = 0

    # -- scheduling -------------------------------------------------------
    def plan(self, cycle: str, jobs, succeeded=(), ages=None) -> list:
        """Due jobs in dependency order with staleness status.

        A job whose dependency has not succeeded for this cycle is BLOCKED
        (flagged, never silently skipped). Dependency cycles raise.
        """
        ages = ages or {}
        by_id = {j.job_id: j for j in jobs}
        if len(by_id) != len(jobs):
            raise ValueError("duplicate job_id")
        order, state = [], {}

        def visit(job):
            mark = state.get(job.job_id)
            if mark == "done":
                return
            if mark == "open":
                raise ValueError(f"dependency cycle at {job.job_id}")
            state[job.job_id] = "open"
            for dep in job.depends_on:
                if dep not in by_id:
                    raise ValueError(f"unknown dependency {dep!r}")
                visit(by_id[dep])
            state[job.job_id] = "done"
            order.append(job)

        for job in sorted(jobs, key=lambda j: j.job_id):
            visit(job)
        done = set(succeeded)
        out = []
        for job in order:
            missing = [d for d in job.depends_on if d not in done]
            age = ages.get(job.extract)
            stale = age is not None and age > job.max_staleness_days
            out.append(
                {
                    "job": job.job_id,
                    "extract": job.extract,
                    "cycle": cycle,
                    "cadence": job.cadence,
                    "owner_role": job.owner_role,
                    "status": ("BLOCKED" if missing else "STALE" if stale else "DUE"),
                    "blocked_by": missing,
                    "age_days": age,
                    "max_staleness_days": job.max_staleness_days,
                }
            )
        return out

    # -- load pipeline ----------------------------------------------------
    def run(
        self,
        job: Job,
        cycle: str,
        rows: list,
        extract_age_days: int = 0,
        variance_pct: float = 0.0,
        variance_threshold: float = 5.0,
        override: dict | None = None,
        source_file: str = "",
        extract_date: str = "",
        received_at: str = "",
        backfill: bool = False,
    ) -> dict:
        if not _MONTH_RE.match(cycle or ""):
            raise ValueError(f"invalid cycle {cycle!r}, expected YYYY-MM")
        if source_file and not _FILE_RE.match(source_file):
            raise ValueError(
                f"source_file must match betty_<extract>_yyyymmdd.csv: {source_file!r}"
            )
        if override and str(override.get("owner", "")).startswith("agent:"):
            raise PermissionError("agents cannot record promotion overrides")
        self._seq += 1
        run_id = f"run-{self._seq:04d}"
        digest = _digest(rows)
        rec = {
            "run_id": run_id,
            "job": job.job_id,
            "extract": job.extract,
            "cycle": cycle,
            "received": len(rows),
            "accepted": 0,
            "quarantined": 0,
            "hash": digest[:12],
            "source_file": source_file,
            "extract_date": extract_date,
            "received_at": received_at,
            "backfill": backfill,
            "override": override,
            "variance_pct": variance_pct,
            "quarantine": [],
            "reject_reasons": [],
        }

        def finish(status):
            rec["status"] = status
            self.runs.append(rec)
            return rec

        # 1. Land: identical re-delivery is a no-op (idempotent).
        if self.last_hash.get(job.extract) == digest and not backfill:
            return finish("SKIPPED_UNCHANGED")

        # 2. Validate: whole-file rejects first.
        ids = [r.get("id") for r in rows]
        if any(any(c not in r for c in job.required_cols) for r in rows):
            rec["reject_reasons"].append("MISSING_COLUMNS")
        if len(set(ids)) != len(ids):
            rec["reject_reasons"].append("DUPLICATE_PK")
        if any(not _MONTH_RE.match(str(r.get("month", ""))) for r in rows):
            rec["reject_reasons"].append("INVALID_MONTH")
        if any(not r.get("rp") or (job.known_rps and r["rp"] not in job.known_rps) for r in rows):
            rec["reject_reasons"].append("INVALID_RP")
        if rec["reject_reasons"]:
            return finish("REJECTED")  # current pointer untouched

        accepted, quarantined = [], []
        for r in rows:
            reason = None
            if extract_age_days > job.max_staleness_days:
                reason = "STALE_EXTRACT"
            elif not isinstance(r.get("fte"), (int, float)) or r["fte"] < 0:
                reason = "NEGATIVE_FTE"
            elif isinstance(r.get("revenue"), (int, float)) and r["revenue"] < 0:
                reason = "NEGATIVE_REVENUE"
            elif not r.get("skill_id") or (
                job.known_skills and r["skill_id"] not in job.known_skills
            ):
                reason = "UNMATCHED_SKILL"
            elif job.known_accounts and r.get("account_id") not in job.known_accounts:
                reason = "UNMATCHED_ACCOUNT"
            if reason:
                quarantined.append({**r, "reason": reason, "owner_role": job.owner_role})
            else:
                # 4. Provenance on every analytical row (prep section 5).
                accepted.append(
                    {
                        **r,
                        "source_extract": job.extract,
                        "source_file": source_file,
                        "extract_date": extract_date,
                        "load_run_id": run_id,
                        "row_hash": _digest(r)[:12],
                        "cycle": cycle,
                    }
                )
        rec.update(accepted=len(accepted), quarantined=len(quarantined), quarantine=quarantined)

        # 3. Reconcile gate: variance over threshold blocks promotion
        #    unless a named owner records an override with rationale.
        if abs(variance_pct) > variance_threshold and not (
            override and override.get("owner") and override.get("rationale")
        ):
            return finish("BLOCKED")  # current pointer + prior data untouched

        if not accepted and quarantined:
            # Nothing complete to promote: current stays on the prior
            # partition (staleness is reported via freshness(), not hidden).
            rec["promoted"] = False
            return finish("QUARANTINED_PARTIAL")
        # 4. Materialise into a new versioned partition; flip pointer once.
        pid = f"{job.extract}:{cycle}:{digest[:8]}" + (":backfill" if backfill else "")
        if pid in self.partitions and self.partitions[pid] != accepted:
            pid = f"{pid}:{run_id}"  # never rewrite an existing partition
        self.partitions[pid] = copy.deepcopy(accepted)
        self.current[job.extract] = pid
        self.last_hash[job.extract] = digest
        self.last_success_age[job.extract] = extract_age_days
        rec["partition"] = pid
        rec["promoted"] = True
        return finish("QUARANTINED_PARTIAL" if quarantined else "SUCCEEDED")

    def current_rows(self, extract: str) -> list:
        """Deep copy: callers can never mutate a promoted partition."""
        pid = self.current.get(extract)
        return copy.deepcopy(self.partitions[pid]) if pid else []

    def freshness(self, ages: dict | None = None, jobs=()) -> dict:
        """Per-extract as-of status for brief headers: STALE, never implied."""
        limits = {j.extract: j.max_staleness_days for j in jobs}
        ages = self.last_success_age if ages is None else ages
        out = {}
        for extract in sorted(ages):
            age, limit = ages[extract], limits.get(extract, 35)
            out[extract] = {
                "age_days": age,
                "max_staleness_days": limit,
                "status": "STALE" if age > limit else "FRESH",
                "partition": self.current.get(extract),
            }
        return out

    def exception_report(self, run_id: str | None = None) -> dict:
        rec = next(r for r in self.runs if r["run_id"] == run_id) if run_id else self.runs[-1]
        return {
            "run_id": rec["run_id"],
            "job": rec["job"],
            "cycle": rec["cycle"],
            "status": rec["status"],
            "received": rec["received"],
            "accepted": rec["accepted"],
            "quarantined": rec["quarantined"],
            "reject_reasons": rec["reject_reasons"],
            "exceptions": [
                {"ref": q.get("id"), "reason": q["reason"], "owner_role": q["owner_role"]}
                for q in rec["quarantine"]
            ],
        }


def synthetic_rows():
    return [
        {"id": "L1", "rp": "RP-A", "month": "2027-01", "fte": 10.0, "skill_id": "SK-1"},
        {"id": "L2", "rp": "RP-A", "month": "2027-01", "fte": -1.0, "skill_id": "SK-1"},
        {"id": "L3", "rp": "RP-B", "month": "2027-01", "fte": 3.0, "skill_id": None},
    ]


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    led, job = Ledger(), Job("atp-monthly", "atp", "monthly", known_rps=("RP-A", "RP-B"))
    r1 = led.run(
        job,
        "2027-01",
        synthetic_rows(),
        source_file="betty_atp_20270105.csv",
        extract_date="2027-01-05",
        received_at="2027-01-05T00:00:00Z",
    )
    assert r1["status"] == "QUARANTINED_PARTIAL"
    assert (r1["received"], r1["accepted"], r1["quarantined"]) == (3, 1, 2)
    assert {q["reason"] for q in r1["quarantine"]} == {"NEGATIVE_FTE", "UNMATCHED_SKILL"}
    row = led.current_rows("atp")[0]
    assert row["source_file"] == "betty_atp_20270105.csv" and row["row_hash"]
    assert row["load_run_id"] == r1["run_id"] and row["extract_date"]
    # Idempotent re-delivery; changed file creates a new partition.
    assert led.run(job, "2027-01", synthetic_rows())["status"] == "SKIPPED_UNCHANGED"
    cur = led.current["atp"]
    dup = [*synthetic_rows(), synthetic_rows()[0]]
    r_dup = led.run(job, "2027-02", dup)
    assert r_dup["status"] == "REJECTED" and "DUPLICATE_PK" in r_dup["reject_reasons"]
    assert led.current["atp"] == cur  # failed run leaves current untouched
    good = [{"id": "L9", "rp": "RP-A", "month": "2027-02", "fte": 1.0, "skill_id": "SK-1"}]
    blocked = led.run(job, "2027-02", good, variance_pct=9.0)
    assert blocked["status"] == "BLOCKED" and led.current["atp"] == cur
    try:
        led.run(
            job,
            "2027-02",
            good,
            variance_pct=9.0,
            override={"owner": "agent:planner", "rationale": "x"},
        )
        raise AssertionError("agent override must be refused")
    except PermissionError:
        pass
    ok = led.run(
        job,
        "2027-02",
        good,
        variance_pct=9.0,
        override={"owner": "role:finance-lead", "rationale": "synthetic"},
    )
    assert ok["status"] == "SUCCEEDED" and led.current["atp"] != cur
    assert ok["override"]["owner"] == "role:finance-lead"  # ledgered
    # Backfill is labelled and lands in its own partition.
    bf = led.run(job, "2027-01", synthetic_rows()[:1], backfill=True)
    assert bf["backfill"] is True and bf["partition"].endswith(":backfill")
    # Stale extract quarantines; freshness says STALE, not fresh.
    stale = led.run(
        job,
        "2027-03",
        [{"id": "L7", "rp": "RP-A", "month": "2027-03", "fte": 2.0, "skill_id": "SK-1"}],
        extract_age_days=40,
    )
    assert stale["quarantine"][0]["reason"] == "STALE_EXTRACT"
    assert led.freshness({"atp": 40}, jobs=[job])["atp"]["status"] == "STALE"
    assert led.freshness({"atp": 10}, jobs=[job])["atp"]["status"] == "FRESH"
    # Plan: dependency order + blocked/stale flags, no silent skip.
    dep = Job("views-monthly", "views", "monthly", depends_on=("atp-monthly",))
    plan = led.plan("2027-02", [dep, job], succeeded=(), ages={"atp": 40})
    assert [p["job"] for p in plan] == ["atp-monthly", "views-monthly"]
    assert plan[0]["status"] == "STALE" and plan[1]["status"] == "BLOCKED"
    assert plan[1]["blocked_by"] == ["atp-monthly"]
    # Promoted partitions are immutable from the caller's side.
    leaked = led.current_rows("atp")
    leaked[0]["fte"] = 999
    assert led.current_rows("atp")[0]["fte"] != 999
    for r in led.runs:
        logger.info(
            "%s", {k: r[k] for k in ("run_id", "job", "cycle", "status", "accepted", "quarantined")}
        )
    logger.info("exceptions: %s", led.exception_report(r1["run_id"]))
    logger.info("OK")
