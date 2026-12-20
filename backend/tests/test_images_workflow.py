"""Properties of `images.yml` and of the compose files that pull what it publishes.

`test_ci_workflow.py` asks whether CI runs at all and is bounded when it does.
This file asks the same of the publish workflow, plus the one question neither
file can be run to answer: whether the image names the workflow pushes are the
names the compose files pull. A rename on either side is a `docker compose up`
that fails with `manifest unknown` on a fresh host - and on no developer's
laptop, where the override file builds the image locally under another name.

  - No `pull_request` trigger. The jobs hold `packages: write`, and a workflow
    with that permission that ran on a fork's pull request would let the fork
    publish under this organization's name.
  - Only a commit already on the target branch is published, whatever ref the run was
    started from - a `v*` tag pushed from a branch must not move `latest`.
  - One concurrency group per commit. A group per ref with
    `cancel-in-progress: false` is one running and one *pending* run, so a
    third merge cancels the second's publish and that commit has no `sha-`
    images for `scripts/deploy.sh` to pull (the rule `ci.yml` documents).
  - Every job bounds its own runtime, for the reason `test_ci_workflow.py` gives
    (#364): the default is six hours.
  - Every compose file that pulls an image pulls one of the two the workflow
    publishes, at the `AGENTICOS_VERSION` interpolation and nothing hard-coded.
"""

import os
import re
import shutil
import subprocess
from fnmatch import fnmatchcase
from pathlib import Path
from typing import Any

import pytest
import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "images.yml"

PUBLISHED = frozenset(
    {
        "ghcr.io/t3grp/agenticos-betty-backend",
        "ghcr.io/t3grp/agenticos-betty-frontend",
        "ghcr.io/t3grp/agenticos-betty-browser",
    }
)

# Every compose file that runs the application from a published image. The
# override file is deliberately absent: it builds from the tree and tags the
# result locally, which is the whole of what it is for.
PULLING_COMPOSE_FILES = (
    "docker-compose.yml",
    "docker-compose-dev.yml",
    "docker-compose-dev.frontend.yml",
    "docker-compose-prod.yml",
    "docker-compose-prod.frontend.yml",
)

_IMAGE_LINE = re.compile(
    r"^\s+image:\s*(?:\$\{AGENTICOS_IMAGE_PREFIX:-(ghcr\.io/t3grp/agenticos-betty)\}"
    r"|(ghcr\.io/t3grp/agenticos-betty))(-(?:backend|frontend|browser))(:\S+)?\s*$",
    re.MULTILINE,
)


def _pulled_images(text: str) -> list[tuple[str, str]]:
    """Published image and tag per compose `image:` line, prefix default resolved."""
    return [
        ((default or direct) + suffix, tag or "")
        for default, direct, suffix, tag in _IMAGE_LINE.findall(text)
    ]


@pytest.fixture(scope="module")
def workflow() -> dict[str, Any]:
    with WORKFLOW.open() as handle:
        loaded: dict[str, Any] = yaml.safe_load(handle)
    return loaded


@pytest.fixture(scope="module")
def triggers(workflow: dict[str, Any]) -> dict[str, Any]:
    """The `on:` block - keyed by `True`, because PyYAML reads a bare `on` as a boolean."""
    block: dict[str, Any] = workflow[True]
    return block


