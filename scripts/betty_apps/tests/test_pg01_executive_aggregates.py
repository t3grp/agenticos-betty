"""PG01 Executive aggregates: the three grouped M1 queries, run against invented m1_* rows.

The queries come from scripts/betty/dashboard_tables.yaml and go through the importer's own check and describe steps,
so the test runs the text the importer runs. The source is a throwaway Postgres started from the local binaries
(initdb/pg_ctl). Stand-in source tables are created first; the m1_* tables come from fixtures/m1_source_schema.sql.
Every row is invented. The page manifest is checked against the real backend BindingRequest schema.

Run: BETTY_APPS_REQUIRE_PG=1 python -u -m pytest scripts/betty_apps/tests/test_pg01_executive_aggregates.py -v -rs
(needs initdb and pg_ctl on PATH).
"""

from __future__ import annotations

import importlib
import importlib.util
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
from collections.abc import Iterator
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from types import ModuleType
from typing import Any, NoReturn

import psycopg2
import pytest
import yaml
from psycopg2.extensions import cursor as PgCursor

HERE = Path(__file__).resolve().parent
APPS = HERE.parent
REPO = APPS.parent.parent
BACKEND = REPO / "backend"
IMPORTER = REPO / "scripts" / "betty" / "import_dashboard_tables.py"
DASHBOARD_YAML = REPO / "scripts" / "betty" / "dashboard_tables.yaml"
EXECUTIVE_YAML = APPS / "executive_tables.yaml"
BINDINGS = APPS / "pg01_executive_bindings.json"
FIXTURE_SQL = APPS / "fixtures" / "m1_source_schema.sql"

spec = importlib.util.spec_from_file_location("import_dashboard_tables", IMPORTER)
importer = importlib.util.module_from_spec(spec)
assert spec.loader is not None
# Registered before it runs: dataclasses look a module up in sys.modules when its annotations are strings.
sys.modules[spec.name] = importer
spec.loader.exec_module(importer)

ATTRITION = "agg_m1_attrition_retention"
HIRING = "agg_m1_hiring"
OFFER = "agg_m1_competitive_offer"
AGGREGATES = (ATTRITION, HIRING, OFFER)
COUNT_COLUMN = {ATTRITION: "headcount", HIRING: "hires", OFFER: "hires"}

# The columns the executive wrapper writes for the two table-backed bindings (test_load_executive_tables.py).
# Those tables are not read here, so these lists are the only check on their field names.
SCOPE_COLUMNS = {
    "country_code",
    "country",
    "default_scope_mode",
    "scope_basis",
    "source_headcount",
    "scoped_headcount",
    "excluded_headcount",
    "refreshed_at",
}
INSIGHT_COLUMNS = {
    "insight_card_id",
    "headline",
    "evidence_summary",
    "recommended_action",
    "confidence_label",
    "validation_status",
    "rbac_scope",
    "why_paths",
    "country_scope",
    "severity_score",
    "owner_email",
}

ATTRITION_FILE = "00000000-0000-4000-8000-00000000a001"
HIRING_FILE = "00000000-0000-4000-8000-00000000a002"
OFFER_OLD_FILE = "00000000-0000-4000-8000-00000000a003"
OFFER_NEW_FILE = "00000000-0000-4000-8000-00000000a004"

STUB_SOURCE_TABLES = """
create schema betty_workforce;
create table betty_workforce.source_files (
  source_file_id uuid primary key default gen_random_uuid(),
  source_file_name text not null,
  source_family text not null);
create table betty_workforce.raw_workbook_rows (
  raw_row_id uuid primary key default gen_random_uuid());
"""
SOURCE_FILES = [
    (ATTRITION_FILE, "synthetic-attrition-2026-03.xlsx", "m1_oaob_attrition"),
    (HIRING_FILE, "synthetic-hiring-2026-03.xlsx", "m1_oaob_attrition"),
    (OFFER_OLD_FILE, "synthetic-offers-2026-01.xlsx", "m1_oaob_attrition"),
    (OFFER_NEW_FILE, "synthetic-offers-2026-03.xlsx", "m1_oaob_attrition"),
]

