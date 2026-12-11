#!/usr/bin/env python3
"""Import the BEE Wave 1 sources into AgenticOS Tables as "Betty · bee_*" (issue #219).

Status: in build. Dry run on fixtures only. Not run against live BEE or BettyOS.

    python scripts/betty/bee_import.py --fixtures DIR        # dry run: plan only, nothing written

`--fixtures DIR` is required; a bare call is an error. A live write run is refused unless every
guard is set. It pulls BEE and writes BettyOS in one step:

    BEE_IMPORT_ALLOW_LIVE=1 BEE_IMPORT_ALLOW_WRITE=1 \\
    BEE_API_URL=https://... BEE_API_TOKEN=... BETTYOS_API_URL=https://... BETTYOS_TOKEN=... \\
        python scripts/betty/bee_import.py --live --no-dry-run --bee-222-suppression-live

`--bee-222-suppression-live` is the written precondition that BEE's count suppression under 5
(Betty-BEE #222) is live. This importer does not suppress counts itself.

Needs `pyyaml`. Reads BEE's read API v2 (`GET /v2/catalog`, then each dataset/market page with the
catalog's `permission_snapshot` and `expected_revision`). Nothing is written in dry run.

- Wave 1 only: the 17 bindings are pinned in this file; `bee_tables.yaml` must list the same set.
  A record for any other binding is filtered out and counted. A record that mixes listed and
  unlisted bindings, or an allowlisted source that is not persist and approved, discards the
  candidate. The observations filter (signal_type = macro_observation) is pinned too.
- Only the datasets sources, source_sites and signals are requested. The other BEE datasets are
  never requested.
- Every page is validated against the catalog manifest (shape, revision, total, export, permission
  snapshot, cursor). Malformed, partial or inconsistent pages discard the candidate.
- Stage: the whole traversal is validated in memory first. Nothing is written until every
  dataset and market is complete.
- A BEE 409 (`revision_changed`, `permission_changed`, `permission_expired`, `source_changed`,
  `review_changed`, `generation_changed`) or 503 inventory code discards the candidate. The prior
  revision stays active.
- Authenticated requests never follow redirects: a 3xx is an error, so the bearer token and the
  Tables token stay with the configured host.
- Promote: rows are upserted by key (`<content_revision>|<table>|<market>|<record_key>`), so a
  rerun updates in place and creates no duplicates. Any refused record fails the run. The pointer
  row in `Betty · bee_sync_runs` is written last and is checked too. Old revisions are not deleted
  here: pruning needs the delete endpoint and is a blocker before a daily cadence.
"""

import argparse
import http.client
import importlib.util
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

# The importer core lives in the backend (app/services/bee_import.py). It is loaded by path so
# this CLI runs without the app package installed (app/__init__.py reads the installed version).
_CORE_PATH = Path(__file__).resolve().parents[2] / "backend" / "app" / "services" / "bee_import.py"
_spec = importlib.util.spec_from_file_location("bee_import_core", _CORE_PATH)
if _spec is None or _spec.loader is None:
    raise ImportError(f"cannot load the importer core from {_CORE_PATH}")
core = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = core
_spec.loader.exec_module(core)

# Every name of the core is re-exported under the same name: the CLI and its tests use the
# importer through this module, as before the split.
globals().update({k: v for k, v in vars(core).items() if not k.startswith("__")})

# Names the CLI body uses, bound explicitly so the linter can see them (the loop above does not).
BATCH = core.BATCH
BeeError = core.BeeError
BeeSource = core.BeeSource
Config = core.Config
FixtureBee = core.FixtureBee
IMPORTED_DATASETS = core.IMPORTED_DATASETS
PAGE_LIMIT = core.PAGE_LIMIT
UpsertResult = core.UpsertResult
WAVE1_BINDINGS = core.WAVE1_BINDINGS
WriteError = core.WriteError
Writer = core.Writer
_bee_error_code = core._bee_error_code
check_base_url = core.check_base_url
load_config = core.load_config
run = core.run
ALLOW_LIVE_ENV = "BEE_IMPORT_ALLOW_LIVE"
ALLOW_WRITE_ENV = "BEE_IMPORT_ALLOW_WRITE"

