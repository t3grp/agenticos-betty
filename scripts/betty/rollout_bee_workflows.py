#!/usr/bin/env python3
"""Provision, publish and schedule the pinned BEE intake. Dry-run is the default.

Uses only stdlib and checked-in pipeline/spec files. Tokens are read from a private
file at runtime. No payload, server error body, token, or workflow output is logged.
Applying sets the workflow timezone to Asia/Singapore and publishes the graph, which
switches on its twice-daily schedule (06:30 and 18:30 SGT); publishing an unattended
trigger needs a member session token, not an API key. A payload file still runs one
manual verification run against the published graph. Research stays disabled.
"""

import argparse
import ast
import copy
import json
import re
import stat
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Protocol
from uuid import UUID

ROOT = Path(__file__).resolve().parents[2]
TABLES = ("bee_sync_runs", "bee_sources", "bee_observations", "bee_inventory")
SLUG = "bee-intake-promote"
TIMEZONE = "Asia/Singapore"
SCHEDULE = "30 6,18 * * * Asia/Singapore"
NIL = "00000000-0000-0000-0000-000000000000"
Json = dict[str, object]


class Refused(Exception):
    """A fixed operator-facing error code; never an upstream message."""


class Client(Protocol):
    def request(self, method: str, path: str, body: Json | None = None) -> Json: ...


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(
        self, req: object, fp: object, code: int, msg: str, headers: object, newurl: str
    ) -> None:
        raise Refused("redirect_refused")


class HttpClient:
    def __init__(self, base: str, org_id: str, credential_file: Path) -> None:
        parsed = urllib.parse.urlsplit(base)
        if (
            parsed.scheme != "https"
            or not parsed.netloc
            or parsed.username
            or parsed.password
            or parsed.query
            or parsed.fragment
            or parsed.path.rstrip("/") != "/api/v1"
        ):
            raise Refused("api_url_requires_https_v1")
        mode = credential_file.lstat().st_mode
        if not stat.S_ISREG(mode) or mode & 0o077:
            raise Refused("credential_file_requires_private_regular_file")
        self.base = base.rstrip("/")
        self.org_id = str(UUID(org_id))
        self.token = credential_file.read_text().strip()
        if not self.token or any(ord(char) < 33 or ord(char) > 126 for char in self.token):
            raise Refused("credential_file_invalid")
        self.opener = urllib.request.build_opener(NoRedirect())

    def request(self, method: str, path: str, body: Json | None = None) -> Json:
        # __init__ already requires an https base with no credentials, query
        # or fragment, so only that host is reachable here.
        request = urllib.request.Request(  # noqa: S310
            self.base + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "Authorization": "Bearer " + self.token,
                "X-Organization-Id": self.org_id,
                "Content-Type": "application/json",
            },
        )
        try:
            with self.opener.open(request, timeout=30) as response:
                value = json.load(response)
        except urllib.error.HTTPError as error:
            raise Refused(f"http_{error.code}") from None
        except urllib.error.URLError, OSError, ValueError:
            raise Refused("request_failed") from None
        if not isinstance(value, dict):
            raise Refused("response_shape_invalid")
        return value


def uid(value: object) -> str:
    try:
        return str(UUID(str(value)))
    except ValueError:
        raise Refused("response_id_invalid") from None


def columns_from_spec() -> dict[str, list[Json]]:
    """Read only the checked-in spec's fixed inline field syntax, fail on drift."""
    tree = ast.parse((ROOT / "backend/app/services/bee_import.py").read_text())
    provenance = next(
        ast.literal_eval(n.value)
        for n in tree.body
        if isinstance(n, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id == "PROVENANCE_TYPES" for t in n.targets)
    )
    text = (ROOT / "backend/app/services/bee_tables.yaml").read_text()
    result: dict[str, list[Json]] = {}
    current = ""
    for line in text.splitlines():
        table = re.fullmatch(r"  - name: (bee_[a-z_]+)", line)
        field = re.fullmatch(
            r"      - \{name: ([a-z_]+), type: ([a-z_]+)(?:, optional: true)?\}", line
        )
        if table:
            current = table[1]
            if current in result or current not in TABLES:
                raise Refused("spec_tables_changed")
            result[current] = [{"label": key, "type": kind} for key, kind in provenance.items()]
        elif field and current:
            if field[1] not in provenance:
                result[current].append({"label": field[1], "type": field[2]})
        elif line.lstrip().startswith("- {name:"):
            raise Refused("spec_field_syntax_changed")
    if tuple(result) != TABLES or any(len(cols) <= len(provenance) for cols in result.values()):
        raise Refused("spec_tables_changed")
    return result


