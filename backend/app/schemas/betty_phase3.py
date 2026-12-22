"""Wire schemas for the Betty Phase 3 synthetic API.

Every response carries the same envelope: synthetic, draft, persisted
nothing, commits nothing. Every request that carries caller-supplied rows
must declare `data_classification="synthetic"` - this surface has no
client-data path, and a body that does not say so is refused by validation
before any module runs.

Owner fields are role labels (`rp_lead_role`), never person names.
Actor identity for sign-off is never taken from the body; it comes from
the authenticated session in the service layer.
"""

from datetime import date
from typing import Any, Literal

from pydantic import ConfigDict, Field

from app.schemas.base import BaseSchema

MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"
# Role labels only: lower-case words joined by underscores, ending in a
# role-ish suffix is the module convention but not enforced here.
ROLE_PATTERN = r"^[a-z][a-z0-9_]{1,63}$"

MAX_ROWS = 500
MAX_LINES = 200


class Phase3Envelope(BaseSchema):
    """The label every Phase 3 answer wears, whatever the endpoint."""

    synthetic: Literal[True] = True
    data_classification: Literal["synthetic only - no client data"] = (
        "synthetic only - no client data"
    )
    state: Literal["draft"] = "draft"
    persisted: Literal[False] = False
    commits_nothing: Literal[True] = True
    source_modules: list[str] = Field(default_factory=list)
    data: Any = None


class _SyntheticInput(BaseSchema):
    model_config = ConfigDict(extra="forbid")

    data_classification: Literal["synthetic"]


class _LineInput(BaseSchema):
    model_config = ConfigDict(extra="forbid")


class DecisionDraft(_LineInput):
    """One agent-drafted decision awaiting its named owner role."""

    decision_id: str = Field(min_length=1, max_length=128)
    spine_ref: str = Field(min_length=1, max_length=128)
    owner_role: str = Field(pattern=ROLE_PATTERN)


class OrchestratorDraftRequest(_SyntheticInput):
    rp: Literal["SAP", "Oracle"]
    month: str = Field(pattern=MONTH_PATTERN)
    # Keys are the orchestrator's SPINE_KEYS; the service refuses others.
    spine: dict[str, float] = Field(default_factory=dict)
    exceptions: dict[str, list[str]] = Field(default_factory=dict)
    decisions: list[DecisionDraft] = Field(default_factory=list, max_length=50)
    revenue_extract_present: bool | None = None


class SpineLoadRequest(_SyntheticInput):
    kind: Literal["ap27", "atp", "myscheduling", "mms", "revenue"]
    rows: list[dict[str, str]] = Field(default_factory=list, max_length=MAX_ROWS)
    known_accounts: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    known_skills: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    present_kinds: list[Literal["ap27", "atp", "myscheduling", "mms", "revenue"]] = Field(
        default_factory=list
    )
    prior_total: float | None = Field(default=None, ge=0)
    # Provenance is caller-declared and synthetic; defaults name it so.
    source_system: str = Field(default="synthetic-extract", max_length=128)
    source_file: str = Field(default="betty_synthetic.csv", max_length=255)
    extract_date: str = Field(default="2027-01-08", max_length=32)
    load_timestamp: str = Field(default="2027-01-10T00:00:00Z", max_length=64)
    owner_role: str = Field(default="planning_lead_role", pattern=ROLE_PATTERN)


class AmbitionLineInput(_LineInput):
    account_id: str = Field(min_length=1, max_length=128)
    rp: Literal["rp_sap", "rp_oracle"]
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    demand_fte: float = Field(ge=0)
    owner_role: str = Field(default="cg_lead_role", pattern=ROLE_PATTERN)


class AtpLineInput(_LineInput):
    atp_line_id: str = Field(min_length=1, max_length=128)
    rp: Literal["rp_sap", "rp_oracle"]
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    atp_fte: float = Field(ge=0)
    official_submission_flag: bool = True
    owner_role: str = Field(default="rp_lead_role", pattern=ROLE_PATTERN)


class AffordableLineInput(_LineInput):
    rp: Literal["rp_sap", "rp_oracle"]
    month: str = Field(pattern=MONTH_PATTERN)
    revenue: float = Field(ge=0)
    revenue_growth_rate: float
    headcount_baseline: float = Field(ge=0)
    is_placeholder: bool = True
    owner_role: str = Field(default="finance_role", pattern=ROLE_PATTERN)


