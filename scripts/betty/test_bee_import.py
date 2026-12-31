#!/usr/bin/env python3
"""Tests for bee_import.py (issue #219). Synthetic fixtures only.

The HTTP tests run a fake BEE and Tables server on 127.0.0.1. Nothing else is reached: the
no-network tests make `_get` and `_call` fail the test if they are reached.

    python3 scripts/betty/test_bee_import.py
"""

import contextlib
import hashlib
import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.parse
from collections.abc import Callable
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from unittest import mock

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import bee_import as bi

NOW = datetime(2026, 11, 30, 4, 0, tzinfo=UTC)
MARKETS = ("SG", "TH")
EXPECTED_WAVE1 = {
    "SG:dos_population",
    "SG:dos_employment_by_sector",
    "SG:mom_unemployment",
    "SG:mom_unemployment_education",
    "SG:mom_job_vacancies",
    "SG:mom_lfpr",
    "SG:mom_median_income",
    "SG:mom_retrenchments",
    "SG:worldbank_gdp",
    "SG:worldbank_tertiary_enrolment",
    "SG:worldbank_vulnerable_employment",
    "TH:worldbank_gdp",
    "TH:worldbank_population",
    "TH:worldbank_employment_ratio",
    "TH:worldbank_lfpr",
    "TH:worldbank_unemployment",
    "TH:worldbank_youth_unemployment",
}
WAVE1 = sorted(EXPECTED_WAVE1)
PREFIX = "Betty · "
DATA_TABLES = ("bee_sources", "bee_observations", "bee_inventory")
YAML_PATH = bi.DEFAULT_YAML  # packaged with the backend importer
POINTER = bi.POINTER_ID
NO_NETWORK = {
    "_get": mock.patch.object(bi.BeeLive, "_get", side_effect=AssertionError("network: BEE")),
    "_call": mock.patch.object(
        bi.BettyTables, "_call", side_effect=AssertionError("network: Tables")
    ),
}


# The record layouts below follow BEE's own export (Betty-BEE src/bee/inventory.py and the signals
# written by src/bee/storage/repository.py), nesting included. Change them only with BEE.
def provenance_of(review_state: str = "not_applicable") -> dict[str, Any]:
    return {
        "source_permission": "approved",
        "collection_state": "persist",
        "review_state": review_state,
    }


def site_key(binding: str) -> str:
    market, name = binding.split(":", 1)
    return f"{name}_{market.lower()}"


def source_record(binding: str) -> dict[str, Any]:
    return {
        "record_key": f"src:{binding}",
        "market": binding.split(":", 1)[0],
        "source_keys": [binding],
        "binding_key": binding,
        "source_name": site_key(binding),
        "configuration": {"mode": "persist", "enabled": True, "legal_status": "approved"},
        "database": {"mode": "persist", "enabled": True, "legal_status": "approved"},
        "discrepancies": [],
        "content_permitted": True,
        "evidence_permitted": True,
        "evidence_eligible": False,
        "lineage_complete": True,
        "withholding_reason": "not_evidence",
        "content_availability": "metadata_only",
        **provenance_of(),
    }


def site_record(binding: str) -> dict[str, Any]:
    return {
        "record_key": site_key(binding),
        "site_key": site_key(binding),
        "market": "GLOBAL",
        "source_keys": [],
        "configuration": {"site_key": site_key(binding), "adapter": "http_api"},
        "database": {"site_key": site_key(binding), "adapter": "http_api", "active": True},
        "discrepancies": [],
        "evidence_eligible": False,
        "lineage_complete": False,
        "withholding_reason": "not_evidence",
        "content_availability": "metadata_only",
        **provenance_of(),
        "source_permission": "unknown",
        "collection_state": "unknown",
    }


def signal_record(binding: str, period: str, version: int = 1) -> dict[str, Any]:
    suffix = "" if version == 1 else f":v{version}"
    return {
        "record_key": f"sig:{binding}:{period}{suffix}",
        "natural_key": f"key:{binding}:{period}",
        "version": version,
        "market": binding.split(":", 1)[0],
        "source_keys": [binding],
        "signal_type": "macro_observation",
        "labels": {
            "indicator": "synthetic-indicator",
            "indicator_label": "synthetic indicator",
            "period": period,
            "unit": "percent",
        },
        "dimensions": {
            "source_name": site_key(binding),
            "source_url": "https://statistics.example/synthetic",
            "country": binding.split(":", 1)[0],
            "value": "1.5",
            "sex": "all",
        },
        "as_of_date": "2026-01-01T00:00:00+00:00",
        "confidence_score": "0.900",
        "content_hash": "0" * 64,
        "evidence_eligible": True,
        "lineage_complete": True,
        "withholding_reason": None,
        "content_availability": "available",
        **provenance_of("pass"),
    }


class SyntheticBee:
    """A BEE v2 response set made of synthetic records. Mutate `pages` to build a fault."""

    def __init__(self) -> None:
        self.catalog: dict[str, Any] = {
            "schema_version": "2.1.0",
            "policy_version": "1",
            "publication_policy": "governed_inventory",
            "pagination": "restart_on_revision_change",
            "permission_revision": "perm-1",
            "permission_observed_at": "2026-11-30T03:00:00+00:00",
            "permission_snapshot": "snap-1",
            "content_revision": "content-1",
            "export_id": "export-1",
            "exported_at": "2026-11-30T00:00:00+00:00",
            "export_age_seconds": 14_400,
            "max_export_age_seconds": 172_800,
            "max_permission_age_seconds": 86_400,
            "datasets": [],
        }
        self.pages: dict[tuple[str, str], list[dict[str, Any]]] = {}
        self.manifest: dict[tuple[str, str], int] = {}
        for market in MARKETS:
            mine = [b for b in WAVE1 if b.startswith(market + ":")]
            sources = [source_record(b) for b in mine]
            sources[0]["title"] = "leaked free text"
            if market == "SG":  # a legitimate BEE record for a binding outside Wave 1
                pending = {"mode": "persist", "enabled": True, "legal_status": "pending"}
                sources.append(
                    {
                        **source_record("SG:mycareersfuture"),
                        "configuration": pending,
                        "database": pending,
                    }
                )
            self._add("sources", market, sources)
            periods = [str(year) for year in range(2000, 2050)]  # >100 rows: several pages
            signals = [signal_record(b, p) for b in mine for p in periods]
            signals.append({**signal_record(mine[0], "2090"), "signal_type": "job_posting"})
            self._add("signals", market, signals)
            self._add(
                "job_postings",
                market,
                [{"record_key": f"job:{market}:1", "title": "x"}],
            )
        self._add("source_sites", "GLOBAL", [site_record(b) for b in WAVE1])
        sync_catalog(self)

    def _add(self, dataset: str, market: str, records: list[dict[str, Any]]) -> None:
        chunks = [records[i : i + bi.PAGE_LIMIT] for i in range(0, len(records), bi.PAGE_LIMIT)]
        self.manifest[(dataset, market)] = len(records)
        entries = []
        for i, chunk in enumerate(chunks or [[]]):
            cursor = f"p{i + 1}" if i < len(chunks) - 1 else None
            entries.append(
                {
                    "status": 200,
                    "body": {
                        "schema_version": "2.1.0",
                        "dataset": dataset,
                        "market": market,
                        "revision": f"rev-{dataset}-{market}",
                        "policy_version": "1",
                        "permission_revision": "perm-1",
                        "permission_observed_at": "2026-11-30T03:00:00+00:00",
                        "permission_snapshot": "snap-1",
                        "export_id": "export-1",
                        "exported_at": "2026-11-30T00:00:00+00:00",
                        "records": chunk,
                        "total_records": len(records),
                        "next_cursor": cursor,
                    },
                }
            )
        self.pages[(dataset, market)] = entries

    def write(self, root: Path) -> Path:
        (root / "pages").mkdir(parents=True, exist_ok=True)
        (root / "catalog.json").write_text(json.dumps(self.catalog), encoding="utf-8")
        for (dataset, market), entries in self.pages.items():
            path = root / "pages" / f"{dataset}.{market}.json"
            path.write_text(json.dumps(entries), encoding="utf-8")
        return root


