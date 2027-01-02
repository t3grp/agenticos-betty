"""Parsing Glassdoor and LinkedIn Singapore listing pages into canonical postings."""

import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest

from app.services.job_market import parser
from app.services.job_market.parser import (
    CollectedPosting,
    parse_age,
    parse_datetime,
    parse_listing_page,
    parse_salary,
)
from app.services.job_market.sources import SOURCES, source_definition

FIXTURES = Path(__file__).parent / "fixtures" / "job_market"
OBSERVED = datetime(2026, 12, 31, 12, 0, tzinfo=UTC)
GLASSDOOR_URL = "https://www.glassdoor.sg/Job/singapore-jobs-SRCH_IL.0,9_IC3235921.htm"
LINKEDIN_URL = "https://www.linkedin.com/jobs/search?location=Singapore&geoId=102454443"


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class TestSalaryParsing:
    @pytest.mark.parametrize(
        ("text", "minimum", "maximum", "currency"),
        [
            ("$83K - $100K (Glassdoor Est.)", "83000.00", "100000.00", "SGD"),
            ("S$5,000 - S$7,000 a month", "5000.00", "7000.00", "SGD"),
            ("Up to $9,000 a month", None, "9000.00", "SGD"),
            ("From S$4,500 a month", "4500.00", None, "SGD"),
            ("US$120,000 a year", "120000.00", "120000.00", "USD"),
            ("£40,000 - £50,000", "40000.00", "50000.00", "GBP"),
            ("€3.5K - €4.2K", "3500.00", "4200.00", "EUR"),
            ("$100 - $90", "90.00", "100.00", "SGD"),
        ],
    )
    def test_ranges_currencies_and_one_sided_pay(
        self,
        text: str,
        minimum: str | None,
        maximum: str | None,
        currency: str,
    ):
        salary = parse_salary(text)
        assert salary is not None
        assert salary.minimum == (Decimal(minimum) if minimum else None)
        assert salary.maximum == (Decimal(maximum) if maximum else None)
        assert salary.currency == currency

    @pytest.mark.parametrize("text", ["", "Competitive salary", "$ - ", "$abc"])
    def test_text_without_an_amount_is_no_salary(self, text: str):
        assert parse_salary(text) is None

    def test_a_bad_amount_after_a_valid_one_is_ignored(self):
        salary = parse_salary("$1,000 - $abc")
        assert salary is not None
        assert salary.minimum == salary.maximum == Decimal("1000.00")

    def test_invalid_amounts_are_rejected(self, monkeypatch: pytest.MonkeyPatch):
        assert parser._money("not-a-number", None) is None
        monkeypatch.setattr(parser, "_money", lambda *_: None)
        assert parse_salary("$5,000 - $6,000") is None

    def test_decimal_conversion_rejects_non_numbers(self):
        assert parser._decimal(True) is None
        assert parser._decimal(None) is None
        assert parser._decimal("not a number") is None
        assert parser._decimal("1,234.5") == Decimal("1234.50")


class TestHelpers:
    def test_job_ids_from_urls(self):
        assert parser._job_id_from_url("https://example.test/x", "indeed") is None
        assert (
            parser._job_id_from_url("https://www.linkedin.com/jobs/view/abc-999", "linkedin")
            == "999"
        )
        assert parser._job_id_from_url("https://example.test/x", "linkedin") is None
        assert parser._job_id_from_url("https://www.glassdoor.sg/x?jl=77", "glassdoor") == "77"
        assert parser._job_id_from_url("https://www.glassdoor.sg/x", "glassdoor") is None

    def test_dedupe_drops_postings_without_a_title_or_url(self):
        kept = CollectedPosting(
            source="glassdoor", source_job_id="1", url="https://x.test/a", title="A"
        )
        no_title = CollectedPosting(
            source="glassdoor", source_job_id="2", url="https://x.test/b", title=""
        )
        no_url = CollectedPosting(source="glassdoor", source_job_id="3", url="", title="B")
        assert parser._dedupe([no_title, no_url, kept]) == [kept]

    def test_known_sources_resolve_by_key(self):
        assert source_definition("glassdoor") is SOURCES["glassdoor"]
        assert source_definition("indeed") is None


