# PB7 — craft's own worktree beside Claude Code's background isolation

Verdict: **partial**. Until its PR was merged, the run wrote only in craft's worktree, and
Claude Code's isolation never came into play. After the merge the run wrote in the main
checkout: it fast-forwarded `main` and left two untracked files there.

Run on 2026-12-21, 19:44 to 19:51 UTC (20:44 to 20:51 in Paris). Claude Code 2.1.354 on macOS
(Darwin 27.3.0), craft at `adc779d`. One driven toy craft run: the session on Sonnet 5.6, four
craft agents on Haiku 5.5. Spend: $1.06.

The toy repository: <https://github.com/scolladon/craftory-toy>. The run's PR, merged:
<https://github.com/scolladon/craftory-toy/pull/1>.

## Proof

| What the entry asks | Seen | Where |
|---|---|---|
| a remote | yes | `git@github.com:scolladon/craftory-toy.git`, public |
| a test command | yes | `npm test` runs `node --test`; no dependency, no lockfile |
| a small backlog | yes | `BACKLOG.md`: five items, T-001 to T-005; T-004 depends on T-001 |
| the craft manifest | yes | `.claude/workflow.md`: the backlog, the gate, every agent on Haiku, six phases skipped |
| one driven toy run | yes | craft found `CRAFT_DRIVER_STATE` (events:8) and wrote `FINISHED https://github.com/scolladon/craftory-toy/pull/1` in the state directory (events:213) |
| the run writes only in craft's worktree | until the merge: yes. After it: no | next section |

`events:n` is line n of `PB7/events.jsonl`: `{at, payload}`, as craftory's recorder writes it.
`timeline:n` is line n of `PB7/timeline.jsonl`: one poll of the probe's watcher, every 15 s.

## Where the run wrote

| Place | What | By | Lines |
|---|---|---|---|
| craft's worktree, `../craftory-toy-reverse-text` | 9 file-tool writes: `Write` ×2, `Edit` ×7. Four commits | the four agents, by absolute path | events:46, 77, 111, 113, 121, 126, 131, 136, 165 |
| main checkout, working tree | nothing, at 16 polls from the launch to 19:48:51 | | timeline:1–16 |
| main checkout, working tree | 5 paths, by `git pull --ff-only` after the merge | the session, Bash | events:200–201 |
| main checkout, working tree | `.claude/craft-memory.md` and `.claude/craft-metrics.md`, untracked | the session, Bash: a Node script and craft's `emit-metrics.sh` | events:209–210 |
| main checkout, `.git` | craft's ledger under `craft-runs/`, opened then closed. The worktree entry and the branch `feat/reverse-text`, made then removed. Fetched refs | the session, Bash | events:13, 18, 200, 212 |
| main checkout, `.git` | 5 empty `sg-hook-once-<tool use id>` files | a hook of the owner's `security-guidance` plugin, not craft | |
| the job directory, `~/.claude/jobs/92888960/tmp/` | `gate.log`, `pr-body.md`, `save.mjs` | the session, Bash | events:149, 183, 209 |
| `/tmp` | 2 scratch scripts | the designer agent, Bash | events:40, 43 |
| the state directory | `next.md`, `next.prompt`, `status` | craft's `driver-state.sh` | events:212 |
| `.claude/worktrees/` | never made | | timeline:1–20 |

The main checkout before and after, hashed file by file: `HEAD` went from `ae1d708` to
`fb84f8e`, the squash commit of PR #1. Three files changed and two were added, all five from
that commit. Two more files were added, untracked: the two craft files above. The worktree,
its directory and its branch were gone.

## How it ran

The toy repository was made for this probe: one seed commit, pushed. `claude --bg` needs a
trusted directory: the checkout was trusted once in an interactive `claude`, as in PB2.

The launch went through craftory's own `launchSession` (`src/session-host.ts`), from a one-off
Node script outside the repository. The script called `init`, `createStateDir`,
`sessionSettings` and `launchSession`, and built no code of its own beside them. The home and
the state directory were in a scratch directory, outside every repository.

The settings are the value `sessionSettings(home, stateDir)` answers, with four additions made
by hand:

```json
{
  "model": "sonnet",
  "env": { "CRAFTORY_STATE_DIR": "<state dir>", "CRAFT_DRIVER_STATE": "<state dir>" },
  "hooks": { "<event>": [{ "hooks": [{ "type": "command", "command": "<recorder>", "timeout": 10 }] }] }
}
```