DEFAULT_YAML = core.DEFAULT_SPEC  # the packaged spec; a live run uses only this one
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0 Safari/537.36 betty-bee-import"
)  # Cloudflare blocks Python's default User-Agent (error 1010), as in import_dashboard_tables.py


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Authenticated requests never follow a redirect. A 3xx is raised as an HTTPError instead."""

    def redirect_request(
        self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str
    ) -> None:
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


class BeeLive:
    """BEE read API v2, over HTTPS with the server-only bearer token. Redirects are refused."""

    def __init__(self, base: str, token: str, timeout: float = 60.0):
        self.base = check_base_url(base, "BEE_API_URL")
        self.token = token
        self.timeout = timeout

    def _get(self, path: str, params: dict[str, Any]) -> dict[str, Any]:
        url = f"{self.base}{path}?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(  # noqa: S310 - checked https, operator-set BEE_API_URL
            url,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Accept": "application/json",
                "User-Agent": USER_AGENT,
            },
        )
        try:
            with _OPENER.open(req, timeout=self.timeout) as res:
                raw = res.read()
        except urllib.error.HTTPError as exc:
            raise BeeError(exc.code, _bee_error_code(exc)) from None
        except urllib.error.URLError, http.client.HTTPException, OSError:
            raise BeeError(0, "network_error") from None
        try:
            body = json.loads(raw)
        except ValueError:
            raise BeeError(200, "malformed_page") from None
        if not isinstance(body, dict):
            raise BeeError(200, "malformed_page")
        return body

    def catalog(self) -> dict[str, Any]:
        return self._get("/v2/catalog", {})

    def page(
        self,
        dataset: str,
        market: str,
        snapshot: str,
        expected_revision: str,
        cursor: str | None,
    ) -> dict[str, Any]:
        if dataset not in IMPORTED_DATASETS:
            raise AssertionError(f"dataset {dataset} must never be requested")
        params: dict[str, Any] = {
            "market": market,
            "limit": PAGE_LIMIT,
            "permission_snapshot": snapshot,  # in the query string, as docs/data-api.md documents
            "expected_revision": expected_revision,
        }
        if cursor is not None:
            params["cursor"] = cursor  # the query name for the opaque cursor is unverified
        return self._get(f"/v2/datasets/{dataset}", params)


def _tables_error_code(exc: urllib.error.HTTPError) -> str:
    """The code of a failed Tables response: {"error": {"code": ...}}, or a fixed code."""
    with exc:
        if 300 <= exc.code < 400:
            return "REDIRECT_REFUSED"
        try:
            raw = exc.read()
        except http.client.HTTPException, OSError:
            return "HTTP_ERROR"
    try:
        err = json.loads(raw).get("error", {})
    except ValueError, AttributeError:
        return "HTTP_ERROR"
    if isinstance(err, dict) and isinstance(err.get("code"), str):
        return err["code"]
    return "HTTP_ERROR"


class BettyTables:
    """AgenticOS Tables API, the way import_dashboard_tables.py uses it. Redirects are refused."""

    def __init__(self, base: str, token: str):
        self.base = check_base_url(base, "BETTYOS_API_URL") + "/api/v1"
        self.token = token
        self.ids: dict[str, tuple[str, dict[str, str]]] = {}

    def _call(self, method: str, path: str, body: Any = None) -> Any:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(  # noqa: S310 - checked https, operator-set BETTYOS_API_URL
            self.base + path,
            data=data,
            method=method,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": USER_AGENT,
            },
        )
        try:
            with _OPENER.open(req, timeout=120) as res:
                raw = res.read()
        except urllib.error.HTTPError as exc:
            raise WriteError(_tables_error_code(exc)) from None
        except urllib.error.URLError, http.client.HTTPException, OSError:
            raise WriteError("NETWORK_ERROR") from None
        try:
            return json.loads(raw) if raw else None
        except ValueError:
            raise WriteError("MALFORMED_RESPONSE") from None

    @staticmethod
    def _field(obj: Any, name: str) -> Any:
        if not isinstance(obj, dict) or name not in obj:
            raise WriteError("MALFORMED_RESPONSE")
        return obj[name]

    _PAGE = 100
    _MAX_PAGES = 50  # 5,000 tables with this prefix: stop rather than create a duplicate

    def _find_table(self, label: str) -> dict[str, Any] | None:
        """Find a live exact-name table, refusing archived matches instead of duplicating them."""
        found_archived = False
        for page in range(self._MAX_PAGES):
            query = urllib.parse.urlencode(
                {
                    "q": label,
                    "limit": self._PAGE,
                    "skip": page * self._PAGE,
                    "include_archived": "true",
                }
            )
            found = self._field(self._call("GET", "/tables?" + query), "items")
            if not isinstance(found, list):
                raise WriteError("MALFORMED_RESPONSE")
            matches = [t for t in found if isinstance(t, dict) and t.get("name") == label]
            match = next((t for t in matches if not t.get("archived_at")), None)
            if match is not None:
                return match
            found_archived = found_archived or any(t.get("archived_at") for t in matches)
            if len(found) < self._PAGE:
                if found_archived:
                    raise WriteError(f"TABLE_ARCHIVED:{label}")
                return None
        raise WriteError("TOO_MANY_TABLES")

    def ensure_tables(self, cfg: Config) -> None:
        for spec in cfg.tables:
            if spec.name in self.ids:
                continue
            label = cfg.prefix + spec.name
            columns = spec.columns(cfg.provenance)
            match = self._find_table(label)
            if match is None:
                created = self._call(
                    "POST",
                    "/tables",
                    {
                        "name": label,
                        "description": "Imported from BEE read API v2 (issue #219)",
                        "visibility": "org",
                        "columns": [{"label": c, "type": t} for c, t in columns],
                    },
                )
                table_id, cols = self._field(created, "id"), self._field(created, "columns")
            else:
                table_id = self._field(match, "id")
                cols = self._field(self._call("GET", f"/tables/{table_id}"), "columns")
            if not isinstance(cols, list):
                raise WriteError("MALFORMED_RESPONSE")
            by_label = {
                c.get("label"): c.get("id")
                for c in cols
                if isinstance(c, dict) and not c.get("archived")
            }
            missing = [c for c, _ in columns if c not in by_label]
            if missing:
                raise WriteError(f"COLUMNS_MISSING:{spec.name}")
            self.ids[spec.name] = (table_id, {c: by_label[c] for c, _ in columns})

    def upsert(self, table: str, rows: list[dict[str, Any]]) -> UpsertResult:
        table_id, col_ids = self.ids[table]
        res = UpsertResult()
        for start in range(0, len(rows), BATCH):
            batch = rows[start : start + BATCH]
            body = {
                "records": [
                    {
                        "external_id": r["external_id"],
                        "values": {col_ids[k]: v for k, v in r["values"].items() if v is not None},
                    }
                    for r in batch
                ],
                "update_existing": True,
            }
            out = self._call("POST", f"/tables/{table_id}/records/batch", body)
            created = self._field(out, "created")
            updated = self._field(out, "updated")
            failed = self._field(out, "failed")
            if type(created) is not int or type(updated) is not int or not isinstance(failed, list):
                raise WriteError("MALFORMED_RESPONSE")
            res.created += created
            res.updated += updated
            res.failed += len(failed)
            res.unchanged += len(batch) - created - updated - len(failed)
        return res


def _require_env(parser: argparse.ArgumentParser, name: str) -> str:
    value = os.environ.get(name, "")
    if not value:
        parser.error(f"--live needs {name}")
    return value


def main(argv: list[str] | None = None, now: datetime | None = None) -> int:
    """Run the importer. `now` is injectable for tests; the default is the real clock."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--yaml",
        type=Path,
        default=DEFAULT_YAML,
        help="table spec (a live run uses the default only)",
    )
    source_group = parser.add_mutually_exclusive_group(required=True)
    source_group.add_argument("--fixtures", type=Path, help="recorded BEE responses (synthetic)")
    source_group.add_argument("--live", action="store_true", help="pull BEE and write BettyOS")
    parser.add_argument(
        "--dry-run",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="plan only (default). --no-dry-run is the write run, with --live.",
    )
    parser.add_argument(
        "--bee-222-suppression-live",
        action="store_true",
        help="acknowledge that BEE count suppression under 5 (Betty-BEE #222) is live. "
        "Required for a write run: this importer does not suppress counts itself.",
    )
    args = parser.parse_args(argv)
    if args.fixtures is not None and not args.dry_run:
        parser.error("--fixtures is dry run only; a write run needs --live")
    if args.live and args.dry_run:
        parser.error("--live needs --no-dry-run: no live pull until the BEE #40 readback")
    if args.live and args.yaml.resolve() != DEFAULT_YAML.resolve():
        parser.error("a live run uses the default bee_tables.yaml only")
    if args.live and not args.bee_222_suppression_live:
        parser.error(
            "a write run needs --bee-222-suppression-live: count suppression under 5 is not "
            "applied by this importer (Betty-BEE #222 must be live)"
        )
    cfg = load_config(args.yaml)
    writer: Writer | None = None
    if args.fixtures is not None:
        source: BeeSource = FixtureBee(args.fixtures)
    else:
        for guard in (ALLOW_LIVE_ENV, ALLOW_WRITE_ENV):
            if os.environ.get(guard) != "1":
                parser.error(f"--live --no-dry-run needs {guard}=1")
        try:
            source = BeeLive(
                _require_env(parser, "BEE_API_URL"), _require_env(parser, "BEE_API_TOKEN")
            )
            writer = BettyTables(
                _require_env(parser, "BETTYOS_API_URL"), _require_env(parser, "BETTYOS_TOKEN")
            )
        except ValueError as exc:
            parser.error(str(exc))
    outcome = run(source, cfg, writer, now or datetime.now(UTC), uuid.uuid4().hex)
    summary = {
        "mode": "dry_run" if args.dry_run else "write",
        "status": outcome.status,
        "code": outcome.code,
        "revision": outcome.revision,
        "bindings": len(WAVE1_BINDINGS),
        "log_written": outcome.log_written,
        "counts": outcome.counts,
    }
    sys.stdout.write(json.dumps(summary, indent=2, sort_keys=True) + "\n")
    ok = outcome.status in ("planned", "promoted") and outcome.log_written
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