def sync_catalog(bee: SyntheticBee) -> None:
    revisions: dict[str, dict[str, Any]] = {}
    for (ds, m), n in sorted(bee.manifest.items()):
        revisions.setdefault(ds, {})[m] = {"revision": f"rev-{ds}-{m}", "total_records": n}
    bee.catalog["datasets"] = [
        {"name": ds, "markets": list(by_market), "market_revisions": by_market}
        for ds, by_market in revisions.items()
    ]


def row_checksum(values: dict[str, Any]) -> str:
    body = {k: v for k, v in values.items() if k != "checksum_sha256"}
    return hashlib.sha256(bi.canonical(body).encode()).hexdigest()


class FakeWriter:
    """In-memory Tables stand-in: keyed upsert. Refusals come back as `failed`, not raised."""

    def __init__(self) -> None:
        self.store: dict[str, dict[str, dict[str, Any]]] = {}
        self.calls: list[tuple[str, str, int]] = []
        self.raise_on: str | None = None  # a table whose write raises WriteError
        self.refuse_table: str | None = None
        self.refuse_pointer = False
        self.refuse_log = False

    def ensure_tables(self, cfg: bi.Config) -> None:
        self.calls.append(("ensure", "", 0))

    def upsert(self, table: str, rows: list[dict[str, Any]]) -> bi.UpsertResult:
        self.calls.append(("upsert", table, len(rows)))
        if table == self.raise_on:
            raise bi.WriteError("QUOTA_EXCEEDED")
        bucket = self.store.setdefault(table, {})
        res = bi.UpsertResult()
        for row in rows:
            ext = row["external_id"]
            refused = (
                table == self.refuse_table
                or (ext == POINTER and self.refuse_pointer)
                or (ext.startswith("run-") and self.refuse_log)
            )
            if refused:
                res.failed += 1
                continue
            if ext not in bucket:
                res.created += 1
            elif bucket[ext] == row["values"]:
                res.unchanged += 1
            else:
                res.updated += 1
            bucket[ext] = row["values"]
        return res

    def rows(self, table: str) -> list[dict[str, Any]]:
        return list(self.store.get(table, {}).values())

    def pointer(self) -> str | None:
        row = self.store.get("bee_sync_runs", {}).get(POINTER)
        return None if row is None else row["content_revision"]

    def data_upserts(self) -> list[str]:
        return [t for op, t, _ in self.calls if op == "upsert" and t in DATA_TABLES]


class FakeServer:
    """Local fake of BEE's v2 read API and the AgenticOS Tables API, on 127.0.0.1 only."""

    BEE_TOKEN = "bee-token-synthetic"
    BETTYOS_TOKEN = "bettyos-token-synthetic"

    def __init__(self, bee: SyntheticBee) -> None:
        self.bee = bee
        self.tables: dict[str, dict[str, Any]] = {}
        self.refuse_ids: set[str] = set()
        self.redirect_to: str | None = None  # every authenticated request gets a 302 here
        self.truncate_catalog = False  # the catalog body is shorter than its Content-Length
        self.truncate_error: str | None = None  # path prefix whose error body is truncated
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), _handler(self))
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    def __enter__(self) -> FakeServer:
        self.thread.start()
        return self

    def __exit__(self, *exc: object) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def table_records(self, name: str) -> dict[str, dict[str, Any]]:
        """The stored records of one table, with values keyed by column label (not id)."""
        for table in self.tables.values():
            if table["name"] == PREFIX + name:
                labels = {c["id"]: c["label"] for c in table["columns"]}
                return {
                    ext: {labels[cid]: v for cid, v in values.items()}
                    for ext, values in table["records"].items()
                }
        return {}


