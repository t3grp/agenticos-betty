"""Collect the 17 approved official statistics and hand them on in the layout the importer reads.

Owner decision, 1 Jan 2027 (#511): BettyOS collects these itself instead of waiting for the separate
BEE app. Only the endpoints pinned below are ever requested: data.gov.sg (Singapore Open Data
Licence) and the World Bank (CC BY 4.0), both public and keyless, approved for automated collection
on 12 Sep 2026. Job ads are counted in `job_ads.py`, which reuses the polite fetching below.

Each publisher is asked for one thing at a time, six seconds apart, and only for what its robots.txt
allows. A 403 or 429 ends the collection: it is never retried or worked around. The result is all or
nothing, except that a dataset its publisher has removed (404 or 410) is listed without figures, so
one retired dataset does not stop the others.
"""

import asyncio
import calendar
import hashlib
import json
import re
import uuid
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import urlsplit

import httpx2

from app.core.pinned_http import PinnedAsyncClient
from app.core.sanitize import UrlRefusedError
from app.services.bee_import import PAGE_LIMIT, SITE_MARKET, canonical

DATA_GOV_SG = "data.gov.sg"
WORLD_BANK = "api.worldbank.org"
PAUSE_SECONDS = 6.0
ATTEMPTS = 3
MAX_BYTES = 4 * 1024 * 1024
MAX_REMOVED = 3  # more missing datasets than this is a publisher fault, not retirements
MAX_DELAY = 60.0  # a publisher asking for longer waits than this is not collected
MAX_DIGITS = 30  # before or after the point; "1E999999999" would print as a gigabyte of zeros
YEARS_KEPT = 10  # each changed collection is stored whole, so the tables hold recent years only
HEADERS = {"User-Agent": "BettyOS statistics collector", "Accept": "application/json"}


@dataclass(frozen=True)
class Source:
    binding: str
    site: str
    url: str

    @property
    def market(self) -> str:
        return self.binding.split(":", 1)[0]

    @property
    def host(self) -> str:
        return urlsplit(self.url).netloc


def _singapore(binding: str, site: str, dataset: str) -> Source:
    path = f"api/action/datastore_search?resource_id={dataset}&limit=5000"
    return Source(f"SG:{binding}", site, f"https://{DATA_GOV_SG}/{path}")


def _world_bank(market: str, binding: str, site: str, indicator: str) -> Source:
    country = {"SG": "SGP", "TH": "THA"}[market]
    path = f"v2/country/{country}/indicator/{indicator}?format=json&per_page=500"
    return Source(
        f"{market}:worldbank_{binding}",
        f"worldbank_{site}_{market.lower()}",
        f"https://{WORLD_BANK}/{path}",
    )


SOURCES = (
    _singapore(
        "dos_population", "dos_population_indicators", "d_3d227e5d9fdec73f3bcadce671c333a6"
    ),
    _singapore(
        "dos_employment_by_sector", "dos_employment_by_sector", "d_d2518fed6cc2014f0cd061b4570a9592"
    ),
    _singapore("mom_unemployment", "mom_unemployment_rate", "d_b816a930bca0eb19fdf20fcbfcdd4c39"),
    _singapore(
        "mom_unemployment_education",
        "mom_unemployment_by_education",
        "d_11a640f1e61c1a680efeac8c775cdcb5",
    ),
    _singapore(
        "mom_job_vacancies", "mom_job_vacancy_by_industry", "d_01966fdb498fa7fa2863635e25539693"
    ),
    _singapore("mom_lfpr", "mom_lfpr_by_age_sex", "d_af9f1e42060e313857e0497301df9bba"),
    _singapore("mom_median_income", "mom_median_income", "d_9cd9c40f22a4e45cac8f8b9d895fd5ce"),
    _singapore("mom_retrenchments", "mom_retrenchment", "d_5c9068e2c0331bb2aadea9eeac579ae8"),
    _world_bank("SG", "gdp", "gdp_growth", "NY.GDP.MKTP.KD.ZG"),
    _world_bank("SG", "tertiary_enrolment", "tertiary_enrolment", "SE.TER.ENRR"),
    _world_bank("SG", "vulnerable_employment", "vulnerable_employment", "SL.EMP.VULN.ZS"),
    _world_bank("TH", "gdp", "gdp_growth", "NY.GDP.MKTP.KD.ZG"),
    _world_bank("TH", "population", "population", "SP.POP.TOTL"),
    _world_bank("TH", "employment_ratio", "employment_ratio", "SL.EMP.TOTL.SP.ZS"),
    _world_bank("TH", "lfpr", "lfpr", "SL.TLF.CACT.ZS"),
    _world_bank("TH", "unemployment", "unemployment", "SL.UEM.TOTL.ZS"),
    _world_bank("TH", "youth_unemployment", "youth_unemployment", "SL.UEM.1524.ZS"),
)


