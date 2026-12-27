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

import re
from collections import defaultdict
from pathlib import Path
from typing import Any

import pytest
import yaml

from tests.ci_gates import (
    ALL_CHECK,
    ALL_ONLY_JOBS,
    ONLY_JOB_OPTIONS,
    OPTION_FOR_JOB,
    _body,
    _split,
    _unwrap,
)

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
    """PRs to betty auto-run quick-check only; full suite is manual dispatch.

    Public repository: GitHub-hosted runners are free. Fork PRs get no
    auto-run, and every other job keeps its pull-request refusal.
    """

    def test_ci_triggers_are_pr_quick_check_and_manual(self, triggers: dict[str, Any]) -> None:
        assert set(triggers) == {"pull_request", "workflow_dispatch"}
        assert triggers["pull_request"]["branches"] == ["betty"]

    def test_the_quick_check_is_same_repo_pr_only(self, workflow: dict[str, Any]) -> None:
        condition = str(workflow["jobs"]["quick-check"]["if"])
        assert "github.event_name == 'pull_request'" in condition
        assert "github.event.pull_request.head.repo.full_name == github.repository" in condition
        assert workflow["jobs"]["quick-check"]["runs-on"] == "ubuntu-24.04"

    def test_every_other_job_refuses_a_pull_request(self, workflow: dict[str, Any]) -> None:
        """The quick check is the only job a pull request runs, and each other job says so in its `if`."""
        offenders = sorted(
            name
            for name, job in workflow["jobs"].items()
            if name != "quick-check"
            and "github.event_name != 'pull_request'" not in str(job.get("if", ""))
        )
        assert not offenders, f"these jobs can start on a pull request: {offenders}"

    def test_matrix_shards_fail_fast(self, workflow: dict[str, Any]) -> None:
        """A failed shard cancels its siblings instead of holding the queue (#572)."""
        matrices = {
            name: job["strategy"]
            for name, job in workflow["jobs"].items()
            if "matrix" in job.get("strategy", {})
        }
        assert set(matrices) == {"test-shard", "frontend-shards", "e2e-shards"}
        for name, strategy in matrices.items():
            assert strategy.get("fail-fast") is True, name

    def test_aggregators_refuse_failed_shards_before_installing(
        self, workflow: dict[str, Any]
    ) -> None:
        """A failed shard is refused before install time can mask it (#572).

        Refusal must also end the aggregator: a later step carrying
        `!cancelled()` would still install and run diagnostics after the
        refusal. Full-suite CI stays manual-only; this only orders the steps
        inside a dispatched run.
        """
        for job_name in ("test", "test-frontend"):
            steps = workflow["jobs"][job_name]["steps"]
            names = [step.get("name", "") for step in steps]
            refuse = min(i for i, name in enumerate(names) if name.startswith("Require every"))
            install = min(
                i
                for i, name in enumerate(names)
                if name.startswith(("Install", "Setup Bun", "Set up"))
            )
            assert refuse < install, f"{job_name} installs before refusing a failed shard"
            guarded = [
                step.get("name", "")
                for step in steps[refuse:]
                if "!cancelled()" in step.get("if", "")
            ]
            assert not guarded, f"{job_name} keeps running after refusal: {guarded}"
        e2e_steps = workflow["jobs"]["e2e"]["steps"]
        assert len(e2e_steps) == 1
        assert e2e_steps[0]["name"].startswith("Require every")

    def test_no_trigger_is_filtered_by_path(self, triggers: dict[str, Any]) -> None:
        """A manual run is a full run; a path filter would let it skip suites silently."""
        filtered = sorted(
            event
            for event, config in triggers.items()
            if {"paths", "paths-ignore"} & set(config or {})
        )
        assert not filtered, f"path filters appear on {filtered}"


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


