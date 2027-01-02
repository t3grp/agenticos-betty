"""Turn Glassdoor and LinkedIn listing pages into canonical job postings.

Both boards render their cards server-side on the public listing pages:

* Glassdoor puts ``data-test`` attributes on every field, with the job id on the
  ``data-test="jobListing"`` row and the age as relative text (``3d``).
* LinkedIn's guest search cards carry the ``base-search-card`` classes, the job
  urn in ``data-entity-urn`` and an ISO timestamp on ``<time>``.

Each listing also embeds JSON-LD. Glassdoor's listing page carries an
``ItemList`` of titles and URLs; a single job page carries a ``JobPosting``.
JSON-LD is used when no cards parse, and never overrides parsed cards: its
listing entries lack the company and salary the cards show.
"""

import hashlib
import json
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import urljoin

from bs4 import BeautifulSoup, Tag

MAX_DESCRIPTION_CHARS = 20_000

_SALARY_TOKEN = re.compile(
    r"(?P<prefix>US\$|S\$|HK\$|A\$|\$|€|£)\s*"
    r"(?P<number>\d[\d,]*(?:\.\d+)?)\s*(?P<scale>[kK])?"
)
_CURRENCY_BY_PREFIX = {
    "S$": "SGD",
    "$": "SGD",
    "US$": "USD",
    "HK$": "HKD",
    "A$": "AUD",
    "€": "EUR",
    "£": "GBP",
}
_AGE = re.compile(r"(?P<count>\d+)\s*(?P<unit>[hdwmo])", re.IGNORECASE)
_LINKEDIN_JOB_ID = re.compile(r"/jobs/view/(?:[^/?#]*-)?(?P<id>\d+)(?:[/?#]|$)")

_GLASSDOOR_CARD = '[data-test="jobListing"], [data-test="job-card-wrapper"]'
# Not `[class*="employerName"]`: the name *container* beside the compact name
# also holds the star rating, which would end up glued to the company.
_GLASSDOOR_EMPLOYER = '[data-test="employer-name"], [class*="compactEmployerName"]'
_LINKEDIN_CARD = "li.base-search-card, div.base-search-card"
_LINKEDIN_SALARY = (
    ".job-search-card__salary-info, .base-search-card__salary-info, [class*='salary-info']"
)


@dataclass(frozen=True)
class ParsedSalary:
    minimum: Decimal | None
    maximum: Decimal | None
    currency: str


@dataclass(frozen=True)
class CollectedPosting:
    """One listing as seen on a board, before it is stored or deduplicated."""

    source: str
    source_job_id: str | None
    url: str
    title: str
    company: str | None = None
    location: str | None = None
    salary_min: Decimal | None = None
    salary_max: Decimal | None = None
    currency: str | None = None
    employment_type: str | None = None
    posted_at: datetime | None = None
    description: str | None = None
    raw: dict[str, Any] = field(default_factory=dict)

    @property
    def identity(self) -> str:
        """What makes two sightings the same posting on the same board."""

        return self.source_job_id or self.url

    @property
    def dedupe_key(self) -> str:
        return hashlib.sha256(f"{self.source}:{self.identity}".encode()).hexdigest()


def _clean(text: str | None) -> str:
    return " ".join((text or "").split())


def _text(root: Tag, selector: str) -> str | None:
    node = root.select_one(selector)
    if not isinstance(node, Tag):
        return None
    cleaned = _clean(node.get_text(" "))
    return cleaned or None


def _json_ld_nodes(soup: BeautifulSoup) -> list[dict[str, Any]]:
    nodes: list[dict[str, Any]] = []

    def visit(data: Any) -> None:
        if isinstance(data, list):
            for item in data:
                visit(item)
        elif isinstance(data, dict):
            graph = data.get("@graph")
            if isinstance(graph, list):
                visit(graph)
            nodes.append(data)

    for script in soup.find_all("script", attrs={"type": "application/ld+json"}):
        text = script.get_text()
        if not text.strip():
            continue
        try:
            visit(json.loads(text))
        except json.JSONDecodeError, TypeError:
            # A malformed block must not hide the cards beside it.
            continue
    return nodes


def _types(node: dict[str, Any]) -> list[str]:
    value = node.get("@type")
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [item for item in value if isinstance(item, str)]
    return []


