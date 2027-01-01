#!/usr/bin/env bash
set -euo pipefail

FINISHED_AT=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
RUN_ID="glyphstudio-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
FAILED_STEPS="$INPUT_FAILED_STEPS"

# Build step_results: all pass unless listed in failed_steps
STEP_RESULTS=$(jq -n --arg failed "$FAILED_STEPS" '
  ["launch-app","create-sprite","draw-content","export-png","verify-export"]
  | map(. as $step | {
      "step_id": $step,
      "status": (if ($failed | split(",") | map(gsub("^\\s+|\\s+$";"")) | index($step)) then "fail" else "pass" end)
    })')

# Build evidence array
EVIDENCE=$(jq -n \
  --arg url "$INPUT_SCREENSHOT_URL" \
  '[
    {
      "kind": "screenshot",
      "url": $url,
      "description": "Canvas screenshot from dogfood session"
    }
  ]')

# Build the full submission
SUBMISSION=$(jq -n \
  --arg schema_version "1.0.0" \
  --arg run_id "$RUN_ID" \
  --arg repo "$GITHUB_REPOSITORY" \
  --arg branch "$GITHUB_REF_NAME" \
  --arg sha "$GITHUB_SHA" \
  --arg workflow "dogfood.yml" \
  --arg provider_run_id "$GITHUB_RUN_ID" \
  --argjson attempt "$GITHUB_RUN_ATTEMPT" \
  --arg run_url "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" \
  --arg actor "$GITHUB_ACTOR" \
  --arg finished_at "$FINISHED_AT" \
  --arg scenario_id "$INPUT_SCENARIO" \
  --arg execution_mode "$INPUT_EXECUTION_MODE" \
  --arg verdict "$INPUT_VERDICT" \
  --arg attested_by "$GITHUB_ACTOR" \
  --arg notes "$INPUT_NOTES" \
  --arg blocking_reason "$INPUT_BLOCKING_REASON" \
  --argjson step_results "$STEP_RESULTS" \
  --argjson evidence "$EVIDENCE" \
  '{
    "schema_version": $schema_version,
    "run_id": $run_id,
    "repo": $repo,
    "ref": { "branch": $branch, "commit_sha": $sha },
    "source": {
      "provider": "github",
      "workflow": $workflow,
      "provider_run_id": $provider_run_id,
      "attempt": $attempt,
      "run_url": $run_url,
      "actor": $actor
    },
    "timing": {
      "started_at": $finished_at,
      "finished_at": $finished_at,
      "duration_ms": 0
    },
    "scenario_results": [
      {
        "scenario_id": $scenario_id,
        "scenario_name": "Export roundtrip: 16x16 sprite",
        "scenario_version": "1.0.0",
        "product_surface": "desktop",
        "execution_mode": $execution_mode,
        "verdict": $verdict,
        "attested_by": $attested_by,
        "step_results": $step_results,
        "evidence": $evidence,
        "notes": $notes
      }
      + (if $blocking_reason != "" then { "blocking_reason": $blocking_reason } else {} end)
    ],
    "overall_verdict": $verdict,
    "notes": ("Dogfood session by " + $attested_by + ". " + $notes)
  }')

printf '%s\n' "$SUBMISSION" > "$RUNNER_TEMP/submission.json"
jq empty "$RUNNER_TEMP/submission.json"