class SkillDemandInput(_LineInput):
    rp: Literal["rp_sap", "rp_oracle"]
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    demand_fte: float = Field(ge=0)


class ReconciliationsRequest(_SyntheticInput):
    ambition: list[AmbitionLineInput] = Field(default_factory=list, max_length=MAX_LINES)
    atp: list[AtpLineInput] = Field(default_factory=list, max_length=MAX_LINES)
    affordable: list[AffordableLineInput] = Field(default_factory=list, max_length=MAX_LINES)
    skill_demand: list[SkillDemandInput] = Field(default_factory=list, max_length=MAX_LINES)
    tolerance_pct: float = Field(default=1.0, ge=0, le=100)


class AffordabilityRequest(_SyntheticInput):
    rp: str = Field(min_length=1, max_length=64)
    month: str = Field(pattern=MONTH_PATTERN)
    # Explicit as-of keeps the synthetic computation deterministic; the
    # module refuses stale/future extracts relative to it.
    as_of: date
    rows: list[dict[str, Any]] = Field(default_factory=list, max_length=MAX_ROWS)
    known_rps: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    demand_fte: float | None = Field(default=None, ge=0)
    ambition_fte: float | None = Field(default=None, ge=0)
    atp_fte: float | None = Field(default=None, ge=0)


class OpenRoleInput(_LineInput):
    role_id: str = Field(min_length=1, max_length=128)
    account_id: str = Field(min_length=1, max_length=128)
    rp: str = Field(min_length=1, max_length=64)
    skill_id: str = Field(min_length=1, max_length=128)
    level: str = Field(min_length=1, max_length=32)
    location: str = Field(min_length=1, max_length=64)
    ageing_days: int = Field(ge=0)
    start_window_weeks: int = Field(default=8, ge=0)
    duration_months: int = Field(default=12, gt=0)
    status: Literal["open", "filled", "cancelled"] = "open"
    owner_role: str = Field(default="rp_lead_role", pattern=ROLE_PATTERN)
    month: str = Field(default="2027-02", pattern=MONTH_PATTERN)


class BenchEntry(_LineInput):
    """Aggregate bench count for one skill/location. Never a person."""

    skill_id: str = Field(min_length=1, max_length=128)
    location: str = Field(min_length=1, max_length=64)
    count: int = Field(ge=0, le=10_000)


class HeadroomEntry(_LineInput):
    rp: str = Field(min_length=1, max_length=64)
    month: str = Field(pattern=MONTH_PATTERN)
    headroom_fte: float


class ChannelRoutingRequest(_SyntheticInput):
    roles: list[OpenRoleInput] = Field(default_factory=list, max_length=MAX_LINES)
    bench: list[BenchEntry] = Field(default_factory=list, max_length=MAX_LINES)
    headroom: list[HeadroomEntry] = Field(default_factory=list, max_length=MAX_LINES)
    contractor_allowed: bool = True


class BriefsRequest(_SyntheticInput):
    load_id: str = Field(default="load_synthetic_001", min_length=1, max_length=128)
    extract_date: date = date(2027, 1, 8)
    as_of: date = date(2027, 1, 10)
    demand_fte: float = Field(ge=0)
    atp_fte: float = Field(ge=0)
    affordable_fte: float = Field(ge=0)
    affordability_is_placeholder: bool = True
    channel_mix: dict[str, int] = Field(default_factory=dict)
    ageing_bands: dict[str, int] = Field(default_factory=dict)
    unmatched_join_pct: float = Field(default=0.0, ge=0, le=100)
    # One audience, or every audience when omitted. Always draft: issuing
    # needs recorded owner sign-offs, which this stateless API cannot hold.
    audience: (
        Literal[
            "rp_leads",
            "engine_leads",
            "tsc_finance",
            "cg_leads",
            "scouts_connectors",
            "planning_lead",
        ]
        | None
    ) = None


