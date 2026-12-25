"""Offline, read-only Phase 3 feed imports. No provider endpoints or credentials.

Pages use the existing canonical extract fields. Only the built-in synthetic
reader is wired to the service. No rows, cursors or provider errors leave it.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from fractions import Fraction
from math import isfinite

from . import phase3_connectors_security_pack as pack
from . import phase3_talent_spine_data_loading as spine

# The source control for roles is a count. The other feeds declare FTE or revenue.
MEASURES = {"myscheduling": None, "mms": "expected_revenue", "atp": "atp_fte"}
MAX_ROWS = 500


@dataclass(frozen=True)
class Page:
    route: str
    snapshot: str
    rows: list[dict[str, object]]
    next_cursor: str | None = None


@dataclass(frozen=True)
class Receipt:
    status: str
    rows_received: int
    rows_quarantined: int = 0
    accepted_row_hashes: tuple[str, ...] = ()


def _number(value: object) -> bool:
    # Reject booleans and numbers outside the spine's finite float range.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return isfinite(value)
    except OverflowError:
        return False


def _valid_shape(route: pack.Route, row: dict[str, object]) -> bool:
    # Never forward unknown columns or nested values into the spine.
    if not isinstance(row, dict) or row.keys() != set(route.required_fields):
        return False
    for key, value in row.items():
        if key in pack.NON_NEGATIVE or key == "probability":
            if not _number(value):
                return False
        elif key == "official_submission_flag":
            if not isinstance(value, bool):
                return False
        elif not isinstance(value, str) or not value or value != value.strip():
            return False
    return True


def read_snapshot(
    name: str,
    read_page: Callable[[str, str | None], Page],
    *,
    snapshot: str,
    expected_rows: int,
    expected_total: float,
    loaded_at: datetime,
    accounts: set[str],
    skills: set[str],
) -> Receipt:
    """Reconcile a synthetic snapshot before returning any accepted hashes.

    The independent controls come from the source manifest. The reader has no
    write or approval operation. A failed page invalidates the whole snapshot.
    """
    if name not in MEASURES:
        raise ValueError("Unsupported connector feed")
    route = pack.ROUTES[name]
    if not route.enabled:
        return Receipt("FILE_EXTRACT_REQUIRED", 0)
    if (
        not snapshot.strip()
        or type(expected_rows) is not int
        or not 1 <= expected_rows <= MAX_ROWS
        or not _number(expected_total)
        or expected_total < 0
        or ("account_id" in route.required_fields and not accounts)
        or ("skill_id" in route.required_fields and not skills)
    ):
        return Receipt("BLOCKED", 0)

    rows: list[dict[str, object]] = []
    cursor: str | None = None
    seen: set[str] = set()
    while True:
        try:
            page = read_page(name, cursor)
        except OSError:
            return Receipt("READ_FAILED", len(rows))
        if not isinstance(page, Page) or page.route != name or page.snapshot != snapshot:
            return Receipt("REJECTED", len(rows))
        if not isinstance(page.rows, list) or not page.rows:
            return Receipt("REJECTED", len(rows))
        count = len(rows) + len(page.rows)
        if count > expected_rows or not all(_valid_shape(route, row) for row in page.rows):
            return Receipt("REJECTED", count)
        rows.extend(row.copy() for row in page.rows)
        cursor = page.next_cursor
        if cursor is None:
            break
        if (
            count == expected_rows
            or not isinstance(cursor, str)
            or not cursor.strip()
            or cursor in seen
        ):
            return Receipt("REJECTED", count)
        seen.add(cursor)

    if len(rows) != expected_rows:
        return Receipt("CONTROL_MISMATCH", len(rows))
    # Check duplicate keys across pages and the connector's stricter date rules.
    validation = pack.validate(
        name, rows, today=loaded_at.date(), known_account_ids=accounts, known_skill_ids=skills
    )
    if validation["reject"]:
        return Receipt("REJECTED", len(rows))
    if validation["rows_quarantined"]:
        return Receipt("QUARANTINED", len(rows), validation["rows_quarantined"])

    report = spine.load_extract(
        spine.ExtractKind(name),
        [{key: str(value) for key, value in row.items()} for row in rows],
        spine.Provenance(
            name, "synthetic-connector", "", loaded_at.isoformat(), "", route.owner_role
        ),
        known_accounts=accounts,
        known_skills=skills,
        reference_date=loaded_at.date(),
    )
    if report.file_rejected:
        return Receipt("REJECTED", len(rows))
    if report.rows_quarantined:
        return Receipt("QUARANTINED", len(rows), report.rows_quarantined)
    # Compare the records that actually reached the spine. Decimal strings
    # avoid floating-point addition differences when reconciling source totals.
    records = report.accepted_records
    field = MEASURES[name]
    total = sum(Fraction(record.row[field]) for record in records) if field else len(records)
    if len(records) != expected_rows or total != Fraction(str(expected_total)):
        return Receipt("CONTROL_MISMATCH", len(rows))
    return Receipt("RECONCILED", len(rows), 0, tuple(r.provenance.row_hash for r in records))


def synthetic_imports() -> dict[str, Receipt]:
    """Exercise all three feeds against fixed controls, independent of the reader."""
    fixtures = pack.synthetic_payloads()

    def read_page(name: str, cursor: str | None) -> Page:
        if cursor is not None:
            raise ValueError("Unexpected synthetic cursor")
        return Page(name, "pilot-01", fixtures[name])

    return {
        name: read_snapshot(
            name,
            read_page,
            snapshot="pilot-01",
            expected_rows=1,
            expected_total=control,
            loaded_at=datetime(2027, 1, 15, tzinfo=UTC),
            accounts={"ACC-001"},
            skills={"SK-01"},
        )
        for name, control in (("myscheduling", 1), ("mms", 100), ("atp", 10))
    }