def _money(text: str, scale: str | None) -> Decimal | None:
    try:
        value = Decimal(text.replace(",", ""))
    except InvalidOperation:
        return None
    if scale:
        value *= Decimal(1000)
    return value.quantize(Decimal("0.01"))


def parse_salary(text: str) -> ParsedSalary | None:
    """Read the first pay range a card or JSON-LD block shows.

    Board cards mix yearly, monthly and hourly figures (``$83K - $100K``,
    ``S$3,000 - S$5,000 a month``). The amount and currency are kept; the period
    stays in the original text stored beside the posting, because the canonical
    fields have no place for it.
    """

    tokens = list(_SALARY_TOKEN.finditer(text))
    if not tokens:
        return None
    currency = _CURRENCY_BY_PREFIX.get(tokens[0].group("prefix"), "SGD")
    amounts = [
        amount
        for token in tokens[:2]
        if (amount := _money(token.group("number"), token.group("scale"))) is not None
    ]
    if not amounts:
        return None
    lowered = text.lower()
    if len(amounts) == 1:
        if "up to" in lowered or "upto" in lowered:
            return ParsedSalary(None, amounts[0], currency)
        if "from" in lowered or "starting" in lowered:
            return ParsedSalary(amounts[0], None, currency)
        return ParsedSalary(amounts[0], amounts[0], currency)
    low, high = sorted(amounts)
    return ParsedSalary(low, high, currency)


def parse_datetime(value: str | None) -> datetime | None:
    """An ISO date or timestamp from a ``<time>`` element or ``datePosted``."""

    if not value:
        return None
    raw = value.strip()
    if len(raw) == 10:
        raw = f"{raw}T00:00:00+00:00"
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=UTC)


def parse_age(text: str, observed_at: datetime) -> datetime | None:
    """Turn a relative card age (``3d``, ``30d+``, ``just posted``) into a date."""

    lowered = text.strip().lower()
    if not lowered:
        return None
    if "just posted" in lowered or lowered in {"today", "new"}:
        return observed_at
    match = _AGE.search(lowered)
    if match is None:
        return None
    count = int(match.group("count"))
    unit = match.group("unit").lower()
    if unit == "h":
        delta = timedelta(hours=count)
    elif unit == "d":
        delta = timedelta(days=count)
    elif unit == "w":
        delta = timedelta(weeks=count)
    else:
        delta = timedelta(days=30 * count)
    return observed_at - delta


def _job_id_from_url(url: str, source: str) -> str | None:
    if source == "linkedin":
        match = _LINKEDIN_JOB_ID.search(url)
        return match.group("id") if match else None
    if source == "glassdoor":
        match = re.search(r"[?&]jl=(\d+)", url)
        return match.group(1) if match else None
    return None


def _raw_notes(salary_text: str | None, age_text: str | None) -> dict[str, Any]:
    raw: dict[str, Any] = {}
    if salary_text:
        raw["salary_text"] = salary_text
    if age_text:
        raw["age_text"] = age_text
    return raw


def _parse_glassdoor_cards(
    soup: BeautifulSoup, page_url: str, observed_at: datetime
) -> list[CollectedPosting]:
    postings: list[CollectedPosting] = []
    for row in soup.select(_GLASSDOOR_CARD):
        anchor = row.select_one('[data-test="job-title"]')
        if not isinstance(anchor, Tag):
            continue
        title = _clean(anchor.get_text(" "))
        href = anchor.get("href")
        if not title or not isinstance(href, str) or not href:
            continue
        url = _absolute(page_url, href)
        job_id = row.get("data-jobid")
        if not isinstance(job_id, str) or not job_id:
            parent = row.find_parent(attrs={"data-jobid": True})
            job_id = parent.get("data-jobid") if isinstance(parent, Tag) else None
        source_job_id = (
            job_id if isinstance(job_id, str) and job_id else _job_id_from_url(url, "glassdoor")
        )
        salary_text = _text(row, '[data-test="detailSalary"]')
        age_text = _text(row, '[data-test="job-age"]')
        salary = parse_salary(salary_text or "")
        postings.append(
            CollectedPosting(
                source="glassdoor",
                source_job_id=source_job_id,
                url=url,
                title=title,
                company=_text(row, _GLASSDOOR_EMPLOYER),
                location=_text(row, '[data-test="emp-location"]'),
                salary_min=salary.minimum if salary else None,
                salary_max=salary.maximum if salary else None,
                currency=salary.currency if salary else None,
                posted_at=parse_age(age_text, observed_at) if age_text else None,
                raw=_raw_notes(salary_text, age_text),
            )
        )
    return postings


