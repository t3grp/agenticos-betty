"""Betty research table setup: names, team visibility, dry-run, per-table failures, no redirects."""

import http.client
import importlib.util
import json
import sys
import urllib.error
import urllib.parse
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
        "Betty \u00b7 research_observations",
        "Betty \u00b7 research_findings",
        "Betty \u00b7 research_briefs",
    ]


def test_visibility_is_team_not_org() -> None:
    assert crt.VISIBILITY == "team"
    assert all(t.payload()["visibility"] == "team" for t in crt.TABLES)


def test_findings_carry_the_guard_fields() -> None:
    labels = {c.label for c in next(t for t in crt.TABLES if t.name.endswith("findings")).columns}
    assert {
        "row_id",
        "figure_status",
        "withheld_reason",
        "observation_ids",
        "privacy_status",
        "check_status",
    } <= labels
    assert {"source_url", "retrieved_at", "content_sha256", "period_start", "period_end"} <= labels


def test_every_table_has_a_row_id_and_no_rule_column() -> None:
    for table in crt.TABLES:
        labels = [c.label for c in table.columns]
        assert labels[0] == "row_id"
        assert "privacy_rule" not in labels


def test_observations_and_findings_can_record_a_withheld_reason() -> None:
    for name in ("observations", "findings"):
        table = next(t for t in crt.TABLES if t.name.endswith(name))
        column = next(c for c in table.columns if c.label == "withheld_reason")
        assert column.options == ("small_count",)


