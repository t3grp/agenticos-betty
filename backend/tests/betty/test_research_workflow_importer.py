"""The workflow import-preparation command is local-only and fail-closed."""

import importlib.util
import json
import shutil
from pathlib import Path

V7 = Path(__file__).resolve().parents[3] / "workflows" / "betty-research" / "v7"


def _importer():
    spec = importlib.util.spec_from_file_location(
        "betty_research_prepare_import", V7 / "prepare_import.py"
    )
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def _draft_importer():
    spec = importlib.util.spec_from_file_location(
        "betty_research_import_workflows", V7 / "import_workflows.py"
    )
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_offline_plan_validates_four_drafts_but_does_not_import_or_activate() -> None:
    result = _importer().prepare()

    assert result["package_valid"] is True, result["problems"]
    assert result["workflow_count"] == 4
    assert result["unresolved_count"] > 0
    assert result["draft_import_performed"] is False
    assert result["schedule_created_or_activated"] is False
    assert result["activation_ready"] is False
    assert any("#40" in item and "#100" in item for item in result["activation_blockers"])


def test_import_plan_rejects_modified_package_and_preserves_no_activation(tmp_path: Path) -> None:
    package = tmp_path / "v7"
    shutil.copytree(V7, package, ignore=shutil.ignore_patterns("__pycache__"))
    target = package / "analyst.v7.workflow.json"
    target.write_text(
        target.read_text(encoding="utf-8").replace("30 5 * * *", "30 6 * * *"),
        encoding="utf-8",
    )

    result = _importer().prepare(package)

    assert result["package_valid"] is False
    assert any("proposed daily schedule" in item for item in result["problems"])
    assert result["draft_import_performed"] is False
    assert result["schedule_created_or_activated"] is False


def test_import_preparation_has_no_network_or_write_api_code() -> None:
    source = (V7 / "prepare_import.py").read_text(encoding="utf-8")
    lowered = source.lower()
    assert "import requests" not in lowered
    assert "import httpx" not in lowered
    assert "urlopen(" not in lowered
    assert "create_workflow" not in lowered


def test_import_cli_defaults_to_local_dry_run_without_network(monkeypatch, capsys) -> None:
    importer = _draft_importer()
    monkeypatch.setattr(importer, "V7", V7)

    def forbidden(*args, **kwargs):
        raise AssertionError("dry run attempted a network import")

    monkeypatch.setattr(importer, "import_drafts", forbidden)

    assert importer.main([]) == 0
    output = capsys.readouterr().out
    assert "DRY RUN" in output
    assert '"draft_import_performed": false' in output
    assert '"schedule_created_or_activated": false' in output


def test_explicit_import_posts_only_portable_drafts_once_each() -> None:
    importer = _draft_importer()
    requests = []

    class Response:
        status = 201

        def __init__(self, name: str) -> None:
            self.name = name

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return json.dumps(
                {
                    "workflow": {"name": self.name},
                    "unresolved": [],
                }
            ).encode()

    def fake_open(request, *, timeout):
        requests.append(request)
        assert timeout == importer.TIMEOUT_SECONDS
        payload = json.loads(request.data)
        return Response(payload["name"])

    results = importer.import_drafts(
        V7, "https://bettyos-api.example", "synthetic-test-token", open_url=fake_open
    )

    assert len(requests) == 4
    assert len(results) == 4
    assert all(request.get_method() == "POST" for request in requests)
    assert all(
        request.full_url == "https://bettyos-api.example/api/v1/workflows/import"
        for request in requests
    )
    assert all(
        request.get_header("Authorization") == "Bearer synthetic-test-token" for request in requests
    )
    assert all(
        "/publish" not in request.full_url and "/schedules" not in request.full_url
        for request in requests
    )


def test_importer_refuses_non_https_origin_before_network() -> None:
    importer = _draft_importer()

    def forbidden(*args, **kwargs):
        raise AssertionError("invalid origin reached the network")

    try:
        importer.import_drafts(
            V7,
            "http://bettyos-api.example",
            "synthetic-test-token",
            open_url=forbidden,
        )
    except ValueError as error:
        assert "HTTPS origin" in str(error)
    else:
        raise AssertionError("non-HTTPS origin was accepted")


def test_import_transport_refuses_non_https_request_before_open(monkeypatch) -> None:
    importer = _draft_importer()

    def forbidden(*args, **kwargs):
        raise AssertionError("non-HTTPS request reached the opener")

    monkeypatch.setattr(importer.urllib.request, "build_opener", forbidden)
    request = importer.urllib.request.Request("http://bettyos-api.example/api/v1/workflows/import")
    try:
        importer._open_without_redirect(request, timeout=1)
    except ValueError as error:
        assert "HTTPS" in str(error)
    else:
        raise AssertionError("non-HTTPS request was accepted")