class TestOnlyThisRepositoryCanPublish:
    def test_no_pull_request_trigger(self, triggers: dict[str, Any]) -> None:
        assert "pull_request" not in triggers and "pull_request_target" not in triggers, (
            "images.yml runs on a pull request. Its jobs hold `packages: write`, so a fork's "
            "pull request would publish under ghcr.io/t3grp."
        )

    def test_only_release_tags_start_image_builds(self, triggers: dict[str, Any]) -> None:
        assert set(triggers) == {"push"}
        push = triggers["push"]
        assert set(push) == {"tags"}
        assert push["tags"] == ["v*"], (
            "a release is a `v*` tag, and that is what has to publish `<version>` and `latest`"
        )

    def test_the_workflow_itself_grants_read_only(self, workflow: dict[str, Any]) -> None:
        """`packages: write` belongs on the jobs that push, not on the workflow."""
        assert workflow["permissions"] == {"contents": "read"}
        writers = {
            name
            for name, job in workflow["jobs"].items()
            if job.get("permissions", {}).get("packages") == "write"
        }
        assert writers == {"copy", "publish"}

    def test_only_a_merged_commit_is_published(self, workflow: dict[str, Any]) -> None:
        """A `v*` tag can be pushed from any branch; the ruleset only forbids moving one.

        So the workflow, not the tag, is what keeps `latest` behind the pull-request
        boundary: `resolve` refuses a commit that is not an ancestor of the target branch, and
        every job that pushes runs after it and on the commit it resolved.
        """
        resolve = workflow["jobs"]["resolve"]
        script = "\n".join(step.get("run", "") for step in resolve["steps"])
        assert 'git merge-base --is-ancestor "$sha" "origin/$TARGET_BRANCH"' in script
        pin = next(step for step in resolve["steps"] if step.get("id") == "pin")
        assert pin["env"]["TARGET_BRANCH"] == "${{ github.event.repository.default_branch }}"
        for name in ("build", "publish"):
            needs = workflow["jobs"][name]["needs"]
            assert "resolve" in ([needs] if isinstance(needs, str) else needs), (
                f"{name} pushes without waiting for the commit to be checked"
            )
        checkout = next(
            step for step in workflow["jobs"]["build"]["steps"] if "checkout" in step["uses"]
        )
        assert checkout["with"]["ref"] == "${{ needs.resolve.outputs.sha }}"


class TestOnePublishPerCommit:
    def test_the_concurrency_group_is_the_commit_and_never_cancels(
        self, workflow: dict[str, Any]
    ) -> None:
        """A group per ref queues one pending run and cancels the one before it.

        Three merges in a row would leave the middle commit with no images, and
        `scripts/deploy.sh` waiting twenty minutes for a tag that will never
        exist. Keyed on the commit, runs neither queue nor cancel each other;
        the group still serialises a tag push and a re-run of one commit.
        """
        concurrency = workflow["concurrency"]
        assert "github.sha" in concurrency["group"]
        assert "github.ref" not in concurrency["group"]
        assert concurrency["cancel-in-progress"] is False

    def test_a_release_on_a_built_commit_retags_rather_than_rebuilds(
        self, workflow: dict[str, Any]
    ) -> None:
        """`build` is skipped when the commit's `sha-` manifest exists, and `publish` still runs."""
        assert workflow["jobs"]["build"]["if"] == "needs.resolve.outputs.build == 'true'"
        publish_if = workflow["jobs"]["publish"]["if"]
        copy_if = workflow["jobs"]["copy"]["if"]
        assert "needs.build.result == 'skipped'" in copy_if
        assert "needs.build.result == 'success'" in copy_if
        assert "cancelled()" in copy_if
        assert "needs.copy.result == 'success'" in publish_if
        assert "cancelled()" in publish_if


class TestEveryJobBoundsItsOwnRuntime:
    def test_every_job_declares_a_timeout(self, workflow: dict[str, Any]) -> None:
        missing = sorted(
            name for name, job in workflow["jobs"].items() if "timeout-minutes" not in job
        )
        assert not missing, f"{missing} inherit GitHub's default of 360 minutes - #364"

    def test_no_timeout_is_so_generous_it_bounds_nothing(self, workflow: dict[str, Any]) -> None:
        excessive = sorted(
            name
            for name, job in workflow["jobs"].items()
            if job["timeout-minutes"] > (125 if name == "build" else 30)
        )
        assert not excessive


class TestEveryPackagePageHasADescription:
    """GHCR shows a multi-architecture package's description from the manifest
    list's annotations; the per-architecture labels `metadata-action` writes
    never reach the page."""

    def test_every_published_image_has_one(self, workflow: dict[str, Any]) -> None:
        include = workflow["jobs"]["publish"]["strategy"]["matrix"]["include"]
        described = {entry["image"]: entry["description"] for entry in include}
        assert set(described) == {"backend", "frontend", "browser"}
        for image, description in described.items():
            assert "https://vstorm-co.github.io/agenticos/" in description, image
            assert len(description) <= 512, f"GHCR truncates {image}'s description at 512"

    def test_the_manifest_list_carries_it(self, workflow: dict[str, Any]) -> None:
        join = next(
            step
            for step in workflow["jobs"]["publish"]["steps"]
            if "imagetools create" in step.get("run", "")
        )
        assert join["env"]["DESCRIPTION"] == "${{ matrix.description }}"
        assert '"index:org.opencontainers.image.description=$DESCRIPTION"' in join["run"]


