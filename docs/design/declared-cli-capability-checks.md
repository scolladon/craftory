# Design — declared-cli-capability-checks

> Brief: F-031 (SES-7). craftory declares the CLI versions it was tested on, and checks what it needs from the CLI: background launch, the listing's fields, hook events, settings that reach the session and survive a resume.
> A failed check refuses the start. An untested version warns and starts.
> Status: self-reviewed ×2

## Context

- **What exists.** `craftory preflight` checks Node, trust, the remote, the engine, the manifest and the approvals (`src/preflight.ts`). It starts no session. `start` runs none of it (R-252).
- **What is missing.** Nothing reads the version of the CLI. If hooks stop running, the guard, the recorder and the cap stop with them, and nothing says so.
- **The CLI moves under a run.** It updated itself seven minutes before the launch of PB7, and during PB3, where the supervisor restarted with `cause=upgrade`.
- **Rulings kept.** R-010 (the journal is the state), R-050 and R-255 (no trust check at a launch), R-054 (craftory passes no model), R-118 (a halt is the standing of an item), R-140 (a copy is stopped), R-149 (an open run is adopted), R-200 (`sessionSettings` holds the recorder and the guard only).
- **Rulings narrowed.** R-252 and R-253, in part: C1 and C8.
- **Lessons used.** 001: the probe takes seconds, so the last checks of a launch come after it. 002: each fix is written for its state, and what was not tried is said.

## Requirements

1. R1. Before each launch, `start` knows that the installed version passed the five checks. A version with no pass is checked then.
2. R2. A failed check launches nothing, tells the problem and the fix, and exits 1.
3. R3. A failed check never leaves a live run with nobody to watch it.
4. R4. A version that is not declared warns, and is checked like any other. If it passes, the item starts.
5. R5. `craftory preflight` runs the checks each time. A failure is one more row. A warning alone exits 0.
6. R6. When the checks pass, they cost no token.

## Design

```
 before each launch of start                     craftory preflight
        │                                                │
 claude --version (10 ms)                                │  each time
        │                                                │
 passed before, on this version? ──yes──► launch         │
        │ no                                             │
        ▼                                                ▼
 ┌──────────────── one background session, 5 to 9 s, 0 tokens ───────────────┐
 │ --bg ─► listed ─► prompt blocked by a hook ─► stop, exit ─► --bg --resume │
 │  (1)     (2)       (3) event  (4) env                        (5) again    │
 └───────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
                     <home>/cli-check.json: the version, and the failure if any
        │                                                │
 pass ─► launch                                  pass ─► nothing printed
 fail ─► halted, exit 1, nothing launched        fail ─► the problem and its fix, exit 1
```

### An example

The CLI went from 2.1.358 to 2.1.359 while `start` was building T-004. The new one passes. One line, and T-005 is launched:

```
claude 2.1.359 is not a version craftory was tested on: 2.1.356, 2.1.358
```

Had hooks stopped running, T-005 would not be launched:

```
toy is halted: claude 2.1.359: no hook event of a background session was recorded
  ends with: remove allowManagedHooksOnly and disableAllHooks from the managed settings of this machine, or install a tested version: …
Error: toy is halted: claude 2.1.359: no hook event of a background session was recorded
```

T-004 is done. Once the CLI is fixed, `craftory start` checks again and goes on with T-005.

### The probe session, measured on CLI 2.1.358

Measured on 2026-12-27 in the toy checkout, on Haiku, three rounds. A `UserPromptSubmit` hook of the inline settings answers `{"decision":"block","reason":"…"}`. The prompt stops before the model is called.

```
 launch --bg ─► SessionStart, UserPromptSubmit (blocked) ─► claude stop ─► pid exits
      ─► --bg --resume <full id> ─► SessionStart, UserPromptSubmit (blocked) ─► claude stop
```

| Point | Seen, 3 rounds of 3 |
|---|---|
| Full id and short id after the resume | The same |
| stderr of the resume | `woke session <id> with its saved options (--name, --settings, --model)` |
| The hook after the resume | It fired again, with the `env` of the inline settings |
| Both events there | Within 1.2 s of the answer of the launch |
| `claude stop` returned | After 0.5 to 0.6 s |
| The process exited | 0.7 to 1.2 s after that |
| The resume answered | After 0.45 to 0.65 s |
| A whole round | About 9 s with margins, about 5 s without |
| The transcripts | There, with no usage line. `cost-state`: `totalCostUSD` 0, `modelUsage` `{}` |
| `source` of `SessionStart` after the resume | `startup`, **not** `resume`: a blocked prompt is not kept. PB3 saw `resume` after a real turn |
| What is left | The transcript, and a listing entry with `state: stopped` |

