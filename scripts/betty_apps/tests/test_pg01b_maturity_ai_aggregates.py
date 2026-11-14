"""PG01b Maturity and AI first: the AI reference aggregate, run against invented reference datasets.

The query comes from scripts/betty/dashboard_tables.yaml and goes through the importer's own check and describe steps,
so the test runs the text the importer runs. The source is a throwaway Postgres started from the local binaries
(initdb/pg_ctl). The reference_datasets table comes from fixtures/reference_datasets_schema.sql; every payload here is
invented. The page manifest is checked against the real backend BindingRequest schema.

Run: BETTY_APPS_REQUIRE_PG=1 python -u -m pytest scripts/betty_apps/tests/test_pg01b_maturity_ai_aggregates.py -v -rs
(needs initdb and pg_ctl on PATH).
"""

from __future__ import annotations

import importlib
import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
from collections import Counter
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
BINDINGS = APPS / "pg01b_maturity_ai_bindings.json"
FIXTURE_SQL = APPS / "fixtures" / "reference_datasets_schema.sql"

spec = importlib.util.spec_from_file_location("import_dashboard_tables", IMPORTER)
importer = importlib.util.module_from_spec(spec)
assert spec.loader is not None
# Registered before it runs: dataclasses look a module up in sys.modules when its annotations are strings.
sys.modules[spec.name] = importer
spec.loader.exec_module(importer)

AI_REFERENCE = "agg_m1_ai_reference"
MATURITY = "m1.ai-maturity-assessment"
INSIGHTS = "m1.ai-insights"
FIRST_QUESTIONS = "m1.ai-first-questions"
CAP = 1000


def dimension(
    key: str, trend: str, confidence: str, level: int, gap: bool
) -> dict[str, Any]:
    return {
        "key": key,
        "trend": trend,
        "confidence": confidence,
        "currentLevel": level,
        "priorityGap": gap,
    }


# Active payloads for AA and BB. The keys are the ones the query reads. Every value is invented.
AA_MATURITY = {
    "dimensions": [
        dimension("Dimension one", "up", "High", 3, False),
        dimension("Dimension two", "down", "Low", 2, True),
    ]
}
AA_INSIGHTS = {
    "columns": [
        {
            "key": "literacy",
            "title": "01 Literacy one",
            "listTitle": "Literacy programmes one",
            "metrics": [{"label": "Completions one", "value": "1,200"}],
            "bars": [
                {"label": "Bar one", "text": "12%", "value": 12},
                {"label": "Bar two", "text": "30%", "value": 30},
            ],
            "list": ["Literacy list one", "Literacy list two"],
        },
        {
            "key": "adoption",
            "title": "02 Adoption one",
            "listTitle": "Breakout tools one",
            "metrics": [
                {"label": "Users one", "value": "500"},
                {"label": "Users two", "value": "80"},
            ],
            "bars": [{"label": "Bar three", "text": "40%", "value": 40}],
            "list": ["Adoption list one"],
        },
    ],
    "working": [{"title": "Working one"}],
    "fixing": [{"title": "Fixing one"}],
    "dumbbellSteps": [
        {"name": "Step one", "label": "5%", "pct": 5, "note": "Dumbbell note one"},
        {"name": "Step two", "label": "46%", "pct": 46, "note": "Dumbbell note two"},
    ],
    "literacyProgrammes": [
        {"label": "Programme one", "value": 300},
        {"label": "Programme two", "value": 120},
    ],
    "fluencyProgrammes": [{"label": "Programme three", "value": 80}],
}
AA_FIRST_QUESTIONS = {
    "statements": [
        {
            "q": "Statement one question?",
            "betty": "betty_metric_one",
            "dim": "Dimension area one",
            "confidence": 72,
            "gap": True,
            "sources": "both",
        },
        {
            "q": "Statement two question?",
            "betty": "betty_metric_two",
            "dim": "Dimension area two",
            "confidence": 55,
            "gap": False,
            "sources": "int",
        },
    ]
}
BB_MATURITY = {"dimensions": [dimension("Dimension one", "flat", "Medium", 4, False)]}
BB_INSIGHTS = {
    "columns": [
        {
            "key": "literacy",
            "title": "01 Literacy BB",
            "listTitle": "Literacy programmes BB",
            "metrics": [{"label": "Completions BB", "value": "90"}],
            "bars": [{"label": "Bar BB", "text": "8%", "value": 8}],
            "list": ["Literacy list BB"],
        }
    ],
    "working": [],
    "fixing": [{"title": "Fixing BB"}],
    "dumbbellSteps": [
        {"name": "Step BB", "label": "8%", "pct": 8, "note": "Dumbbell note BB"}
    ],
    "literacyProgrammes": [{"label": "Programme BB", "value": 90}],
    "fluencyProgrammes": [{"label": "Programme fluency BB", "value": 40}],
}
# Never read: an inactive older version, the same dataset in another sector, and another dataset key.
RETIRED_MATURITY = {
    "dimensions": [dimension("Retired dimension", "down", "Low", 1, True)]
}
SECTOR_MATURITY = {
    "dimensions": [dimension("Sector dimension", "flat", "Medium", 2, False)]
}
OTHER_DATASET = {
    "dimensions": [dimension("Other dataset dimension", "flat", "Medium", 5, False)]
}

