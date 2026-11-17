#!/usr/bin/env python3
"""Seed BettyOS with Ask Betty's agent: skills, the "Betty" agent, its prompt and knowledge bases.

Reads skills/<name>/SKILL.md and prompt.md next to this file. Idempotent: a skill is matched by name and
patched only when its description, content or category differ. The agent is matched by name; its draft is
replaced, and the agent republished, only when the spec this script sets differs from the stored draft.

Auth (env only): BETTYOS_URL plus BETTYOS_TOKEN, or BETTYOS_EMAIL + BETTYOS_PASSWORD.
BETTYOS_MODEL_PROFILE: label of the model profile the agent runs on; unset uses the organization default.

--dry-run makes no POST, PUT or PATCH; it still signs in and reads.
A real run refuses while prompt.md still holds the administrator addendum placeholder, unless
--allow-placeholder is given. A dry run only warns about it.
"""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any, TypedDict

HERE = Path(__file__).resolve().parent
AGENT_NAME = "Betty"
AGENT_DESCRIPTION = (
    "Answers workforce questions from the knowledge bases and skills Ask Betty used."
)
KB_NAMES = ("Accenture Client Documents", "SEA Workforce Intelligence")
CAPABILITIES: list[dict[str, Any]] = [
    {"id": "knowledge", "config": {}},
    {"id": "skills", "config": {}},
]
SPEC_KEYS = (
    "name",
    "description",
    "instructions",
    "model_profile_id",
    "capabilities",
    "collection_ids",
    "skill_ids",
)
SKILL_FIELDS = ("description", "content", "category")
PLACEHOLDER = "ADMIN_ADDENDUM_PLACEHOLDER"
PUBLISH_NOTE = "seeded from scripts/betty-agent-seed"
PAGE = 100
TIMEOUT = 60
# Cloudflare answers 403 to urllib's default "Python-urllib/x.y" agent, so every request names itself.
USER_AGENT = "bettyos-seed/1.0"
MAX_DESCRIPTION = 500
SKILL_NAME = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")

JSON = dict[str, Any]
Transport = Callable[[str, str, dict[str, str], bytes | None], tuple[int, bytes]]
Log = Callable[[str], None]


class SeedError(Exception):
    """A problem the operator has to fix. main() prints it and exits 1."""


class Stats(TypedDict):
    skills_total: int
    skills_created: int
    skills_updated: int
    skills_unchanged: int
    kb_missing: list[str]
    agent: str | None


def parse_skill(text: str) -> JSON:
    match = re.fullmatch(r"---\n(.*?)\n---\n\n?(.*)", text, re.S)
    if not match:
        raise SeedError("SKILL.md has no frontmatter")
    meta: dict[str, str] = {}
    for line in match.group(1).splitlines():
        key, sep, value = line.partition(":")
        if not sep:
            raise SeedError(f"bad frontmatter line: {line!r}")
        meta[key.strip()] = value.strip()
    skill: JSON = {
        "name": meta.get("name", ""),
        "description": meta.get("description", ""),
        "category": meta.get("category") or None,
        "content": match.group(2).rstrip("\n") + "\n",
    }
    if not SKILL_NAME.fullmatch(skill["name"]):
        raise SeedError(
            f"skill name {skill['name']!r} must be lowercase letters, digits and hyphens"
        )
    if not 0 < len(skill["description"]) <= MAX_DESCRIPTION:
        raise SeedError(
            f"skill {skill['name']!r} needs a description of 1 to {MAX_DESCRIPTION} characters"
        )
    return skill


def load_skills(skills_dir: str) -> list[JSON]:
    skills: list[JSON] = []
    root = Path(skills_dir)
    for entry in sorted(child.name for child in root.iterdir()):
        path = root / entry / "SKILL.md"
        if not path.is_file():
            continue
        with path.open(encoding="utf-8") as f:
            skill = parse_skill(f.read())
        if skill["name"] != entry:
            raise SeedError(f"directory {entry!r} holds skill {skill['name']!r}; they must match")
        skills.append(skill)
    if not skills:
        raise SeedError(f"no skills found under {skills_dir}")
    return skills


def load_prompt(path: str) -> str:
    with Path(path).open(encoding="utf-8") as f:
        return f.read().rstrip("\n")