class CollectError(Exception):
    """A collection that cannot be used. `code` and `source` (a pinned name) are safe to show."""

    def __init__(self, code: str, source: str):
        super().__init__(f"{code}: {source}")
        self.code = code
        self.source = source


@dataclass(frozen=True)
class Figure:
    key: str  # unique within its source
    indicator: str
    label: str
    period: str
    year: int
    value: str
    unit: str
    dimensions: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Collection:
    payload: dict[str, Any]
    figures: int
    removed: tuple[str, ...]


# --- Reading the publishers' three table shapes ---------------------------------------------------

_PERIOD = re.compile(r"(\d{4})(?:\s*[1-4][Qq]|\s*([A-Za-z]{3,9}))?")
_MONTHS = {name.lower() for name in (*calendar.month_abbr, *calendar.month_name) if name}
_PERIOD_COLUMNS = ("year", "quarter", "period", "month")


def _year(period: str) -> int | None:
    """The year of "2023", "20262Q", "2024 1Q" or "2024 Jan"; None for anything else."""
    match = _PERIOD.fullmatch(period.strip())
    if match is None or (match[2] and match[2].lower() not in _MONTHS):
        return None
    return int(match[1])


def _number(raw: Any) -> str | None:
    """A plain decimal string, or None for "na", "-", blank, null and other text."""
    try:
        value = Decimal(str(raw).strip().replace(",", ""))
    except InvalidOperation:
        return None
    if not value.is_finite() or abs(value.adjusted()) > MAX_DIGITS:
        return None
    return format(value, "f")


def _unit(label: str) -> str:
    """ "GDP growth (annual %)" gives "annual %". "(SA)" is an adjustment, not a unit."""
    found = re.findall(r"\(([^)]+)\)", label)
    return found[-1].strip() if found and "%" in found[-1] else ""


def _world_bank_figures(row: dict[str, Any]) -> Iterator[Figure]:
    """One row per indicator and year."""
    indicator = str(row["indicator"]["id"])
    label = " ".join(str(row["indicator"].get("value") or indicator).split())
    period, value = str(row["date"]), _number(row["value"])
    year = _year(period)
    if year is not None and value is not None:
        unit = str(row.get("unit") or "").strip() or _unit(label)
        yield Figure(f"{indicator}:{period}", indicator, label, period, year, value, unit)


def _wide_figures(row: dict[str, Any]) -> Iterator[Figure]:
    """One row per named series, one column per period."""
    label = " ".join(str(row["DataSeries"]).split())
    for period, raw in row.items():
        year, value = _year(period), _number(raw)
        if label and year is not None and value is not None:
            yield Figure(f"{label}:{period}", label, label, period, year, value, _unit(label))


def _tidy_figures(row: dict[str, Any]) -> Iterator[Figure]:
    """One row per period and breakdown: number columns are figures, text columns describe them."""
    column = next((name for name in _PERIOD_COLUMNS if name in row), None)
    if column is None:
        return
    period, used = str(row[column]), {"id", "_id", column}
    if column == "year" and _year(f"{row['year']}{row.get('quarter')}Q") is not None:
        period, used = f"{row['year']}{row['quarter']}Q", used | {"quarter"}
    year = _year(period)
    if year is None:
        return
    numbers = {k: n for k, v in row.items() if k not in used and (n := _number(v)) is not None}
    breakdown = {
        k: v for k, v in row.items() if k not in used and k not in numbers and isinstance(v, str)
    }
    text = ", ".join(f"{k}={v}" for k, v in breakdown.items())
    for name, value in numbers.items():
        label = name.replace("_", " ") + (f" | {text}" if text else "")
        yield Figure(f"{name}|{text}:{period}", name, label, period, year, value, "", breakdown)


def read_figures(source: Source, body: bytes) -> list[Figure]:
    """Every figure in one response. An incomplete or unreadable response is refused whole."""
    try:
        document = json.loads(body)
        if source.host == WORLD_BANK:
            about, rows = document
            complete = about["pages"] == 1
            figures = [figure for row in rows for figure in _world_bank_figures(row)]
        else:
            rows = document["result"]["records"]
            complete = document["result"]["total"] == len(rows)
            figures = [
                figure
                for row in rows
                for figure in (_wide_figures if "DataSeries" in row else _tidy_figures)(row)
            ]
    except KeyError, TypeError, ValueError, AttributeError, RecursionError:
        raise CollectError("SOURCE_MALFORMED", source.binding) from None
    if not complete:
        raise CollectError("SOURCE_TRUNCATED", source.binding)
    if not figures:
        raise CollectError("SOURCE_EMPTY", source.binding)
    # MOM repeats the labels "Sex: Male" and "Sex: Female" for two age groups. A label that names
    # two series cannot say which one a figure belongs to, so neither is kept.
    names = Counter(figure.key for figure in figures)
    return [figure for figure in figures if names[figure.key] == 1]


