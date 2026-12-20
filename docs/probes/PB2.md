# PB2 — hook events in a `--bg` session

Verdict: **pass**. The recorder saw the five proofs the entry names. None is missing.

Run on 2026-12-20, 23:23 to 23:30 UTC (2026-12-21, 00:23 to 00:30 in Paris). Claude Code
2.1.353 on macOS (Darwin 27.3.0). Two toy sessions on Haiku 5.5; each showed $0.01 at its end.

## Proof

| Proof the entry names | Seen | Event | Lines |
|---|---|---|---|
| `SessionStart` | yes | `SessionStart`, `source: startup` | manual:4, auto:4 |
| `Stop` | yes | `Stop`, with `last_assistant_message` and `background_tasks` | manual:22, auto:20 |
| `PermissionRequest` | yes | for the question (`tool_name: AskUserQuestion`) and for a write (`tool_name: Write`) | manual:7, manual:18, auto:7 |
| `Notification` | yes | `permission_prompt` 6 s after each `PermissionRequest`; `idle_prompt` 60 s after `Stop` | manual:8, manual:19, manual:24, auto:8, auto:22 |
| an event that carries the answer to a question given at the desk | yes | `PostToolUse` with `tool_name: AskUserQuestion`: `tool_response.answers` maps the question's text to the chosen label | manual:9 (`Blue`), auto:9 (`Red`) |

`manual:n` is line n of `PB2/events-manual.jsonl`. `auto:n` is line n of `PB2/events-auto.jsonl`.
A line is `{ts, ms, payload}`: the UTC time the recorder saw the event, then the payload
Claude Code gave the hook on stdin, untouched.

## How it ran

The toy repository was a fresh git repository with one commit, in a scratch directory.
`claude --bg` refused it first: exit 1, ``Workspace not trusted. Run `claude` in <dir> once
and accept the trust prompt, then retry.`` It was trusted once in an interactive `claude`.

The recorder:

```bash
#!/usr/bin/env bash
set -euo pipefail
home="${PB2_HOME:?PB2_HOME unset}"
line="$(jq -c '{ts: (now | strftime("%Y-%m-%dT%H:%M:%SZ")), ms: (now * 1000 | floor), payload: .}')"
printf '%s\n' "$line" >> "$home/events.jsonl"
```

The settings were passed inline, as a JSON string. They hold `env.PB2_HOME`, a directory
outside the toy repository, and the recorder on 29 events:

```json
{
  "env": { "PB2_HOME": "<dir>" },
  "hooks": { "<event>": [{ "hooks": [{ "type": "command", "command": "<recorder>", "timeout": 10 }] }] }
}
```

The launch, from an environment with no `CLAUDE*` and no `ANTHROPIC*` variable:

```bash
claude --bg --model haiku [--permission-mode manual] --name pb2-toy-<n> --settings '<json>' '<prompt>'
```

The prompt asked for three steps: one `AskUserQuestion` (colour, `Red` or `Blue`), one
`Write` of the answer to `colour.txt`, then the word `DONE`. Its full text is in manual:5.

| Run | File | `--permission-mode` | `permission_mode` in the payloads | Short id | Full id |
|---|---|---|---|---|---|
| 1 | `events-manual.jsonl` | `manual` | `default` | `12c837a3` | `12c837a3-f304-4644-9e1c-05cca156f1da` |
| 2 | `events-auto.jsonl` | none: the owner's default | `auto` | `544e751c` | `544e751c-0357-4aa0-aa41-db1a822f8ee5` |

The desk was `claude attach <short id>` in a tmux pane on the same machine. It showed the
question as below. The keys were sent with `tmux send-keys`. The owner typed none.

```text
  Ask · Colour

  Which colour should the toy use?
  ❯ 1. Red
       Write red to colour.txt
    2. Blue
       Write blue to colour.txt
    3. Type something else

  ↑/↓ to navigate · enter to select · esc to cancel
```

## Timeline

Seconds count from the first recorded event of the run.

Run 1, `--permission-mode manual`:

| Line | s | Event | Detail |
|---|---|---|---|
| 1–3 | 0.0 | `InstructionsLoaded` ×3 | the owner's `CLAUDE.md` and two of the owner's rules |
| 4 | 0.1 | `SessionStart` | `source: startup` |
| 5 | 0.3 | `UserPromptSubmit` | the launch prompt |
| 6 | 3.1 | `PreToolUse` | `AskUserQuestion` |
| 7 | 3.2 | `PermissionRequest` | `AskUserQuestion` |
| 8 | 9.2 | `Notification` | `permission_prompt` |
| | 34 | *desk: Down, Enter* | picks `Blue` |
| 9 | 34.5 | `PostToolUse` | `AskUserQuestion`, `answers: Blue` |
| 10 | 34.6 | `PostToolBatch` | `AskUserQuestion` |
| 11–13 | 35.9 | `PreToolUse`, `PostToolUse`, `PostToolBatch` | `ToolSearch` |
| 14–16 | 36.7 | `PreToolUse`, `PostToolUse`, `PostToolBatch` | `EnterWorktree` |
| 17 | 37.8 | `PreToolUse` | `Write` |
| 18 | 37.9 | `PermissionRequest` | `Write` |
| 19 | 43.9 | `Notification` | `permission_prompt` |
| | 50 | *desk: Enter* | picks `Yes` |
| 20 | 50.7 | `PostToolUse` | `Write` |
| 21 | 50.9 | `PostToolBatch` | `Write` |
| 22 | 54.1 | `Stop` | `last_assistant_message: DONE` |
| 23 | 55.1 | `SubagentStop` | `agent_type: ""` |
| | 83 | *desk: attach client closed* | |
| 24 | 114.2 | `Notification` | `idle_prompt` |
| | 173 | *`claude stop 12c837a3`* | |
| 25 | 173.2 | `SessionEnd` | `reason: other` |