class TestDates:
    def test_iso_timestamp_with_z_and_offsetless_date(self):
        assert parse_datetime("2026-12-20T08:00:00Z") == datetime(2026, 12, 20, 8, tzinfo=UTC)
        assert parse_datetime("2026-12-20") == datetime(2026, 12, 20, tzinfo=UTC)

    @pytest.mark.parametrize("value", [None, "", "not-a-date"])
    def test_unparseable_dates_are_none(self, value: str | None):
        assert parse_datetime(value) is None

    @pytest.mark.parametrize(
        ("text", "delta"),
        [
            ("just posted", timedelta()),
            ("Today", timedelta()),
            ("new", timedelta()),
            ("5h", timedelta(hours=5)),
            ("3d", timedelta(days=3)),
            ("30d+", timedelta(days=30)),
            ("2w", timedelta(weeks=2)),
            ("1mo", timedelta(days=30)),
        ],
    )
    def test_relative_ages_become_dates(self, text: str, delta: timedelta):
        assert parse_age(text, OBSERVED) == OBSERVED - delta

    @pytest.mark.parametrize("text", ["", "recently", "3 years ago"])
    def test_unknown_ages_are_none(self, text: str):
        assert parse_age(text, OBSERVED) is None


class TestGlassdoorCards:
    def test_cards_carry_every_canonical_field(self):
        postings = parse_listing_page(
            "glassdoor",
            _fixture("glassdoor_sg.html"),
            page_url=GLASSDOOR_URL,
            observed_at=OBSERVED,
        )
        assert [posting.title for posting in postings] == [
            "R&D Process Engineer (Thin Film)",
            "Veterinary Technician",
            "Biotechnologist",
            "No Id Role",
        ]
        first = postings[0]
        assert first.source == "glassdoor"
        assert first.source_job_id == "1010114198226"
        assert first.url.startswith("https://www.glassdoor.sg/job-listing/")
        assert first.company == "Applied Materials"
        assert first.location == "Singapore"
        assert first.salary_min == Decimal("83000.00")
        assert first.salary_max == Decimal("100000.00")
        assert first.currency == "SGD"
        assert first.posted_at == OBSERVED - timedelta(days=3)
        assert first.raw == {
            "salary_text": "$83K - $100K (Glassdoor Est.)",
            "age_text": "3d",
        }

        second = postings[1]
        assert second.url.startswith("https://www.glassdoor.sg/job-listing/")
        assert second.salary_min is None
        assert second.posted_at == OBSERVED - timedelta(days=30)
        assert second.raw == {"age_text": "30d+"}

        # A nested card row finds the data-jobid on its ancestor row.
        assert postings[2].source_job_id == "1000000000001"
        assert postings[2].posted_at == OBSERVED
        # No data-jobid falls back to the ?jl= query parameter.
        assert postings[3].source_job_id == "1000000000002"
        assert postings[3].salary_min == Decimal("5000.00")
        assert postings[3].salary_max == Decimal("7000.00")
        assert postings[3].posted_at == OBSERVED - timedelta(hours=5)

    def test_empty_search_results_are_an_empty_list(self):
        assert parse_listing_page("glassdoor", "<html></html>", page_url=GLASSDOOR_URL) == []

    def test_rows_without_a_usable_title_link_are_skipped(self):
        html = """<html><body><ul>
        <li data-test="jobListing"><div data-test="job-card-wrapper">
          <span data-test="emp-location">Singapore</span></div></li>
        <li data-test="jobListing"><span data-test="job-title">No anchor</span></li>
        <li data-test="jobListing"><a data-test="job-title" href="/job/empty-title">   </a></li>
        <li data-test="jobListing"><a data-test="job-title" href="">Empty href</a></li>
        </ul></body></html>"""
        assert parse_listing_page("glassdoor", html, page_url=GLASSDOOR_URL) == []