The listing entry of the live session holds `pid`, `id`, `cwd`, `kind: background`, `startedAt`, `sessionId`, `name`, `status: idle` and `state: working`. Once stopped it has no `pid` and no `status`.

- So the checks do not read `source`. They count the prompts: one after the launch, two after the resume.
- The exit code 2 of a hook is documented as the same block. It was not measured, and is not used.
- `claude --version` prints `2.1.358 (Claude Code)`. Three calls took 0.10, 0.01 and 0.00 s.

### The checks and their fixes

Each wait is 40 looks at most, 250 ms apart. The first check that fails ends the probe.

| # | Check | Passes when | Problem | Fix |
|---|---|---|---|---|
| 1 | Background launch | `claude --bg` exits 0 and gives a short id | `claude starts no background session: <its text>` | `do what this text says, or <install>` |
| 2 | The listing's fields | The entry with this `id` has `name`, `sessionId` and `pid` | `claude agents does not show the name, sessionId and pid of a session: <the entry, or none>` | `<install>` |
| 3 | Hook events | The recorder wrote one `UserPromptSubmit` of this full id | `no hook event of a background session was recorded` | `remove allowManagedHooksOnly and disableAllHooks from the managed settings of this machine, or <install>` |
| 4 | Settings reach the session | The hook saw `CRAFT_DRIVER_STATE` with the directory of this probe | `the env of the inline settings does not reach a session` | `<install>` |
| 5 | They survive a resume | After the stop, the exit and the resume, 3 and 4 hold twice, under the same full id | `the settings of a session do not survive its resume` | `<install>` |

`<install>` is one text, with the last declared version:

```
install a tested version: claude install 2.1.358, or npm install -g @anthropic-ai/claude-code@2.1.358 when npm installed it; DISABLE_AUTOUPDATER=1 in the env of ~/.claude/settings.json keeps it
```

- Check 2 needs only what craftory reads: `id`, `name`, `sessionId`, `pid`. `status` and `state` decide nothing (R-128). A listing that prints nothing (E21) is looked at again.
- A resume that starts a copy fails check 5 with no code of its own. `resumeSession` stops the copy (R-140), and a copy has no hook and no event (PB3), so the count stays at one.
- The settings file of a project cannot turn the hooks off: the inline `disableAllHooks: false` ranks above it (R-203). By the docs of Claude Code, managed settings still can. That is why fix 3 names them first.
- In an untrusted directory, check 1 fails with ``Workspace not trusted. Run `claude` in … once``. No session starts. In `preflight` it comes beside the trust row: both fixes are the same.
- The install commands come from `claude install --help` and from the setup page of the docs. They were not run, and neither was fix 3.

### The settings of the probe

```ts
// src/session-settings.ts, new. sessionSettings does not change.
export const probeSettings = (directory: string): SessionSettings
```

It is `sessionSettings(directory, directory, [])`, with one more hook on `UserPromptSubmit`:

```sh
printf '%s\n' "$CRAFT_DRIVER_STATE" >> '<directory>/seen'; printf '%s' '{"decision":"block","reason":"craftory checks the CLI"}'
```

- The recorder on the same event proves check 3. The file `seen` proves check 4.
- The recorder and the guard run from a copy, as in a real launch: `copyHooks(directory, directory)`.
- No approval is given: if a model ran, the guard would deny each action that needs one.
- No new entry and no new hook file: a hook copy holds the same files.
- **Not measured:** the recorder and the block as two hooks of one event. The docs say that the hooks of an event run in parallel, and PB14 saw three on one event all run.

### Where it writes

One directory of `~/.craftory-runs`, made as the state directory of a run. It is also the home that the probe gives to `stopSession`, `resumeSession` and the recorder:

```
~/.craftory-runs/run-x1y2z3/
  journal     stop, resume, stop
  events      SessionStart, UserPromptSubmit, …
  seen        one line for each prompt
  hooks/      the hook copy
~/.craftory/cli-check.json     {"version":"2.1.359"}   or   {"version":…,"failure":{"problem":…,"fix":…}}
```