# --- Asking the publishers ------------------------------------------------------------------------


@dataclass(frozen=True)
class Robots:
    rules: tuple[tuple[str, bool], ...] = ()
    delay: float = 0.0

    def allows(self, url: str) -> bool:
        """The longest matching rule decides; Allow wins a tie. `*` and a final `$` are special."""
        parts = urlsplit(url)
        target = f"{parts.path or '/'}?{parts.query}" if parts.query else parts.path or "/"
        matched = [(len(rule), allow) for rule, allow in self.rules if _matches(rule, target)]
        return max(matched)[1] if matched else True


def _matches(rule: str, target: str) -> bool:
    """Each part between wildcards is looked for once, in order, so no rule can be slow to match."""
    body = rule.removesuffix("$")
    head, *parts = body.split("*")
    if not target.startswith(head):
        return False
    at = len(head)
    if body == rule:
        tail = ""
    elif parts:
        tail = parts.pop()
    else:
        return target == head
    for part in parts:
        found = target.find(part, at)
        if found < 0:
            return False
        at = found + len(part)
    return len(target) - len(tail) >= at and target.endswith(tail)


def read_robots(text: str) -> Robots:
    """The rules for every crawler (`User-agent: *`)."""
    rules: list[tuple[str, bool]] = []
    delay = 0.0
    ours = in_header = False
    for line in text.splitlines():
        name, _, value = line.split("#", 1)[0].partition(":")
        name, value = name.strip().lower(), value.strip()
        if name == "user-agent":
            ours = value == "*" or (in_header and ours)
            in_header = True
        elif name in ("allow", "disallow", "crawl-delay"):
            in_header = False
            if not ours or not value:
                continue
            if name == "crawl-delay":
                number = _number(value)
                delay = float(number) if number is not None else delay
            else:
                rules.append((value, name == "allow"))
    return Robots(tuple(rules), delay)


async def fetch(client: httpx2.AsyncClient, url: str, source: str) -> tuple[int, bytes]:
    """The status and body. A network or server fault gets two more tries, a refusal none."""
    for attempt in range(ATTEMPTS):
        if attempt:
            await asyncio.sleep(PAUSE_SECONDS)
        try:
            async with client.stream("GET", url, headers=HEADERS) as response:
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body += chunk
                    if len(body) > MAX_BYTES:
                        raise CollectError("SOURCE_TOO_LARGE", source)
                status = response.status_code
        except httpx2.HTTPError, UrlRefusedError:
            continue
        if status in (403, 429):
            raise CollectError("SOURCE_REFUSED", source)
        if status < 500:
            return status, bytes(body)
    raise CollectError("SOURCE_UNREACHABLE", source)


async def fetch_robots(client: httpx2.AsyncClient, host: str) -> Robots:
    """What a host allows. No robots.txt allows everything; an unreadable one stops the run."""
    status, body = await fetch(client, f"https://{host}/robots.txt", host)
    if status not in (200, 404):
        raise CollectError("ROBOTS_UNREADABLE", host)
    robots = read_robots(body.decode("utf-8", "replace")) if status == 200 else Robots()
    if robots.delay > MAX_DELAY:
        raise CollectError("SOURCE_DISALLOWED", host)
    return robots


async def _collect_host(
    client: httpx2.AsyncClient, host: str
) -> dict[str, list[Figure] | None]:
    """One publisher's sources, one at a time. None marks a dataset the publisher has removed."""
    robots = await fetch_robots(client, host)
    found: dict[str, list[Figure] | None] = {}
    for source in SOURCES:
        if source.host != host:
            continue
        if not robots.allows(source.url):
            raise CollectError("SOURCE_DISALLOWED", source.binding)
        await asyncio.sleep(max(PAUSE_SECONDS, robots.delay))
        status, body = await fetch(client, source.url, source.binding)
        if status in (404, 410):
            found[source.binding] = None
        elif status == 200:
            found[source.binding] = read_figures(source, body)
        else:
            raise CollectError("SOURCE_BAD_STATUS", source.binding)
    return found