def _handler(state: FakeServer) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 - stdlib signature
            return

        def _send(self, status: int, obj: Any) -> None:
            raw = json.dumps(obj).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _allowed(self, token: str) -> bool:
            if "Mozilla" not in self.headers.get("User-Agent", ""):
                self._send(403, {"error": "blocked_user_agent"})  # Cloudflare-style refusal
                return False
            if self.headers.get("Authorization") != f"Bearer {token}":
                self._send(401, {"error": {"code": "AUTHENTICATION_ERROR", "message": "no"}})
                return False
            if state.truncate_error and self.path.startswith(state.truncate_error):
                raw = b'{"error": "boom"}'
                self.send_response(500)
                self.send_header("Content-Length", str(len(raw) + 50))  # body is cut short
                self.end_headers()
                self.wfile.write(raw)
                return False
            return True

        def _redirect(self) -> bool:
            if state.redirect_to is None:
                return False
            self.send_response(302)
            self.send_header("Location", state.redirect_to + self.path)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return True

        def do_GET(self) -> None:
            url = urllib.parse.urlsplit(self.path)
            query = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
            if self._redirect():
                return
            if url.path.startswith("/v2/"):
                if not self._allowed(state.BEE_TOKEN):
                    return
                if url.path == "/v2/catalog":
                    if state.truncate_catalog:
                        raw = json.dumps(state.bee.catalog).encode()
                        self.send_response(200)
                        self.send_header("Content-Length", str(len(raw) + 50))
                        self.end_headers()
                        self.wfile.write(raw)
                        return
                    self._send(200, state.bee.catalog)
                    return
                dataset = url.path.removeprefix("/v2/datasets/")
                if query.get("permission_snapshot") != state.bee.catalog["permission_snapshot"]:
                    self._send(409, {"error": "permission_changed"})
                    return
                entries = state.bee.pages.get((dataset, query.get("market", "")))
                if entries is None:
                    self._send(404, {"error": "unknown_dataset"})
                    return
                cursor = query.get("cursor")
                index = 0 if cursor is None else int(cursor.removeprefix("p"))
                entry = entries[index]
                if entry["status"] != 200:
                    self._send(entry["status"], {"error": entry["error"]})
                    return
                self._send(200, entry["body"])
                return
            if url.path == "/api/v1/tables":
                if not self._allowed(state.BETTYOS_TOKEN):
                    return
                q = query.get("q", "")  # substring match, as the Tables search does
                items = [
                    {"id": tid, "name": t["name"]}
                    for tid, t in state.tables.items()
                    if q in t["name"]
                ]
                self._send(200, {"items": items})
                return
            if url.path.startswith("/api/v1/tables/"):
                if not self._allowed(state.BETTYOS_TOKEN):
                    return
                table = state.tables.get(url.path.rsplit("/", 1)[1])
                if table is None:
                    self._send(404, {"error": {"code": "NOT_FOUND", "message": "no"}})
                    return
                self._send(200, {"columns": table["columns"]})
                return
            self._send(404, {"error": "not_found"})

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length) or b"{}")
            if self._redirect():
                return
            if self.path.startswith("/v2/"):
                self._send(405, {"error": "method_not_allowed"})
                return
            if not self._allowed(state.BETTYOS_TOKEN):
                return
            if self.path == "/api/v1/tables":
                tid = f"t{len(state.tables) + 1}"
                columns = [
                    {"id": f"{tid}-c{i}", "label": c["label"], "type": c["type"]}
                    for i, c in enumerate(body["columns"])
                ]
                state.tables[tid] = {
                    "name": body["name"],
                    "columns": columns,
                    "records": {},
                }
                self._send(201, {"id": tid, "name": body["name"], "columns": columns})
                return
            parts = self.path.strip("/").split("/")  # api, v1, tables, <id>, records, batch
            if len(parts) == 6 and parts[5] == "batch":
                table = state.tables.get(parts[3])
                if table is None:
                    self._send(404, {"error": {"code": "NOT_FOUND", "message": "no"}})
                    return
                known = {c["id"] for c in table["columns"]}
                created = updated = 0
                failed: list[dict[str, Any]] = []
                for rec in body["records"]:
                    ext, values = rec["external_id"], rec["values"]
                    if ext in state.refuse_ids:
                        failed.append({"external_id": ext, "code": "QUOTA_EXCEEDED"})
                        continue
                    if not set(values) <= known:
                        failed.append({"external_id": ext, "code": "UNKNOWN_COLUMN"})
                        continue
                    store = table["records"]
                    if ext not in store:
                        created += 1
                    elif store[ext] != values:
                        updated += 1
                    store[ext] = values
                self._send(200, {"created": created, "updated": updated, "failed": failed})
                return
            self._send(404, {"error": {"code": "NOT_FOUND", "message": "no"}})

    return Handler


class RecordingServer:
    """A second local server. It records every request it receives (it should receive none)."""

    def __init__(self) -> None:
        self.hits: list[tuple[str, str | None]] = []
        hits = self.hits

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 - stdlib signature
                return

            def _record(self) -> None:
                hits.append((self.path, self.headers.get("Authorization")))
                self.send_response(200)
                self.send_header("Content-Length", "2")
                self.end_headers()
                self.wfile.write(b"{}")

            do_GET = _record
            do_POST = _record

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    def __enter__(self) -> RecordingServer:
        self.thread.start()
        return self

    def __exit__(self, *exc: object) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()


