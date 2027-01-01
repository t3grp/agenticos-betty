"""The official statistics collector, against synthetic responses. No network, no real figures."""

import json
from datetime import UTC, datetime

import httpx2
import pytest

from app.services import bee_import as core
from app.services import official_statistics as official
from app.workflows.nodes.bee_intake._handler import _PayloadShape, plan_candidate

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 6, 1, tzinfo=UTC)
REMOVED = "SG:mom_lfpr"


def _body(source: official.Source) -> dict | list:
    if source.host == official.WORLD_BANK:
        row = {"indicator": {"id": "X.Y", "value": "Rate (% of total)"}, "date": "2025"}
        return [{"pages": 1}, [{**row, "value": 1.5}, {**row, "date": "2024", "value": None}]]
    rows = [{"_id": 1, "year": "2025", "industry": "synthetic", "job_vacancy": "1,200"}]
    return {"result": {"total": len(rows), "records": rows}}


def _client(answers: dict[str, httpx2.Response] | None = None) -> httpx2.AsyncClient:
    """Each pinned URL answers with a small table, unless `answers` names its binding or host."""
    by_url = {source.url: source for source in official.SOURCES}

    def answer(request: httpx2.Request) -> httpx2.Response:
        url = str(request.url)
        source = by_url.get(url)
        name = source.binding if source else request.url.host
        asked.append(name)
        if answers and name in answers:
            return answers[name]
        return httpx2.Response(200, json=_body(source)) if source else httpx2.Response(404)

    asked: list[str] = []
    client = httpx2.AsyncClient(transport=httpx2.MockTransport(answer))
    client.asked = asked  # type: ignore[attr-defined]
    return client


@pytest.fixture(autouse=True)
def _no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(official, "PAUSE_SECONDS", 0.0)


def _plan(payload: dict) -> core.Candidate:
    planned = plan_candidate(_PayloadShape.model_validate(payload), NOW)
    assert isinstance(planned, core.Candidate), planned
    return planned


def test_the_pinned_sources_are_exactly_the_approved_ones() -> None:
    assert {source.binding for source in official.SOURCES} == core.WAVE1_BINDINGS
    assert len(official.SOURCES) == len(core.WAVE1_BINDINGS)
    assert {source.host for source in official.SOURCES} == {"data.gov.sg", "api.worldbank.org"}


async def test_a_collection_passes_the_importers_own_checks() -> None:
    collected = await official.collect(NOW, _client())
    planned = _plan(collected.payload)
    rows = [row["values"] for row in planned.tables["bee_observations"].rows]
    assert collected.figures == len(rows) == len(official.SOURCES)
    assert {row["value"] for row in rows} == {"1.5", "1200"}
    assert all(row["source_permission"] == row["legal_status"] == "approved" for row in rows)
    assert all(row["evidence_eligible"] and row["lineage_complete"] for row in rows)


async def test_unchanged_figures_keep_their_revision_and_changed_ones_do_not() -> None:
    first = await official.collect(NOW, _client())
    again = await official.collect(NOW.replace(hour=12), _client())
    changed = _body(official.SOURCES[0])
    changed["result"]["records"][0]["job_vacancy"] = "1300"
    revised = {official.SOURCES[0].binding: httpx2.Response(200, json=changed)}
    other = await official.collect(NOW, _client(revised))
    revisions = [c.payload["catalog"]["content_revision"] for c in (first, again, other)]
    assert revisions[0] == revisions[1] != revisions[2]


async def test_a_removed_dataset_does_not_stop_the_others() -> None:
    collected = await official.collect(NOW, _client({REMOVED: httpx2.Response(404)}))
    assert collected.removed == (REMOVED,)
    sources = _plan(collected.payload).tables["bee_sources"].rows
    reasons = {row["values"]["binding_key"]: row["values"]["withholding_reason"] for row in sources}
    assert reasons[REMOVED] == "removed_by_publisher"
    assert len(reasons) == len(official.SOURCES)


async def test_many_missing_datasets_refuse_the_collection() -> None:
    gone = [s.binding for s in official.SOURCES[: official.MAX_REMOVED + 1]]
    with pytest.raises(official.CollectError, match="SOURCES_MISSING"):
        await official.collect(NOW, _client({name: httpx2.Response(404) for name in gone}))