# `workflow_dispatch` input `only_job` runs one job and nothing else (`changes` still runs).
# Each gate is `inputs.only_job == '<option>' || ((inputs.only_job || 'all') == 'all' && (<the
# original condition>))`; jobs without an option have only the second half. The originals are
# the conditions each job carried before the input existed: under `all` they decide, as before.
ORIGINAL_CONDITIONS = {
    "lint": "github.event_name != 'pull_request'",
    "test": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.backend != 'false'",
    "lint-frontend": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.frontend != 'false'",
    "frontend-shards": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.frontend != 'false' && needs.lint-frontend.result == 'success' && needs.build-frontend.result == 'success'",
    "build-frontend": "github.event_name != 'pull_request' && !cancelled() && (needs.changes.outputs.frontend != 'false' || needs.changes.outputs.e2e != 'false')",
    "test-frontend": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.frontend != 'false'",
    "e2e-shards": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.e2e != 'false' && needs.build-frontend.result == 'success' && (needs.lint-frontend.result == 'success' || needs.lint-frontend.result == 'skipped')",
    "e2e": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.e2e != 'false'",
    "security": "github.event_name != 'pull_request'",
    "docs": "!cancelled() && github.event_name != 'pull_request'",
    "test-shard": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.backend != 'false'",
    "parsing-eval": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.backend != 'false'",
    "checked-source": "github.event_name != 'pull_request' && !cancelled() && needs.test.result == 'success' && needs.test-frontend.result == 'success' && needs.e2e.result == 'success'",
    "smb-broker": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.smb_broker != 'false'",
    "smb-broker-samba": "github.event_name != 'pull_request' && !cancelled() && needs.changes.outputs.smb_broker != 'false'",
}


def _gate_value(
    expression: str,
    *,
    event: str,
    only_job: str | None,
    outputs: dict[str, dict[str, str]],
    needs: dict[str, str],
    cancelled: bool,
) -> bool:
    """Evaluate one `if:` as GitHub does, for the operators these conditions use.

    `!cancelled()` reads `cancelled` (a run that was cancelled skips it); `needs.X.result`
    reads `needs`, `needs.X.outputs.Y` reads `outputs`. Anything else raises, so a new
    form fails the tests instead of being misread.
    """
    py = re.sub(r"!\s*cancelled\(\)", "(not CANCELLED)", _body(expression))
    py = re.sub(r"needs\.([\w-]+)\.outputs\.([\w-]+)", r'O["\1"]["\2"]', py)
    py = re.sub(r"needs\.([\w-]+)\.result", r'R["\1"]', py)
    py = py.replace("inputs.only_job", "ONLY").replace("github.event_name", "EVENT")
    py = re.sub(r"!(?!=)", " not ", py)
    py = py.replace("&&", " and ").replace("||", " or ")
    if re.search(r"[A-Za-z_]+\(", re.sub(r"\bO\[|\bR\[", "", py)):
        raise AssertionError(f"unsupported function in condition: {expression}")
    return bool(
        eval(  # noqa: S307 - a fixed, test-authored expression over plain dicts
            py,
            {"__builtins__": {}},
            {
                # A need nobody reported succeeded; an output nobody set is empty.
                "R": defaultdict(lambda: "success", needs),
                "O": defaultdict(
                    lambda: defaultdict(str),
                    {job: defaultdict(str, values) for job, values in outputs.items()},
                ),
                "ONLY": only_job,
                "EVENT": event,
                "CANCELLED": cancelled,
            },
        )
    )


def _runs(
    expression: str,
    *,
    event: str,
    only_job: str | None,
    outputs: dict[str, dict[str, str]],
    needs: dict[str, str],
    cancelled: bool,
) -> bool:
    """Whether GitHub starts the job: an `if:` without a status check also needs every `needs` to succeed.

    A job whose condition reads `cancelled()`, `always()`, `success()` or `failure()` is
    evaluated whatever its needs did; that is why `!cancelled()` is on each gate.
    """
    body = _body(expression)
    status_checked = re.search(r"\b(cancelled|always|success|failure)\(\)", body) is not None
    # Without a status check, GitHub applies an implicit success(): a cancelled run skips the job,
    # and so does a need that did not succeed.
    if not status_checked and cancelled:
        return False
    if not status_checked and any(
        needs.get(name, "success") != "success" for name in re.findall(r"needs\.([\w-]+)\.", body)
    ):
        return False
    return _gate_value(
        expression,
        event=event,
        only_job=only_job,
        outputs=outputs,
        needs=needs,
        cancelled=cancelled,
    )


