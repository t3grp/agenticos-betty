"""Properties of `ci.yml` itself whose failure mode is a build that looks fine.

`test_ci_parity.py` next door asks whether `make check` runs what CI runs. This
file asks a different question about the same file: whether CI *runs at all*, and
whether it is bounded when it does.

  - `pull_request: branches: [main, master]` matches on the **base**, so a pull
    request stacked on a feature branch matched no trigger and executed nothing.
    The checks list was then empty rather than red - "no checks reported", which
    reads as *starting* rather than *absent* - and four pull requests merged that
    way in one day (#359).
  - `changes` was the only job declaring `timeout-minutes`, so every other job
    inherited GitHub's default of 360 minutes, and a stalled required check would
    have been held for six hours with nothing in this repository ending it sooner
    (#364). That bound was written against a stall nobody had seen yet; fourteen
    e2e runs then hit it in four days (#879).
  - Which is how the third property arrived. A job ended by its own bound reports
    `cancelled`, indistinguishable at a glance from a run somebody superseded - so
    a step reaching a third-party apt mirror on every run is a step that can put a
    green diff behind a conclusion that reads as somebody else's doing.

None is testable by running CI, which is the whole difficulty: a workflow that does
not trigger produces no evidence at all, and a bound is only exercised by the
incident it exists to shorten.
"""

from pathlib import Path
from typing import Any

import pytest
import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "ci.yml"

# The ceiling on any one job's `timeout-minutes`. Set against the slowest job this
# workflow runs - `test`, which runs the suite twice. The 18,711-test native-client
# branch reached only 72% of its first pass within 45 minutes on two workers;
# four workers and 90 minutes leave room for both passes without an unbounded job.
MAX_TIMEOUT_MINUTES = 90


@pytest.fixture(scope="module")
def workflow() -> dict[str, Any]:
    with WORKFLOW.open() as handle:
        loaded: dict[str, Any] = yaml.safe_load(handle)
    return loaded


@pytest.fixture(scope="module")
def triggers(workflow: dict[str, Any]) -> dict[str, Any]:
    """The `on:` block.

    Keyed by `True`, not by `"on"`. YAML 1.1 resolves a bare `on` to a boolean and
    PyYAML implements 1.1, so the obvious spelling of this lookup raises `KeyError`
    against a workflow that is perfectly valid to GitHub.
    """
    block: dict[str, Any] = workflow[True]
    return block


class TestPullRequestsRunOnlyTheQuickCheck:
    """A pull request gets one job, and only once someone labels it `quick-check`."""

    def test_a_pull_request_starts_only_when_it_is_labelled(self, triggers: dict[str, Any]) -> None:
        event = triggers["pull_request"]
        assert event["types"] == ["labeled"], (
            "a pull request must start CI on the `labeled` event alone: the quick check is "
            "requested by label, not run on every push"
        )
        filters = sorted(set(event) & {"branches", "branches-ignore", "paths", "paths-ignore"})
        assert not filters, f"the pull_request trigger filters on {filters}"

    def test_the_quick_check_is_gated_on_its_label(self, workflow: dict[str, Any]) -> None:
        condition = str(workflow["jobs"]["quick-check"]["if"])
        assert "github.event_name == 'pull_request'" in condition
        assert "contains(github.event.pull_request.labels.*.name, 'quick-check')" in condition

    def test_every_other_job_refuses_a_pull_request(self, workflow: dict[str, Any]) -> None:
        """The quick check is the only job a pull request runs, and each other job says so in its `if`."""
        offenders = sorted(
            name
            for name, job in workflow["jobs"].items()
            if name != "quick-check"
            and "github.event_name != 'pull_request'" not in str(job.get("if", ""))
        )
        assert not offenders, f"these jobs can start on a pull request: {offenders}"

    def test_only_documentation_pushes_may_be_filtered_by_path(
        self, triggers: dict[str, Any]
    ) -> None:
        """The push trigger skips documentation-only pushes, and nothing else is filtered by path.

        Pull requests start on their label alone, so a path filter there would be a second gate.
        """
        filtered = {
            event: config
            for event, config in triggers.items()
            if {"paths", "paths-ignore"} & set(config or {})
        }
        assert set(filtered) == {"push"}, (
            f"path filters appear on {sorted(filtered)}; only documentation-only pushes may be skipped."
        )
        push = filtered["push"]
        assert "paths" not in push, "Push CI must not be restricted to an allow-list of paths."
        assert set(push["paths-ignore"]) == {"docs/**", "mkdocs.yml", "*.md"}, (
            "The push exception must ignore only the documented documentation paths."
        )

    def test_the_full_suite_runs_on_each_push_to_betty(self, triggers: dict[str, Any]) -> None:
        assert triggers["push"]["branches"] == ["betty"], (
            "the full suite is what a merge to betty is judged by; pushes elsewhere run nothing"
        )


