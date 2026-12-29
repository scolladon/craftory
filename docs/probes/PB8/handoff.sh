#!/bin/bash
# The hand-off of H3, by hand: stop the session, wait until its process has exited, empty the state directory.
# handoff.sh <n> <short id> <pid>
cd "$(dirname "$0")" || exit 1
S=$(cat state-dir.txt); RUNS=~/workspace/perso/craftory-toy/.git/craft-runs
note() { printf '{"at":"%s","step":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" | tee -a steps.jsonl; }
claude agents --json --all | jq -c --arg i "$2" '.[]|select(.id==$i)|{status,state,pid}'
note "stop $2"
claude stop "$2"
for _ in $(seq 60); do kill -0 "$3" 2>/dev/null || break; sleep 0.5; done
kill -0 "$3" 2>/dev/null && { note "process $3 still lives"; exit 1; }
note "process $3 has exited"
cp -R "$RUNS" "runs-$1-before-join"
rm "$S/status" "$S/resume.prompt"
note "status and resume.prompt removed: $(ls -A "$S" | wc -l | tr -d ' ') files left"
