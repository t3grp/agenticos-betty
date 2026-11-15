"""Mocked-API tests for seed.py, plus grep-style guards on the seed's artifacts.

Run from this directory: python3 -m unittest -v test_seed
"""

import ast
import json
import re
import sys
import tempfile
import unittest
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any
from unittest import mock

import seed

HERE = Path(__file__).resolve().parent
SKILLS_DIR = str(HERE / "skills")
PROMPT_PATH = str(HERE / "prompt.md")
JSON = dict[str, Any]


def quiet(_: str) -> None:
    """Swallow log lines so test output stays readable."""


class FakeBetty:
    """In-memory stand-in for the BettyOS REST API. Records every write as (method, path)."""

    def __init__(
        self,
        kb_names: tuple[str, ...] = seed.KB_NAMES,
        profile_labels: tuple[str, ...] = ("Claude Sonnet",),
    ):
        self.skills: dict[str, JSON] = {}
        self.agents: dict[str, JSON] = {}
        self.kbs = [{"id": f"kb-{i}", "name": n} for i, n in enumerate(kb_names)]
        self.profiles = [{"id": f"mp-{i}", "label": n} for i, n in enumerate(profile_labels)]
        self.writes: list[tuple[str, str]] = []
        self.counter = 0
        self.calls: list[tuple[str, str]] = []

    def new_id(self, prefix: str) -> str:
        self.counter += 1
        return f"{prefix}-{self.counter}"

    def __call__(
        self, method: str, url: str, headers: dict[str, str], data: bytes | None
    ) -> tuple[int, bytes]:
        parts = urllib.parse.urlsplit(url)
        path = parts.path.removeprefix("/api/v1")
        query = urllib.parse.parse_qs(parts.query)
        is_json = headers.get("Content-Type") == "application/json"
        body = json.loads(data) if data and is_json else {}
        self.calls.append((method, path))
        if method != "GET" and path != "/auth/login":
            self.writes.append((method, path))
        return 200, json.dumps(self.route(method, path, query, body)).encode()

    @staticmethod
    def page(items: list[JSON], query: dict[str, list[str]]) -> JSON:
        skip = int(query.get("skip", ["0"])[0])
        limit = int(query.get("limit", ["100"])[0])
        return {"items": items[skip : skip + limit], "total": len(items)}

    def route(self, method: str, path: str, query: dict[str, list[str]], body: JSON) -> Any:
        if method == "POST" and path == "/auth/login":
            return {"access_token": "test-token"}
        if path == "/skills":
            if method == "GET":
                needle = query.get("q", [""])[0]
                return self.page([s for s in self.skills.values() if needle in s["name"]], query)
            skill = {"id": self.new_id("sk"), **body}
            self.skills[skill["id"]] = skill
            return skill
        if path.startswith("/skills/"):
            skill = self.skills[path.rsplit("/", 1)[1]]
            if method == "PATCH":
                skill.update(body)
            return skill
        if path == "/kb":
            return self.page(self.kbs, query)
        if path == "/providers/model-profiles":
            return self.page(self.profiles, query)
        if path == "/agents":
            if method == "GET":
                return self.page(list(self.agents.values()), query)
            agent = {
                "id": self.new_id("ag"),
                "name": body["spec"]["name"],
                "draft_spec": expand(body["spec"]),
                "current_version_id": None,
            }
            self.agents[agent["id"]] = agent
            return agent
        if path.startswith("/agents/"):
            _, _, agent_id, *rest = path.split("/")
            agent = self.agents[agent_id]
            if not rest:
                return agent
            if rest == ["draft"]:
                agent["draft_spec"] = expand(body["spec"])
                return agent
            if rest == ["publish"]:
                agent["current_version_id"] = self.new_id("v")
                return agent
        raise AssertionError(f"unrouted {method} {path}")


def expand(spec: JSON) -> JSON:
    """Mimic the server: it fills approval and override fields into every capability binding."""
    bindings = [
        {
            "id": c["id"],
            "config": c.get("config", {}),
            "approval": "auto",
            "tool_approval": {},
            "tool_overrides": {},
            "secret_id": None,
            "enabled": True,
        }
        for c in spec.get("capabilities") or []
    ]
    return {**spec, "capabilities": bindings}


def write_skill(
    skills_dir: str, name: str, description: str = "Does alpha things.", body: str = "Body line."
) -> None:
    directory = Path(skills_dir) / name
    directory.mkdir(parents=True, exist_ok=True)
    text = f"---\nname: {name}\ndescription: {description}\ncategory: workforce\n---\n\n{body}\n"
    with (directory / "SKILL.md").open("w", encoding="utf-8") as f:
        f.write(text)


