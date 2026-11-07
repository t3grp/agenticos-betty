# Betty downstream fork

## Purpose

Betty's private downstream of [t3grp/agenticos](https://github.com/t3grp/agenticos).
It holds Betty-specific adapters, config and rules, which the parent's
[integrations/README.md](integrations/README.md) says belong in a private repo.
It keeps Apache-2.0 attribution to Vstorm; see [LICENSE](LICENSE).

## Chain

`vstorm-co/agenticos` `main` → `t3grp/agenticos` `t3` → this repo `betty`.

The machine-readable record is [integrations/downstream.json](integrations/downstream.json).
Parent context: [T3_FORK.md](T3_FORK.md).

## Branches

| Branch | Purpose |
| --- | --- |
| `t3` | Clean mirror of `t3grp/agenticos` `t3`. Fast-forward only, no Betty commits. |
| `betty` | Default branch. Reviewed Betty integration. |
| `feat/<x>`, `fix/<x>` | One scoped change, PR to `betty`, squash-merged. |
| `sync/t3-<shortsha>` | Parent update, branched from `betty`, merging `t3`. Merge commit, no squash. |

Reusable, non-Betty fixes go upstream to `t3grp/agenticos` (base `t3`), never here.

## Local setup

```sh
git remote add upstream https://github.com/t3grp/agenticos.git 2>/dev/null || git remote set-url upstream https://github.com/t3grp/agenticos.git
git remote set-url --push upstream DISABLED
git config remote.pushDefault origin
gh repo set-default t3grp/agenticos-betty
```

## Receive updates

1. `git fetch upstream t3`
2. Fast-forward the mirror: `git push origin upstream/t3:refs/heads/t3`. Stop if it is not a fast-forward.
3. `git switch -c sync/t3-<sha> origin/betty`, then `git merge origin/t3`.
4. Update `integrations/downstream.json` with the new parent commit.
5. Open the PR explicitly: `gh pr create -R t3grp/agenticos-betty --base betty`.

## Boundary

No secrets, real Betty/Accenture data or production settings in git. Secrets live
in Key Vault and are injected at runtime. Fixtures are synthetic only.

## Workflows

The proposed Betty-only workflow is `.github/workflows/betty-pr.yml`; see
[BETTY_CI.md](BETTY_CI.md) for its validation and enablement procedure. Actions
remain disabled until the dedicated `gcp-eph` runner is ready and every inherited
upstream workflow is disabled or reviewed. The inherited publishing and deploy
workflows must not run as-is. Source files alone do not enable CI or branch protection.

The central updater uses one bot-owned `sync/t3-updates` branch. It preserves
upstream ancestry and changes the exact parent pin; conflicts, human edits and
incoming workflow changes stop automatic propagation. Sync PRs still use merge
commits. An existing hourly updater has already opened the email sync as PR #7. Consolidate
that writer with the central updater before enabling another automatic sync.

## Shipping a BettyOS backend image

We have no registry that both our build host can push to and the Betty host can pull
from, so our own images are shipped with `docker save | docker load` over SSM.
`scripts/bettyos-image.sh` does the build; the transport is the caller's.

```sh
scripts/bettyos-image.sh <sha-on-betty>                                        # build only
SHIP_CMD="betty-ssh 'gunzip | docker load'" scripts/bettyos-image.sh <sha-on-betty>   # build and ship
```

- The script clones the commit into a temp dir, builds `backend/Dockerfile` from the
  repo root (the Dockerfile copies `frontend/licenses` and `emails/`), and tags the
  image `bettyos-backend:<sha7>`. Build output goes to a log; on failure the last 30
  lines are printed.
- Without `SHIP_CMD` it stops after the build. With it, `docker save | gzip` is piped
  into `SHIP_CMD`. It holds no registry login and no secret.
- The repo is private, so a host without GitHub credentials cannot clone it. Clone it
  in devbox (which has them), then point the script at that clone:

  ```sh
  devbox git clone https://github.com/t3grp/agenticos-betty <dir>
  SRC_REPO=<dir> scripts/bettyos-image.sh <sha-on-betty>
  ```

  `SRC_REPO` defaults to the GitHub URL. The ancestor check fetches `betty` from the
  source, so a local clone does not need a remote-tracking `origin/betty`.
- On the Betty host, the compose services `agenticos-migrate`, `agenticos-api` and
  `agenticos-worker` point at `bettyos-backend:<sha7>` with `pull_policy: never`.
- Rollback: point all three services back at
  `ghcr.io/vstorm-co/agenticos-backend:1.52.0@sha256:4b4e01a2e7afb094e57ce86891d34571799d2a33654c6936374aa3446109b001`
  and remove `pull_policy: never` from them. That image is public. It is already in the
  Betty host's local store (checked 7 Nov 2026), and the host can pull it again if needed.
  Precheck: `betty-ssh 'docker image ls --digests ghcr.io/vstorm-co/agenticos-backend'`
  shows that digest.
