#!/usr/bin/env bash
# Denies any Bash call whose input holds the marker. Everything else passes.
set -euo pipefail
input="$(cat)"
case "$input" in
  *pb3-forbidden*) printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"pb3-guard: denied"}}' ;;
esac