@pytest.mark.parametrize("status", [403, 429])
async def test_a_refusal_is_not_retried_and_ends_that_publisher(status: int) -> None:
    client = _client({"SG:dos_population": httpx2.Response(status)})
    with pytest.raises(official.CollectError, match="SOURCE_REFUSED"):
        await official.collect(NOW, client)
    singapore = [name for name in client.asked if name.startswith("SG:") and "world" not in name]
    assert singapore == ["SG:dos_population"]


async def test_a_server_error_is_tried_three_times() -> None:
    client = _client({"SG:dos_population": httpx2.Response(503)})
    with pytest.raises(official.CollectError, match="SOURCE_UNREACHABLE"):
        await official.collect(NOW, client)
    assert client.asked.count("SG:dos_population") == official.ATTEMPTS


@pytest.mark.parametrize(
    ("robots", "code"),
    [
        (httpx2.Response(503), "SOURCE_UNREACHABLE"),
        (httpx2.Response(401), "ROBOTS_UNREADABLE"),
        (httpx2.Response(200, text="User-agent: *\nDisallow: /api/"), "SOURCE_DISALLOWED"),
        (httpx2.Response(200, text="User-agent: *\nCrawl-delay: 86400"), "SOURCE_DISALLOWED"),
    ],
)
async def test_robots_is_authoritative_and_fails_closed(robots, code: str) -> None:
    client = _client({"data.gov.sg": robots})
    with pytest.raises(official.CollectError, match=code):
        await official.collect(NOW, client)
    assert "SG:dos_population" not in client.asked


@pytest.mark.parametrize(
    ("rule", "target", "expected"),
    [
        ("/a*b$", "/axxb", True),
        ("/a*b$", "/axxbc", False),
        ("/ab*b$", "/ab", False),
        ("/a*c*e", "/abcdef", True),
        ("/a*e*c", "/abcdef", False),
        ("/*$", "/anything", True),
        ("/" + "*a" * 5000 + "$", "/" + "a" * 4000, False),
    ],
)
def test_robots_wildcards(rule: str, target: str, expected: bool) -> None:
    assert official._matches(rule, target) is expected


@pytest.mark.parametrize("raw", ["1E999999999", "-1e-999999999", "NaN", "Infinity", "na", "", None])
def test_a_value_that_is_not_a_plain_number_is_no_figure(raw: str | None) -> None:
    assert official._number(raw) is None


def test_robots_reads_only_the_rules_for_every_crawler() -> None:
    robots = official.read_robots(
        "User-agent: other\nDisallow: /\n\nUser-agent: *\nUser-agent: another\n"
        "Crawl-delay: 9\nDisallow: /*?\nAllow: /*?id=\nDisallow: /end$\n"
    )
    assert robots.delay == 9
    assert robots.allows("https://x.test/a")
    assert robots.allows("https://x.test/a?id=1")
    assert not robots.allows("https://x.test/a?page=1")
    assert not robots.allows("https://x.test/end")
    assert robots.allows("https://x.test/ending")


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ({"result": {"total": 2, "records": [{"year": "2025", "n": "1"}]}}, "SOURCE_TRUNCATED"),
        ({"result": {"total": 1, "records": [{"year": "soon", "n": "1"}]}}, "SOURCE_EMPTY"),
        ({"error": "synthetic"}, "SOURCE_MALFORMED"),
    ],
)
def test_an_unusable_response_is_refused(change: dict, code: str) -> None:
    with pytest.raises(official.CollectError, match=code):
        official.read_figures(official.SOURCES[0], json.dumps(change).encode())


def test_wide_tables_and_labels_that_name_two_series() -> None:
    rows = [
        {"DataSeries": "Total (SA)", "20262Q": "1.9", "2024 1Q": "na", "2024 Jan": "2"},
        {"DataSeries": "Sex: Male", "2025": "1"},
        {"DataSeries": "  Sex: Male", "2025": "2"},
    ]
    body = json.dumps({"result": {"total": 3, "records": rows}}).encode()
    figures = official.read_figures(official.SOURCES[0], body)
    assert [(f.indicator, f.period, f.value, f.unit) for f in figures] == [
        ("Total (SA)", "20262Q", "1.9", ""),
        ("Total (SA)", "2024 Jan", "2", ""),
    ]
