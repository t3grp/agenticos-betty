"""The job ad counter, against synthetic responses. No network and no real ad."""

import json
from itertools import count as counter
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

import httpx2
import pytest

from app.core.permissions import Perm, Scope
from app.services import job_ads
from app.services import official_statistics as polite
from app.services.job_ads import Group

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 6, 1, tzinfo=UTC)
OPEN_ADS = 72_000
_employers = counter()


def _ad(name: str, low: object = 4_000, high: object = 6_000, **changes: object) -> dict:
    return {
        "title": "Synthetic title",
        "description": "Synthetic text",
        "postedCompany": {"name": "Synthetic employer", "uen": f"synthetic-{next(_employers)}"},
        "positionLevels": [{"position": name}],
        "categories": [{"category": name}],
        "metadata": {"isHideSalary": False, "jobDetailsUrl": "https://synthetic.test/ad"},
        "salary": {"minimum": low, "maximum": high, "type": {"salaryType": "Monthly"}},
    } | changes


def _body(name: str, count: int = 1_000, **changes: object) -> dict:
    ads = [_ad(name) for _ in range(min(count, job_ads.SAMPLE))]
    return {"results": ads, "total": count, "countWithoutFilters": OPEN_ADS} | changes


def _client(answers: dict[str, httpx2.Response] | None = None) -> httpx2.AsyncClient:
    asked: list[str] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        query = request.url.params
        name = query.get("positionLevels") or query.get("categories") or request.url.path
        asked.append(name)
        if answers and name in answers:
            return answers[name]
        return httpx2.Response(404 if name == "/robots.txt" else 200, json=_body(name))

    client = httpx2.AsyncClient(transport=httpx2.MockTransport(answer))
    client.asked = asked  # type: ignore[attr-defined]
    return client


@pytest.fixture(autouse=True)
def _no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(polite, "PAUSE_SECONDS", 0.0)


async def test_a_collection_keeps_counts_and_pay_ranges_only() -> None:
    client = _client()
    ads = await job_ads.collect(NOW, client)
    assert client.asked == ["/robots.txt", *job_ads.LEVELS, *job_ads.ROLES]
    assert ads.open_ads == OPEN_ADS
    first = Group(name="Senior Management", count=1_000, pay_from=4_000, pay_to=6_000)
    assert ads.levels[0] == first
    assert [group.name for group in ads.roles] == list(job_ads.ROLES)
    kept = ads.model_dump_json()
    assert not any(word in kept for word in ("Synthetic", "synthetic", "http"))


@pytest.mark.parametrize("status", [403, 429])
async def test_a_refusal_ends_the_collection_at_once(status: int) -> None:
    client = _client({"Manager": httpx2.Response(status)})
    with pytest.raises(polite.CollectError, match="SOURCE_REFUSED"):
        await job_ads.collect(NOW, client)
    assert client.asked[-1] == "Manager"
    assert client.asked.count("Manager") == 1


async def test_robots_is_followed() -> None:
    robots = httpx2.Response(200, text="User-agent: *\nDisallow: /v2/")
    client = _client({"/robots.txt": robots})
    with pytest.raises(polite.CollectError, match="SOURCE_DISALLOWED"):
        await job_ads.collect(NOW, client)
    assert client.asked == ["/robots.txt"]


@pytest.mark.parametrize(
    "body",
    [
        _body("Manager", results=[_ad("Executive")] * 100),  # the filter was ignored
        _body("Manager", count=OPEN_ADS),  # the filter was ignored
        _body("Manager", results=[_ad("Manager")]),  # cut off
        _body("Manager", count=0),  # the name is no longer known
        _body("Manager", total="1000"),
        _body("Manager", total=True),
        {"error": "synthetic"},
        [],
    ],
)
def test_a_response_that_cannot_be_trusted_is_refused(body: object) -> None:
    with pytest.raises(polite.CollectError, match="SOURCE_MALFORMED"):
        job_ads.read_group(job_ads._LEVEL, "Manager", json.dumps(body).encode())