class SignOffPreviewRequest(_SyntheticInput):
    """Validate one owner decision against the synthetic ATP submission.

    Preview only: nothing is persisted and no commitment is made. The
    actor is the authenticated session user, never a body field, so an
    agent credential or a borrowed name cannot sign here.
    """

    role: Literal["rp_lead", "engine_lead", "tsc_finance", "cg_lead"]
    decision: Literal["approve", "request_changes", "reject"]
    rationale: str = Field(default="", max_length=2_000)


# Integration-2 modules (#396, #400-#407, #409-#411)
# Same contract as above: synthetic declaration required, role labels only,
# bounded inputs. Several modules keep their own owner vocabulary
# ("RP Lead", "role:rp-lead", "TP&O"); OWNER_LABEL_PATTERN admits those
# labels while still refusing free-form person names with punctuation
# beyond the module conventions. It never admits an "agent:" actor: the
# service refuses those wherever an owner acceptance is claimed.

OWNER_LABEL_PATTERN = r"^[A-Za-z][A-Za-z0-9&/ :_-]{0,63}$"
QUARTER_PATTERN = r"^\d{4}Q[1-4]$"
DIGEST_PATTERN = r"^(sha256:[0-9a-f]{64})?$"
EXTRACT_FILENAME_PATTERN = r"^betty_[a-z0-9_]+\d{8}\.csv$"


class ReleaseGatesInput(_LineInput):
    staging_verified: bool = False
    same_digest: bool = False
    backup_verified: bool = False
    rollback_rehearsed: bool = False
    approver_named: bool = False
    staging_digest: str = Field(default="", pattern=DIGEST_PATTERN)
    production_digest: str = Field(default="", pattern=DIGEST_PATTERN)


class DeploymentAwsRequest(_SyntheticInput):
    """Validate one synthetic extract and evaluate release gates.

    Preview only: no landing-zone write, no promotion. `may_promote` in
    the answer is the module's gate arithmetic, not an approval; a named
    release owner still signs off outside this API.
    """

    extract: Literal["ap27", "atp", "open_roles", "mms", "revenue"] = "atp"
    filename: str = Field(default="betty_atp_20270108.csv", pattern=EXTRACT_FILENAME_PATTERN)
    rows: list[dict[str, Any]] = Field(default_factory=list, max_length=MAX_ROWS)
    as_of: date = date(2027, 1, 10)
    owner_role: str = Field(default="planning_lead_role", pattern=ROLE_PATTERN)
    iam_attested: dict[str, bool] = Field(default_factory=dict)
    release_gates: ReleaseGatesInput = Field(default_factory=ReleaseGatesInput)


class PilotAmbitionInput(_LineInput):
    account_id: str = Field(min_length=1, max_length=128)
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    demand_fte: float
    extract_age_days: int = Field(default=3, ge=0)


class PilotAtpInput(_LineInput):
    atp_line_id: str = Field(min_length=1, max_length=128)
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    atp_fte: float
    official_submission_flag: bool = True
    extract_age_days: int = Field(default=3, ge=0)


class PilotRoleInput(_LineInput):
    role_id: str = Field(min_length=1, max_length=128)
    account_id: str = Field(min_length=1, max_length=128)
    skill_id: str = Field(min_length=1, max_length=128)
    ageing_days: int
    status: Literal["open", "filled", "cancelled"] = "open"


class PilotSupportRequest(_SyntheticInput):
    """Draft one pilot RP review brief. There is no sign-off field: the
    brief stays DRAFT/in_review and owners sign off elsewhere."""

    rp: Literal["SAP", "Oracle"] = "SAP"
    month: str = Field(default="2027-02", pattern=MONTH_PATTERN)
    affordability_present: bool = True
    ambition: list[PilotAmbitionInput] = Field(default_factory=list, max_length=MAX_LINES)
    atp: list[PilotAtpInput] = Field(default_factory=list, max_length=MAX_LINES)
    roles: list[PilotRoleInput] = Field(default_factory=list, max_length=MAX_LINES)


class ScheduledRefreshJobInput(_LineInput):
    job_id: str = Field(default="atp-monthly", min_length=1, max_length=128)
    extract: str = Field(default="atp", min_length=1, max_length=64)
    cadence: Literal["monthly", "daily"] = "monthly"
    max_staleness_days: int = Field(default=35, ge=0)
    depends_on: list[str] = Field(default_factory=list, max_length=20)
    known_rps: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    known_skills: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    known_accounts: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    owner_role: str = Field(default="role:planning-lead", pattern=OWNER_LABEL_PATTERN)