# Rows per (country, row kind) that the seeded payloads above produce.
EXPECTED_ROWS = {
    ("AA", "dimension"): 2,
    ("AA", "statement"): 2,
    ("AA", "column"): 2,
    ("AA", "metric"): 3,
    ("AA", "list_item"): 3,
    ("AA", "bar"): 3,
    ("AA", "headline"): 2,
    ("AA", "dumbbell"): 2,
    ("AA", "programme"): 3,
    ("BB", "dimension"): 1,
    ("BB", "column"): 1,
    ("BB", "metric"): 1,
    ("BB", "list_item"): 1,
    ("BB", "bar"): 1,
    ("BB", "headline"): 1,
    ("BB", "dumbbell"): 1,
    ("BB", "programme"): 2,
}

# One row per payload kind, with the fields that carry its values. Key: (country, dataset, row kind, row key).
PAYLOAD_ROWS = [
    pytest.param(
        ("AA", MATURITY, "dimension", "0002"),
        {
            "label": "Dimension two",
            "code": "down",
            "text_value": "Low",
            "number_value": Decimal("2"),
            "flag_value": True,
        },
        id="dimension",
    ),
    pytest.param(
        ("AA", FIRST_QUESTIONS, "statement", "0001"),
        {
            "label": "Statement one question?",
            "code": "betty_metric_one",
            "text_value": "Dimension area one",
            "number_value": Decimal("72"),
            "flag_value": True,
            "note": "both",
        },
        id="statement",
    ),
    pytest.param(
        ("AA", INSIGHTS, "column", "0002"),
        {
            "group_key": "adoption",
            "label": "02 Adoption one",
            "text_value": "Breakout tools one",
        },
        id="column",
    ),
    pytest.param(
        ("AA", INSIGHTS, "metric", "0002-0002"),
        {
            "group_key": "adoption",
            "label": "Users two",
            "text_value": "80",
            "number_value": None,
        },
        id="metric",
    ),
    pytest.param(
        ("AA", INSIGHTS, "list_item", "0001-0002"),
        {"group_key": "literacy", "label": "Literacy list two"},
        id="list_item",
    ),
    pytest.param(
        ("AA", INSIGHTS, "bar", "0001-0002"),
        {
            "group_key": "literacy",
            "label": "Bar two",
            "text_value": "30%",
            "number_value": Decimal("30"),
        },
        id="bar",
    ),
    pytest.param(
        ("AA", INSIGHTS, "headline", "working-0001"),
        {"group_key": "working", "label": "Working one"},
        id="headline",
    ),
    pytest.param(
        ("AA", INSIGHTS, "dumbbell", "0002"),
        {
            "label": "Step two",
            "text_value": "46%",
            "number_value": Decimal("46"),
            "note": "Dumbbell note two",
        },
        id="dumbbell",
    ),
    pytest.param(
        ("AA", INSIGHTS, "programme", "literacy-0002"),
        {
            "group_key": "literacy",
            "label": "Programme two",
            "number_value": Decimal("120"),
        },
        id="programme-literacy",
    ),
    pytest.param(
        ("AA", INSIGHTS, "programme", "fluency-0001"),
        {
            "group_key": "fluency",
            "label": "Programme three",
            "number_value": Decimal("80"),
        },
        id="programme-fluency",
    ),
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


def insert_reference(
    cur: PgCursor,
    country: str,
    dataset_key: str,
    payload: dict[str, Any],
    *,
    version: int = 1,
    sector: str = "all",
    is_active: bool = True,
    is_estimate: bool = False,
) -> None:
    cur.execute(
        "insert into betty_workforce.reference_datasets "
        "(country_code, sector, dataset_key, version, payload, is_estimate, is_active) "
        "values (%s, %s, %s, %s, %s::jsonb, %s, %s)",
        (
            country,
            sector,
            dataset_key,
            version,
            json.dumps(payload),
            is_estimate,
            is_active,
        ),
    )


def seed_reference_datasets(cur: PgCursor) -> None:
    insert_reference(cur, "AA", MATURITY, RETIRED_MATURITY, version=1, is_active=False)
    insert_reference(cur, "AA", MATURITY, AA_MATURITY, version=2)
    insert_reference(cur, "AA", MATURITY, SECTOR_MATURITY, sector="XX")
    insert_reference(cur, "AA", "m2.skills-index", OTHER_DATASET)
    insert_reference(cur, "AA", INSIGHTS, AA_INSIGHTS)
    insert_reference(cur, "AA", FIRST_QUESTIONS, AA_FIRST_QUESTIONS)
    insert_reference(cur, "BB", MATURITY, BB_MATURITY, is_estimate=True)
    insert_reference(cur, "BB", INSIGHTS, BB_INSIGHTS, is_estimate=True)


@pytest.fixture(scope="session")
def seeded_url(pg_url: str) -> str:
    conn = psycopg2.connect(pg_url)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute(FIXTURE_SQL.read_text(encoding="utf-8"))
            seed_reference_datasets(cur)
    finally:
        conn.close()
    return pg_url


@dataclass(frozen=True)
class Aggregate:
    table: importer.SourceTable
    rows: list[dict[str, Any]]


def dashboard_config() -> dict[str, Any]:
    return yaml.safe_load(DASHBOARD_YAML.read_text(encoding="utf-8"))


def aggregate_entry() -> dict[str, Any]:
    return next(
        entry for entry in dashboard_config()["tables"] if entry["name"] == AI_REFERENCE
    )


def manifest_bindings() -> dict[str, dict[str, Any]]:
    return json.loads(BINDINGS.read_text(encoding="utf-8"))["bindings"]


def keyed(aggregate: Aggregate) -> dict[tuple[Any, ...], dict[str, Any]]:
    """Rows keyed by the importer's key columns. A repeated key is caught by the uniqueness test, not here."""
    return {
        tuple(row[column] for column in aggregate.table.key): row
        for row in aggregate.rows
    }


@pytest.fixture(scope="session")
def ai_reference(seeded_url: str) -> Aggregate:
    conn = psycopg2.connect(seeded_url)
    conn.set_session(readonly=True)
    try:
        with conn.cursor() as cur:
            entry = aggregate_entry()
            table = importer.describe_query(
                cur, AI_REFERENCE, entry["query"], entry["key"]
            )
            assert table is not None
            cur.execute(f"select * from {table.source}")
            columns = [column.name for column in cur.description]
            return Aggregate(
                table, [dict(zip(columns, values)) for values in cur.fetchall()]
            )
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


def test_the_ai_reference_key_columns_are_all_written(ai_reference: Aggregate) -> None:
    assert set(ai_reference.table.key) <= {
        column for column, _ in ai_reference.table.columns
    }


def test_each_row_is_one_importer_identity(ai_reference: Aggregate) -> None:
    assert ai_reference.rows
    identities = [
        importer.external_id(row, ai_reference.table.key, {})
        for row in ai_reference.rows
    ]
    assert len(set(identities)) == len(identities)


def test_the_query_is_a_single_select() -> None:
    importer.check_query(
        AI_REFERENCE, aggregate_entry()["query"]
    )  # raises ValueError on a second statement


def test_the_query_reads_only_the_reference_datasets_table() -> None:
    query = aggregate_entry()["query"]
    assert set(re.findall(r"betty_workforce\.(\w+)", query)) == {"reference_datasets"}
    for excluded in dashboard_config()["excluded"]:
        assert excluded.rstrip("*") not in query, excluded


def test_the_columns_the_page_reads_as_numbers_flags_and_dates_keep_their_types(
    ai_reference: Aggregate,
) -> None:
    types = {
        name: importer.column_type(pg_type, None)
        for name, pg_type in ai_reference.table.columns
    }
    assert types["number_value"] == "number"
    assert types["flag_value"] == "boolean"
    assert types["is_estimate"] == "boolean"
    assert types["refreshed_at"] == "datetime"


def test_each_payload_yields_only_its_own_rows(ai_reference: Aggregate) -> None:
    counts = Counter(
        (row["country_code"], row["row_kind"]) for row in ai_reference.rows
    )
    assert counts == EXPECTED_ROWS


def test_a_retired_sector_or_other_dataset_row_is_never_read(
    ai_reference: Aggregate,
) -> None:
    labels = {row["label"] for row in ai_reference.rows}
    assert not labels & {
        "Retired dimension",
        "Sector dimension",
        "Other dataset dimension",
    }


def test_each_row_takes_the_estimate_flag_of_its_payload(
    ai_reference: Aggregate,
) -> None:
    assert {(row["country_code"], row["is_estimate"]) for row in ai_reference.rows} == {
        ("AA", False),
        ("BB", True),
    }


def test_one_run_stamps_every_row_with_the_same_refreshed_at(
    ai_reference: Aggregate,
) -> None:
    assert len({row["refreshed_at"] for row in ai_reference.rows}) == 1


@pytest.mark.parametrize(("key", "expected"), PAYLOAD_ROWS)
def test_each_row_kind_keeps_the_fields_of_its_payload_item(
    ai_reference: Aggregate, key: tuple[str, str, str, str], expected: dict[str, Any]
) -> None:
    row = keyed(ai_reference)[key]
    assert {field: row[field] for field in expected} == expected


def load_dimensions(cur: PgCursor, count: int) -> None:
    """Replace the reference rows with one active payload of `count` dimensions. The caller rolls back."""
    cur.execute("delete from betty_workforce.reference_datasets")
    dimensions = [
        dimension(f"Dimension {n:04d}", "flat", "Medium", 1, False)
        for n in range(1, count + 1)
    ]
    insert_reference(cur, "AA", MATURITY, {"dimensions": dimensions})


def test_a_group_count_at_the_cap_is_accepted(seeded_url: str) -> None:
    entry = aggregate_entry()
    conn = psycopg2.connect(seeded_url)
    try:
        with conn.cursor() as cur:
            load_dimensions(cur, CAP)
            table = importer.describe_query(
                cur, AI_REFERENCE, entry["query"], entry["key"]
            )
            assert table is not None
            importer.classify(cur, table)
            assert table.rows == CAP
    finally:
        conn.rollback()
        conn.close()


def test_a_group_count_over_the_cap_fails_the_importer_rather_than_dropping_rows(
    seeded_url: str,
) -> None:
    entry = aggregate_entry()
    conn = psycopg2.connect(seeded_url)
    try:
        with conn.cursor() as cur:
            load_dimensions(cur, CAP + 1)
            table = importer.describe_query(
                cur, AI_REFERENCE, entry["query"], entry["key"]
            )
            assert table is not None
            with pytest.raises(psycopg2.Error, match="over 1000 groups: 1001"):
                importer.classify(cur, table)
    finally:
        conn.rollback()
        conn.close()


def test_the_page_binds_one_table_so_it_stays_within_the_five_binding_cap() -> None:
    assert set(manifest_bindings()) == {"ai_reference"}


def test_the_binding_reads_at_most_one_thousand_records() -> None:
    assert all(binding["limit"] <= CAP for binding in manifest_bindings().values())


def test_the_binding_validates_against_the_backend_binding_schema() -> None:
    artifact = load_backend_artifact_schema()
    for name, binding in manifest_bindings().items():
        request = artifact.BindingRequest.model_validate(
            binding
        )  # raises on a shape the backend refuses
        assert request.table == binding["table"], name
        assert request.limit == binding["limit"], name


def test_the_binding_applies_no_filter_so_the_page_sees_every_row() -> None:
    assert all("filters" not in binding for binding in manifest_bindings().values())


def test_the_binding_reads_no_owner_email_or_internal_notes() -> None:
    read = {
        column
        for binding in manifest_bindings().values()
        for column in binding["fields"].values()
    }
    assert not read & {"owner_email", "internal_note"}


def test_the_binding_reads_fields_the_importer_writes(ai_reference: Aggregate) -> None:
    binding = manifest_bindings()["ai_reference"]
    assert binding["table"] == dashboard_config()["prefix"] + AI_REFERENCE
    written = {importer.label_of(column) for column, _ in ai_reference.table.columns}
    assert set(binding["fields"].values()) <= written
    assert binding["sort"]["by"] in written


def test_the_binding_sorts_by_the_stamp_newest_first() -> None:
    assert manifest_bindings()["ai_reference"]["sort"] == {
        "by": "refreshed_at",
        "direction": "desc",
    }