def test_pay_needs_five_employers_with_a_usable_monthly_range() -> None:
    yearly = {"minimum": 50_000, "maximum": 60_000, "type": {"salaryType": "Annual"}}
    unusable = [
        _ad("Manager", salary=None),
        _ad("Manager", salary=yearly),
        _ad("Manager", metadata={"isHideSalary": True}),
        _ad("Manager", low=0),
        _ad("Manager", low=9_000, high=8_000),
        _ad("Manager", high=job_ads.MAX_PAY + 1),
        _ad("Manager", low="4000"),
    ]

    def read(ads: list[dict]) -> Group:
        body = _body("Manager", count=len(ads), results=ads)
        return job_ads.read_group(job_ads._LEVEL, "Manager", json.dumps(body).encode())[0]

    usable = [_ad("Manager", low=low, high=low * 2) for low in (1_000, 2_000, 3_333, 4_000, 90_000)]
    assert read(unusable + usable[:4]).pay_from is None
    shown = read(unusable + usable[:4] + [_ad("Manager", low=5_000, high=10_000)])
    assert (shown.count, shown.pay_from, shown.pay_to) == (12, 3_300, 6_700)
    busy = {"postedCompany": {"uen": "synthetic-busy"}}
    flood = [_ad("Manager", low=1_000, high=1_500, **busy) for _ in range(20)]
    assert read(flood + usable[:3]).pay_from is None
    mixed = read(flood + usable[1:4] + [_ad("Manager", low=5_000, high=10_000)])
    assert (mixed.pay_from, mixed.pay_to) == (3_300, 6_700)


@pytest.mark.parametrize(
    ("counts", "shown"),
    [
        ([9, 5, 8], [9, 5, 8]),
        ([4, 9, 8], [None, 9, None]),  # one hidden group is the total less the others
        ([1, 2, 9, 8], [None, None, 9, None]),  # two that add up to three still say so
        ([4, 3, 9], [None, None, 9]),
        ([4, 8, 8], [None, None, None]),
    ],
)
def test_a_small_group_is_hidden_and_cannot_be_worked_out(
    counts: list[int], shown: list[int | None]
) -> None:
    groups = [Group(name=str(i), count=n, pay_from=1, pay_to=2) for i, n in enumerate(counts)]
    kept = job_ads.hide_small(groups)
    assert [group.count for group in kept] == shown
    assert all(group.pay_from is None for group in kept if group.count is None)


def test_a_stored_summary_with_a_small_group_is_refused() -> None:
    shown = [Group(name="a", count=4)]
    with pytest.raises(ValueError, match="must be hidden"):
        job_ads.JobAds(collected_at=NOW, open_ads=OPEN_ADS, levels=shown, roles=[])


async def test_reading_is_scoped_expires_and_can_be_switched_off(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ads = await job_ads.collect(NOW, _client())
    kept: list[dict] = []
    asked: list[dict] = []

    async def create(_db: object, **batch: object) -> None:
        kept.append(batch)

    async def latest(_db: object, **query: object) -> SimpleNamespace | None:
        asked.append(query)
        return SimpleNamespace(rows=kept[-1]["rows"]) if kept else None

    allowed = {"view": True}

    async def may_view(_db: object, _ctx: object) -> bool:
        return allowed["view"]

    monkeypatch.setattr(job_ads.bee_stage_repo, "create", create)
    monkeypatch.setattr(job_ads.bee_stage_repo, "latest", latest)
    monkeypatch.setattr(job_ads, "may_view", may_view)
    monkeypatch.delenv("BETTY_JOB_ADS_ENABLED", raising=False)
    monkeypatch.delenv("BETTY_JOB_ADS_OFF", raising=False)
    may_edit = (Perm.TABLES_EDIT, Scope.ALL)
    member = SimpleNamespace(organization_id=uuid4(), has_at=lambda *asked: asked == may_edit)

    async def read(market: str = "SG") -> list[job_ads.SiteAds]:
        return (await job_ads.read_job_ads(None, member, market)).sites

    missing = job_ads.SiteAds(site="mycareersfuture", ads=None)
    assert await read() == [missing]
    assert job_ads.may_save(member)
    assert not job_ads.may_save(SimpleNamespace(has_at=lambda *_: False))
    await job_ads.save(None, member, "mycareersfuture", ads)
    assert kept[0]["organization_id"] == member.organization_id
    assert kept[0]["expires_at"] == NOW + timedelta(days=35)
    assert await read() == [job_ads.SiteAds(site="mycareersfuture", ads=ads)]
    assert asked[-1]["organization_id"] == member.organization_id
    assert asked[-1]["table_name"] == kept[0]["table_name"] == "job_ads_mycareersfuture"
    assert [found.site for found in await read("TH")] == ["jobthai", "jobtopgun"]
    assert asked[-1]["table_name"] == "job_ads_jobtopgun"
    monkeypatch.setenv("BETTY_JOB_ADS_OFF", "jobthai, other")
    assert [found.site for found in await read("TH")] == ["jobtopgun"]

    allowed["view"] = False
    assert await read() == []
    allowed["view"] = True
    monkeypatch.setenv("BETTY_JOB_ADS_ENABLED", "0")
    assert await read() == []