- `model`: `launchSession` passes no `--model`, and the owner's default model is `fable`.
- `env.CRAFT_DRIVER_STATE`: the state directory, as the driver contract asks.
- The recorder on 18 more events, the ones PB2 registered and never saw.
- A second hook on `SessionStart`. It wrote the names of the `CLAUDE*` variables it saw, with
  each value in clear or as a hash.

The launch, as `launchSession` issued it, in the toy's main checkout:

```bash
claude --bg --name craftory-toy-T-001-1 --settings '<json>' \
  '/craft:run --policy push=always --policy propose=always --policy integrate=always --policy teardown=always --policy external-send=never T-001'
```

The environment was inherited: the script ran from inside a Claude Code session, with 13
`CLAUDE*` variables set. `claude` was a wrapper that ran the real CLI and kept each stream of
each call in its own file.

The toy manifest keeps a run cheap. It routes every craft agent to Haiku and skips decisions,
review, refactoring, validation, lessons and impact-triage. What ran: workspace, design,
planning, implementation, documentation, propose, integrate. The session cannot be on Haiku:
craft does not support it.

A watcher polled every 15 s: the spend, the session's entry in `claude agents --json --all`,
`git worktree list`, the files of the main checkout changed since the launch, and the state
directory. It was set to stop the session at $6. It never had to.

## Timeline

Times are UTC.

| Lines | Time | What | Detail |
|---|---|---|---|
| | 19:44:55 | launch | `launchSession` returns; the journal holds the session |
| 1–6 | 19:44:56 | `InstructionsLoaded` ×3, `SessionStart`, `UserPromptSubmit`, `UserPromptExpansion` | the slash command, expanded |
| 7–14 | 19:44:59 | resolve | the driver probe answers the state directory; the ledger is opened and the run key printed |
| 16–17 | 19:45:16 | a Bash call denied by a hook | craft's own `PreToolUse` hook; craft issued the call again in another form |
| 18–19 | 19:45:20 | workspace | `git worktree add ../craftory-toy-reverse-text -b feat/reverse-text`, from the main checkout |
| 26–53 | 19:45:29 | design | `craft:designer`; `Stop` at 36 while it runs |
| 63–93 | 19:46:05 | planning | `craft:planner`; `Stop` at 70 |
| 103–145 | 19:46:51 | implementation | `craft:part-implementer`; `Stop` at 110; `npm test` passes 4 of 4 |
| 158–175 | 19:47:27 | documentation | `craft:backlog-ticker` ticks T-001; `Stop` at 170 |
| 186–188 | 19:47:53 | propose | `git push`, then `gh pr create`: PR #1 |
| 190–192 | 19:48:03 | integrate | no check reported on the branch |
| 197–198 | 19:48:32 | merge | `gh pr merge 1 --squash --delete-branch`, from the main checkout: `fb84f8e` |
| 200–201 | 19:48:50 | teardown | worktree and branch removed; `git pull --ff-only` in the main checkout |
| 209–210 | 19:49:02 | memory and metrics | the two untracked files, in the main checkout |
| 212–213 | 19:49:09 | hand-off | ledger closed; `next.md`, `next.prompt`, then `status` |
| 215 | 19:49:17 | `Stop` | the last one |
| 216 | 19:50:17 | `Notification` | `idle_prompt` |
| 217 | 19:51:32 | `SessionEnd` | `reason: other`, on `claude stop 92888960` |

## What the run shows

1. **Claude Code's isolation never came into play.** No `EnterWorktree` call, no
   `.claude/worktrees/` at any of the 20 polls, no refusal in any payload, no
   `PermissionRequest`. The session stayed in the main checkout: the `cwd` and the
   `transcript_path` of all 217 payloads are the ones `SessionStart` gave. PB2's finding 6 does
   not apply to a craft run.
2. **A file tool writes in craft's worktree with no prompt.** The worktree is a sibling of the
   checkout, made by `git worktree add` in a Bash call of the session (events:18). The four
   agents wrote there 9 times, by absolute path. Their payloads still carry the main checkout
   as `cwd`.
3. **The session itself wrote with no file tool.** Its 26 Bash calls did the rest: 24 ran, one
   was denied by a hook (finding 9), one exited non-zero (events:184).
4. **Bash in the main checkout is not guarded here.** Claude Code's docs put the Bash and git
   checks on a session that is "isolated in a worktree", and say a session becomes so "when
   you start it with `--worktree` but not `--tmux`, or Claude moves it with `EnterWorktree`"
   (<https://code.claude.com/docs/en/worktrees.md>, "How Claude Code enforces isolation").
   This session was never that. `git worktree add`, `gh pr merge` and `git pull --ff-only` ran
   from the main checkout with no prompt, under the owner's default mode `auto` (events:18,
   197, 200).
