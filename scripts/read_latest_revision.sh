#!/usr/bin/env bash
# Prints the source commit behind registry `latest`: the org.opencontainers.image.revision label
# of the linux/amd64 config of the backend and frontend images, which Cloud Build sets from the
# commit it built. Prints nothing and exits 1 if either label is missing, unreadable, or the two
# disagree: the caller treats that as unknown and fails closed.
#
# Environment: IMAGE_PREFIX (ghcr.io/<owner>/<repo-prefix>), RUNNER_TEMP. Needs a `docker login`
# to GHCR earlier in the job (login-action), whose config is copied into a private auth file.
set -euo pipefail

: "${IMAGE_PREFIX:?IMAGE_PREFIX is required}"
: "${RUNNER_TEMP:?RUNNER_TEMP is required}"

# Pinned by digest (the same skopeo image copy uses).
skopeo_image="quay.io/skopeo/stable@sha256:47853bb9fb24202af9110531ebd6e43c5f97701254ca290596640290d17942f4"
auth="$RUNNER_TEMP/latest-auth-$$.json"
trap 'rm -f "$auth"' EXIT

config_file="${DOCKER_CONFIG:-$HOME/.docker}/config.json"
if [ ! -s "$config_file" ]; then
  echo "::error::no GHCR login config at $config_file; registry latest cannot be read" >&2
  exit 1
fi
cp "$config_file" "$auth"
chmod 600 "$auth"

skopeo() {
  docker run --rm --volume "$RUNNER_TEMP:$RUNNER_TEMP" "$skopeo_image" "$@"
}

revisions=()
for image in backend frontend; do
  ref="$IMAGE_PREFIX-$image:latest"
  if ! config=$(skopeo inspect --authfile "$auth" --override-os linux --override-arch amd64 --config "docker://$ref" 2>/dev/null); then
    echo "::error::cannot read the config of $ref" >&2
    exit 1
  fi
  revision=$(jq -er '.config.Labels["org.opencontainers.image.revision"] // empty' <<< "$config" || true)
  if ! [[ $revision =~ ^[0-9a-f]{40}$ ]]; then
    echo "::error::$ref has no revision label; registry latest is unknown" >&2
    exit 1
  fi
  revisions+=("$revision")
done

if [ "${revisions[0]}" != "${revisions[1]}" ]; then
  echo "::error::backend latest ${revisions[0]} and frontend latest ${revisions[1]} disagree" >&2
  exit 1
fi
printf '%s\n' "${revisions[0]}"
