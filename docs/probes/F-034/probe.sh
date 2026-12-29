#!/bin/bash
# Promptless --bg sessions in the toy: is Remote Control on? Nothing calls the model.
toy=~/workspace/perso/craftory-toy; out=$(dirname "$0")/steps.jsonl; loc=$toy/.claude/settings.local.json
for v in $(env | grep -oE '^(CLAUDE|ANTHROPIC)[A-Za-z0-9_]*'); do unset "$v"; done
[ -e "$loc" ] && { echo "local settings exist: stop"; exit 1; }
trap 'rm -f "$loc"' EXIT
cd "$toy" || exit 1
entry() { claude agents --json --all | jq -c --arg i "$1" '.[]|select(.id==$i)'; }
bridge() { # up to 25 s
  for _ in $(seq 25); do b=$(jq -r '.bridgeSessionId!=null' ~/.claude/jobs/$1/state.json 2>/dev/null); [ "$b" = true ] && break; sleep 1; done; echo "${b:-none}"; }
note() { jq -nc --arg at "$(date -u +%FT%TZ)" --arg c "$1" --arg s "$2" --arg rc "$3" --arg o "$4" '{at:$at,case:$c,step:$s,remoteControl:$rc,out:$o}' | tee -a "$out"; }
cost() { t=$(ls ~/.claude/projects/*/"$1".jsonl 2>/dev/null); [ -z "$t" ] && { echo "no transcript"; return; }; jq -sc '{requests:[.[]|select(.type=="api-request-route")]|length,costUSD:([.[]|select(.type=="cost-state")|.totalCostUSD]|last)}' $t; }
run() { # case resume? args...
  c=$1; again=$2; shift 2
  o=$(claude --bg "$@" 2>&1 </dev/null); id=$(sed -nE 's/.*backgrounded · ([^ ]+).*/\1/p' <<<"$o" | head -1)
  [ -z "$id" ] && { note $c launch - "$o"; return; }
  b=$(bridge $id); e=$(entry $id); full=$(jq -r .sessionId <<<"$e"); pid=$(jq -r .pid <<<"$e")
  note $c launch "$b" "$(jq -c '{name,status,state}' <<<"$e") $(jq -c '.respawnFlags // empty' ~/.claude/jobs/$id/state.json)"
  claude stop $id >/dev/null; for _ in $(seq 60); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
  if [ $again = yes ]; then
    note $c stopped "$(jq -r '.bridgeSessionId!=null' ~/.claude/jobs/$id/state.json)" ""
    o=$(claude --bg --resume "$full" 2>&1 </dev/null); id2=$(sed -nE 's/.*backgrounded · ([^ ]+).*/\1/p' <<<"$o" | head -1)
    b=$(bridge ${id2:-$id}); note $c resume "$b" "same id: $([ "$id2" = "$id" ] && echo yes || echo no); $(head -3 <<<"$o")"
    claude stop ${id2:-$id} >/dev/null
  fi
  note $c cost - "$(cost "$full")"
}
K='"env":{"ANTHROPIC_API_KEY":""}'
run A yes --remote-control --name rc-a --settings "{$K,\"remoteControlAtStartup\":false}"
run B yes --setting-sources project,local --name rc-b --settings "{$K,\"remoteControlAtStartup\":true}"
echo '{"remoteControlAtStartup":false}' > "$loc"
run C no --name rc-c --settings "{$K,\"remoteControlAtStartup\":true}"
run D no --remote-control --name rc-d --settings "{$K}"
