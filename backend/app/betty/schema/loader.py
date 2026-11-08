"""Apply the Betty dashboard schema bundle.

`sql/dashboard_schema.sql` is a `pg_dump -s` of exactly the objects betty-next's
`/api/dashboard/*` routes read (tables, views, rollups, the refresh and classify
functions), cut from betty-next's own migrations. `docs/betty/schema-migration.md`
lists them and says how to regenerate. `manifest.txt` is the apply order.
"""

from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import Connection

SCHEMA_DIR = Path(__file__).parent
SQL_DIR = SCHEMA_DIR / "sql"
MANIFEST = SCHEMA_DIR / "manifest.txt"

# Every schema the bundle creates. Downgrade drops them: nothing else in
# BettyOS writes to them.
BETTY_SCHEMAS = ("betty_workforce",)


def manifest_files() -> list[str]:
    return [line.strip() for line in MANIFEST.read_text().splitlines() if line.strip()]


def _exec(connection: Connection, sql: str) -> None:
    # Straight to the DBAPI cursor with no parameters: the SQL holds `%` literals
    # (LIKE patterns, RAISE formats) that SQLAlchemy's bind handling would mangle.
    cursor = connection.connection.cursor()
    try:
        cursor.execute(sql)
    finally:
        cursor.close()


def apply_schema(connection: Connection) -> None:
    """Run the manifest in the caller's transaction."""
    # pg_dump emits objects in dependency order but relies on this for SQL-language
    # function bodies. LOCAL: it ends with the migration's transaction.
    connection.execute(text("SET LOCAL check_function_bodies = false"))
    for name in manifest_files():
        _exec(connection, (SQL_DIR / name).read_text())


def drop_schemas(connection: Connection) -> None:
    for schema in BETTY_SCHEMAS:
        connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
