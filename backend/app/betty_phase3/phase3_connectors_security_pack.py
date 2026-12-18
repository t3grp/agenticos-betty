"""Betty Phase 3 connectors security pack. Synthetic only, stdlib only.

Route registry + payload validator per
betty-docs/phase3/phase3-connectors-security-pack.md. The same schema,
validation and provenance contract applies to file extracts and connectors --
a connector is never a weaker path. Secrets are vault references by name
only; no secret values, network, or real person/client data.
"""

import hashlib
import json
import logging
import re
from dataclasses import dataclass
from datetime import date

logger = logging.getLogger(__name__)

FORBIDDEN_FIELDS = {
    "payroll",
    "compensation",
    "salary",
    "person_name",
    "email",
    "person_email",
    "full_name",
    "bank_account",
}
VALID_RPS = {"SAP", "Oracle"}
FILENAME_RE = re.compile(r"^betty_[a-z0-9_]+_\d{8}\.csv$")
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
VAULT_REF_RE = re.compile(r"^vault:[A-Za-z0-9/_-]+$")
# Numeric fields that must never be negative (quarantine) per route contract.
NON_NEGATIVE = {
    "ap27_revenue",
    "ambition_headcount",
    "atp_fte",
    "ageing_days",
    "expected_revenue",
    "revenue",
    "headcount_baseline",
}
MONTH_FIELDS = {"month", "expected_start_month"}
DATE_FIELDS = {"extract_date", "submission_date", "open_date"}


@dataclass(frozen=True)
class Route:
    name: str
    required_fields: tuple[str, ...]
    primary_key: tuple[str, ...]
    owner_role: str
    cadence: str = "monthly"  # monthly (MVP) | daily (only if Feb decision approves)
    secret_ref: str = ""  # vault reference name only, never a value
    enabled: bool = True  # kill switch: False => fall back to file extract

    def validate_config(self) -> list[str]:
        errors = []
        if self.cadence not in {"monthly", "daily"}:
            errors.append(f"{self.name}: invalid cadence {self.cadence!r}")
        if self.secret_ref and not VAULT_REF_RE.match(self.secret_ref):
            errors.append(f"{self.name}: secret_ref must be vault:<name>, never a value")
        if not set(self.primary_key) <= set(self.required_fields):
            errors.append(f"{self.name}: primary key not in required fields")
        return errors


ROUTES = {
    r.name: r
    for r in [
        Route(
            "ap27",
            (
                "account_id",
                "account_name",
                "rp",
                "cg_lead",
                "month",
                "ap27_revenue",
                "ambition_headcount",
                "strategic_initiative_flag",
                "extract_date",
            ),
            ("account_id", "rp", "month"),
            "CG Lead",
            secret_ref="vault:betty/ap27",
        ),
        Route(
            "atp",
            (
                "atp_line_id",
                "rp",
                "skill_id",
                "skill_name",
                "month",
                "atp_fte",
                "official_submission_flag",
                "submission_date",
                "extract_date",
            ),
            ("atp_line_id",),
            "TP&O",
            secret_ref="vault:betty/atp",
        ),
        Route(
            "myscheduling",
            (
                "role_id",
                "account_id",
                "rp",
                "skill_id",
                "level",
                "location",
                "channel",
                "open_date",
                "ageing_days",
                "status",
                "extract_date",
            ),
            ("role_id",),
            "RP",
            secret_ref="vault:betty/myscheduling",
        ),
        Route(
            "mms",
            (
                "opportunity_id",
                "account_id",
                "rp",
                "stage",
                "expected_revenue",
                "expected_start_month",
                "probability",
                "extract_date",
            ),
            ("opportunity_id",),
            "CG Lead",
            secret_ref="vault:betty/mms",
        ),
        Route(
            "revenue",
            ("rp", "month", "revenue", "revenue_growth_rate", "headcount_baseline", "extract_date"),
            ("rp", "month"),
            "TSC/Finance",
            secret_ref="vault:betty/revenue",
        ),
    ]
}


def row_hash(row: dict) -> str:
    return hashlib.sha256(json.dumps(row, sort_keys=True, default=str).encode()).hexdigest()


