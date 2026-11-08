"""Apply the betty-next SQL bundle in order.

`sql/` holds the betty-next migrations unchanged (root `db/migrations` plus
`betty-next/db/migrations`, merged by number then name, repeatable `R__` files
last). `manifest.txt` is the order. To pick up a new betty-next migration, copy
the file into `sql/` and add it to the manifest.

The one file marked `-- betty-migrate: no-transaction` is split on
`-- betty-migrate: statement` and each chunk runs on its own, as betty-next's
runner does, because it uses CREATE INDEX CONCURRENTLY.
"""

from collections.abc import Callable
from contextlib import AbstractContextManager
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import Connection

SCHEMA_DIR = Path(__file__).parent
SQL_DIR = SCHEMA_DIR / "sql"
MANIFEST = SCHEMA_DIR / "manifest.txt"

NO_TRANSACTION_MARKER = "-- betty-migrate: no-transaction"
STATEMENT_SEPARATOR = "-- betty-migrate: statement"

# Every schema the bundle creates. Downgrade drops them: nothing else in
# BettyOS writes to them.
BETTY_SCHEMAS = (
    "betty_workforce",
    "betty_ingestion",
    "betty_legacy",
    "betty_kg",
    "betty_governance",
    "betty_external",
    "bee_raw",
)


def manifest_files() -> list[str]:
    return [line.strip() for line in MANIFEST.read_text().splitlines() if line.strip()]


def split_chunks(sql: str) -> list[str]:
    lines = sql.splitlines()
    if not lines or lines[0].strip() != NO_TRANSACTION_MARKER:
        return [sql]
    chunks: list[list[str]] = [[]]
    for line in lines[1:]:
        if line.strip() == STATEMENT_SEPARATOR:
            chunks.append([])
        else:
            chunks[-1].append(line)
    return [chunk for c in chunks if (chunk := "\n".join(c)).strip()]


def _exec(connection: Connection, sql: str) -> None:
    # Straight to the DBAPI cursor with no parameters: the SQL holds `%` literals
    # (LIKE patterns, RAISE formats) that SQLAlchemy's bind handling would mangle.
    cursor = connection.connection.cursor()
    try:
        cursor.execute(sql)
    finally:
        cursor.close()


def apply_schema(connection: Connection, autocommit_block: Callable[[], AbstractContextManager[None]]) -> None:
    """Run the manifest in order, in the caller's transaction.

    A no-transaction file runs inside `autocommit_block()` (Alembic's
    `op.get_context().autocommit_block`), which commits what ran before it.
    """
    for name in manifest_files():
        sql = (SQL_DIR / name).read_text()
        chunks = split_chunks(sql)
        if sql.splitlines()[0].strip() == NO_TRANSACTION_MARKER:
            with autocommit_block():
                for chunk in chunks:
                    _exec(connection, chunk)
        else:
            _exec(connection, sql)


def drop_schemas(connection: Connection) -> None:
    for schema in BETTY_SCHEMAS:
        connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
