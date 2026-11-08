"""Endpoint tests for the Betty dashboard API against a real Postgres.

Set BETTY_TEST_DATABASE_URL (psycopg2 style, e.g. postgresql+psycopg2://u:p@host/db) to a
scratch database; the module is skipped without it. The schema is applied from the same
bundle Alembic 0296 runs, and every row is synthetic.
"""

import os
import uuid
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Annotated

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.betty.dashboard.profiles import build_default_profile
from app.betty.dashboard.router import build_router
from app.betty.schema.loader import apply_schema, drop_schemas

URL = os.environ.get("BETTY_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="BETTY_TEST_DATABASE_URL not set")

USER = SimpleNamespace(id=uuid.UUID("00000000-0000-0000-0000-0000000000a1"))
OTHER = SimpleNamespace(id=uuid.UUID("00000000-0000-0000-0000-0000000000b2"))
CURRENT = {"user": USER}


def _user() -> SimpleNamespace:
    return CURRENT["user"]


def _org() -> SimpleNamespace:
    return SimpleNamespace(id=uuid.uuid4())


async def _db() -> "Iterator[AsyncSession]":
    engine = create_async_engine(URL.replace("+psycopg2", "+asyncpg"), poolclass=NullPool)
    async with AsyncSession(engine) as session:
        yield session
        await session.commit()
    await engine.dispose()


@pytest.fixture(scope="module")
def sync_engine():  # type: ignore[no-untyped-def]
    engine = create_engine(URL)
    with engine.begin() as conn:
        drop_schemas(conn)
        apply_schema(conn)
    yield engine
    with engine.begin() as conn:
        drop_schemas(conn)
    engine.dispose()


@pytest.fixture
def db(sync_engine):  # type: ignore[no-untyped-def]
    with sync_engine.begin() as conn:
        conn.execute(
            text(
                "truncate betty_workforce.dashboard_profiles, "
                "betty_workforce.dashboard_workforce_scope_rollup, "
                "betty_workforce.insight_cards cascade"
            )
        )
    return sync_engine


@pytest.fixture
def client(db) -> Iterator[TestClient]:  # type: ignore[no-untyped-def]
    CURRENT["user"] = USER
    app = FastAPI()
    app.include_router(
        build_router(
            Annotated[SimpleNamespace, Depends(_user)],
            Annotated[SimpleNamespace, Depends(_org)],
            Annotated[AsyncSession, Depends(_db)],
        ),
        prefix="/api/v1/betty/dashboard",
    )
    with TestClient(app) as c:
        yield c


def _seed_scope(db) -> None:  # type: ignore[no-untyped-def]
    with db.begin() as conn:
        conn.execute(
            text(
                "insert into betty_workforce.dashboard_workforce_scope_rollup "
                "(country_code, country, default_scope_mode, scope_basis, source_headcount, "
                "scoped_headcount, excluded_headcount) values "
                "('SG','Singapore','country_default','Anoop / SEA supervisory org',1200,1100,100),"
                "('TH','Thailand','country_default','Thailand all workers',500,500,0)"
            )
        )


def _seed_insights(db) -> None:  # type: ignore[no-untyped-def]
    rows = [
        ("Top card", "SG", 0.9, "approved", True),
        ("Alpha card", "SEA", 0.5, "draft", True),
        ("Beta card", "SEA", 0.5, "validated", True),
        ("Thai card", "TH", 0.99, "approved", True),
        ("Hidden card", "SG", 1.0, "approved", False),
    ]
    with db.begin() as conn:
        for headline, scope, sev, status, approved in rows:
            conn.execute(
                text(
                    "insert into betty_workforce.insight_cards (module_name, headline, evidence_summary, "
                    "recommended_action, severity_score, country_scope, validation_status, "
                    "approved_for_executive) values ('m1', :h, 'uses person_skills', 'act', :s, :c, :v, :a)"
                ),
                {"h": headline, "s": sev, "c": scope, "v": status, "a": approved},
            )


def test_bootstrap_shape_and_ordering(client: TestClient, db) -> None:  # type: ignore[no-untyped-def]
    _seed_scope(db)
    _seed_insights(db)
    res = client.get("/api/v1/betty/dashboard/bootstrap")
    assert res.status_code == 200
    body = res.json()
    assert set(body) == {"module", "data", "meta"}
    assert body["module"] == "bootstrap"
    data = body["data"]
    assert set(data) == {"dataSource", "scope", "filters", "insights", "pendingReviewCount"}
    assert data["dataSource"] == {"type": "live", "label": "Live source data"}
    assert data["filters"] == {"country": ["SG"], "industryCluster": [], "workerType": []}
    assert data["scope"]["countries"][0] == {
        "countryCode": "SG", "country": "Singapore", "mode": "country_default",
        "defaultScope": "Anoop / SEA supervisory org", "sourceHeadcount": 1200,
        "scopedHeadcount": 1100, "excludedHeadcount": 100,
        "explanation": "Singapore: Anoop / SEA supervisory org reconciles 1,100 of 1,200 source records.",
    }
    # SG + SEA cards only, severity desc then headline asc; unapproved-for-executive hidden.
    assert [i["headline"] for i in data["insights"]] == ["Top card", "Alpha card", "Beta card"]
    assert data["insights"][0]["evidence"] == "uses capability inventory"
    assert data["pendingReviewCount"] == 1  # only "draft" lacks approved/validated
    assert body["meta"]["country"] == "SG"
    assert body["meta"]["source"] == "live"
    assert body["meta"]["readiness"]["moduleState"] == "complete"
    assert body["meta"]["provenance"]["derivationVersion"] == "sg-compatibility-v1"
    assert res.headers["cache-control"] == "no-store"


def test_bootstrap_other_country_and_empty(client: TestClient, db) -> None:  # type: ignore[no-untyped-def]
    _seed_scope(db)
    _seed_insights(db)
    th = client.get("/api/v1/betty/dashboard/bootstrap", params={"country": "th"}).json()
    assert th["data"]["scope"]["defaultCountry"] == "TH"
    assert [i["headline"] for i in th["data"]["insights"]][0] == "Thai card"
    assert "provenance" not in th["meta"]
    empty = client.get("/api/v1/betty/dashboard/bootstrap", params={"country": "ID"}).json()
    assert empty["data"]["scope"]["countries"] == []
    assert empty["meta"]["readiness"]["moduleState"] == "pending"


def test_bootstrap_rejects_unknown_country(client: TestClient) -> None:
    res = client.get("/api/v1/betty/dashboard/bootstrap", params={"country": "ZZ"})
    assert res.status_code == 400
    assert res.json() == {"error": "Invalid country filter: ZZ"}


def test_bootstrap_sector_scope_queries_people(client: TestClient, db) -> None:  # type: ignore[no-untyped-def]
    # No people rows: the sector path must run (views exist) and answer an empty scope.
    res = client.get("/api/v1/betty/dashboard/bootstrap", params={"sector": "hps"})
    assert res.status_code == 200
    assert res.json()["data"]["scope"]["countries"] == []


def test_profile_default_save_reset_roundtrip(client: TestClient) -> None:
    url = "/api/v1/betty/dashboard/profiles"
    got = client.get(url, params={"moduleId": "m1"}).json()
    assert got["storageStatus"] == "default"
    assert got["profile"]["actorIdentifier"] == str(USER.id)
    assert got["profile"]["profileName"] == "Executive profile"
    assert len(got["chartDefinitions"]) == 10
    assert "warning" not in got

    profile = got["profile"]
    profile["layoutItems"][0].update({"x": 0, "y": 40, "w": 6, "h": 5, "visible": False})
    saved = client.put(url, json={"profile": profile})
    assert saved.status_code == 200 and saved.json()["storageStatus"] == "saved"

    again = client.get(url, params={"moduleId": "m1"}).json()
    assert again["storageStatus"] == "saved"
    first = again["profile"]["layoutItems"][0]
    assert (first["y"], first["w"], first["visible"]) == (40, 6, False)

    # Another user does not see it.
    CURRENT["user"] = OTHER
    assert client.get(url, params={"moduleId": "m1"}).json()["storageStatus"] == "default"
    CURRENT["user"] = USER

    reset = client.post(url, json={"action": "reset-tab", "moduleId": "m1"}).json()
    assert reset["storageStatus"] == "default"
    assert client.get(url, params={"moduleId": "m1"}).json()["storageStatus"] == "default"


def test_profile_put_ignores_client_actor_and_upserts(client: TestClient, db) -> None:  # type: ignore[no-untyped-def]
    url = "/api/v1/betty/dashboard/profiles"
    profile = build_default_profile("someone-else", "m2")
    for _ in range(2):
        assert client.put(url, json={"profile": profile}).status_code == 200
    with db.begin() as conn:
        rows = conn.execute(text("select actor_identifier from betty_workforce.dashboard_profiles")).all()
    assert [r[0] for r in rows] == [str(USER.id)]


def test_profile_duplicate_default_and_errors(client: TestClient) -> None:
    url = "/api/v1/betty/dashboard/profiles"
    dup = client.post(url, json={"action": "duplicate-default", "moduleId": "m3", "profileName": " Mine "})
    assert dup.status_code == 200
    assert dup.json()["profile"]["profileName"] == "Mine"
    assert dup.json()["storageStatus"] == "saved"

    assert client.get(url).status_code == 400
    assert client.get(url, params={"moduleId": "m10"}).json() == {"error": "Dashboard module is not valid."}
    assert client.post(url, json={"action": "nope", "moduleId": "m1"}).status_code == 400
    assert client.put(url, json="junk").status_code == 400
    bad = build_default_profile("x", "m1")
    bad["layoutItems"][0]["w"] = 13
    res = client.put(url, json={"profile": bad})
    assert res.status_code == 400
    assert "w must be between 1 and 12" in res.json()["error"]
