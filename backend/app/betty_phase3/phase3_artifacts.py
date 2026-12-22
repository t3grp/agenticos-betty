"""Betty Phase 3 artifact views (issue #387, 10-day sprint workstream 2).

Every Phase 3 module output is renderable as one named artifact - a
brief, a reconciliation, an exception report, a sign-off queue and so
on - instead of an anonymous envelope payload. This module is the pure
registry plus the wrapper: it takes the plain JSON-shaped payload a
module already produced and names it, summarises its shape, hashes it
for provenance and attaches the owner roles whose sign-off the draft
needs.

Synthetic only, draft only, commits nothing: an artifact here is a
view. Persisting one and recording sign-off decisions against it is
the store layer's job, and even a fully signed-off artifact commits no
headcount, budget or hire - it is a record that named owners reviewed
a draft. Agents draft; only named owner roles sign off.

Payroll/compensation/person columns are refused anywhere in the
payload, at any depth, before an artifact is built. This guard scans
field names only; values are intentionally not scanned or classified.
It is a synthetic-feature schema guard, not general DLP or a client-data
screen, so value scanning requires separately agreed scope.
"""

import hashlib
import json
import re
from dataclasses import dataclass
from typing import Any

# Payroll/compensation/person field names, matched on the key only and at
# any depth. The key is split into lower-case tokens on separators and
# camelCase, and tokens are matched whole, so `base_salary`, `grossPay`,
# `NRIC`, `owner_name` and `Employee Name` match while `enrichment`,
# `compensating_controls`, `ip_address`, `company`, `payload` and
# `skill_name` do not. Only stems that cannot sit inside an ordinary word
# are also matched as a substring (for run-together keys like `basesalary`).
FORBIDDEN_COLUMNS = frozenset(
    {"payroll", "compensation", "salary", "bonus", "pay", "comp", "person_name"}
)
# Whole tokens.
FORBIDDEN_TOKENS = frozenset(
    {
        "salary",
        "salaries",
        "payroll",
        "payslip",
        "compensation",
        "remuneration",
        "wage",
        "wages",
        "bonus",
        "bonuses",
        "income",
        "pay",
        "ssn",
        "dob",
        "nric",
        "passport",
        "birthdate",
        "birthday",
        "email",
        "mail",
        "phone",
        "telephone",
    }
)
# These are report/template/system labels, not person or payroll fields.
# Keep this allowlist exact: broader prefix exceptions can hide real fields.
SAFE_FIELD_NAMES = frozenset({"net_income", "email_template", "phone_system", "wage_gap_report"})
SAFE_FIELD_COMPACT = frozenset(name.replace("_", "") for name in SAFE_FIELD_NAMES)
PERSON_NUMBER_QUALIFIERS = frozenset({"no", "num", "number", "id"})
PERSON_NUMBER_FIELDS = frozenset({"contact", "reviewer", "approver", "user"})
# Substrings of the compacted key, for stems no ordinary word contains.
FORBIDDEN_STEMS = (
    "salary",
    "payroll",
    "payslip",
    "compensation",
    "remuneration",
    "birthdate",
    "dateofbirth",
)
FORBIDDEN_EXACT = frozenset({"comp"})
# `address` is personal unless a technical qualifier says otherwise
# (`ip_address`, `mac_address`, `memory_address`).
TECHNICAL_ADDRESS_QUALIFIERS = frozenset(
    {"ip", "mac", "memory", "base", "remote", "host", "server", "url", "web", "network", "bind"}
)
# `mobile_no`, `mobile_number`: a mobile phone number, not a mobile app.
MOBILE_NUMBER_TOKENS = frozenset({"no", "num", "number", "phone", "tel"})
# A "name" field is refused only when it names a person.
PERSON_NAME_QUALIFIERS = frozenset(
    {
        "person",
        "employee",
        "staff",
        "full",
        "first",
        "last",
        "given",
        "sur",
        "family",
        "maiden",
        "candidate",
        "applicant",
        "holder",
        "owner",
        "contact",
        "spouse",
        "guardian",
        "kin",
        "reviewer",
        "approver",
        "user",
        "emergency",
    }
)
PERSON_NAME_COMPACT = frozenset(
    {"surname", "fullname", "firstname", "lastname", "givenname", "familyname", "maidenname"}
)
_CAMEL_BOUNDARY = re.compile(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")
_NON_ALNUM = re.compile(r"[^a-z0-9]+")

# Owner roles a sign-off decision may be recorded under. Role labels
# only - never a person name, never an agent.
OWNER_ROLES = (
    "rp_lead",
    "engine_lead",
    "tsc_finance",
    "cg_lead",
    "planning_lead",
    "tpo_lead",
)


@dataclass(frozen=True)
class ArtifactSpec:
    """The named artifact one Phase 3 module's output renders as."""

    slug: str
    kind: str
    title: str
    owner_role: str
    required_roles: tuple[str, ...]
    description: str


def _spec(
    slug: str,
    kind: str,
    title: str,
    owner_role: str,
    description: str,
    required_roles: tuple[str, ...] | None = None,
) -> ArtifactSpec:
    return ArtifactSpec(
        slug=slug,
        kind=kind,
        title=title,
        owner_role=owner_role,
        required_roles=required_roles or (owner_role,),
        description=description,
    )


# One artifact per Phase 3 module (24 modules + KB ingestion). The slug
# set must stay equal to the service MODULES registry; a test pins it.
ARTIFACT_SPECS: dict[str, ArtifactSpec] = {
    spec.slug: spec
    for spec in (
        _spec(
            "workshop_join_key",
            "exception_report",
            "Workshop join-key exception report",
            "planning_lead",
            "Composite join-key matches and the unmatched-line exception queue.",
        ),
        _spec(
            "talent_spine_data_loading",
            "load_report",
            "Talent spine load report",
            "planning_lead",
            "Extract load counts, quarantine reasons and provenance hashes.",
        ),
        _spec(
            "orchestrator",
            "brief",
            "Orchestrator draft brief",
            "planning_lead",
            "Draft brief and evidence pack; decisions stay draft until owners sign.",
        ),
        _spec(
            "talent_planning_5b",
            "plan",
            "Talent planning 5B split plan",
            "rp_lead",
            "5B channel split of synthetic demand, capped by affordability.",
            ("rp_lead", "tsc_finance"),
        ),
        _spec(
            "affordability",
            "affordability_statement",
            "Affordability statement",
            "tsc_finance",
            "Affordable line against ambition; placeholder revenue flagged.",
        ),
        _spec(
            "market_intelligence_sources",
            "exception_report",
            "Market intelligence exception report",
            "tpo_lead",
            "Source registry, accepted signals and quarantined exceptions.",
        ),
        _spec(
            "rules_sprint",
            "rule_register",
            "Rules sprint register",
            "planning_lead",
            "Accepted, shadow and rejected rules with gate gaps and conflicts.",
        ),
        _spec(
            "pilot_ao_brief",
            "brief",
            "Pilot AO brief",
            "rp_lead",
            "Pilot account brief with its evidence pack.",
        ),
        _spec(
            "demand_translation_reconciliations",
            "reconciliation",
            "Demand translation reconciliations",
            "planning_lead",
            "The three reconciliations; unmatched lines reported with owners.",
        ),
        _spec(
            "channel_routing_reskilling",
            "routing_board",
            "Channel routing board",
            "tpo_lead",
            "Reskill/build before buy routing for synthetic open roles.",
        ),
        _spec(
            "briefs_all_audiences",
            "brief_pack",
            "Audience brief pack",
            "planning_lead",
            "Draft briefs for every audience from one spine snapshot.",
        ),
        _spec(
            "atp_signoff",
            "sign_off_queue",
            "ATP sign-off queue",
            "rp_lead",
            "What awaits owner sign-off, with missing roles per submission.",
            ("rp_lead", "engine_lead", "tsc_finance", "cg_lead"),
        ),
        _spec(
            "deployment_aws",
            "readiness_report",
            "AWS deployment readiness report",
            "engine_lead",
            "Landing keys, IAM checklist gaps and release-gate blockers.",
        ),
        _spec(
            "pilot_support_rp_review",
            "review_pack",
            "Pilot support & RP review pack",
            "rp_lead",
            "Pilot review cycles, exception queue and draft brief.",
        ),
        _spec(
            "scheduled_refresh_analytical",
            "refresh_schedule",
            "Scheduled refresh plan",
            "planning_lead",
            "Refresh jobs, cadence and analytical-layer staleness preview.",
        ),
        _spec(
            "reconciliation_testing_rules",
            "test_report",
            "Reconciliation testing report",
            "planning_lead",
            "Rule results over synthetic lines, thresholds labelled pending.",
        ),
        _spec(
            "scale_out_plan",
            "readiness_report",
            "Scale-out readiness report",
            "planning_lead",
            "Onboarding waves and readiness gates for further RPs.",
        ),
        _spec(
            "care_maintenance_hooks",
            "hook_register",
            "Care & maintenance hook register",
            "engine_lead",
            "Hook list, severities and owner/deputy routing; alert or block only.",
        ),
        _spec(
            "agent_tuning",
            "tuning_report",
            "Agent tuning report",
            "engine_lead",
            "Bundle versions, scenario scores and regression flags per agent.",
        ),
        _spec(
            "production_uat_handover",
            "handover_pack",
            "Production UAT & handover pack",
            "engine_lead",
            "Entry criteria, UAT cases, handover pack and exit-gate state.",
        ),
        _spec(
            "connectors_security_pack",
            "security_pack",
            "Connectors & security pack",
            "engine_lead",
            "Route registry and transport per extract, with secret refusal.",
        ),
        _spec(
            "quarterly_5b_execution_views",
            "execution_view",
            "Quarterly 5B execution view",
            "rp_lead",
            "Channel mix by quarter against plan, read-only.",
        ),
        _spec(
            "security_review",
            "security_review",
            "Security review",
            "engine_lead",
            "Findings, severities and remediation owners for the Phase 3 surface.",
        ),
        _spec(
            "learning_loop",
            "proposal_queue",
            "Learning-loop proposal queue",
            "planning_lead",
            "Forecast-versus-actual scoring and typed proposals by owner role.",
        ),
        _spec(
            "kb_ingestion",
            "ingestion_report",
            "KB ingestion report",
            "planning_lead",
            "Classification, spine mapping, quarantine and draft artifacts per batch.",
        ),
    )
}


def _is_forbidden_key(key: Any) -> bool:
    """Whether one field name is a payroll/compensation/person column."""
    raw = str(key).strip()
    tokens = [t for t in _NON_ALNUM.split(_CAMEL_BOUNDARY.sub("_", raw).lower()) if t]
    if not tokens:
        return False
    compact = "".join(tokens)
    token_set = set(tokens)
    if raw.lower() in SAFE_FIELD_NAMES or compact in SAFE_FIELD_COMPACT:
        return False
    # Numeric suffixes are common in imported identifiers (for example nric1).
    if any(
        re.fullmatch(rf"{re.escape(token)}\d+", part)
        for token in FORBIDDEN_TOKENS
        for part in tokens
    ):
        return True
    if token_set & PERSON_NUMBER_FIELDS and token_set & PERSON_NUMBER_QUALIFIERS:
        return True
    if "ctc" in token_set or compact == "ctc":
        return True
    if raw.lower() in FORBIDDEN_COLUMNS or compact in FORBIDDEN_EXACT:
        return True
    if token_set & FORBIDDEN_TOKENS or any(stem in compact for stem in FORBIDDEN_STEMS):
        return True
    if "address" in token_set and not token_set & TECHNICAL_ADDRESS_QUALIFIERS:
        return True
    if "mobile" in token_set and token_set & MOBILE_NUMBER_TOKENS:
        return True
    if compact in PERSON_NAME_COMPACT:
        return True
    return "name" in token_set and bool(PERSON_NAME_QUALIFIERS & token_set)


def forbidden_columns_in(payload: Any) -> list[str]:
    """Payroll/compensation/person field names anywhere in a payload.

    Keys only, at any depth (dicts inside lists included); values are
    never inspected or returned. This is deliberately not value scanning
    or general DLP. Returns the offending field names,
    lower-cased and sorted.
    """
    found: set[str] = set()
    stack = [payload]
    while stack:
        item = stack.pop()
        if isinstance(item, dict):
            for key, value in item.items():
                if _is_forbidden_key(key):
                    found.add(str(key).strip().lower())
                stack.append(value)
        elif isinstance(item, (list, tuple)):
            stack.extend(item)
    return sorted(found)


def content_hash(payload: Any) -> str:
    """Stable provenance hash of one artifact body."""
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(raw.encode()).hexdigest()


def _sections(payload: Any) -> list[dict[str, Any]]:
    """Top-level shape of the body, so the UI can render named sections
    without knowing each module's schema."""
    if isinstance(payload, dict):
        sections = []
        for key in sorted(payload):
            value = payload[key]
            if isinstance(value, list):
                shape, count = "list", len(value)
            elif isinstance(value, dict):
                shape, count = "object", len(value)
            else:
                shape, count = "value", 1
            sections.append({"name": str(key), "shape": shape, "count": count})
        return sections
    if isinstance(payload, list):
        return [{"name": "items", "shape": "list", "count": len(payload)}]
    return [{"name": "value", "shape": "value", "count": 1}]


def build_artifact(slug: str, payload: Any) -> dict[str, Any]:
    """Wrap one module payload as its named draft artifact.

    Raises ValueError for an unknown slug or a payload carrying
    payroll/compensation/person columns (field names only).
    """
    spec = ARTIFACT_SPECS.get(slug)
    if spec is None:
        raise ValueError(f"unknown Phase 3 artifact slug: {slug}")
    bad = forbidden_columns_in(payload)
    if bad:
        raise ValueError(f"payroll/compensation columns are refused: {bad}")
    digest = content_hash(payload)
    return {
        "artifact_id": f"{slug}:{digest[:16]}",
        "slug": slug,
        "kind": spec.kind,
        "title": spec.title,
        "description": spec.description,
        "owner_role": spec.owner_role,
        "required_roles": list(spec.required_roles),
        "state": "draft",
        "synthetic": True,
        "data_classification": "synthetic only - no client data",
        "commits_nothing": True,
        "commitment_state": "none - draft record only, no headcount/budget/hire commit",
        "sign_off": {
            "state": "pending",
            "required_roles": list(spec.required_roles),
            "decisions": [],
        },
        "content_hash": digest,
        "sections": _sections(payload),
        "body": payload,
    }


def artifact_catalog() -> list[dict[str, Any]]:
    """Every named artifact the Phase 3 surface can render, slug order
    as registered (foundation modules first)."""
    return [
        {
            "slug": spec.slug,
            "kind": spec.kind,
            "title": spec.title,
            "description": spec.description,
            "owner_role": spec.owner_role,
            "required_roles": list(spec.required_roles),
        }
        for spec in ARTIFACT_SPECS.values()
    ]
