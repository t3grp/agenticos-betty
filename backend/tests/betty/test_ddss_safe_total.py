"""Synthetic producer contract for the DDSS count projection."""

import json

import pytest

from app.api.routes.v1._betty_market import _safe_total


def _total() -> dict[str, object]:
    return {
        "safe_total_version": "ddss-safe-total-v1",
        "grouping_keys": ["country_code", "cluster", "role_job_family_group"],
        "keys_verified": True,
        "groups_safe": True,
        "residual_safe": True,
        "total_complete": True,
        "demand_roles": 5,
        "_withheld_fields": ["overdue_roles", "critical_roles", "high_roles", "mean_aging_days"],
    }


def test_only_a_complete_total_can_be_projected() -> None:
    assert _safe_total(json.dumps(_total())) == 5
    assert _safe_total({"demand_roles": 50}) is None
    for key in _total():
        incomplete = _total()
        del incomplete[key]
        assert _safe_total(incomplete) is None
    duplicate = '{"demand_roles": 4, ' + json.dumps(_total())[1:]
    assert _safe_total(duplicate) is None


@pytest.mark.parametrize(
    "change",
    [
        {"safe_total_version": "legacy"},
        {"grouping_keys": ["country_code", "cluster"]},
        {"keys_verified": 1},
        {"groups_safe": False},
        {"residual_safe": False},
        {"total_complete": False},
        {"_withheld_fields": ["demand_roles"]},
        {"demand_roles": 4},
        {"demand_roles": 5.0},
        {"demand_roles": "5"},
    ],
)
def test_reject_unsafe_total(change: dict[str, object]) -> None:
    assert _safe_total(_total() | change) is None