class TestEveryJobBoundsItsOwnRuntime:
    """Six hours of a hung job is a required check nothing in this repository ends."""

    def test_every_job_declares_a_timeout(self, workflow: dict[str, Any]) -> None:
        missing = sorted(
            name for name, job in workflow["jobs"].items() if "timeout-minutes" not in job
        )
        assert not missing, (
            f"{missing} declare no `timeout-minutes`, so each inherits GitHub's default of "
            "360 minutes - #364. Give the job a bound several times its observed worst case."
        )

    def test_no_timeout_is_so_generous_it_bounds_nothing(self, workflow: dict[str, Any]) -> None:
        excessive = sorted(
            name
            for name, job in workflow["jobs"].items()
            if job.get("timeout-minutes", 0) > MAX_TIMEOUT_MINUTES
        )
        assert not excessive, (
            f"{excessive} allow more than {MAX_TIMEOUT_MINUTES} minutes, which is several "
            "times the slowest job this workflow has ever run."
        )


class TestNoStepInstallsSystemPackages:
    """The one stall this workflow has actually had, and the shape of it.

    `playwright install --with-deps` runs `apt-get` against the runner's Azure
    mirror. When that mirror is unreachable apt falls back to the public archive
    and stalls with no bound of its own - fourteen `e2e` runs between 14 and 18
    August, every one in that step, every one ended at 25 minutes by the job's
    `timeout-minutes` and reported as `cancelled` (#879).

    It is worth a test rather than a comment because re-adding the flag is the
    obvious thing to do: it is what Playwright's own documentation recommends, it
    is what the step said for months, and on a runner whose mirror answers it
    costs seconds and looks harmless.
    """

    def test_no_step_shells_out_to_apt(self, workflow: dict[str, Any]) -> None:
        offenders = [
            f"{job_name}/{step.get('name', step['run'].splitlines()[0])}"
            for job_name, job in workflow["jobs"].items()
            for step in job.get("steps", [])
            if "run" in step and ("--with-deps" in step["run"] or "apt-get" in step["run"])
        ]
        assert not offenders, (
            f"{offenders} install system packages during the run. apt reaches a mirror this "
            "repository does not control and stalls unbounded when it is unavailable, which "
            "ends the job at its `timeout-minutes` and reports `cancelled` rather than a "
            "failure naming the step - #879. The runner image already carries every library "
            "Chromium links against."
        )


class TestTyDiagnosticsAreVisibleOnGitHub:
    """A `ty` diagnostic's default output is plain text on stdout, so a run
    carrying 61 of them looked identical to one with zero: green check, no
    annotation, nothing pointing a reader at the log - true whether or not the
    diagnostic failed the run.

    `ty` switches to GitHub's own `::warning file=…,line=…::` annotation syntax
    when `TY_OUTPUT_FORMAT=github` is set in its environment - the `lint` job sets
    it, so the exact same `make lint-backend` call surfaces every diagnostic as an
    inline annotation on the run and the diff. This is what stops that setting
    silently reverting; `test_coverage_gate.py::TestTypeGateMatchesCoverageGate`
    is the matching guard for `error-on-warning`, which now decides whether that
    same diagnostic also fails the run.
    """

    def test_the_lint_job_asks_ty_for_github_annotations(self, workflow: dict[str, Any]) -> None:
        env = workflow["jobs"]["lint"].get("env", {})
        assert env.get("TY_OUTPUT_FORMAT") == "github", (
            "the `lint` job no longer sets TY_OUTPUT_FORMAT=github, so a ty diagnostic "
            "goes back to being plain text on stdout - a green check with nothing on the "
            "run or the diff pointing anyone at it."
        )