- The real journal gets no line of the probe. Its sequence numbers, `lastHandOff` and `spendOf` see nothing. `spendOf` throws on a `session` line with no launch line.
- The directory stays, as the one of a run does. After a failure it is the evidence.
- `cli-check.json` holds the last check only. A pass on the installed version is used again. A failure is replaced by the next check.

### What a failure can cost

A pass costs 0 tokens. The failure looked for costs some: with no hook, nothing blocks the prompt.

| What fails | What reaches the model | Bound |
|---|---|---|
| 1, 2, 4 | Nothing: no session, or the hook still blocks | |
| 3 | One prompt of a few words | One turn. The session is stopped after about 10 s |
| 5 | The same prompt, once, on the resume | One turn. A copy is stopped at once |

- The first turn of two toy sessions held 46,346 and 74,492 tokens, most of it context (`docs/probes/F-021/transcripts`). The turn of a probe is of that order.
- **No cap sees the turn of check 3**, in any home. The meter finds a transcript by an event of a hook (`transcriptOf`), and here no hook runs. So the bound is the stop, not a cap.
- `init` and `policy` already print this limit: a cap does not see a session with no transcript (R-244).
- Each `start` tries again, for one turn at most. A refused `start` ends, so nothing repeats by itself.
- The probe uses the model of the owner's settings (R-054).

### Which versions are declared

What each record shows for the four capabilities of the brief:

| Version | Record | Launch | Listing | Hook events | Settings reach | Survive a resume | Declared |
|---|---|---|---|---|---|---|---|
| 2.1.330 | The other binary of the machine of F-008. No session ran on it | – | – | – | – | – | no |
| 2.1.353 | PB2 | yes | `status` and `state` only | yes | yes | – | no |
| 2.1.354 | PB7 | yes | yes | yes | yes | – | no |
| 2.1.355 | F-008 | yes | yes | yes | yes | – | no |
| 2.1.356 | PB3, PB12 | yes | yes | yes | yes | yes | **yes** |
| 2.1.357 | R-146: a repeated `claude stop` on one session, and a read of the listing | yes | yes | – | – | – | no |
| 2.1.358 | PB14, F-021 (two resumes), and the measurement above | yes | yes | yes | yes | yes | **yes** |

```ts
export const TESTED_VERSIONS = ['2.1.356', '2.1.358'];
```

- It is a list. A range would declare 2.1.357, on which no resume was recorded.
- R-146 cites 2.1.357 for one fact, the exit code of a second `claude stop`. That stays true, and declares nothing.
- A version joins the list by a commit, once `craftory preflight` passed on it.

### The code

```ts
// src/cli-check.ts, new
export type Cli = { readonly claude: string; readonly home: string; readonly project: Project };
export type CliCheck = { readonly version: string; readonly failure?: Failure };

export const TESTED_VERSIONS: readonly string[];
export const versionOf = (claude: string): string               // a query: `unknown` when it gives none
export const untestedWarning = (claude: string): string | undefined
export const lastCheck = (home: string): CliCheck | undefined   // a query
export const checkCli = async (cli: Cli): Promise<void>         // a command: the probe, then cli-check.json
```

`checkCli` reads the version first. An update during the probe is then seen at the next launch.

```ts
const probe = async (cli: Cli, directory: string): Promise<Failure | undefined> => {
  …
  const shortId = startSession(launch);          // its error becomes failure 1
  try {
    return await firstFailure(session);          // 2, 3, 4, stop, exited(pid), resumeSession, 5
  } finally {
    stopSession(claude, directory, { path, shortId }, 'check');
  }
};
```

The last stop comes on a session that may be stopped already: a second `claude stop` exits 0 (R-146).

| File | Change |
|---|---|
| `src/session-host.ts` | `startSession(launch)` is taken out of `launchSession`: it runs `claude --bg` and answers the short id. As it is, `launchSession` throws when the listing lacks a field, with a live session and no id to stop it by. `listedAs(claude, shortId)` reads one entry |
| `src/session-settings.ts` | `probeSettings` |
| `src/state-dir.ts` | `newStateDir(home)` moves here from `src/start.ts` |
| `src/journal.ts` | `check`, a cause of a stop and of a resume. Only the journal of a probe holds it |
| `src/start.ts` | `refuseFailingCli`, called at four places, and the warning |
| `src/cli.ts` | `runPreflight` prints the warning and the failures of `failuresOf`, then runs the probe |

