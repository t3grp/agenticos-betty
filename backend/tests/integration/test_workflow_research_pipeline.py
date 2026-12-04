"""The BEE research chain, run through the real engine on Postgres (#245).

The run input is a staged payload ref and a clock. Each step reads the previous step's staged rows
by ref and stages its own; no row reaches a run input, output, error or node record. Proved here on
synthetic count-bearing fixtures: a counted run publishes one brief with its citations; a macro row
is withheld as missing_count, a small count as small_count, a row quoting a quantity is blocked and
dropped; a brief that loses its citation list is refused as citation_withheld and stages nothing; a
malformed payload, a ref from another organization and an expired ref each fail the run; the
installer is idempotent and refuses a personal workspace.
"""

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.permissions import AuthContext
from app.db.models.bee_stage import BeeStageBatch
from app.db.models.organization import Organization
from app.db.models.workflow import Workflow
from app.db.models.workflow_run import NodeRun, WorkflowRun, WorkflowRunStatus
from app.services import bee_stage
from app.services.bee_pipeline_install import InstallRefused, install_research
from app.workflows import research_pipeline
from tests.integration.workflow_run_support import drive, seed_member, seed_run

pytestmark = pytest.mark.anyio

CHECKED_AT = "2026-12-01T00:00:00+00:00"
SHA = "a" * 64


def _counted(n: int) -> dict[str, object]:
    return {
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


def _macro() -> dict[str, object]:
    row = _counted(12)
    row.update(raw_value=12.5, unit="percent")
    del row["n"]
    return row


def _payload(counted: int, *, extra: list[dict[str, object]] | None = None) -> dict[str, Any]:
    rows = [_counted(10 + index) for index in range(counted)]
    return {"observations": rows + (extra or [])}


def _auth(member) -> AuthContext:
    return AuthContext(user_id=member[0].id, organization_id=member[1].id, role="owner")


async def _run_input(engine: AsyncEngine, member, payload: dict[str, Any], run_id: str) -> dict:
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        ref = await bee_stage.stage_payload(db, _auth(member), payload, now=datetime.now(UTC))
        await db.commit()
    return {"payload_ref": str(ref), "checked_at": CHECKED_AT, "run_id": run_id}


async def _node_output(engine: AsyncEngine, run_id, definition_id: str) -> dict[str, Any] | None:
    node_ids = [
        n.id for n in research_pipeline.build_graph().nodes if n.definition_id == definition_id
    ]
    async with async_sessionmaker(engine)() as db:
        row = (
            await db.execute(
                select(NodeRun).where(
                    NodeRun.workflow_run_id == run_id,
                    NodeRun.node_instance_id.in_(node_ids),
                    NodeRun.scope_path == [],
                )
            )
        ).scalar_one_or_none()
    return None if row is None else row.output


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


async def _member(engine: AsyncEngine):
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        member = await seed_member(db)
        await db.commit()
    return member


def _quantity_row() -> dict[str, object]:
    row = _counted(7)
    row["metric"] = "12 synthetic postings"
    return row


async def _run(engine: AsyncEngine, member, payload: dict[str, Any], run_id: str):
    run_input = await _run_input(engine, member, payload, run_id)
    seeded = await seed_run(
        engine, research_pipeline.build_graph(), run_input=run_input, member=member
    )
    return await drive(seeded)


async def test_a_counted_run_publishes_one_brief_with_its_citations(engine: AsyncEngine) -> None:
    member = await _member(engine)
    payload = _payload(6, extra=[_macro(), _counted(3), _quantity_row()])
    run = await _run(engine, member, payload, "run-r1")

    assert run.status == WorkflowRunStatus.SUCCEEDED.value
    assert run.output["structured"]["status"] == "ok"
    assert run.output["structured"]["counts"] == {"briefs": 1, "cited": 6}
    assert (await _node_output(engine, run.id, "research.guard"))["counts"] == {
        "observations": 9,
        "released": 8,
        "dropped": 1,
        "missing_count": 1,
        "small_count": 1,
    }
    assert (await _node_output(engine, run.id, "research.analyse"))["counts"] == {"findings": 6}
    assert (await _node_output(engine, run.id, "research.cross_check"))["counts"] == {
        "verified": 6,
        "disputed": 0,
    }
    assert await _staged(engine, member[1].id, "research_briefs") == 1
    persisted = await _persisted(engine, run.id)
    assert "synthetic postings" not in persisted
    assert set(run.input) == {"payload_ref", "checked_at", "run_id"}


async def test_a_brief_that_loses_its_citations_is_refused_and_stages_nothing(
    engine: AsyncEngine,
) -> None:
    member = await _member(engine)
    run = await _run(engine, member, _payload(3), "run-r2")

    assert run.status == WorkflowRunStatus.SUCCEEDED.value
    assert run.output["structured"]["status"] == "refused"
    assert run.output["structured"]["code"] == "citation_withheld"
    assert await _staged(engine, member[1].id, "research_briefs") == 0


async def test_a_malformed_payload_fails_the_run_and_stages_no_brief(engine: AsyncEngine) -> None:
    member = await _member(engine)
    run = await _run(engine, member, {"observations": "not rows"}, "run-r3")

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    assert await _staged(engine, member[1].id, "research_briefs") == 0


async def test_a_ref_from_another_organization_fails_the_run(engine: AsyncEngine) -> None:
    member = await _member(engine)
    other = await _member(engine)
    foreign = await _run_input(engine, other, _payload(6), "run-x")
    seeded = await seed_run(
        engine, research_pipeline.build_graph(), run_input=foreign, member=member
    )
    run = await drive(seeded)

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    assert await _staged(engine, member[1].id, "research_briefs") == 0


async def test_an_expired_ref_fails_the_run(engine: AsyncEngine) -> None:
    member = await _member(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        ref = await bee_stage.stage_payload(
            db,
            _auth(member),
            _payload(6),
            now=datetime.now(UTC) - timedelta(hours=3),
            ttl=timedelta(hours=1),
        )
        await db.commit()
    run_input = {"payload_ref": str(ref), "checked_at": CHECKED_AT, "run_id": "run-e"}
    seeded = await seed_run(
        engine, research_pipeline.build_graph(), run_input=run_input, member=member
    )
    run = await drive(seeded)

    assert run.status != WorkflowRunStatus.SUCCEEDED.value
    assert await _staged(engine, member[1].id, "research_briefs") == 0


async def test_the_installer_is_idempotent_and_refuses_a_personal_workspace(
    engine: AsyncEngine,
) -> None:
    member = await _member(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        first = await install_research(db, organization_id=member[1].id, owner_user_id=member[0].id)
        second = await install_research(
            db, organization_id=member[1].id, owner_user_id=member[0].id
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
    async with factory() as db:
        personal = await seed_member(db)
        org = await db.get(Organization, personal[1].id)
        org.is_personal = True
        await db.commit()
    async with factory() as db:
        with pytest.raises(InstallRefused) as refused:
            await install_research(db, organization_id=personal[1].id, owner_user_id=personal[0].id)
    assert refused.value.code == "personal_workspace"
