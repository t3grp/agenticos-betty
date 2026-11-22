#!/usr/bin/env bash
# Streams one CI artifact to or from Cloudflare R2 (adapted from t3grp/hiddenxp-chatwoot).
# GitHub artifact storage is shared by the whole org and fills up; R2 objects expire
# through the bucket's lifecycle rule instead of `retention-days`.
set -euo pipefail

for variable in R2_OPERATION R2_NAME R2_PATH R2_ENDPOINT R2_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY GITHUB_REPOSITORY GITHUB_RUN_ID GITHUB_SHA GITHUB_STEP_SUMMARY; do
  if [[ -z "${!variable:-}" ]]; then
    printf 'Missing required configuration: %s\n' "$variable" >&2
    exit 1
  fi
done

export AWS_DEFAULT_REGION=auto
# Keyed by run, not attempt, like GitHub artifacts: "Re-run failed jobs" starts a new
# attempt whose jobs must still find what the first attempt's successful jobs uploaded.
object="${R2_BUCKET}/${GITHUB_REPOSITORY}/${GITHUB_RUN_ID}/${GITHUB_SHA}/${R2_NAME}.tar.gz"
aws_cli=(docker run --rm -i -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION amazon/aws-cli:2.17.0 --endpoint-url "$R2_ENDPOINT" --region auto s3 cp --only-show-errors)

case "$R2_OPERATION" in
  upload)
    if [[ ! -e "$R2_PATH" ]]; then
      case "${R2_IF_MISSING:-error}" in
        ignore) exit 0 ;;
        warn) printf '::warning::No files found at %s; nothing uploaded for %s\n' "$R2_PATH" "$R2_NAME"; exit 0 ;;
        *) echo 'Artifact source does not exist' >&2; exit 1 ;;
      esac
    fi
    source_path="${R2_PATH%/}"
    tar -czf - -C "$(dirname -- "$source_path")" -- "$(basename -- "$source_path")" |
      "${aws_cli[@]}" - "s3://$object"
    ;;
  download)
    mkdir -p -- "$R2_PATH"
    "${aws_cli[@]}" "s3://$object" - | tar -xzf - -C "$R2_PATH"
    ;;
  *) echo 'Operation must be upload or download' >&2; exit 1 ;;
esac

printf '%s: `r2://%s`\n' "$R2_OPERATION" "$object" >> "$GITHUB_STEP_SUMMARY"