`src/preflight.ts` does not change: `failuresOf` stays synchronous, and its tests stay as they are.

### In `start`

```ts
const refuseFailingCli = async ({ claude, home, project }: Ordered): Promise<void> => {
  const last = lastCheck(home);
  if (last?.version === versionOf(claude) && last.failure === undefined) return;
  await checkCli({ claude, home, project });
  const failure = lastCheck(home)?.failure;
  if (failure === undefined) return;
  // tell the halted state, then throw
};
```

| Launch | Where the check comes | Why there |
|---|---|---|
| An item | In `buildFrom`, first in each turn of the loop | `refuseToLaunch` comes after it, and looks again at the other starts and at the orders |
| A cleanup | In `cleanUp`, when leftovers are found, before the stop of the old session | The leftovers are read again after it, then `refuseBuilding` |
| A resume after a crash | In `handedOff`, before `resumeRun` | `resumeRun` reads the run again |
| The resume of a retry | First in `carryOutRetry`, then `refuseReplaced` | The status of the run is not removed yet. A newer start may have resumed the run during the probe |

**An open run.** `start` adopts a live run before any check, and watches it with its cap. A check comes only when a session must be launched:

| State when the check fails | What is left |
|---|---|
| Between two items | No open run |
| Before a cleanup | The item is done or discarded, and its leftovers wait. The next `start` cleans |
| The session crashed, dead for over 90 s | The run is open, and its session is dead: it spends nothing. The next `start` adopts it and resumes it |
| A retry | Its line is in the journal and nothing was touched. The next `start` carries it out |
| Nothing to launch | No check. `start` tells the state and exits 0, as today |

**The refusal.** `tell` prints and journals one `state` line, `halted`, whose `endedBy` is the fix. Then `start` throws. There is no `halted` event: it belongs to an item, and only an order on that item ends it (R-118). `heldState` does not read `state` lines, so nothing locks the project.

**The warning.** One line just before the launch of each item, when the version is not declared. A cleanup and a resume print none.

### In `preflight`

- It runs the probe each time, even with a pass in `cli-check.json`. It is the way to ask for a new check, for instance after a change of the managed settings. Its failure replaces the pass, so the next `start` checks again.
- The warning and the other rows are printed before the probe. An error there hides none of them.
- A failure of the probe is one row and counts as one.
- A sound project on an undeclared version prints the warning alone and exits 0.
- It now starts a session and writes in the home. R6 of the design of F-030 no longer holds.

### Two checks at once

Two starts of two projects, or a `start` and a `preflight`, can check the same new version together. Each has its own directory, and finds its session by its short id. Both write the same version in `cli-check.json`, and the last one wins. There is no lock.

### The limits

