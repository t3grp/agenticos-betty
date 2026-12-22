"""Betty Phase 3 synthetic API: orchestrator, spine, reconciliations,
affordability, channel routing, briefs and the sign-off queue.

Mounted at `/api/v1/betty/phase3` by `app.api.routes.v1`. Console-only
on purpose: no `PUBLIC` or `ASSISTANT` marker, so organization API
keys are refused before lookup (see `app.api.public_api`) and only a
signed-in session reaches these routes. Every route additionally requires
`betty:view`, which owner and admin hold and no other role does.

Synthetic only, default-off (`BETTY_PHASE3_SYNTHETIC_ENABLED=1`),
stateless and read/compute-only: agents draft, named owner roles sign
off, and nothing here persists or commits. The sign-off decision route
is a preview that validates and discards; a durable queue belongs on
the existing workflow approvals surface.
"""

from datetime import date
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, UploadFile

from app.api.deps import Auth, DBSession, require
from app.core.permissions import Perm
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
    OrchestratorDraftRequest,
    Phase3Envelope,
    Phase3StoredEnvelope,
    PilotSupportRequest,
    ProductionUatRequest,
    Quarterly5bRequest,
    ReconciliationsRequest,
    ReconciliationTestingRequest,
    SaveArtifactRequest,
    ScaleOutRequest,
    ScheduledRefreshRequest,
    SecurityReviewRequest,
    SignOffDecisionRequest,
    SignOffPreviewRequest,
    SpineLoadRequest,
)
from app.services import betty_phase3 as service
from app.services import betty_phase3_store as store

router = APIRouter(dependencies=[Depends(require(Perm.BETTY_VIEW))])


@router.get("/status", response_model=Phase3Envelope)
async def phase3_status(ctx: Auth) -> Any:
    """Enabled or not, and which Phase 3 modules have merged.

    Answered while disabled so the console can explain the refusal;
    every other route here answers 503 until the flag is set.
    """
    return service.status()


@router.get("/core/synthetic", response_model=Phase3Envelope)
async def core_synthetic(ctx: Auth) -> Any:
    """The seven core views (spine, reconciliations, affordability,
    routing, briefs, sign-off queue, agents) as one payload computed
    from the modules' synthetic runs, in the shape the console renders.
    Refuses while default-off, like every other synthetic route here;
    the console then falls back to its labelled fixture."""
    return service.core_synthetic()


@router.get("/orchestrator/synthetic", response_model=Phase3Envelope)
async def orchestrator_synthetic(ctx: Auth) -> Any:
    """The orchestrator's synthetic draft brief and its evidence pack."""
    return service.orchestrator_synthetic()


@router.post("/orchestrator/draft", response_model=Phase3Envelope)
async def orchestrator_draft(data: OrchestratorDraftRequest, ctx: Auth) -> Any:
    """Draft a brief from synthetic spine totals. Accepted rules only;
    decisions stay draft until their named owner role signs off."""
    return service.orchestrator_draft(data)


@router.get("/spine/synthetic", response_model=Phase3Envelope)
async def spine_synthetic(ctx: Auth) -> Any:
    """Synthetic spine loads (counts and hashes, no rows) plus the
    workshop join-key result with its exception queue."""
    return service.spine_synthetic()


@router.post("/spine/load", response_model=Phase3Envelope)
async def spine_load(data: SpineLoadRequest, ctx: Auth) -> Any:
    """Validate one synthetic extract. Rows are checked and discarded;
    the answer is counts, quarantine reasons and provenance hashes."""
    return service.spine_load(data)


@router.get("/reconciliations/synthetic", response_model=Phase3Envelope)
async def reconciliations_synthetic(ctx: Auth) -> Any:
    """The three reconciliations over the module's synthetic lines,
    placeholder affordability flagged, unofficial ATP excluded."""
    return service.reconciliations_synthetic()


@router.post("/reconciliations", response_model=Phase3Envelope)
async def reconciliations(data: ReconciliationsRequest, ctx: Auth) -> Any:
    """The three reconciliations over caller-supplied synthetic lines.
    Unmatched lines are reported with owners, never dropped."""
    return service.reconciliations(data)


@router.get("/affordability/synthetic", response_model=Phase3Envelope)
async def affordability_synthetic(ctx: Auth) -> Any:
    """Synthetic affordability: ingest exceptions, affordable line,
    brief line and a draft decision-log entry."""
    return service.affordability_synthetic()


