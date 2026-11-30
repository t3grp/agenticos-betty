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


URL = "https://bettyos-api.example"
TOKEN = "synthetic-token"


class _Response:
    def __enter__(self) -> _Response:
        return self

    def __exit__(self, *_exc: object) -> None:
        return None


def _apply(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], opener: object
) -> tuple[int, str, int]:
    calls: list[str] = []

    def fake_urlopen(req: object, timeout: float) -> _Response:
        calls.append("call")
        return opener(calls)  # type: ignore[operator]

    monkeypatch.setenv("BETTYOS_API_URL", URL)
    monkeypatch.setenv("BETTYOS_TOKEN", TOKEN)
    monkeypatch.setattr(crt.urllib.request, "urlopen", fake_urlopen)
    code = crt.main(["--apply"])
    out = capsys.readouterr().out
    return code, out, len(calls)


def _no_secrets(out: str) -> None:
    assert URL not in out
    assert TOKEN not in out
    assert "Traceback" not in out


def test_success_and_existing_tables_exit_zero(monkeypatch: pytest.MonkeyPatch, capsys) -> None:
    def ok(_calls: list[str]) -> _Response:
        return _Response()

    code, out, calls = _apply(monkeypatch, capsys, ok)

    assert code == 0
    assert calls == len(crt.TABLES)
    assert out.count(": created") == len(crt.TABLES)
    _no_secrets(out)


def test_conflict_is_reported_as_unchanged(monkeypatch: pytest.MonkeyPatch, capsys) -> None:
    def conflict(_calls: list[str]) -> _Response:
        raise crt.urllib.error.HTTPError(URL, 409, "Conflict", None, None)  # type: ignore[arg-type]

    code, out, _ = _apply(monkeypatch, capsys, conflict)

    assert code == 0
    assert out.count("exists, unchanged") == len(crt.TABLES)


@pytest.mark.parametrize(
    "error",
    [
        "URLError",
        "BadStatusLine",
        "ValueError",
        "RemoteDisconnected",
        "TimeoutError",
    ],
)
def test_each_failure_is_reported_per_table_and_the_rest_still_run(
    monkeypatch: pytest.MonkeyPatch, capsys, error: str
) -> None:
    import http.client

    make = {
        "URLError": lambda: crt.urllib.error.URLError("refused"),
        "BadStatusLine": lambda: http.client.BadStatusLine("junk"),
        "ValueError": lambda: ValueError("unknown url type"),
        "RemoteDisconnected": lambda: http.client.RemoteDisconnected("closed"),
        "TimeoutError": lambda: TimeoutError("slow"),
    }[error]

    def boom(calls: list[str]) -> _Response:
        if len(calls) == 1:
            raise make()
        return _Response()

    code, out, calls = _apply(monkeypatch, capsys, boom)

    assert code == 1
    assert calls == len(crt.TABLES)
    assert out.count(f"failed ({error})") == 1
    assert out.count(": created") == len(crt.TABLES) - 1
    _no_secrets(out)


@pytest.mark.parametrize("code", [401, 403])
def test_auth_refusal_stops_the_remaining_tables(
    monkeypatch: pytest.MonkeyPatch, capsys, code: int
) -> None:
    def refused(_calls: list[str]) -> _Response:
        raise crt.urllib.error.HTTPError(URL, code, "Refused", None, None)  # type: ignore[arg-type]

    exit_code, out, calls = _apply(monkeypatch, capsys, refused)

    assert exit_code == 1
    assert calls == 1
    assert out.count(f"failed (HTTP {code})") == 1
    assert out.count(f"not attempted (stopped after HTTP {code})") == len(crt.TABLES) - 1
    _no_secrets(out)


def test_server_error_does_not_stop_the_remaining_tables(
    monkeypatch: pytest.MonkeyPatch, capsys
) -> None:
    def server_error(calls: list[str]) -> _Response:
        if len(calls) == 1:
            raise crt.urllib.error.HTTPError(URL, 500, "Oops", None, None)  # type: ignore[arg-type]
        return _Response()

    exit_code, out, calls = _apply(monkeypatch, capsys, server_error)

    assert exit_code == 1
    assert calls == len(crt.TABLES)
    assert "not attempted" not in out