def graph_for(tables: dict[str, Json]) -> Json:
    export = json.loads(
        (ROOT / "backend/app/workflows/exports/bee_intake_promote.workflow.json").read_text()
    )
    graph = {
        key: copy.deepcopy(export[key])
        for key in ("entry_node_id", "nodes", "edges", "bindings", "scopes", "notes")
    }
    for node in graph["nodes"]:
        definition = node["definition_id"]
        if definition not in {
            "trigger.schedule",
            "core.output",
            "bee.intake",
            "bee.promote",
            "bee.read_pointer",
            "bee.write_table",
            "bee.write_pointer",
        }:
            raise Refused("pipeline_scope_changed")
        config = node["config"]
        if "table" in config:
            name = config.get("spec_table", "bee_sync_runs")
            table = tables[name]
            config["table"].update(
                table_id=uid(table["id"]), schema_version=table["schema_version"]
            )
    if NIL in json.dumps(graph):
        raise Refused("placeholder_pin_remaining")
    return graph


def catalog(client: Client, path: str) -> list[Json]:
    result = []
    for skip in range(0, 10000, 100):
        page = client.request("GET", f"{path}?limit=100&skip={skip}").get("items")
        if not isinstance(page, list) or not all(isinstance(item, dict) for item in page):
            raise Refused("catalog_shape_invalid")
        result.extend(page)
        if len(page) < 100:
            return result
    raise Refused("catalog_limit_reached")


def only_match(items: list[Json], key: str, value: str) -> Json | None:
    matches = [item for item in items if item.get(key) == value]
    if len(matches) > 1:
        raise Refused("ambiguous_resource")
    return matches[0] if matches else None


def verify_org(client: Client, org_id: str, org_slug: str) -> None:
    org = client.request("GET", "/orgs/" + org_id)
    if (
        org.get("id") != org_id
        or org.get("slug") != org_slug
        or org.get("is_personal") is not False
        or org.get("role") not in {"owner", "admin"}
    ):
        raise Refused("intended_nonpersonal_org_membership_required")


def pointer(client: Client, table: Json) -> tuple[str, int]:
    columns = {col["label"]: uid(col["id"]) for col in table["columns"] if not col.get("archived")}
    response = client.request(
        "POST",
        f"/tables/{uid(table['id'])}/records/query",
        {
            "columns": [columns["content_revision"]],
            "filters": [{"column_id": columns["sync_id"], "op": "eq", "value": "pointer"}],
            "limit": 2,
        },
    )
    items = response.get("items", [])
    if not isinstance(items, list) or len(items) > 1:
        raise Refused("pointer_ambiguous")
    if not items:
        return "", 0
    record = items[0]
    if record.get("external_id") != "pointer":
        raise Refused("pointer_identity_invalid")
    revision = record["values"].get(columns["content_revision"], "")
    return ("" if revision == "none" else str(revision)), 1


