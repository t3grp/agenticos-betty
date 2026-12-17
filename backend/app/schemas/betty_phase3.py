"""Wire schemas for the Betty Phase 3 synthetic API.

Every response carries the same envelope: synthetic, draft, persisted
nothing, commits nothing. Every request that carries caller-supplied rows
must declare ``data_classification="synthetic"`` - this surface has no
client-data path, and a body that does not say so is refused by validation
before any module runs.

Owner fields are role labels (``rp_lead_role``), never person names.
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
    present_kinds: list[Literal["ap27", "atp", "myscheduling", "mms", "revenue"]] = (
        Field(default_factory=list)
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
    affordable: list[AffordableLineInput] = Field(
        default_factory=list, max_length=MAX_LINES
    )
    skill_demand: list[SkillDemandInput] = Field(
        default_factory=list, max_length=MAX_LINES
    )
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
