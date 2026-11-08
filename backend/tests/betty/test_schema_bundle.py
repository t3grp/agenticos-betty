"""Static checks on the Betty schema bundle (no database needed)."""

import re

from app.betty.schema.loader import (
    BETTY_SCHEMAS,
    NO_TRANSACTION_MARKER,
    SQL_DIR,
    STATEMENT_SEPARATOR,
    manifest_files,
    split_chunks,
)


def test_manifest_lists_every_sql_file_once() -> None:
    listed = manifest_files()
    assert len(listed) == len(set(listed))
    assert set(listed) == {p.name for p in SQL_DIR.glob("*.sql")}


def test_manifest_is_numeric_then_repeatable() -> None:
    listed = manifest_files()
    numbered = [f for f in listed if not f.startswith("R__")]
    keys = [(int(re.match(r"(\d+)_", f).group(1)), f) for f in numbered]  # type: ignore[union-attr]
    assert keys == sorted(keys)
    assert listed[-1].startswith("R__")
    assert all(f.startswith("R__") for f in listed[len(numbered) :])


def test_no_down_files_are_bundled() -> None:
    assert not list(SQL_DIR.glob("*.down.sql"))


def test_every_schema_the_bundle_creates_is_dropped_on_downgrade() -> None:
    created = set()
    for name in manifest_files():
        created |= set(re.findall(r"create schema if not exists (\w+)", (SQL_DIR / name).read_text(), re.I))
    assert created <= set(BETTY_SCHEMAS)


def test_split_chunks_only_splits_marked_files() -> None:
    plain = "select 1;\n" + STATEMENT_SEPARATOR + "\nselect 2;"
    assert split_chunks(plain) == [plain]
    marked = f"{NO_TRANSACTION_MARKER}\nselect 1;\n{STATEMENT_SEPARATOR}\nselect 2;\n"
    assert [c.strip() for c in split_chunks(marked)] == ["select 1;", "select 2;"]
