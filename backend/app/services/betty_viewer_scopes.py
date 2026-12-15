"""Betty's per-viewer entitlement storage and the fail-closed row predicate."""

import logging
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import ColumnElement, and_, false, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import record_audit
from app.core.config import settings
from app.core.exceptions import AuthorizationError, BadRequestError, NotFoundError
from app.core.field_errors import refused_field
from app.core.permissions import AuthContext, OrgRoleName, Perm
from app.db.models.betty_viewer_scope import BettyViewerScope
from app.db.models.virtual_table import VirtualTable, VirtualTableRecord
from app.repositories import betty_viewer_scope_repo, member_repo
from app.repositories import virtual_table as virtual_table_repo
from app.repositories.virtual_table import SortClause
from app.services.access import TABLE, resolve_access
from app.schemas.betty_viewer_scope import BettyDetailGroup, BettyViewerScopeUpdate, DetailScalar
from app.schemas.virtual_table import ColumnDef

logger = logging.getLogger(__name__)

_BETTY_PREFIX = "Betty · "
_WILDCARDS = frozenset({"*", "all"})
_COUNTRY_LABELS = ("country_code", "country_scope", "country_key", "country")
_INDUSTRY_LABELS = ("industry_code", "industry_scope", "industry", "sector_code", "sector")
_ROLE_FAMILY_LABELS = ("role_family_code", "role_family_scope", "role_family")
# The workforce rollup carries both `country_code` and a display `country`; its binding keys on the code.
_COUNTRY_LABEL_OVERRIDES: dict[str, tuple[str, ...]] = {
    "Betty · dashboard_workforce_scope_rollup": ("country_code",),
}


def _country_labels(table_name: str) -> tuple[str, ...]:
    return _COUNTRY_LABEL_OVERRIDES.get(table_name, _COUNTRY_LABELS)


@dataclass(frozen=True)
class _DetailView:
    """A flat projection a viewer may read in detail, once it is bound and enforced."""

    table_name: str
    fields: frozenset[str]


# Feature codes are casefolded, like every stored scope value. M18 is absent on purpose:
# its field list is unverified, so no selection of it is accepted.
_DETAIL_VIEWS: dict[str, _DetailView] = {
    "m12": _DetailView("Betty · detail_deals", frozenset({"deal", "sponsor", "team"})),
    "m13": _DetailView(
        "Betty · detail_account_skills", frozenset({"account", "skill", "cluster"})
    ),
    "m16": _DetailView(
        "Betty · detail_watchlist",
        frozenset({"role_id", "country_code", "priority", "aging_days"}),
    ),
}


def is_betty_table_name(name: str) -> bool:
    """Whether a table is in Betty's protected naming namespace."""
    return name.startswith(_BETTY_PREFIX)


def is_scoped_betty_name(name: str) -> bool:
    """Whether the default-off Betty row-scope gate applies to this table name."""
    return settings.BETTY_VIEWER_SCOPES_ENFORCED and is_betty_table_name(name)


def is_scoped_betty_table(table: VirtualTable) -> bool:
    """Whether the default-off Betty row-scope gate applies to this table."""
    return is_scoped_betty_name(table.name)


def _is_identified_viewer(ctx: AuthContext) -> bool:
    """Publisher fallbacks are owners, not the people viewing their public apps."""
    return ctx.user_id is not None and not ctx.subject_is_publisher_fallback


def require_scope_viewer(ctx: AuthContext) -> None:
    """Do not expose a member's grant to a public visitor using publisher context."""
    if not _is_identified_viewer(ctx):
        raise AuthorizationError(message="A signed-in organization member is required")


def require_scope_admin(ctx: AuthContext) -> None:
    """Only an organization owner or admin may assign Betty entitlements."""
    if (
        not _is_identified_viewer(ctx)
        or ctx.role not in {OrgRoleName.OWNER.value, OrgRoleName.ADMIN.value}
        or not ctx.has(Perm.ROLES_MANAGE)
    ):
        raise AuthorizationError(
            message="Only organization owners and admins may manage Betty scopes"
        )