_ALLOWED_REFERENCE = re.compile(
    r"ghcr\.io/(?:t3grp/agenticos-betty(?:\}?-(?:backend|frontend|browser)|\}|-\{[a-z,]+\})?|vstorm-co/sandboxd)"
    r"(?:[:@]\S*)?"
)


def _is_allowed_image_reference(ref: str) -> bool:
    """True for a BettyOS package or the sandboxd image, matched whole rather than by prefix."""
    return _ALLOWED_REFERENCE.fullmatch(ref) is not None


class TestThePrefixIsBettyOnly:
    """#218: the parent project's public packages must never be a publish target."""

    def test_the_prefix_is_the_betty_package_not_the_parent_one(
        self, workflow: dict[str, Any]
    ) -> None:
        assert workflow["env"]["IMAGE_PREFIX"] == "ghcr.io/t3grp/agenticos-betty"

    @pytest.mark.parametrize(
        "name", (*PULLING_COMPOSE_FILES, "scripts/deploy.sh", ".github/workflows/images.yml")
    )
    def test_every_t3grp_image_reference_is_a_betty_package(self, name: str) -> None:
        # Catches variable-built names too (`ghcr.io/t3grp/$image`), which a literal
        # match on the parent package name would miss.
        text = (REPO_ROOT / name).read_text()
        refs = re.findall(r"ghcr\.io/(?:t3grp|vstorm-co)/[^\s\"'`:]*", text)
        bad = [ref for ref in refs if not _is_allowed_image_reference(ref)]
        assert not bad, f"{name} names a non-BettyOS package: {bad}"

    @pytest.mark.parametrize(
        "ref",
        [
            "ghcr.io/t3grp/agenticos-betty-backend",
            "ghcr.io/t3grp/agenticos-betty-frontend",
            "ghcr.io/t3grp/agenticos-betty-browser",
            "ghcr.io/vstorm-co/sandboxd",
            "ghcr.io/vstorm-co/sandboxd:0.2.39",
            "ghcr.io/vstorm-co/sandboxd@sha256:" + "a" * 64,
        ],
    )
    def test_the_allowed_references_are_allowed(self, ref: str) -> None:
        assert _is_allowed_image_reference(ref)

    @pytest.mark.parametrize(
        "ref",
        [
            "ghcr.io/vstorm-co/sandboxd-evil",
            "ghcr.io/vstorm-co/sandboxd-evil:1",
            "ghcr.io/vstorm-co/xsandboxd:1",
            "ghcr.io/vstorm-co/xsandboxd",
            "ghcr.io/vstorm-co/agenticos-backend",
            "ghcr.io/t3grp/agenticos-betty-evil",
            "ghcr.io/t3grp/agenticos-betty-backend-evil",
        ],
    )
    def test_look_alike_references_are_refused(self, ref: str) -> None:
        assert not _is_allowed_image_reference(ref)


class TestTheComposeFilesPullWhatTheWorkflowPublishes:
    def test_the_workflow_names_every_published_image(self, workflow: dict[str, Any]) -> None:
        prefix = workflow["env"]["IMAGE_PREFIX"]
        images = workflow["jobs"]["publish"]["strategy"]["matrix"]["image"]
        assert {f"{prefix}-{image}" for image in images} == PUBLISHED

    @pytest.mark.parametrize("name", PULLING_COMPOSE_FILES)
    def test_every_pulled_application_image_is_a_published_one(self, name: str) -> None:
        text = (REPO_ROOT / name).read_text()
        pulled = _pulled_images(text)
        assert pulled, f"{name} pulls no agenticos image at all"
        for image, tag in pulled:
            assert image in PUBLISHED, f"{name} pulls {image}, which images.yml does not publish"
            assert tag.startswith(":${AGENTICOS_VERSION:-"), (
                f"{name} pins {image}{tag}. The tag is `AGENTICOS_VERSION` with a default, so a host "
                "can pin a release in its env file and scripts/deploy.sh can pin the commit it deploys."
            )

    def test_the_base_file_pulls_both_halves_of_the_product(self) -> None:
        """`docker compose up` on the one file has to be the whole product, console included (#1545)."""
        text = (REPO_ROOT / "docker-compose.yml").read_text()
        assert {image for image, _ in _pulled_images(text)} == PUBLISHED

    def test_the_override_builds_rather_than_pulls(self) -> None:
        override = yaml.safe_load((REPO_ROOT / "docker-compose.override.yml").read_text())
        services = override["services"]
        assert "build" in services["app"] and "build" in services["frontend"]
        for name, service in services.items():
            registry = str(service.get("image", "")).partition("/")[0]
            assert registry != "ghcr.io", (
                f"the override pins {name} to a registry image; it exists to build from the tree"
            )


