"""`bee.intake`: the importer's checks on a synthetic Wave 1 payload, without a database.

The payload is `fixtures/bee_intake/synthetic_wave1.json`, generated from the importer's own
synthetic builder. Staging and the engine path are covered by tests/integration/test_workflow_bee_pipeline.py.
"""

import copy
import json
from pathlib import Path

import pytest

from app.services import bee_import as core
from app.workflows.contracts.results import Failed
from app.workflows.nodes.bee_intake._handler import (
    BeeIntakeConfig,
    BeeIntakeInput,
    _PayloadShape,
    handle,
    plan_candidate,
)

FIXTURE = Path(__file__).parent / "fixtures" / "bee_intake" / "synthetic_wave1.json"
CHECKED_AT = "2026-12-01T00:00:00+00:00"

pytestmark = pytest.mark.anyio


def _payload() -> dict:
    return copy.deepcopy(json.loads(FIXTURE.read_text(encoding="utf-8")))


def _shape(payload: dict) -> _PayloadShape:
    return _PayloadShape(catalog=payload["catalog"], pages=payload["pages"])


def test_a_valid_export_plans_one_candidate_per_spec_table() -> None:
    from datetime import datetime

    planned = plan_candidate(_shape(_payload()), datetime.fromisoformat(CHECKED_AT))
    assert isinstance(planned, core.Candidate)
    expected = {spec.name for spec in core.load_config(core.DEFAULT_SPEC).tables if spec.dataset}
    assert set(planned.tables) == expected
    assert planned.revision == "content-1"


def test_a_stale_export_is_discarded_with_its_code() -> None:
    from datetime import datetime

    planned = plan_candidate(
        _shape(_payload()), datetime.fromisoformat("2027-01-01T00:00:00+00:00")
    )
    assert isinstance(planned, core.Discard)
    assert planned.code == "inventory_stale"


def test_a_page_for_another_revision_is_discarded() -> None:
    from datetime import datetime

    payload = _payload()
    key = next(k for k in payload["pages"] if k.startswith("sources|"))
    payload["pages"][key][0]["revision"] = "rev-changed"
    planned = plan_candidate(_shape(payload), datetime.fromisoformat(CHECKED_AT))
    assert isinstance(planned, core.Discard)
    assert planned.code == "revision_mismatch"


async def test_a_clock_without_a_timezone_is_a_node_failure() -> None:
    result = await handle(
        BeeIntakeConfig(),
        BeeIntakeInput(
            payload_ref="00000000-0000-0000-0000-000000000001", checked_at="2026-12-01T00:00:00"
        ),
    )
    assert isinstance(result, Failed)
    assert result.error.code == "BEE_INTAKE_BAD_CLOCK"


@pytest.fixture(autouse=True)
def _betty_rollout_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    """The synthetic Betty rollout is default-off; this module opts in explicitly (#245)."""
    monkeypatch.setenv("BETTY_BEE_WORKFLOWS_ENABLED", "1")
