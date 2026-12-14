"""The BEE research chain, run through the real engine on Postgres (#245, #222).

The run input is a staged payload ref. The analyst and the cross-checker are model steps on two
profiles; the provider is a synthetic FunctionModel double, and the double reads only the fields
the code sends it, so a metric or source text cannot leak to a model in these tests. Proved here:
a counted run publishes one brief with its citations; a macro row is withheld as missing_count,
a small count as small_count, a quoted quantity is blocked; a finding the checker disputes never
reaches the brief; a brief that loses its citations is refused and stages nothing; a malformed
payload, a ref from another organization and an expired ref each fail the run; the installer
runs as the caller, refuses a role without workflow creation, refuses one model for both roles.
"""

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.exceptions import AuthorizationError
from app.core.permissions import AuthContext
from app.core.secret_kinds import ApiKeySecret, SecretKind, seal_secret
from app.core.vault import VaultScope
from app.db.models.bee_stage import BeeStageBatch
from app.db.models.credential import ModelProfile
from app.db.models.organization import Organization
from app.db.models.organization_secret import OrganizationSecret
from app.db.models.workflow import Workflow
from app.db.models.workflow_run import NodeAttempt, NodeRun, WorkflowRun, WorkflowRunStatus
from app.schemas.virtual_table import ColumnInput, OptionInput, TableCreate
from app.services import bee_stage
from app.services import betty_research_guard as guard
from app.services import betty_research_schema as research_schema
from app.services.bee_pipeline_install import InstallRefused, install_research
from app.services.virtual_tables.facade import VirtualTableService
from app.workflows import research_pipeline
from tests.integration.workflow_run_support import drive, seed_member, seed_run

pytestmark = pytest.mark.anyio

SHA = "a" * 64


def _counted(n: int, **overrides: Any) -> dict[str, object]:
    row: dict[str, object] = {
        "row_id": uuid4().hex,
        "source_url": "https://example.test/synthetic-source",
        "retrieved_at": "2026-11-29T05:30:00Z",
        "content_sha256": SHA,
        "country": "SG",
        "metric": "synthetic postings",
        "raw_value": n,
        "n": n,
        "unit": "count",
    }
    row.update(overrides)
    return row


def _macro() -> dict[str, object]:
    row = _counted(12, raw_value=12.5, unit="percent")
    del row["n"]
    return row


def _quantity_row() -> dict[str, object]:
    return _counted(7, metric="12 synthetic postings")


def _payload(counted: int, *, extra: list[dict[str, object]] | None = None) -> dict[str, Any]:
    return {"observations": [_counted(10 + i) for i in range(counted)] + (extra or [])}


def _auth(member, role: str = "owner") -> AuthContext:
    return AuthContext(user_id=member[0].id, organization_id=member[1].id, role=role)


@pytest.fixture(autouse=True)
def _hosts(monkeypatch: pytest.MonkeyPatch) -> None:
    """The guard refuses every source host outside this allowlist, so the chain needs one."""
    monkeypatch.setenv(guard.SOURCE_HOSTS_ENV, "example.test")


@pytest.fixture
def models(monkeypatch: pytest.MonkeyPatch):
    """Synthetic providers: the analyst cites each observation; the checker recomputes from it.

    `misread_first` makes the checker mis-recompute its first finding, to prove a disputed finding
    is never cited. Each double reads the user message it was sent and nothing else.
    """
    state: dict[str, Any] = {"misread_first": False}

    async def respond(messages, info: AgentInfo) -> ModelResponse:
        # The payload is the user prompt, not necessarily the last part: a schema
        # retry appends a tool-return part after it, and the agent's instructions
        # are not among the messages at all. Find the JSON payload part, and tell
        # the roles apart by its shape -- only the checker is sent findings.
        payload = None
        for message in messages:
            for part in message.parts:
                content = getattr(part, "content", None)
                if not isinstance(content, str):
                    continue
                try:
                    parsed = json.loads(content)
                except json.JSONDecodeError:
                    continue
                if isinstance(parsed, dict) and "observations" in parsed:
                    payload = parsed
        assert payload is not None, "the model was sent no observations payload"
        checker = "findings" in payload
        if checker:
            by_obs = {o["observation_id"]: o for o in payload["observations"]}
            verdicts = []
            for index, pair in enumerate(payload["findings"]):
                obs = by_obs[pair["observation_id"]]
                misread = state["misread_first"] and index == 0
                figure = obs["figure"] + (1 if misread else 0)
                verdicts.append(
                    {
                        "row_id": pair["row_id"],
                        "claim_supported": True,
                        "observation_id": pair["observation_id"],
                        "recomputed_figure": figure,
                        "recomputed_n": obs["n"],
                    }
                )
            args: dict[str, Any] = {"verdicts": verdicts}
        else:
            args = {
                "findings": [
                    {
                        "observation_id": o["observation_id"],
                        "claim": "A count was observed in the sample",
                        "figure": o["figure"],
                        "n": o["n"],
                        "unit": o["unit"],
                    }
                    for o in payload["observations"]
                ]
            }
        return ModelResponse(parts=[ToolCallPart(tool_name=info.output_tools[0].name, args=args)])

    monkeypatch.setattr("app.agents.model_resolver.build_model", lambda *_a: FunctionModel(respond))
    return state


