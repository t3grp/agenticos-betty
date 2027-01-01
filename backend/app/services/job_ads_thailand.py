"""Count the job ads open on JobThai and JobTopGun, by role, once a week.

Owner decision, 1 Jan 2027 (#516). What is kept and how a collection fails are in `job_ads.py`; this
module only knows how the two sites lay out a page. Both state the number of matching ads in the
data their own page is drawn from, so no browser is needed. JobThai gives 20 ads a page and
JobTopGun 30, so up to 100 ads of each role are read for the pay range. They come from pages spread
over the role's list, because a few employers that post in bulk can fill the first ones.

Most Thai ads name no figure ("Negotiable"). Only a plain monthly amount or range is used.
"""

import asyncio
import json
import math
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any

import httpx2

from app.core.pinned_http import PinnedAsyncClient
from app.services import official_statistics as polite
from app.services.job_ads import SAMPLE, Group, JobAds, Pay, Site, hide_small, typical_pay
from app.services.official_statistics import CollectError

MIN_PAY, MAX_PAY = 5_000, 500_000  # baht; outside this it is a daily or yearly figure
MIN_ADS, MAX_ADS = 100, 10_000_000  # a site that states fewer or more ads is not read
TIME_LIMIT = 2 * 60 * 60  # seconds; a run takes under an hour
_PAY = re.compile(
    r"([0-9,]{1,9})(?:(?: - |\u2013)([0-9,]{1,9}))? ?(?:THB|baht/month)(?: \+ Commission)?"
)
_NEXT_DATA = re.compile(r'<script id="__NEXT_DATA__"[^>]*>')
_LISTING = re.compile(r'\{"dehydratedAt":\d+,"state":\{"data":\{"pages":\[', re.ASCII)
_JSON = json.JSONDecoder()


# Each role's number in JobThai's own filter.
JOBTHAI_ROLES = {
    1: "Legal",
    2: "Marketing",
    3: "Agriculture/Livestock/Fishery",
    4: "Sales",
    5: "Draftsman",
    6: "Logistics and Warehouse",
    7: "Computer/IT",
    8: "Entertainment/Acting/Singing",
    9: "Purchasing/Administration/Coordination",
    10: "Safety/Environment",
    11: "Technician",
    12: "Writer/Editor/Copywriter/Proofreader",
    13: "Import/Export",
    14: "Customer Services",
    15: "Accounting",
    16: "Human Resources",
    17: "Manufacturing/QC/QA/QM",
    18: "Management",
    19: "Security Division",
    20: "Medical Services",
    21: "Geographic/Mapping/GIS",
    22: "Housekeeper/Babysitter/Gardener",
    23: "Architecture and Construction",
    25: "Interpreter/Translator",
    26: "Secretary",
    27: "Science",
    28: "Engineering",
    29: "Research/Analysis (Economics/Stocks/Banking)",
    30: "Design/Graphic Design",
    31: "Driving",
    32: "Mass Communication/Advertising",
    33: "Wellness/Fitness/Spa",
    34: "Garment",
    36: "Jewelry",
    37: "Academic/Education",
    38: "Food and Beverage",
    39: "Others",
    40: "Part-time/Temporary",
    41: "Freelance",
    42: "Finance/Banking",
    43: "Insurance",
    44: "E-Commerce",
    45: "Sustainability",
    50: "Tourism/Hotel",
}
JOBTOPGUN_ROLES = (
    "Marketing",
    "Customer Service",
    "Finance & Banking",
    "Accounting",
    "Human Resources",
    "IT & Technology",
    "Engineering",
    "Design & Architecture",
    "Legal",
    "CEO & Management",
    "Manufacturing",
    "Education",
    "Advertising & Media",
    "Administration",
    "Science & Research",
    "Sales",
    "Logistics",
    "Agriculture",
    "Healthcare & Medical",
    "Social Development",
    "Hospitality",
    "Technicians",
    "Construction & Real Estate",
    "Consulting & Strategy",
    "Energy & Natural Resources",
    "Environmental & Safety",
    "Government & Public Services",
    "Insurance",
    "Retail & Consumer Products",
    "Services & Recreation",
)


@dataclass(frozen=True)
class _Role:
    name: str
    url: str
    marks: frozenset[str]  # what a page shows once it is filtered on this role


@dataclass(frozen=True)
class _Page:
    total: int
    marks: frozenset[str]
    ads: list[tuple[str | None, str | None]]  # employer and pay, as the site writes them


@dataclass(frozen=True)
class _Board:
    all_jobs: str
    later_page: str  # added to an address for the second page and on
    page_size: int
    covered: float  # the least the roles' counts add up to, as a share of all open ads
    roles: tuple[_Role, ...]
    read: Callable[[str], _Page]

    def url(self, role: _Role | None, number: int) -> str:
        url = role.url if role else self.all_jobs
        return url if number == 1 else url + self.later_page.format(number)


def _read_jobthai(html: str) -> _Page:
    start = _NEXT_DATA.search(html)
    if start is None:
        raise ValueError("No page data")
    queries = _JSON.raw_decode(html, start.end())[0]["props"]["apolloState"]["ROOT_QUERY"]
    [(call, answer)] = [item for item in queries.items() if item[0].startswith("searchJobs(")]
    role = json.loads(call.removeprefix("searchJobs(").removesuffix(")"))["filter"].get("jobtype")
    found = answer["data"]
    marks = {role, *(ad["jobType"]["name"] for ad in found["data"])} if role else ()
    ads: list[tuple[str | None, str | None]] = [
        (str(ad["companyID"]), ad["salary"]) for ad in found["data"]
    ]
    return _Page(found["total"], frozenset(marks), ads)


