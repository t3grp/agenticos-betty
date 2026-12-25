"""Exercise the active resolver. The upstream packaging tests use workflows-disabled."""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = yaml.safe_load((ROOT / ".github/workflows/app-release.yml").read_text())
JOBS = WORKFLOW["jobs"]
STEP = next(step for step in JOBS["resolve"]["steps"] if step.get("id") == "release")
BETTY = "v1.131.0-betty.3"


def git(folder: Path, *args: str) -> str:
    executable = shutil.which("git")
    assert executable
    return subprocess.check_output([executable, *args], cwd=folder, text=True).strip()


@pytest.fixture
def checkout(tmp_path: Path) -> Path:
    git(tmp_path, "init", "-q", "-b", "fixture")
    git(tmp_path, "config", "user.name", "Fixture")
    git(tmp_path, "config", "user.email", "fixture@example.test")
    git(tmp_path, "config", "commit.gpgsign", "false")
    git(tmp_path, "config", "tag.gpgsign", "false")
    for branch, tag in (("main", "v1.131.0"), ("betty", BETTY)):
        git(tmp_path, "commit", "-qm", branch, "--allow-empty")
        git(tmp_path, "tag", tag)
        git(tmp_path, "update-ref", f"refs/remotes/origin/{branch}", "HEAD")
    # Test a release behind the branch tip, as on 24 December.
    git(tmp_path, "commit", "-qm", "later", "--allow-empty")
    git(tmp_path, "update-ref", "refs/remotes/origin/betty", "HEAD")
    gh = tmp_path / "gh"
    gh.write_text(
        "#!/bin/sh\nset -eu\n"
        'test "$*" = "api repos/$GITHUB_REPOSITORY/releases/tags/$TAG"\n'
        'cat "$RUNNER_TEMP/fixture.json"\n'
    )
    gh.chmod(0o700)
    return tmp_path


def resolve(
    folder: Path,
    tag: str = BETTY,
    *,
    event: str = "release",
    event_sha: str | None = None,
    repository: str = "t3grp/agenticos-betty",
    **overrides: object,
) -> subprocess.CompletedProcess[str]:
    sha = git(folder, "rev-parse", "v1.131.0" if tag == "v1.131.0" else BETTY)
    release = {
        "tag_name": tag,
        "target_commitish": sha,
        "id": 495495046,
        "draft": False,
        "prerelease": False,
        "published_at": "2026-12-24T01:54:07Z",
        **overrides,
    }
    (folder / "fixture.json").write_text(json.dumps(release))
    bash = shutil.which("bash")
    assert bash
    return subprocess.run(
        [bash, "-c", STEP["run"]],
        cwd=folder,
        env={
            "PATH": f"{folder}{os.pathsep}{os.environ['PATH']}",
            "TAG": tag,
            "GITHUB_EVENT_NAME": event,
            "GITHUB_SHA": (event_sha or sha)
            if event == "release"
            else git(folder, "rev-parse", "HEAD"),
            "EVENT_ID": "495495046" if event == "release" else "",
            "GITHUB_REPOSITORY": repository,
            "RUNNER_TEMP": str(folder),
            "GITHUB_OUTPUT": str(folder / "output"),
        },
        text=True,
        capture_output=True,
    )


@pytest.mark.parametrize("event", ["release", "workflow_dispatch"])
def test_betty_resolves_exact_release_without_native_publication(
    checkout: Path, event: str
) -> None:
    result = resolve(checkout, event=event)
    assert result.returncode == 0, result.stderr
    assert "native" in result.stdout
    assert set((checkout / "output").read_text().splitlines()) == {
        f"tag={BETTY}",
        f"commit={git(checkout, 'rev-parse', BETTY)}",
        "id=495495046",
        "native=false",
    }


def test_plain_platform_tag_on_main_keeps_native_path(checkout: Path) -> None:
    result = resolve(checkout, "v1.131.0", repository="vstorm-co/agenticos")
    assert result.returncode == 0, result.stderr
    assert "native=true" in (checkout / "output").read_text().splitlines()


def test_betty_suffix_is_local_to_this_fork(checkout: Path) -> None:
    assert resolve(checkout, repository="vstorm-co/agenticos").returncode != 0
    assert not (checkout / "output").exists()


def test_release_event_must_still_match_the_tag(checkout: Path) -> None:
    assert resolve(checkout, event_sha=git(checkout, "rev-parse", "HEAD")).returncode != 0
    assert not (checkout / "output").exists()


def test_same_named_branch_cannot_replace_missing_tag(checkout: Path) -> None:
    git(checkout, "branch", BETTY, f"refs/tags/{BETTY}")
    git(checkout, "tag", "-d", BETTY)
    assert resolve(checkout).returncode != 0
    assert not (checkout / "output").exists()


@pytest.mark.parametrize(
    "tag",
    [
        "v2.0.0-betty.3",
        "v1.2.3-beta.1",
        "v1.2.3-betty",
        "v1.2.3-betty.0",
        "v1.2.3-betty.03",
        "v1.2.3-betty.1+extra",
        "v1.2.3-betty.1/other",
    ],
)
def test_rejects_other_tags_even_when_merged(checkout: Path, tag: str) -> None:
    git(checkout, "tag", tag, BETTY)
    assert resolve(checkout, tag).returncode != 0
    assert not (checkout / "output").exists()


@pytest.mark.parametrize(
    "metadata",
    [
        {"draft": True},
        {"prerelease": True},
        {"published_at": None},
        {"tag_name": "v1.131.0-betty.2"},
        {"id": None},
        {"id": 123},
        {"target_commitish": "0" * 40},
    ],
)
def test_release_metadata_must_match(checkout: Path, metadata: dict[str, object]) -> None:
    assert resolve(checkout, **metadata).returncode != 0
    assert not (checkout / "output").exists()


def test_main_cannot_authorize_off_branch_betty_tag(checkout: Path) -> None:
    git(checkout, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(checkout, "update-ref", "refs/remotes/origin/betty", "v1.131.0")
    assert resolve(checkout).returncode != 0
    assert not (checkout / "output").exists()


def test_native_jobs_require_explicit_opt_in_from_resolver() -> None:
    assert JOBS["resolve"]["outputs"]["native"] == "${{ steps.release.outputs.native }}"
    for name in ("desktop", "android", "ios", "updater", "homebrew"):
        assert "resolve" in JOBS[name]["needs"]
        assert JOBS[name]["if"].startswith("needs.resolve.outputs.native == 'true'")
    for name in ("android", "ios"):
        assert "&& vars.AGENTICOS_MOBILE_RELEASES_ENABLED == 'true'" in JOBS[name]["if"]
    assert "&& vars.AGENTICOS_TESTFLIGHT_ENABLED == 'true'" in JOBS["ios"]["if"]