def _scope_values(raw: object) -> list[str] | None:
    if not isinstance(raw, list) or any(
        not isinstance(item, str) or not item.strip() for item in raw
    ):
        return None
    return [item.strip().casefold() for item in raw]


def _scope_list_is_usable(raw: object) -> bool:
    values = _scope_values(raw)
    return values is not None and not (
        len(values) > 1 and any(value in _WILDCARDS for value in values)
    )


def _is_unrestricted(values: list[str]) -> bool:
    return bool(values) and any(item in _WILDCARDS for item in values)


def _scope_matches(value: object, scopes: list[str]) -> bool:
    if _is_unrestricted(scopes):
        return True
    return isinstance(value, str) and value.strip().casefold() in scopes


def _normalized_label(value: str) -> str:
    """Match schema labels across spaces, underscores and punctuation."""
    return "".join(character for character in value.casefold() if character.isalnum())


def _columns_by_label(columns: list[ColumnDef]) -> dict[str, list[ColumnDef]]:
    by_label: dict[str, list[ColumnDef]] = {}
    for column in columns:
        if not column.archived:
            by_label.setdefault(_normalized_label(column.label), []).append(column)
    return by_label


def _chosen_column(
    labels: tuple[str, ...], by_label: dict[str, list[ColumnDef]]
) -> ColumnDef | None:
    """The one column the labels name across all aliases; none, or two or more, denies."""
    matches = {
        column.id: column
        for label in labels
        for column in by_label.get(_normalized_label(label), [])
    }
    if len(matches) != 1:
        return None
    return next(iter(matches.values()))


def _scope_cell_values(column: ColumnDef, scopes: list[str]) -> list[str] | None:
    """Translate entitlement labels to the cell representation used by this table."""
    if column.type in {"text", "long_text"}:
        return scopes
    if column.type == "single_select":
        return [
            str(option.id)
            for option in column.options
            if option.label.strip().casefold() in scopes
        ]
    return None


def _detail_features_usable(grant: BettyViewerScope) -> bool:
    """Selected views must be registered, and only the scoped_detail policy may hold them."""
    features = _scope_values(grant.feature_scopes)
    if features is None or any(feature not in _DETAIL_VIEWS for feature in features):
        return False
    return bool(features) == (grant.field_redaction_policy == "scoped_detail")


def _grant_is_usable(grant: BettyViewerScope) -> bool:
    """Malformed stored entitlements deny, rather than accidentally widening access."""
    return (
        grant.role_code in {"viewer", "admin"}
        and grant.field_redaction_policy
        in {"admin", "aggregate_only", "default_deny", "scoped_detail"}
        and grant.export_policy in {"enabled", "disabled"}
        and _detail_features_usable(grant)
        and all(
            _scope_list_is_usable(values)
            for values in (
                grant.country_scopes,
                grant.industry_scopes,
                grant.role_family_scopes,
                grant.feature_scopes,
                grant.environment_scopes,
            )
        )
    )


async def _grant_for(
    db: AsyncSession, *, organization_id: UUID, user_id: UUID | None
) -> BettyViewerScope | None:
    if user_id is None:
        return None
    return await betty_viewer_scope_repo.get(db, organization_id=organization_id, user_id=user_id)


async def _policy_allows_table(
    db: AsyncSession, grant: BettyViewerScope, table: VirtualTable
) -> bool:
    if grant.role_code == "admin":
        membership = await member_repo.get(
            db,
            organization_id=grant.organization_id,
            user_id=grant.user_id,
        )
        if membership is None or membership.role not in {
            OrgRoleName.OWNER.value,
            OrgRoleName.ADMIN.value,
        }:
            return False
    if grant.field_redaction_policy == "default_deny":
        return False
    if grant.field_redaction_policy == "scoped_detail":
        # Detail reads need field projection, the five-record floor and a trusted binding.
        # No read path enforces those yet, so this policy denies until they do.
        return False
    if grant.field_redaction_policy == "aggregate_only":
        source_name = table.name.removeprefix(_BETTY_PREFIX)
        return source_name.startswith("agg_") or (
            source_name.startswith("dashboard_")
            and source_name.endswith("_rollup")
            and source_name != "dashboard_profiles"
        )
    return grant.field_redaction_policy == "admin" and grant.role_code == "admin"