5. **After the merge craft writes in the main checkout.** `git pull --ff-only` brought the
   squash commit. Then craft's `Done` step saved its memory store and appended its metrics:
   `.claude/craft-memory.md` and `.claude/craft-metrics.md`. Both are untracked, and
   `git status` shows them after the run (events:210). craft's run skill says each call after
   teardown runs from the main repository directory.
6. **A turn end is not the end of the run.** `Stop` fired 5 times. Four times an agent was
   still at work: `background_tasks` lists it with `status: running` (events:36, 70, 110,
   170). The agent's return starts the next turn as a `UserPromptSubmit` that holds its report
   (events:55, 94, 147, 176). The `status` file was written by 19:49:10 (events:213), 7.7 s
   before the last `Stop` (events:215).
7. **`SubagentStart` and `SubagentStop` name the agent**: `craft:designer`, `craft:planner`,
   `craft:part-implementer`, `craft:backlog-ticker` (events:28, 53, 65, 93, 105, 145, 159,
   175). The `agent_transcript_path` of `SubagentStop` is on the disk, under
   `<full id>/subagents/`. No `SubagentStop` with an empty `agent_type` followed a `Stop`,
   unlike PB2's finding 8.
8. **`CwdChanged` fires when a Bash call of the session moves into the worktree**: 6 times,
   `old_cwd` the main checkout, `new_cwd` the worktree (events:58, 98, 150, 180, 187, 191).
   The payload's own `cwd`, and that of every later event, stays the main checkout.
9. **A call denied by a `PreToolUse` hook fires `PreToolUse` and no result event**: no
   `PostToolUse`, no `PostToolUseFailure`. `PostToolBatch` holds the hook's text as the tool's
   response (events:16–17).
10. **`PostToolUseFailure` fires on a Bash call that exits non-zero**, with the output as
    `error` (events:184).
11. **The run asked nothing.** With the four `always` flags craft pushed, opened PR #1, merged
    it and removed its worktree. The only `Notification` is `idle_prompt`, 60.1 s after the
    last `Stop` (events:216).
12. **`UserPromptExpansion` fires for the slash command**, with `expansion_type:
    slash_command`, `command_name: craft:run`, `command_source: plugin` and the flags in
    `command_args` (events:6).
13. **The listing follows the events**: `state: working`, `status: busy` at each of the 17
    polls before the last `Stop` (timeline:1–17); `state: done`, `status: idle` at the next
    poll, 4 s after it (timeline:18). After `claude stop` the entry holds `state: done`, and
    no `status` and no `pid`.

## The launch, for F-005

R-044 took the two shapes from the docs. Both hold on 2.1.354.

| Point | Seen | Payload |
|---|---|---|
| stdout of `claude --bg` | `backgrounded · 92888960 · craftory-toy-T-001-1`, then four indented help lines; 234 bytes | `PB7/launch.stdout` |
| stderr of `claude --bg` | `Starting background service…`, 31 bytes: the service was not running | `PB7/launch.stderr` |
| exit code, duration | 0, after 0.89 s | |
| `claude agents --json --all`, called by `launchSession` right after | answered in 0.09 s and listed the session, with its `sessionId` | below |
| the journal | one `session` event, with the name, the short id and the full id | below |
| the model | `claude-sonnet-5-6`, from the `model` key of the inline settings | events:7 |

The listing entry, 0.1 s after the launch returned:

```json
{"pid":67313,"id":"92888960","cwd":"/Users/scolladon/workspace/perso/craftory-toy","kind":"background","startedAt":1797882295834,"sessionId":"92888960-f013-44c9-bd13-e2044a7c97b9","name":"craftory-toy-T-001-1","status":"idle","state":"working"}
```

The journal line:

```json
{"kind":"session","name":"craftory-toy-T-001-1","shortId":"92888960","fullId":"92888960-f013-44c9-bd13-e2044a7c97b9","at":"2026-12-21T19:44:55.994Z"}
```

The inherited environment (R-048). The launcher's variables against those a hook of the
launched session saw at `SessionStart`:

