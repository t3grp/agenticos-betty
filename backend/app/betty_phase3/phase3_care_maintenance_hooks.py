"""Betty Phase 3 care & maintenance hooks. Synthetic only, stdlib only.

Evaluates CARE-01..CARE-10 from
betty-docs/phase3/phase3-care-maintenance-hooks.md over a monthly-cycle
snapshot. Hooks alert and block only; they never auto-commit headcount,
budget or hires and never auto-fix mappings or figures -- owners decide and
the decision log records it. Alerts carry owner roles, no personal data.
No network, secrets, or real person/client data.
"""

import json
import logging
from dataclasses import asdict, dataclass, field
from datetime import date

logger = logging.getLogger(__name__)

HOOK_OWNERS = {  # alert routing by role (deputy copied where named)
    "CARE-01": "TP&O",
    "CARE-02": "TP&O",
    "CARE-03": "TP&O",
    "CARE-04": "CG Lead",
    "CARE-05": "TP&O",
    "CARE-06": "RP",
    "CARE-07": "TSC/Finance",
    "CARE-08": "Admin",
    "CARE-09": "TP&O",
    "CARE-10": "TP&O",
}


@dataclass
class CycleSnapshot:
    extract_age_days: int
    daily_route: bool = False
    quarantine_pct: float = 0.0
    rejected_files: int = 0
    unmatched_join_pct: float = 0.0
    prior_unmatched_join_pct: float = 0.0
    max_reconciliation_variance_pct: float = 0.0
    provenance_complete_pct: float = 100.0
    unsigned_commitments_over_sla: int = 0
    revenue_extract_loaded: bool = True
    invalid_output_rows: int = 0
    access_review_due: bool = False
    secret_rotation_due: bool = False
    new_unmatched_variants: list[str] = field(default_factory=list)
    cycle_on_time: bool = True
    signoff_sla_adherence_pct: float = 100.0
    stale_brief_incidents: int = 0
    hook_false_positives: int = 0
    hooks_fired: int = 0

    def validate(self) -> None:
        for name in (
            "extract_age_days",
            "rejected_files",
            "unsigned_commitments_over_sla",
            "invalid_output_rows",
            "stale_brief_incidents",
            "hook_false_positives",
            "hooks_fired",
        ):
            v = getattr(self, name)
            if isinstance(v, bool) or not isinstance(v, int) or v < 0:
                raise ValueError(f"{name} must be an int >= 0")
        for name in (
            "quarantine_pct",
            "unmatched_join_pct",
            "prior_unmatched_join_pct",
            "max_reconciliation_variance_pct",
            "provenance_complete_pct",
            "signoff_sla_adherence_pct",
        ):
            v = getattr(self, name)
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= 100:
                raise ValueError(f"{name} must be a percentage in 0..100")


@dataclass(frozen=True)
class Alert:
    hook: str
    severity: str  # block | warn
    detail: str
    owner_role: str
    deputy_role: str = ""

    def __post_init__(self) -> None:
        if self.severity not in {"block", "warn"}:
            raise ValueError(f"invalid severity {self.severity!r}")
        if self.hook not in HOOK_OWNERS:
            raise ValueError(f"unknown hook {self.hook!r}")


def _alert(hook: str, severity: str, detail: str, deputy: str = "") -> Alert:
    return Alert(hook, severity, detail, HOOK_OWNERS[hook], deputy)


