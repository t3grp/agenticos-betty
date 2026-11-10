from __future__ import annotations

import json
from pathlib import Path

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
    assert "sector-scoped total exceeds country total" in landscape_loader.semantic_check(rows)


def test_manifest_is_valid_json() -> None:
    path = Path(landscape_loader.MANIFEST)
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["page"] == "landscape"