async def export_allowed(
    db: AsyncSession,
    ctx: AuthContext,
    table: VirtualTable,
    *,
    scope_ctx: AuthContext | None = None,
    require_scope_ctx: bool = False,
) -> bool | None:
    """Whether Betty's explicit grant permits exporting this table.

    `None` means Betty scoping is disabled or the table is outside its scope.
    """
    if not is_scoped_betty_table(table):
        return None
    if require_scope_ctx and scope_ctx is None:
        return False
    viewer = scope_ctx or ctx
    if (
        not _is_identified_viewer(viewer)
        or viewer.organization_id != table.organization_id
    ):
        return False
    grant = await _grant_for(
        db, organization_id=table.organization_id, user_id=viewer.user_id
    )
    if (
        grant is None
        or not _grant_is_usable(grant)
        or not await _policy_allows_table(db, grant, table)
        or grant.export_policy != "enabled"
    ):
        return False
    environment_scopes = _scope_values(grant.environment_scopes)
    return environment_scopes is not None and _scope_matches(
        settings.ENVIRONMENT, environment_scopes
    )


async def scope_expression(
    db: AsyncSession,
    ctx: AuthContext,
    table: VirtualTable,
    columns: list[ColumnDef],
    *,
    scope_ctx: AuthContext | None = None,
    require_scope_ctx: bool = False,
) -> ColumnElement[bool] | None:
    """The SQL row filter, or `None` for an unscoped table or the disabled flag.

    `scope_ctx` lets artifact-bound reads retain their owner-based table grant while
    applying the Betty restriction to the actual viewer. An absent viewer fails closed.
    """
    if not is_scoped_betty_table(table):
        return None
    if require_scope_ctx and scope_ctx is None:
        return false()
    viewer = scope_ctx or ctx
    if (
        not _is_identified_viewer(viewer)
        or viewer.organization_id != table.organization_id
    ):
        return false()
    grant = await _grant_for(
        db, organization_id=table.organization_id, user_id=viewer.user_id
    )
    if (
        grant is None
        or not _grant_is_usable(grant)
        or not await _policy_allows_table(db, grant, table)
    ):
        return false()
    environment_scopes = _scope_values(grant.environment_scopes)
    if environment_scopes is None or not _scope_matches(settings.ENVIRONMENT, environment_scopes):
        return false()

    dimensions = (
        ("country", _scope_values(grant.country_scopes), _country_labels(table.name)),
        ("industry", _scope_values(grant.industry_scopes), _INDUSTRY_LABELS),
        ("role family", _scope_values(grant.role_family_scopes), _ROLE_FAMILY_LABELS),
    )
    if any(values is None for _, values, _ in dimensions):
        return false()
    restricted = [
        (name, values, labels)
        for name, values, labels in dimensions
        if values is not None and not _is_unrestricted(values)
    ]
    by_label = _columns_by_label(columns)
    predicates: list[ColumnElement[bool]] = []
    for name, values, labels in restricted:
        column = _chosen_column(labels, by_label)
        if values is None or not values or column is None:
            logger.warning("Betty scoped table lacks a usable %s column; denying rows", name)
            return false()
        cell_values = _scope_cell_values(column, values)
        if not cell_values:
            logger.warning("Betty scoped table has no matching %s option; denying rows", name)
            return false()
        cell = VirtualTableRecord.values[str(column.id)].astext
        if column.type == "single_select":
            predicates.append(cell.in_(cell_values))
        else:
            predicates.append(func.lower(func.trim(cell)).in_(cell_values))
    return and_(*predicates) if predicates else None


