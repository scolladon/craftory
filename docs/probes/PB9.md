# PB9 — a question left unanswered for 20 h under Remote Control

Verdict: **pass**. Two sessions each held a question for 20 h 07 min. Both were answered from the
phone, and both runs went on, in the same process and under the same session id.

Run from 2026-12-28 01:58 to 22:08 UTC (02:58 to 23:08 in Paris). Claude Code 2.1.358 on macOS
(Darwin 27.3.0), craftory at `913d29b`. Two plain sessions on Sonnet 5.6, in the toy checkout. No
craft run. Spend: $0.75.

```text
 01:58:59                                                 22:06   (UTC)
 question ─────────────── 20 h 07 min ──────────────────► answer ─► next step ─► Stop
              41 restarts of the supervisor                 from the phone
              2 sessions adopted each time
```

## Proof

`a:n` and `b:n` are lines of `PB9/events-a.jsonl` and `-b`, the recorder's events.

| | A, fruit | B, metal |
|---|---|---|
| Question, `PreToolUse` | 01:58:59.294 (a:9) | 01:58:59.523 (b:9) |
| Answer, `PostToolUse` | 22:06:42.103 (a:12) | 22:06:18.954 (b:12) |
| **Gap** | **20 h 07 min 43 s** | **20 h 07 min 19 s** |
| Choice, in `tool_response.answers` | Apple | Iron |
| Next step, with the choice in the command | 1.6 s later (a:14) | 2.7 s later (b:14) |
| `Stop` | a:17 | b:17 |
| Process, from launch to stop | 42656 | 42657 |

- **From the phone.** The owner gave both answers there, and saw a push arrive at the launch. This is
  the owner's word: no event says where an answer comes from.
- **The run used the answer.** Each session wrote its choice to a file, `after Apple` and `after Iron`,
  then ended its turn.

## Conditions

One sample a minute, 1207 in all, none more than 62 s after the one before.

| Condition | During the wait |
|---|---|
| Sleep of the Mac | none: no gap in the samples, `caffeinate -is` held it awake |
| Network, power | up and on AC in every sample |
| Reboot | none |
| CLI | 2.1.358 in every sample |
| Supervisor | restarted 41 times |

## What the run shows

1. **A pending question has no time limit below 20 h.** Nothing expired, and nothing asked again.
2. **The question outlives the supervisor.** It restarted about every 30 minutes, with the cause
   `upgrade`: the date of the CLI's binary had changed, its version had not. Each time the new one
   logged `adopted=2 respawned=0 dead=0` (`PB9/supervisor.log`).
3. **The wait is silent.** Between the `Notification` 6 s after the question (a:11, b:11) and the
   answer, no hook fires.

## What it means for the items

- **ASK-3** holds for a wait of 20 h on a Mac that stays awake. No PRD change.
- **F-033**: an ask stays pending until an event records the answer. That event came after 20 h, as
  it does after a minute.

## How it ran

`PB9/launch.ts`, a one-off script outside the repository, launched each session through
`launchSession` (`src/session-host.ts`), with a home and state directories of the probe's own. Remote
Control was on by the owner's setting `remoteControlAtStartup`, with no flag at launch. The variables
`CLAUDE*` and `ANTHROPIC*` were removed from the environment first.

The prompt asked for one line in a file, one `AskUserQuestion`, one line with the answer, then the end.
The question itself said not to answer before 23:05 in Paris. `PB9/watch.sh` ran beside, outside any
session.

At the end both sessions were stopped. The toy, and the project list, journal and CLI check of the
real craftory home, were the same as before the launch.

## Spend

| Session | Cost |
|---|---|
| A | $0.38 |
| B | $0.38 |

The figures are `totalCostUSD` of each transcript, read after the stop.

## Files

- `PB9/steps.jsonl`: what the launch script did and saw.
- `PB9/events-a.jsonl`, `-b`: every recorded event of each session.
- `PB9/watch.jsonl`: 124 of the 1207 samples: the first, the last, each change, and one in ten with
  the listing of the sessions.
- `PB9/supervisor.log`: the starts, stops and adoptions, from the CLI's daemon log.
- `PB9/launch.ts`, `PB9/watch.sh`: the two scripts, the first reformatted by the linter.

The home path is replaced by `~`, the probe's directory by `<probe>`, the user name in a directory
name by `<user>`.

## Limits

- One machine, one CLI version, one model, one wait of each session.
- The Mac was awake and online throughout. A sleep, a loss of network or a reboot was not tried; the
  reboot is PB4.
- The supervisor restarted on the same version. A real change of version was not tried.
- `AskUserQuestion` only. A permission prompt was not left waiting.
