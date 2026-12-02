#!/usr/bin/env bash
# Accident guards for an image release tag (images.yml, resolve job). Run from the repo root
# with the full history and tags fetched.
#
#   * The tag commit must be the current target-branch HEAD. A stale tag, a rerun of an old
#     tag, or a rollback tag on an older commit is refused.
#   * A stable X.Y.Z tag that will move `latest` must descend from the latest stable release
#     already in git. If that identity cannot be proven, the tag is refused (fail closed).
#
# These are accident guards. They do not stop a writer who can push tags, and they do not
# bind old tags, which run their own old workflow. See docs/branching.md and the release plan.
#
# Environment: GITHUB_REF (refs/tags/<tag>), GITHUB_SHA (the tag commit), TARGET_BRANCH.
set -euo pipefail

: "${GITHUB_REF:?GITHUB_REF is required}"
: "${GITHUB_SHA:?GITHUB_SHA is required}"
: "${TARGET_BRANCH:?TARGET_BRANCH is required}"

tag=${GITHUB_REF#refs/tags/}
case "$tag" in
  v*) ;;
  *) echo "::error::$GITHUB_REF is not a version tag" >&2; exit 1 ;;
esac

if ! head=$(git rev-parse --verify "origin/$TARGET_BRANCH^{commit}" 2>/dev/null); then
  echo "::error::origin/$TARGET_BRANCH is not available; cannot prove the tag is current" >&2
  exit 1
fi
sha=$(git rev-parse --verify "$GITHUB_SHA^{commit}")
if [ "$sha" != "$head" ]; then
  echo "::error::$tag points at $sha, but $TARGET_BRANCH HEAD is $head; only the current HEAD may be released" >&2
  exit 1
fi

version=${tag#v}
if [[ ! $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  # Not a stable version: `latest` is not moved, so there is nothing more to prove.
  echo "guard: $tag is current $TARGET_BRANCH HEAD; no latest to move"
  exit 0
fi

# Latest stable release already in git, excluding this tag. Fail closed if there is none.
prev=$(git tag -l 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | grep -vx "$tag" | sort -V | tail -1 || true)
if [ -z "$prev" ]; then
  echo "::error::no earlier stable release tag is in git, so the current latest cannot be proven; refusing to move latest" >&2
  exit 1
fi
prev_sha=$(git rev-parse --verify "$prev^{commit}")
if ! git merge-base --is-ancestor "$prev_sha" "$sha"; then
  echo "::error::$tag does not descend from the latest stable release $prev; refusing to move latest" >&2
  exit 1
fi
echo "guard: $tag is current $TARGET_BRANCH HEAD and descends from latest stable $prev"