class RefreshOverrideInput(_LineInput):
    """A promotion override claim. Preview only and discarded; an
    `agent:` owner is refused by the module and by the service."""

    owner: str = Field(min_length=1, max_length=128)
    rationale: str = Field(min_length=1, max_length=2_000)


class ScheduledRefreshRequest(_SyntheticInput):
    """Run one refresh against a fresh in-memory ledger and discard it.

    Nothing is scheduled, promoted or persisted; `promoted` in the answer
    describes the discarded in-memory partition flip only.
    """

    job: ScheduledRefreshJobInput = Field(default_factory=ScheduledRefreshJobInput)
    cycle: str = Field(default="2027-01", pattern=MONTH_PATTERN)
    rows: list[dict[str, Any]] = Field(default_factory=list, max_length=MAX_ROWS)
    extract_age_days: int = Field(default=0, ge=0)
    variance_pct: float = 0.0
    variance_threshold: float = Field(default=5.0, ge=0)
    override: RefreshOverrideInput | None = None
    source_file: str = Field(default="", max_length=255)
    extract_date: str = Field(default="", max_length=32)
    backfill: bool = False
    plan_jobs: list[ScheduledRefreshJobInput] = Field(default_factory=list, max_length=20)
    plan_succeeded: list[str] = Field(default_factory=list, max_length=20)
    plan_ages: dict[str, int] = Field(default_factory=dict)


class ReconLineInput(_LineInput):
    rp: Literal["SAP", "Oracle"]
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    fte: float = Field(ge=0)


class RuleInputsInput(_LineInput):
    revenue_growth: float = 0.09
    headcount_growth: float = 0.03
    reskillable_fte: float = Field(default=0.0, ge=0)
    buy_fte: float = Field(default=0.0, ge=0)
    ambition_fte: float = Field(default=0.0, ge=0)
    atp_fte: float = Field(default=0.0, ge=0)
    mix: dict[str, float] = Field(default_factory=dict)
    contractor_fte: float = Field(default=0.0, ge=0)
    total_fte: float = Field(default=0.0, ge=0)
    ageing_days: int = Field(default=0, ge=0)


class ReconciliationTestingRequest(_SyntheticInput):
    """Three reconciliations plus the registered-rule checks.

    Lines are keyed by (rp, skill, month) per side; variance is never
    netted across RPs. Rules are evaluated, never accepted or versioned
    here - acceptance is an owner decision outside this API.
    """

    affordable: list[ReconLineInput] = Field(default_factory=list, max_length=MAX_LINES)
    demand: list[ReconLineInput] = Field(default_factory=list, max_length=MAX_LINES)
    skill_demand: list[ReconLineInput] = Field(default_factory=list, max_length=MAX_LINES)
    atp_official: list[ReconLineInput] = Field(default_factory=list, max_length=MAX_LINES)
    open_role_fte: list[ReconLineInput] = Field(default_factory=list, max_length=MAX_LINES)
    rules: RuleInputsInput = Field(default_factory=RuleInputsInput)


class ScaleOutRpInput(_LineInput):
    rp: str = Field(min_length=1, max_length=64)
    state: Literal[
        "NOT_STARTED", "MAPPING", "EXTRACT_TRIAL", "PARALLEL_RUN", "LIVE", "SUSPENDED"
    ] = "NOT_STARTED"
    daily_state: Literal[
        "NOT_STARTED", "MAPPING", "EXTRACT_TRIAL", "PARALLEL_RUN", "LIVE", "SUSPENDED"
    ] = "NOT_STARTED"
    mapping_version: str = Field(default="v1", min_length=1, max_length=32)
    # Gate evidence only (coverage %, trial cycles, owner role labels,
    # booleans). The service refuses any other metric keys.
    metrics: dict[str, Any] = Field(default_factory=dict)
    signed_off_cycles: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    owner_role: str = Field(default="role:rp-lead", pattern=OWNER_LABEL_PATTERN)


