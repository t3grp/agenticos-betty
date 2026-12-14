#!/usr/bin/env python3
"""Run the dashboard-table ingestion once, fail-closed and single-instance.

Scheduled twice daily at 06:45 and 18:45 Asia/Singapore by
`systemd/betty-dashboard-import.timer`, fifteen minutes after the BEE intake
tick (06:30/18:30 SGT) so the two ingestions stay aligned without overlapping.
The importer is a host CLI - it reads a source Postgres and writes through the
API with operator credentials - so it cannot run as a workflow node; the timer
is its schedule.

Fail-closed: every required environment variable must be present before the
importer starts (names only are logged, never values), and a lock file refuses
a second concurrent run instead of stacking one. The import itself is
idempotent - keyed tables upsert in place - so a rerun after a failure updates
rows rather than duplicating them. Start, finish and the exit code are logged
to stdout for the journal.
"""

import fcntl
import os
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

REQUIRED_ENV = ("SOURCE_DATABASE_URL", "BETTYOS_API_URL", "BETTYOS_TOKEN")
IMPORTER = Path(__file__).with_name("import_dashboard_tables.py")
LOCK_PATH = Path(os.environ.get("BETTY_DASHBOARD_LOCK", "/run/betty-dashboard-import.lock"))


def _stamp() -> str:
    now = datetime.now(UTC)
    return f"{now.isoformat()} ({now.astimezone(ZoneInfo('Asia/Singapore')).isoformat()} SGT)"


def main() -> int:
    missing = [name for name in REQUIRED_ENV if not os.environ.get(name)]
    if missing:
        print(f"{_stamp()} dashboard import refused: missing {', '.join(missing)}", flush=True)
        return 2
    LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with LOCK_PATH.open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f"{_stamp()} dashboard import refused: already running", flush=True)
            return 3
        print(f"{_stamp()} dashboard import starting", flush=True)
        # Scheduled runs are always keyed-only, even when an operator supplies
        # a custom YAML file or table filter. The direct importer CLI remains
        # available for intentional manual replace-mode imports.
        result = subprocess.run(
            [sys.executable, str(IMPORTER), *sys.argv[1:], "--keyed-only"], check=False
        )
        print(f"{_stamp()} dashboard import finished exit={result.returncode}", flush=True)
        return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