async def _member(engine: AsyncEngine):
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        member = await seed_member(db)
        await db.commit()
    return member


async def _profiles(engine: AsyncEngine, member):
    """Two model profiles in the organization, one for the analyst and one for the checker."""
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        org = await db.get(Organization, member[1].id)
        ids = []
        for label in ("Analyst", "Checker"):
            sealed = seal_secret(
                ApiKeySecret(api_key="sk-test-key-0000"), scope=VaultScope.organization(org.id)
            )
            secret = OrganizationSecret(
                id=uuid4(),
                organization_id=org.id,
                name=f"{label} key",
                purpose="openai",
                visibility="org",
                kind=SecretKind.API_KEY.value,
                sealed_secret=sealed.ciphertext,
                hint=sealed.hint,
            )
            db.add(secret)
            await db.flush()
            profile = ModelProfile(
                id=uuid4(),
                organization_id=org.id,
                label=label,
                provider="openai",
                model="gpt-4.1",
                secret_id=secret.id,
            )
            db.add(profile)
            await db.flush()
            ids.append(profile.id)
        await db.commit()
    return ids[0], ids[1]


LAST_GRAPH: dict[str, Any] = {}


async def _graph(engine: AsyncEngine, member):
    analyst, checker = await _profiles(engine, member)
    graph = research_pipeline.build_graph(analyst_profile_id=analyst, checker_profile_id=checker)
    LAST_GRAPH["graph"] = graph
    return graph


async def _run(engine: AsyncEngine, member, payload: dict[str, Any]):
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        ref = await bee_stage.stage_payload(db, _auth(member), payload, now=datetime.now(UTC))
        await db.commit()
    seeded = await seed_run(
        engine,
        await _graph(engine, member),
        run_input={"payload_ref": str(ref)},
        member=member,
    )
    return await drive(seeded)


async def _node_output(engine: AsyncEngine, run_id, definition_id: str) -> dict[str, Any] | None:
    """The stored result of a node's latest attempt, read as the engine stored it."""
    graph = LAST_GRAPH["graph"]
    ids = [n.id for n in graph.nodes if n.definition_id == definition_id]
    async with async_sessionmaker(engine)() as db:
        run_row = (
            await db.execute(
                select(NodeRun).where(
                    NodeRun.workflow_run_id == run_id,
                    NodeRun.node_instance_id.in_(ids),
                    NodeRun.scope_path == [],
                )
            )
        ).scalar_one_or_none()
        if run_row is None:
            return None
        attempt = (
            (
                await db.execute(
                    select(NodeAttempt)
                    .where(NodeAttempt.node_run_id == run_row.id)
                    .order_by(NodeAttempt.attempt_no.desc())
                )
            )
            .scalars()
            .first()
        )
    if attempt is None or not attempt.result:
        return None
    return attempt.result.get("output")


async def _node_errors(engine: AsyncEngine, run_id) -> list[dict[str, Any]]:
    """The error of every failed node in a run, for a failure message."""
    async with async_sessionmaker(engine)() as db:
        rows = (
            (await db.execute(select(NodeRun).where(NodeRun.workflow_run_id == run_id)))
            .scalars()
            .all()
        )
    names = {str(n.id): n.definition_id for n in LAST_GRAPH["graph"].nodes}
    return [
        {"node": names.get(str(n.node_instance_id)), "status": n.status, "error": n.resume_payload}
        for n in rows
        if n.status != "succeeded"
    ]


async def _staged(engine: AsyncEngine, organization_id, table: str) -> int:
    async with async_sessionmaker(engine)() as db:
        return int(
            (
                await db.execute(
                    select(func.count())
                    .select_from(BeeStageBatch)
                    .where(
                        BeeStageBatch.organization_id == organization_id,
                        BeeStageBatch.table_name == table,
                    )
                )
            ).scalar_one()
        )


