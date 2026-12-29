#!/bin/bash
# What the CLI wrote of one session: the credential of each request, the bridge, the cost. No id, no value.
short=$1; full=$2
job=~/.claude/jobs/$short/state.json
t=$(ls ~/.claude/projects/*/"$full".jsonl)
jq -c '{remoteControl:(.bridgeSessionId!=null),state,detail,providerEnv:(.providerEnv//{}|keys)}' "$job"
jq -sc '{routes:[.[]|select(.type=="api-request-route")|{provider,credential}]|unique, bridgeLines:[.[]|select(.type=="bridge-session")]|length, errors:[.[]|select(.isApiErrorMessage==true)|.message.content[0].text]|unique, costUSD:([.[]|select(.type=="cost-state")|.totalCostUSD]|last)}' "$t"
