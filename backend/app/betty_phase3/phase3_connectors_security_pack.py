"""Betty Phase 3 connectors security-pack scaffold. Synthetic only, stdlib only.

Route registry + payload validator per specs/phase3-connectors-security-pack.md.
Same contract for file extracts and connectors. Secrets are referenced by
vault name only; no secret values, network, or real person/client data.
"""
from __future__ import annotations

import json
from dataclasses import dataclass

FORBIDDEN_FIELDS = {"payroll", "compensation", "salary", "person_name", "email"}
VALID_RPS = {"SAP", "Oracle"}


@dataclass(frozen=True)
class Route:
    name: str
    required_fields: tuple[str, ...]
    primary_key: tuple[str, ...]
    owner_role: str
    cadence: str = "monthly"
    secret_ref: str = ""  # vault reference name only, never a value


ROUTES = {
    r.name: r for r in [
        Route("ap27", ("account_id", "account_name", "rp", "cg_lead", "month",
                       "ap27_revenue", "ambition_headcount",
                       "strategic_initiative_flag", "extract_date"),
              ("account_id", "rp", "month"), "CG Lead"),
        Route("atp", ("atp_line_id", "rp", "skill_id", "skill_name", "month",
                      "atp_fte", "official_submission_flag", "submission_date",
                      "extract_date"), ("atp_line_id",), "TP&O"),
        Route("myscheduling", ("role_id", "account_id", "rp", "skill_id", "level",
                               "location", "channel", "open_date", "ageing_days",
                               "status", "extract_date"), ("role_id",), "RP"),
        Route("mms", ("opportunity_id", "account_id", "rp", "stage",
                      "expected_revenue", "expected_start_month", "probability",
                      "extract_date"), ("opportunity_id",), "CG Lead"),
        Route("revenue", ("rp", "month", "revenue", "revenue_growth_rate",
                          "headcount_baseline", "extract_date"),
              ("rp", "month"), "TSC/Finance"),
    ]
}


def validate(route_name: str, rows: list[dict]) -> dict:
    """Reject-file errors vs quarantine-row errors, per spec."""
    route = ROUTES[route_name]
    reject, quarantine, seen = [], [], set()
    for i, row in enumerate(rows):
        if FORBIDDEN_FIELDS & set(row):
            reject.append(f"row {i}: forbidden field present")
        missing = [f for f in route.required_fields if f not in row]
        if missing:
            reject.append(f"row {i}: missing {missing}")
            continue
        if row.get("rp") not in VALID_RPS:
            reject.append(f"row {i}: invalid rp {row.get('rp')!r}")
        pk = tuple(row[k] for k in route.primary_key)
        if pk in seen:
            reject.append(f"row {i}: duplicate primary key")
        seen.add(pk)
        if route_name == "mms" and not 0 <= row["probability"] <= 1:
            quarantine.append(f"row {i}: probability outside 0-1")
        if route_name == "myscheduling" and row["ageing_days"] < 0:
            quarantine.append(f"row {i}: negative ageing_days")
    return {"route": route_name, "verdict": "REJECT" if reject else "ACCEPT",
            "rows": len(rows), "reject": reject, "quarantine": quarantine}


if __name__ == "__main__":
    synthetic = {
        "atp": [{"atp_line_id": "ATP-001", "rp": "SAP", "skill_id": "SK-01",
                 "skill_name": "Synthetic Skill", "month": "2027-02", "atp_fte": 10.0,
                 "official_submission_flag": True, "submission_date": "2027-01-08",
                 "extract_date": "2027-01-08"}],
        "mms": [{"opportunity_id": "OPP-001", "account_id": "ACC-001", "rp": "Oracle",
                 "stage": "qualify", "expected_revenue": 100.0,
                 "expected_start_month": "2027-03", "probability": 1.5,
                 "extract_date": "2027-01-08"}],
    }
    print(json.dumps([validate(k, v) for k, v in synthetic.items()], indent=2))