def _record_matches_grant(
    grant: BettyViewerScope,
    columns: list[ColumnDef],
    values: Mapping[str, object],
    country_labels: tuple[str, ...],
) -> bool:
    """Whether one record sits inside the grant's country, industry and role-family limits."""
    dimensions = (
        ("country", _scope_values(grant.country_scopes), country_labels),
        ("industry", _scope_values(grant.industry_scopes), _INDUSTRY_LABELS),
        ("role family", _scope_values(grant.role_family_scopes), _ROLE_FAMILY_LABELS),
    )
    if any(items is None for _, items, _ in dimensions):
        return False
    restricted = [
        (name, items, labels)
        for name, items, labels in dimensions
        if items is not None and not _is_unrestricted(items)
    ]
    by_label = _columns_by_label(columns)
    for name, items, labels in restricted:
        column = _chosen_column(labels, by_label)
        if items is None or not items or column is None:
            logger.warning("Betty scoped table lacks a usable %s column; denying row", name)
            return False
        cell_values = _scope_cell_values(column, items)
        cell = values.get(str(column.id))
        if not cell_values:
            logger.warning("Betty scoped table has no matching %s option; denying row", name)
            return False
        if column.type == "single_select":
            if not isinstance(cell, str) or cell not in cell_values:
                return False
        elif not _scope_matches(cell, cell_values):
            return False
    return True


_DETAIL_MIN_GROUP_SIZE = 5
_DETAIL_MAX_RECORDS = 5000
_DETAIL_PAGE = 500
_DETAIL_SCALAR_TYPES = frozenset(
    {
        "text",
        "long_text",
        "email",
        "url",
        "phone",
        "number",
        "integer",
        "rating",
        "boolean",
        "date",
        "datetime",
        "single_select",
    }
)


def _detail_table_id(feature: str) -> UUID | None:
    """The server-configured table for a view; unset means the view is unavailable."""
    return {
        "m12": settings.BETTY_DETAIL_M12_TABLE_ID,
        "m13": settings.BETTY_DETAIL_M13_TABLE_ID,
        "m16": settings.BETTY_DETAIL_M16_TABLE_ID,
    }.get(feature)


def _key_value(column: ColumnDef, values: Mapping[str, object]) -> str | None:
    """A key counts only when present: a choice must name one of its options, text must be non-blank."""
    cell = values.get(str(column.id))
    if column.type == "single_select":
        option_ids = {str(option.id) for option in column.options}
        return cell if isinstance(cell, str) and cell in option_ids else None
    if isinstance(cell, str) and cell.strip():
        return cell.strip().casefold()
    return None


def _detail_scalar(value: object) -> DetailScalar:
    """Nested values and rows never leave a detail view; only plain scalars do."""
    if value is None or isinstance(value, str | int | float | bool):
        return value
    return None