@router.post("/affordability", response_model=Phase3Envelope)
async def affordability(data: AffordabilityRequest, ctx: Auth) -> Any:
    """Affordability for one synthetic rp/month. Missing revenue is a
    flagged placeholder, never a silent real ratio."""
    return service.affordability(data)


@router.get("/channel-routing/synthetic", response_model=Phase3Envelope)
async def channel_routing_synthetic(ctx: Auth) -> Any:
    """Synthetic channel routing: reskill/build before buy, one role
    per outcome, aggregate bench counts only."""
    return service.channel_routing_synthetic()


@router.post("/channel-routing", response_model=Phase3Envelope)
async def channel_routing(data: ChannelRoutingRequest, ctx: Auth) -> Any:
    """Route synthetic open roles. A recommendation is not a
    commitment; each decision names the owner role that must sign off."""
    return service.channel_routing(data)


@router.get("/briefs/synthetic", response_model=Phase3Envelope)
async def briefs_synthetic(ctx: Auth) -> Any:
    """Draft briefs for every audience from one synthetic spine
    snapshot, plus the pilot AO brief and its evidence pack."""
    return service.briefs_synthetic()


@router.post("/briefs", response_model=Phase3Envelope)
async def briefs(data: BriefsRequest, ctx: Auth) -> Any:
    """Draft briefs from synthetic spine facts. Draft only: issuing
    needs recorded owner sign-offs this stateless API does not hold."""
    return service.briefs(data)


@router.get("/sign-off-queue", response_model=Phase3Envelope)
async def sign_off_queue(ctx: Auth) -> Any:
    """What awaits owner sign-off in the synthetic cycle: the ATP
    submission's missing roles, orchestrator decisions, brief sign-offs."""
    return service.sign_off_queue()


@router.post("/sign-off-queue/preview-decision", response_model=Phase3Envelope)
async def sign_off_preview(data: SignOffPreviewRequest, ctx: Auth) -> Any:
    """Validate one owner decision against the synthetic submission.

    Preview only - persisted nothing, committed nothing. The actor is
    the signed-in session user; agent and API-key credentials refuse.
    """
    return service.sign_off_preview(data, ctx)


# Integration-2 modules (#396, #400-#407, #409-#411)
# Same router, same `betty:view` gate, same default-off synthetic
# envelope. Every POST is a draft/preview: agents draft, named owner
# roles sign off outside this API, and nothing persists or commits.


@router.get("/deployment-aws/synthetic", response_model=Phase3Envelope)
async def deployment_aws_synthetic(ctx: Auth) -> Any:
    """Synthetic AWS deployment preview: landing keys, extract
    validation, IAM checklist gaps and release-gate blockers."""
    return service.deployment_aws_synthetic()


@router.post("/deployment-aws/preview", response_model=Phase3Envelope)
async def deployment_aws_preview(data: DeploymentAwsRequest, ctx: Auth) -> Any:
    """Preview one synthetic extract load and the release gates.
    No landing-zone write and no promotion; owner sign-off required."""
    return service.deployment_aws_preview(data)


@router.get("/pilot-support/synthetic", response_model=Phase3Envelope)
async def pilot_support_synthetic(ctx: Auth) -> Any:
    """Draft pilot RP review briefs for both synthetic RPs, with
    exception queues. Draft only; commitment stays empty."""
    return service.pilot_support_synthetic()


@router.post("/pilot-support/draft-brief", response_model=Phase3Envelope)
async def pilot_support_draft(data: PilotSupportRequest, ctx: Auth) -> Any:
    """Draft one pilot RP review brief from synthetic lines.
    There is no sign-off route here; owners decide elsewhere."""
    return service.pilot_support_draft(data)


@router.get("/scheduled-refresh/synthetic", response_model=Phase3Envelope)
async def scheduled_refresh_synthetic(ctx: Auth) -> Any:
    """Synthetic scheduled-refresh preview on a discarded in-memory
    ledger: run status, exceptions, freshness and the due-job plan."""
    return service.scheduled_refresh_synthetic()


@router.post("/scheduled-refresh/preview", response_model=Phase3Envelope)
async def scheduled_refresh_preview(data: ScheduledRefreshRequest, ctx: Auth) -> Any:
    """Preview one refresh run. Nothing is scheduled or promoted
    durably; an override claim needs a named owner, never an agent."""
    return service.scheduled_refresh_preview(data)


