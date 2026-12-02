#!/usr/bin/env bash
# Accident guards for an image release (images.yml). These refuse the accidents a release can
# see: a stale tag, a rerun of an old tag, a rollback tag, a head that moved during the build,
# and a `latest` that would move to a commit that does not descend from the one behind it now.
# They do not stop a writer who can push tags, and they do not bind old tags, which run their own
# old workflow. See the release plan and Security addenda 5 and 8.
#
# Modes (first argument):
#   resolve  Before anything is built or pinned. The tag commit must be the current
#            origin/$RELEASE_BRANCH HEAD. A stable X.Y.Z tag moves `latest`, so LATEST_REVISION
#            (the revision label of the image behind registry `latest`, read by
#            read_latest_revision.sh) must be a commit that is an ancestor of the tag commit.
#            Unknown or unreadable identity fails closed.
#   publish  Immediately before the first tag is written. CURRENT_HEAD (read from the remote just
#            now) must equal the tag commit. A head that moved during the build refuses the publish.
#
# Environment: GITHUB_REF (refs/tags/<tag>), GITHUB_SHA (the tag commit), RELEASE_BRANCH,
# and, per mode: LATEST_REVISION (resolve, stable tags) or CURRENT_HEAD (publish).
set -euo pipefail

mode=${1:-}
: "${GITHUB_REF:?GITHUB_REF is required}"
: "${GITHUB_SHA:?GITHUB_SHA is required}"
: "${RELEASE_BRANCH:?RELEASE_BRANCH is required}"

tag=${GITHUB_REF#refs/tags/}
case "$tag" in
  v*) ;;
  *) echo "::error::$GITHUB_REF is not a version tag" >&2; exit 1 ;;
esac
version=${tag#v}
stable=false
if [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then stable=true; fi

case "$mode" in
  resolve)
    if ! head=$(git rev-parse --verify "origin/$RELEASE_BRANCH^{commit}" 2>/dev/null); then
      echo "::error::origin/$RELEASE_BRANCH is not available; cannot prove the tag is current" >&2
      exit 1
    fi
    sha=$(git rev-parse --verify "$GITHUB_SHA^{commit}")
    if [ "$sha" != "$head" ]; then
      echo "::error::$tag points at $sha, but $RELEASE_BRANCH HEAD is $head; only the current HEAD may be released" >&2
      exit 1
    fi
    if [ "$stable" != true ]; then
      echo "guard: $tag is current $RELEASE_BRANCH HEAD; a non-stable tag never moves latest"
      exit 0
    fi
    if [ -z "${LATEST_REVISION:-}" ]; then
      echo "::error::the revision behind registry latest is unknown; refusing to move latest (fail closed)" >&2
      exit 1
    fi
    if ! latest_sha=$(git rev-parse --verify "$LATEST_REVISION^{commit}" 2>/dev/null); then
      echo "::error::registry latest names $LATEST_REVISION, which is not a commit in this repository (fail closed)" >&2
      exit 1
    fi
    if ! git merge-base --is-ancestor "$latest_sha" "$sha"; then
      echo "::error::$tag ($sha) does not descend from the commit behind registry latest ($latest_sha); refusing to move latest" >&2
      exit 1
    fi
    echo "guard: $tag is current $RELEASE_BRANCH HEAD and descends from the commit behind registry latest $latest_sha"
    ;;
  publish)
    if [ -z "${CURRENT_HEAD:-}" ]; then
      echo "::error::the current $RELEASE_BRANCH HEAD could not be read; refusing to publish (fail closed)" >&2
      exit 1
    fi
    if [ "$CURRENT_HEAD" != "$GITHUB_SHA" ]; then
      echo "::error::$RELEASE_BRANCH moved to $CURRENT_HEAD during the build; $tag is $GITHUB_SHA. Refusing to publish." >&2
      exit 1
    fi
    echo "guard: $RELEASE_BRANCH is still at $GITHUB_SHA"
    ;;
  *)
    echo "::error::usage: release_tag_guard.sh resolve|publish" >&2
    exit 2
    ;;
esac
