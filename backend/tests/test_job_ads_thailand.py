"""The Thai job ad counter, against synthetic pages. No network and no real ad."""

import json
from datetime import UTC, datetime
from typing import Any

import httpx2
import pytest

from app.services import job_ads_thailand as thailand
from app.services import official_statistics as polite
from app.services.job_ads import Group, Site

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 6, 1, tzinfo=UTC)
SITES: list[Site] = ["jobthai", "jobtopgun"]
OPEN_ADS = 5_040  # shown as 5,000


@pytest.fixture(autouse=True)
def _no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(polite, "PAUSE_SECONDS", 0.0)


def _asked(site: Site, url: str) -> tuple[thailand._Role | None, int]:
    """The role and page an address stands for."""
    board = thailand.BOARDS[site]
    return next(
        (role, number)
        for role in (None, *board.roles)
        for number in range(1, 16)
        if board.url(role, number) == url
    )


def _page(
    site: Site,
    role: thailand._Role | None,
    total: int = 300,
    ads: int | None = None,
    pay: str = "20,000 - 30,000 THB",
    first_employer: int = 0,
) -> str:
    """A page as the site draws it, holding only what the reader looks at and some ad text."""
    size = thailand.BOARDS[site].page_size
    employers = range(first_employer, first_employer + (min(total, size) if ads is None else ads))
    if site == "jobthai":
        number = next(mark for mark in role.marks if mark.isdigit()) if role else None
        rows = [
            {
                "companyID": employer,
                "companyName": "Synthetic employer",
                "salary": pay,
                "jobType": {"id": 1, "name": role.name if role else "Any"},
            }
            for employer in employers
        ]
        asked = {"filter": {"l": "en"} | ({"jobtype": number} if number else {})}
        queries = {
            "__typename": "Query",
            f"searchJobs({json.dumps(asked)})": {"data": {"total": total, "data": rows}},
        }
        data = {"props": {"apolloState": {"ROOT_QUERY": queries}}}
        return (
            f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(data)}</script></html>'
        )
    jobs = [
        {"companyId": str(employer), "companyName": "Synthetic employer", "salary": pay}
        for employer in employers
    ]
    asked = {"limit": 30}
    if role:
        asked["jobFieldSelections"] = [{"fieldCode": next(iter(role.marks))}]
    query = {
        "dehydratedAt": 1,
        "state": {"data": {"pages": [{"jobs": jobs, "totalCount": total}]}},
        "queryKey": ["job-list", "list", "en", "anonymous", asked],
    }
    stream = f"1:{json.dumps({'queries': [query]}, separators=(',', ':'))}\n"
    parts = [[0], [1, stream[:90]], [1, stream[90:]]]  # the site cuts its data anywhere
    return "".join(f"<script>self.__next_f.push({json.dumps(part)})</script>" for part in parts)


def _client(site: Site, answers: dict[str, httpx2.Response] | None = None) -> httpx2.AsyncClient:
    """Answers by role name; "" is the list of all jobs."""
    asked: list[tuple[str, int]] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        if request.url.path == "/robots.txt":
            return (answers or {}).get("robots", httpx2.Response(404))
        role, number = _asked(site, str(request.url))
        name = role.name if role else ""
        asked.append((name, number))
        if answers and name in answers:
            return answers[name]
        total = 300 if role else OPEN_ADS
        return httpx2.Response(200, text=_page(site, role, total, first_employer=number * 50))

    client = httpx2.AsyncClient(transport=httpx2.MockTransport(answer))
    client.asked = asked  # type: ignore[attr-defined]
    return client


@pytest.mark.parametrize("site", SITES)
async def test_a_collection_keeps_counts_and_pay_ranges_only(site: Site) -> None:
    client = _client(site)
    ads = await thailand.collect(site, NOW, client)
    names = [role.name for role in thailand.BOARDS[site].roles]
    pages = {"jobthai": (1, 4, 7, 10, 13), "jobtopgun": (1, 4, 7)}[site]
    assert client.asked == [("", 1), *((name, page) for name in names for page in pages)]
    assert ads.open_ads == 5_000
    assert ads.levels == []
    assert ads.roles == [Group(name=n, count=300, pay_from=20_000, pay_to=30_000) for n in names]
    kept = ads.model_dump_json()
    assert not any(word in kept for word in ("Synthetic", "http"))


@pytest.mark.parametrize(
    ("total", "pages"),
    [(0, []), (20, []), (21, [2]), (100, [2, 3, 4, 5]), (7_053, [71, 142, 212, 283])],
)
def test_the_sample_is_spread_over_the_whole_list(total: int, pages: list[int]) -> None:
    assert thailand._later_pages(total, 20) == pages