def evaluate(
    s: CycleSnapshot,
    quarantine_threshold: float = 5.0,
    variance_threshold: float = 5.0,
    join_rise_threshold_pp: float = 0.0,
) -> list[Alert]:
    s.validate()
    for name, v in (
        ("quarantine_threshold", quarantine_threshold),
        ("variance_threshold", variance_threshold),
        ("join_rise_threshold_pp", join_rise_threshold_pp),
    ):
        if v < 0:
            raise ValueError(f"{name} must be >= 0")
    alerts: list[Alert] = []
    fresh_limit = 2 if s.daily_route else 35  # CARE-01
    if s.extract_age_days > fresh_limit:
        alerts.append(
            _alert(
                "CARE-01",
                "warn",
                f"extract {s.extract_age_days}d old (limit {fresh_limit}d); brief banner: stale",
            )
        )
    if s.rejected_files or s.quarantine_pct > quarantine_threshold:  # CARE-02
        alerts.append(
            _alert(
                "CARE-02",
                "block",
                f"rejected_files={s.rejected_files} quarantine {s.quarantine_pct}% "
                f"(threshold {quarantine_threshold}%); block cycle close",
            )
        )
    if s.unmatched_join_pct - s.prior_unmatched_join_pct > join_rise_threshold_pp:  # CARE-03
        alerts.append(
            _alert(
                "CARE-03",
                "warn",
                f"unmatched join {s.unmatched_join_pct}% vs prior "
                f"{s.prior_unmatched_join_pct}%; mapping-table review task",
            )
        )
    if s.max_reconciliation_variance_pct > variance_threshold:  # CARE-04
        alerts.append(
            _alert(
                "CARE-04",
                "block",
                f"reconciliation variance {s.max_reconciliation_variance_pct}% "
                f"> {variance_threshold}%; hold brief",
            )
        )
    if s.provenance_complete_pct < 100.0:  # CARE-05
        alerts.append(
            _alert(
                "CARE-05",
                "block",
                f"provenance {s.provenance_complete_pct}% complete; block brief publish",
            )
        )
    if s.unsigned_commitments_over_sla:  # CARE-06
        alerts.append(
            _alert(
                "CARE-06",
                "warn",
                f"{s.unsigned_commitments_over_sla} unsigned draft commitment(s) over SLA",
                deputy="Deputy RP",
            )
        )
    if not s.revenue_extract_loaded:  # CARE-07
        alerts.append(
            _alert(
                "CARE-07",
                "warn",
                "affordability placeholder flag in every brief until revenue loads",
            )
        )
    if s.access_review_due or s.secret_rotation_due:  # CARE-08
        due = [
            n
            for n, flag in (
                ("quarterly access review", s.access_review_due),
                ("secret rotation", s.secret_rotation_due),
            )
            if flag
        ]
        alerts.append(
            _alert(
                "CARE-08",
                "warn",
                f"{' + '.join(due)} due; vault reference check (no secret values)",
            )
        )
    if s.new_unmatched_variants:  # CARE-09
        alerts.append(
            _alert(
                "CARE-09",
                "warn",
                f"new unmatched variants {sorted(s.new_unmatched_variants)}; "
                "version mapping table, re-run join health (no auto-fix)",
            )
        )
    if s.invalid_output_rows:  # CARE-10
        alerts.append(
            _alert(
                "CARE-10",
                "block",
                f"{s.invalid_output_rows} invalid output row(s) quarantined; incident note",
            )
        )
    return alerts


def cycle_decision(alerts: list[Alert]) -> dict:
    """Derived gates: any block alert blocks publish and cycle close."""
    blocking = [a.hook for a in alerts if a.severity == "block"]
    return {
        "publish_brief": not blocking,
        "close_cycle": not blocking,
        "blocking_hooks": blocking,
        "auto_commit": False,
        "auto_fix": False,
    }  # hooks never do either


def care_metrics(s: CycleSnapshot) -> dict:
    s.validate()
    return {
        "cycle_on_time": s.cycle_on_time,
        "quarantine_pct": s.quarantine_pct,
        "unmatched_join_pct": s.unmatched_join_pct,
        "reconciliation_variance_pct": s.max_reconciliation_variance_pct,
        "signoff_sla_adherence_pct": s.signoff_sla_adherence_pct,
        "stale_brief_incidents": s.stale_brief_incidents,
        "stale_brief_target_met": s.stale_brief_incidents == 0,
        "hook_false_positive_rate_pct": round(100.0 * s.hook_false_positives / s.hooks_fired, 2)
        if s.hooks_fired
        else 0.0,
    }


def quarterly_due(last_done: date, today: date, period_days: int = 90) -> bool:
    """CARE-08 helper: quarterly access/mapping/security/retention sweep."""
    if period_days <= 0:
        raise ValueError("period_days must be > 0")
    return (today - last_done).days >= period_days


def self_check() -> dict:
    clean = CycleSnapshot(extract_age_days=7)
    assert evaluate(clean) == [] and cycle_decision([])["publish_brief"]
    stale = CycleSnapshot(
        extract_age_days=40,
        quarantine_pct=9.0,
        rejected_files=1,
        unmatched_join_pct=6.0,
        prior_unmatched_join_pct=2.0,
        max_reconciliation_variance_pct=8.0,
        provenance_complete_pct=98.0,
        unsigned_commitments_over_sla=2,
        revenue_extract_loaded=False,
        invalid_output_rows=3,
        access_review_due=True,
        secret_rotation_due=True,
        new_unmatched_variants=["SK-NEW"],
    )
    alerts = evaluate(stale)
    assert {a.hook for a in alerts} == set(HOOK_OWNERS), alerts  # CARE-01..10 all fire
    decision = cycle_decision(alerts)
    assert not decision["publish_brief"] and not decision["auto_commit"]
    # Daily route freshness is stricter; boundary values stay quiet.
    assert evaluate(CycleSnapshot(extract_age_days=2, daily_route=True)) == []
    assert evaluate(CycleSnapshot(extract_age_days=35, quarantine_pct=5.0)) == []
    assert [a.hook for a in evaluate(CycleSnapshot(extract_age_days=3, daily_route=True))] == [
        "CARE-01"
    ]
    assert quarterly_due(date(2027, 1, 1), date(2027, 4, 1))
    assert not quarterly_due(date(2027, 1, 1), date(2027, 2, 1))
    try:
        CycleSnapshot(extract_age_days=-1).validate()
        raise AssertionError("negative age accepted")
    except ValueError:
        pass
    return {
        "clean_alerts": [],
        "stale_alerts": [asdict(a) for a in alerts],
        "stale_decision": decision,
        "clean_metrics": care_metrics(clean),
    }


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logger.info("%s", json.dumps(self_check(), indent=2))
