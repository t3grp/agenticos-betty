"""Offline operator-contract tests; no credentials, DB, payload rows or network."""

import contextlib
import copy
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import UUID

import rollout_bee_workflows as driver

ORG = str(UUID(int=101))
WORKFLOW = str(UUID(int=102))
VERSION = str(UUID(int=103))
RUN = str(UUID(int=104))


class FakeClient:
    def __init__(self) -> None:
        self.calls = []
        self.org = {"id": ORG, "slug": "betty", "is_personal": False, "role": "owner"}
        self.tables = {}
        for number, (name, columns) in enumerate(driver.columns_from_spec().items(), 1):
            self.tables[name] = {
                "id": str(UUID(int=number)),
                "name": "Betty · " + name,
                "schema_version": number + 2,
                "columns": [
                    dict(col, id=str(UUID(int=1000 + number * 100 + i)))
                    for i, col in enumerate(columns)
                ],
            }
        self.graph = driver.graph_for(self.tables)
        self.workflow = {
            "id": WORKFLOW,
            "slug": driver.SLUG,
            "draft_revision": 4,
            "current_version_id": VERSION,
            "draft_graph": self.graph,
            "settings": {"timezone": driver.TIMEZONE},
        }
        self.run_status = "failed"
        self.revision = "old-private-revision"
        self.reject_start = False

    def request(self, method: str, path: str, body: dict | None = None) -> dict:
        self.calls.append((method, path, copy.deepcopy(body)))
        if path == "/orgs/" + ORG:
            return self.org
        if path.startswith("/tables?"):
            return {"items": list(self.tables.values())}
        if path.startswith("/workflows?"):
            return {"items": [self.workflow]}
        if path == "/workflows/" + WORKFLOW:
            return self.workflow
        if path == f"/workflows/{WORKFLOW}/settings" and method == "PUT":
            self.workflow["settings"] = dict(body or {})
            return self.workflow
        if path == f"/workflows/{WORKFLOW}/versions/{VERSION}":
            return {"id": VERSION, "graph": self.graph}
        if path.endswith("/records/query"):
            table = self.tables["bee_sync_runs"]
            revision_id = next(
                c["id"] for c in table["columns"] if c["label"] == "content_revision"
            )
            return {"items": [{"external_id": "pointer", "values": {revision_id: self.revision}}]}
        if path.endswith("/records/count"):
            return {"count": 2, "capped": False}
        if path.startswith("/tables/") and method == "GET":
            return next(t for t in self.tables.values() if path == "/tables/" + t["id"])
        if path == "/bee/payloads":
            return {
                "payload_ref": str(UUID(int=500)),
                "checked_at": "2026-12-05T00:00:00+00:00",
                "run_id": str(UUID(int=501)),
            }
        if path == "/workflow-runs":
            if self.reject_start:
                raise driver.Refused("http_409")
            return {"id": RUN}
        if path == "/workflow-runs/" + RUN:
            return {
                "id": RUN,
                "workflow_id": WORKFLOW,
                "mode": "real",
                "status": self.run_status,
                "error": {"message": "SECRET SERVER ROW"},
                "output": {"structured": {"pointer": self.revision}},
            }
        raise AssertionError((method, path))