def default_transport(
    method: str, url: str, headers: dict[str, str], data: bytes | None
) -> tuple[int, bytes]:
    req = urllib.request.Request(  # noqa: S310 - operator-set BETTYOS_URL / BETTYOS_API_URL, not user input
        url, data=data, headers={**headers, "User-Agent": USER_AGENT}, method=method
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:  # noqa: S310 - operator-set BETTYOS_URL / BETTYOS_API_URL, not user input
            return resp.status, resp.read()
    except urllib.error.HTTPError as err:
        raise SeedError(f"{method} {urllib.parse.urlsplit(url).path} answered {err.code}") from err


class Api:
    def __init__(
        self,
        base: str,
        transport: Transport = default_transport,
        dry_run: bool = False,
        log: Log = print,
    ) -> None:
        self.base = base.rstrip("/") + "/api/v1"
        self.transport = transport
        self.dry_run = dry_run
        self.log = log
        self.headers: dict[str, str] = {"Accept": "application/json"}

    def use_token(self, token: str) -> None:
        self.headers["Authorization"] = f"Bearer {token}"

    def login(self, email: str, password: str) -> None:
        body = urllib.parse.urlencode({"username": email, "password": password}).encode()
        headers = {"Content-Type": "application/x-www-form-urlencoded"}
        _, raw = self.transport("POST", f"{self.base}/auth/login", headers, body)
        self.use_token(json.loads(raw)["access_token"])

    def call(
        self,
        method: str,
        path: str,
        body: JSON | None = None,
        params: Mapping[str, Any] | None = None,
    ) -> Any:
        url = f"{self.base}{path}"
        if params:
            url += "?" + urllib.parse.urlencode(params, doseq=True)
        headers = dict(self.headers)
        data: bytes | None = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode()
        _, raw = self.transport(method, url, headers, data)
        return json.loads(raw) if raw else None

    def get(self, path: str, **params: Any) -> Any:
        return self.call("GET", path, params=params or None)

    def items(self, path: str, **params: Any) -> list[JSON]:
        found: list[JSON] = []
        skip = 0
        while True:
            page = self.get(path, skip=skip, limit=PAGE, **params)
            found.extend(page["items"])
            skip += PAGE
            if skip >= page["total"] or not page["items"]:
                return found

    def write(self, method: str, path: str, body: JSON | None = None) -> Any:
        if self.dry_run:
            self.log(f"[dry-run] {method} {path}")
            return None
        return self.call(method, path, body=body)


def sync_skills(api: Api, skills: Sequence[JSON], stats: Stats) -> list[str]:
    ids: list[str] = []
    for skill in skills:
        matches = [s for s in api.items("/skills", q=skill["name"]) if s["name"] == skill["name"]]
        if not matches:
            created = api.write("POST", "/skills", skill)
            stats["skills_created"] += 1
            if created:
                ids.append(created["id"])
            continue
        current = api.get(f"/skills/{matches[0]['id']}")
        ids.append(current["id"])
        wanted = {k: skill[k] for k in SKILL_FIELDS}
        if {k: current.get(k) for k in SKILL_FIELDS} == wanted:
            stats["skills_unchanged"] += 1
        else:
            api.write("PATCH", f"/skills/{current['id']}", wanted)
            stats["skills_updated"] += 1
    return ids


def find_kb_ids(api: Api, stats: Stats, log: Log) -> list[str]:
    by_name = {kb["name"]: kb["id"] for kb in api.items("/kb")}
    ids: list[str] = []
    for name in KB_NAMES:
        if name in by_name:
            ids.append(by_name[name])
        else:
            stats["kb_missing"].append(name)
            log(f"warning: knowledge base {name!r} not found; not attached")
    return ids


def find_profile_id(api: Api, label: str | None) -> str:
    if not label:
        raise SeedError(
            "BETTYOS_MODEL_PROFILE is required: the label of the model profile the agent runs on"
        )
    for profile in api.items("/providers/model-profiles"):
        if profile["label"] == label:
            return profile["id"]
    raise SeedError(f"no model profile labelled {label!r}")


def desired_spec(prompt: str, profile_id: str, kb_ids: list[str], skill_ids: list[str]) -> JSON:
    return {
        "name": AGENT_NAME,
        "description": AGENT_DESCRIPTION,
        "instructions": prompt,
        "model_profile_id": profile_id,
        "capabilities": CAPABILITIES,
        "collection_ids": kb_ids,
        "skill_ids": skill_ids,
    }


def normalise(spec: Mapping[str, Any]) -> JSON:
    # The server fills in approval, tool_overrides and similar on each binding, so compare capabilities by id only.
    out: JSON = {}
    for key in SPEC_KEYS:
        value = spec.get(key)
        if key == "capabilities":
            value = sorted(c["id"] for c in value or [])
        elif key.endswith("_ids") and isinstance(value, list):
            value = sorted(value)
        out[key] = value
    return out


def sync_agent(api: Api, spec: JSON, stats: Stats) -> None:
    existing = [a for a in api.items("/agents") if a["name"] == AGENT_NAME]
    if not existing:
        created = api.write("POST", "/agents", {"spec": spec})
        stats["agent"] = "created"
        if created:
            api.write("POST", f"/agents/{created['id']}/publish", {"note": PUBLISH_NOTE})
        return
    agent = api.get(f"/agents/{existing[0]['id']}")
    draft_changed = normalise(agent["draft_spec"]) != normalise(spec)
    if draft_changed:
        api.write("PUT", f"/agents/{agent['id']}/draft", {"spec": spec})
    if draft_changed or agent.get("current_version_id") is None:
        api.write("POST", f"/agents/{agent['id']}/publish", {"note": PUBLISH_NOTE})
        stats["agent"] = "published"
    else:
        stats["agent"] = "unchanged"


def run(
    api: Api,
    skills_dir: str,
    prompt_path: str,
    profile_label: str | None,
    allow_placeholder: bool,
    log: Log = print,
) -> Stats:
    prompt = load_prompt(prompt_path)
    if PLACEHOLDER in prompt:
        if not (api.dry_run or allow_placeholder):
            raise SeedError(
                "prompt.md still has the administrator addendum placeholder; fill it from production first"
            )
        log("warning: prompt.md still has the administrator addendum placeholder")
    skills = load_skills(skills_dir)
    stats: Stats = {
        "skills_total": len(skills),
        "skills_created": 0,
        "skills_updated": 0,
        "skills_unchanged": 0,
        "kb_missing": [],
        "agent": None,
    }
    profile_id = find_profile_id(api, profile_label)
    kb_ids = find_kb_ids(api, stats, log)
    if stats["kb_missing"] and not api.dry_run:
        raise SeedError(
            f"knowledge bases not found, so the agent would publish without them: {stats['kb_missing']}"
        )
    skill_ids = sync_skills(api, skills, stats)
    sync_agent(api, desired_spec(prompt, profile_id, kb_ids, skill_ids), stats)
    log(json.dumps(stats))
    return stats


def main(argv: Sequence[str] | None = None, env: Mapping[str, str] | None = None) -> int:
    env = os.environ if env is None else env
    parser = argparse.ArgumentParser(description="Seed BettyOS with Ask Betty's agent.")
    parser.add_argument("--dry-run", action="store_true", help="sign in and read, write nothing")
    parser.add_argument(
        "--allow-placeholder",
        action="store_true",
        help="write even while the administrator addendum placeholder is present",
    )
    parser.add_argument("--skills-dir", default=str(HERE / "skills"))
    parser.add_argument("--prompt", default=str(HERE / "prompt.md"))
    args = parser.parse_args(argv)
    base_url = env.get("BETTYOS_URL")
    if not base_url:
        sys.exit("BETTYOS_URL is required")
    api = Api(base_url, dry_run=args.dry_run)
    token = env.get("BETTYOS_TOKEN")
    email, password = env.get("BETTYOS_EMAIL"), env.get("BETTYOS_PASSWORD")
    if not token and not (email and password):
        sys.exit("Set BETTYOS_TOKEN, or BETTYOS_EMAIL and BETTYOS_PASSWORD")
    try:
        if token:
            api.use_token(token)
        else:
            api.login(email or "", password or "")
        run(
            api,
            args.skills_dir,
            args.prompt,
            env.get("BETTYOS_MODEL_PROFILE") or None,
            args.allow_placeholder,
        )
    except SeedError as err:
        print(f"error: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