CHANGES_RUN = {
    "changes": {"backend": "true", "frontend": "true", "e2e": "true", "smb_broker": "true"}
}
CHANGES_SKIP = {
    "changes": {"backend": "false", "frontend": "false", "e2e": "false", "smb_broker": "false"}
}


class TestOnlyJobSelectsOneJob:
    """`only_job` gates every job; `all` (or no input) leaves each condition as it was."""

    def test_the_input_is_a_choice_of_the_named_jobs_defaulting_to_all(
        self, triggers: dict[str, Any]
    ) -> None:
        only_job = triggers["workflow_dispatch"]["inputs"]["only_job"]

        assert only_job["type"] == "choice"
        assert only_job["default"] == "all"
        assert only_job["options"] == ONLY_JOB_OPTIONS

    def test_the_run_is_named_and_grouped_by_the_partial_run(
        self, workflow: dict[str, Any]
    ) -> None:
        assert "inputs.only_job" in workflow["run-name"]
        assert "CI (only: {0})" in workflow["run-name"]
        assert "inputs.only_job" in workflow["concurrency"]["group"]

    def test_every_gate_is_the_original_behind_the_all_check(
        self, workflow: dict[str, Any]
    ) -> None:
        """Structure, not substring: the `if:` splits into exactly the parts it should."""
        gated = [name for name in workflow["jobs"] if name not in ("changes", "quick-check")]
        for name in gated:
            expression = _body(workflow["jobs"][name]["if"])
            if name in OPTION_FOR_JOB:
                parts = _split(expression, "||")
                assert len(parts) == 2, name
                assert _unwrap(parts[0]) == f"inputs.only_job == '{OPTION_FOR_JOB[name]}'", name
                expression = _unwrap(parts[1])
            parts = _split(expression, "&&")
            assert len(parts) == 2, name
            assert parts[0] == ALL_CHECK, name
            assert _unwrap(parts[1]) == ORIGINAL_CONDITIONS[name], name

    def test_the_quick_check_still_runs_only_on_same_repo_pr_under_all(
        self, workflow: dict[str, Any]
    ) -> None:
        condition = _body(workflow["jobs"]["quick-check"]["if"])
        assert _split(condition, "&&")[0] == ALL_CHECK
        assert "github.event.pull_request.head.repo.full_name == github.repository" in condition

    def test_changes_is_not_gated(self, workflow: dict[str, Any]) -> None:
        assert "only_job" not in str(workflow["jobs"]["changes"]["if"])

    @pytest.mark.parametrize("only_job", [None, "", "all"])
    @pytest.mark.parametrize("event", ["push", "workflow_dispatch"])
    def test_all_or_no_input_decides_each_job_as_before(
        self, workflow: dict[str, Any], event: str, only_job: str | None
    ) -> None:
        for outputs in (CHANGES_RUN, CHANGES_SKIP):
            for result in ("success", "skipped", "failure"):
                needs = dict.fromkeys(ORIGINAL_CONDITIONS, result)
                needs["changes"] = "success"
                for cancelled in (False, True):
                    for name, original in ORIGINAL_CONDITIONS.items():
                        before = _runs(
                            f"${{{{ {original} }}}}",
                            event=event,
                            only_job=only_job,
                            outputs=outputs,
                            needs=needs,
                            cancelled=cancelled,
                        )
                        after = _runs(
                            workflow["jobs"][name]["if"],
                            event=event,
                            only_job=only_job,
                            outputs=outputs,
                            needs=needs,
                            cancelled=cancelled,
                        )
                        assert after == before, (name, event, only_job, result, cancelled)

    @pytest.mark.parametrize("only_job", ONLY_JOB_OPTIONS[1:])
    def test_a_named_job_runs_and_no_other_does(
        self, workflow: dict[str, Any], only_job: str
    ) -> None:
        for result in ("success", "skipped", "failure"):
            needs = dict.fromkeys(ORIGINAL_CONDITIONS, result)
            ran = {
                name
                for name, job in workflow["jobs"].items()
                if name not in ("changes", "quick-check")
                and _runs(
                    job["if"],
                    event="workflow_dispatch",
                    only_job=only_job,
                    outputs=CHANGES_RUN,
                    needs=needs,
                    cancelled=False,
                )
            }

            expected = {name for name, option in OPTION_FOR_JOB.items() if option == only_job}
            assert ran == expected, (only_job, result)
            assert not (ran & set(ALL_ONLY_JOBS)), (only_job, result)

    def test_a_failed_changes_job_still_lets_each_gate_decide(
        self, workflow: dict[str, Any]
    ) -> None:
        """`changes` failing must not skip a gated job: `!cancelled()` keeps the gate evaluated."""
        needs = {"changes": "failure"}
        for name, job in workflow["jobs"].items():
            if name in ("changes", "quick-check"):
                continue
            assert _runs(
                job["if"],
                event="push",
                only_job=None,
                outputs={},
                needs=needs,
                cancelled=False,
            ), name

    def test_a_cancelled_run_skips_every_gate(self, workflow: dict[str, Any]) -> None:
        for name, job in workflow["jobs"].items():
            if name in ("changes", "quick-check"):
                continue
            assert not _runs(
                job["if"],
                event="push",
                only_job=None,
                outputs=CHANGES_RUN,
                needs={"changes": "success"},
                cancelled=True,
            ), name

    def test_a_gate_that_lost_its_cancelled_check_is_caught(self) -> None:
        """The check above fails for the mutant, so a gate that loses `!cancelled()` cannot pass."""
        mutant = ORIGINAL_CONDITIONS["test"].replace("!cancelled() && ", "")
        args: dict[str, Any] = {
            "event": "push",
            "only_job": None,
            "outputs": {},
            "needs": {"changes": "failure"},
            "cancelled": False,
        }
        assert _runs(f"${{{{ {ORIGINAL_CONDITIONS['test']} }}}}", **args)
        assert not _runs(f"${{{{ {mutant} }}}}", **args)

    def test_the_options_name_real_jobs(self, workflow: dict[str, Any]) -> None:
        assert set(OPTION_FOR_JOB.values()) == set(ONLY_JOB_OPTIONS) - {"all"}
        assert set(OPTION_FOR_JOB) <= set(workflow["jobs"])