def rollout(
    client: Client,
    org_id: str,
    org_slug: str,
    *,
    apply: bool = False,
    payload_file: Path | None = None,
    run_id: str | None = None,
) -> Json:
    """Do not retry mutations or compensate pointer writes; preserve server state on failure.

    A pending run is returned once. Resume readback using --run-id, without
    staging or starting another run. Publishing switches on the schedule trigger;
    the optional payload run is a manual verification of the same published graph.
    """
    verify_org(client, org_id, org_slug)
    specs = columns_from_spec()
    graph_for(
        {
            name: {"id": str(UUID(int=index + 1)), "schema_version": 1}
            for index, name in enumerate(TABLES)
        }
    )
    existing = catalog(client, "/tables")
    tables = {}
    missing = []
    for name, columns in specs.items():
        found = only_match(existing, "name", "Betty · " + name)
        if found is None:
            missing.append(name)
            if not apply or run_id:
                continue
            found = client.request(
                "POST",
                "/tables",
                {
                    "name": "Betty · " + name,
                    "description": "BEE governed aggregate intake",
                    "visibility": "org",
                    "columns": columns,
                },
            )
        table = client.request("GET", "/tables/" + uid(found["id"]))
        actual = {col["label"]: col["type"] for col in table["columns"] if not col.get("archived")}
        if any(actual.get(col["label"]) != col["type"] for col in columns):
            raise Refused("existing_table_schema_mismatch")
        if type(table.get("schema_version")) is not int or table["schema_version"] < 1:
            raise Refused("schema_pin_invalid")
        tables[name] = table
    workflow = only_match(catalog(client, "/workflows"), "slug", SLUG)
    summary: Json = {
        "mode": "apply" if apply else "dry-run",
        "organization_id": org_id,
        "missing_tables": missing,
        "workflow_exists": workflow is not None,
        "schedule": SCHEDULE,
        "research": "disabled",
    }
    if not apply:
        return summary
    if run_id:
        if missing or workflow is None:
            raise Refused("readback_resources_missing")
    else:
        graph = graph_for(tables)
        if workflow is None:
            workflow = client.request("POST", "/workflows", {"name": SLUG, "visibility": "private"})
            if workflow.get("slug") != SLUG:
                raise Refused("stable_workflow_slug_conflict")
        workflow_id = uid(workflow["id"])
        detail = client.request("GET", "/workflows/" + workflow_id)
        if detail.get("draft_graph") != graph:
            detail = client.request(
                "PATCH",
                f"/workflows/{workflow_id}/draft",
                {"graph": graph, "expected_revision": detail["draft_revision"]},
            )
        settings = detail.get("settings") or {}
        if settings.get("timezone") != TIMEZONE:
            # The cron is read in the workflow's timezone (UTC when unset), so set
            # it before publishing; an already-live schedule is retimed by the API.
            kept = {k: v for k, v in settings.items() if k != "error_workflow_run_as"}
            detail = client.request(
                "PUT",
                f"/workflows/{workflow_id}/settings",
                {**kept, "timezone": TIMEZONE},
            )
        live_id = detail.get("current_version_id")
        live = (
            client.request("GET", f"/workflows/{workflow_id}/versions/{uid(live_id)}")
            if live_id
            else {}
        )
        if live.get("graph") != graph:
            client.request(
                "POST",
                f"/workflows/{workflow_id}/publish",
                {
                    "expected_revision": detail["draft_revision"],
                    "note": "BEE governed aggregate intake",
                },
            )
        if payload_file is None:
            summary.update(workflow_id=workflow_id, stage="published")
            return summary
        before, _ = pointer(client, tables["bee_sync_runs"])
        payload = json.loads(payload_file.read_text())
        if not isinstance(payload, dict):
            raise Refused("payload_shape_invalid")
        staged = client.request("POST", "/bee/payloads", {"payload": payload})
        # The published graph starts from its schedule trigger; a manual
        # verification run hands it the same tick shape, and the intake claims
        # the payload staged just above as the newest one.
        uid(staged["payload_ref"])
        uid(staged["run_id"])
        run_input = {"fired_at": staged["checked_at"], "input": {}}
        run = client.request(
            "POST",
            "/workflow-runs",
            {"workflow_id": workflow_id, "mode": "real", "input": run_input},
        )
        run_id = uid(run["id"])
        summary["pointer_before_present"] = bool(before)
    run = client.request("GET", "/workflow-runs/" + uid(run_id))
    workflow_id = uid(workflow["id"])
    if run.get("workflow_id") != workflow_id or run.get("mode") != "real":
        raise Refused("run_identity_mismatch")
    after, pointer_count = pointer(client, tables["bee_sync_runs"])
    counts = {}
    for name, table in tables.items():
        counted = client.request("POST", f"/tables/{uid(table['id'])}/records/count", {})
        if type(counted.get("count")) is not int or type(counted.get("capped")) is not bool:
            raise Refused("count_shape_invalid")
        counts[name] = {"count": counted["count"], "capped": counted["capped"]}
    status = run.get("status")
    if status not in {
        "queued",
        "running",
        "waiting_approval",
        "waiting_for_user",
        "waiting_retry",
        "needs_attention",
        "budget_exceeded",
        "succeeded",
        "failed",
        "cancelled",
    }:
        status = "pending-readback"
    summary.update(
        workflow_id=workflow_id,
        run_id=uid(run_id),
        run_status=status,
        stage="run-readback",
        pointer_present=bool(after),
        pointer_count=pointer_count,
        table_counts=counts,
    )
    if status != "succeeded":
        summary["verified_promoted"] = False
    else:
        output = run.get("output") or {}
        structured = output.get("structured", output)
        if not isinstance(structured, dict):
            raise Refused("run_output_shape_invalid")
        summary["verified_promoted"] = bool(after) and structured.get("pointer") == after
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-base", required=True, help="HTTPS URL ending /api/v1")
    parser.add_argument("--credential-file", required=True, type=Path)
    parser.add_argument("--organization-id", required=True, type=UUID)
    parser.add_argument("--organization-slug", required=True)
    parser.add_argument("--apply", action="store_true")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--payload-file", type=Path)
    group.add_argument("--run-id", type=UUID)
    args = parser.parse_args()
    try:
        client = HttpClient(args.api_base, str(args.organization_id), args.credential_file)
        result = rollout(
            client,
            str(args.organization_id),
            args.organization_slug,
            apply=args.apply,
            payload_file=args.payload_file,
            run_id=str(args.run_id) if args.run_id else None,
        )
        print(json.dumps(result, sort_keys=True))
    except Refused as error:
        print(json.dumps({"status": "refused", "code": str(error)}))
        return 1
    except OSError, ValueError, KeyError, TypeError, StopIteration:
        print(json.dumps({"status": "refused", "code": "local_or_response_validation_failed"}))
        return 1
    else:
        return 0


if __name__ == "__main__":
    sys.exit(main())