Run 2, the owner's default mode:

| Line | s | Event | Detail |
|---|---|---|---|
| 1–3 | 0.0 | `InstructionsLoaded` ×3 | as in run 1 |
| 4 | 0.1 | `SessionStart` | `source: startup` |
| 5 | 0.3 | `UserPromptSubmit` | the launch prompt |
| 6 | 1.9 | `PreToolUse` | `AskUserQuestion` |
| 7 | 2.0 | `PermissionRequest` | `AskUserQuestion` |
| 8 | 8.0 | `Notification` | `permission_prompt` |
| | 36 | *desk: Enter* | picks `Red` |
| 9 | 36.4 | `PostToolUse` | `AskUserQuestion`, `answers: Red` |
| 10 | 36.4 | `PostToolBatch` | `AskUserQuestion` |
| 11 | 38.8 | `PostToolBatch` | `Write` in the main checkout, refused by the background isolation guard |
| 12–16 | 39.8 | `PreToolUse` ×2, `PostToolUse` ×2, `PostToolBatch` | `ToolSearch`, `EnterWorktree` |
| 17 | 42.5 | `PreToolUse` | `Write` in the worktree |
| 18 | 43.3 | `PostToolUse` | `Write` |
| 19 | 43.5 | `PostToolBatch` | `Write` |
| 20 | 46.0 | `Stop` | `last_assistant_message: DONE` |
| 21 | 47.7 | `SubagentStop` | `agent_type: ""` |
| 22 | 106.0 | `Notification` | `idle_prompt`, attach client still open |
| | 125 | *`claude stop 544e751c`* | |
| 23 | 125.5 | `SessionEnd` | `reason: other` |

## What the payloads show

1. **A question and a permission prompt fire the same two events.** `PermissionRequest`
   comes within 0.1 s of `PreToolUse`, then `Notification` `permission_prompt` 6.0 s later.
   `tool_name` tells them apart. No `Stop` fires while either is pending (manual:6–8,
   manual:17–19, auto:6–8).
2. **The owner's default mode `auto` changes nothing for a question**: it fired
   `PermissionRequest` (auto:7). The write in the worktree fired none (auto:17–18).
3. **The answer is in `PostToolUse` of `AskUserQuestion`**, under `tool_response.answers` and
   under `tool_input.answers`, keyed by the question's text. `PostToolBatch` holds it as a
   sentence. `PermissionRequest` has no `tool_use_id`; `PreToolUse` and `PostToolUse` share
   one (manual:6, manual:7, manual:9, manual:10).
4. **An allowed permission prompt has no event of its own.** The tool's `PostToolUse`
   follows (manual:20).
5. **`permission_mode` reads `default` under `--permission-mode manual`** and `auto` with no
   flag. `SessionStart`, `Notification`, `InstructionsLoaded` and `SessionEnd` carry none.
6. **After `EnterWorktree` the payloads change `cwd` and `transcript_path`**; `session_id`
   stays. The transcript is then at the new path only: the path `SessionStart` gave was gone
   from the disk after each run. No `CwdChanged` fired (manual:4 against manual:17).
7. **A write refused by the background isolation guard fired no `PreToolUse`, no
   `PostToolUse` and no `PostToolUseFailure`.** Only `PostToolBatch` shows it, with the
   refusal text (auto:11).
8. **`Stop` holds `last_assistant_message`, `background_tasks` and `session_crons`**
   (manual:22). A `SubagentStop` follows 1 to 2 s later with an empty `agent_type`, though
   the prompt started no sub-agent. The `agent_transcript_path` it gives was not on the disk
   (manual:23, auto:21).
9. **`Notification` `idle_prompt` fires 60.0 s after `Stop`**, with the attach client closed
   (manual:24) or open (auto:22).
10. **`claude stop` fires `SessionEnd`** with `reason: other`, within a second (manual:25,
    auto:23).
11. **`UserPromptSubmit` holds the launch prompt** (manual:5). `SessionStart` holds the name
    given by `--name`, as `session_title` (manual:4).
12. **The `env` of the inline settings reached the hook**: the recorder wrote where
    `PB2_HOME` said.

## The session listing beside the events

`claude agents --json`, read during the runs:

| When | `status` | `waitingFor` | `state` |
|---|---|---|---|
| question pending, runs 1 and 2 | `waiting` | `input needed` | `blocked` |
| permission prompt pending, run 1 | `waiting` | `permission prompt` | `blocked` |
| 16 to 33 s after `Stop`, run 1, attached then detached | `idle` | none | `done` |
| 67 to 79 s after `Stop`, run 2, attached then detached | `idle` | none | `working` |
| after `claude stop`, with `--all`, run 1 | none | none | `done` |

## Registered and never fired

The recorder was on these 18 events too. None fired in the two runs: `Setup`,
`UserPromptExpansion`, `PermissionDenied`, `PostToolUseFailure`, `SubagentStart`,
`TaskCreated`, `TaskCompleted`, `StopFailure`, `Interrupt`, `TeammateIdle`, `ConfigChange`,
`CwdChanged`, `DirectoryAdded`, `PreCompact`, `PostCompact`, `PostModelSwitch`,
`Elicitation`, `ElicitationResult`.

`WorktreeCreate` and `WorktreeRemove` were not registered: a hook on them replaces the
worktree a background session makes.

## Limits

- Two runs, one machine, one model.
- Both answers were a listed option. A typed answer was not run.
- The permission prompt was allowed. A deny was not run.