@pytest.mark.parametrize("site", SITES)
async def test_an_empty_role_is_hidden_with_the_next_smallest(site: Site) -> None:
    empty, small, *_ = thailand.BOARDS[site].roles
    answers = {
        role.name: httpx2.Response(200, text=_page(site, role, total))
        for role, total in ((empty, 0), (small, 7))
    }
    ads = await thailand.collect(site, NOW, _client(site, answers))
    assert [role.count for role in ads.roles[:3]] == [None, None, 300]


@pytest.mark.parametrize("site", SITES)
@pytest.mark.parametrize("status", [403, 429])
async def test_a_refusal_ends_the_collection_at_once(site: Site, status: int) -> None:
    client = _client(site, {"Marketing": httpx2.Response(status)})
    with pytest.raises(polite.CollectError, match="SOURCE_REFUSED"):
        await thailand.collect(site, NOW, client)
    assert client.asked[-1] == ("Marketing", 1)
    assert client.asked.count(("Marketing", 1)) == 1


@pytest.mark.parametrize("site", SITES)
async def test_robots_is_followed(site: Site) -> None:
    robots = httpx2.Response(200, text="User-agent: *\nDisallow: /en/jobs\nDisallow: /jobsearch/")
    client = _client(site, {"robots": robots})
    with pytest.raises(polite.CollectError, match="SOURCE_DISALLOWED"):
        await thailand.collect(site, NOW, client)
    assert client.asked == []


@pytest.mark.parametrize("site", SITES)
@pytest.mark.parametrize(
    "fault", ["ignored", "another role", "cut off", "as many as all", "no data", "moved"]
)
async def test_a_page_that_cannot_be_trusted_is_refused(site: Site, fault: str) -> None:
    board = thailand.BOARDS[site]
    marketing = next(role for role in board.roles if role.name == "Marketing")
    answer = {
        "ignored": lambda: _page(site, None),
        "another role": lambda: _page(site, board.roles[-1]),
        "cut off": lambda: _page(site, marketing, ads=3),
        "as many as all": lambda: _page(site, marketing, total=OPEN_ADS),
        "no data": lambda: "<html></html>",
        "moved": lambda: "",
    }[fault]()
    response = httpx2.Response(301 if fault == "moved" else 200, text=answer)
    with pytest.raises(polite.CollectError, match=r"SOURCE_(MALFORMED|BAD_STATUS)"):
        await thailand.collect(site, NOW, _client(site, {"Marketing": response}))


@pytest.mark.parametrize("site", SITES)
@pytest.mark.parametrize("total", [-1, 99, 10**400, "300", True])
async def test_a_total_that_makes_no_sense_is_refused(site: Site, total: Any) -> None:
    page = httpx2.Response(200, text=_page(site, None, total=total, ads=3))
    with pytest.raises(polite.CollectError, match="SOURCE_MALFORMED"):
        await thailand.collect(site, NOW, _client(site, {"": page}))


async def test_a_collection_that_takes_too_long_is_stopped(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(thailand, "TIME_LIMIT", 0.05)
    monkeypatch.setattr(polite, "PAUSE_SECONDS", 1.0)
    with pytest.raises(polite.CollectError, match="SOURCE_TOO_SLOW"):
        await thailand.collect("jobthai", NOW, _client("jobthai"))


@pytest.mark.parametrize("site", SITES)
async def test_a_later_page_or_an_empty_one_must_keep_the_filter(site: Site) -> None:
    board = thailand.BOARDS[site]
    marketing = next(role for role in board.roles if role.name == "Marketing")
    for ads in (0, 5):
        unfiltered = board.read(_page(site, None, ads=ads))
        assert not thailand._is_for(marketing, unfiltered)
        assert thailand._is_for(marketing, board.read(_page(site, marketing, ads=ads)))


@pytest.mark.parametrize("site", SITES)
async def test_roles_that_no_longer_cover_the_ads_are_refused(site: Site) -> None:
    everything = httpx2.Response(200, text=_page(site, None, total=90_000))
    with pytest.raises(polite.CollectError, match="SOURCE_MALFORMED"):
        await thailand.collect(site, NOW, _client(site, {"": everything}))


@pytest.mark.parametrize(
    ("text", "pay"),
    [
        ("20,000 - 50,000 THB", (20_000, 50_000)),
        ("25,000 THB", (25_000, 25_000)),
        ("65,000\u2013110,000THB", (65_000, 110_000)),
        ("12,000 - 15,000 baht/month + Commission", (12_000, 15_000)),
        ("12,000 - 15,000 THB (Daily)", None),
        ("800 - 1,000 baht/day", None),
        ("500 THB", None),
        ("50,000 - 40,000 THB", None),
        ("2,000,000 THB", None),
        (",,, THB", None),
        ("Negotiable", None),
        ("", None),
        (None, None),
    ],
)
def test_only_a_plain_monthly_figure_is_pay(text: str | None, pay: tuple[int, int] | None) -> None:
    assert thailand._pay(text) == pay
