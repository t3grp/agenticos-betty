#!/usr/bin/env bash
# Build the BettyOS frontend image from one commit on `betty`, and ship it if SHIP_CMD is set.
#
#   scripts/bettyos-frontend-image.sh <sha-on-betty>                         # build only
#   SHIP_CMD="betty-ssh 'gunzip | docker load'" scripts/bettyos-frontend-image.sh <sha>
#   SRC_REPO=/path/to/local/clone scripts/bettyos-frontend-image.sh <sha>    # no GitHub login needed
# With a local SRC_REPO, the betty ancestor check trusts that clone's betty, so it must be a fresh clone.
#
# The build runs in a fresh clone of that commit, from frontend/ as the context, the way
# upstream's ghcr.io/vstorm-co/agenticos-frontend is built (frontend/Dockerfile, no build
# args). The public URLs are runtime environment, read on each request, so the image holds
# no deployment's address. Build output goes to $TMP.build.log; on failure only its last 30
# lines are printed. The script holds no registry login and no secret: the transport in
# SHIP_CMD belongs to the caller. See BETTY_FORK.md, "Shipping a BettyOS frontend image".
set -euo pipefail

if [ $# -ne 1 ] || [ -z "$1" ]; then
  echo "usage: $0 <commit-sha-on-betty>" >&2
  exit 2
fi
SHA="$1"
if ! [[ "$SHA" =~ ^[0-9a-f]{7,40}$ ]]; then
  echo "error: '$SHA' is not a commit SHA (7-40 lowercase hex characters)" >&2
  exit 2
fi

# SRC_REPO: where to clone from. Default is GitHub, which needs a GitHub login on this
# host. A local clone made elsewhere (for example in devbox) works without one.
SRC_REPO="${SRC_REPO:-https://github.com/t3grp/agenticos-betty}"
TAG="bettyos-frontend:${SHA:0:7}"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/bettyos-frontend-image.XXXXXX")"
LOG="$TMP.build.log"
trap 'rm -rf "$TMP"' EXIT

git clone -q "$SRC_REPO" "$TMP"
git -C "$TMP" checkout -q "$SHA"
# A local clone may not have a remote-tracking origin/betty, so fetch betty explicitly.
git -C "$TMP" fetch -q origin betty
if ! git -C "$TMP" merge-base --is-ancestor "$SHA" FETCH_HEAD; then
  echo "error: $SHA is not on betty" >&2
  exit 1
fi

echo "building $TAG from $SHA (full log: $LOG)"
if ! docker build -t "$TAG" -f "$TMP/frontend/Dockerfile" "$TMP/frontend" >"$LOG" 2>&1; then
  echo "build failed; last 30 lines of $LOG:" >&2
  tail -n 30 "$LOG" >&2
  exit 1
fi
rm -f "$LOG"

if [ -n "${SHIP_CMD:-}" ]; then
  docker save "$TAG" | gzip | sh -c "$SHIP_CMD"
  echo "shipped $TAG via SHIP_CMD"
else
  echo "build only"
fi

echo "tag: $TAG"
echo "image id: $(docker image inspect --format '{{.Id}}' "$TAG")"
