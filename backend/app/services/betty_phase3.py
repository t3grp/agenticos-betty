"""Adapter between the Phase 3 synthetic modules and the HTTP API.

The modules under ``app.betty_phase3`` are pure Python, stateless and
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

Default-off, following ``app.services.bee_runtime``: the synthetic API
answers only when ``BETTY_PHASE3_SYNTHETIC_ENABLED`` is exactly ``1``.
Unlike BEE staging there is no organization pin, because nothing is
staged or read: the ``betty:view`` permission on the router (owner and
admin only) is the gate, and the data is synthetic by construction.

Caller-supplied rows are never echoed back or logged. Spine and
affordability answers carry counts, quarantine reasons and provenance
hashes only, and payroll/compensation columns are refused up front.
"""

import importlib
import importlib.util
import os
from collections import Counter
from dataclasses import asdict, is_dataclass
from datetime import date, datetime
from enum import Enum
from types import ModuleType
from typing import Any

from app.core.exceptions import (
    AuthorizationError,
    ConfigurationError,
    ValidationError,
)
from app.core.permissions import AuthContext
from app.schemas.betty_phase3 import (
    AffordabilityRequest,
    BriefsRequest,
    ChannelRoutingRequest,
    OrchestratorDraftRequest,
    Phase3Envelope,
    ReconciliationsRequest,
    SignOffPreviewRequest,
    SpineLoadRequest,
)

ENABLED_ENV = "BETTY_PHASE3_SYNTHETIC_ENABLED"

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
}

FORBIDDEN_COLUMNS = frozenset(
    {"payroll", "compensation", "salary", "bonus", "pay", "comp", "person_name"}
)


def enabled() -> bool:
    return os.environ.get(ENABLED_ENV) == "1"


def _require_enabled() -> None:
    if not enabled():
        raise ConfigurationError(
            message=(
                "Betty Phase 3 synthetic API is disabled; set "
                f"{ENABLED_ENV}=1 to enable it"
            )
        )