async def read_detail_view(
    db: AsyncSession, ctx: AuthContext, *, organization_id: UUID, feature: str
) -> list[BettyDetailGroup]:
    """One registered detail view for a bound viewer, grouped by country.

    Denied unless the server configures this organization and table for the view, the
    viewer's grant selects this exact view, and each group keeps at least five eligible
    records. Only the view's registered scalar fields are returned.
    """
    require_scope_viewer(ctx)
    key = feature.strip().casefold()
    view = _DETAIL_VIEWS.get(key)
    table_id = _detail_table_id(key)
    if (
        view is None
        or table_id is None
        or not settings.BETTY_VIEWER_SCOPES_ENFORCED
        or settings.BETTY_DETAIL_ORGANIZATION_ID != organization_id
        or ctx.organization_id != organization_id
    ):
        raise NotFoundError(message="Betty detail view not found")
    grant = await _grant_for(db, organization_id=organization_id, user_id=ctx.user_id)
    if (
        grant is None
        or not _grant_is_usable(grant)
        or grant.field_redaction_policy != "scoped_detail"
        or key not in (_scope_values(grant.feature_scopes) or [])
    ):
        raise NotFoundError(message="Betty detail view not found")
    table = await virtual_table_repo.get_table(db, table_id, organization_id=organization_id)
    if table is None or table.archived_at is not None or table.name != view.table_name:
        raise NotFoundError(message="Betty detail view not found")
    # A native row policy is not enforced on this path, so any policy denies rather than widens.
    if table.row_policy is not None:
        raise NotFoundError(message="Betty detail view not found")
    if not await resolve_access(db, ctx, table, Perm.TABLES_VIEW, resource_type=TABLE):
        raise NotFoundError(message="Betty detail view not found")
    membership = await member_repo.get(
        db, organization_id=organization_id, user_id=ctx.subject_id
    )
    if membership is None or (
        grant.role_code == "admin"
        and membership.role not in {OrgRoleName.OWNER.value, OrgRoleName.ADMIN.value}
    ):
        raise NotFoundError(message="Betty detail view not found")
    environment_scopes = _scope_values(grant.environment_scopes)
    if environment_scopes is None or not _scope_matches(settings.ENVIRONMENT, environment_scopes):
        raise NotFoundError(message="Betty detail view not found")
    version = await virtual_table_repo.get_schema_version(
        db, table_id=table.id, version=table.schema_version
    )
    columns = [ColumnDef.model_validate(column) for column in version.columns]
    by_label = _columns_by_label(columns)
    field_columns: dict[str, ColumnDef] = {}
    for field in sorted(view.fields):
        matches = by_label.get(_normalized_label(field), [])
        if len(matches) != 1 or matches[0].type not in _DETAIL_SCALAR_TYPES:
            logger.warning("Betty detail view %s lacks a usable %s column; denying", key, field)
            raise NotFoundError(message="Betty detail view not found")
        field_columns[field] = matches[0]
    key_columns = [
        _chosen_column(labels, by_label)
        for labels in (_country_labels(table.name), _INDUSTRY_LABELS, _ROLE_FAMILY_LABELS)
    ]
    if any(column is None for column in key_columns):
        raise NotFoundError(message="Betty detail view not found")
    country_column, sector_column, role_column = key_columns
    if country_column is None or sector_column is None or role_column is None:
        raise NotFoundError(message="Betty detail view not found")
    # Each (country, sector, role family) cell is floored on its own, before cells combine
    # by country. Records are deduplicated by ID before the cap counts them.
    cells: dict[tuple[str, str, str], list[dict[str, DetailScalar]]] = {}
    seen: set[UUID] = set()
    eligible = 0
    cursor: tuple[datetime, UUID] | None = None
    while True:
        batch = await virtual_table_repo.list_records(
            db,
            table_id=table.id,
            organization_id=organization_id,
            filters=[],
            sort=SortClause(direction="asc"),
            skip=0,
            limit=_DETAIL_PAGE,
            after_cursor=cursor,
        )
        for record in batch:
            if record.id in seen:
                continue
            seen.add(record.id)
            country = _key_value(country_column, record.values)
            sector = _key_value(sector_column, record.values)
            role = _key_value(role_column, record.values)
            if country is None or sector is None or role is None:
                continue
            if not _record_matches_grant(
                grant, columns, record.values, _country_labels(table.name)
            ):
                continue
            eligible += 1
            if eligible > _DETAIL_MAX_RECORDS:
                raise BadRequestError(message="Betty detail view has too many records to read")
            cells.setdefault((country, sector, role), []).append(
                {
                    field: _detail_scalar(record.values.get(str(column.id)))
                    for field, column in field_columns.items()
                }
            )
        if len(batch) < _DETAIL_PAGE:
            break
        last = batch[-1]
        cursor = (last.created_at, last.id)
    groups: dict[str, list[dict[str, DetailScalar]]] = {}
    for (country, _sector, _role), items in cells.items():
        if len(items) >= _DETAIL_MIN_GROUP_SIZE:
            groups.setdefault(country, []).extend(items)
    return [BettyDetailGroup(group=country, items=items) for country, items in sorted(groups.items())]