async def _persisted(engine: AsyncEngine, run_id) -> str:
    async with async_sessionmaker(engine)() as db:
        run = await db.get(WorkflowRun, run_id)
        nodes = (
            (await db.execute(select(NodeRun).where(NodeRun.workflow_run_id == run_id)))
            .scalars()
            .all()
        )
        dumped = [{c.name: getattr(run, c.name) for c in WorkflowRun.__table__.columns}]
        dumped += [{c.name: getattr(n, c.name) for c in NodeRun.__table__.columns} for n in nodes]
        return json.dumps(dumped, default=str)


async def test_a_counted_run_publishes_one_brief_with_its_citations(
    engine: AsyncEngine, models
) -> None:
    member = await _member(engine)
    run = await _run(engine, member, _payload(6, extra=[_macro(), _counted(3), _quantity_row()]))

    assert run.status == WorkflowRunStatus.SUCCEEDED.value, (
        await _node_errors(engine, run.id),
        await _node_output(engine, run.id, "research.guard"),
        await _node_output(engine, run.id, "research.intake"),
    )
    assert run.output["structured"]["status"] == "ok"
    assert run.output["structured"]["counts"] == {"briefs": 1, "cited": 6}
    assert (await _node_output(engine, run.id, "research.guard"))["counts"] == {
        "observations": 9,
        "released": 8,
        "dropped": 1,
        "missing_count": 1,
        "small_count": 1,
    }
    assert (await _node_output(engine, run.id, "research.analyse"))["counts"]["findings"] == 6
    assert (await _node_output(engine, run.id, "research.cross_check"))["counts"] == {
        "verified": 6,
        "disputed": 0,
    }
    assert await _staged(engine, member[1].id, "research_briefs") == 1
    assert set(run.input) == {"payload_ref"}
    assert "synthetic postings" not in await _persisted(engine, run.id)


async def test_a_disputed_finding_never_reaches_the_brief(engine: AsyncEngine, models) -> None:
    member = await _member(engine)
    models["misread_first"] = True
    run = await _run(engine, member, _payload(6))

    assert run.status == WorkflowRunStatus.SUCCEEDED.value, run.error
    assert (await _node_output(engine, run.id, "research.cross_check"))["counts"] == {
        "verified": 5,
        "disputed": 1,
    }
    assert run.output["structured"]["counts"] == {"briefs": 1, "cited": 5}


async def test_a_brief_that_loses_its_citations_is_refused_and_stages_nothing(
    engine: AsyncEngine, models
) -> None:
    member = await _member(engine)
    run = await _run(engine, member, _payload(3))

    assert run.status == WorkflowRunStatus.SUCCEEDED.value, run.error
    assert run.output["structured"]["status"] == "refused"
    assert run.output["structured"]["code"] == "citation_withheld"
    assert await _staged(engine, member[1].id, "research_briefs") == 0


async def test_a_malformed_payload_fails_the_run_and_stages_no_brief(
    engine: AsyncEngine, models
) -> None:
    member = await _member(engine)
    run = await _run(engine, member, {"observations": "not rows"})

    assert run.status == WorkflowRunStatus.SUCCEEDED.value
    assert run.output["structured"]["status"] == "refused"
    assert run.output["structured"]["code"] == "RESEARCH_PAYLOAD_MALFORMED"
    assert await _staged(engine, member[1].id, "research_briefs") == 0


