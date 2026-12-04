"""`bee.intake`: the importer's checks run in the node, on a synthetic Wave 1 payload.

The payload is `fixtures/bee_intake/synthetic_wave1.json`, generated from the importer's
own synthetic builder. Each test changes one thing a real export could get wrong.
"""

import copy
import json
from pathlib import Path

import pytest

from app.services import bee_import as core
from app.workflows.contracts.results import Completed, Failed
from app.workflows.nodes.bee_intake._handler import BeeIntakeConfig, BeeIntakeInput, handle

FIXTURE = Path(__file__).parent / "fixtures" / "bee_intake" / "synthetic_wave1.json"
CHECKED_AT = "2026-12-01T00:00:00+00:00"

pytestmark = pytest.mark.anyio


def _payload() -> dict:
    return copy.deepcopy(json.loads(FIXTURE.read_text(encoding="utf-8")))


def _input(payload: dict, checked_at: str = CHECKED_AT) -> BeeIntakeInput:
    return BeeIntakeInput(checked_at=checked_at, catalog=payload["catalog"], pages=payload["pages"])


async def _run(payload: dict, checked_at: str = CHECKED_AT):
    return await handle(BeeIntakeConfig(), _input(payload, checked_at))


async def test_a_valid_export_is_planned_with_its_rows_and_revision() -> None:
    result = await _run(_payload())
    assert isinstance(result, Completed)
    out = result.output
    assert out.status == "planned"
    assert out.revision == "content-1"
    expected = {spec.name for spec in core.load_config(core.DEFAULT_SPEC).tables if spec.dataset}
    assert set(out.rows) == expected
    assert all(out.rows[name] for name in expected)
    assert all(out.counts[name]["rows"] == len(out.rows[name]) for name in expected)


async def test_a_stale_export_is_discarded_with_its_code() -> None:
    result = await _run(_payload(), checked_at="2027-01-01T00:00:00+00:00")
    assert isinstance(result, Completed)
    assert result.output.status == "discarded"
    assert result.output.code == "inventory_stale"
    assert result.output.rows == {}


async def test_a_page_for_another_revision_is_discarded() -> None:
    payload = _payload()
    key = next(k for k in payload["pages"] if k.startswith("sources|"))
    payload["pages"][key][0]["revision"] = "rev-changed"
    result = await _run(payload)
    assert isinstance(result, Completed)
    assert result.output.status == "discarded"
    assert result.output.code == "revision_mismatch"


async def test_a_missing_page_is_discarded_not_partly_written() -> None:
    payload = _payload()
    key = next(
        k for k in payload["pages"] if k.startswith("signals|") and len(payload["pages"][k]) > 1
    )
    payload["pages"][key] = payload["pages"][key][:1]
    result = await _run(payload)
    assert isinstance(result, Completed)
    assert result.output.status == "discarded"
    assert result.output.rows == {}


async def test_a_clock_without_a_timezone_is_a_node_failure() -> None:
    result = await _run(_payload(), checked_at="2026-12-01T00:00:00")
    assert isinstance(result, Failed)
    assert result.error.code == "BEE_INTAKE_BAD_CLOCK"
