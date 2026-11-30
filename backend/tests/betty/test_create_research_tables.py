"""Betty research table setup: names, team visibility, dry-run, per-table failures, no redirects."""

import http.client
import importlib.util
import sys
import urllib.error
import urllib.request
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "betty" / "create_research_tables.py"
spec = importlib.util.spec_from_file_location("create_research_tables", SCRIPT)
crt = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = crt
spec.loader.exec_module(crt)

URL = "https://bettyos-api.example"
TOKEN = "synthetic-token"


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
    assert {"source_url", "retrieved_at", "content_sha256", "period_start", "period_end"} <= labels


def test_dry_run_is_the_default_and_sends_nothing(monkeypatch: pytest.MonkeyPatch, capsys) -> None:
    def no_network(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("dry-run must not open a connection")

    monkeypatch.setattr(crt._OPENER, "open", no_network)

    assert crt.main([]) == 0
    assert "DRY RUN" in capsys.readouterr().out


def test_apply_without_credentials_refuses() -> None:
    assert crt.main(["--apply"]) == 2


def test_redirects_are_not_followed() -> None:
    handler = crt._NoRedirect()
    req = urllib.request.Request(URL + "/api/v1/tables")  # noqa: S310 - a fixed test URL

    assert (
        handler.redirect_request(req, None, 302, "Found", {}, "https://elsewhere.example/") is None
    )


class _Response:
    def __enter__(self) -> _Response:
        return self

    def __exit__(self, *_exc: object) -> None:
        return None


class _FakeOpener:
    def __init__(self, behaviour: list[object]) -> None:
        self.behaviour = behaviour
        self.calls = 0

    def open(self, req: object, timeout: float) -> _Response:
        index = self.calls
        self.calls += 1
        step = self.behaviour[min(index, len(self.behaviour) - 1)]
        if isinstance(step, BaseException):
            raise step
        return _Response()


def _apply(
    monkeypatch: pytest.MonkeyPatch, capsys, behaviour: list[object]
) -> tuple[int, str, int]:
    fake = _FakeOpener(behaviour)
    monkeypatch.setenv("BETTYOS_API_URL", URL)
    monkeypatch.setenv("BETTYOS_TOKEN", TOKEN)
    monkeypatch.setattr(crt, "_OPENER", fake)
    code = crt.main(["--apply"])
    return code, capsys.readouterr().out, fake.calls


def _no_secrets(out: str) -> None:
    assert URL not in out
    assert TOKEN not in out
    assert "Traceback" not in out


def test_success_exits_zero(monkeypatch: pytest.MonkeyPatch, capsys) -> None:
    code, out, calls = _apply(monkeypatch, capsys, [_Response()])

    assert code == 0
    assert calls == len(crt.TABLES)
    assert out.count(": created") == len(crt.TABLES)
    _no_secrets(out)


def test_conflict_is_reported_as_unchanged(monkeypatch: pytest.MonkeyPatch, capsys) -> None:
    code, out, _ = _apply(
        monkeypatch, capsys, [urllib.error.HTTPError(URL, 409, "Conflict", None, None)]
    )

    assert code == 0
    assert out.count("exists, unchanged") == len(crt.TABLES)


@pytest.mark.parametrize(
    ("error", "label"),
    [
        (urllib.error.URLError("refused"), "URLError"),
        (http.client.BadStatusLine("junk"), "BadStatusLine"),
        (ValueError("unknown url type"), "ValueError"),
        (http.client.RemoteDisconnected("closed"), "RemoteDisconnected"),
        (TimeoutError("slow"), "TimeoutError"),
    ],
)
def test_each_failure_is_reported_per_table_and_the_rest_still_run(
    monkeypatch: pytest.MonkeyPatch, capsys, error: BaseException, label: str
) -> None:
    code, out, calls = _apply(monkeypatch, capsys, [error, _Response()])

    assert code == 1
    assert calls == len(crt.TABLES)
    assert out.count(f"failed ({label})") == 1
    assert out.count(": created") == len(crt.TABLES) - 1
    _no_secrets(out)


@pytest.mark.parametrize("status", [401, 403])
def test_auth_refusal_stops_the_remaining_tables(
    monkeypatch: pytest.MonkeyPatch, capsys, status: int
) -> None:
    refused = urllib.error.HTTPError(URL, status, "Refused", None, None)

    code, out, calls = _apply(monkeypatch, capsys, [refused])

    assert code == 1
    assert calls == 1
    assert out.count(f"failed (HTTP {status})") == 1
    assert out.count(f"not attempted (stopped after HTTP {status})") == len(crt.TABLES) - 1
    _no_secrets(out)


def test_server_error_does_not_stop_the_remaining_tables(
    monkeypatch: pytest.MonkeyPatch, capsys
) -> None:
    server = urllib.error.HTTPError(URL, 500, "Oops", None, None)

    code, out, calls = _apply(monkeypatch, capsys, [server, _Response()])

    assert code == 1
    assert calls == len(crt.TABLES)
    assert "not attempted" not in out


def test_redirect_status_is_a_failure_not_a_followed_request(
    monkeypatch: pytest.MonkeyPatch, capsys
) -> None:
    moved = urllib.error.HTTPError(URL, 302, "Found", None, None)

    code, out, _ = _apply(monkeypatch, capsys, [moved, _Response()])

    assert code == 1
    assert out.count("failed (HTTP 302)") == 1
