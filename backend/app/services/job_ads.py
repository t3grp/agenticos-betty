"""Count the job ads open on MyCareersFuture, Singapore's national jobs portal, once a week.

Owner decisions, 1 Jan 2027: collect this portal (#515) and JobThai and JobTopGun (#516, in
`job_ads_thailand.py`), and accept the risk that their terms do not allow it. Only counts and pay
ranges are kept. An ad's text, employer and link are read into memory with the response and dropped
with it, and no other job site is asked.

The portal states how many open ads match a role or a level, so one request per group gives the
full count without reading every ad. The pay range comes from the newest 100 ads in the group: the
middle of the lowest and of the highest monthly pay they advertise. Each employer counts once, or
one that posts twenty ads in a day would set the range by itself.

A collection is all or nothing. It goes through `official_statistics.fetch`: one request at a
time, six seconds apart, within robots.txt, and a 403 or 429 ends it. The summary is held as one
staged batch that expires by itself after five weeks, so a failed week leaves the last summary,
with its date, in place. BETTY_JOB_ADS_ENABLED=0 stops both the collection and the display;
BETTY_JOB_ADS_OFF=jobthai,jobtopgun does so for the sites it names.
"""

import asyncio
import json
import os
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from statistics import median
from typing import Any, Literal, Self
from urllib.parse import urlencode

import httpx2
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import AuthContext, Perm, Scope
from app.core.pinned_http import PinnedAsyncClient
from app.repositories import bee_stage as bee_stage_repo
from app.services import official_statistics as polite
from app.services.betty_job_sources import Market, may_view
from app.services.official_statistics import CollectError

HOST = "api.mycareersfuture.gov.sg"
SAMPLE = 100  # ads in one response, the most the portal gives
SMALLEST = 5  # a smaller group is never stored
MAX_PAY = 100_000  # a higher monthly figure is a yearly one or a typing error
SHOWN_FOR = timedelta(days=35)  # a few failed weeks leave the last summary in place
STAGE_NAME = "job_ads"

Site = Literal["mycareersfuture", "jobthai", "jobtopgun"]
SITES: dict[Market, tuple[Site, ...]] = {
    "SG": ("mycareersfuture",),
    "TH": ("jobthai", "jobtopgun"),
}
Pay = tuple[Decimal, Decimal]

LEVELS = (
    "Senior Management",
    "Middle Management",
    "Manager",
    "Professional",
    "Senior Executive",
    "Executive",
    "Junior Executive",
    "Non-executive",
    "Fresh/entry level",
)
ROLES = (
    "Accounting / Auditing / Taxation",
    "Admin / Secretarial",
    "Advertising / Media",
    "Architecture / Interior Design",
    "Banking and Finance",
    "Building and Construction",
    "Consulting",
    "Customer Service",
    "Design",
    "Education and Training",
    "Engineering",
    "Entertainment",
    "Environment / Health",
    "Events / Promotions",
    "F&B",
    "General Management",
    "General Work",
    "Healthcare / Pharmaceutical",
    "Hospitality",
    "Human Resources",
    "Information Technology",
    "Insurance",
    "Legal",
    "Logistics / Supply Chain",
    "Manufacturing",
    "Marketing / Public Relations",
    "Medical / Therapy Services",
    "Others",
    "Personal Care / Beauty",
    "Professional Services",
    "Public / Civil Service",
    "Purchasing / Merchandising",
    "Real Estate / Property Management",
    "Repair and Maintenance",
    "Risk Management",
    "Sales / Retail",
    "Sciences / Laboratory / R&D",
    "Security and Investigation",
    "Social Services",
    "Telecommunications",
    "Travel / Tourism",
    "Wholesale Trade",
)


class Group(BaseModel):
    """One role or level. A hidden group has no count and no pay."""

    model_config = ConfigDict(extra="forbid")

    name: str
    count: int | None
    pay_from: int | None = None
    pay_to: int | None = None


class JobAds(BaseModel):
    model_config = ConfigDict(extra="forbid")

    collected_at: AwareDatetime
    open_ads: int = Field(ge=SMALLEST)
    levels: list[Group]  # empty where the site's ads name no level
    roles: list[Group]

    @model_validator(mode="after")
    def _no_small_group(self) -> Self:
        if any(g.count is not None and g.count < SMALLEST for g in (*self.levels, *self.roles)):
            raise ValueError("A group under five must be hidden")
        return self


class SiteAds(BaseModel):
    """One site's latest summary, or None when it has no recent one."""

    site: Site
    ads: JobAds | None


class JobAdsReport(BaseModel):
    """The market's sites. None are listed when job ads are off or not for this member."""

    sites: list[SiteAds] = []


@dataclass(frozen=True)
class _Filter:
    """One of the portal's filters, and where an ad carries the value it filters on."""

    parameter: str
    ad_field: str
    value_field: str

    def url(self, name: str) -> str:
        query = {"limit": SAMPLE, "page": 0, "sortBy": "new_posting_date", self.parameter: name}
        return f"https://{HOST}/v2/jobs?{urlencode(query)}"


_LEVEL = _Filter("positionLevels", "positionLevels", "position")
_ROLE = _Filter("categories", "categories", "category")


def may_save(auth: AuthContext) -> bool:
    """Asked before collecting, so a run that may not store its result asks the portal nothing."""
    return auth.has_at(Perm.TABLES_EDIT, Scope.ALL)


def enabled(site: Site) -> bool:
    off = [name.strip() for name in os.getenv("BETTY_JOB_ADS_OFF", "").split(",")]
    return os.getenv("BETTY_JOB_ADS_ENABLED") != "0" and site not in off