@router.get("/reconciliation-testing/synthetic", response_model=Phase3Envelope)
async def reconciliation_testing_synthetic(ctx: Auth) -> Any:
    """The three reconciliations and registered-rule cases over the
    module's synthetic lines, variance never netted across RPs."""
    return service.reconciliation_testing_synthetic()


@router.post("/reconciliation-testing/preview", response_model=Phase3Envelope)
async def reconciliation_testing_preview(data: ReconciliationTestingRequest, ctx: Auth) -> Any:
    """Reconciliations and rule checks over caller synthetic lines.
    Evaluating a rule accepts nothing; owners accept rules elsewhere."""
    return service.reconciliation_testing_preview(data)


@router.get("/scale-out/synthetic", response_model=Phase3Envelope)
async def scale_out_synthetic(ctx: Auth) -> Any:
    """Synthetic scale-out readiness: gate reports, blockers, wave
    plan. Read-only; no RP changes state here."""
    return service.scale_out_synthetic()


@router.post("/scale-out/readiness", response_model=Phase3Envelope)
async def scale_out_readiness(data: ScaleOutRequest, ctx: Auth) -> Any:
    """Readiness and wave plan for synthetic RP gate evidence.
    Go-live acceptance belongs to the named RP owner."""
    return service.scale_out_readiness(data)


@router.get("/care-hooks/synthetic", response_model=Phase3Envelope)
async def care_hooks_synthetic(ctx: Auth) -> Any:
    """CARE-01..CARE-10 over a planted stale synthetic cycle:
    alerts with owner roles, cycle decision and care metrics."""
    return service.care_hooks_synthetic()


@router.post("/care-hooks/evaluate", response_model=Phase3Envelope)
async def care_hooks_evaluate(data: CareHooksRequest, ctx: Auth) -> Any:
    """Evaluate the care hooks over one synthetic cycle snapshot.
    Hooks alert and block only; they never auto-commit or auto-fix."""
    return service.care_hooks_evaluate(data)


@router.get("/agent-tuning/synthetic", response_model=Phase3Envelope)
async def agent_tuning_synthetic(ctx: Auth) -> Any:
    """Synthetic eval scores for all four agents plus a degraded
    bundle that fails the gate. Evaluation only, no promotion."""
    return service.agent_tuning_synthetic()


@router.post("/agent-tuning/evaluate", response_model=Phase3Envelope)
async def agent_tuning_evaluate(data: AgentTuningRequest, ctx: Auth) -> Any:
    """Score one candidate bundle and preview the promotion gate.
    Nothing is promoted, rolled back or pinned here."""
    return service.agent_tuning_evaluate(data)


@router.get("/production-uat/synthetic", response_model=Phase3Envelope)
async def production_uat_synthetic(ctx: Auth) -> Any:
    """Synthetic UAT exit-gate pass and hold examples. A synthetic
    PASS is gate arithmetic, not a go-live or handover."""
    return service.production_uat_synthetic()


@router.post("/production-uat/exit-gate-preview", response_model=Phase3Envelope)
async def production_uat_preview(data: ProductionUatRequest, ctx: Auth) -> Any:
    """Preview the MVP exit gate over synthetic evidence, with named
    blockers. Owners sign off outside this API."""
    return service.production_uat_preview(data)


@router.get("/connectors-security/synthetic", response_model=Phase3Envelope)
async def connectors_security_synthetic(ctx: Auth) -> Any:
    """All five connector/file routes validating their synthetic
    payloads, with kill-switch fallback to file extract."""
    return service.connectors_security_synthetic()


@router.post("/connectors-security/validate", response_model=Phase3Envelope)
async def connectors_security_validate(data: ConnectorsSecurityRequest, ctx: Auth) -> Any:
    """Validate synthetic rows against one route. Secrets are vault
    references by name only; no connector is enabled by this call."""
    return service.connectors_security_validate(data)


@router.get("/quarterly-5b/synthetic", response_model=Phase3Envelope)
async def quarterly_5b_synthetic(ctx: Auth) -> Any:
    """Quarterly 5B execution view over the synthetic snapshot:
    planned vs official ATP vs booked, exceptions, draft label."""
    return service.quarterly_5b_synthetic()


@router.post("/quarterly-5b/view", response_model=Phase3Envelope)
async def quarterly_5b_view(data: Quarterly5bRequest, ctx: Auth) -> Any:
    """Read-only quarterly 5B view over caller synthetic lines.
    Always draft; commitments are signed off elsewhere."""
    return service.quarterly_5b_view(data)


