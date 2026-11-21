#!/usr/bin/env bash
set -euo pipefail
helper="$(cd "$(dirname "$0")" && pwd)/transfer.sh"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/bin" "$scratch/source folder/nested"
export MOCK_STORE="$scratch/store" MOCK_ARGS="$scratch/args"
cat > "$scratch/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$@" > "$MOCK_ARGS"
[[ " $* " != *' -v '* && " $* " != *' --mount '* ]]
[[ "$AWS_DEFAULT_REGION" == auto ]]
[[ " $* " == *' -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY '* ]]
[[ " $* " == *' amazon/aws-cli:2.17.0 '* ]]
[[ "${MOCK_FAIL:-}" != yes ]] || exit 42
if [[ "${@: -2:1}" == - ]]; then
  cat > "$MOCK_STORE"
else
  [[ "${@: -2:1}" == "$MOCK_EXPECTED" ]]
  cat "$MOCK_STORE"
fi
MOCK
chmod +x "$scratch/bin/docker"
export PATH="$scratch/bin:$PATH"
export R2_ENDPOINT=https://example.invalid R2_BUCKET=private-test
export AWS_ACCESS_KEY_ID=test-id AWS_SECRET_ACCESS_KEY=test-secret
export GITHUB_REPOSITORY=t3grp/agenticos-betty GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=2 GITHUB_SHA=abc123
export GITHUB_STEP_SUMMARY="$scratch/summary" R2_NAME=results
export MOCK_EXPECTED=s3://private-test/t3grp/agenticos-betty/123-2/abc123/results.tar.gz
printf 'payload\n' > "$scratch/source folder/nested/data.json"
export R2_OPERATION=upload R2_PATH="$scratch/source folder/"
bash "$helper"
grep -Fx -- "$MOCK_EXPECTED" "$MOCK_ARGS"
[[ "$(tar -tzf "$MOCK_STORE" | head -1)" == 'source folder/' ]]
export R2_OPERATION=download R2_PATH="$scratch/download"
bash "$helper"
cmp "$scratch/source folder/nested/data.json" "$R2_PATH/source folder/nested/data.json"
# Also check the single-file shape used by shard results and the capability report.
export R2_OPERATION=upload R2_PATH="$scratch/source folder/nested/data.json"
bash "$helper"
[[ "$(tar -tzf "$MOCK_STORE")" == data.json ]]
export R2_OPERATION=download R2_PATH="$scratch/file-download"
bash "$helper"
cmp "$scratch/source folder/nested/data.json" "$R2_PATH/data.json"
expect_failure() {
  if bash "$helper"; then echo 'Expected transfer failure' >&2; exit 1; fi
}
export MOCK_FAIL=yes
export R2_OPERATION=upload R2_PATH="$scratch/source folder"
expect_failure
export R2_OPERATION=download
expect_failure
unset MOCK_FAIL
printf 'invalid archive' > "$MOCK_STORE"
expect_failure
export R2_OPERATION=upload R2_PATH="$scratch/missing"
expect_failure
# A missing source is skipped, not failed, when the step asks for warn or ignore.
for mode in warn ignore; do
  R2_IF_MISSING=$mode bash "$helper"
done
[[ "$(R2_IF_MISSING=warn bash "$helper")" == *'::warning::No files found'* ]]
export R2_PATH="$scratch/source folder" R2_ENDPOINT=''
expect_failure
export R2_ENDPOINT=https://example.invalid R2_OPERATION=invalid
expect_failure
# A producer failure must propagate even when the mock upload accepts its stream.
cat > "$scratch/bin/tar" <<'MOCK'
#!/usr/bin/env bash
exit 43
MOCK
chmod +x "$scratch/bin/tar"
export R2_OPERATION=upload
expect_failure
! grep -q 'test-secret\|test-id' "$GITHUB_STEP_SUMMARY"
echo 'PASS: file/directory streams, scoped paths, missing inputs and sources, transfer and archive failures'
