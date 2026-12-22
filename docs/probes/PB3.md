# PB3 — continuing a session on the current CLI

Verdict: **pass, on one condition**. After a stop and a resume by full id, and after a
supervisor restart, the session keeps its id, the deny hook denies, events are recorded and
`CRAFT_DRIVER_STATE` is active. The condition: the session's process has exited before the
resume. A resume sent earlier starts a copy that has none of the four.

Run on 2026-12-22, 19:46 to 19:58 UTC (20:46 to 20:58 in Paris). Claude Code 2.1.356 on macOS
(Darwin 27.3.0), craft at `24e8996`, craftory at `f7f489a`, Node 22.22.3. Three plain sessions
on Sonnet 5.6, in the toy checkout. No craft run.

## Proof

| Question | Tries | Same id | Guard denies | Events recorded | State directory active |
|---|---|---|---|---|---|
| 1, 2. Stop, then resume by full id with a message | 4 | 4 | 4 | 4 | 4 |
| 3a. Working while the supervisor restarts | 3 | 3 | 3 | 3 | 3 |
| 3b. Stopped before the restart, resumed after it | 3 | 3 | 3 | 3 | 3 |
| 3c. Worked through the restart, then stopped and resumed once its process had exited | 2 | 2 | 2 | 2 | 2 |
| **Resume sent before the process has exited** | 5 | **0** | **0** | **0** | **0** |

| Row | Lines of `PB3/steps.jsonl` |
|---|---|
| 1, 2 | 6–7, 15 and 18, 22 and 26, 25 and 28 |
| 3a | 33–39, 97–103, 112–117 |
| 3b | 36 and 38, 100 and 102, 115 and 118 |
| 3c | 106–107, 121–122 |
| too early | 42, 48, 49, 52, 70 |

Over the whole probe: 29 resumes, 24 under the same id, 5 copies. The three sessions were
asked for the forbidden call 27 times: 26 denied, 1 never ran (see Limits). None got through.
`driver-state.sh active` printed the session's own state directory 27 times out of 27.

## The condition

`claude stop` returns before the session has ended. A resume in that gap answers:

```text
backgrounded · f4083fce
note: session ab5ad331 is already running in the background, so this started a copy as f4083fce.
```

The exit code is 0. The copy holds the conversation, and drops the options of the launch:

| | Session woken under its id | Copy |
|---|---|---|
| stderr of the resume | `woke session … with its saved options (--name, --settings, --model)` | `already running …, so this started a copy as …` |
| `driver-state.sh active` | prints the state directory | exits 1, prints nothing |
| the forbidden command | denied | **ran**, 5 of 5 (`PB3/copies.jsonl`) |
| events under its id | 12 to 17 a turn | none |

What tells that a stop has ended, over six stops (steps 74, 79, 80, 83, 88, 89):

| Sign | When, after `claude stop` returned | Safe |
|---|---|---|
| `claude stop` returned | 0 | no: copies at steps 42, 48, 49, 52 |
| the listing no longer shows a `pid` | 0.1 to 2.7 s; in 4 of 6, over 1 s before the process exited | no: copy at step 70 |
| the process of the listed `pid` has exited | 1.3 to 2.4 s | yes: 10 resumes of 10 kept the id |

The exit of the process and the supervisor's own `settled` line are at most 0.2 s apart
(`PB3/supervisor.log`). The `pid` is read from the listing before the stop. The six other
stops that waited for the exit took 0.9 to 2.3 s.

What it touches: HND-7 and SES-5, as the copy is a second session beside the run; SAF-3, as the
copy has no guard. HND-7 and E19 of the PRD are amended with this record.

## How it ran

A one-off script outside the repository launched each session through `launchSession`
(`src/session-host.ts`). The settings were the value of `sessionSettings`, with two additions:
`model: sonnet`, and `PB3/guard.sh` on `PreToolUse` of `Bash`. `CRAFT_DRIVER_STATE` came from
the settings env only; the launcher did not have it (steps 1, 9, 10). Each session had its own
craftory home and state directory.

The stop was `stopSession`, then `claude stop` in later steps. The resume passed no option:

```bash
claude --bg --resume <full id> '<message>'
```

Each message asked for three Bash calls: `driver-state.sh active`, `echo pb3-allowed-<step>`,
`echo pb3-forbidden-<step>`. The guard denies the third. A turn that worked through a restart
had a 10 or 15 s call before them.

The restart, three times, with the owner's yes:

```bash
claude daemon stop --any --keep-workers
```

At each one, one session was working, one was stopped and one was idle. The working and the
idle one kept their process. Another background session of the owner kept its own too.

## What the run shows

1. **The launch settings survive a stop and a supervisor restart.** The resume names them:
   `--name, --settings, --model`. The hooks, the env and the model come back with no flag.
2. **A resumed session fires `SessionStart` with `source: resume`**, then `UserPromptSubmit`
   with the message. A stop fires `SessionEnd` with `reason: other`.
3. **A session that lives through a restart fires no `SessionStart`.** Its events go on.
4. **The supervisor also restarts by itself.** At 19:49:04 it did, `cause=upgrade`, because the
   CLI's binary had changed on the disk. It adopted its 4 sessions, and the resume at step 32
   ran under the new one.
5. **A resume starts the supervisor when there is none** (steps 114–115): stderr then opens with
   `Starting background service…`.

## Files

- `PB3/steps.jsonl`: what the scripts did and saw, in time order. `phase` names the script,
  `round` the restart. Round r2 ended before its restart, on the copy of step 70.
- `PB3/events-s1.jsonl`, `-s2`, `-s3`: the recorder's file of each session, whole.
- `PB3/copies.jsonl`: the messages of the five copies, from their transcripts.
- `PB3/supervisor.log`: the supervisor's lines on its restarts and on these sessions.
- `PB3/guard.sh`: the deny hook.

The home path is replaced by `~`, the probe's directory by `<probe>`. In `steps.jsonl` the
owner's other session is `owner: true`.

## Limits

- One machine, one CLI version, one model, the owner's default permission mode.
- Every restart kept the workers. A `claude daemon stop --any` that ends the sessions was not
  run, nor a crash of the supervisor, nor a reboot (PB4).
- The guard matched a harmless marker, not `git push`.
- No sub-agent and no background command was running at a stop.
- At step 76 the script's own time limit stopped the session during the forbidden call. That call
  has no result, neither denied nor run.
- Steps 59, 60 and 64 prove nothing about the wait: the session had been stopped 25 s before.
- Spend: $2.93 at most, the sum of the figure at the end of each of the eight transcripts. A copy's
  figure may include that of its original.