async def collect(now: datetime, client: httpx2.AsyncClient | None = None) -> Collection:
    """Ask both publishers, side by side, and build the payload. Raises CollectError."""
    async with client or PinnedAsyncClient(timeout=httpx2.Timeout(20.0)) as http:
        # Both always finish, so a fault at one publisher leaves no request running at the other.
        results = await asyncio.gather(
            _collect_host(http, DATA_GOV_SG),
            _collect_host(http, WORLD_BANK),
            return_exceptions=True,
        )
    found: dict[str, list[Figure] | None] = {}
    for result in results:
        if isinstance(result, BaseException):
            raise result
        found |= result
    removed = tuple(sorted(binding for binding, figures in found.items() if figures is None))
    if len(removed) > MAX_REMOVED:
        raise CollectError("SOURCES_MISSING", removed[0])
    return build_payload(found, removed, now)


# --- The layout the importer reads ----------------------------------------------------------------

_APPROVED = {"mode": "persist", "enabled": True, "legal_status": "approved"}
_CLEARED = {"source_permission": "approved", "collection_state": "persist"}


def _source_record(source: Source, removed: bool) -> dict[str, Any]:
    return {
        "record_key": source.binding,
        "market": source.market,
        "source_keys": [source.binding],
        "source_name": source.site,
        "configuration": _APPROVED,
        "database": _APPROVED,
        "content_permitted": True,
        "evidence_permitted": True,
        "evidence_eligible": False,
        "withholding_reason": "removed_by_publisher" if removed else "not_evidence",
        "review_state": "not_applicable",
        **_CLEARED,
    }


def _site_record(source: Source) -> dict[str, Any]:
    return {
        "record_key": source.site,
        "site_key": source.site,
        "market": SITE_MARKET,
        "evidence_eligible": False,
        "lineage_complete": True,
        "withholding_reason": "not_evidence",
        "review_state": "not_applicable",
        **_CLEARED,
    }


def _signal_record(source: Source, figure: Figure) -> dict[str, Any]:
    return {
        "record_key": f"{source.market}:{source.site}:{figure.key}",
        "market": source.market,
        "source_keys": [source.binding],
        "signal_type": "macro_observation",
        "labels": {
            "indicator": figure.indicator,
            "indicator_label": figure.label,
            "period": figure.period,
            "unit": figure.unit,
        },
        "dimensions": {
            **figure.dimensions,
            "source_name": source.site,
            "source_url": source.url,
            "country": source.market,
            "value": figure.value,
        },
        "evidence_eligible": True,
        "lineage_complete": True,
        "withholding_reason": None,
        "review_state": "pass",
        **_CLEARED,
    }


def build_payload(
    found: dict[str, list[Figure] | None], removed: tuple[str, ...], now: datetime
) -> Collection:
    """The catalog and pages. The revision names the content, so unchanged figures keep theirs."""
    groups: dict[tuple[str, str], list[dict[str, Any]]] = {
        (dataset, market): [] for dataset in ("sources", "signals") for market in ("SG", "TH")
    }
    groups["source_sites", SITE_MARKET] = [_site_record(source) for source in SOURCES]
    for source in SOURCES:
        groups["sources", source.market].append(_source_record(source, source.binding in removed))
        groups["signals", source.market] += [
            _signal_record(source, figure)
            for figure in found[source.binding] or ()
            if figure.year >= now.year - YEARS_KEPT
        ]
    for records in groups.values():
        records.sort(key=lambda record: record["record_key"])

    def digest(value: Any) -> str:
        return hashlib.sha256(canonical(value).encode()).hexdigest()

    revision = digest([[*name, records] for name, records in groups.items()])
    permission = digest([[source.binding, source.url, _APPROVED] for source in SOURCES])
    about = {
        "schema_version": "2.1.0",
        "policy_version": "1",
        "permission_revision": permission,
        "permission_observed_at": now.isoformat(),
        "permission_snapshot": permission,
        "export_id": f"bettyos-{uuid.uuid4()}",
        "exported_at": now.isoformat(),
    }
    pages: dict[str, list[dict[str, Any]]] = {}
    datasets: dict[str, dict[str, Any]] = {}
    for (dataset, market), records in groups.items():
        part = {"revision": revision, "total_records": len(records)}
        datasets.setdefault(dataset, {})[market] = part
        starts = range(0, max(len(records), 1), PAGE_LIMIT)
        pages[f"{dataset}|{market}"] = [
            {
                **about,
                **part,
                "dataset": dataset,
                "market": market,
                "records": records[start : start + PAGE_LIMIT],
                "next_cursor": str(start + PAGE_LIMIT) if start != starts[-1] else None,
            }
            for start in starts
        ]
    catalog = {
        **about,
        "publication_policy": "governed_inventory",
        "pagination": "restart_on_revision_change",
        "content_revision": revision,
        "datasets": [
            {"name": name, "market_revisions": markets} for name, markets in datasets.items()
        ],
    }
    figures = sum(len(records) for (name, _), records in groups.items() if name == "signals")
    return Collection({"catalog": catalog, "pages": pages}, figures, removed)