class TestTheReleaseCarriesAnInventory:
    """#1415: a client answering "what is in it" without building it.

    The document is generated from the *published manifest*, not from the source
    tree, so an inventory that silently starts describing a checkout would be a
    different claim under the same file name. And it is attached to the release
    only on a `v*` tag - on `main` there is no release to attach it to, and a
    run artifact is the honest place for `edge`'s inventory.
    """

    def test_every_published_image_gets_one(self, workflow: dict[str, Any]) -> None:
        assert set(workflow["jobs"]["sbom"]["strategy"]["matrix"]["image"]) == {
            "backend",
            "frontend",
            "browser",
        }

    def test_only_the_published_architecture_gets_one(self, workflow: dict[str, Any]) -> None:
        """The images are amd64 only, and syft fails when `--platform` names a
        variant the image does not have, so the matrix must not carry arm64."""
        job = workflow["jobs"]["sbom"]
        assert job["strategy"]["matrix"]["arch"] == ["amd64"]
        generate = next(step for step in job["steps"] if "syft scan" in step.get("run", ""))
        assert "--platform" in generate["run"]
        assert "${{ matrix.arch }}" in generate["run"]
        assert "arm64" not in str(job)

    def test_it_reads_the_published_image_rather_than_the_tree(
        self, workflow: dict[str, Any]
    ) -> None:
        generate = next(
            step for step in workflow["jobs"]["sbom"]["steps"] if "syft scan" in step.get("run", "")
        )
        assert "${{ env.IMAGE_PREFIX }}" in generate["env"]["REF"]
        assert "registry:" in generate["run"]
        assert "cyclonedx-json" in generate["run"]

    def test_it_runs_after_the_publish_it_describes(self, workflow: dict[str, Any]) -> None:
        assert "publish" in workflow["jobs"]["sbom"]["needs"]

    def test_the_release_upload_is_one_job_that_uploads_three_named_files(
        self, workflow: dict[str, Any]
    ) -> None:
        uploading = [
            name
            for name, job in workflow["jobs"].items()
            for step in job["steps"]
            if "gh release upload" in step.get("run", "")
        ]
        assert uploading == ["release-asset"]
        job = workflow["jobs"]["release-asset"]
        assert job["if"].count("startsWith(github.ref, 'refs/tags/v')") == 1
        assert job["permissions"] == {"contents": "write"}
        assert "id-token" not in job["permissions"]
        script = next(
            step["run"] for step in job["steps"] if "gh release upload" in step.get("run", "")
        )
        assert (
            "files=(sbom-api-amd64.cdx.json sbom-frontend-amd64.cdx.json sbom-browser-amd64.cdx.json)"
            in script
        )
        assert "docker" not in script

    def test_only_the_job_that_writes_a_release_holds_contents_write(
        self, workflow: dict[str, Any]
    ) -> None:
        assert workflow["permissions"] == {"contents": "read"}
        writing = {
            name
            for name, job in workflow["jobs"].items()
            if job.get("permissions", {}).get("contents") == "write"
        }
        assert writing == {"release-asset"}


def test_frontend_container_omits_tests_that_require_the_monorepo() -> None:
    frontend = REPO_ROOT / "frontend"
    patterns = [
        line.strip()
        for line in (frontend / ".dockerignore").read_text().splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]
    source = frontend / "src/components/desktop"
    for name in ("connection-permissions.test.ts", "local-computer.test.ts"):
        file = source / name
        assert "../../../../desktop/ui/" in file.read_text()
        relative = file.relative_to(frontend).as_posix()
        assert any(fnmatchcase(relative, pattern) for pattern in patterns), (
            f"{relative} imports files outside the frontend-only image context"
        )
    # Excluding tests must not exclude the production desktop bridge itself.
    assert not any(fnmatchcase("src/components/desktop/desktop-bridge.tsx", p) for p in patterns)