@pytest.mark.parametrize(
    "base",
    [
        "file:///etc",
        "http://bettyos-api.example",
        "https:bettyos-api.example",
        "https://",
        "https://bettyos-api.example:99999",
        "https://user:pw@bettyos-api.example",
        "ftp://bettyos-api.example",
    ],
)
def test_non_https_base_is_refused_without_a_request_or_echo(
    monkeypatch: pytest.MonkeyPatch, capsys, base: str
) -> None:
    def no_network(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("a refused base must not open a connection")

    monkeypatch.setattr(crt._OPENER, "open", no_network)
    monkeypatch.setenv("BETTYOS_API_URL", base)
    monkeypatch.setenv("BETTYOS_TOKEN", TOKEN)

    assert crt.main(["--apply"]) == 2
    captured = capsys.readouterr()
    assert base not in captured.out + captured.err
    assert TOKEN not in captured.out + captured.err


def test_https_base_with_a_host_is_accepted() -> None:
    assert crt.https_base(URL)
    assert crt.https_base("https://bettyos-api.example:8443/")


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
    def __init__(self, body: object = None) -> None:
        self.body = body

    def read(self) -> bytes:
        return json.dumps(self.body).encode("utf-8")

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


def test_conflict_with_a_matching_schema_is_reported_as_unchanged(
    monkeypatch: pytest.MonkeyPatch, capsys
) -> None:
    fake = _RouteOpener(_matching_routes())
    monkeypatch.setenv("BETTYOS_API_URL", URL)
    monkeypatch.setenv("BETTYOS_TOKEN", TOKEN)
    monkeypatch.setattr(crt, "_OPENER", fake)

    code = crt.main(["--apply"])
    out = capsys.readouterr().out

    assert code == 0
    assert out.count("exists, schema matches") == len(crt.TABLES)


def _matching_routes() -> dict[tuple[str, str], tuple[object, object]]:
    routes: dict[tuple[str, str], tuple[object, object]] = {}
    for index, table in enumerate(crt.TABLES):
        table_id = f"22222222-2222-4222-8222-22222222222{index}"
        existing = _existing(table)
        existing["id"] = table_id
        routes[("POST", "/api/v1/tables")] = (409, None)
        query = urllib.parse.urlencode({"q": table.name, "limit": 100})
        routes[("GET", f"/api/v1/tables?{query}")] = (200, {"items": [existing], "total": 1})
        routes[("GET", f"/api/v1/tables/{table_id}")] = (200, existing)
    return routes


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


class _RouteOpener:
    """Answers each request by method and path: (status code or exception, JSON body)."""

    def __init__(self, routes: dict[tuple[str, str], tuple[object, object]]) -> None:
        self.routes = routes
        self.calls: list[tuple[str, str]] = []

    def open(self, req: urllib.request.Request, timeout: float) -> _Response:
        url = req.full_url
        raw = url.split(URL, 1)[1]
        method = req.get_method()
        self.calls.append((method, raw))
        status, body = self.routes.get((method, raw)) or self.routes.get(
            (method, raw.split("?", 1)[0]), (404, None)
        )
        if isinstance(status, BaseException):
            raise status
        if status >= 400:
            raise urllib.error.HTTPError(url, status, "err", {}, None)  # type: ignore[arg-type]
        return _Response(body)


def _expected_columns(table: object) -> list[dict[str, object]]:
    return [
        {"label": c.label, "type": c.type, "options": [{"label": o} for o in c.options]}
        for c in table.columns  # type: ignore[attr-defined]
    ]


def _existing(
    table: object, *, visibility: str = "team", columns: object = None
) -> dict[str, object]:
    return {
        "id": "11111111-1111-4111-8111-111111111111",
        "name": table.name,  # type: ignore[attr-defined]
        "visibility": visibility,
        "columns": _expected_columns(table) if columns is None else columns,
    }


def _route_409(table: object, existing: dict[str, object]) -> _RouteOpener:
    return _RouteOpener(
        {
            ("POST", "/api/v1/tables"): (409, None),
            ("GET", "/api/v1/tables"): (200, {"items": [existing], "total": 1}),
            ("GET", "/api/v1/tables/11111111-1111-4111-8111-111111111111"): (200, existing),
        }
    )


def _run_one(monkeypatch: pytest.MonkeyPatch, fake: _RouteOpener, table: object) -> object:
    monkeypatch.setattr(crt, "_OPENER", fake)
    return crt.create(URL, TOKEN, table)


def test_unit_column_is_present_on_observations_and_findings() -> None:
    for name in ("observations", "findings"):
        table = next(t for t in crt.TABLES if t.name.endswith(name))
        column = next(c for c in table.columns if c.label == "unit")
        assert column.options == ("count", "percent", "ratio", "currency")
        assert not any(c.label == "base_n" for c in table.columns)


def test_value_columns_match_the_guard_allowlist() -> None:
    observations = next(t for t in crt.TABLES if t.name.endswith("observations"))
    findings = next(t for t in crt.TABLES if t.name.endswith("findings"))
    assert any(c.label == "figure" and c.type == "number" for c in observations.columns)
    assert any(c.label == "raw_value" and c.type == "number" for c in findings.columns)


def test_matching_existing_table_is_reported_as_unchanged(monkeypatch: pytest.MonkeyPatch) -> None:
    table = crt.TABLES[1]
    outcome = _run_one(monkeypatch, _route_409(table, _existing(table)), table)

    assert outcome.ok is True
    assert outcome.text == "exists, schema matches"


def test_existing_table_with_a_different_column_type_is_a_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    table = crt.TABLES[1]
    columns = _expected_columns(table)
    columns[2] = dict(columns[2], type="text")
    outcome = _run_one(monkeypatch, _route_409(table, _existing(table, columns=columns)), table)

    assert outcome.ok is False
    assert outcome.text == "exists, schema differs"


def test_existing_table_with_another_visibility_is_a_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    table = crt.TABLES[0]
    outcome = _run_one(monkeypatch, _route_409(table, _existing(table, visibility="org")), table)

    assert outcome.ok is False
    assert outcome.text == "exists, schema differs"


def test_existing_table_that_cannot_be_read_is_a_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    table = crt.TABLES[2]
    fake = _RouteOpener(
        {("POST", "/api/v1/tables"): (409, None), ("GET", "/api/v1/tables"): (500, None)}
    )
    outcome = _run_one(monkeypatch, fake, table)

    assert outcome.ok is False
    assert outcome.text == "exists, schema not verified"


def test_unauthorised_schema_read_stops_the_run(monkeypatch: pytest.MonkeyPatch) -> None:
    table = crt.TABLES[2]
    fake = _RouteOpener(
        {("POST", "/api/v1/tables"): (409, None), ("GET", "/api/v1/tables"): (403, None)}
    )
    outcome = _run_one(monkeypatch, fake, table)

    assert outcome.ok is False
    assert outcome.stop_code == 403
