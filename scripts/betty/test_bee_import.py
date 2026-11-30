#!/usr/bin/env python3
"""Tests for bee_import.py (issue #219). Synthetic fixtures only; no network, no BettyOS.

    python3 scripts/betty/test_bee_import.py
"""

import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from unittest import mock

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import bee_import as bi  # noqa: E402

NOW = datetime(2026, 11, 30, 4, 0, tzinfo=UTC)
NOW_ISO = NOW.isoformat()
MARKETS = ("SG", "TH")
# The 17 Wave 1 bindings, written out independently of bee_tables.yaml.
WAVE1 = [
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
]
DATA_TABLES = ("bee_sources", "bee_observations", "bee_inventory")
YAML_PATH = HERE / "bee_tables.yaml"


def provenance_of(binding: str) -> dict[str, Any]:
    return {
        "source_permission": "permitted",
        "collection_state": "collected",
        "review_state": "approved",
    }


def source_record(binding: str) -> dict[str, Any]:
    return {
        "record_key": f"src:{binding}",
        "market": binding.split(":", 1)[0],
        "source_keys": [binding],
        "mode": "persist",
        "enabled": True,
        "legal_status": "approved",
        "content_permitted": True,
        "evidence_permitted": True,
        "evidence_eligible": True,
        **provenance_of(binding),
    }


def site_record(binding: str) -> dict[str, Any]:
    return {
        "record_key": f"site:{binding}",
        "market": binding.split(":", 1)[0],
        "source_keys": [binding],
        "evidence_eligible": True,
        "lineage_complete": True,
        "withholding_reason": None,
        "content_availability": "available",
        **provenance_of(binding),
    }


