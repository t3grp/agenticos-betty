"""Betty research table setup: names, team visibility, and dry-run as the default."""

import importlib.util
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "betty" / "create_research_tables.py"
spec = importlib.util.spec_from_file_location("create_research_tables", SCRIPT)
crt = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = crt
spec.loader.exec_module(crt)


def test_three_research_tables_with_betty_prefix() -> None:
    assert [t.name for t in crt.TABLES] == [
        "Betty · research_observations",
        "Betty · research_findings",
        "Betty · research_briefs",
    ]


def test_visibility_is_team_not_org() -> None:
    assert crt.VISIBILITY == "team"
    assert all(t.payload()["visibility"] == "team" for t in crt.TABLES)


def test_findings_carry_the_guard_fields() -> None:
    labels = {c.label for c in next(t for t in crt.TABLES if t.name.endswith("findings")).columns}
    assert {
        "figure_status",
        "observation_ids",
        "privacy_status",
        "privacy_rule",
        "check_status",
    } <= labels
    assert {"source_url", "retrieved_at", "content_sha256"} <= labels


def test_dry_run_is_the_default_and_sends_nothing(monkeypatch: pytest.MonkeyPatch, capsys) -> None:
    def no_network(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("dry-run must not open a connection")

    monkeypatch.setattr(crt.urllib.request, "urlopen", no_network)

    assert crt.main([]) == 0
    assert "DRY RUN" in capsys.readouterr().out


def test_apply_without_credentials_refuses(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BETTYOS_API_URL", raising=False)
    monkeypatch.delenv("BETTYOS_TOKEN", raising=False)

    assert crt.main(["--apply"]) == 2


def test_network_error_on_apply_is_reported_not_raised(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def unreachable(*_args: object, **_kwargs: object) -> None:
        raise crt.urllib.error.URLError("connection refused")

    monkeypatch.setenv("BETTYOS_API_URL", "https://bettyos-api.example")
    monkeypatch.setenv("BETTYOS_TOKEN", "synthetic-token")
    monkeypatch.setattr(crt.urllib.request, "urlopen", unreachable)

    assert crt.main(["--apply"]) == 1
    out = capsys.readouterr().out
    assert out.count("failed") == len(crt.TABLES)
    assert "Traceback" not in out