@router.get("/security-review/synthetic", response_model=Phase3Envelope)
async def security_review_synthetic(ctx: Auth) -> Any:
    """SEC-01..SEC-10 over clean and planted synthetic records:
    findings with owner roles and the HOLD/PASS gate."""
    return service.security_review_synthetic()


@router.post("/security-review/review", response_model=Phase3Envelope)
async def security_review_review(data: SecurityReviewRequest, ctx: Auth) -> Any:
    """Review synthetic records and preview the security gate.
    Findings only; record fields are never echoed back."""
    return service.security_review_review(data)


@router.get("/learning-loop/synthetic", response_model=Phase3Envelope)
async def learning_loop_synthetic(ctx: Auth) -> Any:
    """Forecast-vs-actual scoring and drafted improvement proposals
    over synthetic outcomes. Proposals stay proposed."""
    return service.learning_loop_synthetic()


@router.post("/learning-loop/preview", response_model=Phase3Envelope)
async def learning_loop_preview(data: LearningLoopRequest, ctx: Auth) -> Any:
    """Score synthetic outcomes and draft proposals. Deciding or
    applying a proposal is an owner action outside this API."""
    return service.learning_loop_preview(data)


# Knowledge-base ingestion workflow (refs #387)
# Same router, same `betty:view` gate, same default-off synthetic envelope.
# Uploads are read in memory and discarded; the answer is classification,
# spine mapping, quarantine and draft artifacts for owner sign-off.


@router.get("/kb-ingestion/synthetic", response_model=Phase3Envelope)
async def kb_ingestion_synthetic(ctx: Auth) -> Any:
    """Synthetic ingestion batch with planted mismatches: classification,
    spine join keys, quarantine, three reconciliations, draft artifacts."""
    return service.kb_ingestion_synthetic()


@router.post("/kb-ingestion/ingest", response_model=Phase3Envelope)
async def kb_ingestion_ingest(
    ctx: Auth,
    files: list[UploadFile] = File(...),
    data_classification: Literal["synthetic"] = Form(...),
    known_accounts: str = Form(default=""),
    known_skills: str = Form(default=""),
    reference_date: date | None = Form(default=None),
) -> Any:
    """Ingest uploaded synthetic documents (csv/xlsx/pdf/docx/txt/json).

    Each document is extracted, classified (AP27/ATP/myScheduling/MMS/
    revenue/unknown), mapped onto the talent spine, validated and
    quarantined; the batch returns draft executive-brief, reconciliation
    and exception-report artifacts. Payroll/compensation columns refuse
    that document. Agents draft, owners sign off: nothing is persisted
    or committed, and uploads are discarded after the answer.
    """
    uploads = [(upload.filename or "upload", await upload.read()) for upload in files]
    return await service.kb_ingestion_ingest(
        uploads,
        known_accounts=[item.strip() for item in known_accounts.split(",") if item.strip()],
        known_skills=[item.strip() for item in known_skills.split(",") if item.strip()],
        reference_date=reference_date,
    )


# Artifact views (issue #387)
# Each module output as a named artifact (brief, reconciliation,
# exception report, sign-off queue, ...). Same gate, same default-off
# synthetic envelope; a view persists and commits nothing.


@router.get("/artifacts", response_model=Phase3Envelope)
async def artifacts_catalog(ctx: Auth) -> Any:
    """Every named Phase 3 artifact and whether its module merged."""
    return service.artifacts_catalog()


# Artifact persistence + sign-off audit (issue #387)
# Saved drafts and recorded owner decisions. Same router, same
# `betty:view` gate, same default-off flag. Agents draft only: saving
# and deciding both need a signed-in owner/admin person, and a
# signed-off artifact commits no headcount, budget or hire. Defined
# before `/artifacts/{slug}` so `saved` is never read as a slug.


@router.post("/artifacts/saved", response_model=Phase3StoredEnvelope)
async def save_artifact(data: SaveArtifactRequest, ctx: Auth, db: DBSession) -> Any:
    """Persist one artifact view as a draft awaiting owner sign-off."""
    return await store.save_artifact(db, ctx, data)


@router.get("/artifacts/saved", response_model=Phase3StoredEnvelope)
async def list_saved_artifacts(ctx: Auth, db: DBSession) -> Any:
    """This organization's saved artifacts, newest first."""
    return await store.list_saved_artifacts(db, ctx)


