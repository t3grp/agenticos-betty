"""Pure-logic tests for the Betty dashboard port (no database)."""

import pytest

from app.betty.dashboard import profiles as prof
from app.betty.dashboard.bootstrap import build_insights, build_scope_contract, business_text
from app.betty.dashboard.envelope import build_country_module_readiness, module_envelope
from app.betty.dashboard.access import Access, authorize, feature_allowed, scope_allowed
from app.betty.dashboard.scope import (
    normalize_country_filter,
    normalize_sector_scope,
    resolve_sector_scope,
)


def test_country_and_sector_normalisation() -> None:
    assert normalize_country_filter(None) == "SG"
    assert normalize_country_filter(" th ") == "TH"
    with pytest.raises(ValueError):
        normalize_country_filter("XX")
    assert normalize_sector_scope("HMPS") == "hps"
    assert normalize_sector_scope("bogus") == "all"


def test_business_text_rewrites_internal_names() -> None:
    assert business_text("people + job_postings via betty_workforce.insight_card_stream") == (
        "workforce census + market demand signals via approved insight stream"
    )
    assert business_text("DB-backed fallback on Postgres") == "live coverage on live source"
    assert business_text(None) == ""


def test_scope_contract_prefers_anchored_rows_and_formats_explanation() -> None:
    rows = [
        {"country_code": "SG", "country": "Singapore", "default_scope_mode": "a",
         "scope_basis": "plain", "source_headcount": 5, "scoped_headcount": 5, "excluded_headcount": 0},
        {"country_code": "SG", "country": "Singapore", "default_scope_mode": "b",
         "scope_basis": "Anoop / SEA", "source_headcount": 12000, "scoped_headcount": 11000,
         "excluded_headcount": 1000},
    ]
    contract = build_scope_contract(rows, "SG")
    assert [c["mode"] for c in contract["countries"]] == ["b"]
    assert contract["defaultCountry"] == "SG"
    assert contract["countries"][0]["explanation"] == (
        "Singapore: Anoop / SEA reconciles 11,000 of 12,000 source records."
    )
    assert build_scope_contract(rows, "TH") == {
        "countries": [], "defaultCountry": None, "filterModel": contract["filterModel"],
    }


def test_insights_join_why_paths() -> None:
    out = build_insights([{"headline": "h", "why_paths": ["a", "b"], "validation_status": "approved"}])
    assert out[0]["provenance"] == "a; b"
    assert out[0]["reviewState"] == "approved"


def test_readiness_and_sg_provenance() -> None:
    ready = build_country_module_readiness("SG", "M2", [{"section": "workforce", "scope": "country", "rowCount": 3}])
    assert ready["moduleState"] == "complete"
    env = module_envelope("bootstrap", {}, "SG", "live", ready)
    assert env["meta"]["provenance"]["batchId"] == "sg-compatibility-m2-v1"
    assert env["meta"]["provenance"]["checksum"] == "02" + "0" * 62
    empty = build_country_module_readiness("TH", "M2", [{"section": "workforce", "scope": "country", "rowCount": 0}])
    assert empty["moduleState"] == "pending"
    assert "provenance" not in module_envelope("bootstrap", {}, "TH", "live", empty)["meta"]


def test_registry_covers_modules_and_is_unique() -> None:
    ids = [d["chartId"] for d in prof.chart_registry()]
    assert len(ids) == len(set(ids)) == 78
    assert {d["moduleId"] for d in prof.chart_registry()} == {f"m{i}" for i in range(1, 10)} - {"m7"}


def test_default_profile_sanitizes_clean() -> None:
    default = prof.build_default_profile("u1", "m1")
    assert prof.sanitize_profile(default) == default


@pytest.mark.parametrize(
    ("patch", "message"),
    [
        ({"x": 11, "w": 2}, "12-column grid"),
        ({"x": 12}, "x must be between 0 and 11"),
        ({"h": 1}, "h must be between 2 and 80"),
        ({"w": 1.5}, "w must be between 1 and 12"),
        ({"chartId": "nope"}, "not registered"),
        ({"chartId": "m2-nonexistent"}, "not registered"),
    ],
)
def test_sanitize_rejects_bad_layout(patch: dict, message: str) -> None:
    profile = prof.build_default_profile("u1", "m1")
    profile["layoutItems"][0].update(patch)
    with pytest.raises(ValueError, match=message):
        prof.sanitize_profile(profile)


def test_sanitize_rejects_other_module_chart_and_duplicates() -> None:
    other = prof.definitions_for_module("m2")[0]["chartId"]
    profile = prof.build_default_profile("u1", "m1")
    profile["layoutItems"][0]["chartId"] = other
    with pytest.raises(ValueError, match="does not belong"):
        prof.sanitize_profile(profile)
    dup = prof.build_default_profile("u1", "m1")
    dup["layoutItems"].append(dict(dup["layoutItems"][0]))
    with pytest.raises(ValueError, match="more than once"):
        prof.sanitize_profile(dup)


def test_merge_drops_unknown_and_appends_new_charts() -> None:
    stored = prof.build_default_profile("u1", "m1")
    removed = stored["layoutItems"].pop(0)
    stored["layoutItems"].append({**stored["layoutItems"][0], "chartId": "retired-chart"})
    stored["layoutItems"][0]["visible"] = False
    merged = prof.merge_profile_with_registry(stored)
    ids = [i["chartId"] for i in merged["layoutItems"]]
    assert "retired-chart" not in ids
    assert ids[-1] == removed["chartId"]
    assert merged["layoutItems"][0]["visible"] is False


def test_scope_and_feature_matching_follows_betty_next() -> None:
    assert scope_allowed(None, [])
    assert scope_allowed(" sg ", ["SG"]) and scope_allowed("TH", ["*"]) and scope_allowed("TH", ["All"])
    assert not scope_allowed("TH", ["SG"]) and not scope_allowed("TH", [])
    assert feature_allowed("dashboard-profile", ["dashboard"])
    assert feature_allowed("dashboard-profile", ["dashboard-*"])
    assert not feature_allowed("ask-betty", ["dashboard"])
    assert not feature_allowed("dashboard-profile", [])


def test_authorize_checks_role_feature_country_industry_in_order() -> None:
    viewer = Access("u", "viewer", ["SG"], ["HMPS"], ["dashboard"])
    assert authorize(viewer, "dashboard-bootstrap", country="SG", industry="HMPS") is None
    assert "Admin" in authorize(viewer, "dashboard-bootstrap", role="admin").message
    assert "feature" in authorize(Access("u", "viewer", ["*"], ["*"], []), "dashboard-bootstrap").message
    assert "country" in authorize(viewer, "dashboard-bootstrap", country="TH").message
    assert "industry" in authorize(viewer, "dashboard-bootstrap", industry="MNC").message
    assert authorize(Access("u", "admin", [], [], ["*"]), "x", role="admin") is None


def test_resolve_sector_scope() -> None:
    assert resolve_sector_scope("mnc", ["*"]) == "mnc"
    assert resolve_sector_scope("all", ["HMPS"]) == "hps"
    assert resolve_sector_scope("mnc", ["HMPS"]) == "hps"
    with pytest.raises(ValueError):
        resolve_sector_scope("all", [])
