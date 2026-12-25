#!/usr/bin/env bash
# One hook, three roles: guard (inline), project (settings.json), local (settings.local.json).
# The branch a push names picks who decides. Every role logs every push it sees.
set -euo pipefail
role="$1"
input="$(cat)"
command="$(jq -r '.tool_input.command // ""' <<<"$input")"
case "$command" in *push*pb14-*) ;; *) exit 0 ;; esac

decision=none
case "$role:$command" in
  guard:*-deny-*|guard:*-both-*) decision=deny ;;
  project:*-allow-project-*|project:*-both-project-*) decision=allow ;;
  local:*-allow-local-*|local:*-both-local-*) decision=allow ;;
esac

jq -c --arg role "$role" --arg decision "$decision" \
  '{at: (now | todate), session: .session_id[0:8], mode: .permission_mode, call: .tool_use_id, role: $role, decision: $decision, command: .tool_input.command}' \
  <<<"$input" >> "$(dirname "$0")/hooks.jsonl"

[ "$decision" = none ] && exit 0
jq -nc --arg decision "$decision" --arg reason "pb14-$role: $decision" \
  '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: $decision, permissionDecisionReason: $reason}}'