class TestRunnerBuildContract:
    def test_only_the_build_job_compiles_images(self, workflow: dict[str, Any]) -> None:
        jobs = workflow["jobs"]
        assert "matrix" not in jobs["build"].get("strategy", {})
        scripts = "\n".join(step.get("run", "") for job in jobs.values() for step in job["steps"])
        # Cloud Build log storage is not accessible to the builder identity, so
        # the build runs on the runner where its failing step is named.
        assert scripts.count("gcloud builds submit") == 0
        assert scripts.count("docker buildx build") == 1
        assert "docker build " not in scripts
        assert not any(
            "docker/build-push-action" in step.get("uses", "")
            for job in jobs.values()
            for step in job["steps"]
        )

    def test_wif_is_limited_to_build_and_copy(self, workflow: dict[str, Any]) -> None:
        jobs = workflow["jobs"]
        assert {
            name
            for name, job in jobs.items()
            if job.get("permissions", {}).get("id-token") == "write"
        } == {
            "build",
            "copy",
        }
        for name in ("build", "copy"):
            auth = next(
                step
                for step in jobs[name]["steps"]
                if "google-github-actions/auth@" in step.get("uses", "")
            )
            assert auth["with"]["workload_identity_provider"] == "${{ vars.GCP_WIF_PROVIDER }}"
            assert auth["with"]["service_account"] == "${{ vars.GCP_BUILD_SA }}"
            assert "credentials_json" not in auth["with"]

    def test_build_pushes_only_to_artifact_registry(self, workflow: dict[str, Any]) -> None:
        build = next(
            step
            for step in workflow["jobs"]["build"]["steps"]
            if "docker buildx build" in step.get("run", "")
        )
        assert build["env"]["AR_IMAGE_PREFIX"] == "${{ vars.AR_IMAGE_PREFIX }}"
        assert build["env"]["BUILD_IMAGES"] == "${{ needs.resolve.outputs.build_images }}"
        script = build["run"]
        for needle in (
            "gcloud auth print-access-token | docker login -u oauth2accesstoken",
            "docker buildx create --name release --driver docker-container --use",
            "--platform linux/amd64",
            '--tag "$AR_IMAGE_PREFIX/agenticos-$image:$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-amd64"',
            '--push "$context"',
        ):
            assert needle in script
        assert "ghcr.io" not in script

    def test_copy_preserves_every_manifest_and_records_only_success(
        self, workflow: dict[str, Any]
    ) -> None:
        job = workflow["jobs"]["copy"]
        assert "strategy" not in job
        assert job["runs-on"] == "ubuntu-latest"
        # Digests reach publish as a job output, not an Actions artifact (#184).
        assert job["outputs"]["digests"] == "${{ steps.copy.outputs.digests }}"
        step = next(step for step in job["steps"] if "skopeo copy" in step.get("run", ""))
        script = step["run"]
        assert "set -euo pipefail" in script
        assert 'skopeo copy --authfile "$authfile" --all --preserve-digests' in script
        assert '"docker://$source@sha256:$digest"' in script
        assert '"docker://$target:build-$tag"' in script
        assert script.index("skopeo copy") < script.index(
            'digests=$(jq -c --arg image "$image" --arg digest "$digest"'
        )
        assert 'echo "digests=$digests" >> "$GITHUB_OUTPUT"' in script
        assert step["env"]["GH_TOKEN"] == "${{ secrets.GITHUB_TOKEN }}"
        assert "copy" in workflow["jobs"]["publish"]["needs"]
        assert "for image in $images" in script
        # One tag per image: the amd64 build, with the same GHCR target name as before.
        assert 'tag="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-amd64"' in script
        assert "for arch" not in script
        assert "arm64" not in script
        assert "continue-on-error" not in step
        assert "retry" not in script
        # No custom registry token, key, or credential is introduced.
        text = WORKFLOW.read_text()
        assert set(re.findall(r"secrets\.([A-Z_]+)", text)) == {"GITHUB_TOKEN"}

    def test_publish_expects_exactly_one_digest_per_built_image(
        self, workflow: dict[str, Any]
    ) -> None:
        join = next(
            step
            for step in workflow["jobs"]["publish"]["steps"]
            if "imagetools create" in step.get("run", "")
        )
        script = join["run"]
        assert 'if [ "${#refs[@]}" -ne 1 ]; then' in script
        assert "expected 1 (amd64)" in script
        assert "-ne 2" not in script
        assert "arm64" not in script

    def test_no_job_mentions_arm64(self, workflow: dict[str, Any]) -> None:
        assert "arm64" not in str(workflow["jobs"])

    def test_cloud_build_targets_ar_and_amd64_only(self) -> None:
        config = yaml.safe_load((REPO_ROOT / "cloudbuild.yaml").read_text())
        assert len(config["steps"]) == 1, "the qemu/binfmt step existed only for arm64"
        assert all(step["name"] == "docker:28.5.2-cli" for step in config["steps"])
        assert config["options"]["logging"] == "NONE"
        assert int(config["timeout"].removesuffix("s")) < 125 * 60
        script = config["steps"][0]["args"][1]
        assert "arm64" not in str(config["steps"])
        assert "binfmt" not in str(config)
        assert "for arch" not in script
        assert script.count("docker buildx build") == 1
        assert "for image in $$IMAGES" in script
        assert "--platform linux/amd64" in script
        assert '--tag "$$AR_IMAGE_PREFIX/agenticos-$$image:$$BUILD_TAG-amd64"' in script
        assert '--push "$$context"' in script
        assert 'cache="$$AR_IMAGE_PREFIX/agenticos-$$image:buildcache"' in script
        assert '--cache-from "type=registry,ref=$$cache"' in script
        assert "ignore-error=true" in script
        assert "EXTRAS=--extra browser" in script
        assert "BROWSER_BASE=$$BROWSER_BASE" in script
        assert "BROWSER_REFRESH=$$BROWSER_KEY" in script
        assert "ghcr.io" not in str(config)
        assert "secret" not in config

    def test_the_layer_cache_never_becomes_a_release_tag(self) -> None:
        config = yaml.safe_load((REPO_ROOT / "cloudbuild.yaml").read_text())
        script = config["steps"][0]["args"][1]
        assert script.count(":buildcache") == 1
        assert script.count("--cache-to") == 1
        assert re.search(r"--cache-to \"[^\"]*ignore-error=true\"", script)
        assert ":buildcache-amd64" not in script
        workflow_text = WORKFLOW.read_text()
        assert workflow_text.count(":buildcache") == 1
        assert ":buildcache-amd64" not in workflow_text