ATTRITION_COLUMNS = (
    "country",
    "reinvention_partner",
    "management_level_group",
    "headcount",
    "voluntary_attrition_3m",
    "involuntary_attrition_3m",
    "kt_voluntary_attrition_3m",
    "source_file_id",
    "as_of_date",
)
ATTRITION_ROWS = [
    (
        "Singapore",
        "Ops",
        "L3",
        100,
        "0.05",
        "0.02",
        "0.01",
        ATTRITION_FILE,
        "2026-02-28",
    ),
    (
        "Singapore",
        "Ops",
        "L3",
        110,
        "0.05",
        "0.02",
        "0.01",
        ATTRITION_FILE,
        "2026-03-31",
    ),
    # The same key at the latest date: the higher id, this row, is the one kept.
    (
        "Singapore",
        "Ops",
        "L3",
        120,
        "0.06",
        "0.03",
        "0.02",
        ATTRITION_FILE,
        "2026-03-31",
    ),
    # A padded country name and a whitespace-only partner.
    (
        " Singapore ",
        "   ",
        "L4",
        40,
        "0.07",
        "0.01",
        "0.00",
        ATTRITION_FILE,
        "2026-03-31",
    ),
    # A blank level group.
    (
        "Singapore",
        "Sales",
        "",
        60,
        "0.08",
        "0.04",
        "0.03",
        ATTRITION_FILE,
        "2026-03-31",
    ),
    # Dropped: the table also holds 'Singapore' rows. Its 2026-04-30 date would otherwise be SG's latest.
    ("SG", "Ops", "L5", 999, "0.09", "0.05", "0.04", ATTRITION_FILE, "2026-04-30"),
    # Kept: no 'Thailand' row exists, so the code form counts. The newer date is TH's latest.
    ("TH", "Ops", "L3", 30, "0.04", "0.02", "0.01", ATTRITION_FILE, "2026-01-31"),
    ("TH", "Ops", "L3", 35, "0.04", "0.02", "0.01", ATTRITION_FILE, "2026-02-28"),
    # Outside the four mapped countries.
    ("Atlantis", "Ops", "L3", 5, "0.10", "0.10", "0.10", ATTRITION_FILE, "2026-03-31"),
]