def _load(slug: str) -> ModuleType:
    module_name, pr_number = MODULES[slug]
    try:
        return importlib.import_module(module_name)
    except ModuleNotFoundError as exc:
        if exc.name and (
            exc.name == module_name or module_name.startswith(f"{exc.name}.")
        ):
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

    Module ``ValueError`` messages can quote the synthetic input back, so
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

    Answered even while disabled (still behind ``betty:view``) so the
    console can show why the other routes refuse. ``find_spec`` only:
    checking availability must not import a module.
    """
    modules = {}
    for slug, (module_name, pr_number) in MODULES.items():
        try:
            available = importlib.util.find_spec(module_name) is not None
        except (ImportError, ValueError):
            available = False
        modules[slug] = {"available": available, "draft_pr": pr_number}
    return _envelope(
        {"enabled": enabled(), "enable_env": ENABLED_ENV, "modules": modules}
    )


# --- Orchestrator (#390) ---------------------------------------------------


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


# --- Talent spine loading (#389) and join key (#388) -----------------------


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
        "accepted_row_hashes": [
            record.provenance.row_hash for record in report.accepted_records
        ],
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
            "loads": {
                kind: _load_report_summary(report)
                for kind, report in reports.items()
            },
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


# --- Reconciliations (#397, cross-checked by #388/#390 shapes) -------------


def _reconciliation_summaries(recs: list[Any]) -> list[dict[str, Any]]:
    summaries = []
    for rec in recs:
        summary = rec.summary()
        summary["exceptions"] = _plain(rec.exceptions)
        summaries.append(summary)
    return summaries


def reconciliations_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("demand_translation_reconciliations")
    # The module's own synthetic shape: one planted unmatched skill line,
    # one unofficial ATP draft line that must not count.
    ambition = [
        module.AmbitionLine("acct_alpha", "rp_sap", "skill_sap_abap", "2027-02", 12),
        module.AmbitionLine(
            "acct_beta", "rp_oracle", "skill_oracle_fusion", "2027-02", 8
        ),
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
    recs = _call(module.run_all, ambition, atp, affordable, skill_demand)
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
        (item.rp, item.skill_id, item.month): item.demand_fte
        for item in request.skill_demand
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


# --- Affordability (#392) ---------------------------------------------------


def _affordability_answer(
    module: ModuleType, request: AffordabilityRequest
) -> dict[str, Any]:
    _refuse_forbidden_columns(request.rows)
    ingest = _call(
        module.ingest_extract,
        [dict(row) for row in request.rows],
        today=request.as_of,
        known_rps=set(request.known_rps) or None,
    )
    accepted = next(
        (
            line
            for line in ingest.accepted
            if (line.rp, line.month) == (request.rp, request.month)
        ),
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


def affordability_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("affordability")
    request = AffordabilityRequest(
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
    return _envelope(_affordability_answer(module, request), "affordability")


def affordability(request: AffordabilityRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("affordability")
    return _envelope(_affordability_answer(module, request), "affordability")


# --- Channel routing (#398) -------------------------------------------------


def _channel_routing_answer(
    module: ModuleType, request: ChannelRoutingRequest
) -> dict[str, Any]:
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
    headroom = {
        (entry.rp, entry.month): entry.headroom_fte for entry in request.headroom
    }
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
        "/".join(key): value
        for key, value in aggregate["mix_by_rp_skill_month"].items()
    }
    return {"decisions": decisions, "aggregate": aggregate}


def channel_routing_synthetic() -> Phase3Envelope:
    _require_enabled()
    module = _load("channel_routing_reskilling")
    # The module's synthetic batch: one role per channel outcome.
    from app.schemas.betty_phase3 import BenchEntry, HeadroomEntry, OpenRoleInput

    request = ChannelRoutingRequest(
        data_classification="synthetic",
        roles=[
            OpenRoleInput(
                role_id="role_1", account_id="acct_alpha", rp="rp_sap",
                skill_id="skill_sap_abap", level="L7", location="loc_sg",
                ageing_days=45,
            ),
            OpenRoleInput(
                role_id="role_2", account_id="acct_beta", rp="rp_oracle",
                skill_id="skill_oracle_fusion", level="L8", location="loc_sg",
                ageing_days=10,
            ),
            OpenRoleInput(
                role_id="role_3", account_id="acct_alpha", rp="rp_sap",
                skill_id="skill_sap_basis", level="L7", location="loc_sg",
                ageing_days=95, duration_months=3,
            ),
            OpenRoleInput(
                role_id="role_4", account_id="acct_gamma", rp="rp_sap",
                skill_id="skill_niche", level="L9", location="loc_sg",
                ageing_days=120,
            ),
            OpenRoleInput(
                role_id="role_5", account_id="acct_beta", rp="rp_oracle",
                skill_id="skill_oracle_hcm", level="L8", location="loc_sg",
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
    return _envelope(
        _channel_routing_answer(module, request), "channel_routing_reskilling"
    )


def channel_routing(request: ChannelRoutingRequest) -> Phase3Envelope:
    _require_enabled()
    module = _load("channel_routing_reskilling")
    return _envelope(
        _channel_routing_answer(module, request), "channel_routing_reskilling"
    )


# --- Briefs (#399 all audiences, #395 pilot AO) ------------------------------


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


# --- Sign-off queue (#408 ATP sign-off, #390 decisions, #399 pending) --------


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
        *[
            {"kind": "brief_sign_off", **pending}
            for pending in facts.pending_sign_offs
        ],
    ]
    return _envelope(
        {"queue": queue, "decision_log": submission.log},
        "atp_signoff",
        "orchestrator",
        "briefs_all_audiences",
    )


def sign_off_preview(
    request: SignOffPreviewRequest, ctx: AuthContext
) -> Phase3Envelope:
    """Validate one owner decision; persist nothing, commit nothing.

    The actor is the session user. An API key, an agent run or a
    subject-less context cannot sign, mirroring the module's own
    ``agent:`` refusal and its submitter-cannot-sign rule. The claimed
    domain role is not yet mapped to a platform user, which is exactly
    why this is a preview: a durable queue must resolve that mapping
    before a decision here can count.
    """
    _require_enabled()
    if ctx.user_id is None or ctx.api_key_id is not None or ctx.acts_as_agent:
        raise AuthorizationError(
            message="Only a signed-in person may preview an owner sign-off"
        )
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