class RolloutTests(unittest.TestCase):
    def test_wrong_org_personal_and_nonmember_fail_before_writes(self) -> None:
        for change in (
            {"id": str(UUID(int=999))},
            {"slug": "other"},
            {"is_personal": True},
            {"role": None},
        ):
            with self.subTest(change=change):
                client = FakeClient()
                client.org.update(change)
                with self.assertRaises(driver.Refused):
                    driver.rollout(client, ORG, "betty", apply=True)
                self.assertEqual(len(client.calls), 1)

    def test_default_dry_run_has_only_reads(self) -> None:
        client = FakeClient()
        result = driver.rollout(client, ORG, "betty")
        self.assertEqual(result["mode"], "dry-run")
        self.assertTrue(all(method == "GET" for method, _, _ in client.calls))

    def test_installed_graph_is_idempotent_and_scheduled(self) -> None:
        client = FakeClient()
        for _ in range(2):
            result = driver.rollout(client, ORG, "betty", apply=True)
            self.assertEqual(result["stage"], "published")
        self.assertTrue(all(method == "GET" for method, _, _ in client.calls))
        self.assertEqual(result["schedule"], "30 6,18 * * * Asia/Singapore")
        self.assertEqual(result["research"], "disabled")
        entry = next(n for n in client.graph["nodes"] if n["id"] == client.graph["entry_node_id"])
        self.assertEqual(entry["definition_id"], "trigger.schedule")
        self.assertEqual(entry["config"]["cron_expression"], "30 6,18 * * *")

    def test_apply_sets_singapore_timezone_before_publishing(self) -> None:
        client = FakeClient()
        client.workflow["settings"] = {"timezone": "UTC"}
        client.workflow["current_version_id"] = None
        published = []

        original = client.request

        def request(method, path, body=None):
            if path.endswith("/publish"):
                published.append((method, path))
                client.calls.append((method, path, body))
                return {"id": VERSION}
            return original(method, path, body)

        client.request = request
        result = driver.rollout(client, ORG, "betty", apply=True)
        self.assertEqual(result["stage"], "published")
        self.assertEqual(client.workflow["settings"]["timezone"], "Asia/Singapore")
        put = next(i for i, c in enumerate(client.calls) if c[0] == "PUT")
        publish = next(i for i, c in enumerate(client.calls) if c[1].endswith("/publish"))
        self.assertLess(put, publish)

    def test_pins_come_from_table_schema_versions(self) -> None:
        client = FakeClient()
        for node in client.graph["nodes"]:
            if "table" in node["config"]:
                name = node["config"].get("spec_table", "bee_sync_runs")
                self.assertEqual(node["config"]["table"]["table_id"], client.tables[name]["id"])
                self.assertEqual(
                    node["config"]["table"]["schema_version"],
                    client.tables[name]["schema_version"],
                )
        self.assertNotIn(driver.NIL, json.dumps(client.graph))

    def test_failed_run_readback_preserves_pointer_and_never_restarts(self) -> None:
        client = FakeClient()
        result = driver.rollout(client, ORG, "betty", apply=True, run_id=RUN)
        self.assertFalse(result["verified_promoted"])
        self.assertEqual(client.revision, "old-private-revision")
        writes = [path for method, path, _ in client.calls if method != "GET"]
        self.assertTrue(all(path.endswith(("/records/query", "/records/count")) for path in writes))
        encoded = json.dumps(result)
        self.assertNotIn("SECRET SERVER ROW", encoded)
        self.assertNotIn(client.revision, encoded)

    def test_real_start_ref_only_and_failure_does_not_write_pointer(self) -> None:
        client = FakeClient()
        with tempfile.TemporaryDirectory() as temporary:
            payload = Path(temporary) / "payload.json"
            payload.write_text(json.dumps({"catalog": {}, "pages": [{"private": "SECRET ROW"}]}))
            result = driver.rollout(client, ORG, "betty", apply=True, payload_file=payload)
            start = next(body for _, path, body in client.calls if path == "/workflow-runs")
            self.assertEqual(start["input"], {"fired_at": "2026-12-05T00:00:00+00:00", "input": {}})
            self.assertEqual(start["mode"], "real")
            self.assertNotIn("SECRET ROW", json.dumps(result))
            self.assertFalse(result["verified_promoted"])
            client.reject_start = True
            with self.assertRaisesRegex(driver.Refused, "http_409"):
                driver.rollout(client, ORG, "betty", apply=True, payload_file=payload)
            self.assertEqual(client.revision, "old-private-revision")

    def test_cli_sanitizes_local_and_http_errors(self) -> None:
        for error in (ValueError("SECRET ROW"), driver.Refused("http_403")):
            stream = io.StringIO()
            argv = [
                "rollout",
                "--api-base",
                "https://example.invalid/api/v1",
                "--credential-file",
                "/private/PATH",
                "--organization-id",
                ORG,
                "--organization-slug",
                "betty",
            ]
            with (
                patch("sys.argv", argv),
                patch.object(driver, "HttpClient", side_effect=error),
                contextlib.redirect_stdout(stream),
            ):
                self.assertEqual(driver.main(), 1)
            self.assertNotIn("SECRET ROW", stream.getvalue())
            self.assertNotIn("/private/PATH", stream.getvalue())


if __name__ == "__main__":
    unittest.main()