@router.get("/artifacts/saved/{row_id}", response_model=Phase3StoredEnvelope)
async def get_saved_artifact(row_id: UUID, ctx: Auth, db: DBSession) -> Any:
    """One saved artifact with its recorded sign-off decisions."""
    return await store.get_saved_artifact(db, ctx, row_id)


@router.post("/artifacts/saved/{row_id}/sign-off", response_model=Phase3StoredEnvelope)
async def record_sign_off(
    row_id: UUID, data: SignOffDecisionRequest, ctx: Auth, db: DBSession
) -> Any:
    """Record one owner role's decision (who/when/what, audit-logged).

    The actor is the signed-in session user; agent and API-key
    credentials refuse. Signing off records a review and commits
    nothing.
    """
    return await store.record_sign_off(db, ctx, row_id, data)


@router.get("/artifacts/saved/{row_id}/audit", response_model=Phase3StoredEnvelope)
async def artifact_audit_log(row_id: UUID, ctx: Auth, db: DBSession) -> Any:
    """The append-only audit trail for one saved artifact."""
    return await store.artifact_audit_log(db, ctx, row_id)


@router.get("/artifacts/{slug}", response_model=Phase3Envelope)
async def artifact_view(slug: str, ctx: Auth) -> Any:
    """One module's synthetic output as its named draft artifact, with
    sections, provenance hash and the owner roles still to sign off."""
    return service.artifact_view(slug)


# Bedrock drafting seam (refs #387)
# Same router, same `betty:view` gate. Model drafting is separately
# default-off and pinned to one organization; any missing piece answers
# with the labelled synthetic fallback. Draft only: the named owner role
# signs off outside this API and nothing persists or commits.


@router.get("/bedrock/status", response_model=Phase3Envelope)
async def bedrock_status(ctx: Auth) -> Any:
    """Bedrock seam configuration shape (no ids, labels or models echoed).

    Answered while disabled so the console can explain the fallback;
    live profile/IAM verification is a signed-in deployment check.
    """
    return service.bedrock_status_envelope()


@router.post("/bedrock/draft", response_model=Phase3Envelope)
async def bedrock_draft(data: BedrockDraftRequest, ctx: Auth, db: DBSession) -> Any:
    """Draft one synthetic Phase 3 task via the pinned org's Bedrock profile.

    Resolved through the existing model-profile machinery on the
    backend's ambient AWS identity (no stored key). Disabled, unpinned,
    mismatched, profile-absent and model-error cases all answer with
    the labelled synthetic fallback and provenance hashes.
    """
    return await service.bedrock_draft(data, ctx, db)


# Integrations surface (refs #387): Bedrock / Firecrawl / KB / BEE status
# plus the Firecrawl scrape route. Same router, same `betty:view` gate.
# Status answers while disabled (configuration shape only, live claims
# unverified); the scrape route keeps the synthetic gate, the
# terms/robots/host gate, and Firecrawl's own default-off flag.


@router.get("/integrations/status", response_model=Phase3Envelope)
async def integrations_status(ctx: Auth) -> Any:
    """Bedrock, Firecrawl, KB ingestion and BEE: shape + exact live asks."""
    return service.integrations_status_envelope()


@router.get("/integrations/synthetic", response_model=Phase3Envelope)
async def integrations_synthetic(ctx: Auth) -> Any:
    """The Integrations tab payload, behind the synthetic gate."""
    return service.integrations_synthetic()


@router.get("/firecrawl/status", response_model=Phase3Envelope)
async def firecrawl_status(ctx: Auth) -> Any:
    """Firecrawl provider shape; the key value is never echoed."""
    return service.firecrawl_status_envelope()


@router.post("/firecrawl/scrape", response_model=Phase3Envelope)
async def firecrawl_scrape(data: FirecrawlScrapeRequest, ctx: Auth) -> Any:
    """Scrape one cleared public URL, or answer the synthetic stand-in.

    Public data only. Barred job-board hosts, uncleared terms, robots
    disallowance and non-https URLs refuse before any live call;
    disabled/unkeyed or vendor failure answers labelled synthetic.
    Draft only: the owner role signs off outside this API.
    """
    return await service.firecrawl_scrape(data)


@router.get("/bee/status", response_model=Phase3Envelope)
async def bee_status(ctx: Auth) -> Any:
    """BEE workflow registry/status: honest not-running/refused states."""
    return service.bee_status_envelope()