async def scope_row_allows(
    db: AsyncSession,
    ctx: AuthContext,
    table: VirtualTable,
    columns: list[ColumnDef],
    values: Mapping[str, object],
    *,
    scope_ctx: AuthContext | None = None,
) -> bool | None:
    """The Python equivalent for a single-row read or write."""
    if not is_scoped_betty_table(table):
        return None
    viewer = scope_ctx or ctx
    if (
        not _is_identified_viewer(viewer)
        or viewer.organization_id != table.organization_id
    ):
        return False
    grant = await _grant_for(
        db, organization_id=table.organization_id, user_id=viewer.user_id
    )
    if (
        grant is None
        or not _grant_is_usable(grant)
        or not await _policy_allows_table(db, grant, table)
    ):
        return False
    environment_scopes = _scope_values(grant.environment_scopes)
    if environment_scopes is None or not _scope_matches(settings.ENVIRONMENT, environment_scopes):
        return False

    return _record_matches_grant(grant, columns, values, _country_labels(table.name))


async def get_member_scope(
    db: AsyncSession, *, organization_id: UUID, user_id: UUID
) -> BettyViewerScope | None:
    return await _grant_for(db, organization_id=organization_id, user_id=user_id)


async def set_member_scope(
    db: AsyncSession,
    *,
    organization_id: UUID,
    ctx: AuthContext,
    target_user_id: UUID,
    data: BettyViewerScopeUpdate,
) -> BettyViewerScope:
    require_scope_admin(ctx)
    if ctx.organization_id != organization_id:
        raise NotFoundError(message="Organization member not found")
    actor_user_id = ctx.subject_id
    actor_membership = await member_repo.get(
        db,
        organization_id=organization_id,
        user_id=actor_user_id,
    )
    if actor_membership is None or actor_membership.role not in {
        OrgRoleName.OWNER.value,
        OrgRoleName.ADMIN.value,
    }:
        raise AuthorizationError(
            message="Only organization owners and admins may manage Betty scopes"
        )
    member = await member_repo.get(
        db,
        organization_id=organization_id,
        user_id=target_user_id,
        for_update=True,
    )
    if member is None:
        raise NotFoundError(message="Organization member not found")
    if data.role_code == "admin" and member.role not in {
        OrgRoleName.OWNER.value,
        OrgRoleName.ADMIN.value,
    }:
        raise AuthorizationError(
            message="Only organization owners and admins may receive Betty admin scope"
        )
    if data.field_redaction_policy == "scoped_detail" and not data.feature_scopes:
        raise refused_field("feature_scopes", "The scoped_detail policy needs at least one view")
    if data.feature_scopes and data.field_redaction_policy != "scoped_detail":
        raise refused_field(
            "feature_scopes", "View selections apply only to the scoped_detail policy"
        )
    if any(feature not in _DETAIL_VIEWS for feature in data.feature_scopes):
        raise refused_field("feature_scopes", "Select only views approved for detail access")

    grant = await betty_viewer_scope_repo.upsert(
        db,
        organization_id=organization_id,
        user_id=target_user_id,
        data=data,
        actor_user_id=actor_user_id,
    )
    await record_audit(
        db,
        actor_user_id=actor_user_id,
        organization_id=organization_id,
        action="betty.viewer_scope.updated",
        target_type="betty_viewer_scope",
        target_id=str(target_user_id),
        details={
            "role_code": data.role_code,
            "fields": [
                "country_scopes",
                "industry_scopes",
                "role_family_scopes",
                "feature_scopes",
                "environment_scopes",
                "field_redaction_policy",
                "export_policy",
            ],
        },
    )
    return grant