class TestPostgresDiagnosticStep:
    """The read-only measurement behind the Postgres tmpfs cap is wired the way its comment says."""

    def _step(self, workflow: dict[str, Any]) -> dict[str, Any]:
        steps = [
            s
            for s in workflow["jobs"]["test"]["steps"]
            if s.get("name", "").startswith("Measure Postgres")
        ]
        assert len(steps) == 1
        return steps[0]

    def test_it_runs_always_and_never_fails_the_job(self, workflow: dict[str, Any]) -> None:
        step = self._step(workflow)
        assert step["if"] == "always()"
        assert step["continue-on-error"] is True

    def test_it_calls_the_make_target_with_this_jobs_port(self, workflow: dict[str, Any]) -> None:
        step = self._step(workflow)
        assert step["env"]["PG_PORT"] == "${{ job.services.postgres.ports['5432'] }}"
        assert step["run"].strip() == 'make ci-diagnostics PG_PORT="$PG_PORT"'


class TestCiDiagnosticsTargetNeverFails:
    """`make ci-diagnostics` prints measurements and must never fail the job it runs in."""

    @staticmethod
    def _recipe() -> list[str]:
        text = (REPO_ROOT / "Makefile").read_text(encoding="utf-8")
        start = text.index("\nci-diagnostics:\n") + len("\nci-diagnostics:\n")
        end = text.index("\n\n", start)
        return text[start:end].splitlines()

    def test_it_measures_host_memory_first_and_never_fails(self) -> None:
        recipe = self._recipe()
        assert recipe[0].startswith("\t-free -m || true")

    def test_every_docker_command_ends_in_or_true(self) -> None:
        docker_lines = [line for line in self._recipe() if "docker exec" in line]
        assert len(docker_lines) == 2
        assert all(line.rstrip(" \\;").endswith("|| true") for line in docker_lines)

    def test_it_skips_without_a_port_and_scopes_the_search_to_it(self) -> None:
        recipe = "\n".join(self._recipe())
        assert 'if [ -z "$(PG_PORT)" ]' in recipe
        assert '--filter "publish=$(PG_PORT)"' in recipe
        assert "docker ps" in recipe and "publish=" in recipe

    def test_it_reports_how_many_containers_matched(self) -> None:
        assert "postgres containers on port" in "\n".join(self._recipe())
