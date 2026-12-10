"""Writer trust for research observations (#222): forged, latest-untrusted and missing authors fail closed.

Pure module, no database. Approvals come from server environment only; display names are never read.
Offline runnable with plain test functions (monkeypatch for the environment).
"""

import importlib.util
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location(
    "betty_research_authors", HERE.parents[1] / "app" / "services" / "betty_research_authors.py"
)
authors = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = authors  # dataclasses look the module up by name while it executes
_spec.loader.exec_module(authors)

COLLECTOR = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
SOURCE = "33333333-3333-4333-8333-333333333333"
ROGUE_SOURCE = "44444444-4444-4444-8444-444444444444"
APPROVED = authors.Approved(users=frozenset({COLLECTOR}), source_ids=frozenset())
APPROVED_WITH_SOURCE = authors.Approved(
    users=frozenset({COLLECTOR}), source_ids=frozenset({SOURCE})
)


def _record(**kw) -> dict:
    base = {
        "created_by": COLLECTOR,
        "updated_by": COLLECTOR,
        "created_source": {"id": SOURCE},
        "updated_source": {"id": SOURCE},
    }
    base.update(kw)
    return base


def test_an_untouched_record_by_an_approved_collector_is_trusted() -> None:
    assert authors.author_refusal(_record(), APPROVED) is None


def test_an_edited_record_is_trusted_only_when_its_latest_editor_is_approved() -> None:
    assert authors.author_refusal(_record(updated_by=COLLECTOR), APPROVED) is None


def test_a_forged_creator_is_refused() -> None:
    assert authors.author_refusal(_record(created_by=OTHER, updated_by=OTHER), APPROVED) is not None


def test_an_approved_creator_with_an_unapproved_latest_editor_is_refused() -> None:
    reason = authors.author_refusal(_record(updated_by=OTHER), APPROVED)
    assert reason == "latest editor is not an approved collector"


def test_a_missing_creator_or_latest_editor_fails_closed() -> None:
    assert authors.author_refusal(_record(created_by=None), APPROVED) is not None
    assert authors.author_refusal(_record(updated_by=None), APPROVED) is not None


def test_when_sources_are_configured_each_record_source_must_be_approved() -> None:
    assert authors.author_refusal(_record(), APPROVED_WITH_SOURCE) is None
    assert authors.author_refusal(
        _record(created_source={"id": ROGUE_SOURCE}), APPROVED_WITH_SOURCE
    )
    assert authors.author_refusal(
        _record(updated_source={"id": ROGUE_SOURCE}), APPROVED_WITH_SOURCE
    )
    assert authors.author_refusal(_record(created_source=None), APPROVED_WITH_SOURCE)


def test_without_configured_sources_the_source_is_not_judged() -> None:
    assert (
        authors.author_refusal(_record(created_source=None, updated_source=None), APPROVED) is None
    )


def test_a_display_name_never_makes_a_writer_trusted() -> None:
    record = _record(
        created_by=OTHER,
        updated_by=OTHER,
        created_source={"id": ROGUE_SOURCE, "name": "Collector"},
        updated_source={"id": ROGUE_SOURCE, "name": "Collector"},
    )
    assert authors.author_refusal(record, APPROVED) is not None


def test_no_configured_collector_means_nothing_is_trusted(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv(authors.USERS_ENV, "")
    assert authors.approved_from_env() is None
    monkeypatch.setenv(authors.USERS_ENV, " , ")
    assert authors.approved_from_env() is None


@pytest.mark.security
def test_configured_approvals_are_read_from_the_environment_case_insensitively(
    tmp_path, monkeypatch
) -> None:
    monkeypatch.setenv(authors.USERS_ENV, COLLECTOR.upper())
    monkeypatch.setenv(authors.SOURCES_ENV, SOURCE.upper())
    approved = authors.approved_from_env()
    assert approved is not None
    assert authors.author_refusal(_record(), approved) is None
