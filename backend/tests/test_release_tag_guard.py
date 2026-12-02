"""The release-tag accident guards in `scripts/release_tag_guard.sh`, run for real.

Each case builds a small git repository with an `origin/betty` ref and runs the script with the
environment `images.yml` gives it. These guard against accidents (a stale tag, a rerun of an old
tag, a rollback tag, a `latest` moved backwards). They do not stop a writer who can push tags.
"""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "release_tag_guard.sh"
GIT = shutil.which("git") or "/usr/bin/git"
BASH = shutil.which("bash") or "/bin/bash"

GIT_ENV = {
    "GIT_AUTHOR_NAME": "t",
    "GIT_AUTHOR_EMAIL": "t@example.invalid",
    "GIT_COMMITTER_NAME": "t",
    "GIT_COMMITTER_EMAIL": "t@example.invalid",
}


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


def run_guard(repo: Path, ref: str, sha: str, target: str = "betty") -> subprocess.CompletedProcess:
    env = {
        **os.environ,
        **GIT_ENV,
        "GITHUB_REF": ref,
        "GITHUB_SHA": sha,
        "TARGET_BRANCH": target,
    }
    return subprocess.run(
        [BASH, str(SCRIPT)],
        cwd=repo,
        capture_output=True,
        text=True,
        env=env,
    )


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    git(tmp_path, "init", "-q", "-b", "betty")
    return tmp_path


def test_a_tag_on_the_current_head_with_no_latest_to_move_passes(repo: Path) -> None:
    commit(repo, "first")
    head = commit(repo, "second")
    set_betty_head(repo)

    result = run_guard(repo, "refs/tags/v1.52.0-betty.11", head)

    assert result.returncode == 0, result.stderr


def test_a_stale_tag_on_an_older_commit_is_refused(repo: Path) -> None:
    old = commit(repo, "first")
    commit(repo, "second")
    set_betty_head(repo)

    result = run_guard(repo, "refs/tags/v1.52.0-betty.10", old)

    assert result.returncode != 0
    assert "only the current HEAD may be released" in result.stderr


def test_a_rollback_tag_on_an_ancestor_is_refused_even_for_a_stable_version(repo: Path) -> None:
    first = commit(repo, "first")
    commit(repo, "second")
    git(repo, "tag", "v1.0.0")
    set_betty_head(repo)

    result = run_guard(repo, "refs/tags/v1.0.0", first)

    assert result.returncode != 0
    assert "only the current HEAD may be released" in result.stderr


def test_a_rerun_of_the_current_head_tag_passes_again(repo: Path) -> None:
    commit(repo, "first")
    head = commit(repo, "second")
    set_betty_head(repo)

    first_run = run_guard(repo, "refs/tags/v1.52.0-betty.11", head)
    rerun = run_guard(repo, "refs/tags/v1.52.0-betty.11", head)

    assert first_run.returncode == 0
    assert rerun.returncode == 0


def test_a_stable_tag_descending_from_the_latest_stable_release_passes(repo: Path) -> None:
    base = commit(repo, "release one")
    git(repo, "tag", "v1.0.0", base)
    head = commit(repo, "release two")
    set_betty_head(repo)

    result = run_guard(repo, "refs/tags/v1.1.0", head)

    assert result.returncode == 0, result.stderr


def test_a_stable_tag_not_descending_from_the_latest_stable_release_is_refused(
    repo: Path,
) -> None:
    base = commit(repo, "base")
    git(repo, "checkout", "-q", "-b", "side", base)
    side = commit(repo, "side release")
    git(repo, "tag", "v2.0.0", side)
    git(repo, "checkout", "-q", "betty")
    head = commit(repo, "main line")
    set_betty_head(repo)

    result = run_guard(repo, "refs/tags/v1.9.0", head)

    assert result.returncode != 0
    assert "does not descend from the latest stable release v2.0.0" in result.stderr


def test_a_stable_tag_with_no_earlier_stable_release_fails_closed(repo: Path) -> None:
    commit(repo, "first")
    head = commit(repo, "second")
    set_betty_head(repo)

    result = run_guard(repo, "refs/tags/v1.0.0", head)

    assert result.returncode != 0
    assert "refusing to move latest" in result.stderr


def test_a_missing_target_branch_ref_fails_closed(repo: Path) -> None:
    head = commit(repo, "only")

    result = run_guard(repo, "refs/tags/v1.52.0-betty.11", head)

    assert result.returncode != 0
    assert "cannot prove the tag is current" in result.stderr


def test_a_ref_that_is_not_a_version_tag_is_refused(repo: Path) -> None:
    head = commit(repo, "only")
    set_betty_head(repo)

    result = run_guard(repo, "refs/heads/betty", head)

    assert result.returncode != 0
    assert "is not a version tag" in result.stderr