class ScaleOutRequest(_SyntheticInput):
    """Readiness and wave plan only. No state transition is performed:
    go-live acceptance belongs to the named RP owner, not this API."""

    rps: list[ScaleOutRpInput] = Field(default_factory=list, max_length=50)
    batch_size: int = Field(default=2, ge=1, le=50)
    capacity: dict[str, float] = Field(default_factory=dict)
    guardrails: dict[str, float] = Field(default_factory=dict)


class CareHooksRequest(_SyntheticInput):
    """One monthly-cycle snapshot for CARE-01..CARE-10.

    Hooks alert and block only; they never auto-commit or auto-fix.
    """

    extract_age_days: int = Field(ge=0)
    daily_route: bool = False
    quarantine_pct: float = Field(default=0.0, ge=0, le=100)
    rejected_files: int = Field(default=0, ge=0)
    unmatched_join_pct: float = Field(default=0.0, ge=0, le=100)
    prior_unmatched_join_pct: float = Field(default=0.0, ge=0, le=100)
    max_reconciliation_variance_pct: float = Field(default=0.0, ge=0, le=100)
    provenance_complete_pct: float = Field(default=100.0, ge=0, le=100)
    unsigned_commitments_over_sla: int = Field(default=0, ge=0)
    revenue_extract_loaded: bool = True
    invalid_output_rows: int = Field(default=0, ge=0)
    access_review_due: bool = False
    secret_rotation_due: bool = False
    new_unmatched_variants: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    cycle_on_time: bool = True
    signoff_sla_adherence_pct: float = Field(default=100.0, ge=0, le=100)
    stale_brief_incidents: int = Field(default=0, ge=0)
    hook_false_positives: int = Field(default=0, ge=0)
    hooks_fired: int = Field(default=0, ge=0)
    quarantine_threshold: float = Field(default=5.0, ge=0)
    variance_threshold: float = Field(default=5.0, ge=0)
    join_rise_threshold_pp: float = Field(default=0.0, ge=0)


class AgentTuningRequest(_SyntheticInput):
    """Score one candidate bundle against the synthetic suite.

    Evaluation only: no promotion, rollback or cycle pin is performed.
    Thresholds are the module's known flags; unknown keys are refused
    by the service so tuning cannot smuggle new authority in.
    """

    agent: Literal["Orchestrator", "Talent Planning", "Affordability", "Market Intelligence"]
    version: int = Field(default=2, ge=1, le=10_000)
    thresholds: dict[str, Any] = Field(default_factory=dict)


class UatCaseInput(_LineInput):
    case_id: str = Field(pattern=r"^UAT-\d{2}$")
    passed: bool | None = None
    accepted_risk_signed: bool = False
    evidence: str = Field(default="", max_length=2_000)
    owner_role: str = Field(default="TP&O", pattern=OWNER_LABEL_PATTERN)
    accepted_risk_signer_role: str = Field(default="", max_length=128)


class UatReconciliationInput(_LineInput):
    name: Literal["revenue_to_atp", "ambition_to_rp_line", "skill_demand_to_rp_line"]
    left: dict[str, float] = Field(default_factory=dict)
    right: dict[str, float] = Field(default_factory=dict)
    owner_role: str = Field(default="TP&O", pattern=OWNER_LABEL_PATTERN)
    explained: bool = False


class ProductionUatRequest(_SyntheticInput):
    """Preview the MVP exit gate. A PASS here is gate arithmetic over
    synthetic evidence, not a go-live: owners still sign off outside
    this API and nothing is handed over or persisted."""

    cases: list[UatCaseInput] = Field(default_factory=list, max_length=20)
    security_gate: Literal["PASS", "HOLD"] = "HOLD"
    reconciliations: list[UatReconciliationInput] = Field(default_factory=list, max_length=10)
    variance_threshold_pct: float = Field(default=5.0, ge=0)
    handover_pack: dict[str, bool] = Field(default_factory=dict)
    handover_accepted_by_owner_roles: bool = False
    entry_criteria: dict[str, bool] = Field(default_factory=dict)
    rollback_prior_totals: dict[str, float] = Field(default_factory=dict)
    rollback_restored_totals: dict[str, float] = Field(default_factory=dict)


