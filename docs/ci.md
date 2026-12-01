# CI: what runs when { #ci-what-runs-when }

Each CI run starts from one event, and the event decides what runs.

## Pull requests { #pull-requests }

A pull request runs one job, `quick-check`, and only while it carries the `quick-check` label. The job runs `make lint-backend`, `make lint-frontend` and the tests that pin the workflow files. Its output is pasted into the pull request, and the person who merges reads it first. The job starts on the label event only, so to run it again on a newer commit, remove the label and add it again.

## After a merge { #after-a-merge }

The full suite on `betty` must be green after each merge. If it is red, revert the merge or fix it before merging anything else.

## Pushes to betty { #pushes-to-betty }

Each push to `betty` runs the full suite. A newer push cancels the run it supersedes. A push that changes only documentation (`docs/`, `mkdocs.yml` or a top-level `*.md`) starts nothing.

## Release tags and deploys { #release-tags-and-deploys }

A `v*` tag runs the full suite. A deploy needs a green full suite on the commit it deploys: the deploy job reads the newest completed push run for that commit and stops unless that run passed.

## Other workflows { #other-workflows }

CodeQL runs on each push to `betty` and once a week. The load suite runs every night and on demand, never on a pull request. Desktop and mobile builds (`apps.yml`) run on a push to `main` that changes `desktop/`, `mobile/` or that workflow.

A manual run of `ci.yml` runs the full suite by default. Its `only_job` input (`all` unless chosen) runs one job and nothing else, with `changes` still running: `test`, `lint`, `lint-frontend`, `build-frontend`, `test-frontend`, `e2e-shards`, `security` or `docs`. Every other job is skipped, `checked-source` and `e2e` are skipped too, so a partial run never reports the aggregate green. A job that needs an artifact from a skipped job fails, not silently: `test-frontend` at its check that every frontend job succeeded, `e2e-shards` at the download of the production build from R2.

`frontend-shards` and `e2e` have no option and run only with `all`. A partial run is not merge, release or deploy evidence: 11 of the 13 jobs skip.
