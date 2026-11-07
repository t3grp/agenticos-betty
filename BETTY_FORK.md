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

Actions stay disabled until a reviewed CI setup exists on `gcp-eph` self-hosted
runners (labels `[self-hosted, Linux, X64, docker, gcp-eph]`). Inherited upstream
workflows publish to Vstorm namespaces and must not run as-is.