| Variable | Launcher | Launched session |
|---|---|---|
| `CLAUDE_CODE_SESSION_ID` | the launcher's id | its own id |
| `CLAUDE_CODE_MESSAGING_SOCKET`, `CLAUDE_CODE_MESSAGING_TOKEN`, `CLAUDE_CODE_CHILD_NOTES_DIR`, `CLAUDE_PID` | set | set, to other values |
| `CLAUDE_CODE_SESSION_ATTENDED` | `1` | `0` |
| `CLAUDE_CODE_BRIDGE_SESSION_ID`, `CLAUDE_CODE_EXECPATH` | set | absent |
| `CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`, `CLAUDE_EFFORT` | `1`, `1`, `cli`, `0`, `xhigh` | the same values |
| `CLAUDE_JOB_DIR`, `CLAUDE_PROJECT_DIR`, `CLAUDE_ENV_FILE`, `CLAUDE_CODE_HOST_SHORT_TEMP_DIRS` | absent | set |
| `CRAFT_DRIVER_STATE`, `CRAFTORY_STATE_DIR` | absent | the state directory |

No value that names the launcher's session reached the launched one, and the launch worked.
Five variables hold the same value on both sides. This run cannot tell whether they were
inherited: no launch from a clean environment ran beside it. `CLAUDE_EFFORT` read `xhigh`
while every payload says `effort.level: medium`. Nothing seen in the run changed because of
them: craft found its state directory, and its `$CLAUDE_CODE_SESSION_ID` was the session's own.

## The transcript and the state directory, for F-006

- **One transcript path for the whole run**:
  `~/.claude/projects/-Users-scolladon-workspace-perso-craftory-toy/<full id>.jsonl`, the path
  `SessionStart` gave. The agents' transcripts are beside it, under `<full id>/subagents/`.
- **The run key is on one transcript line**, in the `tool_result` of the Bash call that ran
  `run-ledger.sh open`. It opens the result's text, and the rest of that call's output follows:
  `reverse-text@2026-12-21T19:45:12Z /Users/scolladon/workspace/perso/craftory-toy/.git/craft-runs/reverse-text.md`.
- **The fixture** is `PB7/transcript-run-key.jsonl`: transcript lines 87 and 96 of 464,
  untouched. Line 1 is the `assistant` entry with the `tool_use`. Line 2 is the `user` entry
  with the `tool_result`: the key is in `message.content[0].content` and in
  `toolUseResult.stdout`. The recorded events hold the same text (events:14,
  `tool_response.stdout`).
- **The settings env reached the Bash tool and the hooks.** `driver-state.sh active` printed
  the state directory and exited 0 (events:8). No variable was exported by the launcher.
- **The state directory at the end** is in `PB7/state/`: `status` holds
  `FINISHED https://github.com/scolladon/craftory-toy/pull/1`, `next.prompt` holds
  `/craft:run T-002`, `next.md` holds the rationale.

## Spend

| Model | Message ids | Cache read | Cache write | Output | Cost |
|---|---|---|---|---|---|
| Sonnet 5.6, the session | 31 | 3,287,546 | 136,778, 1 h | 15,619 | $1.03 |
| Haiku 5.5, four agents | 29 | 464,398 | 85,957, 5 min | 17,548 | $0.02 |

Total: **$1.06**. The figure is the session's own: its transcript ends with a `cost-state`
entry, `totalCostUSD: 1.0565`, with the tokens per model above. A sum over the five
transcripts at the list prices of 2026-12-21, each message id counted once, gives $1.0563.
From the launch to the `status` file: 4 min 15 s.

## Registered and never fired

Of the 18 events added by hand, four fired: `UserPromptExpansion` once, `SubagentStart` 4
times, `CwdChanged` 6 times, `PostToolUseFailure` once. The other 14 did not: `Setup`,
`PermissionDenied`, `TaskCreated`, `TaskCompleted`, `StopFailure`, `Interrupt`, `TeammateIdle`,
`ConfigChange`, `DirectoryAdded`, `PreCompact`, `PostCompact`, `PostModelSwitch`,
`Elicitation`, `ElicitationResult`.

Of the 11 events `sessionSettings` registers, ten fired. `PermissionRequest` did not.

`WorktreeCreate` and `WorktreeRemove` were not registered, as in PB2.

## Limits

- One run, one machine, one item, the owner's default mode `auto`.
- The manifest skips six phases. No question was asked and no two agents ran at once.
- The toy repository has no CI: integrate had no check to wait for.
- The session never called a file tool on a path of the main checkout. The refusal PB2 saw
  (auto:11) was not put to the test again.
- No launch from a clean environment ran beside this one.
- The home and the state directory were under `/private/tmp`.
- The CLI updated itself from 2.1.353 to 2.1.354 seven minutes before the launch. The docs
  were read on 2.1.353.
- In `PB7/events.jsonl` the author's address in six `Author:` lines of `git show` output is
  replaced by `<email>`. Nothing else was changed.
