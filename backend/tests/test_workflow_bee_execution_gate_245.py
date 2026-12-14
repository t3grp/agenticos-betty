"""The BEE execution gate refuses every run but a real API or schedule run in the pinned org (#245).

Pure-function tests: no database, no worker, no network.
"""

from uuid import UUID

import pytest

from app.services.workflow_execution import bee_gate

PINNED = UUID("00000000-0000-0000-0000-00000000bee1")
OTHER = UUID("00000000-0000-0000-0000-00000000bee2")
BEE_NODE = "bee.intake"


@pytest.fixture(autouse=True)
def _gate_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(bee_gate.BEE_FLAG, "1")
    monkeypatch.setenv(bee_gate.BEE_ORG_ENV, str(PINNED))


def _refusal(**overrides: object) -> str | None:
    args: dict[str, object] = {
        "run_organization_id": PINNED,
        "triggered_by": "api",
        "mode": "real",
    }
    args.update(overrides)
    return bee_gate.bee_refusal(BEE_NODE, **args)  # type: ignore[arg-type]


def test_pinned_org_manual_real_run_is_allowed() -> None:
    assert _refusal() is None


def test_other_organization_is_refused() -> None:
    assert _refusal(run_organization_id=OTHER) == bee_gate.REFUSED_ORGANIZATION


def test_schedule_trigger_in_pinned_org_is_allowed() -> None:
    assert _refusal(triggered_by="schedule") is None


def test_schedule_trigger_in_other_org_is_refused() -> None:
    assert _refusal(triggered_by="schedule", run_organization_id=OTHER) == (
        bee_gate.REFUSED_ORGANIZATION
    )


def test_webhook_trigger_is_refused() -> None:
    assert _refusal(triggered_by="webhook") == bee_gate.REFUSED_TRIGGER


def test_table_created_trigger_is_refused() -> None:
    assert _refusal(triggered_by="table_created") == bee_gate.REFUSED_TRIGGER


def test_test_mode_is_refused() -> None:
    assert _refusal(mode="test") == bee_gate.REFUSED_MODE


def test_flag_off_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(bee_gate.BEE_FLAG, "0")
    assert _refusal() == bee_gate.REFUSED_FLAG_OFF


def test_missing_or_malformed_pin_refuses_everything(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(bee_gate.BEE_ORG_ENV, "not-a-uuid")
    assert _refusal() == bee_gate.REFUSED_ORGANIZATION
    monkeypatch.delenv(bee_gate.BEE_ORG_ENV)
    assert _refusal() == bee_gate.REFUSED_ORGANIZATION


@pytest.mark.parametrize("node_id", ["research.analyse", "core.input", "debug.echo"])
def test_non_bee_nodes_are_not_gated_here(node_id: str) -> None:
    assert (
        bee_gate.bee_refusal(
            node_id, run_organization_id=OTHER, triggered_by="schedule", mode="test"
        )
        is None
    )
