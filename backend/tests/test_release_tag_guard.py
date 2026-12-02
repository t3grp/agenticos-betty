"""The release accident guards in `scripts/release_tag_guard.sh` and `scripts/read_latest_revision.sh`.

Each case builds a small git repository with an `origin/betty` ref and runs the script with the
environment `images.yml` gives it. These guard against accidents only: a stale tag, a rerun or
rollback of an old tag, a head that moved during the build, a `latest` that would move to a commit
that does not descend from the one behind it. They do not stop a writer who can push tags, and
they do not bind old tags (Security addenda 5 and 8).
"""

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
GUARD = ROOT / "scripts" / "release_tag_guard.sh"
READ_LATEST = ROOT / "scripts" / "read_latest_revision.sh"
WORKFLOW = ROOT / ".github" / "workflows" / "images.yml"
GIT = shutil.which("git") or "/usr/bin/git"
BASH = shutil.which("bash") or "/bin/bash"

GIT_ENV = {
    "GIT_AUTHOR_NAME": "t",
    "GIT_AUTHOR_EMAIL": "t@example.invalid",
    "GIT_COMMITTER_NAME": "t",
    "GIT_COMMITTER_EMAIL": "t@example.invalid",
}
NO_COMMIT = "0" * 40


def git(repo: Path, *args: str) -> str:
    result = subprocess.run(
        [GIT, *args],
        cwd=repo,
        check=True,
        capture_output=True,
        text=True,
        env={**os.environ, **GIT_ENV},
    )
    return result.stdout.strip()


def commit(repo: Path, message: str) -> str:
    git(repo, "commit", "--allow-empty", "-m", message)
    return git(repo, "rev-parse", "HEAD")


def set_betty_head(repo: Path) -> None:
    """Make origin/betty point at the current HEAD, as a checkout with full history does."""
    git(repo, "update-ref", "refs/remotes/origin/betty", "HEAD")


def run_guard(
    repo: Path,
    mode: str,
    ref: str,
    sha: str,
    *,
    latest: str | None = None,
    current_head: str | None = None,
) -> subprocess.CompletedProcess[str]:
    env = {
        **os.environ,
        **GIT_ENV,
        "GITHUB_REF": ref,
        "GITHUB_SHA": sha,
        "RELEASE_BRANCH": "betty",
    }
    env.pop("LATEST_REVISION", None)
    env.pop("CURRENT_HEAD", None)
    if latest is not None:
        env["LATEST_REVISION"] = latest
    if current_head is not None:
        env["CURRENT_HEAD"] = current_head
    return subprocess.run(
        [BASH, str(GUARD), mode], cwd=repo, capture_output=True, text=True, env=env
    )


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    git(tmp_path, "init", "-q", "-b", "betty")
    return tmp_path


# --- resolve: the tag must be the current release-branch HEAD -----------------------------------


def test_a_prerelease_tag_on_the_current_head_passes_without_any_latest(repo: Path) -> None:
    commit(repo, "first")
    head = commit(repo, "second")
    set_betty_head(repo)

    result = run_guard(repo, "resolve", "refs/tags/v1.52.0-betty.11", head)

    assert result.returncode == 0, result.stderr
    assert "never moves latest" in result.stdout


def test_a_stale_tag_on_an_older_commit_is_refused(repo: Path) -> None:
    old = commit(repo, "first")
    commit(repo, "second")
    set_betty_head(repo)

    result = run_guard(repo, "resolve", "refs/tags/v1.52.0-betty.10", old)

    assert result.returncode != 0
    assert "only the current HEAD may be released" in result.stderr


def test_a_rollback_of_a_stable_version_to_an_ancestor_is_refused(repo: Path) -> None:
    first = commit(repo, "first")
    commit(repo, "second")
    set_betty_head(repo)

    result = run_guard(repo, "resolve", "refs/tags/v1.0.0", first, latest=first)

    assert result.returncode != 0
    assert "only the current HEAD may be released" in result.stderr


def test_a_rerun_of_the_current_head_tag_passes_again(repo: Path) -> None:
    commit(repo, "first")
    head = commit(repo, "second")
    set_betty_head(repo)

    first_run = run_guard(repo, "resolve", "refs/tags/v1.52.0-betty.11", head)
    rerun = run_guard(repo, "resolve", "refs/tags/v1.52.0-betty.11", head)

    assert first_run.returncode == 0
    assert rerun.returncode == 0


def test_a_missing_release_branch_ref_fails_closed(repo: Path) -> None:
    head = commit(repo, "only")

    result = run_guard(repo, "resolve", "refs/tags/v1.52.0-betty.11", head)

    assert result.returncode != 0
    assert "cannot prove the tag is current" in result.stderr


def test_a_ref_that_is_not_a_version_tag_is_refused(repo: Path) -> None:
    head = commit(repo, "only")
    set_betty_head(repo)

    result = run_guard(repo, "resolve", "refs/heads/betty", head)

    assert result.returncode != 0
    assert "is not a version tag" in result.stderr


# --- resolve: a stable tag moves latest only to a descendant of the commit behind registry latest


