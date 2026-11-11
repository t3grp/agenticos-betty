# Betty pull request validation

The proposed `Betty PR checks` workflow validates PRs targeting `betty` on
`[self-hosted, Linux, X64, docker, gcp-eph]`. It checks out GitHub's synthetic
merge revision, installs Python 3.15 with uv 0.13.7 and Bun 1.3.5, and runs
`ci/platform-checks.sh` with a read-only checkout token.

The script installs frozen backend development/docs and frontend dependencies,
reads the PostgreSQL/pgvector and MinIO image references from `docker-compose.yml`,
starts its own disposable service containers, cycles the
migration chain, runs the repository's `make check` gates, and checks email
rendering and compiler freshness. It refuses an existing backend `.env` and
cleans only the resources it created. The Makefile availability checks honor
`CHECK_DB_HOST` so a containerized runner cannot silently skip schema validation.
Browser E2E and deployment acceptance are separate; `make check` excludes E2E.

## Enablement

Repository Actions remains disabled. Before enabling it, inventory and disable
all inherited upstream workflows unless specifically reviewed for this fork.
In particular, upstream image publishing, deployment, release, optional model
review and issue-event automation must not activate as a side effect. Keep
`.github/workflows/betty-pr.yml` as the only newly enabled workflow.

The dedicated ephemeral runner needs Git, make, Docker and Python 3.12 or newer
for system scripts. The pinned actions provision uv, managed Python and Bun.
It must have no production credentials and must be able to pull the repository's
reviewed pgvector and MinIO image pins. On a host runner the script publishes
services on random loopback ports. Inside Cloud Build, mount the Docker socket
and checkout, attach the toolchain container to `cloudbuild`, and set
`CI_DOCKER_NETWORK=cloudbuild`; the services are then reachable by container name.

Observe a successful connected run for the exact PR revision before setting
`Full repository checks` as a required, producer-bound check on `betty`.
Require the branch to be up to date and retain configured review rules. Merely
adding the YAML does not establish a passing check or configure protection.
The central updater may request native auto-merge only after its private policy
matches the actual enforced checks. Always use a merge commit for source sync
PRs so platform ancestry remains intact.

## Delivery

This workflow does not publish images, deploy a service, or send email. After a
sync merge, build backend and frontend releases from the same downstream commit
so the email templates and public Geist font assets are delivered together.
Record the source pin, validated downstream SHA and image digests separately
from any live rollout acceptance.

## Initial adoption

The separate email sync is PR #7, opened by the existing hourly updater. This CI
change does not duplicate that merge. It can validate the pre-compiler baseline;
compiler freshness is required whenever `emails/build.py` exists, and the email
renderer tests remain selected in either case. Once PR #7 includes the compiler,
its own inherited contract tests also require the compiler and font assets.

Before activating the central updater, consolidate or retire the existing hourly
writer. Keep one writer and one pending source update per integration branch.
