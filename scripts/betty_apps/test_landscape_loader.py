from __future__ import annotations

import os
from unittest.mock import patch

import landscape_loader


MANIFEST = {"bindings": [{"name": "supported"}], "blocked_panels": ["partial"]}


def invoke(mode: str, preflight_result: list[str], importer_result: tuple[int, str]):
    with patch.dict(
        os.environ,
        {
            "SOURCE_DATABASE_URL": "postgresql://fixture",
            "BETTYOS_API_URL": "https://bettyos-api.t3.group",
            "BETTYOS_TOKEN": "fixture-token",
        },
        clear=False,
    ), patch.object(landscape_loader, "load_manifest", return_value=MANIFEST), patch.object(
        landscape_loader, "preflight", return_value=preflight_result
    ), patch.object(landscape_loader, "run_import", return_value=importer_result) as run_import:
        result = landscape_loader.main([mode])
    return result, run_import


def test_nonzero_importer_exit_fails_dry_run() -> None:
    result, run_import = invoke("--dry-run", [], (3, "plain importer error"))
    assert result == 1
    run_import.assert_called_once_with(MANIFEST["bindings"][0], True)


def test_preflight_failure_does_not_call_importer() -> None:
    result, run_import = invoke("--dry-run", ["table missing"], (0, ""))
    assert result == 1
    run_import.assert_not_called()


def test_successful_dry_run_passes_dry_run_to_importer() -> None:
    result, run_import = invoke("--dry-run", [], (0, "importer ok"))
    assert result == 0
    run_import.assert_called_once_with(MANIFEST["bindings"][0], True)


def test_write_path_does_not_pass_dry_run() -> None:
    result, run_import = invoke("--write", [], (0, "importer wrote"))
    assert result == 0
    run_import.assert_called_once_with(MANIFEST["bindings"][0], False)


def test_api_client_matches_importer_public_base() -> None:
    api = landscape_loader.ApiClient("https://bettyos-api.t3.group", "token")
    assert api.base == "https://bettyos-api.t3.group/api/v1"

