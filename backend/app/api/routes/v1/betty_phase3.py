"""Betty Phase 3 synthetic API: orchestrator, spine, reconciliations,
affordability, channel routing, briefs and the sign-off queue.

Mounted at ``/api/v1/betty/phase3`` by ``app.api.routes.v1``. Console-only
on purpose: no ``PUBLIC`` or ``ASSISTANT`` marker, so organization API
keys are refused before lookup (see ``app.api.public_api``) and only a
signed-in session reaches these routes. Every route additionally requires
``betty:view``, which owner and admin hold and no other role does.

Synthetic only, default-off (``BETTY_PHASE3_SYNTHETIC_ENABLED=1``),
stateless and read/compute-only: agents draft, named owner roles sign
off, and nothing here persists or commits. The sign-off decision route
is a preview that validates and discards; a durable queue belongs on
the existing workflow approvals surface.
"""

from typing import Any

from fastapi import APIRouter, Depends

from app.api.deps import Auth, require
from app.core.permissions import Perm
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
from app.services import betty_phase3 as service

router = APIRouter(dependencies=[Depends(require(Perm.BETTY_VIEW))])


@router.get("/status", response_model=Phase3Envelope)
async def phase3_status(ctx: Auth) -> Any:
    """Enabled or not, and which Phase 3 modules have merged.

    Answered while disabled so the console can explain the refusal;
    every other route here answers 503 until the flag is set.
    """
    return service.status()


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
