"""BEE ingress refuses disabled, foreign and unprivileged requests without source disclosure."""

from collections.abc import AsyncIterator, Iterator
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import StatementError

from app.api import deps
from app.api.exception_handlers import register_exception_handlers
from app.api.public_api import is_public_route
from app.api.routes.v1 import bee_runtime as routes
from app.core.exceptions import AppException
from app.core.permissions import AuthContext, OrgRoleName, Perm
from app.db.session import get_db_session
from app.services import bee_runtime

pytestmark = pytest.mark.anyio

ORG_ID = UUID("00000000-0000-0000-0000-000000000245")
STAGE_REF = UUID("00000000-0000-0000-0000-000000000246")
URL = "/api/v1/bee/payloads"
PRIVATE_VALUE = "synthetic-private-row-and-token-value"


def _auth(
    *,
    user_id: UUID | None = UUID("00000000-0000-0000-0000-000000000247"),
    organization_id: UUID = ORG_ID,
    role: str = OrgRoleName.OWNER,
    api_key_id: UUID | None = None,
    key_scopes: frozenset[Perm] | None = None,
) -> AuthContext:
    return AuthContext(
        user_id=user_id,
        organization_id=organization_id,
        role=role,
        api_key_id=api_key_id,
        key_scopes=key_scopes,
    )


def _payload() -> dict[str, object]:
    return {
        "catalog": {"synthetic_marker": PRIVATE_VALUE},
        "pages": {"signals|SG": [{"data": [{"synthetic_marker": PRIVATE_VALUE}]}]},
    }


@pytest.fixture(autouse=True)
def _opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
    monkeypatch.setenv("BETTY_BEE_ORGANIZATION_ID", str(ORG_ID))


@pytest.fixture
def db() -> MagicMock:
    return MagicMock()


@pytest.fixture
def org_lookup() -> Iterator[AsyncMock]:
    with patch(
        "app.services.bee_runtime.organization_repo.get_by_id",
        new=AsyncMock(return_value=SimpleNamespace(id=ORG_ID, is_personal=False)),
    ) as mocked:
        yield mocked


@pytest.fixture
def stage_create() -> Iterator[AsyncMock]:
    with patch(
        "app.repositories.bee_stage.create",
        new=AsyncMock(return_value=SimpleNamespace(id=STAGE_REF)),
    ) as mocked:
        yield mocked


def _app(db: MagicMock, auth: AuthContext | None) -> FastAPI:
    app = FastAPI()
    app.include_router(routes.router, prefix="/api/v1/bee")
    register_exception_handlers(app)

    async def session() -> AsyncIterator[MagicMock]:
        yield db

    app.dependency_overrides[get_db_session] = session
    if auth is not None:
        app.dependency_overrides[deps.get_auth_context] = lambda: auth
    return app


async def test_stages_under_auth_org_and_returns_only_execution_metadata(
    db: MagicMock,
    org_lookup: AsyncMock,
    stage_create: AsyncMock,
    caplog: pytest.LogCaptureFixture,
) -> None:
    auth = _auth()
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, auth)), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 201
    body = response.json()
    assert set(body) == {"payload_ref", "checked_at", "expires_at", "run_id"}
    assert body["payload_ref"] == str(STAGE_REF)
    assert UUID(body["run_id"])
    assert PRIVATE_VALUE not in response.text + caplog.text
    written = stage_create.call_args.kwargs
    assert written["organization_id"] == ORG_ID
    assert written["revision"] == "input"
    assert written["table_name"] == "input_payload"
    assert written["rows"] == [_payload()]
    checked = datetime.fromisoformat(body["checked_at"])
    expires = datetime.fromisoformat(body["expires_at"])
    assert checked.utcoffset() == timedelta(0)
    assert expires - checked == timedelta(hours=1)
    assert written["expires_at"] == expires
    org_lookup.assert_awaited_once_with(db, ORG_ID)
    db.commit.assert_not_called()


async def test_submitted_org_and_role_cannot_replace_authenticated_authority(
    db: MagicMock, org_lookup: AsyncMock, stage_create: AsyncMock
) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, _auth())), base_url="http://test"
    ) as client:
        response = await client.post(
            URL,
            json={"payload": _payload(), "organization_id": str(uuid4()), "role": "owner"},
        )
    assert response.status_code == 201
    assert stage_create.call_args.kwargs["organization_id"] == ORG_ID


@pytest.mark.parametrize("flag", [None, "0", "true", "", " 1"])
async def test_disabled_ingress_stores_nothing(
    flag: str | None,
    monkeypatch: pytest.MonkeyPatch,
    db: MagicMock,
    org_lookup: AsyncMock,
    stage_create: AsyncMock,
) -> None:
    if flag is None:
        monkeypatch.delenv("BETTY_BEE_WORKFLOWS_ENABLED")
    else:
        monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", flag)
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, _auth())), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "BEE_RUNTIME_UNAVAILABLE"
    org_lookup.assert_not_awaited()
    stage_create.assert_not_awaited()