class TestLinkedinCards:
    def test_cards_carry_every_canonical_field(self):
        postings = parse_listing_page(
            "linkedin",
            _fixture("linkedin_sg.html"),
            page_url=LINKEDIN_URL,
            observed_at=OBSERVED,
        )
        assert [posting.title for posting in postings] == [
            "Data Analyst",
            "Senior Data Engineer",
            "Product Analyst",
        ]
        first = postings[0]
        assert first.source == "linkedin"
        assert first.source_job_id == "3847123456"
        assert first.url == "https://www.linkedin.com/jobs/view/data-analyst-at-acme-3847123456"
        assert first.company == "Acme Pte Ltd"
        assert first.location == "Singapore, Singapore"
        assert first.salary_min == Decimal("5000.00")
        assert first.salary_max == Decimal("7000.00")
        assert first.currency == "SGD"
        assert first.posted_at == datetime(2026, 12, 30, tzinfo=UTC)
        assert first.raw == {"salary_text": "S$5,000 - S$7,000 a month", "age_text": "2 days ago"}

        second = postings[1]
        assert second.source_job_id == "3999000111"
        assert second.company == "Globex"
        assert second.salary_min is None
        assert second.salary_max == Decimal("9000.00")
        assert second.posted_at == OBSERVED - timedelta(hours=5)

        third = postings[2]
        assert third.source_job_id == "4000000001"
        assert third.company == "Initech"
        # A duplicate card for a job already seen is dropped.
        assert len(postings) == 3
        assert third.posted_at == OBSERVED

    def test_cards_without_usable_links_or_titles_are_skipped(self):
        html = """<html><body><ul>
        <li class="base-search-card"><a class="base-card__full-link" href="">No href</a></li>
        <li class="base-search-card"><a class="base-card__full-link">No attribute</a></li>
        <li class="base-search-card"><a class="base-card__full-link" href="/jobs/view/x-123"></a>
        </li>
        </ul></body></html>"""
        assert parse_listing_page("linkedin", html, page_url=LINKEDIN_URL) == []


def _job_posting_html() -> str:
    payload = {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "BreadcrumbList"},
            {
                "@type": ["JobPosting", "Thing"],
                "title": "Staff Data Engineer",
                "datePosted": "2026-12-20T08:00:00Z",
                "employmentType": ["FULL_TIME", "CONTRACTOR"],
                "hiringOrganization": {"@type": "Organization", "name": "Example Corp"},
                "jobLocation": {
                    "@type": "Place",
                    "address": {
                        "@type": "PostalAddress",
                        "addressLocality": "Singapore",
                        "addressRegion": "Central Singapore",
                        "addressCountry": {"name": "SG"},
                    },
                },
                "baseSalary": {
                    "@type": "MonetaryAmount",
                    "currency": "SGD",
                    "value": {
                        "@type": "QuantitativeValue",
                        "minValue": 120000,
                        "maxValue": 160000,
                        "unitText": "YEAR",
                    },
                },
                "description": "<p>Build and run pipelines.</p>",
                "identifier": {"@type": "PropertyValue", "value": 999},
                "url": "https://www.linkedin.com/jobs/view/staff-data-engineer-999",
            },
        ],
    }
    return f"""
    <html><head>
      <script type="application/ld+json">{json.dumps(payload)}</script>
      <script type="application/ld+json">not json</script>
      <script type="application/ld+json">42</script>
      <script type="application/ld+json">"a scalar string"</script>
      <script type="application/ld+json">   </script>
    </head><body></body></html>
    """