- `claude --version` is the binary on the `PATH`. The supervisor that runs a session can be older for a moment after an update.
- The version can change between the check and the launch.
- A pass holds for all projects. It is asked in the checkout of the project that needed it first.
- A block that no longer blocks is not seen: the five checks pass, and each probe costs up to two turns.
- A hook of the owner that holds the start of a session for over 10 s fails check 3. The next `start` tries again.
- `exited` has no limit, as for a run: a session that never exits keeps the probe waiting.
- A `claude --resume` that exits with an error throws its own error, not row 5. Nothing is launched.
- During the check before a resume, the supervisor may restart the dead session. The resume is then a copy, which is stopped (R-140).
- Each probe leaves one stopped session, `<project>-check-1`, in `claude agents`.
- A write of `cli-check.json` cut in the middle makes the next read throw. Removing the file is enough.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What `start` runs of preflight | (a) The checks of the CLI only, before each launch · (b) The whole preflight · (c) Nothing: it reads the result of the command | (a) | The brief says that a failed check refuses the start. That supersedes R-252 for these checks alone: the six others stay a command. (b) reopens R-050 and adds 1.5 s. With (c) nobody checks a CLI that updated itself in the loop. The cost: 10 ms for each launch, and 5 to 9 s once for each version. Trade-off: preflight-at-start -> cli-checks-only. Basis: BRIEF(A failed check refuses to start), R-050 |
| C2 | Where in `start` | (a) Before each launch: item, cleanup, resume, retry · (b) Once, before the open run is adopted · (c) Once, after it is settled | (a) | (b) leaves a live run with no watcher and no cap when the check fails. (c) misses an update in the loop, as those of PB3 and PB7, and a resume by a new CLI, where a lost setting means no guard. The cost: a failure can stop a loop between two items. Trade-off: check-of-the-cli -> before-each-launch. Basis: R-149, LESSON(001), PROBE(PB3, PB7) |
| C3 | When the real session runs | (a) Once for each version in `start`, each time in `preflight` · (b) Before each launch · (c) In `preflight` only | (a) | (b) adds 5 to 9 s and a stopped session to each item, for a CLI that did not change. With (c) a new version seen by `start` alone is never checked. The cost: a change of the machine under the same version is seen by `preflight` only. Trade-off: rate-of-the-cli-probe -> once-per-version. Basis: BRIEF(Preflight runs the capability checks), DOCTRINE(D-1) |
| C4 | Where the result is kept | (a) A file in the home, `cli-check.json`, with the last check only · (b) A journal event · (c) The directory of the probe | (a) | It is a fact of the machine that a few seconds find again, not the state of a project. Lost, it costs one check. (b) keeps a history that no code reads, on a line that belongs to no project. The cost: one more file in the home. Trade-off: result-of-the-cli-probe -> file-in-the-home. Basis: PRECEDENT(trace-patterns-setting, R-204), PRECEDENT(field-no-code-reads, R-113) |
| C5 | A failed check, next time | (a) Tried again · (b) Refused from the file until the version changes | (a) | The cause may be a managed setting, trust or a slow machine, and the version does not change when these are fixed. (b) would need a command to forget it. The cost: up to one turn for each new try. Trade-off: failed-cli-probe -> tried-again. Basis: LESSON(002), DOCTRINE(D-1) |
| C6 | Which cap holds the probe | (a) None: the prompt is blocked, and the session is stopped after about 10 s · (b) `system-cap`, by lines in the real journal · (c) No real session | (a) | BUD-5 wants every session seen by a cap. When hooks run, the probe costs 0. When they do not, no event gives the transcript, so (b) sees nothing either. (c) cannot prove hooks nor a resume, which SES-7 asks for. A session whose spend is unknown already goes on under a cap. The cost: one turn, of the order of 50,000 to 75,000 tokens, on a failure. Trade-off: cap-of-the-cli-probe -> bounded-by-its-stop. Basis: PRECEDENT(unknown-spend-at-a-cap, R-242), PRD(SES-7), the measurement above |
| C7 | Which versions are declared | (a) The list of those where all the capabilities were seen: 2.1.356, 2.1.358 · (b) Each version a probe ran on · (c) A range from 2.1.353 | (a) | On 353 to 355 no session was resumed. (b) and (c) would call them tested. R1 of the PRD says "range", SES-7 says "the CLI versions": a list has a proof for each one. The cost: the CLI moved five versions in a week, so the warning will be common. Trade-off: declared-cli-versions -> list-with-a-proof. Basis: PRD(SES-7), PROBE(PB3, PB12, F-021) |
| C8 | How the warning is shown | (a) One line, exit 0: in `preflight` each time, in `start` before each item · (b) Once for each version · (c) A failure with a fix | (a) | (b) needs a record of what was told. (c) refuses, against the brief. R-253 stays, but for one line: with a warning and no failure, `preflight` prints it and exits 0. The cost: a line for each item until the version is declared. Trade-off: untested-cli-version -> warned-each-item. Basis: BRIEF(An untested version warns and starts), R-253 |
| C9 | The form of the refusal in `start` | (a) The state `halted`, told, then a throw · (b) A `halted` event · (c) A throw alone | (a) | The PRD gives a failed check as a cause of `halted`. (b) halts an item, and the owner would need an order on it after the CLI is fixed. (c) leaves nothing in the journal. Trade-off: refusal-by-the-cli-probe -> state-then-throw. Basis: PRD(7.3, `halted`), R-118, R-120, LESSON(002) |
| C10 | The home of the probe | (a) Its own directory, under the runs · (b) The real home | (a) | With (b), the `session` line changes the sequence numbers, and `spendOf` throws on it for lack of a launch line. The recorder, the guard, `stopSession` and `resumeSession` already take a home. The cost: the trace of a probe is there, not in the journal. Trade-off: home-of-the-cli-probe -> its-own-directory. Basis: PATTERN(`sessionsIn` in src/meter.ts), PATTERN(`nextName` in src/session-host.ts) |
| C11 | How the prompt is blocked and the env read | (a) A second hook on `UserPromptSubmit`, one `printf` line, in the settings of the probe only · (b) A new hook entry · (c) A mode of the recorder | (a) | (b) adds a file to every hook copy. (c) puts the block in the recorder of real runs, where a fault stops every prompt. The cost: two hooks on one event, not measured together. Trade-off: handler-of-the-cli-probe -> shell-line. Basis: R-200, R-041, DOCTRINE(D-4) |
| C12 | Two checks at once | (a) Nothing: own directories, the last result wins · (b) A lock | (a) | Both ask the same CLI the same thing. A lock can stay after a kill. Trade-off: two-cli-probes-at-once -> last-wins. Basis: R-145 (it refused a lock file for two starts), DOCTRINE(D-1) |