HIRING_COLUMNS = ("country", "status", "hire_type", "source_file_id", "as_of_date")
HIRING_ROWS = [
    # An older snapshot: three rows that must not be counted.
    ("Singapore", "Offer accepted", "New hire", HIRING_FILE, "2026-02-28"),
    ("Singapore", "Offer accepted", "New hire", HIRING_FILE, "2026-02-28"),
    ("Singapore", "Offer accepted", "New hire", HIRING_FILE, "2026-02-28"),
    ("Singapore", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("Singapore", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("Singapore", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("Singapore", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("Singapore", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("Singapore", " ", "New hire", HIRING_FILE, "2026-03-31"),
    ("Singapore", "Offer accepted", "Transfer", HIRING_FILE, "2026-03-31"),
    ("Singapore", "Offer accepted", "", HIRING_FILE, "2026-03-31"),
    # No source file, so the inner join drops these five rows, and their 2026-04-30 date is not SG's latest.
    ("Singapore", "Offer accepted", "New hire", None, "2026-04-30"),
    ("Singapore", "Offer accepted", "New hire", None, "2026-04-30"),
    ("Singapore", "Offer accepted", "New hire", None, "2026-04-30"),
    ("Singapore", "Offer accepted", "New hire", None, "2026-04-30"),
    ("Singapore", "Offer accepted", "New hire", None, "2026-04-30"),
    # Four rows: a count under 5 is suppressed.
    ("MY", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("MY", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("MY", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("MY", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    # Dropped: the 'Singapore' rows exist, so these four 'SG' rows do not count.
    ("SG", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("SG", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("SG", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
    ("SG", "Offer accepted", "New hire", HIRING_FILE, "2026-03-31"),
]

OFFER_COLUMNS = (
    "management_level_group",
    "hires",
    "hires_at_market_competitive",
    "offer_acceptance_rate",
    "source_file_id",
    "as_of_date",
)
OFFER_ROWS = [
    # The older file is a superseded snapshot, so its rows are dropped, including level group L4.
    ("L3", 9, 4, "0.44", OFFER_OLD_FILE, "2026-01-31"),
    ("L4", 8, 3, "0.38", OFFER_OLD_FILE, "2026-01-31"),
    # L3 repeats in the newest file: the higher id, the second row, is the one kept.
    ("L3", 10, 6, "0.60", OFFER_NEW_FILE, "2026-03-31"),
    ("L3", 12, 7, "0.70", OFFER_NEW_FILE, "2026-03-31"),
    ("   ", 5, 2, "0.40", OFFER_NEW_FILE, "2026-03-31"),
    ("L5", 3, 1, "0.33", OFFER_NEW_FILE, "2026-03-31"),
]

RATE_CASES = [
    (Decimal("0.052"), Decimal("0.052")),
    (Decimal("5.2"), Decimal("0.052")),
    (Decimal("1"), Decimal("1")),
    (None, None),
]


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def required_postgres(message: str) -> NoReturn:
    """Skip locally when Postgres is absent; fail when BETTY_APPS_REQUIRE_PG is set (the checked run sets it)."""
    if os.environ.get("BETTY_APPS_REQUIRE_PG"):
        pytest.fail(message)
    pytest.skip(message)


def run_pg_tool(args: list[str]) -> None:
    """Run initdb or pg_ctl with its output discarded.

    pg_ctl start leaves a server process running that inherits the tool's output handles. A pipe among them makes
    subprocess.run wait until that server exits, so the output goes to DEVNULL. The server log is pg.log.
    """
    subprocess.run(
        args,
        check=True,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.STDOUT,
        timeout=120,
    )


@pytest.fixture(scope="session")
def pg_url() -> Iterator[str]:
    initdb, pg_ctl = shutil.which("initdb"), shutil.which("pg_ctl")
    if initdb is None or pg_ctl is None:
        required_postgres("Postgres binaries (initdb, pg_ctl) not on PATH")
    root = tempfile.mkdtemp(prefix="betty-apps-pg-")
    data, port = os.path.join(root, "data"), free_port()
    try:
        run_pg_tool([initdb, "-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8"])
        run_pg_tool(
            [
                pg_ctl,
                "-D",
                data,
                "-o",
                f"-p {port} -k {root} -c listen_addresses=127.0.0.1 -c fsync=off",
                "-l",
                os.path.join(root, "pg.log"),
                "-w",
                "start",
            ]
        )
        yield f"postgresql://postgres@127.0.0.1:{port}/postgres"
    finally:
        subprocess.run(
            [pg_ctl, "-D", data, "-m", "fast", "stop"],
            check=False,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.STDOUT,
            timeout=120,
        )
        shutil.rmtree(root, ignore_errors=True)


def insert_rows(
    cur: PgCursor, table: str, columns: tuple[str, ...], rows: list[tuple[Any, ...]]
) -> None:
    """Insert invented rows. The m1_* tables also need a sheet name and a row number, so both are numbered here."""
    names = (*columns, "sheet_name", "source_row_number")
    values = [(*row, "Synthetic", number) for number, row in enumerate(rows, start=1)]
    placeholders = ", ".join(["%s"] * len(names))
    cur.executemany(
        f"insert into betty_workforce.{table} ({', '.join(names)}) values ({placeholders})",
        values,
    )


@pytest.fixture(scope="session")
def seeded_url(pg_url: str) -> str:
    conn = psycopg2.connect(pg_url)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute(STUB_SOURCE_TABLES)
            cur.execute(FIXTURE_SQL.read_text(encoding="utf-8"))
            cur.executemany(
                "insert into betty_workforce.source_files (source_file_id, source_file_name, source_family) "
                "values (%s, %s, %s)",
                SOURCE_FILES,
            )
            insert_rows(
                cur, "m1_attrition_retention_fact", ATTRITION_COLUMNS, ATTRITION_ROWS
            )
            insert_rows(cur, "m1_oaob_hiring_fact", HIRING_COLUMNS, HIRING_ROWS)
            insert_rows(
                cur, "m1_oaob_market_competitive_offer", OFFER_COLUMNS, OFFER_ROWS
            )
    finally:
        conn.close()
    return pg_url


@dataclass(frozen=True)
class Aggregate:
    table: importer.SourceTable
    rows: list[dict[str, Any]]


def dashboard_config() -> dict[str, Any]:
    return yaml.safe_load(DASHBOARD_YAML.read_text(encoding="utf-8"))


def aggregate_entry(name: str) -> dict[str, Any]:
    return next(
        entry for entry in dashboard_config()["tables"] if entry["name"] == name
    )


def manifest_bindings() -> dict[str, dict[str, Any]]:
    return json.loads(BINDINGS.read_text(encoding="utf-8"))["bindings"]


def executive_prefix() -> str:
    return yaml.safe_load(EXECUTIVE_YAML.read_text(encoding="utf-8"))["prefix"]


def keyed(aggregate: Aggregate) -> dict[tuple[Any, ...], dict[str, Any]]:
    """Rows keyed by the importer's key columns. A repeated key is caught by the uniqueness test, not here."""
    return {
        tuple(row[column] for column in aggregate.table.key): row
        for row in aggregate.rows
    }


def query_rows(cur: PgCursor, name: str) -> list[dict[str, Any]]:
    cur.execute(aggregate_entry(name)["query"])
    columns = [column.name for column in cur.description]
    return [dict(zip(columns, values)) for values in cur.fetchall()]


@pytest.fixture(scope="session")
def aggregates(seeded_url: str) -> dict[str, Aggregate]:
    conn = psycopg2.connect(seeded_url)
    conn.set_session(readonly=True)
    try:
        results: dict[str, Aggregate] = {}
        with conn.cursor() as cur:
            for name in AGGREGATES:
                entry = aggregate_entry(name)
                table = importer.describe_query(cur, name, entry["query"], entry["key"])
                assert table is not None
                cur.execute(f"select * from {table.source}")
                columns = [column.name for column in cur.description]
                results[name] = Aggregate(
                    table, [dict(zip(columns, values)) for values in cur.fetchall()]
                )
        return results
    finally:
        conn.close()


def load_backend_artifact_schema() -> ModuleType:
    """The real backend binding schema, loaded without the package __init__ files.

    app/__init__.py reads the installed distribution's version, and app/schemas/__init__.py imports every schema
    module (some use Python 3.14 syntax). Both packages are registered by path so only artifact.py and the modules
    it imports run; the schema code itself is the backend's, unchanged.
    """
    for name, folder in (
        ("app", BACKEND / "app"),
        ("app.schemas", BACKEND / "app" / "schemas"),
    ):
        if name not in sys.modules:
            package = ModuleType(name)
            package.__path__ = [str(folder)]  # type: ignore[attr-defined]
            sys.modules[name] = package
    return importlib.import_module("app.schemas.artifact")


@pytest.mark.parametrize("name", AGGREGATES)
def test_an_aggregate_exposes_its_key_columns_and_an_integer_count(
    aggregates: dict[str, Aggregate], name: str
) -> None:
    table = aggregates[name].table
    columns = dict(table.columns)
    assert set(table.key) <= set(columns)
    assert columns[COUNT_COLUMN[name]] == "integer"


@pytest.mark.parametrize("name", AGGREGATES)
def test_an_aggregate_has_one_row_per_importer_identity(
    aggregates: dict[str, Aggregate], name: str
) -> None:
    aggregate = aggregates[name]
    assert aggregate.rows
    identities = [
        importer.external_id(row, aggregate.table.key, {}) for row in aggregate.rows
    ]
    assert len(set(identities)) == len(identities)


@pytest.mark.parametrize("name", AGGREGATES)
def test_each_aggregate_query_is_a_single_select(name: str) -> None:
    importer.check_query(
        name, aggregate_entry(name)["query"]
    )  # raises ValueError on a second statement


CAP = 1000
CAP_AS_OF = "2026-03-31"


def distinct_group_rows(
    name: str, count: int
) -> tuple[str, tuple[str, ...], list[tuple[Any, ...]]]:
    """Rows that give the aggregate `count` distinct groups, all at one as-of date."""
    if name == ATTRITION:
        rows = [
            (
                "Singapore",
                f"Partner {n:04d}",
                "Level A",
                10,
                0.01,
                0.01,
                0.01,
                ATTRITION_FILE,
                CAP_AS_OF,
            )
            for n in range(count)
        ]
        return "m1_attrition_retention_fact", ATTRITION_COLUMNS, rows
    if name == HIRING:
        rows = [
            ("Singapore", f"Status {n:04d}", "New hire", HIRING_FILE, CAP_AS_OF)
            for n in range(count)
        ]
        return "m1_oaob_hiring_fact", HIRING_COLUMNS, rows
    rows = [
        (f"Level {n:04d}", 1, 1, "0.50", OFFER_NEW_FILE, CAP_AS_OF)
        for n in range(count)
    ]
    return "m1_oaob_market_competitive_offer", OFFER_COLUMNS, rows


def load_only_these_rows(cur: PgCursor, name: str, count: int) -> None:
    """Empty the aggregate's table inside the test's transaction, then load `count` groups.

    Seeded rows from other countries sit at their own latest dates and would add to the count, so they
    must go. The caller rolls the transaction back.
    """
    table_name, columns, rows = distinct_group_rows(name, count)
    cur.execute(f"delete from betty_workforce.{table_name}")
    insert_rows(cur, table_name, columns, rows)


@pytest.mark.parametrize("name", AGGREGATES)
def test_an_aggregate_at_the_cap_returns_exactly_one_thousand_groups(
    seeded_url: str, name: str
) -> None:
    entry = aggregate_entry(name)
    conn = psycopg2.connect(seeded_url)
    try:
        with conn.cursor() as cur:
            load_only_these_rows(cur, name, CAP)
            table = importer.describe_query(cur, name, entry["query"], entry["key"])
            assert table is not None
            importer.classify(cur, table)
            assert table.rows == CAP
    finally:
        conn.rollback()
        conn.close()


@pytest.mark.parametrize("name", AGGREGATES)
def test_an_aggregate_over_the_cap_fails_the_importer_rather_than_dropping_groups(
    seeded_url: str, name: str
) -> None:
    entry = aggregate_entry(name)
    conn = psycopg2.connect(seeded_url)
    try:
        with conn.cursor() as cur:
            load_only_these_rows(cur, name, CAP + 1)
            table = importer.describe_query(cur, name, entry["query"], entry["key"])
            assert table is not None
            with pytest.raises(psycopg2.Error, match="over 1000 groups: 1001"):
                importer.classify(cur, table)
    finally:
        conn.rollback()
        conn.close()


def test_attrition_keeps_each_countrys_own_latest_as_of_date(
    aggregates: dict[str, Aggregate],
) -> None:
    rows = aggregates[ATTRITION].rows
    assert {row["as_of_date"] for row in rows if row["country_code"] == "SG"} == {
        "2026-03-31"
    }
    assert {row["as_of_date"] for row in rows if row["country_code"] == "TH"} == {
        "2026-02-28"
    }


def test_attrition_drops_a_country_code_row_once_its_country_name_is_present(
    aggregates: dict[str, Aggregate],
) -> None:
    assert 999 not in {row["headcount"] for row in aggregates[ATTRITION].rows}


def test_attrition_keeps_a_country_code_row_when_no_name_row_exists(
    aggregates: dict[str, Aggregate],
) -> None:
    assert keyed(aggregates[ATTRITION])[("TH", "Ops", "L3")]["headcount"] == 35


def test_attrition_drops_a_country_outside_the_mapping(
    aggregates: dict[str, Aggregate],
) -> None:
    assert {row["country_code"] for row in aggregates[ATTRITION].rows} == {"SG", "TH"}


def test_attrition_labels_a_whitespace_only_partner_as_total(
    aggregates: dict[str, Aggregate],
) -> None:
    assert keyed(aggregates[ATTRITION])[("SG", "Total", "L4")]["headcount"] == 40


def test_attrition_labels_a_blank_level_group_as_total(
    aggregates: dict[str, Aggregate],
) -> None:
    assert keyed(aggregates[ATTRITION])[("SG", "Sales", "Total")]["headcount"] == 60


def test_attrition_keeps_the_higher_id_row_when_a_key_repeats_at_the_latest_date(
    aggregates: dict[str, Aggregate],
) -> None:
    row = keyed(aggregates[ATTRITION])[("SG", "Ops", "L3")]
    assert row["headcount"] == 120
    assert row["voluntary_attrition_3m"] == Decimal("0.06")


def test_hiring_takes_the_latest_as_of_date_of_each_country(
    aggregates: dict[str, Aggregate],
) -> None:
    assert {row["as_of_date"] for row in aggregates[HIRING].rows} == {"2026-03-31"}


def test_hiring_counts_only_sourced_rows_at_the_latest_date(
    aggregates: dict[str, Aggregate],
) -> None:
    rows = aggregates[HIRING].rows
    # Only the five-row SG cell is shown. Four cells hold fewer than five rows and are suppressed.
    assert sum(row["hires"] for row in rows if row["hires"] is not None) == 5
    assert len(rows) == 5


def test_hiring_drops_a_country_code_row_once_its_country_name_is_present(
    aggregates: dict[str, Aggregate],
) -> None:
    assert keyed(aggregates[HIRING])[("SG", "Offer accepted", "New hire")]["hires"] == 5


def test_hiring_labels_a_blank_status_or_hire_type_as_unclassified(
    aggregates: dict[str, Aggregate],
) -> None:
    # A count of 1 is suppressed, so these checks prove the row exists under the Unclassified key.
    lookup = keyed(aggregates[HIRING])
    assert lookup[("SG", "Unclassified", "New hire")]["hires"] is None
    assert lookup[("SG", "Offer accepted", "Unclassified")]["hires"] is None


def test_hiring_keeps_a_country_code_row_when_no_name_row_exists(
    aggregates: dict[str, Aggregate],
) -> None:
    assert ("MY", "Offer accepted", "New hire") in keyed(aggregates[HIRING])


def test_hiring_suppresses_a_count_under_five_and_shows_five(
    aggregates: dict[str, Aggregate],
) -> None:
    lookup = keyed(aggregates[HIRING])
    assert lookup[("MY", "Offer accepted", "New hire")]["hires"] is None
    assert lookup[("SG", "Offer accepted", "New hire")]["hires"] == 5


def test_offers_use_only_the_newest_source_file(
    aggregates: dict[str, Aggregate],
) -> None:
    rows = aggregates[OFFER].rows
    assert {row["management_level_group"] for row in rows} == {"L3", "Total", "L5"}
    assert {row["as_of_date"] for row in rows} == {"2026-03-31"}


def test_offers_keep_the_higher_id_row_when_a_level_group_repeats(
    aggregates: dict[str, Aggregate],
) -> None:
    row = keyed(aggregates[OFFER])[("SG", "L3")]
    assert row["hires"] == 12
    assert row["hires_at_market_competitive"] == 7
    assert row["offer_acceptance_rate"] == Decimal("0.70")


@pytest.mark.parametrize(("raw", "expected"), RATE_CASES)
def test_attrition_rates_only_convert_percent_values_above_one(
    seeded_url: str, raw: Decimal | None, expected: Decimal | None
) -> None:
    conn = psycopg2.connect(seeded_url)
    try:
        with conn.cursor() as cur:
            label = f"Rate {raw}"
            insert_rows(
                cur,
                "m1_attrition_retention_fact",
                ATTRITION_COLUMNS,
                [("Singapore", label, "Rate", 10, raw, raw, raw, ATTRITION_FILE, "2026-03-31")],
            )
            row = next(
                row
                for row in query_rows(cur, ATTRITION)
                if row["reinvention_partner"] == label
            )
            assert row["voluntary_attrition_3m"] == expected
            assert row["involuntary_attrition_3m"] == expected
            assert row["kt_voluntary_attrition_3m"] == expected
    finally:
        conn.rollback()
        conn.close()


@pytest.mark.parametrize(("raw", "expected"), RATE_CASES)
def test_offer_rate_only_converts_percent_values_above_one(
    seeded_url: str, raw: Decimal | None, expected: Decimal | None
) -> None:
    conn = psycopg2.connect(seeded_url)
    try:
        with conn.cursor() as cur:
            label = f"Rate {raw}"
            insert_rows(
                cur,
                "m1_oaob_market_competitive_offer",
                OFFER_COLUMNS,
                [(label, 10, 6, raw, OFFER_NEW_FILE, "2026-03-31")],
            )
            row = next(
                row
                for row in query_rows(cur, OFFER)
                if row["management_level_group"] == label
            )
            assert row["offer_acceptance_rate"] == expected
    finally:
        conn.rollback()
        conn.close()


def test_offers_are_labelled_singapore_only(aggregates: dict[str, Aggregate]) -> None:
    assert {row["country_code"] for row in aggregates[OFFER].rows} == {"SG"}


def test_offers_label_a_blank_level_group_as_total(
    aggregates: dict[str, Aggregate],
) -> None:
    assert keyed(aggregates[OFFER])[("SG", "Total")]["hires"] == 5


def test_the_page_binds_at_most_five_tables() -> None:
    assert len(manifest_bindings()) <= 5


def test_every_binding_reads_at_most_one_thousand_records() -> None:
    assert all(binding["limit"] <= 1000 for binding in manifest_bindings().values())


def test_every_binding_validates_against_the_backend_binding_schema() -> None:
    artifact = load_backend_artifact_schema()
    for name, binding in manifest_bindings().items():
        request = artifact.BindingRequest.model_validate(
            binding
        )  # raises on a shape the backend refuses
        assert request.table == binding["table"], name
        assert request.limit == binding["limit"], name


def test_no_binding_filters_rows_so_the_page_shows_the_owners_full_scope() -> None:
    assert all("filters" not in binding for binding in manifest_bindings().values())


def test_no_binding_reads_owner_email_or_internal_notes() -> None:
    read = {
        column
        for binding in manifest_bindings().values()
        for column in binding["fields"].values()
    }
    assert not read & {"owner_email", "internal_note"}


def test_each_aggregate_binding_reads_fields_the_importer_writes(
    aggregates: dict[str, Aggregate],
) -> None:
    bindings = manifest_bindings()
    prefix = dashboard_config()["prefix"]
    for name in AGGREGATES:
        binding = bindings[name]
        assert binding["table"] == prefix + name
        written = {
            importer.label_of(column) for column, _ in aggregates[name].table.columns
        }
        assert set(binding["fields"].values()) <= written, name
        assert binding["sort"]["by"] in written, name


def test_the_scope_binding_reads_only_the_columns_the_scope_rollup_writes() -> None:
    binding = manifest_bindings()["scope_rollup"]
    assert binding["table"] == executive_prefix() + "dashboard_workforce_scope_rollup"
    assert set(binding["fields"].values()) <= SCOPE_COLUMNS


def test_the_insight_binding_reads_only_the_columns_the_insight_stream_writes() -> None:
    binding = manifest_bindings()["insight_cards"]
    assert binding["table"] == executive_prefix() + "insight_card_stream"
    assert set(binding["fields"].values()) <= INSIGHT_COLUMNS
    assert binding["sort"]["by"] in INSIGHT_COLUMNS