class TestJsonLd:
    def test_job_posting_detail_page_keeps_rich_fields(self):
        postings = parse_listing_page(
            "linkedin", _job_posting_html(), page_url=LINKEDIN_URL, observed_at=OBSERVED
        )
        assert len(postings) == 1
        posting = postings[0]
        assert posting.title == "Staff Data Engineer"
        assert posting.source_job_id == "999"
        assert posting.company == "Example Corp"
        assert posting.location == "Singapore, Central Singapore, SG"
        assert posting.salary_min == Decimal("120000.00")
        assert posting.salary_max == Decimal("160000.00")
        assert posting.currency == "SGD"
        assert posting.employment_type == "FULL_TIME, CONTRACTOR"
        assert posting.posted_at == datetime(2026, 12, 20, 8, tzinfo=UTC)
        assert posting.description == "Build and run pipelines."
        assert posting.raw == {"salary_unit": "YEAR", "date_posted": "2026-12-20T08:00:00Z"}

    def test_variants_of_json_ld_fields(self):
        postings_json = [
            {
                "@type": "JobPosting",
                "title": "String salary",
                "url": "/job/1",
                "baseSalary": "$5,000 a month",
                "employmentType": "PART_TIME",
                "hiringOrganization": "Single Org",
                "jobLocation": [{"address": "Singapore"}],
                "identifier": "abc",
            },
            {
                "@type": "JobPosting",
                "title": "No currency in value",
                "url": "/job/2",
                "baseSalary": {"value": {"minValue": "4000", "maxValue": "6000"}},
                "jobLocation": [{"address": {"addressLocality": "Singapore"}}, "ignored"],
                "employmentType": 7,
                "description": "plain text",
            },
            {
                "@type": "JobPosting",
                "title": "Currency beside string value",
                "url": "/job/3",
                "baseSalary": {"currency": "USD", "value": "$9,000 a month"},
                "jobLocation": "not a place",
            },
            {
                "@type": "JobPosting",
                "title": "Numeric salary",
                "url": "/job/4",
                "baseSalary": {"value": 5000},
                "jobLocation": {"address": {"addressRegion": "Central"}},
            },
            {
                "@type": "JobPosting",
                "title": "No salary",
                "url": "/job/5",
                "baseSalary": 123,
                "identifier": {"value": ""},
                "datePosted": 20261220,
            },
            {
                "@type": "JobPosting",
                "title": "Unparseable string salary",
                "url": "/job/6",
                "baseSalary": {"value": "not money", "unitText": "MONTH"},
            },
            {"@type": "JobPosting", "title": "", "url": "/job/7"},
            {"@type": "JobPosting", "title": "No url"},
            {"@type": 5, "title": "Wrong type", "url": "/job/8"},
            {
                "@type": "JobPosting",
                "title": "String salary without a currency",
                "url": "/job/9",
                "baseSalary": {"value": "$5,000 a month", "unitText": "MONTH"},
                "jobLocation": [
                    {"address": "   "},
                    {"address": {}},
                    {"address": {"addressLocality": "   "}},
                    "ignored",
                ],
                "identifier": {"value": ""},
            },
            {
                "@type": "JobPosting",
                "title": "Nonsense numeric salary",
                "url": "/job/10",
                "baseSalary": {
                    "currency": "SGD",
                    "value": {"minValue": "not a number", "maxValue": "also bad"},
                    "unitText": "YEAR",
                },
            },
        ]
        html = (
            "<html><head><script type='application/ld+json'>"
            + json.dumps(postings_json)
            + "</script></head><body></body></html>"
        )
        postings = parse_listing_page("glassdoor", html, page_url=GLASSDOOR_URL)
        assert [posting.title for posting in postings] == [
            "String salary",
            "No currency in value",
            "Currency beside string value",
            "Numeric salary",
            "No salary",
            "Unparseable string salary",
            "String salary without a currency",
            "Nonsense numeric salary",
        ]
        first, second, third, fourth, fifth, sixth, seventh, eighth = postings
        assert first.salary_min == first.salary_max == Decimal("5000.00")
        assert first.location == "Singapore"
        assert first.employment_type == "PART_TIME"
        assert first.company == "Single Org"
        assert first.source_job_id == "abc"
        assert second.salary_min == Decimal("4000.00")
        assert second.salary_max == Decimal("6000.00")
        assert second.currency == "SGD"
        assert second.location == "Singapore"
        assert second.employment_type is None
        assert third.currency == "USD"
        assert third.location is None
        assert fourth.salary_min == fourth.salary_max == Decimal("5000.00")
        assert fourth.location == "Central"
        assert fifth.salary_min is None
        assert fifth.posted_at is None
        assert sixth.salary_min is None
        assert sixth.raw == {"salary_unit": "MONTH"}
        assert seventh.salary_min == Decimal("5000.00")
        assert seventh.salary_max == Decimal("5000.00")
        assert seventh.currency == "SGD"
        assert seventh.raw == {"salary_unit": "MONTH"}
        # Every jobLocation entry was unusable, so no location is recorded.
        assert seventh.location is None
        assert eighth.salary_min is None
        assert eighth.salary_max is None
        assert eighth.currency is None
        assert eighth.raw == {"salary_unit": "YEAR"}
        # Job URLs resolve against the listing page and ids fall back to the URL.
        assert first.url == "https://www.glassdoor.sg/job/1"
        assert first.source_job_id == "abc"

    def test_item_list_is_the_fallback_when_cards_are_absent(self):
        item_list = {
            "@context": "https://schema.org",
            "@type": "ItemList",
            "itemListElement": [
                {
                    "@type": "ListItem",
                    "position": 1,
                    "name": "Role One",
                    "url": "https://www.glassdoor.sg/job-listing/role-one-JV_IC1_KO0,8_KE9,10.htm?jl=111",
                },
                {"@type": "ListItem", "name": "Role Two", "item": "/job-listing/role-two?jl=222"},
                "not a dict",
                {"name": "No URL"},
                {"url": "https://example.test/no-title"},
            ],
        }
        other = {"@type": "ItemList", "itemListElement": "not a list"}
        html = (
            "<html><head><script type='application/ld+json'>"
            + json.dumps([item_list, other])
            + "</script></head><body></body></html>"
        )
        postings = parse_listing_page("glassdoor", html, page_url=GLASSDOOR_URL)
        assert [posting.title for posting in postings] == ["Role One", "Role Two"]
        assert postings[0].source_job_id == "111"
        assert postings[0].url.startswith("https://www.glassdoor.sg/job-listing/role-one")
        assert postings[1].source_job_id == "222"
        assert postings[1].url == "https://www.glassdoor.sg/job-listing/role-two?jl=222"
        assert postings[1].raw == {"json_ld": "ItemList"}

    def test_listing_with_only_non_job_json_ld_is_empty(self):
        html = '<script type="application/ld+json">{"@type": "Organization", "name": "x"}</script>'
        assert parse_listing_page("linkedin", html, page_url=LINKEDIN_URL) == []
        assert parse_listing_page("linkedin", "<html></html>", page_url=LINKEDIN_URL) == []


class TestIdentity:
    def test_dedupe_key_prefers_the_board_id_over_the_url(self):
        with_id = CollectedPosting(
            source="linkedin", source_job_id="42", url="https://x.test/a", title="A"
        )
        without_id = CollectedPosting(
            source="linkedin", source_job_id=None, url="https://x.test/a", title="A"
        )
        other = CollectedPosting(
            source="linkedin", source_job_id="43", url="https://x.test/a", title="A"
        )
        assert with_id.identity == "42"
        assert without_id.identity == "https://x.test/a"
        assert with_id.dedupe_key != other.dedupe_key
        assert len(with_id.dedupe_key) == 64

    def test_unknown_source_is_a_value_error(self):
        with pytest.raises(ValueError, match="Unknown job market source"):
            parse_listing_page("indeed", "<html></html>", page_url="https://indeed.test")
