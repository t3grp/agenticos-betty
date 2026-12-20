#!/usr/bin/env bash
set -euo pipefail

# Upload the verified pacman package and its checksum manifest to a release.
# --clobber makes a rerun replace the assets instead of failing on them.
: "${ARCH_OUTPUT:?ARCH_OUTPUT is required}"
: "${RELEASE_TAG:?RELEASE_TAG is required}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"

package="$(find "$ARCH_OUTPUT" -maxdepth 1 -name 'agenticos-*-1-x86_64.pkg.tar.zst' -print -quit)"
test -f "$package"
test -f "$ARCH_OUTPUT/SHA256SUMS.arch"
gh release upload "$RELEASE_TAG" "$package" "$ARCH_OUTPUT/SHA256SUMS.arch" \
  --clobber --repo "$GITHUB_REPOSITORY"