def _absolute(page_url: str, href: str) -> str:
    return urljoin(page_url, href)


def _parse_linkedin_cards(
    soup: BeautifulSoup, page_url: str, observed_at: datetime
) -> list[CollectedPosting]:
    postings: list[CollectedPosting] = []
    for card in soup.select(_LINKEDIN_CARD):
        anchor = card.select_one("a.base-card__full-link") or card.select_one(
            'a[href*="/jobs/view/"]'
        )
        if not isinstance(anchor, Tag):
            continue
        href = anchor.get("href")
        if not isinstance(href, str) or not href:
            continue
        # Tracking query strings differ per page view; the path identifies the job.
        url = _absolute(page_url, href.split("?", 1)[0])
        title = _text(card, ".base-search-card__title") or _clean(anchor.get_text(" "))
        if not title:
            continue
        urn = card.get("data-entity-urn")
        source_job_id: str | None = None
        if isinstance(urn, str) and "jobPosting" in urn:
            source_job_id = urn.rsplit(":", 1)[-1]
        if not source_job_id:
            source_job_id = _job_id_from_url(url, "linkedin")
        time_node = card.select_one("time.job-search-card__listdate") or card.select_one(
            "time[datetime]"
        )
        posted_at: datetime | None = None
        age_text: str | None = None
        if isinstance(time_node, Tag):
            datetime_attr = time_node.get("datetime")
            posted_at = parse_datetime(datetime_attr if isinstance(datetime_attr, str) else None)
            age_text = _clean(time_node.get_text(" ")) or None
            if posted_at is None and age_text:
                posted_at = parse_age(age_text, observed_at)
        salary_text = _text(card, _LINKEDIN_SALARY)
        salary = parse_salary(salary_text or "")
        postings.append(
            CollectedPosting(
                source="linkedin",
                source_job_id=source_job_id,
                url=url,
                title=title,
                company=_text(card, ".base-search-card__subtitle"),
                location=_text(card, ".job-search-card__location"),
                salary_min=salary.minimum if salary else None,
                salary_max=salary.maximum if salary else None,
                currency=salary.currency if salary else None,
                posted_at=posted_at,
                raw=_raw_notes(salary_text, age_text),
            )
        )
    return postings


def _decimal(value: Any) -> Decimal | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return Decimal(str(value).replace(",", "")).quantize(Decimal("0.01"))
    except InvalidOperation:
        return None


def _jsonld_salary(node: dict[str, Any]) -> tuple[ParsedSalary | None, str | None]:
    base = node.get("baseSalary")
    if isinstance(base, str):
        return parse_salary(base), None
    if not isinstance(base, dict):
        return None, None
    value = base.get("value")
    unit = base.get("unitText")
    if not isinstance(unit, str) and isinstance(value, dict):
        # QuantitativeValue allows unitText on the inner value as well.
        unit = value.get("unitText")
    unit_text = unit if isinstance(unit, str) else None
    if isinstance(value, str):
        parsed = parse_salary(value)
        currency = base.get("currency")
        if parsed and isinstance(currency, str) and currency:
            return ParsedSalary(parsed.minimum, parsed.maximum, currency), unit_text
        if parsed:
            return parsed, unit_text
        value = None
    if isinstance(value, dict):
        currency = base.get("currency") or value.get("currency") or "SGD"
        minimum = _decimal(value.get("minValue", value.get("value")))
        maximum = _decimal(value.get("maxValue", value.get("value")))
    else:
        currency = base.get("currency") or "SGD"
        minimum = _decimal(value)
        maximum = minimum
    if minimum is None and maximum is None:
        return None, unit_text
    return ParsedSalary(minimum, maximum, str(currency)), unit_text


def _jsonld_location(value: Any) -> str | None:
    locations = value if isinstance(value, list) else [value]
    for location in locations:
        if not isinstance(location, dict):
            continue
        address = location.get("address")
        if isinstance(address, str):
            cleaned = _clean(address)
            if cleaned:
                return cleaned
        if not isinstance(address, dict):
            continue
        parts: list[str] = []
        for key in ("addressLocality", "addressRegion", "addressCountry"):
            part = address.get(key)
            if isinstance(part, dict):
                part = part.get("name")
            if isinstance(part, str) and part.strip():
                parts.append(part.strip())
        if parts:
            return ", ".join(parts)
    return None


