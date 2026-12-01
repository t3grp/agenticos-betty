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

Upstream workflows that publish to Vstorm namespaces are kept under
`.github/workflows-disabled/` and must not run as-is.

`.github/workflows/images.yml` is the BettyOS publisher. It runs only on a `v*` tag
and publishes `ghcr.io/t3grp/agenticos-betty-{backend,frontend,browser}` (#218). Its
`IMAGE_PREFIX` must stay on the BettyOS packages, never the public parent project's
`ghcr.io/t3grp/agenticos-*`, which this repository cannot write to. A test enforces
that. Two steps happen outside the repo:

- After the first push of a release, set each new `agenticos-betty-*` package to
  private on GitHub. Check it; do not rely on the default.
- The Betty host (`betty-prd-vm`) pulls these private images, so Coolify needs a GHCR
  registry credential for them. The repo defines no compose or env variable for it.
  Secrets come from Azure Ops / Key Vault and are not written here.

The prefix is set in three places that must agree: `IMAGE_PREFIX` in
`.github/workflows/images.yml`, `RELEASE_IMAGE_PREFIX` in `scripts/deploy.sh`, and the
image names in the five pulling compose files. The workflow test checks them.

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

## Shipping a BettyOS frontend image

BettyOS runs our backend image, but its frontend is still the stock
`ghcr.io/vstorm-co/agenticos-frontend:1.52.0`, so no change in `frontend/` reaches
bettyos.t3.group until a frontend image of our own is shipped the same way.
`scripts/bettyos-frontend-image.sh` does that, mirroring the backend script.

```sh
scripts/bettyos-frontend-image.sh <sha-on-betty>                                         # build only
SHIP_CMD="betty-ssh 'gunzip | docker load'" scripts/bettyos-frontend-image.sh <sha-on-betty>   # build and ship
```

- The script clones the commit, builds `frontend/Dockerfile` with `frontend/` as the
  context (the same Dockerfile and context upstream uses for its ghcr image, with no
  build args), and tags the image `bettyos-frontend:<sha7>`.
- The public URLs are runtime environment, read on each request (`src/lib/public-config.ts`),
  so the image is not built for one host. On the Betty host's frontend service set
  `PUBLIC_API_URL=https://bettyos-api.t3.group` and `PUBLIC_WS_URL=wss://bettyos-api.t3.group`.
  Without them the image falls back to `localhost:8000`. Do not bake them in at build time.
- Rollback: point the frontend service back at
  `ghcr.io/vstorm-co/agenticos-frontend:1.52.0` and remove `pull_policy: never`. The
  upstream image is public.
- Same `SRC_REPO` rule as the backend: from a host without GitHub credentials, clone
  in devbox and pass `SRC_REPO=<dir>`.