class BeeImportTests(unittest.TestCase):
    def setUp(self) -> None:
        self.cfg = bi.load_config(YAML_PATH)
        self.bee = SyntheticBee()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        for patcher in NO_NETWORK.values():
            patcher.start()
            self.addCleanup(patcher.stop)

    def fixtures(self, bee: SyntheticBee | None = None) -> Path:
        return (bee or self.bee).write(Path(self._tmp.name) / f"fx-{id(bee or self.bee)}")

    def source(self, bee: SyntheticBee | None = None) -> bi.FixtureBee:
        return bi.FixtureBee(self.fixtures(bee))

    def run_import(
        self, writer: Any, bee: SyntheticBee | None = None, run_id: str = "r1"
    ) -> bi.Outcome:
        return bi.run(self.source(bee), self.cfg, writer, NOW, run_id)

    def seed_pointer(self, writer: FakeWriter, revision: str) -> None:
        writer.store.setdefault("bee_sync_runs", {})[POINTER] = {
            "sync_id": POINTER,
            "status": "active",
            "content_revision": revision,
        }

    def assert_discards(self, code: str, mutate: Callable[[SyntheticBee], None]) -> None:
        bee = SyntheticBee()
        mutate(bee)
        writer = FakeWriter()
        self.seed_pointer(writer, "content-0")
        outcome = self.run_import(writer, bee=bee)
        self.assertEqual((outcome.status, outcome.code), ("discarded", code))
        self.assertEqual(writer.data_upserts(), [])
        self.assertEqual(writer.pointer(), "content-0")

    # Configuration: the pinned Wave 1 set and the import scope

    def test_allowlist_is_the_17_wave1_bindings(self) -> None:
        self.assertEqual(bi.WAVE1_BINDINGS, EXPECTED_WAVE1)
        self.assertEqual(sum(b.startswith("SG:") for b in EXPECTED_WAVE1), 11)
        self.assertEqual(sum(b.startswith("TH:") for b in EXPECTED_WAVE1), 6)

    def test_yaml_with_a_swapped_in_job_board_binding_is_refused(self) -> None:
        raw = yaml.safe_load(YAML_PATH.read_text(encoding="utf-8"))
        raw["allowlist"][5] = "SG:jobstreet"
        path = Path(self._tmp.name) / "swapped.yaml"
        path.write_text(yaml.safe_dump(raw), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "exactly the 17"):
            bi.load_config(path)

    def test_yaml_requesting_a_job_dataset_is_refused(self) -> None:
        raw = yaml.safe_load(YAML_PATH.read_text(encoding="utf-8"))
        raw["tables"].append(
            {
                "name": "bee_jobs",
                "dataset": "job_postings",
                "key": ["record_key"],
                "fields": [],
            }
        )
        path = Path(self._tmp.name) / "bad.yaml"
        path.write_text(yaml.safe_dump(raw), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "may not import"):
            bi.load_config(path)

    def test_yaml_refuses_a_free_text_column(self) -> None:
        raw = yaml.safe_load(YAML_PATH.read_text(encoding="utf-8"))
        raw["tables"][2]["fields"].append({"name": "job_title", "type": "text"})
        path = Path(self._tmp.name) / "bad.yaml"
        path.write_text(yaml.safe_dump(raw), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "free-text"):
            bi.load_config(path)

    def test_job_datasets_are_never_requested(self) -> None:
        source = self.source()
        bi.run(source, self.cfg, None, NOW, "r-req")
        self.assertEqual({ds for ds, _ in source.requests}, {"sources", "source_sites", "signals"})

    # Dry run and the live guards

    def test_fixtures_flag_plans_only_and_never_builds_a_writer(self) -> None:
        out = io.StringIO()
        with (
            mock.patch.object(bi, "datetime") as frozen_datetime,
            contextlib.redirect_stdout(out),
        ):
            frozen_datetime.now.return_value = NOW
            code = bi.main(argv=["--fixtures", str(self.fixtures()), "--yaml", str(YAML_PATH)])
        summary = json.loads(out.getvalue())
        self.assertEqual(code, 0)
        self.assertEqual((summary["mode"], summary["status"]), ("dry_run", "planned"))
        self.assertEqual(summary["counts"]["bee_sources"]["rows"], 17)
        self.assertEqual(summary["counts"]["bee_sources"]["filtered"], 1)

    def test_a_bare_call_is_refused(self) -> None:
        with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
            bi.main(now=NOW, argv=[])

    def test_a_write_run_needs_the_bee_222_suppression_acknowledgement(self) -> None:
        env = {
            "BEE_IMPORT_ALLOW_LIVE": "1",
            "BEE_IMPORT_ALLOW_WRITE": "1",
            "BEE_API_URL": "https://bee.example",
            "BEE_API_TOKEN": "t",
            "BETTYOS_API_URL": "https://bettyos.example",
            "BETTYOS_TOKEN": "t",
        }
        with (
            mock.patch.dict(os.environ, env, clear=True),
            self.assertRaises(SystemExit),
            contextlib.redirect_stderr(io.StringIO()) as err,
        ):
            bi.main(now=NOW, argv=["--live", "--no-dry-run", "--yaml", str(YAML_PATH)])
        self.assertIn("bee-222-suppression-live", err.getvalue())

    def test_a_live_run_refuses_another_yaml(self) -> None:
        raw = yaml.safe_load(YAML_PATH.read_text(encoding="utf-8"))
        path = Path(self._tmp.name) / "other.yaml"
        path.write_text(yaml.safe_dump(raw), encoding="utf-8")
        env = {
            "BEE_IMPORT_ALLOW_LIVE": "1",
            "BEE_IMPORT_ALLOW_WRITE": "1",
            "BEE_API_URL": "https://bee.example",
            "BEE_API_TOKEN": "t",
            "BETTYOS_API_URL": "https://bettyos.example",
            "BETTYOS_TOKEN": "t",
        }
        with (
            mock.patch.dict(os.environ, env, clear=True),
            self.assertRaises(SystemExit),
            contextlib.redirect_stderr(io.StringIO()),
        ):
            bi.main(
                now=NOW,
                argv=[
                    "--live",
                    "--no-dry-run",
                    "--bee-222-suppression-live",
                    "--yaml",
                    str(path),
                ],
            )

    def yaml_variant(self, mutate: Callable[[list[dict[str, Any]]], None]) -> Path:
        raw = yaml.safe_load(YAML_PATH.read_text(encoding="utf-8"))
        mutate(raw["tables"])
        path = Path(self._tmp.name) / f"variant-{id(mutate)}.yaml"
        path.write_text(yaml.safe_dump(raw), encoding="utf-8")
        return path

    def test_the_signals_filter_is_pinned_by_dataset(self) -> None:
        def loosen(tables: list[dict[str, Any]]) -> None:
            for t in tables:
                if t["name"] == "bee_observations":
                    t["filter"]["equals"] = "macro-observation"

        def rename_keeps_the_pin(tables: list[dict[str, Any]]) -> None:
            for t in tables:
                if t["name"] == "bee_observations":
                    t["name"] = "bee_obs_renamed"

        def unfiltered_signals_table(tables: list[dict[str, Any]]) -> None:
            tables.append(
                {
                    "name": "bee_signals_raw",
                    "dataset": "signals",
                    "key": ["record_key"],
                    "fields": [],
                }
            )

        def signal_type_on_another_dataset(tables: list[dict[str, Any]]) -> None:
            for t in tables:
                if t["name"] == "bee_sources":
                    t["fields"].append({"name": "signal_type", "type": "text"})

        with self.assertRaisesRegex(ValueError, "pinned signals filter"):
            bi.load_config(self.yaml_variant(loosen))
        with self.assertRaisesRegex(ValueError, "pinned signals filter"):
            bi.load_config(self.yaml_variant(unfiltered_signals_table))
        with self.assertRaisesRegex(ValueError, "without a pin"):
            bi.load_config(self.yaml_variant(signal_type_on_another_dataset))
        renamed = bi.load_config(self.yaml_variant(rename_keeps_the_pin))
        self.assertIn("bee_obs_renamed", [t.name for t in renamed.tables])

    def test_each_unsafe_flag_combination_exits_before_any_network(self) -> None:
        root = self.fixtures()
        full_env = {
            "BEE_IMPORT_ALLOW_LIVE": "1",
            "BEE_IMPORT_ALLOW_WRITE": "1",
            "BEE_API_URL": "https://bee.example",
            "BEE_API_TOKEN": "t",
            "BETTYOS_API_URL": "https://bettyos.example",
            "BETTYOS_TOKEN": "t",
        }
        without = {k: v for k, v in full_env.items() if k != "BETTYOS_TOKEN"}
        ack = ["--bee-222-suppression-live"]
        # Each case passes the acknowledgement, so the guard under test is the one that refuses.
        # The expected text is checked, so a refusal from another guard fails the case.
        cases = {
            "fixtures with no-dry-run": (
                ["--fixtures", str(root), "--no-dry-run"],
                full_env,
                "fixtures is dry run only",
            ),
            "live without no-dry-run": (
                ["--live", *ack],
                full_env,
                "--live needs --no-dry-run",
            ),
            "live with no guards": (
                ["--live", "--no-dry-run", *ack],
                {},
                "needs BEE_IMPORT_ALLOW_LIVE=1",
            ),
            "live with only the read guard": (
                ["--live", "--no-dry-run", *ack],
                {
                    "BEE_IMPORT_ALLOW_LIVE": "1",
                    **{k: v for k, v in full_env.items() if "ALLOW" not in k},
                },
                "needs BEE_IMPORT_ALLOW_WRITE=1",
            ),
            "live over plain http": (
                ["--live", "--no-dry-run", *ack],
                {**full_env, "BEE_API_URL": "http://bee.example"},
                "https",
            ),
            "live without betty token": (
                ["--live", "--no-dry-run", *ack],
                without,
                "needs BETTYOS_TOKEN",
            ),
        }
        for name, (argv, env, expected) in cases.items():
            with self.subTest(name), mock.patch.dict(os.environ, env, clear=True):
                err = io.StringIO()
                with (
                    self.assertRaises(SystemExit),
                    contextlib.redirect_stderr(err),
                ):
                    bi.main(now=NOW, argv=[*argv, "--yaml", str(YAML_PATH)])
                self.assertIn(expected, err.getvalue())

    def test_a_table_past_the_first_page_is_found_not_recreated(self) -> None:
        label = "Betty · bee_obs"
        calls: list[tuple[str, str]] = []

        def fake_call(method: str, path: str, body: Any = None) -> Any:
            calls.append((method, path))
            if method == "POST":
                raise AssertionError("a table that exists must not be created again")
            skip = int(urllib.parse.parse_qs(path.partition("?")[2])["skip"][0])
            if skip == 0:
                return {"items": [{"name": f"other {i}", "id": str(i)} for i in range(100)]}
            return {"items": [{"name": label, "id": "found"}]}

        tables = bi.BettyTables("https://bettyos.example", "t")
        with mock.patch.object(bi.BettyTables, "_call", side_effect=fake_call):
            match = tables._find_table(label)
        self.assertEqual(match, {"name": label, "id": "found"})
        self.assertEqual(len(calls), 2)  # page 0 misses, page 1 hits: no further pages

    def test_an_archived_table_with_the_import_name_is_refused_not_recreated(
        self,
    ) -> None:
        label = "Betty · bee_obs"
        calls: list[tuple[str, str]] = []

        def fake_call(method: str, path: str, body: Any = None) -> Any:
            calls.append((method, path))
            if method == "POST":
                raise AssertionError("an archived table must not be duplicated")
            query = urllib.parse.parse_qs(path.partition("?")[2])
            self.assertEqual(query.get("include_archived"), ["true"])
            return {
                "items": [
                    {
                        "name": label,
                        "id": "archived",
                        "archived_at": "2026-12-01T00:00:00Z",
                    }
                ]
            }

        tables = bi.BettyTables("https://bettyos.example", "t")
        with (
            mock.patch.object(bi.BettyTables, "_call", side_effect=fake_call),
            self.assertRaisesRegex(bi.WriteError, "TABLE_ARCHIVED:Betty · bee_obs"),
        ):
            tables._find_table(label)
        self.assertEqual(len(calls), 1)

    def test_an_endless_table_listing_stops_instead_of_creating(self) -> None:
        full_page = {"items": [{"name": f"other {i}", "id": str(i)} for i in range(100)]}
        tables = bi.BettyTables("https://bettyos.example", "t")
        with (
            mock.patch.object(bi.BettyTables, "_call", return_value=full_page),
            self.assertRaisesRegex(bi.WriteError, "TOO_MANY_TABLES"),
        ):
            tables._find_table("Betty · bee_obs")

    def test_check_base_url_requires_https_except_localhost(self) -> None:
        self.assertEqual(bi.check_base_url("https://bee.example/", "X"), "https://bee.example")
        self.assertEqual(bi.check_base_url("http://127.0.0.1:9", "X"), "http://127.0.0.1:9")
        for bad in ("http://bee.example", "ftp://bee.example", "https://"):
            with self.subTest(bad), self.assertRaises(ValueError):
                bi.check_base_url(bad, "X")

    # Staging, manifest and page validation

    def test_provenance_values_match_the_fixture(self) -> None:
        writer = FakeWriter()
        self.assertEqual(self.run_import(writer).status, "promoted")
        for table in (*DATA_TABLES, "bee_sync_runs"):
            for values in writer.rows(table):
                for col in self.cfg.provenance:
                    self.assertIsNotNone(values.get(col), (table, col))
                self.assertEqual(values["checksum_sha256"], row_checksum(values), table)
        src_key = "content-1|bee_sources|SG|src:SG:dos_population"
        source = writer.store["bee_sources"][src_key]
        self.assertEqual(
            {
                k: source[k]
                for k in (
                    "binding_key",
                    "source_permission",
                    "legal_status",
                    "review_state",
                    "collection_state",
                    "export_id",
                    "exported_at",
                    "content_revision",
                    "permission_revision",
                    "policy_version",
                    "record_key",
                    "fetched_at",
                )
            },
            {
                "binding_key": "SG:dos_population",
                "source_permission": "approved",
                "legal_status": "approved",
                "review_state": "not_applicable",
                "collection_state": "persist",
                "export_id": "export-1",
                "exported_at": "2026-11-30T00:00:00+00:00",
                "content_revision": "content-1",
                "permission_revision": "perm-1",
                "policy_version": "1",
                "record_key": "src:SG:dos_population",
                # permission_observed_at, not a fetch time:
                "fetched_at": "2026-11-30T03:00:00+00:00",
            },
        )
        obs_key = "content-1|bee_observations|SG|sig:SG:dos_population:2000"
        obs = writer.store["bee_observations"][obs_key]
        self.assertEqual(obs["fetched_at"], "2026-11-30T03:00:00+00:00")
        self.assertEqual(obs["legal_status"], "approved")
        self.assertEqual(
            (obs["indicator"], obs["period"], obs["value"], obs["unit"]),
            ("synthetic-indicator", "2000", "1.5", "percent"),
        )
        self.assertEqual(json.loads(obs["dimensions"])["sex"], "all")
        self.assertNotIn("value", json.loads(obs["dimensions"]))
        site = writer.store["bee_inventory"]["content-1|bee_inventory|GLOBAL|dos_population_sg"]
        self.assertEqual(site["binding_key"], "SG:dos_population")

    def test_only_the_newest_version_of_a_figure_is_imported(self) -> None:
        bee = SyntheticBee()
        records = [r for e in bee.pages[("signals", "SG")] for r in e["body"]["records"]]
        revised = signal_record("SG:dos_population", "2000", version=2)
        revised["dimensions"]["value"] = "1.7"
        bee._add("signals", "SG", [revised, *records])
        sync_catalog(bee)
        writer = FakeWriter()
        self.assertEqual(self.run_import(writer, bee=bee).status, "promoted")
        found = [
            row["value"]
            for row in writer.rows("bee_observations")
            if (row["binding_key"], row["period"]) == ("SG:dos_population", "2000")
        ]
        self.assertEqual(found, ["1.7"])

    def test_a_record_without_a_source_is_skipped_only_when_it_is_a_job_ad(self) -> None:
        def add(signal_type: str) -> Callable[[SyntheticBee], None]:
            def mutate(bee: SyntheticBee) -> None:
                records = [r for e in bee.pages[("signals", "SG")] for r in e["body"]["records"]]
                lost = signal_record("SG:dos_population", "2091")
                records.append({**lost, "signal_type": signal_type, "source_keys": []})
                bee._add("signals", "SG", records)
                sync_catalog(bee)

            return mutate

        bee = SyntheticBee()
        add("job_posting")(bee)
        writer = FakeWriter()
        self.assertEqual(self.run_import(writer, bee=bee).status, "promoted")
        self.assertEqual(len(writer.rows("bee_observations")), 17 * 50)
        self.assert_discards("unbound_record", add("macro_observation"))

    def test_a_site_no_wave1_source_uses_is_not_imported(self) -> None:
        bee = SyntheticBee()
        sites = [site_record(b) for b in (*WAVE1, "SG:jobstreet")]
        bee._add("source_sites", "GLOBAL", sites)
        sync_catalog(bee)
        writer = FakeWriter()
        self.assertEqual(self.run_import(writer, bee=bee).status, "promoted")
        self.assertEqual(len(writer.rows("bee_inventory")), 17)

    def test_free_text_and_unlisted_bindings_are_not_imported(self) -> None:
        writer = FakeWriter()
        self.run_import(writer)
        blob = json.dumps({t: writer.rows(t) for t in DATA_TABLES}, default=str)
        for leaked in (
            "leaked free text",
            "mycareersfuture",
            "jobstreet",
            "job:",
            "title",
        ):
            self.assertNotIn(leaked, blob)
        self.assertEqual(len(writer.rows("bee_sources")), 17)
        self.assertEqual(len(writer.rows("bee_observations")), 17 * 50)  # job signal filtered

    def test_a_job_board_binding_in_a_sources_page_is_filtered_not_imported(
        self,
    ) -> None:
        bee = SyntheticBee()
        body = bee.pages[("sources", "SG")][0]["body"]
        body["records"].append({**source_record("SG:jobstreet"), "record_key": "src:jobstreet"})
        body["total_records"] = len(body["records"])
        bee.manifest[("sources", "SG")] = len(body["records"])
        sync_catalog(bee)
        writer = FakeWriter()
        self.assertEqual(self.run_import(writer, bee=bee).status, "promoted")
        self.assertEqual(len(writer.rows("bee_sources")), 17)

    def test_a_record_mixing_a_listed_and_a_job_board_binding_discards(self) -> None:
        def mutate(bee: SyntheticBee) -> None:
            bee.pages[("sources", "SG")][0]["body"]["records"][0]["source_keys"] = [
                "SG:dos_population",
                "SG:jobstreet",
            ]

        self.assert_discards("mixed_bindings", mutate)

    def test_wrong_signal_type_that_empties_a_binding_discards(self) -> None:
        def mutate(bee: SyntheticBee) -> None:
            for entry in bee.pages[("signals", "SG")]:
                for rec in entry["body"]["records"]:
                    rec["signal_type"] = "macro-observation"  # typo: nothing matches

        self.assert_discards("filter_empty", mutate)

    def test_policy_mismatch_on_an_allowlisted_source_discards(self) -> None:
        def mutate(bee: SyntheticBee) -> None:
            source = bee.pages[("sources", "SG")][0]["body"]["records"][0]
            source["configuration"]["mode"] = source["database"]["mode"] = "review_only"

        def database_differs(bee: SyntheticBee) -> None:
            source = bee.pages[("sources", "SG")][0]["body"]["records"][0]
            source["database"]["legal_status"] = "pending"

        self.assert_discards("policy_mismatch", mutate)
        self.assert_discards("policy_mismatch", database_differs)

    def test_missing_allowlisted_binding_discards(self) -> None:
        def mutate(bee: SyntheticBee) -> None:
            body = bee.pages[("sources", "TH")][0]["body"]
            body["records"] = [
                r for r in body["records"] if r["source_keys"] != ["TH:worldbank_gdp"]
            ]
            body["total_records"] = len(body["records"])
            bee.manifest[("sources", "TH")] = len(body["records"])
            sync_catalog(bee)

        self.assert_discards("allowlist_missing", mutate)

    def test_catalog_checks_refuse_a_stale_export_and_expired_permission(self) -> None:
        cases = {
            "inventory_stale": ("exported_at", "2026-11-28T03:59:00+00:00"),
            "permission_expired": (
                "permission_observed_at",
                "2026-11-29T03:00:00+00:00",
            ),
        }
        for code, (field_name, value) in cases.items():
            with self.subTest(code=code):
                bee = SyntheticBee()
                bee.catalog[field_name] = value
                writer = FakeWriter()
                outcome = self.run_import(writer, bee=bee)
                self.assertEqual((outcome.status, outcome.code), ("discarded", code))
                self.assertEqual(writer.data_upserts(), [])

    def test_manifest_with_an_unknown_dataset_discards(self) -> None:
        def mutate(bee: SyntheticBee) -> None:
            bee.catalog["datasets"].append(
                {
                    "name": "mystery",
                    "market_revisions": {"SG": {"revision": "r", "total_records": 0}},
                }
            )

        self.assert_discards("manifest_unknown_dataset", mutate)

    def test_out_of_scope_records_do_not_dilute_the_type_filter_share(self) -> None:
        def mutate(bee: SyntheticBee) -> None:
            records = [r for e in bee.pages[("signals", "SG")] for r in e["body"]["records"]]
            for i, rec in enumerate(records):
                if i % 3 == 0:
                    rec["signal_type"] = "job_posting"
            extra = [signal_record("SG:jobstreet", f"x{i}") for i in range(1500)]
            bee.pages[("signals", "SG")] = []
            bee._add("signals", "SG", records + extra)
            sync_catalog(bee)

        self.assert_discards("filter_fraction", mutate)

    def test_a_type_filter_that_drops_a_large_share_discards(self) -> None:
        def mutate(bee: SyntheticBee) -> None:
            for entry in bee.pages[("signals", "SG")]:
                for i, rec in enumerate(entry["body"]["records"]):
                    if i % 3 == 0:
                        rec["signal_type"] = "job_posting"  # about a third of SG signals

        self.assert_discards("filter_fraction", mutate)

    def test_malformed_catalog_and_pages_discard_with_a_clear_code(self) -> None:
        def no_datasets(bee: SyntheticBee) -> None:
            bee.catalog["datasets"] = "not-a-list"

        def bad_total(bee: SyntheticBee) -> None:
            bee.catalog["datasets"][0]["market_revisions"]["SG"]["total_records"] = "12"

        def no_records(bee: SyntheticBee) -> None:
            del bee.pages[("sources", "SG")][0]["body"]["records"]

        def records_not_list(bee: SyntheticBee) -> None:
            bee.pages[("sources", "SG")][0]["body"]["records"] = "x"

        def record_not_object(bee: SyntheticBee) -> None:
            bee.pages[("sources", "SG")][0]["body"]["records"][0] = 5

        def total_is_text(bee: SyntheticBee) -> None:
            bee.pages[("sources", "SG")][0]["body"]["total_records"] = "17"

        def cursor_is_int(bee: SyntheticBee) -> None:
            bee.pages[("sources", "SG")][0]["body"]["next_cursor"] = 2

        def page_not_object(bee: SyntheticBee) -> None:
            bee.pages[("sources", "SG")][0]["body"] = ["not", "an", "object"]

        cases = {
            "malformed_catalog": (no_datasets, "malformed_catalog"),
            "malformed_catalog_total": (bad_total, "malformed_catalog"),
            "malformed_page_records_missing": (no_records, "malformed_page"),
            "malformed_page_records_type": (records_not_list, "malformed_page"),
            "malformed_page_record": (record_not_object, "malformed_page"),
            "malformed_page_total": (total_is_text, "malformed_page"),
            "malformed_page_cursor": (cursor_is_int, "malformed_page"),
            "malformed_page_body": (page_not_object, "malformed_page"),
        }
        for name, (mutate, code) in cases.items():
            with self.subTest(name):
                bee = SyntheticBee()
                mutate(bee)
                writer = FakeWriter()
                outcome = self.run_import(writer, bee=bee)
                self.assertEqual((outcome.status, outcome.code), ("discarded", code))
                self.assertEqual(writer.data_upserts(), [])

    def test_unreadable_fixture_fails_the_run_and_writes_nothing(self) -> None:
        root = self.fixtures()
        (root / "pages" / "sources.SG.json").write_text("{not json", encoding="utf-8")
        writer = FakeWriter()
        outcome = bi.run(bi.FixtureBee(root), self.cfg, writer, NOW, "r-bad")
        self.assertEqual((outcome.status, outcome.code), ("failed", "fixture_unreadable"))
        self.assertEqual(writer.data_upserts(), [])

    def test_revision_mismatch_discards_and_keeps_the_prior_revision(self) -> None:
        def mutate(bee: SyntheticBee) -> None:
            bee.pages[("signals", "SG")][0]["body"]["revision"] = "rev-other"

        self.assert_discards("revision_mismatch", mutate)

    def test_409_and_503_codes_discard_the_candidate(self) -> None:
        cases = {
            "revision_changed": (409, "revision_changed"),
            "permission_changed": (409, "permission_changed"),
            "permission_expired": (409, "permission_expired"),
            "source_changed": (409, "source_changed"),
            "review_changed": (409, "review_changed"),
            "generation_changed": (409, "generation_changed"),
            "inventory_unavailable": (503, "inventory_unavailable"),
            "inventory_stale": (503, "inventory_stale"),
        }
        for code, (status, error) in cases.items():
            with self.subTest(code=code):
                bee = SyntheticBee()
                bee.pages[("signals", "TH")] = [{"status": status, "error": error}]
                writer = FakeWriter()
                self.seed_pointer(writer, "content-0")
                outcome = self.run_import(writer, bee=bee)
                self.assertEqual((outcome.status, outcome.code), ("discarded", code))
                self.assertEqual(writer.data_upserts(), [])
                self.assertEqual(writer.pointer(), "content-0")

    def test_a_409_on_a_later_page_discards_everything(self) -> None:
        writer = FakeWriter()
        self.seed_pointer(writer, "content-0")
        self.bee.pages[("signals", "TH")][1] = {
            "status": 409,
            "error": "permission_changed",
        }
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("discarded", "permission_changed"))
        self.assertEqual(writer.data_upserts(), [])
        self.assertEqual(writer.pointer(), "content-0")

    def test_partial_page_with_a_cursor_discards(self) -> None:
        writer = FakeWriter()
        entries = self.bee.pages[("signals", "SG")]
        self.assertGreater(len(entries), 1, "fixture must span two pages")
        entries[0]["body"]["records"] = entries[0]["body"]["records"][:-1]
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("discarded", "partial_page"))
        self.assertEqual(writer.data_upserts(), [])

    def test_last_page_short_of_the_manifest_total_discards(self) -> None:
        writer = FakeWriter()
        entries = self.bee.pages[("signals", "SG")]
        entries[-1]["body"]["records"] = entries[-1]["body"]["records"][:-1]
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("discarded", "partial_page"))

    def test_an_empty_dataset_is_one_page_and_imports_nothing(self) -> None:
        bee = SyntheticBee()
        bee._add("source_sites", "GLOBAL", [])
        sync_catalog(bee)
        writer = FakeWriter()
        outcome = self.run_import(writer, bee=bee)
        self.assertEqual(outcome.status, "promoted")
        self.assertEqual(outcome.counts["bee_inventory"]["created"], 0)

    # Promote, pointer and per-record refusals

    def test_pointer_moves_only_after_every_data_table_is_written(self) -> None:
        writer = FakeWriter()
        self.seed_pointer(writer, "content-0")
        outcome = self.run_import(writer)
        self.assertEqual(outcome.status, "promoted")
        self.assertEqual(writer.pointer(), "content-1")
        ops = [t for _, t, _ in writer.calls]
        last_data = max(i for i, t in enumerate(ops) if t in DATA_TABLES)
        self.assertLess(last_data, ops.index("bee_sync_runs"))

    def test_a_failed_data_write_leaves_the_pointer_where_it_was(self) -> None:
        writer = FakeWriter()
        writer.raise_on = "bee_observations"
        self.seed_pointer(writer, "content-0")
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("failed", "QUOTA_EXCEEDED"))
        self.assertEqual(writer.pointer(), "content-0")

    def test_a_refused_data_record_fails_the_run_and_keeps_the_pointer(self) -> None:
        writer = FakeWriter()
        writer.refuse_table = "bee_sources"
        self.seed_pointer(writer, "content-0")
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("failed", "write_failed:bee_sources"))
        self.assertEqual(writer.pointer(), "content-0")

    def test_a_refused_pointer_record_is_failed_not_promoted(self) -> None:
        writer = FakeWriter()
        writer.refuse_pointer = True
        self.seed_pointer(writer, "content-0")
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("failed", "pointer_refused"))
        self.assertEqual(writer.pointer(), "content-0")

    def test_a_refused_run_log_row_makes_the_run_not_ok(self) -> None:
        writer = FakeWriter()
        writer.refuse_log = True
        outcome = self.run_import(writer)
        self.assertEqual(outcome.status, "promoted")
        self.assertFalse(outcome.log_written)

    def test_idempotent_rerun_creates_no_duplicates(self) -> None:
        writer = FakeWriter()
        self.assertEqual(self.run_import(writer, run_id="r1").status, "promoted")
        snapshot = {t: dict(writer.store[t]) for t in DATA_TABLES}
        second = self.run_import(writer, run_id="r2")
        self.assertEqual(second.status, "promoted")
        for table in DATA_TABLES:
            self.assertEqual(writer.store[table], snapshot[table], table)
            self.assertEqual(second.counts[table]["created"], 0, table)
            self.assertEqual(second.counts[table]["updated"], 0, table)
            self.assertGreater(second.counts[table]["unchanged"], 0, table)
        self.assertEqual(
            {t: len(snapshot[t]) for t in DATA_TABLES},
            {"bee_sources": 17, "bee_observations": 17 * 50, "bee_inventory": 17},
        )