def _jsonld_employment_type(value: Any) -> str | None:
    if isinstance(value, str):
        return _clean(value) or None
    if isinstance(value, list):
        items = [_clean(item) for item in value if isinstance(item, str) and item.strip()]
        return ", ".join(items) or None
    return None


def _strip_html(value: str) -> str:
    text = BeautifulSoup(value, "html.parser").get_text(" ")
    return _clean(text)[:MAX_DESCRIPTION_CHARS]


def _from_job_posting(node: dict[str, Any], source: str, page_url: str) -> CollectedPosting | None:
    title = _clean(node.get("title") if isinstance(node.get("title"), str) else "")
    raw_url = node.get("url")
    if not title or not isinstance(raw_url, str) or not raw_url:
        return None
    url = _absolute(page_url, raw_url)
    identifier = node.get("identifier")
    source_job_id: str | None = None
    if isinstance(identifier, dict):
        value = identifier.get("value")
        if isinstance(value, (str, int)) and str(value):
            source_job_id = str(value)
    elif isinstance(identifier, str) and identifier:
        source_job_id = identifier
    source_job_id = source_job_id or _job_id_from_url(url, source)
    organization = node.get("hiringOrganization")
    company: str | None = None
    if isinstance(organization, dict):
        name = organization.get("name")
        company = _clean(name) if isinstance(name, str) else None
    elif isinstance(organization, str):
        company = _clean(organization) or None
    salary, unit = _jsonld_salary(node)
    description = node.get("description")
    raw: dict[str, Any] = {}
    if unit:
        raw["salary_unit"] = unit
    if "datePosted" in node:
        raw["date_posted"] = node["datePosted"]
    return CollectedPosting(
        source=source,
        source_job_id=source_job_id,
        url=url,
        title=title,
        company=company,
        location=_jsonld_location(node.get("jobLocation")),
        salary_min=salary.minimum if salary else None,
        salary_max=salary.maximum if salary else None,
        currency=salary.currency if salary else None,
        employment_type=_jsonld_employment_type(node.get("employmentType")),
        posted_at=parse_datetime(
            node.get("datePosted") if isinstance(node.get("datePosted"), str) else None
        ),
        description=_strip_html(description) if isinstance(description, str) else None,
        raw=raw,
    )


def _parse_jsonld(soup: BeautifulSoup, source: str, page_url: str) -> list[CollectedPosting]:
    nodes = _json_ld_nodes(soup)
    postings: list[CollectedPosting] = []
    for node in nodes:
        if "JobPosting" in _types(node):
            posting = _from_job_posting(node, source, page_url)
            if posting is not None:
                postings.append(posting)
    if postings:
        return postings
    for node in nodes:
        if "ItemList" not in _types(node):
            continue
        items = node.get("itemListElement")
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            name = _clean(item.get("name") if isinstance(item.get("name"), str) else "")
            raw_url = item.get("url")
            if not raw_url and isinstance(item.get("item"), str):
                raw_url = item.get("item")
            if not name or not isinstance(raw_url, str) or not raw_url:
                continue
            url = _absolute(page_url, raw_url)
            postings.append(
                CollectedPosting(
                    source=source,
                    source_job_id=_job_id_from_url(url, source),
                    url=url,
                    title=name,
                    raw={"json_ld": "ItemList"},
                )
            )
    return postings


def _dedupe(postings: list[CollectedPosting]) -> list[CollectedPosting]:
    seen: set[str] = set()
    unique: list[CollectedPosting] = []
    for posting in postings:
        if not posting.title or not posting.url:
            continue
        key = posting.identity
        if key in seen:
            continue
        seen.add(key)
        unique.append(posting)
    return unique


def parse_listing_page(
    source: str,
    html: str,
    *,
    page_url: str,
    observed_at: datetime | None = None,
) -> list[CollectedPosting]:
    """Parse one source's listing HTML, falling back to JSON-LD when no cards match."""

    observed = observed_at or datetime.now(UTC)
    soup = BeautifulSoup(html, "html.parser")
    if source == "glassdoor":
        postings = _parse_glassdoor_cards(soup, page_url, observed)
    elif source == "linkedin":
        postings = _parse_linkedin_cards(soup, page_url, observed)
    else:
        raise ValueError(f"Unknown job market source: {source!r}")
    if not postings:
        postings = _parse_jsonld(soup, source, page_url)
    return _dedupe(postings)