class ConnectorsSecurityRequest(_SyntheticInput):
    """Validate synthetic rows against one connector/file route.

    The same contract applies to connectors and file extracts; secrets
    are vault references by name only and no secret value is accepted
    or returned. `connector_approved` only selects the reported
    transport - it does not enable a connector.
    """

    route: Literal["ap27", "atp", "myscheduling", "mms", "revenue"] = "atp"
    rows: list[dict[str, Any]] = Field(default_factory=list, max_length=MAX_ROWS)
    today: date = date(2027, 1, 15)
    filename: str = Field(default="", max_length=255)
    known_account_ids: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    known_skill_ids: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    stale_days: int = Field(default=35, ge=0)
    connector_approved: bool = False


class QuarterlyAmbitionInput(_LineInput):
    account_id: str = Field(min_length=1, max_length=128)
    rp: str = Field(min_length=1, max_length=64)
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    demand_fte: float = Field(ge=0)
    delivery_mix: dict[str, float] = Field(default_factory=dict)


class QuarterlyAtpInput(_LineInput):
    rp: str = Field(min_length=1, max_length=64)
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    atp_fte: float = Field(ge=0)
    official: bool = True


class QuarterlyRoleInput(_LineInput):
    role_id: str = Field(min_length=1, max_length=128)
    account_id: str = Field(min_length=1, max_length=128)
    rp: str = Field(min_length=1, max_length=64)
    skill_id: str = Field(min_length=1, max_length=128)
    month: str = Field(pattern=MONTH_PATTERN)
    channel: str = Field(min_length=1, max_length=64)
    ageing_days: int = Field(ge=0)
    status: Literal["open", "filled", "cancelled"] = "open"


class QuarterlyBookedInput(_LineInput):
    role_id: str = Field(min_length=1, max_length=128)
    source_channel: str = Field(min_length=1, max_length=64)
    start_month: str = Field(pattern=MONTH_PATTERN)


class Quarterly5bRequest(_SyntheticInput):
    """Read-only quarterly 5B view over a synthetic snapshot.

    Always labelled draft here: a signed-off snapshot label would claim
    owner sign-off this stateless API does not hold.
    """

    quarter: str = Field(default="2027Q1", pattern=QUARTER_PATTERN)
    ambition: list[QuarterlyAmbitionInput] = Field(default_factory=list, max_length=MAX_LINES)
    atp: list[QuarterlyAtpInput] = Field(default_factory=list, max_length=MAX_LINES)
    roles: list[QuarterlyRoleInput] = Field(default_factory=list, max_length=MAX_LINES)
    booked: list[QuarterlyBookedInput] = Field(default_factory=list, max_length=MAX_LINES)
    rp: str | None = Field(default=None, max_length=64)
    as_of: str = Field(default="2027-03-31", max_length=32)
    source_extract_date: str = Field(default="2027-03-01", max_length=32)


class SecurityRecordInput(_LineInput):
    entity: Literal["ambition_line", "atp_line", "open_role", "booked_reinventor", "decision"]
    fields: dict[str, Any] = Field(default_factory=dict)
    source_system: str = Field(default="", max_length=128)
    extract_date: str = Field(default="", max_length=32)
    owner_role: str = Field(default="", max_length=128)
    signed_off: bool = False
    committed: bool = False
    load_timestamp: str = Field(default="", max_length=64)
    stored_row_hash: str = Field(default="", max_length=128)
    filename: str = Field(default="", max_length=255)
    mapping_version: str = Field(default="", max_length=32)
    mapping_owner_role: str = Field(default="", max_length=128)
    reverse_lookup_present: bool = False


class SecurityReviewRequest(_SyntheticInput):
    """Review synthetic records (SEC-01..SEC-10) and evaluate the gate.

    Findings and gate only: record fields are never echoed. An
    accepted-risk control list is a preview of the gate arithmetic;
    it records no acceptance - a role owner signs off outside this API.
    """

    records: list[SecurityRecordInput] = Field(default_factory=list, max_length=MAX_LINES)
    today: date = date(2027, 1, 15)
    affordability_loaded: bool = True
    known_account_ids: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    known_skill_ids: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    stale_days: int = Field(default=35, ge=0)
    accepted_risk_controls: list[str] = Field(default_factory=list, max_length=20)