class HttpTests(unittest.TestCase):
    """BeeLive and BettyTables against the local fake server. Nothing leaves 127.0.0.1."""

    def setUp(self) -> None:
        self.bee = SyntheticBee()
        self.cfg = bi.load_config(YAML_PATH)
        no_proxy = {
            "NO_PROXY": "127.0.0.1,localhost",
            "no_proxy": "127.0.0.1,localhost",
        }
        env = mock.patch.dict(os.environ, no_proxy)
        env.start()
        self.addCleanup(env.stop)
        self.server = FakeServer(self.bee).__enter__()
        self.addCleanup(self.server.__exit__, None, None, None)

    def bee_live(self, token: str = FakeServer.BEE_TOKEN) -> bi.BeeLive:
        return bi.BeeLive(self.server.url, token)

    def tables(self) -> bi.BettyTables:
        return bi.BettyTables(self.server.url, FakeServer.BETTYOS_TOKEN)

    def pointer_revision(self) -> str:
        return self.server.table_records("bee_sync_runs")[POINTER]["content_revision"]

    def test_live_catalog_and_pages_send_the_user_agent_and_token(self) -> None:
        live = self.bee_live()
        self.assertEqual(live.catalog(), self.bee.catalog)
        page = live.page("sources", "SG", "snap-1", "rev-sources-SG", None)
        self.assertEqual(page["dataset"], "sources")
        self.assertEqual(len(page["records"]), 12)

    def test_wrong_token_or_missing_user_agent_is_refused(self) -> None:
        with self.assertRaises(bi.BeeError) as ctx:
            self.bee_live("wrong").catalog()
        self.assertEqual(ctx.exception.status, 401)
        with (
            mock.patch.object(bi, "USER_AGENT", "python-urllib"),
            self.assertRaises(bi.BeeError) as ctx,
        ):
            self.bee_live().catalog()
        self.assertEqual(ctx.exception.status, 403)

    def test_a_bee_409_over_http_discards_the_candidate(self) -> None:
        self.bee.pages[("signals", "SG")] = [{"status": 409, "error": "source_changed"}]
        outcome = bi.run(self.bee_live(), self.cfg, None, NOW, "h-409")
        self.assertEqual((outcome.status, outcome.code), ("discarded", "source_changed"))

    def test_bettyos_upsert_counts_and_pointer_over_http(self) -> None:
        outcome = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-1")
        self.assertEqual(outcome.status, "promoted")
        self.assertEqual(outcome.counts["bee_sources"]["created"], 17)
        self.assertEqual(outcome.counts["bee_observations"]["created"], 17 * 50)
        self.assertEqual(self.pointer_revision(), "content-1")
        again = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-2")
        self.assertEqual(again.counts["bee_sources"], {"created": 0, "updated": 0, "unchanged": 17})

    def test_a_refused_pointer_over_http_keeps_the_prior_pointer(self) -> None:
        bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-1")
        self.bee.catalog["content_revision"] = "content-2"
        self.server.refuse_ids.add(POINTER)
        outcome = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-2")
        self.assertEqual((outcome.status, outcome.code), ("failed", "pointer_refused"))
        self.assertEqual(self.pointer_revision(), "content-1")

    def test_a_redirect_is_refused_and_the_token_is_not_forwarded(self) -> None:
        with RecordingServer() as other:
            self.server.redirect_to = other.url
            with self.assertRaises(bi.BeeError) as ctx:
                self.bee_live().catalog()
            self.assertEqual((ctx.exception.status, ctx.exception.code), (302, "redirect_refused"))
            with self.assertRaises(bi.WriteError) as wctx:
                self.tables().ensure_tables(self.cfg)
            self.assertEqual(wctx.exception.code, "REDIRECT_REFUSED")
            self.assertEqual(other.hits, [])

    def test_a_redirected_live_run_fails_and_writes_nothing(self) -> None:
        with RecordingServer() as other:
            self.server.redirect_to = other.url
            outcome = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-302")
            self.assertEqual((outcome.status, outcome.code), ("failed", "redirect_refused"))
            self.assertEqual(other.hits, [])
            self.assertEqual(self.server.table_records("bee_sources"), {})

    def test_a_truncated_error_body_from_bee_is_a_code_not_a_traceback(self) -> None:
        self.server.truncate_error = "/v2/"
        outcome = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-te-bee")
        self.assertEqual((outcome.status, outcome.code), ("failed", "http_error"))
        runs = self.server.table_records("bee_sync_runs")
        self.assertEqual([r["status"] for r in runs.values()], ["failed"])
        self.assertEqual(self.server.table_records("bee_sources"), {})

    def test_a_truncated_error_body_from_tables_fails_without_a_traceback(self) -> None:
        self.server.truncate_error = "/api/v1/"
        outcome = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-te-tables")
        self.assertEqual((outcome.status, outcome.code), ("failed", "HTTP_ERROR"))
        self.assertFalse(outcome.log_written)

    def test_a_discard_with_a_truncated_tables_error_reports_no_log_row(self) -> None:
        self.bee.pages[("signals", "TH")] = [{"status": 409, "error": "source_changed"}]
        self.server.truncate_error = "/api/v1/"
        outcome = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-dt")
        self.assertEqual((outcome.status, outcome.code), ("discarded", "source_changed"))
        self.assertFalse(outcome.log_written)

    def test_tables_lookup_matches_the_exact_name_not_a_prefix(self) -> None:
        self.server.tables["tdecoy"] = {
            "name": PREFIX + "bee_sources_legacy",
            "columns": [],
            "records": {},
        }
        outcome = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-decoy")
        self.assertEqual(outcome.status, "promoted")
        names = [t["name"] for t in self.server.tables.values()]
        self.assertEqual(names.count(PREFIX + "bee_sources"), 1)
        self.assertEqual(len(self.server.table_records("bee_sources")), 17)
        self.assertEqual(self.server.tables["tdecoy"]["records"], {})

    def test_a_truncated_response_fails_the_run_with_a_code(self) -> None:
        self.server.truncate_catalog = True
        outcome = bi.run(self.bee_live(), self.cfg, None, NOW, "h-trunc")
        self.assertEqual((outcome.status, outcome.code), ("failed", "network_error"))

    def test_a_discard_over_http_logs_a_run_row_and_writes_no_data(self) -> None:
        self.bee.pages[("signals", "TH")] = [{"status": 409, "error": "source_changed"}]
        outcome = bi.run(self.bee_live(), self.cfg, self.tables(), NOW, "h-d")
        self.assertEqual((outcome.status, outcome.code), ("discarded", "source_changed"))
        self.assertTrue(outcome.log_written)
        runs = self.server.table_records("bee_sync_runs")
        self.assertEqual([r["status"] for r in runs.values()], ["discarded"])
        self.assertEqual(self.server.table_records("bee_sources"), {})

    def test_plain_http_to_a_remote_host_is_refused_before_any_call(self) -> None:
        with self.assertRaises(ValueError):
            bi.BettyTables("http://10.0.0.5", "t")
        with self.assertRaises(ValueError):
            bi.BeeLive("http://bee.example", "t")

    def test_live_write_run_end_to_end_through_main(self) -> None:
        env = {
            "BEE_IMPORT_ALLOW_LIVE": "1",
            "BEE_IMPORT_ALLOW_WRITE": "1",
            "BEE_API_URL": self.server.url,
            "BEE_API_TOKEN": FakeServer.BEE_TOKEN,
            "BETTYOS_API_URL": self.server.url,
            "BETTYOS_TOKEN": FakeServer.BETTYOS_TOKEN,
            "NO_PROXY": "127.0.0.1,localhost",
        }
        out = io.StringIO()
        with (
            mock.patch.dict(os.environ, env, clear=True),
            mock.patch.object(bi, "datetime") as frozen_datetime,
            contextlib.redirect_stdout(out),
        ):
            frozen_datetime.now.return_value = NOW
            code = bi.main(
                argv=[
                    "--live",
                    "--no-dry-run",
                    "--bee-222-suppression-live",
                    "--yaml",
                    str(YAML_PATH),
                ],
            )
        summary = json.loads(out.getvalue())
        self.assertEqual(code, 0)
        self.assertEqual((summary["mode"], summary["status"]), ("write", "promoted"))
        self.assertEqual(len(self.server.table_records("bee_sources")), 17)
        self.assertEqual(len(self.server.table_records("bee_inventory")), 11 + 6)


if __name__ == "__main__":
    unittest.main()
