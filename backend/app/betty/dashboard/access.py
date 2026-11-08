"""Dashboard access control, ported from betty-next's `withDashboardAuth` (lib/betty/auth.ts).

Same decision order as `authorizeDashboardAccess`: role, feature, country, industry. Same
matching rules as `scopeAllowed` and `featureAllowed`. Differences, on purpose:

- Entitlements live in `betty_workforce.dashboard_entitlements`, keyed by BettyOS user id,
  because BettyOS has no per-user country/industry scopes. A user with no row is refused;
  the one exception is a BettyOS app admin (`is_app_admin`), who gets admin with every scope,
  like betty-next's admin role.
- No environment scope (betty-next's `environmentAllowed`): BettyOS has no such setting.
- Audit events: every denial and every profile write is recorded. Allowed reads are not
  (betty-next throttles those to one per session and feature).
"""

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import AsyncSession

ENTITLEMENTS_SQL = Path(__file__).with_name("entitlements_schema.sql")
WILDCARD = ["*"]


@dataclass(frozen=True)
class Access:
    actor: str
    role: str
    country_scopes: list[str] = field(default_factory=list)
    industry_scopes: list[str] = field(default_factory=list)
    feature_scopes: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Denied:
    status: int
    message: str


def role_satisfies(actual: str, required: str) -> bool:
    return actual == "admin" or required == "viewer"


def scope_allowed(requested: str | None, allowed: list[str]) -> bool:
    if not requested:
        return True
    wanted = requested.strip().lower()
    return any(s.strip().lower() in ("*", "all", wanted) for s in allowed)


def feature_allowed(feature: str, allowed: list[str]) -> bool:
    requested = feature.lower()
    for grant in allowed:
        g = grant.lower()
        if (
            g == "*"
            or g == requested
            or (g == "dashboard" and requested.startswith("dashboard-"))
            or (g.endswith("*") and requested.startswith(g[:-1]))
        ):
            return True
    return False


def authorize(
    access: Access,
    feature: str,
    role: str = "viewer",
    country: str | None = None,
    industry: str | None = None,
) -> Denied | None:
    if not role_satisfies(access.role, role):
        return Denied(403, "Admin dashboard access is required")
    if not feature_allowed(feature, access.feature_scopes):
        return Denied(403, "Dashboard entitlement does not include this feature")
    if not scope_allowed(country, access.country_scopes):
        return Denied(403, "Dashboard entitlement does not include the requested country")
    if not scope_allowed(industry, access.industry_scopes):
        return Denied(403, "Dashboard entitlement does not include the requested industry")
    return None


async def load_access(session: AsyncSession, user: Any) -> Access | None:
    actor = str(user.id)
    row = (
        await session.execute(
            text(
                "select role_code, country_scopes, industry_scopes, feature_scopes "
                "from betty_workforce.dashboard_entitlements where user_id = :u"
            ),
            {"u": actor},
        )
    ).mappings().first()
    if row is not None:
        return Access(
            actor,
            row["role_code"],
            list(row["country_scopes"]),
            list(row["industry_scopes"]),
            list(row["feature_scopes"]),
        )
    if getattr(user, "is_app_admin", False):
        return Access(actor, "admin", WILDCARD, WILDCARD, WILDCARD)
    return None


async def write_audit(
    session: AsyncSession,
    actor: str,
    action: str,
    decision: str,
    role: str | None = None,
    country: str | None = None,
    industry: str | None = None,
    feature: str | None = None,
    reason: str | None = None,
) -> None:
    await session.execute(
        text(
            "insert into betty_workforce.rbac_audit_events (actor_identifier, role_code, "
            "action_name, requested_country_scope, requested_industry_scope, "
            "requested_feature_scope, decision, denial_reason) values "
            "(:actor, :role, :action, :country, :industry, :feature, :decision, :reason)"
        ),
        {
            "actor": actor,
            "role": role,
            "action": action,
            "country": country,
            "industry": industry,
            "feature": feature,
            "decision": decision,
            "reason": reason,
        },
    )
    # Persist now: a refusal returns a normal response, and the audit row must survive it.
    await session.commit()


async def check_access(
    session: AsyncSession,
    user: Any,
    feature: str,
    role: str = "viewer",
    country: str | None = None,
    industry: str | None = None,
) -> tuple[Access | None, Denied | None]:
    """Resolve the user's entitlement and apply it; a refusal is audited before it returns."""
    access = await load_access(session, user)
    if access is None:
        denied: Denied | None = Denied(403, "Dashboard access is not granted for this user")
    else:
        denied = authorize(access, feature, role, country, industry)
    if denied is not None:
        await write_audit(
            session,
            str(user.id),
            "auth.dashboard_entitlement_read",
            "deny",
            role=access.role if access else None,
            country=country,
            industry=industry,
            feature=feature,
            reason=denied.message,
        )
        return None, denied
    return access, None


def apply_entitlements_schema(connection: Connection) -> None:
    cursor = connection.connection.cursor()
    try:
        cursor.execute(ENTITLEMENTS_SQL.read_text())
    finally:
        cursor.close()


def drop_entitlements_schema(connection: Connection) -> None:
    connection.execute(text("DROP TABLE IF EXISTS betty_workforce.rbac_audit_events"))
    connection.execute(text("DROP TABLE IF EXISTS betty_workforce.dashboard_entitlements"))