class SkillParsingTests(unittest.TestCase):
    def test_parses_frontmatter_and_body(self) -> None:
        skill = seed.parse_skill(
            "---\nname: alpha\ndescription: Does: alpha.\ncategory: workforce\n---\n\nBody.\n"
        )
        self.assertEqual(skill["name"], "alpha")
        self.assertEqual(skill["description"], "Does: alpha.")
        self.assertEqual(skill["category"], "workforce")
        self.assertEqual(skill["content"], "Body.\n")

    def test_rejects_missing_frontmatter(self) -> None:
        with self.assertRaises(seed.SeedError):
            seed.parse_skill("no frontmatter here")

    def test_rejects_bad_skill_name(self) -> None:
        with self.assertRaises(seed.SeedError):
            seed.parse_skill("---\nname: Bad_Name\ndescription: x\n---\n\nbody\n")

    def test_rejects_overlong_description(self) -> None:
        long = "x" * (seed.MAX_DESCRIPTION + 1)
        with self.assertRaises(seed.SeedError):
            seed.parse_skill(f"---\nname: alpha\ndescription: {long}\n---\n\nbody\n")

    def test_load_skills_rejects_directory_name_mismatch(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            write_skill(root, "alpha")
            (Path(root) / "alpha").rename(Path(root) / "beta")
            with self.assertRaises(seed.SeedError):
                seed.load_skills(root)

    def test_load_skills_rejects_empty_directory(self) -> None:
        with tempfile.TemporaryDirectory() as root, self.assertRaises(seed.SeedError):
            seed.load_skills(root)


class FakeResponse:
    def __init__(self, body: bytes) -> None:
        self.status = 200
        self.body = body

    def __enter__(self) -> FakeResponse:
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def read(self) -> bytes:
        return self.body


class KbLookupAndUserAgentTests(unittest.TestCase):
    def test_kb_lookup_calls_kb_route(self) -> None:
        fake = FakeBetty()
        seed.run(
            seed.Api("https://bettyos.test", transport=fake, dry_run=True, log=quiet),
            SKILLS_DIR,
            PROMPT_PATH,
            "Claude Sonnet",
            False,
            log=quiet,
        )
        self.assertIn(("GET", "/kb"), fake.calls)
        self.assertNotIn(("GET", "/knowledge-bases"), fake.calls)

    def test_every_request_carries_user_agent_on_the_wire(self) -> None:
        sent: list[urllib.request.Request] = []

        def fake_urlopen(req: urllib.request.Request, timeout: float) -> FakeResponse:
            sent.append(req)
            if req.full_url.endswith("/auth/login"):
                return FakeResponse(b'{"access_token": "test-token"}')
            return FakeResponse(b'{"items": [], "total": 0}')

        api = seed.Api("https://bettyos.test")
        with mock.patch.object(seed.urllib.request, "urlopen", side_effect=fake_urlopen):
            api.login("someone@example.test", "not-a-real-password")
            api.items("/kb")
        self.assertEqual(
            [urllib.parse.urlsplit(r.full_url).path for r in sent],
            ["/api/v1/auth/login", "/api/v1/kb"],
        )
        for req in sent:
            self.assertEqual(req.get_header("User-agent"), "bettyos-seed/1.0", req.full_url)


class SeedRunTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.skills_dir = str(Path(self.tmp.name) / "skills")
        Path(self.skills_dir).mkdir(parents=True)
        write_skill(self.skills_dir, "alpha-skill")
        self.prompt = str(Path(self.tmp.name) / "prompt.md")
        self.write_prompt("You are Betty.")
        self.fake = FakeBetty()

    def write_prompt(self, text: str) -> None:
        with Path(self.prompt).open("w", encoding="utf-8") as f:
            f.write(text + "\n")

    def api(self, dry_run: bool = False) -> seed.Api:
        return seed.Api("https://bettyos.test", transport=self.fake, dry_run=dry_run, log=quiet)

    def run_seed(
        self,
        api: seed.Api | None = None,
        profile: str | None = "Claude Sonnet",
        allow: bool = False,
    ) -> seed.Stats:
        return seed.run(api or self.api(), self.skills_dir, self.prompt, profile, allow, log=quiet)

    def agent(self) -> JSON:
        (agent,) = self.fake.agents.values()
        return agent

    def test_login_stores_bearer_token(self) -> None:
        api = self.api()
        api.login("someone@example.test", "not-a-real-password")
        self.assertEqual(api.headers["Authorization"], "Bearer test-token")

    def test_first_run_creates_skill_agent_and_publishes(self) -> None:
        stats = self.run_seed()
        self.assertEqual(stats["skills_created"], 1)
        self.assertEqual(stats["agent"], "created")
        self.assertIn(("POST", "/skills"), self.fake.writes)
        self.assertIn(("POST", "/agents"), self.fake.writes)
        self.assertTrue(any(p.endswith("/publish") for _, p in self.fake.writes))
        spec = self.agent()["draft_spec"]
        self.assertEqual(spec["collection_ids"], ["kb-0", "kb-1"])
        self.assertEqual(spec["model_profile_id"], "mp-0")
        self.assertEqual(len(spec["skill_ids"]), 1)
        self.assertIsNotNone(self.agent()["current_version_id"])

    def test_second_run_writes_nothing(self) -> None:
        self.run_seed()
        self.fake.writes.clear()
        stats = self.run_seed()
        self.assertEqual(self.fake.writes, [])
        self.assertEqual(stats["agent"], "unchanged")
        self.assertEqual(stats["skills_unchanged"], 1)

    def test_changed_prompt_replaces_draft_and_republishes_only_agent(self) -> None:
        self.run_seed()
        self.fake.writes.clear()
        self.write_prompt("You are Betty, revised.")
        self.run_seed()
        methods = [m for m, _ in self.fake.writes]
        self.assertEqual(methods, ["PUT", "POST"])
        self.assertTrue(all(p.startswith("/agents/") for _, p in self.fake.writes))
        self.assertEqual(self.agent()["draft_spec"]["instructions"], "You are Betty, revised.")

    def test_changed_skill_patches_only_that_skill(self) -> None:
        self.run_seed()
        self.fake.writes.clear()
        write_skill(self.skills_dir, "alpha-skill", description="Does alpha, revised.")
        stats = self.run_seed()
        self.assertEqual(self.fake.writes, [("PATCH", "/skills/sk-1")])
        self.assertEqual(stats["skills_updated"], 1)

    def test_dry_run_makes_no_writes(self) -> None:
        stats = self.run_seed(api=self.api(dry_run=True))
        self.assertEqual(self.fake.writes, [])
        self.assertEqual(self.fake.agents, {})
        self.assertEqual(stats["skills_created"], 1)

    def test_placeholder_blocks_real_run(self) -> None:
        self.write_prompt(f"You are Betty.\n{seed.PLACEHOLDER}")
        with self.assertRaises(seed.SeedError):
            self.run_seed()
        self.assertEqual(self.fake.writes, [])

    def test_placeholder_allowed_with_flag(self) -> None:
        self.write_prompt(f"You are Betty.\n{seed.PLACEHOLDER}")
        self.run_seed(allow=True)
        self.assertEqual(
            self.agent()["draft_spec"]["instructions"].splitlines()[-1], seed.PLACEHOLDER
        )

    def test_placeholder_does_not_block_dry_run(self) -> None:
        self.write_prompt(f"You are Betty.\n{seed.PLACEHOLDER}")
        self.run_seed(api=self.api(dry_run=True))
        self.assertEqual(self.fake.writes, [])

    def test_missing_knowledge_base_refuses_real_run_before_any_write(self) -> None:
        self.fake = FakeBetty(kb_names=("SEA Workforce Intelligence",))
        with self.assertRaises(seed.SeedError):
            self.run_seed()
        self.assertEqual(self.fake.writes, [])

    def test_missing_knowledge_base_is_reported_on_dry_run(self) -> None:
        self.fake = FakeBetty(kb_names=("SEA Workforce Intelligence",))
        stats = self.run_seed(api=self.api(dry_run=True))
        self.assertEqual(stats["kb_missing"], ["Accenture Client Documents"])

    def test_unknown_profile_label_fails_before_any_write(self) -> None:
        with self.assertRaises(seed.SeedError):
            self.run_seed(profile="No Such Profile")
        self.assertEqual(self.fake.writes, [])

    def test_unset_profile_is_refused_before_any_write(self) -> None:
        with self.assertRaises(seed.SeedError):
            self.run_seed(profile=None)
        self.assertEqual(self.fake.writes, [])

    def test_main_requires_url(self) -> None:
        with self.assertRaises(SystemExit):
            seed.main(["--dry-run"], env={})

    def test_real_artifacts_seed_as_twelve_skills(self) -> None:
        self.skills_dir = SKILLS_DIR
        self.fake = FakeBetty()
        stats = seed.run(self.api(), SKILLS_DIR, PROMPT_PATH, "Claude Sonnet", True, log=quiet)
        self.assertEqual(stats["skills_total"], 12)
        self.assertEqual(stats["skills_created"], 12)


class ArtifactGuardTests(unittest.TestCase):
    """Grep-style guards: keep Betty-only keys and secrets out of the seed's artifacts."""

    def skill_files(self) -> list[str]:
        paths = []
        for entry in sorted(child.name for child in Path(SKILLS_DIR).iterdir()):
            path = Path(SKILLS_DIR) / entry / "SKILL.md"
            if path.is_file():
                paths.append(str(path))
        return paths

    def read(self, path: str) -> str:
        with Path(path).open(encoding="utf-8") as f:
            return f.read()

    def test_there_are_twelve_skills(self) -> None:
        self.assertEqual(len(self.skill_files()), 12)

    def test_skill_frontmatter_has_only_agenticos_keys(self) -> None:
        for path in self.skill_files():
            head = re.match(r"---\n(.*?)\n---\n", self.read(path), re.S)
            self.assertIsNotNone(head, path)
            keys = {line.split(":", 1)[0] for line in head.group(1).splitlines()}
            self.assertLessEqual(keys, {"name", "description", "category"}, path)

    def test_betty_only_keys_are_absent(self) -> None:
        forbidden = re.compile(r"answer_blocks|prefer_datasets|prefer_metrics")
        for path in [PROMPT_PATH, *self.skill_files()]:
            self.assertIsNone(forbidden.search(self.read(path)), path)

    def test_dropped_prompt_clauses_are_absent(self) -> None:
        # Clauses that describe Betty's answer card UI (blocks, Create video control, Sources section,
        # citation markers) or its web and data tools. The base video sentence is core text and stays.
        prompt = self.read(PROMPT_PATH).lower()
        for token in (
            "answer block",
            "create video",
            "web search",
            "sources section",
            "[1]",
            "[n]",
        ):
            self.assertNotIn(token, prompt)

    def test_prompt_names_no_betty_only_tool(self) -> None:
        # Denylist of tools that exist only in Betty (or were invented in an earlier draft). An allowlist
        # check against the real BettyOS tool list is still open: that list is not in this repo.
        prompt = self.read(PROMPT_PATH)
        forbidden = re.compile(
            r"listDatasets|queryDataset|queryMetric|createDeck|createMotionStory|saveDataset|"
            r"closeDataRequest|createKbCollection|search_documents|load_capability|read_skill_resource"
        )
        self.assertIsNone(forbidden.search(prompt))

    def test_prompt_has_no_admin_addendum_placeholder_or_orphan_header(self) -> None:
        # Production has no ask_betty_settings row, so prompt.md carries the base instructions only.
        prompt = self.read(PROMPT_PATH)
        self.assertNotIn(seed.PLACEHOLDER, prompt)
        for marker in (
            "Administrator guidance",
            "End of administrator guidance",
            "supplementary guidance",
        ):
            self.assertNotIn(marker, prompt)

    def test_prompt_names_no_tool_betty_os_lacks(self) -> None:
        banned = re.compile(
            r"listDatasets|queryDataset|queryMetric|createDeck|createMotionStory|"
            r"write_?tool|load_capability|read_skill_resource"
        )
        self.assertIsNone(banned.search(self.read(PROMPT_PATH)))

    def test_seed_imports_only_the_standard_library(self) -> None:
        with (HERE / "seed.py").open(encoding="utf-8") as f:
            tree = ast.parse(f.read())
        modules: set[str] = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                modules.update(alias.name.split(".")[0] for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
                modules.add(node.module.split(".")[0])
        self.assertLessEqual(modules, set(sys.stdlib_module_names))

    def test_no_secret_material_in_artifacts(self) -> None:
        secret = re.compile(
            r"sk-[A-Za-z0-9]{20,}|BEGIN [A-Z ]*PRIVATE KEY|password\s*=\s*[\"'][^\"']+[\"']"
        )
        for path in [PROMPT_PATH, str(HERE / "seed.py"), *self.skill_files()]:
            self.assertIsNone(secret.search(self.read(path)), path)


if __name__ == "__main__":
    unittest.main()
