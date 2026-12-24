"""Adapter between the Phase 3 synthetic modules and the HTTP API.

The modules under `app.betty_phase3` are pure Python, stateless and
synthetic-only (draft PRs #388-#411, issue #387). This service is the
only place that imports them, and it imports each one lazily per call:

- a module whose PR has not merged yet answers 503 naming the module,
  instead of stopping the whole application booting at import time;
- nothing here writes to the database, a table or a file, so there is
  no persistence to isolate per organization and no commit path;
- agents draft, owners sign off: every answer is a draft, and the one
  decision endpoint is a preview that validates an owner decision
  against a freshly built synthetic submission and discards it. A real
  sign-off queue needs durable storage and audit - use the existing
  workflow approvals surface for that, not this synthetic preview.

Default-off, following `app.services.bee_runtime`: the synthetic API
answers only when `BETTY_PHASE3_SYNTHETIC_ENABLED` is exactly `1`.
Unlike BEE staging there is no organization pin, because nothing is
staged or read: the `betty:view` permission on the router (owner and
admin only) is the gate, and the data is synthetic by construction.

The Bedrock seam at the end of this module is the one place a Phase 3
draft may come from a model: default-off, pinned to one organization,
resolved through the existing model-profile machinery (ambient AWS
identity, no stored key), provenance-labelled, and still only a draft
for a named owner role. With any piece missing it falls back to a
labelled synthetic draft instead of calling a model.

Caller-supplied rows are never echoed back or logged. Spine and
affordability answers carry counts, quarantine reasons and provenance
hashes only, and payroll/compensation columns are refused up front.
"""

import hashlib
import importlib
import importlib.util
import os
import re
from collections import Counter
from collections.abc import Awaitable, Callable
from dataclasses import asdict, is_dataclass
from datetime import UTC, date, datetime
from enum import Enum
from types import ModuleType
from typing import Any
from uuid import UUID

from app.core.exceptions import (
    AuthorizationError,
    ConfigurationError,
    ValidationError,
)
from app.core.permissions import AuthContext
from app.schemas.betty_phase3 import (
    AffordabilityRequest,
    AgentTuningRequest,
    BedrockDraftRequest,
    BriefsRequest,
    CareHooksRequest,
    ChannelRoutingRequest,
    ConnectorsSecurityRequest,
    DeploymentAwsRequest,
    FirecrawlScrapeRequest,
    LearningLoopRequest,
    LearningOutcomeInput,
    OrchestratorDraftRequest,
    Phase3Envelope,
    PilotAmbitionInput,
    PilotAtpInput,
    PilotRoleInput,
    PilotSupportRequest,
    ProductionUatRequest,
    Quarterly5bRequest,
    QuarterlyAmbitionInput,
    QuarterlyAtpInput,
    QuarterlyRoleInput,
    ReconciliationsRequest,
    ReconciliationTestingRequest,
    ReconLineInput,
    ReleaseGatesInput,
    RuleInputsInput,
    ScaleOutRequest,
    ScaleOutRpInput,
    ScheduledRefreshJobInput,
    ScheduledRefreshRequest,
    SecurityReviewRequest,
    SignOffPreviewRequest,
    SpineLoadRequest,
)

ENABLED_ENV = "BETTY_PHASE3_SYNTHETIC_ENABLED"

# Bedrock seam (issue #387): a second, separate default-off flag. The
# synthetic API being on never implies model spend; Bedrock drafting
# additionally needs BETTY_PHASE3_BEDROCK_ENABLED=1, the organization pin
# below, and a Bedrock model profile in that organization. Any missing
# piece answers with the labelled synthetic fallback, never a model call.
BEDROCK_ENABLED_ENV = "BETTY_PHASE3_BEDROCK_ENABLED"
# The same pin embedding resolution uses for the backend AWS identity:
# ambient credentials are deployment-wide, so exactly one organization
# may spend them.
BEDROCK_ORGANIZATION_ENV = "BETTY_BEDROCK_ORGANIZATION_ID"
# Which profile in the pinned organization: an explicit profile id wins,
# otherwise the label the Betty agent seed already uses.
BEDROCK_PROFILE_ID_ENV = "BETTY_PHASE3_BEDROCK_PROFILE_ID"
BEDROCK_PROFILE_LABEL_ENV = "BETTYOS_MODEL_PROFILE"
BEDROCK_PROVIDER = "bedrock"
BEDROCK_MAX_OUTPUT_CHARS = 8000

# slug -> (module, draft PR that adds it). Foundation #388-#395 first;
# the reconciliations / channel-routing / briefs / sign-off modules the
# routes also expose are #397, #398, #399 and #408.
MODULES: dict[str, tuple[str, int]] = {
    "workshop_join_key": ("app.betty_phase3.phase3_workshop_join_key", 388),
    "talent_spine_data_loading": (
        "app.betty_phase3.phase3_talent_spine_data_loading",
        389,
    ),
    "orchestrator": ("app.betty_phase3.phase3_orchestrator", 390),
    "talent_planning_5b": ("app.betty_phase3.phase3_talent_planning_5b", 391),
    "affordability": ("app.betty_phase3.phase3_affordability", 392),
    "market_intelligence_sources": (
        "app.betty_phase3.phase3_market_intelligence_sources",
        393,
    ),
    "rules_sprint": ("app.betty_phase3.phase3_rules_sprint", 394),
    "pilot_ao_brief": ("app.betty_phase3.phase3_pilot_ao_brief", 395),
    "demand_translation_reconciliations": (
        "app.betty_phase3.phase3_demand_translation_reconciliations",
        397,
    ),
    "channel_routing_reskilling": (
        "app.betty_phase3.phase3_channel_routing_reskilling",
        398,
    ),
    "briefs_all_audiences": ("app.betty_phase3.phase3_briefs_all_audiences", 399),
    "atp_signoff": ("app.betty_phase3.phase3_atp_signoff", 408),
    # Integration-2: the remaining twelve modules.
    "deployment_aws": ("app.betty_phase3.phase3_deployment_aws", 396),
    "pilot_support_rp_review": ("app.betty_phase3.phase3_pilot_support_rp_review", 400),
    "scheduled_refresh_analytical": (
        "app.betty_phase3.phase3_scheduled_refresh_analytical",
        401,
    ),
    "reconciliation_testing_rules": (
        "app.betty_phase3.phase3_reconciliation_testing_rules",
        402,
    ),
    "scale_out_plan": ("app.betty_phase3.phase3_scale_out_plan", 403),
    "care_maintenance_hooks": ("app.betty_phase3.phase3_care_maintenance_hooks", 404),
    "agent_tuning": ("app.betty_phase3.phase3_agent_tuning", 405),
    "production_uat_handover": ("app.betty_phase3.phase3_production_uat_handover", 406),
    "connectors_security_pack": ("app.betty_phase3.phase3_connectors_security_pack", 407),
    "quarterly_5b_execution_views": (
        "app.betty_phase3.phase3_quarterly_5b_execution_views",
        409,
    ),
    "security_review": ("app.betty_phase3.phase3_security_review", 410),
    "learning_loop": ("app.betty_phase3.phase3_learning_loop", 411),
    # Knowledge-base ingestion workflow (refs #387).
    "kb_ingestion": ("app.betty_phase3.phase3_kb_ingestion", 387),
}

FORBIDDEN_COLUMNS = frozenset(
    {"payroll", "compensation", "salary", "bonus", "pay", "comp", "person_name"}
)


def enabled() -> bool:
    return os.environ.get(ENABLED_ENV) == "1"


def _require_enabled() -> None:
    if not enabled():
        raise ConfigurationError(
            message=(f"Betty Phase 3 synthetic API is disabled; set {ENABLED_ENV}=1 to enable it")
        )


def _load(slug: str) -> ModuleType:
    module_name, pr_number = MODULES[slug]
    try:
        return importlib.import_module(module_name)
    except ModuleNotFoundError as exc:
        if exc.name and (exc.name == module_name or module_name.startswith(f"{exc.name}.")):
            raise ConfigurationError(
                message=(
                    f"Betty Phase 3 module {slug} is not merged yet "
                    f"(draft PR #{pr_number}); merge it before this route "
                    "can answer"
                )
            ) from exc
        raise


def _plain(value: Any) -> Any:
    """Dataclasses, enums, dates and tuples to plain JSON-shaped data."""
    if is_dataclass(value) and not isinstance(value, type):
        return {key: _plain(item) for key, item in asdict(value).items()}
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(key): _plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(item) for item in value]
    if isinstance(value, (set, frozenset)):
        return sorted(_plain(item) for item in value)
    return value


def _envelope(data: Any, *slugs: str) -> Phase3Envelope:
    return Phase3Envelope(source_modules=list(slugs), data=_plain(data))


def _refuse_forbidden_columns(rows: list[dict[str, Any]]) -> None:
    bad = sorted(
        {
            str(column).strip().lower()
            for row in rows
            for column in row
            if str(column).strip().lower() in FORBIDDEN_COLUMNS
        }
    )
    if bad:
        # Field names only, never the values that arrived under them.
        raise ValidationError(
            message="Payroll/compensation columns are refused on this surface",
            details={"fields": bad},
        )


def _call(fn: Any, *args: Any, **kwargs: Any) -> Any:
    """Run one pure module function, mapping its refusals to API errors.

    Module `ValueError` messages can quote the synthetic input back, so
    the answer names the refusal without echoing the row.
    """
    try:
        return fn(*args, **kwargs)
    except PermissionError as exc:
        raise AuthorizationError(message=str(exc)) from exc
    except ValueError as exc:
        raise ValidationError(
            message="Phase 3 synthetic input was refused",
            details={"reason": type(exc).__name__},
        ) from exc


def status() -> Phase3Envelope:
    """Which Phase 3 modules are merged, and whether the API is enabled.

    Answered even while disabled (still behind `betty:view`) so the
    console can show why the other routes refuse. `find_spec` only:
    checking availability must not import a module.
    """
    modules = {}
    for slug, (module_name, pr_number) in MODULES.items():
        try:
            available = importlib.util.find_spec(module_name) is not None
        except ImportError, ValueError:
            available = False
        modules[slug] = {"available": available, "draft_pr": pr_number}
    return _envelope(
        {
            "enabled": enabled(),
            "enable_env": ENABLED_ENV,
            "modules": modules,
            "bedrock": bedrock_status(),
            "firecrawl": firecrawl_status(),
            "bee": bee_status(),
        }
    )


# Orchestrator (#390)
def orchestrator_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("orchestrator")
    brief = _call(module.synthetic_example)
    return _envelope(
        {"brief": brief, "evidence": brief.acceptance_evidence([])},
        "orchestrator",
    )