def _read_jobtopgun(html: str) -> _Page:
    chunks = [_JSON.raw_decode(part)[0] for part in html.split("self.__next_f.push(")[1:]]
    stream = "".join(chunk[1] for chunk in chunks if chunk[0] == 1)
    start = _LISTING.search(stream)
    if start is None:
        raise ValueError("No listing")
    listing = _JSON.raw_decode(stream, start.start())[0]
    page, asked = listing["state"]["data"]["pages"][0], listing["queryKey"][4]
    marks = frozenset(role["fieldCode"] for role in asked.get("jobFieldSelections", ()))
    ads: list[tuple[str | None, str | None]] = [
        (str(ad["companyId"]), ad["salary"]) for ad in page["jobs"]
    ]
    return _Page(page["totalCount"], marks, ads)


def _slug(name: str) -> str:
    """Both sites name a role's address after the role."""
    return re.sub(r"[^a-z]+", "-", name.lower()).strip("-")


BOARDS: dict[Site, _Board] = {
    "jobthai": _Board(
        all_jobs="https://www.jobthai.com/jobsearch/all",
        later_page="/{}",
        page_size=20,
        covered=0.98,  # an ad has one role, and the roles added up to the total on 1 Jan 2027
        roles=tuple(
            _Role(
                name,
                f"https://www.jobthai.com/jobsearch/{_slug(name)}",
                frozenset((str(number), name)),
            )
            for number, name in JOBTHAI_ROLES.items()
        ),
        read=_read_jobthai,
    ),
    "jobtopgun": _Board(
        all_jobs="https://www.jobtopgun.com/en/jobs",
        later_page="?page={}",
        page_size=30,
        covered=1.5,  # an ad can have several roles; they added up to 1.69 times the total
        roles=tuple(
            _Role(
                name,
                f"https://www.jobtopgun.com/en/jobs/jobs-in-{_slug(name)}",
                frozenset((name.upper().replace(" ", ""),)),
            )
            for name in JOBTOPGUN_ROLES
        ),
        read=_read_jobtopgun,
    ),
}


def _pay(text: Any) -> Pay | None:
    """A plain monthly amount or range in baht; None for anything else."""
    found = _PAY.fullmatch(text) if isinstance(text, str) else None
    if found is None:
        return None
    low, high = (Decimal((part or found[1]).replace(",", "") or 0) for part in found.groups())
    return (low, high) if MIN_PAY <= low <= high <= MAX_PAY else None


def _later_pages(total: int, page_size: int) -> list[int]:
    """The pages to read after the first, evenly spread over all pages of a role."""
    pages = math.ceil(total / page_size)
    wanted = min(SAMPLE // page_size, pages)
    return [1 + step * pages // wanted for step in range(1, wanted)]


def _is_for(role: _Role | None, page: _Page) -> bool:
    """Whether a page is filtered on this role and no other. An empty page names no ad's role."""
    if role is None:
        return not page.marks
    return page.marks == role.marks if page.ads else bool(page.marks) and page.marks <= role.marks


async def collect(site: Site, now: datetime, client: httpx2.AsyncClient | None = None) -> JobAds:
    """Ask one site for every role in turn, within TIME_LIMIT. Raises CollectError."""
    try:
        async with asyncio.timeout(TIME_LIMIT):
            return await _collect(BOARDS[site], now, client)
    except TimeoutError:
        raise CollectError("SOURCE_TOO_SLOW", site) from None


async def _collect(board: _Board, now: datetime, client: httpx2.AsyncClient | None) -> JobAds:
    host = httpx2.URL(board.all_jobs).host
    async with client or PinnedAsyncClient(timeout=httpx2.Timeout(30.0)) as http:
        robots = await polite.fetch_robots(http, host)

        async def ask(role: _Role | None, number: int = 1) -> _Page:
            url, source = board.url(role, number), f"{host}: {role.name if role else 'all jobs'}"
            if not robots.allows(url):
                raise CollectError("SOURCE_DISALLOWED", source)
            await asyncio.sleep(max(polite.PAUSE_SECONDS, robots.delay))
            status, body = await polite.fetch(http, url, source)
            if status != 200:
                raise CollectError("SOURCE_BAD_STATUS", source)
            try:
                page = board.read(body.decode())
                least = 0 if role else MIN_ADS
                trusted = (
                    type(page.total) is int
                    and least <= page.total <= MAX_ADS
                    and _is_for(role, page)
                )
            except KeyError, TypeError, ValueError, AttributeError, IndexError, RecursionError:
                trusted = False
            if not trusted:
                raise CollectError("SOURCE_MALFORMED", source)
            return page

        everything = (await ask(None)).total
        groups = []
        for role in board.roles:
            first = await ask(role)
            ads = first.ads
            if first.total >= everything or len(ads) != min(first.total, board.page_size):
                raise CollectError("SOURCE_MALFORMED", f"{host}: {role.name}")
            for number in _later_pages(first.total, board.page_size):
                ads = ads + (await ask(role, number)).ads
            pay_from, pay_to = typical_pay((employer, _pay(text)) for employer, text in ads)
            groups.append(
                Group(name=role.name, count=first.total, pay_from=pay_from, pay_to=pay_to)
            )
    # A role can be empty for a week. Roles that no longer cover the site's ads are out of date.
    if sum(group.count or 0 for group in groups) < everything * board.covered:
        raise CollectError("SOURCE_MALFORMED", f"{host}: roles")
    # Rounded, because every JobThai ad has one role: the exact total would give a hidden count.
    return JobAds(
        collected_at=now, open_ads=round(everything, -2), levels=[], roles=hide_small(groups)
    )
