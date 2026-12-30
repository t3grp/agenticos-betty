# CI: what runs when { #ci-what-runs-when }

`ci.yml` starts only when a maintainer manually dispatches it. Its `only_job` input can run a partial set; `all` runs the full suite.

## Pull requests { #pull-requests }

Pull requests start `pr-ci.yml`: the backend and frontend lint/type-check jobs and the security scan from `ci.yml`, in parallel, calling the same Makefile targets. A superseded head's run is cancelled. It uses no secrets and a read-only token, so fork pull requests run with nothing of ours to reach.

Pull requests do not start `ci.yml`. The full suite - backend/frontend tests, e2e, docs build - still runs only when a maintainer dispatches it, and a green `pr-ci.yml` run is not merge, release or deploy evidence on its own.

## After a merge { #after-a-merge }

Merging does not start `ci.yml`. Dispatch the full suite when explicitly requested; this workflow does not make a green CI run an automatic merge gate.

## Pushes to betty { #pushes-to-betty }

Pushes to `betty` do not start `ci.yml`. A full or partial run starts only from `workflow_dispatch`.

## Release tags and deploys { #release-tags-and-deploys }

Release tags do not start `ci.yml`. Deployment workflows have their own triggers and checks.

## Other workflows { #other-workflows }

CodeQL runs on each push to `betty` and once a week. The load suite runs every night and on demand, never on a pull request. Desktop and mobile builds (`apps.yml`) run on a push to `main` that changes `desktop/`, `mobile/` or that workflow.

A manual run of `ci.yml` runs the full suite by default. Its `only_job` input (`all` unless chosen) runs one job and nothing else, with `changes` still running: `test`, `lint`, `lint-frontend`, `build-frontend`, `test-frontend`, `e2e-shards`, `security` or `docs`. Every other job is skipped, `checked-source` and `e2e` are skipped too, so a partial run never reports the aggregate green. A job that needs an artifact from a skipped job fails, not silently: `test-frontend` at its check that every frontend job succeeded, `e2e-shards` at the download of the production build from R2.

`frontend-shards` and `e2e` have no option and run only with `all`. A partial run is not merge, release or deploy evidence: 11 of the 13 jobs skip.