def test_a_stable_tag_descending_from_the_registry_latest_revision_passes(repo: Path) -> None:
    base = commit(repo, "release one")
    head = commit(repo, "release two")
    set_betty_head(repo)

    result = run_guard(repo, "resolve", "refs/tags/v1.1.0", head, latest=base)

    assert result.returncode == 0, result.stderr
    assert "descends from the commit behind registry latest" in result.stdout


def test_a_stable_tag_is_refused_when_registry_latest_is_on_another_line(repo: Path) -> None:
    base = commit(repo, "base")
    git(repo, "checkout", "-q", "-b", "side", base)
    side = commit(repo, "side release, the registry latest")
    git(repo, "checkout", "-q", "betty")
    head = commit(repo, "main line")
    set_betty_head(repo)

    result = run_guard(repo, "resolve", "refs/tags/v1.9.0", head, latest=side)

    assert result.returncode != 0
    assert "does not descend from the commit behind registry latest" in result.stderr


def test_a_stable_tag_fails_closed_when_the_registry_latest_revision_is_unknown(repo: Path) -> None:
    commit(repo, "first")
    head = commit(repo, "second")
    set_betty_head(repo)

    result = run_guard(repo, "resolve", "refs/tags/v1.0.0", head, latest="")

    assert result.returncode != 0
    assert "revision behind registry latest is unknown" in result.stderr


def test_a_stable_tag_fails_closed_when_the_registry_names_a_commit_this_repo_lacks(
    repo: Path,
) -> None:
    commit(repo, "first")
    head = commit(repo, "second")
    set_betty_head(repo)

    result = run_guard(repo, "resolve", "refs/tags/v1.0.0", head, latest=NO_COMMIT)

    assert result.returncode != 0
    assert "is not a commit in this repository" in result.stderr


def test_a_prerelease_tag_never_moves_latest_even_with_a_bad_latest_revision(repo: Path) -> None:
    """A non-stable tag does not read latest at all, so a wrong or unknown latest cannot block it,
    and a right one cannot make it move latest."""
    commit(repo, "first")
    head = commit(repo, "second")
    set_betty_head(repo)

    for latest in (None, "", NO_COMMIT):
        result = run_guard(repo, "resolve", "refs/tags/v1.52.0-betty.11", head, latest=latest)
        assert result.returncode == 0, (latest, result.stderr)


@pytest.mark.parametrize("tag", ["v1.52.0-betty.11", "v1.52.0-betty.10", "v2.0.0-rc.1", "v1.2"])
def test_only_a_bare_stable_version_is_read_as_one_that_moves_latest(tag: str) -> None:
    """The stable regex is read from images.yml itself, so the rule is the one CI runs."""
    workflow = WORKFLOW.read_text(encoding="utf-8")
    stable = re.search(r'if \[\[ \$version =~ (.+?) \]\]; then tags="\$tags latest"', workflow)
    assert stable is not None, "images.yml no longer computes latest from the version"
    pattern = stable.group(1)
    assert pattern == r"^[0-9]+\.[0-9]+\.[0-9]+$"
    assert re.match(pattern, tag.removeprefix("v")) is None


# --- publish: a head that moved during the build refuses the publish ---------------------------


def test_publish_passes_while_the_branch_is_still_at_the_tag_commit(repo: Path) -> None:
    commit(repo, "first")
    head = commit(repo, "second")

    result = run_guard(repo, "publish", "refs/tags/v1.52.0-betty.11", head, current_head=head)

    assert result.returncode == 0, result.stderr


def test_publish_refuses_when_the_branch_moved_during_the_build(repo: Path) -> None:
    old = commit(repo, "first")
    moved = commit(repo, "second, pushed during the build")

    result = run_guard(repo, "publish", "refs/tags/v1.52.0-betty.11", old, current_head=moved)

    assert result.returncode != 0
    assert "moved to" in result.stderr and "during the build" in result.stderr


def test_publish_fails_closed_when_the_current_head_cannot_be_read(repo: Path) -> None:
    head = commit(repo, "only")

    result = run_guard(repo, "publish", "refs/tags/v1.52.0-betty.11", head, current_head="")

    assert result.returncode != 0
    assert "could not be read" in result.stderr


def test_an_unknown_mode_is_a_usage_error(repo: Path) -> None:
    head = commit(repo, "only")

    result = run_guard(repo, "publsh", "refs/tags/v1.52.0-betty.11", head)

    assert result.returncode == 2


# --- read_latest_revision.sh: unknown identity reads as nothing, never as a commit -------------


def test_reading_registry_latest_without_a_login_prints_nothing_and_fails(tmp_path: Path) -> None:
    empty_home = tmp_path / "home"
    empty_home.mkdir()
    runner_temp = tmp_path / "runner"
    runner_temp.mkdir()
    env = {
        **os.environ,
        "HOME": str(empty_home),
        "DOCKER_CONFIG": str(empty_home / "none"),
        "IMAGE_PREFIX": "ghcr.io/t3grp/agenticos-betty",
        "RUNNER_TEMP": str(runner_temp),
    }
    result = subprocess.run([BASH, str(READ_LATEST)], capture_output=True, text=True, env=env)

    assert result.returncode != 0
    assert result.stdout == ""
    assert "no GHCR login config" in result.stderr