def orchestrator_draft(request: OrchestratorDraftRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("orchestrator")
    unknown = sorted(set(request.spine) - set(module.SPINE_KEYS))
    if unknown:
        raise ValidationError(
            message="Unknown spine totals",
            details={"fields": unknown, "allowed": list(module.SPINE_KEYS)},
        )
    decisions = [
        module.DecisionLogEntry(
            decision_id=item.decision_id,
            spine_ref=item.spine_ref,
            owner=item.owner_role,
        )
        for item in request.decisions
    ]
    # Synthetic rules only: accepted rules run, rejected ones are listed
    # and never run - that gate lives in the module, not here.
    brief = _call(
        module.orchestrate,
        request.rp,
        request.month,
        module.synthetic_rules(),
        dict(request.spine),
        exceptions=dict(request.exceptions),
        decisions=decisions,
        revenue_extract_present=request.revenue_extract_present,
    )
    return _envelope({"brief": brief}, "orchestrator")


# Talent spine loading (#389) and join key (#388)
def _load_report_summary(report: Any) -> dict[str, Any]:
    """Counts and provenance hashes only; accepted rows are not echoed."""
    return {
        "kind": report.kind.value,
        "rows_received": report.rows_received,
        "rows_accepted": report.rows_accepted,
        "rows_quarantined": report.rows_quarantined,
        "unmatched_join_pct": report.unmatched_join_pct,
        "variance_vs_prior_pct": report.variance_vs_prior_pct,
        "quarantine_reasons": list(report.quarantine_reasons),
        "file_rejected": report.file_rejected,
        "rejection_reason": report.rejection_reason,
        "accepted_total": report.accepted_total,
        "affordability_placeholder": report.affordability_placeholder,
        "accepted_row_hashes": [record.provenance.row_hash for record in report.accepted_records],
    }


def spine_synthetic() -> Phase3Envelope:
    _require_enabled()
    spine = _load("talent_spine_data_loading")
    join_key = _load("workshop_join_key")
    reports = _call(spine.synthetic_harness)
    ambition, atp, roles = _call(join_key.synthetic_example)
    joined = _call(join_key.join_lines, ambition, atp, roles)
    return _envelope(
        {
            "loads": {kind: _load_report_summary(report) for kind, report in reports.items()},
            "join": {
                "matched": [
                    {
                        "ambition_line_id": line.ambition_line_id,
                        "spine_line_id": line.spine_line_id,
                        "atp_line_id": hit.atp_line_id,
                    }
                    for line, hit in joined.matched
                ],
                "exceptions": joined.exceptions,
                "roles_matched": [
                    {"ambition_line_id": line.ambition_line_id, "role_id": role.role_id}
                    for line, role in joined.roles_matched
                ],
            },
        },
        "talent_spine_data_loading",
        "workshop_join_key",
    )


def spine_load(request: SpineLoadRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("talent_spine_data_loading")
    _refuse_forbidden_columns(request.rows)
    kind = module.ExtractKind(request.kind)
    provenance = module.Provenance(
        source_system=request.source_system,
        source_file=request.source_file,
        extract_date=request.extract_date,
        load_timestamp=request.load_timestamp,
        row_hash="",
        owner=request.owner_role,
    )
    report = _call(
        module.load_extract,
        kind,
        [dict(row) for row in request.rows],
        provenance,
        known_accounts=set(request.known_accounts),
        known_skills=set(request.known_skills),
        prior_total=request.prior_total,
        present_kinds=(
            {module.ExtractKind(item) for item in request.present_kinds}
            if request.present_kinds
            else None
        ),
    )
    return _envelope(_load_report_summary(report), "talent_spine_data_loading")


# Reconciliations (#397, cross-checked by #388/#390 shapes)
def _reconciliation_summaries(recs: list[Any]) -> list[dict[str, Any]]:
    summaries = []
    for rec in recs:
        summary = rec.summary()
        summary["exceptions"] = _plain(rec.exceptions)
        summaries.append(summary)
    return summaries


def _synthetic_reconciliations(module: ModuleType) -> list[Any]:
    """The module's own synthetic shape: one planted unmatched skill line,
    one unofficial ATP draft line that must not count."""
    ambition = [
        module.AmbitionLine("acct_alpha", "rp_sap", "skill_sap_abap", "2027-02", 12),
        module.AmbitionLine("acct_beta", "rp_oracle", "skill_oracle_fusion", "2027-02", 8),
        module.AmbitionLine("acct_gamma", "rp_sap", "skill_unmapped", "2027-02", 2),
    ]
    atp = [
        module.AtpLine("atp_1", "rp_sap", "skill_sap_abap", "2027-02", 10),
        module.AtpLine("atp_2", "rp_oracle", "skill_oracle_fusion", "2027-02", 8),
        module.AtpLine(
            "atp_draft",
            "rp_sap",
            "skill_sap_abap",
            "2027-02",
            99,
            official_submission_flag=False,
        ),
    ]
    affordable = [
        module.AffordableLine("rp_sap", "2027-02", 1_000_000, 0.09, 10),
        module.AffordableLine("rp_oracle", "2027-02", 800_000, 0.06, 8),
    ]
    skill_demand = {
        ("rp_sap", "skill_sap_abap", "2027-02"): 10,
        ("rp_oracle", "skill_oracle_fusion", "2027-02"): 8,
    }
    return _call(module.run_all, ambition, atp, affordable, skill_demand)


def reconciliations_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("demand_translation_reconciliations")
    recs = _synthetic_reconciliations(module)
    return _envelope(
        {"reconciliations": _reconciliation_summaries(recs)},
        "demand_translation_reconciliations",
    )


def reconciliations(request: ReconciliationsRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("demand_translation_reconciliations")
    ambition = [
        module.AmbitionLine(
            item.account_id,
            item.rp,
            item.skill_id,
            item.month,
            item.demand_fte,
            owner=item.owner_role,
        )
        for item in request.ambition
    ]
    atp = [
        module.AtpLine(
            item.atp_line_id,
            item.rp,
            item.skill_id,
            item.month,
            item.atp_fte,
            official_submission_flag=item.official_submission_flag,
            owner=item.owner_role,
        )
        for item in request.atp
    ]
    affordable = [
        module.AffordableLine(
            item.rp,
            item.month,
            item.revenue,
            item.revenue_growth_rate,
            item.headcount_baseline,
            owner=item.owner_role,
            is_placeholder=item.is_placeholder,
        )
        for item in request.affordable
    ]
    skill_demand = {
        (item.rp, item.skill_id, item.month): item.demand_fte for item in request.skill_demand
    }
    recs = _call(
        module.run_all,
        ambition,
        atp,
        affordable,
        skill_demand,
        tolerance_pct=request.tolerance_pct,
    )
    return _envelope(
        {"reconciliations": _reconciliation_summaries(recs)},
        "demand_translation_reconciliations",
    )


# Affordability (#392)
def _affordability_answer(module: ModuleType, request: AffordabilityRequest) -> dict[str, Any]:
    _refuse_forbidden_columns(request.rows)
    ingest = _call(
        module.ingest_extract,
        [dict(row) for row in request.rows],
        today=request.as_of,
        known_rps=set(request.known_rps) or None,
    )
    accepted = next(
        (line for line in ingest.accepted if (line.rp, line.month) == (request.rp, request.month)),
        None,
    )
    # No accepted revenue line for this rp/month is the placeholder path,
    # flagged as such by the module - never a silent real ratio.
    line = _call(
        module.affordable_line,
        accepted,
        rp=request.rp,
        month=request.month,
        today=request.as_of,
    )
    return {
        "ingest": ingest.exception_report,
        "affordable_line": line,
        "brief_line": module.brief_line(
            line,
            request.demand_fte,
            ambition_fte=request.ambition_fte,
            atp_fte=request.atp_fte,
        ),
        "decision_log_entry": module.decision_log_entry(
            line,
            decision_id="synthetic-affordability-draft",
            owner_role="tsc_finance_role",
            rationale="synthetic draft; owner sign-off required",
        ),
    }


def _synthetic_affordability_request() -> AffordabilityRequest:
    return AffordabilityRequest(
        data_classification="synthetic",
        rp="RP-A",
        month="2027-02",
        as_of=date(2027, 1, 15),
        known_rps=["RP-A", "RP-B"],
        ambition_fte=320.0,
        atp_fte=300.0,
        rows=[
            {
                "rp": "RP-A",
                "month": "2027-02",
                "revenue": 100.0,
                "revenue_growth_rate": 0.09,
                "headcount_baseline": 300.0,
                "extract_date": "2027-01-08",
            },
            {
                "rp": "RP-A",
                "month": "2027-02",
                "revenue": 100.0,
                "revenue_growth_rate": 0.09,
                "headcount_baseline": 300.0,
                "extract_date": "2027-01-08",
            },
        ],
    )


def affordability_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("affordability")
    request = _synthetic_affordability_request()
    return _envelope(_affordability_answer(module, request), "affordability")


def affordability(request: AffordabilityRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("affordability")
    return _envelope(_affordability_answer(module, request), "affordability")


# Channel routing (#398)
def _channel_routing_answer(module: ModuleType, request: ChannelRoutingRequest) -> dict[str, Any]:
    roles = [
        module.OpenRole(
            role_id=item.role_id,
            account_id=item.account_id,
            rp=item.rp,
            skill_id=item.skill_id,
            level=item.level,
            location=item.location,
            ageing_days=item.ageing_days,
            start_window_weeks=item.start_window_weeks,
            duration_months=item.duration_months,
            status=item.status,
            owner=item.owner_role,
            month=item.month,
        )
        for item in request.roles
    ]
    bench: Counter[tuple[str, str]] = Counter()
    for entry in request.bench:
        bench[(entry.skill_id, entry.location)] += entry.count
    headroom = {(entry.rp, entry.month): entry.headroom_fte for entry in request.headroom}
    decisions = _call(
        module.route_batch,
        roles,
        bench,
        headroom,
        contractor_allowed=request.contractor_allowed,
    )
    aggregate = module.aggregate(decisions)
    # Aggregate keys are (rp, skill_id, month) tuples; make them strings
    # for JSON instead of letting the encoder guess.
    aggregate["mix_by_rp_skill_month"] = {
        "/".join(key): value for key, value in aggregate["mix_by_rp_skill_month"].items()
    }
    return {"decisions": decisions, "aggregate": aggregate}


def _synthetic_channel_routing_request() -> ChannelRoutingRequest:
    # The module's synthetic batch: one role per channel outcome.
    from app.schemas.betty_phase3 import BenchEntry, HeadroomEntry, OpenRoleInput

    return ChannelRoutingRequest(
        data_classification="synthetic",
        roles=[
            OpenRoleInput(
                role_id="role_1",
                account_id="acct_alpha",
                rp="rp_sap",
                skill_id="skill_sap_abap",
                level="L7",
                location="loc_sg",
                ageing_days=45,
            ),
            OpenRoleInput(
                role_id="role_2",
                account_id="acct_beta",
                rp="rp_oracle",
                skill_id="skill_oracle_fusion",
                level="L8",
                location="loc_sg",
                ageing_days=10,
            ),
            OpenRoleInput(
                role_id="role_3",
                account_id="acct_alpha",
                rp="rp_sap",
                skill_id="skill_sap_basis",
                level="L7",
                location="loc_sg",
                ageing_days=95,
                duration_months=3,
            ),
            OpenRoleInput(
                role_id="role_4",
                account_id="acct_gamma",
                rp="rp_sap",
                skill_id="skill_niche",
                level="L9",
                location="loc_sg",
                ageing_days=120,
            ),
            OpenRoleInput(
                role_id="role_5",
                account_id="acct_beta",
                rp="rp_oracle",
                skill_id="skill_oracle_hcm",
                level="L8",
                location="loc_sg",
                ageing_days=20,
            ),
        ],
        bench=[
            BenchEntry(skill_id="skill_java", location="loc_sg", count=3),
            BenchEntry(skill_id="skill_oracle_fusion", location="loc_sg", count=2),
        ],
        headroom=[
            HeadroomEntry(rp="rp_sap", month="2027-02", headroom_fte=0),
            HeadroomEntry(rp="rp_oracle", month="2027-02", headroom_fte=1),
        ],
    )


def channel_routing_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("channel_routing_reskilling")
    request = _synthetic_channel_routing_request()
    return _envelope(_channel_routing_answer(module, request), "channel_routing_reskilling")


def channel_routing(request: ChannelRoutingRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("channel_routing_reskilling")
    return _envelope(_channel_routing_answer(module, request), "channel_routing_reskilling")


# Briefs (#399 all audiences, #395 pilot AO)
def _synthetic_facts(module: ModuleType) -> Any:
    return module.SpineFacts(
        load_id="load_synthetic_001",
        extract_date="2027-01-08",
        as_of="2027-01-10",
        demand_fte=22,
        atp_fte=18,
        affordable_fte=18.3,
        channel_mix={"reskill": 1, "internal": 1, "contractor": 1, "unrouted": 1},
        ageing_bands={"0-29": 1, "30-59": 1, "60-89": 0, "90+": 2},
        exceptions=[
            {
                "key": "rp_sap/skill_unmapped/2027-02",
                "delta": 2,
                "owner": "planning_lead_role",
            }
        ],
        unmatched_join_pct=9.1,
        booked_by_channel={"reskill": 1, "internal": 1},
        pending_sign_offs=[
            {
                "owner_role": "rp_lead_role",
                "subject": "buy decisions",
                "due": "2027-01-15",
            }
        ],
    )


def briefs_synthetic() -> Phase3Envelope:
    _require_enabled()
    briefs_module = _load("briefs_all_audiences")
    pilot_module = _load("pilot_ao_brief")
    facts = _synthetic_facts(briefs_module)
    rendered = _call(briefs_module.render_all, facts)
    pilot = _call(pilot_module.synthetic_brief)
    return _envelope(
        {
            "briefs": rendered,
            "consistency_failures": briefs_module.check_consistency(rendered, facts),
            "warnings": facts.warnings(),
            "pilot_ao_brief": pilot.render(),
            "pilot_ao_evidence": pilot.evidence_pack([]),
        },
        "briefs_all_audiences",
        "pilot_ao_brief",
    )


def briefs(request: BriefsRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("briefs_all_audiences")
    facts = _call(
        module.SpineFacts,
        load_id=request.load_id,
        extract_date=request.extract_date.isoformat(),
        as_of=request.as_of.isoformat(),
        demand_fte=request.demand_fte,
        atp_fte=request.atp_fte,
        affordable_fte=request.affordable_fte,
        affordability_is_placeholder=request.affordability_is_placeholder,
        channel_mix=dict(request.channel_mix),
        ageing_bands=dict(request.ageing_bands),
        unmatched_join_pct=request.unmatched_join_pct,
    )
    # Draft only. Issuing requires recorded owner sign-offs held in a
    # BriefCycle, which a stateless synthetic API must not pretend to keep.
    if request.audience:
        rendered = {request.audience: _call(module.render_brief, request.audience, facts)}
    else:
        rendered = _call(module.render_all, facts)
    return _envelope(
        {"briefs": rendered, "warnings": facts.warnings()},
        "briefs_all_audiences",
    )


# Sign-off queue (#408 ATP sign-off, #390 decisions, #399 pending)
def _synthetic_submission(module: ModuleType) -> Any:
    """One synthetic ATP submission in review, built fresh per call."""
    registry = module.Registry()
    submission = registry.create(
        "synthetic-atp-2027-01",
        "RP-A",
        "2027-01",  # synthetic_lines() is RP-A x 2027-01
        module.synthetic_lines(),
        submitter="agent:synthetic-drafter",
        affordability="placeholder",
    )
    submission.submit_for_review("agent:synthetic-drafter", today="2027-01-08")
    return registry, submission


def sign_off_queue() -> Phase3Envelope:
    _require_enabled()
    atp_module = _load("atp_signoff")
    orchestrator_module = _load("orchestrator")
    briefs_module = _load("briefs_all_audiences")
    _registry, submission = _synthetic_submission(atp_module)
    brief = _call(orchestrator_module.synthetic_example)
    facts = _synthetic_facts(briefs_module)
    queue = [
        {
            "kind": "atp_sign_off",
            "submission": submission.status(),
            "missing_owner_roles": submission.status()["missing"],
            "affordability": submission.affordability,
        },
        *[
            {
                "kind": "orchestrator_decision",
                "decision_id": entry.decision_id,
                "spine_ref": entry.spine_ref,
                "owner_role": entry.owner,
                "state": entry.state.value,
            }
            for entry in brief.decisions
        ],
        *[{"kind": "brief_sign_off", **pending} for pending in facts.pending_sign_offs],
    ]
    return _envelope(
        {"queue": queue, "decision_log": submission.log},
        "atp_signoff",
        "orchestrator",
        "briefs_all_audiences",
    )


def sign_off_preview(request: SignOffPreviewRequest, ctx: AuthContext) -> Phase3Envelope:
    """Validate one owner decision; persist nothing, commit nothing.

    The actor is the session user. An API key, an agent run or a
    subject-less context cannot sign, mirroring the module's own
    `agent:` refusal and its submitter-cannot-sign rule. The claimed
    domain role is not yet mapped to a platform user, which is exactly
    why this is a preview: a durable queue must resolve that mapping
    before a decision here can count.
    """
    _require_enabled()
    if ctx.user_id is None or ctx.api_key_id is not None or ctx.acts_as_agent:
        raise AuthorizationError(message="Only a signed-in person may preview an owner sign-off")
    module = _load("atp_signoff")
    registry, submission = _synthetic_submission(module)
    state = _call(
        registry.sign,
        submission.submission_id,
        f"user:{ctx.user_id}",
        request.role,
        request.decision,
        rationale=request.rationale,
        timestamp="2027-01-10T00:00:00Z",
    )
    return _envelope(
        {
            "preview": True,
            "resulting_state": state,
            "submission": submission.status(),
            "decision_log": submission.log,
        },
        "atp_signoff",
    )


# Core tabs aggregate (issue #387)
# The seven core views (spine, reconciliations, affordability, routing,
# briefs, sign-off, agents) as one payload in the shape the console's
# Phase3Data contract renders, computed from the same module synthetic
# runs the per-module routes expose - never a second fixture. Fields no
# module computes (booked FTE, a placeholder RP's ambition/ATP) are
# null, not invented. Same gate, same default-off flag, same envelope.


_CORE_EXTRACT_DATE = "2027-01-08"
_CORE_GENERATED_AT = "2027-01-10T00:00:00Z"
_CORE_OWNER_ROLE = "TP&O mapping owner (synthetic)"

_CORE_RECONCILIATIONS = {
    "revenue_to_official_atp": ("revenueToAtp", "revenue"),
    "account_ambition_to_rp_line": ("ambitionToRp", "ap27"),
    "skill_demand_to_rp_line": ("capabilityToRp", "scheduling"),
}

_CORE_CHANNELS = {
    "reskill": ("reskill", "adjacentBench"),
    "internal": ("internal", "exactBench"),
    "contractor": ("contractor", "spike"),
    "external_hire": ("externalHire", "headroom"),
    "unrouted": ("unrouted", "blocked"),
}

_CORE_AUDIENCES = {
    "rp_leads": "rpLeads",
    "engine_leads": "engineLeads",
    "tsc_finance": "tscFinance",
    "cg_leads": "cgLeads",
    "scouts_connectors": "scouts",
    "planning_lead": "planningLead",
}

_CORE_SIGN_OFF_ROLES = {
    "rp_lead": "rpLead",
    "engine_lead": "engineLead",
    "tsc_finance": "tscFinance",
    "cg_lead": "cgLead",
}

_CORE_SIGN_OFF_STATES = {
    "DRAFT": "draft",
    "IN_REVIEW": "inReview",
    "SIGNED_OFF": "signedOff",
    "CHANGES_REQUESTED": "changesRequested",
}


def _core_provenance(source: str, owner_role: str = _CORE_OWNER_ROLE) -> dict[str, Any]:
    return {"source": source, "extractDate": _CORE_EXTRACT_DATE, "ownerRole": owner_role}


def _core_spine() -> tuple[dict[str, Any], list[dict[str, Any]], int]:
    spine_module = _load("talent_spine_data_loading")
    join_module = _load("workshop_join_key")
    reports = _call(spine_module.synthetic_harness)
    received = sum(report.rows_received for report in reports.values())
    accepted = sum(report.rows_accepted for report in reports.values())
    quarantined = sum(report.rows_quarantined for report in reports.values())
    # Same definition as the loader: share of received rows quarantined
    # for an unmatched account/skill join.
    unmatched = sum(
        round(report.unmatched_join_pct * report.rows_received / 100) for report in reports.values()
    )
    load_report = {
        "received": received,
        "accepted": accepted,
        "quarantined": quarantined,
        "unmatchedJoinPct": round(100 * unmatched / received, 2) if received else 0.0,
    }

    ambition, atp, roles = _call(join_module.synthetic_example)
    joined = _call(join_module.join_lines, ambition, atp, roles)
    matched_atp = {line.ambition_line_id: hit for line, hit in joined.matched}
    exception_ids = {item.source_id for item in joined.exceptions}
    open_roles = Counter(line.ambition_line_id for line, _role in joined.roles_matched)
    lines = []
    for line in ambition:
        keyed = join_module.assign_spine_line_id(line)
        hit = matched_atp.get(line.ambition_line_id)
        if hit is not None:
            join_state = "matched"
        elif line.ambition_line_id in exception_ids:
            join_state = "unmatched"
        else:
            join_state = "quarantined"
        lines.append(
            {
                **_core_provenance("spine"),
                "spineLineId": keyed.spine_line_id,
                "account": line.account_id,
                "rp": line.rp,
                "skill": line.skill_id,
                "month": line.month,
                "ambitionFte": line.demand_fte,
                "atpFte": hit.atp_fte if hit is not None else 0,
                "openRoles": open_roles.get(line.ambition_line_id, 0),
                # No synthetic module computes booked FTE per spine line;
                # null renders as "not computed", never as a figure.
                "bookedFte": None,
                "joinState": join_state,
            }
        )
    return load_report, lines, len(joined.exceptions)


def _core_reconciliations() -> tuple[list[dict[str, Any]], int]:
    module = _load("demand_translation_reconciliations")
    recs = _synthetic_reconciliations(module)
    rows = []
    exception_total = 0
    for rec in recs:
        rec_id, source = _CORE_RECONCILIATIONS[rec.name]
        # Left/right totals from the module's own matched total plus the
        # signed exception deltas; nothing is re-derived from raw lines.
        left = rec.matched_total + sum(max(item["delta"], 0.0) for item in rec.exceptions)
        right = rec.matched_total + sum(max(-item["delta"], 0.0) for item in rec.exceptions)
        rps = sorted({str(item["key"][0]) for item in rec.exceptions})
        months = sorted({str(item["key"][-1]) for item in rec.exceptions})
        owners = sorted({str(item["owner"]) for item in rec.exceptions})
        exception_total += len(rec.exceptions)
        rows.append(
            {
                **_core_provenance(source, owners[0] if owners else _CORE_OWNER_ROLE),
                "id": rec_id,
                "rp": "/".join(rps) if rps else "all",
                "month": "/".join(months) if months else "2027-02",
                "leftFte": round(left, 4),
                "rightFte": round(right, 4),
                "unmatchedFte": round(rec.unmatched_total, 4),
                "exceptions": len(rec.exceptions),
            }
        )
    return rows, exception_total


def _core_affordability() -> tuple[list[dict[str, Any]], bool]:
    module = _load("affordability")
    request = _synthetic_affordability_request()
    answer = _affordability_answer(module, request)
    line = answer["affordable_line"]
    accepted_growth = next(
        (
            float(row["revenue_growth_rate"]) * 100
            for row in request.rows
            if row.get("rp") == request.rp and row.get("month") == request.month
        ),
        None,
    )
    rows = [
        {
            **_core_provenance("revenue", "TSC Lead + Finance (synthetic)"),
            "rp": line.rp,
            "month": line.month,
            "revenueGrowthPct": accepted_growth,
            "affordableFte": line.affordable_fte,
            "ambitionFte": request.ambition_fte,
            "atpFte": request.atp_fte,
            "placeholder": line.quality.value == "placeholder",
        }
    ]
    # Every other known RP has no revenue line in the synthetic extract:
    # the module's placeholder path, flagged, with no invented ambition.
    placeholder = rows[0]["placeholder"]
    for rp in request.known_rps:
        if rp == request.rp:
            continue
        missing = _call(
            module.affordable_line,
            None,
            rp=rp,
            month=request.month,
            today=request.as_of,
        )
        placeholder = True
        rows.append(
            {
                **_core_provenance("revenue", "TSC Lead + Finance (synthetic)"),
                "rp": missing.rp,
                "month": missing.month,
                "revenueGrowthPct": None,
                "affordableFte": missing.affordable_fte,
                "ambitionFte": None,
                "atpFte": None,
                "placeholder": missing.quality.value == "placeholder",
            }
        )
    return rows, placeholder


def _core_routing() -> tuple[list[dict[str, Any]], int]:
    module = _load("channel_routing_reskilling")
    request = _synthetic_channel_routing_request()
    answer = _channel_routing_answer(module, request)
    inputs = {role.role_id: role for role in request.roles}
    rows = []
    unrouted = 0
    for decision in answer["decisions"]:
        role = inputs[decision.role_id]
        channel, rationale = _CORE_CHANNELS[decision.channel]
        if channel == "unrouted":
            unrouted += 1
        rows.append(
            {
                **_core_provenance("scheduling", decision.owner),
                "roleId": decision.role_id,
                "account": role.account_id,
                "rp": decision.rp,
                "skill": decision.skill_id,
                "channel": channel,
                "ageingDays": role.ageing_days,
                "rationale": rationale,
            }
        )
    return rows, unrouted


def _core_briefs() -> tuple[list[dict[str, Any]], int, str]:
    module = _load("briefs_all_audiences")
    facts = _synthetic_facts(module)
    rendered = _call(module.render_all, facts)
    failures = module.check_consistency(rendered, facts)
    placeholder = any("PLACEHOLDER" in warning for warning in facts.warnings())
    rows = []
    for audience, body in rendered.items():
        pending = 0
        in_pending = False
        rule_set_version = ""
        for text_line in body.splitlines():
            if text_line.startswith("Pending sign-offs:"):
                in_pending = True
                continue
            if in_pending:
                if text_line.startswith("  - ") and "none" not in text_line:
                    pending += 1
                elif text_line.strip():
                    in_pending = False
            if "rules=" in text_line:
                rule_set_version = text_line.split("rules=", 1)[1].split()[0]
        rows.append(
            {
                "audience": _CORE_AUDIENCES.get(audience, audience),
                "state": "draft",
                "placeholderAffordability": placeholder,
                "pendingSignOffs": pending,
                "ruleSetVersion": rule_set_version,
            }
        )
    return rows, len(failures), facts.load_id


def _core_sign_off_queue() -> list[dict[str, Any]]:
    queue = sign_off_queue().data["queue"]
    rows = []
    for item in queue:
        if item.get("kind") != "atp_sign_off":
            continue
        submission = item["submission"]
        rows.append(
            {
                "submissionId": submission["id"],
                "rp": submission["rp"],
                "cycle": submission["cycle"],
                "revision": submission["revision"],
                "state": _CORE_SIGN_OFF_STATES.get(submission["state"], "draft"),
                "totalAtpFte": submission["total_atp_fte"],
                "missingRoles": [
                    _CORE_SIGN_OFF_ROLES[role]
                    for role in submission["missing"]
                    if role in _CORE_SIGN_OFF_ROLES
                ],
                "snapshotHash": submission["hash"],
            }
        )
    return rows


def core_synthetic() -> Phase3Envelope:
    """All seven core views from one synthetic run of the modules.

    The console's core tabs render this instead of a frontend fixture
    whenever the synthetic API is enabled; while it is default-off the
    route refuses like every other Phase 3 route and the console falls
    back to its labelled fixture.
    """
    _require_enabled()
    load_report, spine, spine_exceptions = _core_spine()
    reconciliations, reconciliation_exceptions = _core_reconciliations()
    affordability, affordability_placeholder = _core_affordability()
    routing, unrouted = _core_routing()
    briefs, brief_failures, load_id = _core_briefs()
    sign_off = _core_sign_off_queue()
    orchestrator = orchestrator_synthetic().data["brief"]
    orchestrator_exceptions = len(orchestrator["exceptions"])

    def agent(name: str, state: str, exceptions: int, owner_role: str) -> dict[str, Any]:
        return {
            "agent": name,
            "state": state,
            "lastRun": _CORE_GENERATED_AT,
            "exceptions": exceptions,
            "ownerRole": owner_role,
        }

    agents = [
        agent(
            "orchestrator",
            "exceptions" if orchestrator_exceptions else "ok",
            orchestrator_exceptions,
            _CORE_OWNER_ROLE,
        ),
        agent(
            "talentPlanning",
            "exceptions" if spine_exceptions else "ok",
            spine_exceptions,
            _CORE_OWNER_ROLE,
        ),
        agent(
            "affordability",
            "placeholder" if affordability_placeholder else "ok",
            1 if affordability_placeholder else 0,
            "TSC Lead + Finance (synthetic)",
        ),
        agent(
            "channelRouting",
            "exceptions" if unrouted else "ok",
            unrouted,
            "rp_lead_role",
        ),
        agent(
            "briefs",
            "exceptions" if brief_failures else "ok",
            brief_failures,
            _CORE_OWNER_ROLE,
        ),
        agent(
            "reconciliation",
            "exceptions" if reconciliation_exceptions else "ok",
            reconciliation_exceptions,
            _CORE_OWNER_ROLE,
        ),
    ]

    return _envelope(
        {
            "dataSource": {
                "type": "synthetic",
                "origin": "backend",
                "label": "Synthetic backend payload — Phase 3 modules, default-off flag on",
            },
            "generatedAt": _CORE_GENERATED_AT,
            "loadId": load_id,
            "loadReport": load_report,
            "spine": spine,
            "reconciliations": reconciliations,
            "affordability": affordability,
            "routing": routing,
            "briefs": briefs,
            "signOffQueue": sign_off,
            "agents": agents,
        },
        "talent_spine_data_loading",
        "workshop_join_key",
        "demand_translation_reconciliations",
        "affordability",
        "channel_routing_reskilling",
        "briefs_all_audiences",
        "atp_signoff",
        "orchestrator",
    )


# Integration-2 modules (#396, #400-#407, #409-#411)
# Same rules as the foundation routes above: default-off, lazy import per
# call (503 naming the unmerged PR), synthetic envelope, caller rows never
# echoed, nothing persisted. Stateful module operations (sign-off,
# promotion, proposal decisions, go-live transitions, partition flips)
# are either not exposed or run on a fresh in-memory object that is
# discarded with the request and labelled preview. Agents draft; named
# owner roles sign off outside this API.


def _sanitised_reason(reason: Any) -> str:
    """A module refusal reason with caller values stripped out.

    Several modules quote the offending value (filename, month, primary
    key) in their reason strings. The category is the useful part; the
    value is caller input and is never echoed back.
    """
    text = str(reason)
    text = re.sub(r"'[^']*'", "'<value>'", text)
    text = re.sub(r"\((?:'[^']*'(?:, )?)+\)", "(<value>)", text)
    text = re.sub(r"(bad filename(?: date)?):.*$", r"\1", text)
    text = re.sub(r"(filename) \S+ not ", r"\1 <value> not ", text)
    text = re.sub(r"(duplicate (?:composite|primary) key) .*$", r"\1", text)
    return re.sub(r"(duplicate primary key) \(.*\)$", r"\1", text)


def _sanitised_reasons(reasons: Any) -> list[str]:
    return [_sanitised_reason(reason) for reason in reasons or []]


def _refuse_agent_owner(owner: str, what: str) -> None:
    if owner.strip().lower().startswith("agent:"):
        raise AuthorizationError(message=f"Agents cannot {what}; a named owner role must")


# Deployment on AWS (#396)
def _deployment_answer(module: ModuleType, request: DeploymentAwsRequest) -> dict[str, Any]:
    _refuse_forbidden_columns(request.rows)
    unknown_iam = sorted(set(request.iam_attested) - set(module.IAM_CHECKLIST))
    if unknown_iam:
        raise ValidationError(
            message="Unknown IAM checklist items",
            details={"fields": unknown_iam, "allowed": list(module.IAM_CHECKLIST)},
        )
    yyyymmdd = request.filename.rsplit("_", 1)[-1].removesuffix(".csv")
    report = _call(
        module.validate_extract,
        request.extract,
        request.filename,
        request.rows,
        as_of=request.as_of,
        owner=request.owner_role,
    )
    summary = report.summary()
    if summary.get("rejected_reason"):
        summary["rejected_reason"] = _sanitised_reason(summary["rejected_reason"])
    gates = module.ReleaseGates(**request.release_gates.model_dump())
    return {
        "preview": True,
        "landing_key": _call(module.landing_key, request.extract, yyyymmdd),
        "output_keys": {
            kind: _call(module.output_key, kind, yyyymmdd)
            for kind in ("briefs", "spine_snapshot", "exceptions")
        },
        "load": summary,
        "quarantine_reasons": _sanitised_reasons([entry["reason"] for entry in report.quarantined]),
        "quarantine_row_hashes": [entry["row_hash"] for entry in report.quarantined],
        "iam_checklist_gaps": module.iam_checklist_gaps(request.iam_attested),
        "release_blockers": gates.blockers(),
        # Gate arithmetic only. Promotion still needs the named release
        # owner's sign-off; this API promotes nothing.
        "may_promote": gates.may_promote,
        "owner_sign_off_required": True,
    }


def deployment_aws_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("deployment_aws")
    digest = "sha256:" + "a" * 64
    request = DeploymentAwsRequest(
        data_classification="synthetic",
        rows=[
            {
                "atp_line_id": "atp_1",
                "rp": "rp_sap",
                "skill_id": "skill_sap_abap",
                "skill_name": "ABAP",
                "month": "2027-02",
                "atp_fte": 10,
                "official_submission_flag": True,
                "extract_date": "2027-01-08",
            },
            {
                "atp_line_id": "atp_2",
                "rp": "rp_unknown",
                "skill_id": "skill_x",
                "skill_name": "X",
                "month": "2027-02",
                "atp_fte": 3,
                "official_submission_flag": False,
                "extract_date": "2027-01-08",
            },
        ],
        iam_attested=dict.fromkeys(module.IAM_CHECKLIST, True),
        release_gates=ReleaseGatesInput(
            staging_verified=True,
            same_digest=True,
            backup_verified=False,
            rollback_rehearsed=True,
            approver_named=True,
            staging_digest=digest,
            production_digest=digest,
        ),
    )
    return _envelope(_deployment_answer(module, request), "deployment_aws")


def deployment_aws_preview(request: DeploymentAwsRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("deployment_aws")
    return _envelope(_deployment_answer(module, request), "deployment_aws")


# Pilot support & RP review (#400)
def _pilot_answer(module: ModuleType, request: PilotSupportRequest) -> dict[str, Any]:
    cycle = _call(
        module.ReviewCycle,
        f"CYCLE-{request.rp}-{request.month}",
        request.rp,
        request.month,
        affordability_present=request.affordability_present,
    )
    ambition = [
        module.AmbitionLine(
            item.account_id,
            request.rp,
            item.skill_id,
            item.month,
            item.demand_fte,
            extract_age_days=item.extract_age_days,
        )
        for item in request.ambition
    ]
    atp = [
        module.AtpLine(
            item.atp_line_id,
            request.rp,
            item.skill_id,
            item.month,
            item.atp_fte,
            official_submission_flag=item.official_submission_flag,
            extract_age_days=item.extract_age_days,
        )
        for item in request.atp
    ]
    roles = [
        module.OpenRole(
            item.role_id,
            item.account_id,
            request.rp,
            item.skill_id,
            item.ageing_days,
            status=item.status,
        )
        for item in request.roles
    ]
    # Draft only. sign_off / return_for_rework are deliberately not
    # exposed: the cycle is discarded in_review, commitment stays None,
    # and the named owner role decides outside this API.
    brief = _call(module.draft_brief, cycle, ambition, atp, roles)
    return {
        "brief": brief,
        "cycle_state": cycle.state,
        "exceptions": cycle.exceptions,
        "blocking_exceptions": sum(1 for e in cycle.exceptions if e.blocking),
        "owner_sign_off_required": True,
    }


def pilot_support_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("pilot_support_rp_review")
    answers = {}
    for rp in module.PILOT_RPS:
        ambition, atp, roles = module.synthetic_extracts(rp)
        request = PilotSupportRequest(
            data_classification="synthetic",
            rp=rp,
            affordability_present=(rp == "SAP"),
            ambition=[
                PilotAmbitionInput(
                    account_id=a.account_id,
                    skill_id=a.skill_id,
                    month=a.month,
                    demand_fte=a.demand_fte,
                    extract_age_days=a.extract_age_days,
                )
                for a in ambition
            ],
            atp=[
                PilotAtpInput(
                    atp_line_id=t.atp_line_id,
                    skill_id=t.skill_id,
                    month=t.month,
                    atp_fte=t.atp_fte,
                    official_submission_flag=t.official_submission_flag,
                    extract_age_days=t.extract_age_days,
                )
                for t in atp
            ],
            roles=[
                PilotRoleInput(
                    role_id=r.role_id,
                    account_id=r.account_id,
                    skill_id=r.skill_id,
                    ageing_days=r.ageing_days,
                    status=r.status,
                )
                for r in roles
            ],
        )
        answers[rp] = _pilot_answer(module, request)
    return _envelope({"reviews": answers}, "pilot_support_rp_review")


def pilot_support_draft(request: PilotSupportRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("pilot_support_rp_review")
    return _envelope(_pilot_answer(module, request), "pilot_support_rp_review")


# Scheduled refresh, analytical store (#401)
def _refresh_job(module: ModuleType, item: ScheduledRefreshJobInput) -> Any:
    return _call(
        module.Job,
        item.job_id,
        item.extract,
        item.cadence,
        max_staleness_days=item.max_staleness_days,
        depends_on=tuple(item.depends_on),
        owner_role=item.owner_role,
        known_rps=tuple(item.known_rps),
        known_skills=tuple(item.known_skills),
        known_accounts=tuple(item.known_accounts),
    )


def _scheduled_refresh_answer(
    module: ModuleType, request: ScheduledRefreshRequest
) -> dict[str, Any]:
    _refuse_forbidden_columns(request.rows)
    override = None
    if request.override is not None:
        _refuse_agent_owner(request.override.owner, "record promotion overrides")
        override = {"owner": request.override.owner, "rationale": request.override.rationale}
    # Fresh ledger per request, discarded with it: no schedule is
    # created, no partition survives, no current pointer moves anywhere
    # durable. Row bodies in the run record are stripped before return.
    ledger = module.Ledger()
    job = _refresh_job(module, request.job)
    run = _call(
        ledger.run,
        job,
        request.cycle,
        request.rows,
        extract_age_days=request.extract_age_days,
        variance_pct=request.variance_pct,
        variance_threshold=request.variance_threshold,
        override=override,
        source_file=request.source_file,
        extract_date=request.extract_date,
        backfill=request.backfill,
    )
    answer: dict[str, Any] = {
        "preview": True,
        "run": {
            key: run.get(key)
            for key in (
                "run_id",
                "job",
                "extract",
                "cycle",
                "status",
                "received",
                "accepted",
                "quarantined",
                "hash",
                "backfill",
                "variance_pct",
                "reject_reasons",
                "promoted",
                "partition",
            )
        },
        "exceptions": ledger.exception_report(run["run_id"]),
        "freshness": ledger.freshness(jobs=[job]),
        "owner_sign_off_required_for_override": True,
    }
    if request.plan_jobs:
        plan_jobs = [_refresh_job(module, item) for item in request.plan_jobs]
        answer["plan"] = _call(
            ledger.plan,
            request.cycle,
            plan_jobs,
            succeeded=tuple(request.plan_succeeded),
            ages=dict(request.plan_ages),
        )
    return answer


def scheduled_refresh_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("scheduled_refresh_analytical")
    request = ScheduledRefreshRequest(
        data_classification="synthetic",
        job=ScheduledRefreshJobInput(known_rps=["RP-A", "RP-B"]),
        rows=module.synthetic_rows(),
        source_file="betty_atp_20270105.csv",
        extract_date="2027-01-05",
        plan_jobs=[
            ScheduledRefreshJobInput(known_rps=["RP-A", "RP-B"]),
            ScheduledRefreshJobInput(
                job_id="views-monthly", extract="views", depends_on=["atp-monthly"]
            ),
        ],
        plan_ages={"atp": 40},
    )
    return _envelope(_scheduled_refresh_answer(module, request), "scheduled_refresh_analytical")


def scheduled_refresh_preview(request: ScheduledRefreshRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("scheduled_refresh_analytical")
    return _envelope(_scheduled_refresh_answer(module, request), "scheduled_refresh_analytical")


# Reconciliation, testing & rules (#402)
def _recon_map(lines: list[ReconLineInput]) -> dict[tuple[str, str, str], float]:
    out: dict[tuple[str, str, str], float] = {}
    for line in lines:
        key = (line.rp, line.skill_id, line.month)
        out[key] = out.get(key, 0.0) + line.fte
    return out


def _reconciliation_testing_answer(
    module: ModuleType, request: ReconciliationTestingRequest
) -> dict[str, Any]:
    recons = _call(
        module.three_reconciliations,
        affordable=_recon_map(request.affordable),
        demand=_recon_map(request.demand),
        skill_demand=_recon_map(request.skill_demand),
        atp_official=_recon_map(request.atp_official),
        open_role_fte=_recon_map(request.open_role_fte) or None,
    )
    rules = request.rules
    rule_results = {
        "RULE-AFFORD-CAP": _call(
            module.rule_affordability_cap, rules.revenue_growth, rules.headcount_growth
        ),
        "RULE-RESKILL-FIRST": _call(
            module.rule_reskill_before_buy, rules.reskillable_fte, rules.buy_fte
        ),
        "RULE-CONVERGE": _call(module.rule_convergence, rules.ambition_fte, rules.atp_fte),
        "RULE-5B-SPLIT": _call(module.rule_5b_split, dict(rules.mix)),
        "RULE-CONTRACTOR": _call(
            module.rule_contractor, rules.contractor_fte, rules.total_fte, rules.ageing_days
        ),
    }
    return {
        "reconciliations": recons,
        "rules_registered": module.RULES,
        "rule_results": rule_results,
        # Evaluating a rule accepts nothing; rule acceptance/versioning
        # is the named rule owner's decision outside this API.
        "owner_sign_off_required": True,
    }


def reconciliation_testing_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("reconciliation_testing_rules")
    demand = [
        ReconLineInput(rp="SAP", skill_id="SKILL-SYN-CORE", month="2027-02", fte=40.0),
        ReconLineInput(rp="Oracle", skill_id="SKILL-SYN-CORE", month="2027-02", fte=30.0),
    ]
    request = ReconciliationTestingRequest(
        data_classification="synthetic",
        affordable=[line.model_copy(update={"fte": line.fte * 0.9}) for line in demand],
        demand=demand,
        skill_demand=demand,
        atp_official=[
            ReconLineInput(rp="SAP", skill_id="SKILL-SYN-CORE", month="2027-02", fte=38.0),
            ReconLineInput(rp="Oracle", skill_id="SKILL-SYN-CORE", month="2027-02", fte=30.0),
        ],
        rules=RuleInputsInput(
            reskillable_fte=0.0,
            buy_fte=5.0,
            ambition_fte=40.0,
            atp_fte=38.0,
            mix={"build": 0.4, "buy": 0.3, "borrow": 0.1, "bot": 0.1, "boost": 0.1},
            contractor_fte=2.0,
            total_fte=40.0,
            ageing_days=30,
        ),
    )
    answer = _reconciliation_testing_answer(module, request)
    answer["rule_cases"] = {
        rp: {key: list(value) for key, value in module.rule_cases(rp).items()}
        for rp in sorted(module.PILOT_RPS)
    }
    return _envelope(answer, "reconciliation_testing_rules")


def reconciliation_testing_preview(request: ReconciliationTestingRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("reconciliation_testing_rules")
    return _envelope(
        _reconciliation_testing_answer(module, request), "reconciliation_testing_rules"
    )


# Scale-out plan (#403)
_SCALE_OUT_METRICS = frozenset(
    {
        "mapping_coverage_pct",
        "mapping_owner",
        "trial_cycles",
        "quarantine_pct",
        "unmatched_join_pct",
        "exception_owner",
        "parallel_reconciled",
        "signatories_registered",
        "mock_signoff_done",
        "owner_accepted",
        "provenance_complete",
    }
)


def _scale_out_answer(module: ModuleType, request: ScaleOutRequest) -> dict[str, Any]:
    rps = []
    for item in request.rps:
        unknown = sorted(set(item.metrics) - _SCALE_OUT_METRICS)
        if unknown:
            raise ValidationError(
                message="Unknown scale-out gate metrics",
                details={"fields": unknown, "allowed": sorted(_SCALE_OUT_METRICS)},
            )
        for owner_key in ("mapping_owner", "exception_owner"):
            owner = item.metrics.get(owner_key)
            if isinstance(owner, str):
                _refuse_agent_owner(owner, "own scale-out gates")
        rps.append(
            _call(
                module.RpOnboarding,
                item.rp,
                item.state,
                mapping_version=item.mapping_version,
                metrics=dict(item.metrics),
                signed_off_cycles=list(item.signed_off_cycles),
                owner_role=item.owner_role,
                daily_state=item.daily_state,
            )
        )
    # Readiness only. advance()/release_mapping() are not exposed:
    # go-live acceptance and mapping releases are named-owner acts.
    return {
        "readiness": _call(module.readiness, rps),
        "gate_reports": [rp.gate_report() for rp in rps],
        "waves": _call(
            module.wave_plan,
            rps,
            batch_size=request.batch_size,
            capacity=dict(request.capacity) or None,
            guardrails=dict(request.guardrails) or None,
        ),
        "owner_sign_off_required_for_go_live": True,
    }


def scale_out_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("scale_out_plan")
    rps = module.synthetic()
    request = ScaleOutRequest(
        data_classification="synthetic",
        rps=[
            ScaleOutRpInput(
                rp=rp.rp,
                state=rp.state,
                daily_state=rp.daily_state,
                mapping_version=rp.mapping_version,
                metrics=dict(rp.metrics),
                signed_off_cycles=list(rp.signed_off_cycles),
                owner_role=rp.owner_role,
            )
            for rp in rps
        ],
        capacity={"rows_per_cycle": 10},
        guardrails={"rows_per_cycle": 5},
    )
    return _envelope(_scale_out_answer(module, request), "scale_out_plan")


def scale_out_readiness(request: ScaleOutRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("scale_out_plan")
    return _envelope(_scale_out_answer(module, request), "scale_out_plan")


# Care & maintenance hooks (#404)
def _care_hooks_answer(module: ModuleType, request: CareHooksRequest) -> dict[str, Any]:
    snapshot = module.CycleSnapshot(
        **request.model_dump(
            exclude={
                "data_classification",
                "quarantine_threshold",
                "variance_threshold",
                "join_rise_threshold_pp",
            }
        )
    )
    alerts = _call(
        module.evaluate,
        snapshot,
        quarantine_threshold=request.quarantine_threshold,
        variance_threshold=request.variance_threshold,
        join_rise_threshold_pp=request.join_rise_threshold_pp,
    )
    return {
        "alerts": alerts,
        "cycle_decision": module.cycle_decision(alerts),
        "metrics": _call(module.care_metrics, snapshot),
        "hook_owners": dict(module.HOOK_OWNERS),
    }


def care_hooks_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("care_maintenance_hooks")
    return _envelope(
        _care_hooks_answer(
            module,
            CareHooksRequest(
                data_classification="synthetic",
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
            ),
        ),
        "care_maintenance_hooks",
    )


def care_hooks_evaluate(request: CareHooksRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("care_maintenance_hooks")
    return _envelope(_care_hooks_answer(module, request), "care_maintenance_hooks")


# Agent tuning (#405)
_AGENT_TUNING_THRESHOLDS = frozenset(
    {
        "placeholder_flag",
        "stale_flag",
        "variance_flag_pct",
        "round_totals",
        "hide_minor_exceptions",
        "drop_provenance",
    }
)


def _agent_tuning_answer(module: ModuleType, request: AgentTuningRequest) -> dict[str, Any]:
    unknown = sorted(set(request.thresholds) - _AGENT_TUNING_THRESHOLDS)
    if unknown:
        raise ValidationError(
            message="Unknown agent-tuning thresholds",
            details={"fields": unknown, "allowed": sorted(_AGENT_TUNING_THRESHOLDS)},
        )
    candidate = _call(module.bundle, request.agent, request.version, **request.thresholds)
    scores = _call(module.score, candidate)
    production_scores = _call(module.score, module.bundle(request.agent, 1))
    regressed = module.regressions(scores, production_scores)
    return {
        "agent": request.agent,
        "candidate_version": request.version,
        "candidate_state": candidate.state,
        "gate": dict(module.GATE),
        "scores": scores,
        "regressions_vs_synthetic_v1": regressed,
        # Evaluation only. Promotion/rollback/cycle pins are owner acts
        # in a durable registry this stateless API does not pretend to be.
        "promotion_preview": {
            "would_pass_gate": bool(scores["gate_pass"] and not regressed),
            "promoted": False,
            "owner_sign_off_required": True,
        },
    }


def agent_tuning_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("agent_tuning")
    answers = {
        agent: _agent_tuning_answer(
            module, AgentTuningRequest(data_classification="synthetic", agent=agent, version=1)
        )
        for agent in module.AGENTS
    }
    degraded = _agent_tuning_answer(
        module,
        AgentTuningRequest(
            data_classification="synthetic",
            agent="Affordability",
            version=2,
            thresholds={
                "round_totals": True,
                "hide_minor_exceptions": True,
                "placeholder_flag": False,
            },
        ),
    )
    return _envelope({"agents": answers, "degraded_example": degraded}, "agent_tuning")


def agent_tuning_evaluate(request: AgentTuningRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("agent_tuning")
    return _envelope(_agent_tuning_answer(module, request), "agent_tuning")


# Production UAT & handover (#406)
def _production_uat_answer(module: ModuleType, request: ProductionUatRequest) -> dict[str, Any]:
    titles = {case.case_id: case.title for case in module.UAT_CASES}
    unknown_cases = sorted({item.case_id for item in request.cases} - set(titles))
    if unknown_cases:
        raise ValidationError(
            message="Unknown UAT cases",
            details={"fields": unknown_cases, "allowed": sorted(titles)},
        )
    for item in request.cases:
        if item.accepted_risk_signer_role:
            _refuse_agent_owner(item.accepted_risk_signer_role, "sign accepted UAT risk")
    cases = [
        module.UatCase(
            item.case_id,
            titles[item.case_id],
            passed=item.passed,
            accepted_risk_signed=item.accepted_risk_signed,
            evidence=item.evidence,
            owner_role=item.owner_role,
            accepted_risk_signer_role=item.accepted_risk_signer_role,
        )
        for item in request.cases
    ]
    recs = []
    for item in request.reconciliations:
        rec = _call(module.reconcile, item.name, dict(item.left), dict(item.right), item.owner_role)
        rec.explained = item.explained
        recs.append(rec)
    handover = _call(
        module.handover_status,
        dict(request.handover_pack),
        request.handover_accepted_by_owner_roles,
    )
    entry = _call(module.entry_status, dict(request.entry_criteria))
    gate = _call(
        module.exit_gate,
        cases,
        request.security_gate,
        recs,
        variance_threshold_pct=request.variance_threshold_pct,
        handover=handover,
        entry=entry,
    )
    return {
        "preview": True,
        "exit_gate": gate,
        "rollback_reproduces": module.rollback_reproduces(
            dict(request.rollback_prior_totals), dict(request.rollback_restored_totals)
        ),
        # A synthetic PASS is not a go-live or a handover acceptance.
        "owner_sign_off_required": True,
    }


def production_uat_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("production_uat_handover")
    return _envelope(
        {
            "preview": True,
            "synthetic_pass": _call(module.synthetic_pass),
            "self_check": _call(module.self_check),
            "owner_sign_off_required": True,
        },
        "production_uat_handover",
    )


def production_uat_preview(request: ProductionUatRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("production_uat_handover")
    return _envelope(_production_uat_answer(module, request), "production_uat_handover")


# Connectors security pack (#407)
def _connectors_answer(module: ModuleType, request: ConnectorsSecurityRequest) -> dict[str, Any]:
    _refuse_forbidden_columns(request.rows)
    result = _call(
        module.validate,
        request.route,
        request.rows,
        today=request.today,
        filename=request.filename,
        known_account_ids=set(request.known_account_ids) or None,
        known_skill_ids=set(request.known_skill_ids) or None,
        stale_days=request.stale_days,
    )
    result["reject"] = _sanitised_reasons(result.get("reject"))
    result["quarantine"] = _sanitised_reasons(result.get("quarantine"))
    route = module.ROUTES[request.route]
    return {
        "validation": result,
        "route": {
            "name": route.name,
            "owner_role": route.owner_role,
            "cadence": route.cadence,
            "required_fields": list(route.required_fields),
            "primary_key": list(route.primary_key),
            # Vault reference name only, never a secret value.
            "secret_ref": route.secret_ref,
            "enabled": route.enabled,
        },
        "effective_transport": module.effective_transport(
            route, connector_approved=request.connector_approved
        ),
        "connector_enabled_by_this_call": False,
    }


def connectors_security_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("connectors_security_pack")
    payloads = module.synthetic_payloads()
    answers = {
        name: _connectors_answer(
            module,
            ConnectorsSecurityRequest(
                data_classification="synthetic",
                route=name,
                rows=rows,
                filename=f"betty_{name}_20270108.csv",
                known_account_ids=["ACC-001"],
                known_skill_ids=["SK-01"],
            ),
        )
        for name, rows in payloads.items()
    }
    from app.betty_phase3.phase3_connector_feeds import synthetic_imports

    return _envelope(
        {
            "routes": answers,
            "self_check": _call(module.self_check),
            "offline_imports": _call(synthetic_imports),
        },
        "connectors_security_pack",
    )


def connectors_security_validate(request: ConnectorsSecurityRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("connectors_security_pack")
    return _envelope(_connectors_answer(module, request), "connectors_security_pack")


# Quarterly 5B execution views (#409)
def _quarterly_answer(module: ModuleType, request: Quarterly5bRequest) -> dict[str, Any]:
    ambition = [
        module.AmbitionLine(
            item.account_id,
            item.rp,
            item.skill_id,
            item.month,
            item.demand_fte,
            dict(item.delivery_mix),
        )
        for item in request.ambition
    ]
    atp = [
        module.AtpLine(item.rp, item.skill_id, item.month, item.atp_fte, item.official)
        for item in request.atp
    ]
    roles = [
        module.Role(
            item.role_id,
            item.account_id,
            item.rp,
            item.skill_id,
            item.month,
            item.channel,
            item.ageing_days,
            item.status,
        )
        for item in request.roles
    ]
    booked = [
        module.BookedRecord(item.role_id, item.source_channel, item.start_month)
        for item in request.booked
    ]
    # snapshot_label stays "draft": this API holds no owner sign-off, so
    # it must not label a view signed-off.
    view = module.View(as_of=request.as_of, source_extract_date=request.source_extract_date)
    rows = _call(view.build, ambition, atp, roles, request.quarter, booked=booked, rp=request.rp)
    answer: dict[str, Any] = {
        "quarter": request.quarter,
        "snapshot_label": "draft",
        "channels": list(module.CHANNELS),
        "rows": rows,
        "exceptions": view.exceptions,
        "owner_sign_off_required": True,
    }
    if request.rp:
        answer["funnel"] = _call(
            view.funnel, ambition, atp, roles, request.quarter, request.rp, booked=booked
        )
    return answer


def quarterly_5b_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("quarterly_5b_execution_views")
    ambition, atp, roles = module.synthetic()
    request = Quarterly5bRequest(
        data_classification="synthetic",
        rp="RP-A",
        ambition=[
            QuarterlyAmbitionInput(
                account_id=a.account_id,
                rp=a.rp,
                skill_id=a.skill_id,
                month=a.month,
                demand_fte=a.demand_fte,
                delivery_mix=dict(a.delivery_mix),
            )
            for a in ambition
        ],
        atp=[
            QuarterlyAtpInput(
                rp=t.rp, skill_id=t.skill_id, month=t.month, atp_fte=t.atp_fte, official=t.official
            )
            for t in atp
        ],
        roles=[
            QuarterlyRoleInput(
                role_id=r.role_id,
                account_id=r.account_id,
                rp=r.rp,
                skill_id=r.skill_id,
                month=r.month,
                channel=r.channel,
                ageing_days=r.ageing_days,
                status=r.status,
            )
            for r in roles
        ],
    )
    return _envelope(_quarterly_answer(module, request), "quarterly_5b_execution_views")


def quarterly_5b_view(request: Quarterly5bRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("quarterly_5b_execution_views")
    return _envelope(_quarterly_answer(module, request), "quarterly_5b_execution_views")


# Security review (#410)
def _security_answer(module: ModuleType, request: SecurityReviewRequest) -> dict[str, Any]:
    records = [
        module.Record(
            item.entity,
            dict(item.fields),
            source_system=item.source_system,
            extract_date=item.extract_date,
            owner_role=item.owner_role,
            signed_off=item.signed_off,
            committed=item.committed,
            load_timestamp=item.load_timestamp,
            stored_row_hash=item.stored_row_hash,
            filename=item.filename,
            mapping_version=item.mapping_version,
            mapping_owner_role=item.mapping_owner_role,
            reverse_lookup_present=item.reverse_lookup_present,
        )
        for item in request.records
    ]
    findings = _call(
        module.review,
        records,
        request.today,
        request.affordability_loaded,
        known_account_ids=set(request.known_account_ids) or None,
        known_skill_ids=set(request.known_skill_ids) or None,
        stale_days=request.stale_days,
    )
    # Findings only, with caller values stripped from detail strings;
    # record fields themselves are never returned.
    plain_findings = [
        {
            "control": finding.control,
            "severity": finding.severity,
            "detail": _sanitised_reason(finding.detail),
            "disposition": finding.disposition,
            "owner_role": finding.owner_role,
        }
        for finding in findings
    ]
    return {
        "preview": True,
        "gate": module.gate(findings),
        "gate_with_accepted_risk_preview": module.gate(
            findings, accepted_risk_controls=set(request.accepted_risk_controls) or None
        ),
        "findings": plain_findings,
        "sign_off_owners": dict(module.SIGN_OFF_OWNERS),
        "owner_sign_off_required": True,
    }


def security_review_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("security_review")
    return _envelope(
        {"preview": True, "self_check": _call(module.self_check), "owner_sign_off_required": True},
        "security_review",
    )


def security_review_review(request: SecurityReviewRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("security_review")
    return _envelope(_security_answer(module, request), "security_review")


# Learning loop (#411)
def _learning_answer(module: ModuleType, request: LearningLoopRequest) -> dict[str, Any]:
    if request.cycle and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", request.cycle):
        raise ValidationError(message="cycle must be YYYY-MM", details={"fields": ["cycle"]})
    outcomes = [
        _call(
            module.Outcome,
            item.spine_ref,
            item.cycle,
            item.forecast_fte,
            item.actual_fte,
            attribution=item.attribution,
            placeholder_affordability=item.placeholder_affordability,
            owner_role=item.owner_role,
        )
        for item in request.outcomes
    ]
    # Fresh loop, discarded: proposals are drafted in `proposed` state
    # only. decide()/verify() are not exposed, so nothing is accepted,
    # applied or version-bumped here.
    loop = module.LearningLoop()
    metrics = _call(loop.score, outcomes, rp=request.rp, cycle=request.cycle)
    proposals = _call(
        loop.propose_from,
        outcomes,
        unmatched_aliases=tuple(request.unmatched_aliases),
        stale_extracts=tuple(request.stale_extracts),
    )
    return {
        "metrics": metrics,
        "outcomes": [
            {
                "spine_ref": outcome.spine_ref,
                "cycle": outcome.cycle,
                "signed_error": outcome.signed_error,
                "abs_pct_error": outcome.abs_pct_error,
                "material": outcome.material,
                "attribution": outcome.attribution,
                "placeholder_affordability": outcome.placeholder_affordability,
                "owner_role": outcome.owner_role,
            }
            for outcome in outcomes
        ],
        "proposals": proposals,
        "proposal_owners": dict(module.KIND_OWNERS),
        "owner_sign_off_required": True,
    }


def learning_loop_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("learning_loop")
    request = LearningLoopRequest(
        data_classification="synthetic",
        outcomes=[
            LearningOutcomeInput(
                spine_ref="SAP/SKILL-SYN-CORE/2027-02",
                cycle="2027-02",
                forecast_fte=38.0,
                actual_fte=36.0,
                attribution="supply_shortfall",
            ),
            LearningOutcomeInput(
                spine_ref="SAP/SKILL-SYN-DATA/2027-02",
                cycle="2027-02",
                forecast_fte=24.0,
                actual_fte=19.0,
                attribution="rule_misfire",
            ),
            LearningOutcomeInput(
                spine_ref="Oracle/SKILL-SYN-CORE/2027-02",
                cycle="2027-02",
                forecast_fte=30.0,
                actual_fte=30.0,
                attribution="demand_change",
            ),
            LearningOutcomeInput(
                spine_ref="Oracle/AFFORDABILITY/2027-02",
                cycle="2027-02",
                forecast_fte=10.0,
                actual_fte=4.0,
                attribution="external",
                placeholder_affordability=True,
            ),
        ],
        unmatched_aliases=["SKILL-SYN-UNKNOWN"],
    )
    return _envelope(_learning_answer(module, request), "learning_loop")


def learning_loop_preview(request: LearningLoopRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("learning_loop")
    return _envelope(_learning_answer(module, request), "learning_loop")


# Knowledge-base ingestion (refs #387): any uploaded document -> classify
# -> spine mapping -> quarantine -> draft artifacts. Stateless like the
# rest of this surface: uploads are read in memory, answered, discarded.
KB_INGESTION_MAX_FILES = 10
KB_INGESTION_MAX_BYTES = 5 * 1024 * 1024
_KB_TEXT_FORMATS = {"pdf": "pdf", "docx": "docx"}


def kb_ingestion_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("kb_ingestion")
    return _envelope(_call(module.synthetic_example), "kb_ingestion")


async def kb_ingestion_ingest(
    uploads: list[tuple[str, bytes]],
    *,
    known_accounts: list[str] | None = None,
    known_skills: list[str] | None = None,
    reference_date: date | None = None,
) -> Phase3Envelope:
    """Ingest one batch of uploaded synthetic documents.

    pdf/docx text comes from the existing `DocumentText` reader (the
    same parser chat attachments and the knowledge base use); csv/xlsx/
    txt/json are parsed by the ingestion module. Payroll/compensation
    columns refuse that document inside the module - field names only in
    the answer, values never echoed or logged. The result is draft
    artifacts for owner sign-off; nothing is persisted or committed.
    """
    _require_enabled()
    module = _load("kb_ingestion")
    if not uploads:
        raise ValidationError(message="Upload at least one document to ingest")
    if len(uploads) > KB_INGESTION_MAX_FILES:
        raise ValidationError(
            message=f"At most {KB_INGESTION_MAX_FILES} documents per ingestion batch"
        )
    documents = []
    for filename, data in uploads:
        if len(data) > KB_INGESTION_MAX_BYTES:
            raise ValidationError(
                message="Document exceeds the synthetic ingestion size cap",
                details={"filename": filename, "max_bytes": KB_INGESTION_MAX_BYTES},
            )
        suffix = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        extracted_text = None
        if suffix in _KB_TEXT_FORMATS:
            # Lazy: the upload stack is heavy and only pdf/docx need it.
            from app.services.file_upload import DocumentText

            extracted_text = await DocumentText().parse_content(
                data, _KB_TEXT_FORMATS[suffix], filename=filename
            )
            if extracted_text is None:
                extracted_text = ""
        documents.append(module.extract_document(filename, data, extracted_text))
    result = _call(
        module.ingest_batch,
        documents,
        known_accounts=set(known_accounts) if known_accounts else None,
        known_skills=set(known_skills) if known_skills else None,
        reference_date=reference_date,
    )
    return _envelope(result, "kb_ingestion")


# Artifact views (issue #387): every module output as a named artifact.
# The three foundation modules with no synthetic route of their own
# (talent planning 5B, market intelligence, rules sprint) get a small
# synthetic provider here so their artifacts carry real module output,
# not registry metadata dressed as data.
def _talent_planning_5b_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("talent_planning_5b")
    plan = _call(module.synthetic_example)
    return _envelope({"plan": plan}, "talent_planning_5b")


def _market_intelligence_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("market_intelligence_sources")
    registry = {
        "synthetic-src-1": module.Source(
            "synthetic-src-1", "TP&O", 30, 35, module.TermsStatus.CLEARED, tier=1
        ),
        "synthetic-src-2": module.Source(
            "synthetic-src-2", "TP&O", 30, 35, module.TermsStatus.UNKNOWN, tier=2
        ),
    }
    signals = [
        module.Signal(
            "s1",
            "synthetic-src-1",
            "RP-A",
            "skill-x",
            "2027-02",
            "demand_index",
            1.12,
            "index",
            date(2027, 1, 8),
        ),
        module.Signal(
            "s2",
            "synthetic-src-1",
            "RP-A",
            "skill-unknown",
            "2027-02",
            "demand_index",
            0.9,
            "index",
            date(2027, 1, 8),
        ),
        module.Signal(
            "s7",
            "synthetic-src-2",
            "RP-A",
            "skill-x",
            "2027-02",
            "demand_index",
            1.10,
            "index",
            date(2027, 1, 8),
        ),
    ]
    result = _call(
        module.ingest,
        signals,
        registry,
        today=date(2027, 1, 15),
        known_rps={"RP-A"},
        known_skills={"skill-x"},
        real_brief=True,
    )
    return _envelope(
        {
            "sources": [
                {
                    "source_id": source.source_id,
                    "owner_role": source.owner_role,
                    "terms_status": source.terms,
                    "tier": source.tier,
                }
                for source in registry.values()
            ],
            "exception_report": result.exception_report(),
            "accepted_signal_ids": [signal.signal_id for signal in result.accepted],
        },
        "market_intelligence_sources",
    )


def _rules_sprint_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("rules_sprint")
    register = _call(module.synthetic_register)
    return _envelope(
        {
            "version": register.version,
            "rules": register.rules,
            "production_rule_ids": [rule.rule_id for rule in register.production_rules()],
            "shadow_rule_ids": [rule.rule_id for rule in register.shadow_rules()],
            "gate_gaps": register.gate_gaps(),
            "conflicts": register.conflicts(),
            "brief_citation": register.brief_citation(),
            "open_questions": [
                {"question": question, "owner_role": owner, "due": due}
                for question, owner, due in register.open_questions
            ],
        },
        "rules_sprint",
    )


def _artifact_payload(slug: str) -> Any:
    """One module's synthetic payload, sliced where two modules share a
    route (spine loads vs join key, audience briefs vs pilot AO brief)."""
    providers: dict[str, Any] = {
        "orchestrator": lambda: orchestrator_synthetic().data,
        "talent_spine_data_loading": lambda: spine_synthetic().data["loads"],
        "workshop_join_key": lambda: spine_synthetic().data["join"],
        "demand_translation_reconciliations": lambda: reconciliations_synthetic().data,
        "affordability": lambda: affordability_synthetic().data,
        "channel_routing_reskilling": lambda: channel_routing_synthetic().data,
        "briefs_all_audiences": lambda: {
            key: briefs_synthetic().data[key]
            for key in ("briefs", "consistency_failures", "warnings")
        },
        "pilot_ao_brief": lambda: {
            key: briefs_synthetic().data[key] for key in ("pilot_ao_brief", "pilot_ao_evidence")
        },
        "atp_signoff": lambda: sign_off_queue().data,
        "deployment_aws": lambda: deployment_aws_synthetic().data,
        "pilot_support_rp_review": lambda: pilot_support_synthetic().data,
        "scheduled_refresh_analytical": lambda: scheduled_refresh_synthetic().data,
        "reconciliation_testing_rules": lambda: reconciliation_testing_synthetic().data,
        "scale_out_plan": lambda: scale_out_synthetic().data,
        "care_maintenance_hooks": lambda: care_hooks_synthetic().data,
        "agent_tuning": lambda: agent_tuning_synthetic().data,
        "production_uat_handover": lambda: production_uat_synthetic().data,
        "connectors_security_pack": lambda: connectors_security_synthetic().data,
        "quarterly_5b_execution_views": lambda: quarterly_5b_synthetic().data,
        "security_review": lambda: security_review_synthetic().data,
        "learning_loop": lambda: learning_loop_synthetic().data,
        "kb_ingestion": lambda: kb_ingestion_synthetic().data,
        "talent_planning_5b": lambda: _talent_planning_5b_synthetic().data,
        "market_intelligence_sources": lambda: _market_intelligence_synthetic().data,
        "rules_sprint": lambda: _rules_sprint_synthetic().data,
    }
    provider = providers.get(slug)
    if provider is None:
        raise ValidationError(
            message="Unknown Phase 3 artifact",
            details={"slug": slug, "allowed": sorted(providers)},
        )
    return provider()


def artifacts_catalog() -> Phase3Envelope:
    """Every named artifact, with whether its module has merged."""
    _require_enabled()
    from app.betty_phase3.phase3_artifacts import artifact_catalog

    catalog = []
    for entry in artifact_catalog():
        module_name, pr_number = MODULES[entry["slug"]]
        try:
            available = importlib.util.find_spec(module_name) is not None
        except ImportError, ValueError:
            available = False
        catalog.append({**entry, "available": available, "draft_pr": pr_number})
    return _envelope({"artifacts": catalog}, *MODULES)


def artifact_view(slug: str) -> Phase3Envelope:
    """One module output rendered as its named draft artifact."""
    _require_enabled()
    from app.betty_phase3.phase3_artifacts import build_artifact

    if slug not in MODULES:
        raise ValidationError(
            message="Unknown Phase 3 artifact",
            details={"slug": slug, "allowed": sorted(MODULES)},
        )
    payload = _plain(_artifact_payload(slug))
    try:
        artifact = build_artifact(slug, payload)
    except ValueError as exc:
        raise ValidationError(
            message="Phase 3 artifact payload was refused",
            details={"reason": str(exc)},
        ) from exc
    return _envelope({"artifact": artifact}, slug)


# Bedrock drafting seam (issue #387)
#
# Phase 3 modules stay pure and synthetic; this is where a module's
# drafting task may be answered by the organization's Bedrock model
# profile instead of the deterministic synthetic fallback. Resolution
# goes through ModelProfileService, so the profile's provider/model and
# the ambient AWS identity (backend credential chain, AWS_REGION, no
# stored key) are exactly what agent runs already use - no second
# credential path, no model id or secret in this repo.
#
# Every refusal is graceful and labelled: disabled flag, unpinned or
# mismatched organization, absent/non-Bedrock/personal/keyed profile,
# or a model error all answer `mode="synthetic_fallback"` with a reason
# code and no model call (or no model output). A model answer carries
# provenance (provider, model, profile, prompt/output hashes, region)
# and remains a draft: agents draft, the named owner role signs off
# outside this API, and nothing here persists or commits.

# (spec, refusal_reason): exactly one of the two is set. `spec` is a
# ModelRequestSpec from ModelProfileService; tests inject fakes.
BedrockSpecResolver = Callable[[Any, UUID], Awaitable[tuple[Any | None, str | None]]]
BedrockModelRunner = Callable[[Any, str], Awaitable[str]]

_BEDROCK_INSTRUCTIONS = (
    "You draft for Betty Phase 3 workforce planning. The input is synthetic "
    "only - no client data. Produce a concise draft for a named owner role "
    "to review and sign off. Never present the draft as decided, approved "
    "or committed, and flag every assumption or missing input explicitly."
)


def bedrock_enabled() -> bool:
    return os.environ.get(BEDROCK_ENABLED_ENV) == "1"


def _bedrock_organization_id() -> UUID | None:
    configured = os.environ.get(BEDROCK_ORGANIZATION_ENV, "").strip()
    try:
        return UUID(configured)
    except ValueError:
        return None


def _bedrock_profile_selector() -> str:
    if os.environ.get(BEDROCK_PROFILE_ID_ENV, "").strip():
        return "profile_id"
    if os.environ.get(BEDROCK_PROFILE_LABEL_ENV, "").strip():
        return "profile_label"
    return "none"


def bedrock_status() -> dict[str, Any]:
    """Configuration shape only: no organization id, label or model echoed.

    `live_profile_verified` is deliberately not claimed here - whether
    the pinned organization's workspace actually holds the profile, and
    whether IAM/region let it invoke, is a signed-in/deployment check
    (see betty-docs/betty-phase3-bedrock.md), not something this
    stateless status can prove.
    """
    return {
        "enabled": bedrock_enabled(),
        "enable_env": BEDROCK_ENABLED_ENV,
        "organization_pinned": _bedrock_organization_id() is not None,
        "organization_env": BEDROCK_ORGANIZATION_ENV,
        "profile_selector": _bedrock_profile_selector(),
        "provider": BEDROCK_PROVIDER,
        "credential": "ambient AWS identity (no stored key)",
        "synthetic_fallback": True,
        "live_profile_verified": False,
        "owner_sign_off_required": True,
    }


def bedrock_status_envelope() -> Phase3Envelope:
    """Answered while disabled, like `status`, so the console can explain."""
    return _envelope(bedrock_status())


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _bedrock_prompt(request: BedrockDraftRequest) -> str:
    return (
        f"Phase 3 module: {request.module}\n"
        f"Owner role who must sign off: {request.owner_role}\n"
        f"Data classification: synthetic only - no client data\n\n"
        f"Drafting task:\n{request.task}"
    )


def _bedrock_fallback(request: BedrockDraftRequest, reason: str) -> Phase3Envelope:
    """The deterministic synthetic draft; the task text is never echoed."""
    prompt = _bedrock_prompt(request)
    draft = (
        f"Synthetic draft for {request.module}: no model was called "
        f"({reason}). The {request.owner_role} owner role reviews the "
        "module's synthetic output and signs off outside this API; "
        "nothing here is decided or committed."
    )
    return _envelope(
        {
            "mode": "synthetic_fallback",
            "fallback_reason": reason,
            "draft": draft,
            "owner_role": request.owner_role,
            "owner_sign_off_required": True,
            "provenance": {
                "source": "synthetic_fallback",
                "provider": None,
                "model": None,
                "profile_id": None,
                "profile_label": None,
                "region": None,
                "prompt_sha256": _sha256(prompt),
                "output_sha256": _sha256(draft),
                "generated_at": datetime.now(UTC).isoformat(),
            },
        },
        request.module,
    )


async def _resolve_bedrock_spec(db: Any, organization_id: UUID) -> tuple[Any | None, str | None]:
    """The pinned organization's Bedrock profile, via model-profile machinery.

    Refuses (as a fallback reason, not an exception) a missing profile, a
    non-Bedrock provider, a personal profile, and a keyed profile: this
    seam runs on the backend's ambient AWS identity only, so a profile
    carrying a vault secret is not the profile it may spend.
    """
    from app.repositories import credential_repo
    from app.services.model_profile import ModelProfileService

    profile_id = os.environ.get(BEDROCK_PROFILE_ID_ENV, "").strip()
    label = os.environ.get(BEDROCK_PROFILE_LABEL_ENV, "").strip()
    if profile_id:
        try:
            parsed = UUID(profile_id)
        except ValueError:
            return None, "profile_selector_invalid"
        profile = await credential_repo.get_profile(db, parsed, organization_id=organization_id)
    elif label:
        profile = await credential_repo.get_profile_by_label(
            db, label, organization_id=organization_id
        )
    else:
        return None, "profile_not_configured"
    if profile is None:
        return None, "profile_absent"
    if profile.provider != BEDROCK_PROVIDER:
        return None, "profile_not_bedrock"
    if profile.usage_scope != "organization":
        return None, "profile_not_organization"
    if profile.secret_id is not None or not profile.runs_without_key:
        return None, "profile_not_ambient"
    spec = await ModelProfileService(db).resolve_for_organization(
        organization_id, profile_id=profile.id
    )
    if spec.provider != BEDROCK_PROVIDER:
        return None, "profile_not_bedrock"
    return spec, None


async def _run_bedrock_model(spec: Any, prompt: str) -> str:
    """One bounded drafting call on the resolved profile's model."""
    from pydantic_ai import Agent

    result = await Agent(model=spec.build(), instructions=_BEDROCK_INSTRUCTIONS).run(prompt)
    return str(result.output)[:BEDROCK_MAX_OUTPUT_CHARS]


async def bedrock_draft(
    request: BedrockDraftRequest,
    ctx: AuthContext,
    db: Any = None,
    *,
    spec_resolver: BedrockSpecResolver | None = None,
    model_runner: BedrockModelRunner | None = None,
) -> Phase3Envelope:
    """Draft one synthetic Phase 3 task, via Bedrock when fully configured.

    Gate order is deliberate: synthetic API on, module known, Bedrock
    flag on, caller in the pinned organization, profile present and
    ambient. Each missing piece is the labelled synthetic fallback.
    Model/vendor errors likewise fall back with the error type only -
    vendor text can quote the prompt back, so it is never echoed.
    """
    _require_enabled()
    if request.module not in MODULES:
        raise ValidationError(
            message="Unknown Phase 3 module",
            details={"field": "module"},
        )
    if not bedrock_enabled():
        return _bedrock_fallback(request, "bedrock_disabled")
    pinned = _bedrock_organization_id()
    if pinned is None:
        return _bedrock_fallback(request, "organization_not_pinned")
    if ctx.organization_id != pinned:
        return _bedrock_fallback(request, "organization_mismatch")
    if db is None and spec_resolver is None:
        return _bedrock_fallback(request, "profile_unavailable")
    try:
        spec, reason = await (spec_resolver or _resolve_bedrock_spec)(db, pinned)
    except Exception as exc:  # resolution failure is a fallback, not a 500
        return _bedrock_fallback(request, f"profile_unavailable:{type(exc).__name__}")
    if spec is None:
        return _bedrock_fallback(request, reason or "profile_absent")
    prompt = _bedrock_prompt(request)
    try:
        draft = await (model_runner or _run_bedrock_model)(spec, prompt)
    except Exception as exc:  # vendor text never echoed; type only
        return _bedrock_fallback(request, f"model_error:{type(exc).__name__}")
    if not draft.strip():
        return _bedrock_fallback(request, "model_empty_output")
    return _envelope(
        {
            "mode": "bedrock",
            "fallback_reason": None,
            "draft": draft,
            "owner_role": request.owner_role,
            "owner_sign_off_required": True,
            "provenance": {
                "source": "model",
                "provider": spec.provider,
                "model": spec.model,
                "profile_id": str(spec.profile_id),
                "profile_label": spec.label,
                "region": os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION"),
                "prompt_sha256": _sha256(prompt),
                "output_sha256": _sha256(draft),
                "generated_at": datetime.now(UTC).isoformat(),
            },
        },
        request.module,
    )


# Integrations surface (refs #387): Bedrock, Firecrawl, KB ingestion and
# BEE in one honest status. Configuration shape only - no ids, labels,
# models or key values - and every live claim stays unverified until a
# signed-in/deployment check proves it. Nothing here enables anything:
# each integration keeps its own default-off flag and terms/owner gate.

BEE_ENABLED_ENV = "BETTY_BEE_WORKFLOWS_ENABLED"
BEE_ORGANIZATION_ENV = "BETTY_BEE_ORGANIZATION_ID"
# The six job sources whose terms/robots refuse automated collection.
# They stay refused here: no bypass, no Firecrawl route-around; an
# official feed or a licence is the only way back in.
BEE_REFUSED_SOURCES = (
    "linkedin.com",
    "indeed.com",
    "glassdoor.com",
    "jobstreet.com",
    "seek.com",
    "glints.com",
)


def firecrawl_status() -> dict[str, Any]:
    """Firecrawl provider shape (default-off, public data only)."""
    from app.betty_phase3 import phase3_firecrawl_provider as provider

    return provider.status()


def bee_status() -> dict[str, Any]:
    """BEE workflow registry/status, honestly not-running by default.

    The intake/promote graph, schedule, tables and payload ingress are
    in this codebase; whether they are provisioned/published/running in
    the deployed BettyOS is a deployment fact this stateless status
    cannot prove, so `running_verified` stays false either way.
    """
    enabled = os.environ.get(BEE_ENABLED_ENV) == "1"
    pinned = bool(os.environ.get(BEE_ORGANIZATION_ENV, "").strip())
    return {
        "enabled": enabled,
        "enable_env": BEE_ENABLED_ENV,
        "organization_pinned": pinned,
        "organization_env": BEE_ORGANIZATION_ENV,
        "state": "enabled_unverified_live" if enabled and pinned else "not_running_default_off",
        "running_verified": False,
        "workflow": {
            "slug": "bee-intake-promote",
            "name": "BEE intake and promote",
            "schedule_cron": "30 6,18 * * *",
            "timezone": "Asia/Singapore",
            "ingress": "POST /api/v1/bee/payloads (staged payload, one-hour TTL)",
            "tables": ["bee_sources", "bee_observations", "bee_inventory", "bee_sync_runs"],
            "fail_closed": "a tick with nothing fresh staged fails; no silent re-ingest",
        },
        "sources": [
            {
                "host": host,
                "state": "refused_terms_robots",
                "route": "official feed or licence only; no scraping bypass",
            }
            for host in BEE_REFUSED_SOURCES
        ],
        "owner_sign_off_required": True,
    }


def integrations_status() -> dict[str, Any]:
    """All four integrations, each with its exact remaining live ask."""
    return {
        "bedrock": {
            **bedrock_status(),
            "live_ask": (
                "signed-in Betty workspace check: Bedrock profile label/model "
                "in Settings, deployment env names set, synthetic draft "
                "returning mode=bedrock (betty-docs/betty-phase3-bedrock.md)"
            ),
        },
        "firecrawl": {
            **firecrawl_status(),
            "live_ask": (
                "FIRECRAWL_API_KEY in the BettyOS deployment secure store plus "
                "BETTY_PHASE3_FIRECRAWL_ENABLED=1, then one cleared public "
                "source pilot; plan/credits confirmed by the account owner"
            ),
        },
        "kb_ingestion": {
            "formats": ["csv", "xlsx", "pdf", "docx", "txt", "json"],
            "pdf_docx_reader": "DocumentText (PyMuPDF / python-docx), same as chat attachments",
            "synthetic_pdf_docx_e2e_tests": True,
            "live_verified": False,
            "live_ask": "signed-in upload of a synthetic pdf/docx on the KB ingestion tab",
            "owner_sign_off_required": True,
        },
        "bee": {
            **bee_status(),
            "live_ask": (
                "provision/publish bee-intake-promote in the pinned Betty "
                "organization, stage a synthetic payload, prove pointer "
                "advance and fail-closed tick; six job sources need an "
                "official feed or licence decision per source"
            ),
        },
    }


def firecrawl_status_envelope() -> Phase3Envelope:
    return _envelope(firecrawl_status(), "firecrawl_provider")


def bee_status_envelope() -> Phase3Envelope:
    return _envelope(bee_status(), "bee")


def integrations_status_envelope() -> Phase3Envelope:
    """Answered while disabled, like `status`, so the console can explain."""
    return _envelope(integrations_status(), "integrations")


def integrations_synthetic() -> Phase3Envelope:
    """The Integrations tab payload; same default-off synthetic gate."""
    _require_enabled()
    return _envelope(
        {"summary": {"integrations": 4}, **integrations_status()},
        "integrations",
    )


async def firecrawl_scrape(request: FirecrawlScrapeRequest) -> Phase3Envelope:
    """Scrape one cleared public URL via Firecrawl, or answer synthetic.

    Terms/robots/host refusals are validation errors naming the gate;
    disabled/unkeyed answers the labelled synthetic stand-in; a live
    vendor failure answers synthetic with the failure type only, never
    vendor text. The markdown is a draft for the owner role; nothing
    persists or commits.
    """
    _require_enabled()
    from app.betty_phase3 import phase3_firecrawl_provider as provider

    source = provider.ProviderSource(
        source_id=request.source_id,
        provider=provider.ProviderKind.FIRECRAWL,
        url=request.url,
        terms=provider.TermsGate(request.terms),
        robots_allowed=request.robots_allowed,
        owner_role=request.owner_role,
        tier=request.tier,
    )
    reason = provider.gate(source)
    if reason:
        raise ValidationError(
            message="Firecrawl source refused by the terms/robots gate",
            details={"reason": reason},
        )
    try:
        result = await provider.scrape_live(source)
        mode = "synthetic_fallback" if result.synthetic else "firecrawl"
        fallback_reason = "firecrawl_disabled_or_unkeyed" if result.synthetic else None
    except RuntimeError as exc:
        result = provider.synthetic_scrape(source)
        mode = "synthetic_fallback"
        fallback_reason = f"live_call_failed:{exc}"
    return _envelope(
        {
            "mode": mode,
            "fallback_reason": fallback_reason,
            "source_id": result.source_id,
            "provider": result.provider.value,
            "markdown": result.markdown,
            "provenance": result.provenance,
            "confidence": result.confidence,
            "synthetic_result": result.synthetic,
            "owner_role": request.owner_role,
            "owner_sign_off_required": True,
        },
        "firecrawl_provider",
    )