class TestHostedRunnerAndPrivateConfigs:
    """Private Docker and gcloud config, and a release upload that fails closed
    on any gh error other than a confirmed missing release."""

    def test_every_job_runs_on_a_hosted_runner(self, workflow: dict[str, Any]) -> None:
        assert {job["runs-on"] for job in workflow["jobs"].values()} == {"ubuntu-latest"}

    def test_every_ghcr_sign_in_follows_a_private_docker_config(
        self, workflow: dict[str, Any]
    ) -> None:
        signing_jobs = [
            name
            for name, job in workflow["jobs"].items()
            if any("docker/login-action" in step.get("uses", "") for step in job["steps"])
        ]
        assert set(signing_jobs) == {"resolve", "publish", "scan", "sbom"}
        for name in signing_jobs:
            steps = workflow["jobs"][name]["steps"]
            login = next(
                i for i, step in enumerate(steps) if "docker/login-action" in step.get("uses", "")
            )
            assert any("DOCKER_CONFIG=" in step.get("run", "") for step in steps[:login]), name

    def test_build_points_gcloud_at_a_private_config_before_it_authenticates(
        self, workflow: dict[str, Any]
    ) -> None:
        steps = workflow["jobs"]["build"]["steps"]
        config = next(
            i for i, step in enumerate(steps) if "CLOUDSDK_CONFIG=" in step.get("run", "")
        )
        auth = next(
            i
            for i, step in enumerate(steps)
            if "google-github-actions/auth" in step.get("uses", "")
        )
        assert config < auth
        assert '$RUNNER_TEMP/gcloud"' in steps[config]["run"]

    def test_every_action_is_pinned_to_a_full_commit_sha(self, workflow: dict[str, Any]) -> None:
        for job in workflow["jobs"].values():
            for step in job["steps"]:
                uses = step.get("uses", "")
                if uses and not uses.startswith("./"):
                    assert re.fullmatch(r"[0-9a-f]{40}", uses.rsplit("@", 1)[1]), uses

    def test_the_skopeo_image_is_pinned_by_digest(self) -> None:
        text = WORKFLOW.read_text(encoding="utf-8")
        images = re.findall(r"quay\.io/skopeo/[^\s\"']+", text)
        assert images
        assert all(
            re.fullmatch(r"quay\.io/skopeo/stable(:v[0-9.]+)?@sha256:[0-9a-f]{64}", i)
            for i in images
        )

    def test_the_release_upload_waits_for_a_successful_sbom(self, workflow: dict[str, Any]) -> None:
        job = workflow["jobs"]["release-asset"]
        assert "sbom" in job["needs"]
        assert "needs.sbom.result == 'success'" in job["if"]

    def test_the_inventories_are_written_under_the_runner_temp_directory(
        self, workflow: dict[str, Any]
    ) -> None:
        sbom = workflow["jobs"]["sbom"]
        generate = next(
            step["run"] for step in sbom["steps"] if "cyclonedx-json=" in step.get("run", "")
        )
        assert 'cyclonedx-json=$RUNNER_TEMP/$NAME"' in generate
        upload = next(step for step in sbom["steps"] if "upload-artifact" in step.get("uses", ""))
        assert upload["with"]["path"] == "${{ runner.temp }}/${{ env.NAME }}"

    @pytest.mark.parametrize(
        ("view_code", "view_stderr", "uploads", "passes"),
        [
            (0, "", True, True),
            (1, "release not found", False, True),
            (1, "HTTP 401: Bad credentials", False, False),
            (1, "dial tcp: i/o timeout", False, False),
        ],
    )
    def test_only_a_confirmed_missing_release_is_a_clean_skip(
        self,
        tmp_path: Path,
        workflow: dict[str, Any],
        view_code: int,
        view_stderr: str,
        uploads: bool,
        passes: bool,
    ) -> None:
        job = workflow["jobs"]["release-asset"]
        script = next(
            step["run"] for step in job["steps"] if step.get("name") == "Attach them to the release"
        )
        bin_dir = tmp_path / "bin"
        bin_dir.mkdir()
        fake_gh = bin_dir / "gh"
        fake_gh.write_text(
            "#!/usr/bin/env bash\n"
            'if [ "$1" = release ] && [ "$2" = view ]; then printf \'%s\\n\' "$FAKE_VIEW_ERR" >&2; exit "$FAKE_VIEW_CODE"; fi\n'
            'if [ "$1" = release ] && [ "$2" = upload ]; then echo uploaded >> "$UPLOAD_LOG"; exit 0; fi\n'
            "exit 9\n",
            encoding="utf-8",
        )
        fake_gh.chmod(0o755)
        sbom_dir = tmp_path / "sbom"
        sbom_dir.mkdir()
        for name in (
            "sbom-api-amd64.cdx.json",
            "sbom-frontend-amd64.cdx.json",
            "sbom-browser-amd64.cdx.json",
        ):
            (sbom_dir / name).write_text("{}", encoding="utf-8")
        summary = tmp_path / "summary.md"
        upload_log = tmp_path / "upload.log"
        bash = shutil.which("bash") or "/bin/bash"
        result = subprocess.run(
            [bash, "-c", script],
            cwd=tmp_path,
            capture_output=True,
            text=True,
            env={
                "PATH": f"{bin_dir}{os.pathsep}{os.environ.get('PATH', '')}",
                "TAG": "v1.2.3",
                "GITHUB_REPOSITORY": "t3grp/agenticos-betty",
                "GITHUB_STEP_SUMMARY": str(summary),
                "GH_TOKEN": "not-a-token",
                "FAKE_VIEW_CODE": str(view_code),
                "FAKE_VIEW_ERR": view_stderr,
                "UPLOAD_LOG": str(upload_log),
            },
        )
        assert (result.returncode == 0) is passes, result.stderr
        assert upload_log.exists() is uploads
        written = summary.read_text(encoding="utf-8") if summary.exists() else ""
        assert ("No GitHub release" in written) is (passes and not uploads)
