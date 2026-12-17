#!/usr/bin/env bash
set -euo pipefail

base=$1
report="$RUNNER_TEMP/harness.json"
status=0
# Default verify lints changed JS/TS and runs the size and baseline ratchets.
# --ci would lint the entire tree, including unrelated legacy parser errors.
timeout -k 5s 120s node_modules/.bin/od-harness verify --base "$base" --format json \
  > "$report" 2> "$report.stderr" || status=$?

# Never interpret diagnostics or filenames as workflow commands.
token=$(cat /proc/sys/kernel/random/uuid)
echo "::stop-commands::$token"
cat "$report" "$report.stderr" || true
printf '\n::%s::\n' "$token"

unavailable() {
  echo "::warning::Harness unavailable. See the verification log."
  echo "Harness unavailable. See the verification log." >> "$GITHUB_STEP_SUMMARY" || true
  exit 0
}

if (( status == 0 )); then
  jq -e '.exitCode == 0 and .ok == true' "$report" >/dev/null || unavailable
  exit 0
fi
# Exit 1 with a structured finding is a policy failure. Exit 2, launch
# errors, timeouts and incomplete reports indicate unavailable tooling.
if (( status != 1 )) || ! jq -e '
  .exitCode == 1 and .ok == false and
  any(.diagnostics[]; .severity != "notice" and (.kind | type == "string"))
' "$report" >/dev/null; then
  unavailable
fi

# One-time adoption of the debt already on main. Pin both Git blobs so
# even a single extra suppression cannot ride along with this transition.
baseline=oxlint-suppressions.json
if [[ $(git rev-parse "$base:$baseline") == 77a7f9bc63abe8aea91ccb3f0261989649304fdb &&
      $(git hash-object "$baseline") == 2683d2e35daad7a68cc45b0985876a4e976f7676 ]] &&
   jq -e 'all(.diagnostics[]; .severity == "notice" or .kind == "suppression-growth")' "$report" >/dev/null; then
  echo "Harness accepted the initial suppression snapshot for existing code." >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi

jq -r '
  def cell: gsub("[|`\r\n]"; " ") | "`\(.)`";
  # Grouped counts have no source location. The JSON reporter gives them line 1.
  def location: if .kind == "lint" and .column == null then "file-wide" else .line end;
  [.diagnostics[] | select(.severity != "notice")]
  | "### Harness (\(length) diagnostics)\n",
    "| Rule | File | Line |", "| --- | --- | ---: |",
    (.[:200][] | "| \((.rule // .kind) | cell) | \((.file | if . == "" then "(repository)" else . end) | cell) | \(location) |"),
    (if length > 200 then "\nShowing the first 200 diagnostics. See the log for the full report." else empty end)
' "$report" >> "$GITHUB_STEP_SUMMARY" || true
echo "::error::Harness found violations. Run npm run verify locally."
exit 1