No row asks the owner. C1 and C8 narrow R-252 and R-253 in part, and the brief itself asks for it.

## Test strategy

Vitest, Given/When/Then, `sut`. Mutation on the changed lines. No live session in the tests.
The first red test: a CLI whose sessions run no hook, and no kept result: `start` throws the problem, and launches no item.

**How the existing tests stay green.** `start` asks for the version, finds a pass, and does nothing more.

| Test double | Change |
|---|---|
| `stubClaude` in `test/claude.ts` | The `sh` wrapper answers `--version` with `2.1.358 (Claude Code)` before its `exec`, and does not record the call. The recorded calls and the session numbers do not move |
| `keepCheck(home)` in `test/claude.ts`, new | Writes `cli-check.json` with 2.1.358, by hand |
| `test/scene.ts`, and the `start`, `loop`, `hand-off`, `parallel`, `pause`, `restart` and `retry` tests | One call, after the home is made |
| `test/cli.test.ts` | The home is made and the result kept in `beforeEach`: `init` accepts a home that exists. The stub of the `preflight` tests also starts a session |
| `test/claude-stub.ts` | For the launch and the resume of a probe, it runs the `UserPromptSubmit` hooks of the settings with their `env`. One mode for each fault |

| File | What it proves |
|---|---|
| `test/cli-check.test.ts`, new | **The evidence.** One fixture for each check, through `start` with no kept result: the exact problem and fix, a throw, no `launch` line, no item launched, the `state` line `halted` |
| | The fixtures: the launch exits 1; an entry with no `pid`, no `name` or no `sessionId`, and no entry; no hook runs; hooks run with no `env`; the resume starts a copy, or keeps its id and runs no hook |
| | **The evidence.** 2.1.357 with a sound CLI: the warning, then the item is launched. 2.1.358: no warning |
| | A pass is kept: a second start runs no probe. A failure is not: a second start probes again, and starts once the CLI is sound. Another version probes again |
| | Each end of a probe stops its session. The resume comes after the exit of the pid. The real journal holds no line of it |
| | A version that cannot be read is `unknown`, and warns |
| `test/restart.test.ts` | A live run on a failing CLI is adopted and watched to its status. A crashed run is not resumed, and stays open |
| `test/retry.test.ts` | On a failing CLI the retry stays pending, with its status in place. The next start carries it out |
| | A newer start during the probe: the older one throws, and does not remove the status |
| `test/loop.test.ts` | The version changes between two items and the new CLI fails: the first item is done, the second is not launched |
| `test/cleanup.test.ts` | On a failing CLI, no cleanup is launched. The next start cleans |
| `test/session-settings.test.ts` | `probeSettings` is `sessionSettings` and one more hook. Its command, run by `sh` in a directory whose name holds a quote and a space, writes the env and prints the JSON |
| `test/cli.test.ts` | `preflight`: a sound project prints nothing and exits 0; an undeclared version prints one line and exits 0; a failed check is one row beside the others; the probe runs even with a kept pass, and its failure replaces it |
| | The test that says "nothing is written in the home" changes: `cli-check.json` is |

Before the merge, one live `craftory preflight` in the toy checkout would prove the two hooks of one event together. It is expected to cost 0 tokens, and needs the owner's yes.

## Out of scope

- The Remote Control flag and the channel: F-034.
- The trust, the login and the other rows of preflight in `start`: R-252 stays for them.
- A setting for the declared versions, or a check of the version of the supervisor: never needed so far.
- Removing the stopped session of a probe from the listing: `claude rm` was not measured.
- The live run on the installed CLI as evidence: F-032.
