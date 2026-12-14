#!/usr/bin/env python3
"""Import the four Betty research files as drafts; never publish or activate them.

Default mode validates locally and makes no network call. `--apply` creates draft
workflows through the existing portable import endpoint, one at a time.
"""

import argparse
import importlib.util
import json
import os
import pathlib
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

REPO = pathlib.Path(__file__).resolve().parents[3]
V7 = REPO / "workflows" / "betty-research" / "v7"
TIMEOUT_SECONDS = 30


class _RejectRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _open_without_redirect(request: urllib.request.Request, *, timeout: int):
    if urllib.parse.urlsplit(request.full_url).scheme != "https":
        raise ValueError("Workflow import requests must use HTTPS")
    opener = urllib.request.build_opener(_RejectRedirect)
    return opener.open(  # noqa: S310 - HTTPS is required above and redirects are rejected.
        request, timeout=timeout
    )


def _prepare(package: pathlib.Path) -> dict:
    path = package / "prepare_import.py"
    spec = importlib.util.spec_from_file_location("betty_research_prepare_import", path)
    if spec is None or spec.loader is None:
        raise ValueError("Offline package validator could not be loaded")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.prepare(package)


def _import_url(base: str) -> str:
    parts = urllib.parse.urlsplit(base)
    if (
        parts.scheme != "https"
        or not parts.hostname
        or parts.username
        or parts.password
        or parts.path not in {"", "/"}
        or parts.query
        or parts.fragment
    ):
        raise ValueError("BETTYOS_API_URL must be an HTTPS origin without credentials or path")
    return f"https://{parts.netloc}/api/v1/workflows/import"


def import_drafts(
    package: pathlib.Path,
    api_url: str,
    token: str,
    *,
    open_url: Callable[..., Any] = _open_without_redirect,
) -> list[dict[str, Any]]:
    """POST each validated portable file to the draft-import endpoint exactly once."""
    plan = _prepare(package)
    if not plan["package_valid"]:
        raise ValueError("Workflow package validation failed")
    url = _import_url(api_url)
    outcomes = []
    paths = sorted(package.glob("*.v7.workflow.json"))
    for index, path in enumerate(paths):
        payload = path.read_bytes()
        request = urllib.request.Request(
            url,
            data=payload,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            method="POST",
        )
        try:
            with open_url(request, timeout=TIMEOUT_SECONDS) as response:
                result = json.loads(response.read().decode("utf-8"))
                if getattr(response, "status", None) != 201:
                    raise RuntimeError(
                        f"Draft import stopped at item {index + 1} after an unexpected "
                        f"HTTP status; {index} earlier drafts were confirmed; inspect "
                        "before retrying"
                    )
        except urllib.error.HTTPError as error:
            raise RuntimeError(
                f"Draft import stopped at item {index + 1} after HTTP {error.code}; "
                f"{index} earlier drafts were confirmed; inspect before retrying"
            ) from None
        except (
            urllib.error.URLError,
            OSError,
            TimeoutError,
            json.JSONDecodeError,
            UnicodeDecodeError,
        ):
            raise RuntimeError(
                f"Draft import stopped at item {index + 1} after a transport or response "
                f"error; {index} earlier drafts were confirmed; current result is unknown, "
                "inspect before retrying"
            ) from None
        workflow = result.get("workflow") if isinstance(result, dict) else None
        unresolved = result.get("unresolved") if isinstance(result, dict) else None
        expected_name = json.loads(payload).get("name")
        if (
            not isinstance(workflow, dict)
            or workflow.get("name") != expected_name
            or not isinstance(unresolved, list)
        ):
            raise RuntimeError(
                f"Draft import stopped at item {index + 1} after an invalid response; "
                f"{index} earlier drafts were confirmed; current result is unknown, "
                "inspect before retrying"
            )
        outcomes.append(
            {"name": path.stem.removesuffix(".v7.workflow"), "unresolved_count": len(unresolved)}
        )
    return outcomes


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--package", type=pathlib.Path, default=V7)
    parser.add_argument(
        "--apply", action="store_true", help="create workflow drafts (never publishes)"
    )
    args = parser.parse_args(argv)
    plan = _prepare(args.package)
    if not plan["package_valid"]:
        sys.stdout.write(
            json.dumps({"package_valid": False, "problems": plan["problems"]}, indent=2) + "\n"
        )
        return 1
    if not args.apply:
        sys.stdout.write(
            "DRY RUN: four drafts validated; no network request or workflow created.\n"
        )
        sys.stdout.write(
            json.dumps(
                {
                    "workflow_count": plan["workflow_count"],
                    "unresolved_count": plan["unresolved_count"],
                    "draft_import_performed": False,
                    "schedule_created_or_activated": False,
                },
                indent=2,
            )
            + "\n"
        )
        return 0

    api_url = os.environ.get("BETTYOS_API_URL", "")
    token = os.environ.get("BETTYOS_TOKEN", "")
    if not api_url or not token:
        sys.stderr.write("BETTYOS_API_URL and BETTYOS_TOKEN are required with --apply\n")
        return 2
    try:
        outcomes = import_drafts(args.package, api_url, token)
    except (RuntimeError, ValueError) as error:
        sys.stderr.write(f"{error}\n")
        return 1
    for outcome in outcomes:
        sys.stdout.write(
            f"{outcome['name']}: draft created; {outcome['unresolved_count']} unresolved pins\n"
        )
    sys.stdout.write("No workflow version was published and no schedule was activated.\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
