#!/bin/bash
# approve.sh add|remove: the last 20 characters of the key in the approved list, nothing else changed.
set -eu
f=~/.claude.json
end=$(tr -d '\n' < ~/<key file> | tail -c 20)
tmp=$(mktemp ~/.claude.json.pb11.XXXXXX)
case $1 in
  add) q='.customApiKeyResponses.approved = ((.customApiKeyResponses.approved // []) - [$e] + [$e])' ;;
  remove) q='.customApiKeyResponses.approved = ((.customApiKeyResponses.approved // []) - [$e]) | .customApiKeyResponses.rejected = ((.customApiKeyResponses.rejected // []) - [$e])' ;;
esac
E=$end jq "\$ENV.E as \$e | $q" "$f" > "$tmp"
jq -e '.oauthAccount' "$tmp" > /dev/null
chmod 600 "$tmp"; mv "$tmp" "$f"
jq -c '.customApiKeyResponses|{approved:(.approved|length),rejected:(.rejected|length)}' "$f"