async def test_a_ref_from_another_organization_fails_the_run(engine: AsyncEngine, models) -> None:
    member = await _member(engine)
    other = await _member(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        foreign = await bee_stage.stage_payload(
            db, _auth(other), _payload(6), now=datetime.now(UTC)
        )
        await db.commit()
    seeded = await seed_run(
        engine, await _graph(engine, member), run_input={"payload_ref": str(foreign)}, member=member
    )
    run = await drive(seeded)

    assert run.status == WorkflowRunStatus.SUCCEEDED.value
    assert run.output["structured"]["code"] == "STAGE_NOT_FOUND"
    assert await _staged(engine, member[1].id, "research_briefs") == 0


async def test_an_expired_ref_fails_the_run(engine: AsyncEngine, models) -> None:
    member = await _member(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        stale = await bee_stage.stage_payload(
            db,
            _auth(member),
            _payload(6),
            now=datetime.now(UTC) - timedelta(hours=3),
            ttl=timedelta(hours=1),
        )
        await db.commit()
    seeded = await seed_run(
        engine, await _graph(engine, member), run_input={"payload_ref": str(stale)}, member=member
    )
    run = await drive(seeded)

    assert run.status == WorkflowRunStatus.SUCCEEDED.value
    assert run.output["structured"]["code"] == "STAGE_EXPIRED"
    assert await _staged(engine, member[1].id, "research_briefs") == 0


async def _research_tables(engine: AsyncEngine, member) -> dict[str, tuple[Any, int]]:
    """The three team research tables, with the exact contract columns, in the member's org."""
    factory = async_sessionmaker(engine, expire_on_commit=False)
    pins: dict[str, tuple[Any, int]] = {}
    async with factory() as db:
        service = VirtualTableService(db)
        for slot in research_pipeline.RESEARCH_TABLES:
            columns = [
                ColumnInput(
                    label=label,
                    type=kind,
                    options=[OptionInput(label=option) for option in options],
                )
                for label, (kind, options) in research_schema.EXPECTED[slot].items()
            ]
            table = await service.create_table(
                _auth(member),
                TableCreate(
                    name=f"{research_schema.PREFIX}{slot}", visibility="team", columns=columns
                ),
            )
            pins[slot] = (table.id, table.schema_version)
        await db.commit()
    return pins


def _dummy_tables() -> dict[str, tuple[Any, int]]:
    """Pins for refusal paths that never reach graph validation."""
    from uuid import uuid4 as _uuid4

    return {slot: (_uuid4(), 1) for slot in research_pipeline.RESEARCH_TABLES}


async def test_the_installer_runs_as_the_caller_and_is_idempotent(engine: AsyncEngine) -> None:
    member = await _member(engine)
    analyst, checker = await _profiles(engine, member)
    tables = await _research_tables(engine, member)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        first = await install_research(
            db,
            auth=_auth(member),
            analyst_profile_id=analyst,
            checker_profile_id=checker,
            tables=tables,
            reviewer_user_id=member[0].id,
        )
        second = await install_research(
            db,
            auth=_auth(member),
            analyst_profile_id=analyst,
            checker_profile_id=checker,
            tables=tables,
            reviewer_user_id=member[0].id,
        )
        await db.commit()
    assert first.id == second.id
    async with factory() as db:
        slugs = (
            (
                await db.execute(
                    select(Workflow.slug).where(Workflow.organization_id == member[1].id)
                )
            )
            .scalars()
            .all()
        )
    assert list(slugs) == [research_pipeline.SLUG]
    definitions = {node["definition_id"] for node in first.draft_graph["nodes"]}
    assert {"betty.research.publish", "betty.research.review_gate", "human.approval"} <= definitions


async def test_the_installer_refuses_a_role_without_workflow_creation(engine: AsyncEngine) -> None:
    member = await _member(engine)
    analyst, checker = await _profiles(engine, member)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        with pytest.raises(AuthorizationError):
            await install_research(
                db,
                auth=_auth(member, role="viewer"),
                analyst_profile_id=analyst,
                checker_profile_id=checker,
                tables=_dummy_tables(),
                reviewer_user_id=member[0].id,
            )


async def test_the_installer_refuses_one_model_for_both_roles(engine: AsyncEngine) -> None:
    member = await _member(engine)
    analyst, _ = await _profiles(engine, member)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        with pytest.raises(InstallRefused) as refused:
            await install_research(
                db,
                auth=_auth(member),
                analyst_profile_id=analyst,
                checker_profile_id=analyst,
                tables=_dummy_tables(),
                reviewer_user_id=member[0].id,
            )
    assert refused.value.code == "same_model_profile"


async def test_the_installer_refuses_a_personal_workspace(engine: AsyncEngine) -> None:
    personal = await _member(engine)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        org = await db.get(Organization, personal[1].id)
        org.is_personal = True
        await db.commit()
    analyst, checker = await _profiles(engine, personal)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        with pytest.raises(InstallRefused) as refused:
            await install_research(
                db,
                auth=_auth(personal),
                analyst_profile_id=analyst,
                checker_profile_id=checker,
                tables=_dummy_tables(),
                reviewer_user_id=personal[0].id,
            )
    assert refused.value.code == "personal_workspace"


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """The synthetic Betty rollout is default-off; this module opts in explicitly (#245)."""
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
    monkeypatch.setenv("BETTY_RESEARCH_WORKFLOWS_ENABLED", "1")