def effective_transport(route: Route, connector_approved: bool) -> str:
    """Kill switch / fallback: disabled or unapproved connector => file extract."""
    if route.enabled and connector_approved:
        return "connector"
    return "file_extract"


def validate(
    route_name: str,
    rows: list[dict],
    today: date | None = None,
    filename: str = "",
    known_account_ids: set[str] | None = None,
    known_skill_ids: set[str] | None = None,
    stale_days: int = 35,
) -> dict:
    """Reject-file errors vs quarantine-row errors, per spec, plus audit counts."""
    if route_name not in ROUTES:
        raise ValueError(f"unknown route {route_name!r}; known: {sorted(ROUTES)}")
    route = ROUTES[route_name]
    reject: list[str] = list(route.validate_config())
    quarantine: list[str] = []
    if filename and not FILENAME_RE.match(filename):
        reject.append(f"filename {filename!r} not betty_<extract>_<yyyymmdd>.csv")
    seen: set[tuple] = set()
    quarantined_rows: set[int] = set()
    unmatched = 0
    for i, row in enumerate(rows):
        if not isinstance(row, dict):
            reject.append(f"row {i}: not an object")
            continue
        lowered = {str(k).lower() for k in row}
        if FORBIDDEN_FIELDS & lowered:
            reject.append(f"row {i}: forbidden field present {sorted(FORBIDDEN_FIELDS & lowered)}")
        missing = [f for f in route.required_fields if f not in row or row[f] in (None, "")]
        if missing:
            reject.append(f"row {i}: missing {missing}")
            continue
        if row.get("rp") not in VALID_RPS:
            reject.append(f"row {i}: invalid rp {row.get('rp')!r}")
        for f in MONTH_FIELDS & set(row):
            if not MONTH_RE.match(str(row[f])):
                reject.append(f"row {i}: invalid {f} {row[f]!r}")
        for f in DATE_FIELDS & set(row):
            try:
                parsed = date.fromisoformat(str(row[f]))
            except ValueError:
                reject.append(f"row {i}: invalid {f} {row[f]!r}")
                continue
            if f == "extract_date" and today is not None:
                age = (today - parsed).days
                if age > stale_days:
                    quarantine.append(f"row {i}: extract {age}d stale (>{stale_days}d)")
                    quarantined_rows.add(i)
                elif age < 0:
                    quarantine.append(f"row {i}: extract_date in the future")
                    quarantined_rows.add(i)
        pk = tuple(row[k] for k in route.primary_key)
        if pk in seen:
            reject.append(f"row {i}: duplicate primary key {pk}")
        seen.add(pk)
        for f in NON_NEGATIVE & set(row):
            v = row[f]
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                quarantine.append(f"row {i}: {f} must be numeric")
                quarantined_rows.add(i)
            elif v < 0:
                quarantine.append(f"row {i}: negative {f}")
                quarantined_rows.add(i)
        if route_name == "mms":
            p = row["probability"]
            if isinstance(p, bool) or not isinstance(p, (int, float)) or not 0 <= p <= 1:
                quarantine.append(f"row {i}: probability outside 0-1")
                quarantined_rows.add(i)
        if known_account_ids is not None and row.get("account_id") not in (
            None,
            *known_account_ids,
        ):
            quarantine.append(f"row {i}: unmatched account_id")
            quarantined_rows.add(i)
            unmatched += 1
        if known_skill_ids is not None and row.get("skill_id") not in (None, *known_skill_ids):
            quarantine.append(f"row {i}: unmatched skill_id")
            quarantined_rows.add(i)
            unmatched += 1
    verdict = "REJECT" if reject else ("ACCEPT_WITH_QUARANTINE" if quarantine else "ACCEPT")
    return {
        "route": route_name,
        "owner_role": route.owner_role,
        "cadence": route.cadence,
        "verdict": verdict,
        "rows_received": len(rows),
        "rows_accepted": 0 if reject else len(rows) - len(quarantined_rows),
        "rows_quarantined": len(quarantined_rows),
        "unmatched_join_pct": round(100.0 * unmatched / len(rows), 2) if rows else 0.0,
        "reject": reject,
        "quarantine": quarantine,
        "row_hashes": [row_hash(r) for r in rows if isinstance(r, dict)],
    }


