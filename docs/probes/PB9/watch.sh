#!/usr/bin/env bash
# One line a minute. A gap between two lines is a sleep of the Mac, or a stop of this script.
P="$(cd "$(dirname "$0")" && pwd)"
PKG="$HOME/.n/lib/node_modules/@anthropic-ai/claude-code/package.json"
MAX=$((SECONDS + 30 * 3600))
IDS=$(jq -rs '[.[]|select(.kind=="launched")|.shortId]|join(" ")' "$P/steps.jsonl")
last=""; n=0; list='[]'
while [ $SECONDS -lt $MAX ] && [ ! -e "$P/stop-watch" ]; do
  if [ $((n % 10)) = 0 ]; then
    got=$(cd "$P" && claude agents --json --all 2>/dev/null | jq -c --arg ids "$IDS" '[.[]|select(.id as $i|($ids|split(" ")|index($i)))|{id,sessionId,pid,status,state,waitingFor}]' 2>/dev/null)
    [ -n "$got" ] && list=$got
    [ $n = 0 ] && echo "$list" | jq -r '.[]|"\(.id) \(.pid)"' > "$P/pids"
  fi
  alive=$(while read -r id pid; do kill -0 "$pid" 2>/dev/null && echo "$id:$pid"; done < "$P/pids" | jq -Rnc '[inputs]')
  events=$(cat "$P/home/events" 2>/dev/null | wc -l | tr -d ' ')
  answered=$(cat "$P"/answers/*.txt 2>/dev/null | grep -c '^after')
  net=$(nc -z -G 5 -w 5 api.anthropic.com 443 >/dev/null 2>&1 && echo up || echo down)
  jq -nc --arg at "$(date -u +%FT%TZ)" --argjson alive "$alive" --argjson listed "$list" --arg fresh "$((n % 10))" \
    --arg events "$events" --arg answered "$answered" --arg net "$net" \
    --arg power "$(pmset -g batt | head -1 | cut -d"'" -f2)" --arg cli "$(jq -r .version "$PKG" 2>/dev/null)" \
    --arg boot "$(sysctl -n kern.boottime | grep -oE 'sec = [0-9]+' | head -1 | cut -c7-)" \
    '{at:$at,alive:$alive,events:($events|tonumber),answered:($answered|tonumber),net:$net,power:$power,cli:$cli,boot:$boot} + (if $fresh=="0" then {listed:$listed} else {} end)' >> "$P/watch.jsonl"
  now="$(jq -nr --argjson a "$alive" '$a|length') alive, $answered answered"
  [ -n "$last" ] && [ "$now" != "$last" ] && osascript -e "display notification \"$now\" with title \"PB9 changed\"" >/dev/null 2>&1
  last=$now; n=$((n + 1)); sleep 60
done