def _pay(ad: dict[str, Any]) -> Pay | None:
    """The advertised monthly range; None when it is absent, hidden, not monthly or implausible."""
    salary = ad.get("salary") or {}
    if (
        (salary.get("type") or {}).get("salaryType") != "Monthly"
        or ad["metadata"].get("isHideSalary") is not False
        or type(salary.get("minimum")) not in (int, float)
        or type(salary.get("maximum")) not in (int, float)
    ):
        return None
    low, high = Decimal(str(salary["minimum"])), Decimal(str(salary["maximum"]))
    return (low, high) if 0 < low <= high <= MAX_PAY else None


def typical_pay(offers: Iterable[tuple[str | None, Pay | None]]) -> tuple[int | None, int | None]:
    """The middle of the lowest and of the highest pay, from each ad's employer and range. Every
    employer counts once, with the middle of its own ads; who it is goes no further."""
    by_employer: dict[str, list[Pay]] = {}
    for employer, pay in offers:
        if employer and pay is not None:
            by_employer.setdefault(employer, []).append(pay)
    if len(by_employer) < SMALLEST:
        return None, None
    lows = [median(low for low, _ in pays) for pays in by_employer.values()]
    highs = [median(high for _, high in pays) for pays in by_employer.values()]
    return int(round(median(lows), -2)), int(round(median(highs), -2))


def read_group(by: _Filter, name: str, body: bytes) -> tuple[Group, int]:
    """One group and the number of ads open in all groups. A response that cannot be trusted stops
    the collection: one that ignored the filter, or one that no longer knows the group's name."""
    try:
        document = json.loads(body)
        ads, count, everything = (
            document["results"],
            document["total"],
            document["countWithoutFilters"],
        )
        trusted = (
            type(count) is int
            and type(everything) is int
            and 0 < count < everything
            and len(ads) == min(count, SAMPLE)
            and all(name in [value[by.value_field] for value in ad[by.ad_field]] for ad in ads)
        )
        pay_from, pay_to = (
            typical_pay(((ad.get("postedCompany") or {}).get("uen"), _pay(ad)) for ad in ads)
            if trusted
            else (None, None)
        )
    except KeyError, TypeError, ValueError, AttributeError, ArithmeticError, RecursionError:
        trusted = False
    if not trusted:
        raise CollectError("SOURCE_MALFORMED", f"{HOST}: {name}")
    return Group(name=name, count=count, pay_from=pay_from, pay_to=pay_to), everything


def hide_small(groups: list[Group]) -> list[Group]:
    """Hide every group under five. The total less the groups shown gives what the hidden ones add
    up to, so the next smallest are hidden too until that covers two groups and five ads."""
    counts = sorted(group.count or 0 for group in groups)
    hidden = sum(count < SMALLEST for count in counts)
    while 0 < hidden < len(counts) and (hidden < 2 or sum(counts[:hidden]) < SMALLEST):
        hidden += 1
    if not hidden:
        return groups
    largest = counts[hidden - 1]
    return [
        Group(name=group.name, count=None) if (group.count or 0) <= largest else group
        for group in groups
    ]


async def collect(now: datetime, client: httpx2.AsyncClient | None = None) -> JobAds:
    """Ask for every level and role in turn, about eight minutes in all. Raises CollectError."""
    found: dict[_Filter, list[Group]] = {_LEVEL: [], _ROLE: []}
    everything = 0
    async with client or PinnedAsyncClient(timeout=httpx2.Timeout(30.0)) as http:
        robots = await polite.fetch_robots(http, HOST)
        for by, names in ((_LEVEL, LEVELS), (_ROLE, ROLES)):
            for name in names:
                source = f"{HOST}: {name}"
                if not robots.allows(by.url(name)):
                    raise CollectError("SOURCE_DISALLOWED", source)
                await asyncio.sleep(max(polite.PAUSE_SECONDS, robots.delay))
                status, body = await polite.fetch(http, by.url(name), source)
                if status != 200:
                    raise CollectError("SOURCE_BAD_STATUS", source)
                group, everything = read_group(by, name, body)
                found[by].append(group)
    return JobAds(
        collected_at=now,
        open_ads=everything,
        levels=hide_small(found[_LEVEL]),
        roles=hide_small(found[_ROLE]),
    )


def _table_name(site: Site) -> str:
    return STAGE_NAME if site == "mycareersfuture" else f"{STAGE_NAME}_{site}"


async def save(db: AsyncSession, auth: AuthContext, site: Site, ads: JobAds) -> None:
    """Keep the summary until it expires. The newest one of each site is the one shown."""
    await bee_stage_repo.create(
        db,
        organization_id=auth.organization_id,
        revision=STAGE_NAME,
        table_name=_table_name(site),
        rows=[ads.model_dump(mode="json")],
        expires_at=ads.collected_at + SHOWN_FOR,
    )


async def read_job_ads(db: AsyncSession, ctx: AuthContext, market: Market) -> JobAdsReport:
    """Each site's latest summary, for a member of the pinned organization."""
    sites = [site for site in SITES[market] if enabled(site)]
    if not sites or not await may_view(db, ctx):
        return JobAdsReport()
    now = datetime.now(UTC)
    found = []
    for site in sites:
        batch = await bee_stage_repo.latest(
            db,
            organization_id=ctx.organization_id,
            revision=STAGE_NAME,
            table_name=_table_name(site),
            now=now,
        )
        ads = JobAds.model_validate(batch.rows[0]) if batch else None
        found.append(SiteAds(site=site, ads=ads))
    return JobAdsReport(sites=found)