def signal_record(binding: str, period: str) -> dict[str, Any]:
    return {
        "record_key": f"sig:{binding}:{period}",
        "market": binding.split(":", 1)[0],
        "source_keys": [binding],
        "signal_type": "macro_observation",
        "indicator": "synthetic-indicator",
        "period": period,
        "value": "1.5",
        "unit": "percent",
        "dimensions": {"sex": "all"},
        "evidence_eligible": True,
        "lineage_complete": True,
        "withholding_reason": None,
        "fetched_at": "2026-11-29T20:00:00+00:00",
        **provenance_of(binding),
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
        sites = [b for b in WAVE1]
        for market in MARKETS:
            mine = [b for b in WAVE1 if b.startswith(market + ":")]
            sources = [source_record(b) for b in mine]
            if market == "SG":
                sources.append(
                    {
                        **source_record("SG:mycareersfuture"),
                        "mode": "persist",
                        "legal_status": "pending",
                        "title": "Senior engineer at ACME",
                    }
                )
                sources[0]["title"] = "leaked free text"
            self._add("sources", market, sources)
            self._add("source_sites", market, [site_record(b) for b in sites if b in mine])
            periods = [str(year) for year in range(2000, 2050)]  # >100 rows: multi-page
            signals = [signal_record(b, p) for b in mine for p in periods]
            signals.append({**signal_record(mine[0], "2090"), "signal_type": "job_posting"})
            self._add("signals", market, signals)
            self._add(
                "job_postings",
                market,
                [{"record_key": f"job:{market}:1", "source_keys": ["SG:jobstreet"], "title": "x"}],
            )
        self.catalog["datasets"] = [
            {
                "name": ds,
                "market": m,
                "revision": f"rev-{ds}-{m}",
                "total_records": self.manifest[(ds, m)],
            }
            for (ds, m) in sorted(self.manifest)
        ]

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


class FakeWriter:
    """In-memory stand-in for the Tables API: keyed upsert, optional failure on one data table."""

    def __init__(self, fail_table: str | None = None) -> None:
        self.store: dict[str, dict[str, dict[str, Any]]] = {}
        self.calls: list[tuple[str, str, int]] = []
        self.fail_table = fail_table
        self.pointer_written = False

    def ensure_tables(self, cfg: bi.Config) -> None:
        self.calls.append(("ensure", "", 0))

    def upsert(self, table: str, rows: list[dict[str, Any]]) -> bi.UpsertResult:
        self.calls.append(("upsert", table, len(rows)))
        if table == self.fail_table:
            raise bi.WriteError("QUOTA_EXCEEDED")
        bucket = self.store.setdefault(table, {})
        res = bi.UpsertResult()
        for row in rows:
            ext = row["external_id"]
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
        row = self.store.get("bee_sync_runs", {}).get(bi.POINTER_ID)
        return None if row is None else row["content_revision"]

    def data_upserts(self) -> list[str]:
        return [t for op, t, _ in self.calls if op == "upsert" and t in DATA_TABLES]


class BeeImportTests(unittest.TestCase):
    def setUp(self) -> None:
        self.cfg = bi.load_config(YAML_PATH)
        self.bee = SyntheticBee()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)

    def source(self, bee: SyntheticBee | None = None) -> bi.FixtureBee:
        root = Path(self._tmp.name) / f"fx-{id(bee or self.bee)}"
        return bi.FixtureBee((bee or self.bee).write(root))

    def run_import(
        self, writer: FakeWriter | None, bee: SyntheticBee | None = None, run_id: str = "r1"
    ) -> bi.Outcome:
        return bi.run(self.source(bee), self.cfg, writer, NOW, run_id)

    def seed_pointer(self, writer: FakeWriter, revision: str) -> None:
        writer.store.setdefault("bee_sync_runs", {})[bi.POINTER_ID] = {
            "sync_id": bi.POINTER_ID,
            "status": "active",
            "content_revision": revision,
        }

    # Configuration and scope

    def test_allowlist_is_the_17_wave1_bindings(self) -> None:
        self.assertEqual(set(self.cfg.allowlist), set(WAVE1))
        self.assertEqual(len(self.cfg.allowlist), 17)
        self.assertEqual(sum(b.startswith("SG:") for b in WAVE1), 11)
        self.assertEqual(sum(b.startswith("TH:") for b in WAVE1), 6)

    def test_yaml_refuses_a_denied_dataset(self) -> None:
        raw = yaml.safe_load(YAML_PATH.read_text(encoding="utf-8"))
        raw["tables"].append({"name": "bee_jobs", "dataset": "job_postings", "key": ["record_key"],
                              "fields": []})
        path = Path(self._tmp.name) / "bad.yaml"
        path.write_text(yaml.safe_dump(raw), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "denied datasets"):
            bi.load_config(path)

    def test_yaml_refuses_a_free_text_column(self) -> None:
        raw = yaml.safe_load(YAML_PATH.read_text(encoding="utf-8"))
        raw["tables"][2]["fields"].append({"name": "job_title", "type": "text"})
        path = Path(self._tmp.name) / "bad.yaml"
        path.write_text(yaml.safe_dump(raw), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "free-text"):
            bi.load_config(path)

    def test_yaml_refuses_an_allowlist_of_the_wrong_size(self) -> None:
        raw = yaml.safe_load(YAML_PATH.read_text(encoding="utf-8"))
        raw["allowlist"] = raw["allowlist"][:16]
        path = Path(self._tmp.name) / "bad.yaml"
        path.write_text(yaml.safe_dump(raw), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "exactly 17"):
            bi.load_config(path)

    def test_job_datasets_are_never_requested(self) -> None:
        source = self.source()
        bi.run(source, self.cfg, None, NOW, "r-req")
        requested = {ds for ds, _ in source.requests}
        self.assertEqual(requested, {"sources", "source_sites", "signals"})

    def test_dry_run_is_the_default_and_writes_nothing(self) -> None:
        root = self.bee.write(Path(self._tmp.name) / "cli")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = bi.main(["--fixtures", str(root), "--yaml", str(YAML_PATH)])
        summary = json.loads(out.getvalue())
        self.assertEqual(code, 0)
        self.assertEqual(summary["mode"], "dry_run")
        self.assertEqual(summary["status"], "planned")
        self.assertEqual(summary["revision"], "content-1")
        self.assertEqual(summary["bindings"], 17)
        self.assertEqual(summary["counts"]["bee_sources"]["rows"], 17)
        self.assertEqual(summary["counts"]["bee_sources"]["filtered"], 1)

    def test_write_mode_needs_betty_credentials(self) -> None:
        root = self.bee.write(Path(self._tmp.name) / "cli2")
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                bi.main(["--fixtures", str(root), "--no-dry-run", "--yaml", str(YAML_PATH)])

    # Staging, provenance and scope

    def test_provenance_columns_are_on_every_row(self) -> None:
        writer = FakeWriter()
        self.assertEqual(self.run_import(writer).status, "promoted")
        for table in (*DATA_TABLES, "bee_sync_runs"):
            rows = writer.rows(table)
            self.assertTrue(rows, table)
            for values in rows:
                for col in self.cfg.provenance:
                    self.assertIn(col, values, (table, col))
                    self.assertIsNotNone(values[col], (table, col))

    def test_free_text_and_unlisted_bindings_are_not_imported(self) -> None:
        writer = FakeWriter()
        self.run_import(writer)
        blob = json.dumps({t: writer.rows(t) for t in DATA_TABLES}, default=str)
        for leaked in ("ACME", "leaked free text", "mycareersfuture", "jobstreet", "job:", "title"):
            self.assertNotIn(leaked, blob)
        self.assertEqual(len(writer.rows("bee_sources")), 17)
        self.assertEqual(len(writer.rows("bee_observations")), 17 * 50)  # job signal filtered

    def test_legal_status_for_observations_comes_from_the_source(self) -> None:
        writer = FakeWriter()
        self.run_import(writer)
        for row in writer.rows("bee_observations"):
            self.assertEqual(row["legal_status"], "approved")
            self.assertEqual(row["fetched_at"], "2026-11-29T20:00:00+00:00")

    def test_policy_mismatch_on_an_allowlisted_source_discards(self) -> None:
        writer = FakeWriter()
        self.bee.pages[("sources", "SG")][0]["body"]["records"][0]["mode"] = "review_only"
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("discarded", "policy_mismatch"))
        self.assertEqual(writer.data_upserts(), [])

    def test_missing_allowlisted_binding_discards(self) -> None:
        writer = FakeWriter()
        body = self.bee.pages[("sources", "TH")][0]["body"]
        body["records"] = [r for r in body["records"] if r["source_keys"] != ["TH:worldbank_gdp"]]
        body["total_records"] = len(body["records"])
        self.bee.manifest[("sources", "TH")] = len(body["records"])
        self.bee.catalog["datasets"] = [
            {**d, "total_records": len(body["records"])}
            if (d["name"], d["market"]) == ("sources", "TH") else d
            for d in self.bee.catalog["datasets"]
        ]
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("discarded", "allowlist_missing"))

    def test_catalog_validation_discards_a_stale_export_and_expired_permission(self) -> None:
        cases = {
            "inventory_stale": ("exported_at", "2026-11-28T03:59:00+00:00"),
            "permission_expired": ("permission_observed_at", "2026-11-29T03:00:00+00:00"),
        }
        for code, (field_name, value) in cases.items():
            with self.subTest(code=code):
                bee = SyntheticBee()
                bee.catalog[field_name] = value
                writer = FakeWriter()
                outcome = self.run_import(writer, bee=bee)
                self.assertEqual((outcome.status, outcome.code), ("discarded", code))
                self.assertEqual(writer.data_upserts(), [])

    # Staged revision, pointer and failure paths

    def test_revision_mismatch_discards_and_keeps_the_prior_revision(self) -> None:
        writer = FakeWriter()
        self.seed_pointer(writer, "content-0")
        self.bee.pages[("signals", "SG")][0]["body"]["revision"] = "rev-signals-SG-other"
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("discarded", "revision_mismatch"))
        self.assertEqual(writer.data_upserts(), [])
        self.assertEqual(writer.pointer(), "content-0")
        self.assertEqual(writer.rows("bee_sync_runs")[-1]["status"], "discarded")

    def test_409_discards_the_candidate_and_keeps_the_prior_revision(self) -> None:
        writer = FakeWriter()
        self.seed_pointer(writer, "content-0")
        self.bee.pages[("signals", "SG")] = [
            {"status": 409, "error": "revision_changed"},
        ]
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("discarded", "revision_changed"))
        self.assertEqual(writer.data_upserts(), [])
        self.assertEqual(writer.pointer(), "content-0")

    def test_a_409_on_a_later_page_discards_everything(self) -> None:
        writer = FakeWriter()
        self.seed_pointer(writer, "content-0")
        self.bee.pages[("signals", "TH")][1] = {"status": 409, "error": "permission_changed"}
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
        bee.pages[("source_sites", "TH")] = []
        bee._add("source_sites", "TH", [])
        bee.catalog["datasets"] = [
            {**d, "total_records": 0} if (d["name"], d["market"]) == ("source_sites", "TH") else d
            for d in bee.catalog["datasets"]
        ]
        writer = FakeWriter()
        outcome = self.run_import(writer, bee=bee)
        self.assertEqual(outcome.status, "promoted")
        self.assertEqual(outcome.counts["bee_inventory"]["created"], 11)  # SG only

    def test_pointer_moves_only_after_every_data_table_is_written(self) -> None:
        writer = FakeWriter()
        self.seed_pointer(writer, "content-0")
        outcome = self.run_import(writer)
        self.assertEqual(outcome.status, "promoted")
        self.assertEqual(writer.pointer(), "content-1")
        ops = [t for _, t, _ in writer.calls]
        last_data = max(i for i, t in enumerate(ops) if t in DATA_TABLES)
        first_pointer = ops.index("bee_sync_runs")
        self.assertLess(last_data, first_pointer)

    def test_a_failed_data_write_leaves_the_pointer_where_it_was(self) -> None:
        writer = FakeWriter(fail_table="bee_observations")
        self.seed_pointer(writer, "content-0")
        outcome = self.run_import(writer)
        self.assertEqual((outcome.status, outcome.code), ("failed", "QUOTA_EXCEEDED"))
        self.assertEqual(writer.pointer(), "content-0")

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
        self.assertEqual({t: len(snapshot[t]) for t in DATA_TABLES},
                         {"bee_sources": 17, "bee_observations": 17 * 50, "bee_inventory": 17})


if __name__ == "__main__":
    unittest.main()
