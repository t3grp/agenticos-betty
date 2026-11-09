#!/usr/bin/env bash
# Reproducible checks for scripts/betty_apps: pinned dependencies in a fresh venv, ruff, then the test suite.
# The suite needs Postgres binaries (initdb, pg_ctl) and fails, not skips, without them.
# From the repository root:  devbox with-postgres bash scripts/betty_apps/run_checks.sh
# The full log goes to $LOG (default: .betty-apps-checks.log in the repository root).
set -euo pipefail
cd "$(dirname "$0")/../.."
LOG="${LOG:-$PWD/.betty-apps-checks.log}"
exec > >(tee "$LOG") 2>&1
echo "== host: $(uname -srm), $(python3 --version)"
command -v initdb >/dev/null && command -v pg_ctl >/dev/null || { echo "Postgres binaries (initdb, pg_ctl) not on PATH"; exit 2; }
echo "== postgres: $(initdb --version)"
VENV="$(mktemp -d)/venv"
python3 -m venv "$VENV"
"$VENV/bin/pip" install -q "psycopg2-binary==2.9.10" "pyyaml==6.0.2" "pydantic==2.10.6" "pytest==8.3.4" "ruff==0.8.4"
echo "== ruff check"
"$VENV/bin/ruff" check scripts/betty_apps
echo "== ruff format --check"
"$VENV/bin/ruff" format --check scripts/betty_apps
echo "== pytest"
BETTY_APPS_REQUIRE_PG=1 "$VENV/bin/python" -m pytest scripts/betty_apps/tests -v -rs
echo "== exit: all checks passed"
