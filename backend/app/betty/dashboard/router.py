"""Executive dashboard endpoints, mounted at `/api/v1/betty/dashboard`.

JSON shapes match betty-next's `/api/dashboard/bootstrap` and `/api/dashboard/profiles`.
Access is a signed-in member of the active organization who also holds a dashboard
entitlement (role, feature, country, sector) from `access.py`, ported from betty-next's
`withDashboardAuth`. Refusals are audited and answer 403.

`build_router` takes the auth/session dependency aliases as arguments so tests can supply
fakes. The real mount (`app/api/routes/v1/betty_dashboard.py`) passes `CurrentUser`,
`ActiveOrg` and `DBSession`; the session must come from `DBSession` (see
tests/api/test_db_session_scope.py).
"""

from typing import Any

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.betty.dashboard import profiles as prof
from app.betty.dashboard import profiles_repo as repo
from app.betty.dashboard.access import check_access, write_audit
from app.betty.dashboard.bootstrap import fetch_bootstrap
from app.betty.dashboard.scope import (
    normalize_country_filter,
    normalize_sector_scope,
    resolve_sector_scope,
    sector_entitlement_key,
)

_NO_STORE = {"Cache-Control": "no-store"}


def _json(body: Any, status: int = 200) -> JSONResponse:
    return JSONResponse(body, status_code=status, headers=_NO_STORE)


def _error(message: str, status: int, **extra: Any) -> JSONResponse:
    return _json({"error": message, **extra}, status)


def _profile_response(
    profile: dict[str, Any], storage_status: str, warning: str | None = None
) -> JSONResponse:
    body: dict[str, Any] = {
        "profile": profile,
        "storageStatus": storage_status,
        "chartDefinitions": prof.definitions_for_module(profile["moduleId"]),
    }
    if storage_status == "default-only":
        body["warning"] = warning or "Saved dashboard profiles are currently unavailable."
    return _json(body)


def _module_id(value: Any) -> str | None:
    return value if isinstance(value, str) and value in prof.MODULE_IDS else None


def _profile_name(value: Any) -> str:
    return value.strip() if isinstance(value, str) and value.strip() else prof.DEFAULT_PROFILE_NAME


async def _audit_write(db: Any, access: Any, action: str) -> None:
    await write_audit(
        db, access.actor, action, "allow", role=access.role, feature="dashboard-profile"
    )


def _denied(denied: Any) -> JSONResponse:
    return _error(denied.message, denied.status)


async def _json_body(request: Request) -> Any:
    try:
        return await request.json()
    except ValueError:
        return None


def build_router(user_dep: Any, org_dep: Any, db_dep: Any) -> APIRouter:
    router = APIRouter()

    @router.get("/bootstrap")
    async def get_bootstrap(
        user: user_dep,
        org: org_dep,
        db: db_dep,
        country: str | None = Query(None),
        sector: str | None = Query(None),
    ) -> Any:
        try:
            country_code = normalize_country_filter(country)
        except ValueError as exc:
            return _error(str(exc), 400)
        requested = normalize_sector_scope(sector)
        access, denied = await check_access(
            db,
            user,
            "dashboard-bootstrap",
            country=country_code,
            industry=None if requested == "all" else sector_entitlement_key(requested),
        )
        if denied:
            return _denied(denied)
        try:
            selected = resolve_sector_scope(requested, access.industry_scopes)
        except ValueError as exc:
            return _error(str(exc), 403)
        return _json(await fetch_bootstrap(db, country_code, selected))

    @router.get("/profiles")
    async def get_profile(
        user: user_dep,
        org: org_dep,
        db: db_dep,
        moduleId: str | None = Query(None),
        profileName: str | None = Query(None),
    ) -> Any:
        _, denied = await check_access(db, user, "dashboard-profile")
        if denied:
            return _denied(denied)
        module_id = _module_id(moduleId)
        if module_id is None:
            return _error("Dashboard module is not valid.", 400)
        name = _profile_name(profileName)
        actor = str(user.id)
        default = prof.build_default_profile(actor, module_id, name)
        try:
            stored = await repo.read_profile(db, actor, name, module_id)
            if stored is None:
                return _profile_response(default, "default")
            return _profile_response(prof.merge_profile_with_registry(stored), "saved")
        except (SQLAlchemyError, ValueError) as exc:
            return _profile_response(default, "default-only", str(exc))

    @router.put("/profiles")
    async def put_profile(request: Request, user: user_dep, org: org_dep, db: db_dep) -> Any:
        access, denied = await check_access(db, user, "dashboard-profile")
        if denied:
            return _denied(denied)
        payload = await _json_body(request)
        candidate = payload.get("profile") if isinstance(payload, dict) else None
        if not isinstance(candidate, dict):
            return _error("Dashboard profile payload is not valid.", 400)
        try:
            profile = prof.sanitize_profile(
                {
                    **candidate,
                    "actorIdentifier": str(user.id),
                    "profileName": candidate.get("profileName") or prof.DEFAULT_PROFILE_NAME,
                }
            )
        except ValueError as exc:
            return _error(str(exc), 400)
        try:
            await repo.save_profile(db, profile)
        except SQLAlchemyError as exc:
            return _error("Dashboard profile could not be saved.", 503, detail=str(exc))
        await _audit_write(db, access, "dashboard.profile_save")
        return _profile_response(profile, "saved")

    @router.post("/profiles")
    async def post_profile_action(request: Request, user: user_dep, org: org_dep, db: db_dep) -> Any:
        access, denied = await check_access(db, user, "dashboard-profile")
        if denied:
            return _denied(denied)
        payload = await _json_body(request)
        body = payload if isinstance(payload, dict) else {}
        action = body.get("action")
        module_id = _module_id(body.get("moduleId"))
        if module_id is None:
            return _error("Dashboard module is not valid.", 400)
        name = _profile_name(body.get("profileName"))
        actor = str(user.id)
        default = prof.build_default_profile(actor, module_id, name)
        try:
            if action == "reset-tab":
                await repo.delete_profile(db, actor, name, module_id)
                await _audit_write(db, access, "dashboard.profile_reset")
                return _profile_response(default, "default")
            if action == "duplicate-default":
                await repo.save_profile(db, default)
                await _audit_write(db, access, "dashboard.profile_duplicate")
                return _profile_response(default, "saved")
        except SQLAlchemyError as exc:
            return _error("Dashboard profile could not be saved.", 503, detail=str(exc))
        return _error("Dashboard profile action is not supported.", 400)

    return router
