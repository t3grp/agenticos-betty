"""Read the latest eligible month per website from BEE's aggregate-only projection."""

import asyncio
import hashlib
import json
import os
import re
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal
from uuid import UUID

import httpx
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictInt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import AuthContext, Perm, Scope
from app.repositories import organization as organization_repo

Market = Literal["SG", "TH"]
# Display labels only. Inclusion here never authorizes collection or publication.
_SITES = {
    "SG": {"mycareersfuture": "MyCareersFuture"},
    "TH": {"jobthai": "JobThai", "jobtopgun": "JobTopGun", "jobsdb": "JobsDB"},
}
_MAX_BYTES = 8 * 1024 * 1024


class Website(BaseModel):
    site: str
    month: str | None = None
    count: int | None = None


class WebsiteReport(BaseModel):
    state: Literal["off", "unavailable", "stale", "ready"]
    exported_at: datetime | None = None
    expires_at: datetime | None = None
    websites: list[Website] = Field(default_factory=list)


class _Cell(BaseModel):
    model_config = ConfigDict(extra="forbid")

    market: Market
    source: str = Field(min_length=1)
    as_of_month: str = Field(pattern=r"^(unknown|[0-9]{4}-(0[1-9]|1[0-2]))$")
    dimension: str = Field(min_length=1)
    count: StrictInt | None
    share: str | None


class _Export(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["2.1.0"]
    policy_version: Literal["1"]
    dataset: Literal["job_counts"]
    market: Market
    dimension_name: Literal["role_family"]
    suppression_threshold: Literal[5]
    permission_revision: str = Field(pattern=r"^[a-f0-9]{64}$")
    export_id: UUID
    exported_at: AwareDatetime
    export_age_seconds: StrictInt = Field(ge=0)
    max_export_age_seconds: Literal[172800]
    revision: str = Field(pattern=r"^[a-f0-9]{64}$")
    rows: list[_Cell]


def _unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("Duplicate export field")
    return fields


def _total(cells: list[_Cell]) -> int | None:
    if len({cell.dimension for cell in cells}) != len(cells):
        raise ValueError("Repeated bucket")
    if len(cells) == 1 and cells[0].dimension == "withheld":
        if cells[0].count is None and cells[0].share is None:
            return None
        raise ValueError("Invalid suppression")
    total = sum(cell.count or 0 for cell in cells)
    for cell in cells:
        if cell.dimension == "withheld" or cell.count is None or not 5 <= cell.count <= 2**31:
            raise ValueError("Unsafe bucket")
        if total <= 0 or cell.share != str(
            (Decimal(cell.count) / total).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
        ):
            raise ValueError("Incomplete group")
    return total


def project(raw: bytes, market: Market, now: datetime) -> WebsiteReport:
    """Validate the whole response. A newer withheld month replaces an older visible one."""
    data = _Export.model_validate(json.loads(raw, object_pairs_hook=_unique))
    encoded = json.dumps(
        data.model_dump()["rows"], sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode()
    if data.market != market or hashlib.sha256(encoded).hexdigest() != data.revision:
        raise ValueError("Invalid export")
    expiry = data.exported_at + timedelta(hours=24)
    if not data.exported_at <= now < expiry or data.export_age_seconds >= 86400:
        return WebsiteReport(state="stale")
    sites = _SITES[market]
    grouped: dict[tuple[str, str], list[_Cell]] = {}
    current_month = now.strftime("%Y-%m")
    for row in data.rows:
        source = row.source.removeprefix(f"{market}:")
        if row.market != market or ":" in source or not source:
            raise ValueError("Unexpected market or source")
        if row.as_of_month != "unknown" and row.as_of_month > current_month:
            raise ValueError("Unexpected period")
        grouped.setdefault((source, row.as_of_month), []).append(row)
    latest = {key: Website(site=name) for key, name in sites.items()}
    for (key, month), cells in sorted(grouped.items()):
        # Check even undisplayed groups before applying the local display policy.
        count = _total(cells)
        if key not in sites or month == "unknown":
            continue
        if any(cell.dimension not in {"unclassified", "other", "withheld"} for cell in cells):
            # Never publish a partial total or carry a prior month's count forward.
            latest[key] = Website(site=sites[key])
            continue
        latest[key] = Website(site=sites[key], month=month, count=count)
    return WebsiteReport(
        state="ready",
        exported_at=data.exported_at,
        expires_at=expiry,
        websites=list(latest.values()),
    )


_inflight: dict[tuple[UUID, Market], asyncio.Task[WebsiteReport]] = {}


async def _fetch(market: Market) -> WebsiteReport:
    base = os.getenv("BEE_API_URL", "").rstrip("/")
    token = os.getenv("BEE_API_TOKEN")
    failed = WebsiteReport(state="unavailable")
    if not token or not re.fullmatch(r"https://[a-zA-Z0-9.-]+", base):
        return failed
    try:
        async with (
            asyncio.timeout(8),
            httpx.AsyncClient(trust_env=False, follow_redirects=False) as client,
            client.stream(
                "GET",
                f"{base}/v2/aggregates/job-counts",
                params={"market": market, "dimension": "role_family"},
                headers={"Authorization": f"Bearer {token}", "Accept-Encoding": "identity"},
            ) as response,
        ):
            if (
                response.status_code != 200
                or response.headers.get("content-encoding", "identity") != "identity"
            ):
                return failed
            body = bytearray()
            async for chunk in response.aiter_raw():
                if len(body) + len(chunk) > _MAX_BYTES:
                    return failed
                body.extend(chunk)
            return project(bytes(body), market, datetime.now(UTC))
    except httpx.HTTPError, httpx.InvalidURL, OSError, ValueError, RecursionError, OverflowError:
        return failed


async def may_view(db: AsyncSession, ctx: AuthContext) -> bool:
    """A signed-in member of the pinned, non-personal organization who may see all its tables."""
    if (
        os.getenv("BETTY_BEE_ORGANIZATION_ID") != str(ctx.organization_id)
        or ctx.key_scopes is not None
        or not ctx.has_at(Perm.BETTY_VIEW, Scope.ALL)
        or not ctx.has_at(Perm.TABLES_VIEW, Scope.ALL)
    ):
        return False
    org = await organization_repo.get_by_id(db, ctx.organization_id)
    return org is not None and not org.is_personal


async def read_websites(db: AsyncSession, ctx: AuthContext, market: Market) -> WebsiteReport:
    """Console only, pinned tenant, no user-selected host, redirects, cache or raw data."""
    if os.getenv("BETTY_BEE_JOB_COUNTS_ENABLED") != "1" or not await may_view(db, ctx):
        return WebsiteReport(state="off")
    # Simultaneous viewers of one organization and market share a request, and nothing is kept
    # once it finishes. A viewer who leaves must not cancel it for the others.
    key = (ctx.organization_id, market)
    task = _inflight.get(key)
    if task is None:
        task = asyncio.create_task(_fetch(market))
        _inflight[key] = task
        task.add_done_callback(lambda _: _inflight.pop(key, None))
    return await asyncio.shield(task)