@pytest.mark.parametrize("pin", [None, "", PRIVATE_VALUE])
async def test_missing_or_invalid_org_pin_is_closed(
    pin: str | None,
    monkeypatch: pytest.MonkeyPatch,
    db: MagicMock,
    stage_create: AsyncMock,
    caplog: pytest.LogCaptureFixture,
) -> None:
    if pin is None:
        monkeypatch.delenv("BETTY_BEE_ORGANIZATION_ID")
    else:
        monkeypatch.setenv("BETTY_BEE_ORGANIZATION_ID", pin)
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, _auth())), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 404
    assert PRIVATE_VALUE not in response.text + caplog.text
    stage_create.assert_not_awaited()


async def test_other_org_is_rejected_before_lookup_or_staging(
    db: MagicMock, org_lookup: AsyncMock, stage_create: AsyncMock
) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, _auth(organization_id=uuid4()))),
        base_url="http://test",
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 404
    org_lookup.assert_not_awaited()
    stage_create.assert_not_awaited()


@pytest.mark.parametrize("personal", [True, None])
async def test_personal_or_missing_organization_cannot_stage(
    personal: bool | None, db: MagicMock, org_lookup: AsyncMock, stage_create: AsyncMock
) -> None:
    org_lookup.return_value = None if personal is None else SimpleNamespace(is_personal=True)
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, _auth())), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 404
    stage_create.assert_not_awaited()


@pytest.mark.security
@pytest.mark.parametrize(
    "auth",
    [
        _auth(role=OrgRoleName.VIEWER),
        _auth(user_id=None),
        _auth(api_key_id=uuid4(), key_scopes=frozenset({Perm.TABLES_VIEW})),
    ],
)
async def test_effective_permissions_refuse_viewer_anonymous_and_read_only_key(
    auth: AuthContext, db: MagicMock, org_lookup: AsyncMock, stage_create: AsyncMock
) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, auth)), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 403
    org_lookup.assert_not_awaited()
    stage_create.assert_not_awaited()
    with pytest.raises(AppException) as refusal:
        await bee_runtime.stage_payload(db, auth, _payload())
    assert refusal.value.status_code == 403
    stage_create.assert_not_awaited()


async def test_scoped_write_key_can_stage(
    db: MagicMock, org_lookup: AsyncMock, stage_create: AsyncMock
) -> None:
    auth = _auth(api_key_id=uuid4(), key_scopes=frozenset({Perm.TABLES_EDIT}))
    result = await bee_runtime.stage_payload(db, auth, _payload())
    assert result.payload_ref == STAGE_REF
    assert stage_create.call_args.kwargs["organization_id"] == ORG_ID


async def test_missing_authentication_is_refused(db: MagicMock, stage_create: AsyncMock) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, None)), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 401
    stage_create.assert_not_awaited()


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"catalog": []},
        {"catalog": {}, "pages": []},
        {"catalog": {}, "pages": {PRIVATE_VALUE: [PRIVATE_VALUE]}},
        {"catalog": {}, PRIVATE_VALUE: PRIVATE_VALUE},
    ],
)
async def test_malformed_nested_input_never_echoes_source_keys_or_values(
    payload: dict[str, object],
    db: MagicMock,
    org_lookup: AsyncMock,
    stage_create: AsyncMock,
    caplog: pytest.LogCaptureFixture,
) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, _auth())), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": payload})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "BEE_PAYLOAD_MALFORMED"
    assert PRIVATE_VALUE not in response.text + caplog.text
    stage_create.assert_not_awaited()


async def test_oversized_payload_is_refused_before_storage(
    monkeypatch: pytest.MonkeyPatch, db: MagicMock, org_lookup: AsyncMock, stage_create: AsyncMock
) -> None:
    monkeypatch.setattr(bee_runtime, "MAX_PAYLOAD_BYTES", 10)
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, _auth())), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 413
    assert PRIVATE_VALUE not in response.text
    stage_create.assert_not_awaited()


async def test_database_failure_does_not_expose_payload_or_statement(
    db: MagicMock,
    org_lookup: AsyncMock,
    stage_create: AsyncMock,
    caplog: pytest.LogCaptureFixture,
) -> None:
    stage_create.side_effect = StatementError(
        PRIVATE_VALUE, PRIVATE_VALUE, {}, ValueError(PRIVATE_VALUE)
    )
    async with AsyncClient(
        transport=ASGITransport(app=_app(db, _auth())), base_url="http://test"
    ) as client:
        response = await client.post(URL, json={"payload": _payload()})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "BEE_STAGE_UNAVAILABLE"
    assert PRIVATE_VALUE not in response.text + caplog.text


@pytest.mark.security
def test_staging_is_a_public_key_route_with_a_collection_permission_gate() -> None:
    route = next(route for route in routes.router.routes if route.path == "/payloads")
    assert is_public_route(route)
    assert any(dep.dependency.__name__ == "dependency" for dep in route.dependencies)