def synthetic_payloads() -> dict[str, list[dict]]:
    """One clean synthetic row per route (all five must ACCEPT)."""
    d = "2027-01-08"
    return {
        "ap27": [
            {
                "account_id": "ACC-001",
                "account_name": "Synthetic Account",
                "rp": "SAP",
                "cg_lead": "CG Lead",
                "month": "2027-02",
                "ap27_revenue": 100.0,
                "ambition_headcount": 10,
                "strategic_initiative_flag": True,
                "extract_date": d,
            }
        ],
        "atp": [
            {
                "atp_line_id": "ATP-001",
                "rp": "SAP",
                "skill_id": "SK-01",
                "skill_name": "Synthetic Skill",
                "month": "2027-02",
                "atp_fte": 10.0,
                "official_submission_flag": True,
                "submission_date": d,
                "extract_date": d,
            }
        ],
        "myscheduling": [
            {
                "role_id": "ROLE-001",
                "account_id": "ACC-001",
                "rp": "Oracle",
                "skill_id": "SK-01",
                "level": "L5",
                "location": "Synthetic City",
                "channel": "buy",
                "open_date": d,
                "ageing_days": 3,
                "status": "open",
                "extract_date": d,
            }
        ],
        "mms": [
            {
                "opportunity_id": "OPP-001",
                "account_id": "ACC-001",
                "rp": "Oracle",
                "stage": "qualify",
                "expected_revenue": 100.0,
                "expected_start_month": "2027-03",
                "probability": 0.5,
                "extract_date": d,
            }
        ],
        "revenue": [
            {
                "rp": "SAP",
                "month": "2027-02",
                "revenue": 1000.0,
                "revenue_growth_rate": 0.05,
                "headcount_baseline": 100,
                "extract_date": d,
            }
        ],
    }


def self_check() -> dict:
    today = date(2027, 1, 15)
    clean = {
        k: validate(
            k,
            v,
            today=today,
            filename=f"betty_{k}_20270108.csv",
            known_account_ids={"ACC-001"},
            known_skill_ids={"SK-01"},
        )
        for k, v in synthetic_payloads().items()
    }
    assert all(v["verdict"] == "ACCEPT" for v in clean.values()), clean
    planted = validate(
        "mms",
        [
            dict(synthetic_payloads()["mms"][0], probability=1.5),
            dict(synthetic_payloads()["mms"][0], probability=0.5),
        ],
        today=today,
    )  # duplicate PK rejects; bad probability quarantines
    assert planted["verdict"] == "REJECT" and planted["quarantine"], planted
    forbidden = validate("atp", [dict(synthetic_payloads()["atp"][0], salary=1)], today=today)
    assert forbidden["verdict"] == "REJECT"
    stale = validate(
        "revenue",
        [dict(synthetic_payloads()["revenue"][0], extract_date="2026-01-01")],
        today=today,
    )
    assert stale["verdict"] == "ACCEPT_WITH_QUARANTINE" and stale["rows_accepted"] == 0
    # Kill switch: disabled route or unapproved connector falls back to file.
    assert effective_transport(ROUTES["myscheduling"], connector_approved=True) == "connector"
    assert effective_transport(ROUTES["myscheduling"], connector_approved=False) == "file_extract"
    disabled = Route(
        "myscheduling", ROUTES["myscheduling"].required_fields, ("role_id",), "RP", enabled=False
    )
    assert effective_transport(disabled, connector_approved=True) == "file_extract"
    bad_secret = Route(
        "atp",
        ROUTES["atp"].required_fields,
        ("atp_line_id",),
        "TP&O",
        secret_ref="raw-value-not-a-ref",
    )
    assert bad_secret.validate_config()
    return {
        "clean_verdicts": {k: v["verdict"] for k, v in clean.items()},
        "planted_mms": {k: planted[k] for k in ("verdict", "reject", "quarantine")},
        "forbidden_atp_verdict": forbidden["verdict"],
        "stale_revenue_verdict": stale["verdict"],
        "kill_switch_fallback": "file_extract",
    }


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logger.info("%s", json.dumps(self_check(), indent=2))
