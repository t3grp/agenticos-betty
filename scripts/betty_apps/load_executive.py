#!/usr/bin/env python3
"""Load the Executive dashboard's workforce-scope rollup into BettyOS Tables.

Requires SOURCE_DATABASE_URL, BETTYOS_API_URL, and BETTYOS_TOKEN. The token must
be an organization API key with tables:create and tables:edit. Use --dry-run to
inspect the source without writing to AgenticOS Tables.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[2]
IMPORTER = REPO_ROOT / "scripts" / "betty" / "import_dashboard_tables.py"
SOURCE_TABLE = "dashboard_workforce_scope_rollup"
MAX_ROWS = 1_000


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="read and validate the source rollup without writing to BettyOS Tables",
    )
    args = parser.parse_args()

    command = [
        sys.executable,
        str(IMPORTER),
        "--only",
        SOURCE_TABLE,
        "--max-rows",
        str(MAX_ROWS),
    ]
    if args.dry_run:
        command.append("--dry-run")
    return subprocess.run(command, cwd=REPO_ROOT, check=False).returncode


if __name__ == "__main__":
    raise SystemExit(main())