class LearningOutcomeInput(_LineInput):
    spine_ref: str = Field(min_length=1, max_length=256)
    cycle: str = Field(pattern=MONTH_PATTERN)
    forecast_fte: float = Field(ge=0)
    actual_fte: float = Field(ge=0)
    attribution: Literal[
        "mapping_error",
        "stale_extract",
        "rule_misfire",
        "demand_change",
        "supply_shortfall",
        "external",
        "unattributed",
    ] = "unattributed"
    placeholder_affordability: bool = False
    owner_role: str = Field(default="RP Lead", pattern=OWNER_LABEL_PATTERN)


class LearningLoopRequest(_SyntheticInput):
    """Score forecast-vs-actual and draft improvement proposals.

    Proposals stay `proposed`: deciding, applying or verifying one is
    an owner action outside this API, so nothing self-modifies here.
    """

    outcomes: list[LearningOutcomeInput] = Field(default_factory=list, max_length=MAX_LINES)
    rp: str = Field(default="ALL", min_length=1, max_length=64)
    cycle: str = Field(default="", max_length=16)
    unmatched_aliases: list[str] = Field(default_factory=list, max_length=MAX_LINES)
    stale_extracts: list[str] = Field(default_factory=list, max_length=MAX_LINES)


# Artifact persistence + sign-off audit (issue #387)
# Saved artifacts wear a different envelope: persisted is true and state
# moves with recorded decisions, but synthetic and commits-nothing never
# change. A signed-off artifact records a review, not a commitment.
class Phase3StoredEnvelope(BaseSchema):
    """The label a persisted artifact answer wears."""

    synthetic: Literal[True] = True
    data_classification: Literal["synthetic only - no client data"] = (
        "synthetic only - no client data"
    )
    state: Literal["draft", "pending_sign_off", "signed_off", "changes_requested", "rejected"] = (
        "pending_sign_off"
    )
    persisted: Literal[True] = True
    commits_nothing: Literal[True] = True
    commitment_state: Literal["none"] = "none"
    source_modules: list[str] = Field(default_factory=list)
    data: Any = None


class SaveArtifactRequest(_SyntheticInput):
    """Save one named artifact view as a durable draft for sign-off.

    The body is the artifact the view route produced; the service
    re-derives title/kind/roles from the registry and re-checks the
    content hash, so a caller cannot rename an artifact, widen its
    sign-off roles or smuggle payroll columns into storage.
    """

    slug: str = Field(pattern=ROLE_PATTERN, max_length=80)
    body: Any = None
    content_hash: str = Field(pattern=r"^[0-9a-f]{64}$")


class SignOffDecisionRequest(_SyntheticInput):
    """Record one owner role's decision on a saved artifact.

    The actor is the signed-in session user, never a body field; agent
    and API-key credentials refuse in the service. The claimed domain
    role must be one of the artifact's required roles.
    """

    role: Literal["rp_lead", "engine_lead", "tsc_finance", "cg_lead", "planning_lead", "tpo_lead"]
    decision: Literal["approve", "request_changes", "reject"]
    rationale: str = Field(default="", max_length=2_000)


class BedrockDraftRequest(_SyntheticInput):
    """One synthetic drafting task for a Phase 3 module, via Bedrock.

    Synthetic only, like every request here: the task text is sent to the
    model only when the Bedrock seam is explicitly enabled and pinned to
    the caller's organization, and the answer is a draft for the named
    owner role to sign off. Nothing is persisted or committed.
    """

    module: str = Field(pattern=r"^[a-z][a-z0-9_]{1,63}$")
    task: str = Field(min_length=1, max_length=4000)
    owner_role: str = Field(default="TP&O", pattern=OWNER_LABEL_PATTERN)


class FirecrawlScrapeRequest(_SyntheticInput):
    """One public URL for the Firecrawl provider (default-off).

    Public data only: the caller declares the source's terms state and
    robots allowance, and the service refuses anything not cleared, any
    barred job-board host, and any non-https URL before a live call.
    With the provider disabled or unkeyed the answer is the labelled
    synthetic stand-in, never a silent live scrape.
    """

    source_id: str = Field(min_length=1, max_length=128)
    url: str = Field(min_length=1, max_length=2048)
    terms: Literal["cleared", "unknown", "prohibited"] = "unknown"
    robots_allowed: bool = False
    tier: Literal[1, 2, 3] = 2
    owner_role: str = Field(default="TP&O", pattern=OWNER_LABEL_PATTERN)
