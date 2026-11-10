from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

import landscape_loader


def test_manifest_is_bounded_and_declares_blockers() -> None:
    manifest = landscape_loader.load_manifest()
    assert len(manifest["bindings"]) <= 5
    assert all(binding["limit"] <= 1000 for binding in manifest["bindings"])
    assert {item["panel"] for item in manifest["blocked_panels"]} >= {
        "metricTiles",
        "demographics",
        "jobFamilyStructure",
        "headcountDiagnostics",
        "ddssDemand",
        "provenanceAndFreshness",
        "careerPyramidAndRoleCoverage",
    }


def test_country_and_sector_rows_are_disjoint() -> None:
    rows = [
        {"country_code": "SG", "role_family": "Analyst", "sector": "all", "headcount": 10},
        {"country_code": "SG", "role_family": "Analyst", "sector": "hps", "headcount": 4},
    ]
    assert landscape_loader.semantic_check(rows) == []


def test_null_coverage_is_not_coerced_to_zero() -> None:
    rows = [{"country_code": "SG", "service_line": "Unknown", "headcount": None}]
    assert "null headcount must carry coverage=missing" in landscape_loader.semantic_check(rows)
    rows[0]["coverage"] = "missing"
    assert landscape_loader.semantic_check(rows) == []


def test_sector_total_cannot_exceed_country_total() -> None:
    rows = [
        {"country_code": "SG", "role_family": "all", "sector": "all", "headcount": 5},
        {"country_code": "SG", "role_family": "Analyst", "sector": "hps", "headcount": 6},
    ]
    assert "sector-scoped total exceeds country total for SG" in landscape_loader.semantic_check(rows)


def test_country_totals_are_not_pooled_across_countries() -> None:
    rows = [
        {"country_code": "SG", "role_family": "all", "sector": "all", "headcount": 1000},
        {"country_code": "TH", "role_family": "all", "sector": "all", "headcount": 1},
        {"country_code": "TH", "role_family": "Analyst", "sector": "hps", "headcount": 50},
    ]
    assert "sector-scoped total exceeds country total for TH" in landscape_loader.semantic_check(rows)


def test_api_client_matches_importer_public_base() -> None:
    api = landscape_loader.ApiClient("https://bettyos-api.t3.group", "token")
    assert api.base == "https://bettyos-api.t3.group/api/v1"


def test_preflight_refuses_unknown_record_count() -> None:
    class FakeApi:
        def call(self, method: str, path: str) -> dict:
            if path.startswith("/tables?"):
                return {"items": [{"id": "t1", "name": "Betty · dashboard_country_count_rollup", "visibility": "org"}]}
            return {"columns": [{"label": field} for field in landscape_loader.load_manifest()["bindings"][0]["fields"]]}

    problems = landscape_loader.preflight(landscape_loader.load_manifest(), FakeApi())
    assert any("record_count is absent" in problem for problem in problems)


def test_importer_nonzero_is_preserved_even_when_output_is_plain() -> None:
    class Result:
        returncode = 3
        stdout = "importer failed without a marker\n"
        stderr = ""

    binding = landscape_loader.load_manifest()["bindings"][0]
    with patch("landscape_loader.subprocess.run", return_value=Result()):
        code, output = landscape_loader.run_import(binding, dry_run=True)
    assert code == 3
    assert "without a marker" in output


def test_manifest_is_valid_json() -> None:
    path = Path(landscape_loader.MANIFEST)
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["page"] == "landscape"

