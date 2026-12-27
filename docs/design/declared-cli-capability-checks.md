# Design — declared-cli-capability-checks

> Brief: F-031 (SES-7). craftory declares the CLI versions it was tested on, and checks what it needs from the CLI: background launch, the listing's fields, hook events, settings that reach the session and survive a resume.
> A failed check refuses the start. An untested version warns and starts.
> Status: self-reviewed ×3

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
6. R6. The checks cost no token, when they pass and when they fail.

## Design

```
 before each launch of start                     craftory preflight
        │                                                │
 claude --version (10 ms)                                │  each time
        │                                                │
 passed before, on this version? ──yes──► launch         │
        │ no                                             │
        ▼                                                ▼
 ┌───────── one background session with no prompt, about 8 s, 0 tokens ──────┐
 │ --bg ─► listed ─► SessionStart hook ─► stop, exit ─► --bg --resume        │
 │  (1)     (2)       (3) ran  (4) env                   (5) the hook again  │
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
toy is halted: claude 2.1.359: no hook ran in a background session
  ends with: remove allowManagedHooksOnly and disableAllHooks from the managed settings of this machine, or install a tested version: …
Error: toy is halted: claude 2.1.359: no hook ran in a background session
```

T-004 is done. Once the CLI is fixed, `craftory start` checks again and goes on with T-005.

### The probe session, measured on CLI 2.1.358

Measured on 2026-12-27 in the toy checkout. A session with no prompt waits for one. It never calls the model, whether hooks run or not.

```
 --bg, no prompt ─► SessionStart ─► claude stop ─► the pid exits
      ─► --bg --resume <full id>, no message ─► SessionStart again ─► claude stop
```

| Point | Seen |
|---|---|
| `claude --bg --name <n> --settings <json>` | Exit 0, `backgrounded · <id> · <name> (idle — send a prompt to start)` |
| The hook | It ran with the `env` of the inline settings, 1.0 to 1.4 s after the launch, 2 of 2. It is the hook of the probe below, in a directory whose name holds a quote and a space |
| The listing, right after the launch answered | `id`, `sessionId`, `name` and `state`, **with no `pid` yet**, 2 of 2 |
| The listing, later | A `pid`, `status: idle`, and `state` either `blocked` or `working` |
| The process exited | 1.4 s after `claude stop` |
| The resume, after that exit | Exit 0, the same id, `woke session <id> with its saved options (--name, --settings, --model)` on stderr. The hook ran again with the `env`. Seen once with no prompt |
| The resume, before that exit | `note: session … is already running in the background, so this started a copy as …`, 2 of 2. No hook of the settings ran in the copy within 10 s |
| The transcript | None is written: nothing was sent to the model |

- The same resume was seen three more times on sessions launched with a prompt that a hook blocked.
- The first `pid` comes late. The probe waits for it, and keeps it for the wait of the exit. Without it, `exited(undefined)` returns at once, and the resume starts a copy.
- A whole `craftory preflight`, this round and its six other rows, took 9.4 and 9.0 s in the toy checkout. Both passed and exited 0, both sessions were stopped, and no transcript was written.
- `claude --version` prints `2.1.358 (Claude Code)`. Three calls took 0.10, 0.01 and 0.00 s.

### The checks and their fixes

Each wait looks at once, then 250 ms apart, 40 looks at most. The first check that fails ends the probe.

| # | Check | Passes when | Problem | Fix |
|---|---|---|---|---|
| 1 | Background launch | `claude --bg` exits 0 and gives a short id | `claude starts no background session: <its text>` | `do what this text says, or <install>` |
| 2 | The listing's fields | Within the wait, the entry with this `id` has `name`, `sessionId` and `pid` | `claude agents does not show the name, sessionId and pid of a session: <the entry, or none>` | `<install>` |
| 3 | Hook events | The file `seen` holds a line | `no hook ran in a background session` | `remove allowManagedHooksOnly and disableAllHooks from the managed settings of this machine, or <install>` |
| 4 | Settings reach the session | That line is the directory of this probe | `the env of the inline settings does not reach a session` | `<install>` |
| 5 | They survive a resume | After the stop, the exit and the resume, the short id is the same and `seen` holds that line twice | `the settings of a session do not survive its resume` | `<install>` |

`<install>` is one text, with the last declared version:

```
install a tested version: claude install 2.1.358, or npm install -g @anthropic-ai/claude-code@2.1.358 when npm installed it; DISABLE_AUTOUPDATER=1 in the env of ~/.claude/settings.json keeps it
```

- Any other error of the probe is a failure too: `the check of the CLI ended with an error: <its text>`, with the fix of check 1. A `claude --resume` or a `claude stop` that exits with an error gives it.
- `<its text>` is the message of the error: the command line, then the stderr of `claude`. It goes through `printable`.
- Check 2 needs only what craftory reads: `id`, `name`, `sessionId`, `pid`. `status` and `state` decide nothing (R-128). A listing that prints nothing (E21) is looked at again.
- With no `env`, the hook still writes a line, an empty one. So 3 passes and 4 fails.
- A resume that answers another id started a copy. Check 5 fails at once, and the probe stops the copy (R-140).
- The settings file of a project cannot turn the hooks off: the inline `disableAllHooks: false` ranks above it (R-203). By the docs of Claude Code, managed settings still can. That is why fix 3 names them first.
- In an untrusted directory, check 1 fails with ``Workspace not trusted. Run `claude` in … once``. No session starts. In `preflight` it comes beside the trust row: both fixes are the same.
- The install commands come from `claude install --help` and from the setup page of the docs. They were not run, and neither was fix 3.

### The settings of the probe

```ts
// src/session-settings.ts, new. sessionSettings does not change.
export const probeSettings = (directory: string, seen: string): SessionSettings => ({
  env: { [STATE_DIR_VARIABLE]: directory },
  disableAllHooks: false,
  hooks: { SessionStart: [{ hooks: [/* the line below, with the timeout of the other hooks */] }] },
});
```

```sh
printf '%s\n' "$CRAFT_DRIVER_STATE" >> '<directory>/seen'
```

The path goes through `shellWord` (R-041). There is no recorder, no guard and no hook copy.

**What a pass does not prove:**

| Not proven | Why that is enough |
|---|---|
| The recorder and the guard run | They are programs of craftory, tested here, and an update of the CLI does not change them |
| The other events fire, `PreToolUse` first, and a denial of the guard is obeyed | The brief asks for hook events in a background session, not for each one. A tool call needs a turn of the model. A version is declared only after real runs, and F-032 shows a denial live |

So an untested version that breaks `PreToolUse` alone, or changes what a hook receives, passes. The warning is what says that it was not tested.

### Where it writes

```
~/.craftory-runs/run-x1y2z3/seen     one line for each start of the session
~/.craftory/cli-check.json           {"version":"2.1.359"}   or   {"version":…,"failure":{"problem":…,"fix":…}}
```

- The probe writes no journal line. The sequence numbers, `lastHandOff` and `spendOf` see nothing.
- The directory stays, as the one of a run does. After a failure it is the evidence.
- Each check that ends, by an answer or by an error, writes its result. An older pass never outlives it.
- `cli-check.json` holds the last check only. A pass on the installed version is used again. A failure is replaced by the next check.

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
export const hasPassed = (claude: string, home: string): boolean // a query: false when the version cannot be read
export const checkCli = async (cli: Cli): Promise<void>         // a command: the probe, then cli-check.json
```

`checkCli` reads the version first. An update during the probe is then seen at the next launch.
A version is the whole first word of a `claude --version` that exited 0, when it is three numbers. Anything else, as `2.1.358-beta.1`, is `unknown`.
One catch around the probe turns an error into a failure, so `cli-check.json` is always written.

```ts
const probe = async (cli: Cli, directory: string): Promise<Failure | undefined> => {
  …
  const shortId = background(claude, path, ['--name', name, '--settings', settings]); // its error becomes failure 1
  const first = await thenStopped(shortId, lookAtLaunch);     // 2, 3, 4: a failure, or the full id and the pid
  if ('problem' in first) return first;
  await exited(first.pid);
  const resumed = background(claude, path, ['--resume', first.fullId]);
  return thenStopped(resumed, lookAtResume);                  // 5
};
```

`thenStopped` looks, then stops this id in a `finally`. Each start is stopped by the id that it answered, so a copy is stopped too.
The name is `<project>-check`. It needs no number: the probe finds its session by the short id.

**The real launch and the real resume keep their form.** Two pieces are taken out of them, with no journal and no message:

```ts
// src/session-host.ts
export const background = (claude: string, path: string, args: readonly string[]): string =>
  shortIdOf(runClaude(claude, path, ['--bg', ...args]));
export const endSession = (claude: string, path: string, shortId: string): void => {
  runClaude(claude, path, ['stop', shortId]);
};
```

- `launchSession` and `resumeSession` call `background`, and `stopSession` calls `endSession`. Their journal lines and their order do not move.
- `prompt` and `message` stay required in their types. A run cannot be launched or resumed with nothing to do.

| File | Change |
|---|---|
| `src/session-host.ts` | `background` and `endSession`, taken out. `listedAs(claude, shortId)` reads one entry |
| `src/session-settings.ts` | `probeSettings` |
| `src/state-dir.ts` | `newStateDir(home)` moves here from `src/start.ts` |
| `src/start.ts` | `refuseFailingCli`, called at four places, and the warning |
| `src/cli.ts` | `runPreflight` prints the warning and the failures of `failuresOf`, then runs the probe |

`src/preflight.ts` does not change: `failuresOf` stays synchronous, and its tests stay as they are.

### In `start`

```ts
const refuseFailingCli = async ({ claude, home, project }: Ordered): Promise<void> => {
  if (hasPassed(claude, home)) return;
  await checkCli({ claude, home, project });
  const failure = lastCheck(home)?.failure;
  if (failure === undefined) return;
  // tell the halted state, then throw
};
```

A version that cannot be read names no CLI. A pass kept for `unknown` is never used again: `start` checks before each launch.

| Launch | Where the check comes | Why there |
|---|---|---|
| An item | In `buildFrom`, first in each turn of the loop | `refuseToLaunch` comes after it, and looks again at the other starts and at the orders |
| A cleanup | In `cleanUp`, when leftovers with a run id are found, before the stop of the old session | The leftovers are read again after it, then `refuseBuilding` |
| A resume after a crash | In `handedOff`, before `resumeRun`, and only when a resume is left (two at most) | `resumeRun` reads the run again |
| The resume of a retry | First in `carryOutRetry`, then `refuseReplaced`, `openRun` and `refusePaused` | The status of the run is not removed yet. A newer start may have resumed the run during the probe, or a `pause --now` cut it. A pause that finds the status cuts nothing: its line refuses the resume, and the retry waits for the next `start`. A `park` or a `skip` of the item leaves the retry as it is, as before the start |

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
- The warning and the other rows are printed before the probe. An error of the probe is one more row.
- A failure of the probe is one row and counts as one.
- A sound project on an undeclared version prints the warning alone and exits 0.
- It now starts a session and writes in the home. R6 of the design of F-030 no longer holds.
- "Nothing printed" is about stdout. `runClaude` lets the stderr of `claude` through, so the `woke session …` line of the resume is seen, as it is for a run.

### Two checks at once

Two starts of two projects, or a `start` and a `preflight`, can check the same new version together. Each has its own directory, and finds its session by its short id. Both write the same version in `cli-check.json`, and the last one wins. There is no lock.

### The limits

- `claude --version` is the binary on the `PATH`. The supervisor that runs a session can be older for a moment after an update.
- The version can change between the check and the launch.
- A pass holds for all projects. It is asked in the checkout of the project that needed it first.
- A pass does not cover the recorder, the guard and the other events: see the settings of the probe.
- The launch with no prompt was measured on 2.1.358 only. A CLI that refuses it fails check 1, even if it launches a prompt well.
- A session that takes over 10 s to run its hook fails check 3. The next `start` tries again.
- `exited` has no limit, as for a run: a session that never exits keeps the probe waiting.
- When `claude stop` fails, its error is the failure that is kept, even when a check had failed before it.
- When `claude --bg` exits 0 with no short id in its answer, its session is left running: no id is known to stop it. At the resume the failure is kept, and the session is left too. No CLI was seen to do this.
- A Ctrl-C during the check leaves its session running, idle, at 0 tokens. `claude agents` shows it as `<project>-check`.
- During the check before a resume, the supervisor may restart the dead session. The resume is then a copy, which is stopped (R-140).
- Each probe leaves one stopped session, `<project>-check`, in `claude agents`, and one directory. A copy leaves a second session.
- A write of `cli-check.json` cut in the middle makes the next read throw. Removing the file is enough.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What `start` runs of preflight | (a) The checks of the CLI only, before each launch · (b) The whole preflight · (c) Nothing: it reads the result of the command | (a) | The brief says that a failed check refuses the start. That supersedes R-252 for these checks alone: the six others stay a command. (b) reopens R-050 and adds 1.5 s. With (c) nobody checks a CLI that updated itself in the loop. The cost: 10 ms for each launch, and about 8 s once for each version. Trade-off: preflight-at-start -> cli-checks-only. Basis: BRIEF(A failed check refuses to start), R-050 |
| C2 | Where in `start` | (a) Before each launch: item, cleanup, resume, retry · (b) Once, before the open run is adopted · (c) Once, after it is settled | (a) | (b) leaves a live run with no watcher and no cap when the check fails. (c) misses an update in the loop, as those of PB3 and PB7, and a resume by a new CLI, where a lost setting means no guard. The cost: a failure can stop a loop between two items. Trade-off: check-of-the-cli -> before-each-launch. Basis: R-149, LESSON(001), PROBE(PB3, PB7) |
| C3 | When the real session runs | (a) Once for each version in `start`, each time in `preflight` · (b) Before each launch · (c) In `preflight` only | (a) | (b) adds about 8 s and a stopped session to each item, for a CLI that did not change. With (c) a new version seen by `start` alone is never checked. The cost: a change of the machine under the same version is seen by `preflight` only. Trade-off: rate-of-the-cli-probe -> once-per-version. Basis: BRIEF(Preflight runs the capability checks), DOCTRINE(D-1) |
| C4 | Where the result is kept | (a) A file in the home, `cli-check.json`, with the last check only · (b) A journal event · (c) The directory of the probe | (a) | It is a fact of the machine that a few seconds find again, not the state of a project. Lost, it costs one check. (b) keeps a history that no code reads, on a line that belongs to no project. The cost: one more file in the home. Trade-off: result-of-the-cli-probe -> file-in-the-home. Basis: PRECEDENT(trace-patterns-setting, R-204), PRECEDENT(field-no-code-reads, R-113) |
| C5 | A failed check, next time | (a) Tried again · (b) Refused from the file until the version changes | (a) | The cause may be a managed setting, trust or a slow machine, and the version does not change when these are fixed. (b) would need a command to forget it. The cost: a wait of 10 s or more for each new try, and no token. Trade-off: failed-cli-probe -> tried-again. Basis: LESSON(002), DOCTRINE(D-1) |
| C6 | Which cap holds the probe | (a) None: a session with no prompt, 0 tokens, nothing for a cap to see · (b) A prompt that a hook blocks · (c) No real session | (a) | BUD-5 says that craftory starts no session its caps do not see. A cap counts tokens, and this session has none, on a pass or on a failure. With (b), broken hooks, the fault looked for, let the prompt reach the model: one turn that no cap sees. (c) cannot prove hooks nor a resume, which SES-7 asks for. The cost: nothing sent to the model is proven, which the brief does not ask. Trade-off: cap-of-the-cli-probe -> no-prompt-no-spend. Basis: PRD(BUD-5, SES-7), the measurement above |
| C7 | Which versions are declared | (a) The list of those where all the capabilities were seen: 2.1.356, 2.1.358 · (b) Each version a probe ran on · (c) A range from 2.1.353 | (a) | On 353 to 355 no session was resumed. (b) and (c) would call them tested. R1 of the PRD says "range", SES-7 says "the CLI versions": a list has a proof for each one. The cost: the CLI moved five versions in a week, so the warning will be common. Trade-off: declared-cli-versions -> list-with-a-proof. Basis: PRD(SES-7), PROBE(PB3, PB12, F-021) |
| C8 | How the warning is shown | (a) One line, exit 0: in `preflight` each time, in `start` before each item · (b) Once for each version · (c) A failure with a fix | (a) | (b) needs a record of what was told. (c) refuses, against the brief. R-253 stays, but for one line: with a warning and no failure, `preflight` prints it and exits 0. The cost: a line for each item until the version is declared. Trade-off: untested-cli-version -> warned-each-item. Basis: BRIEF(An untested version warns and starts), R-253 |
| C9 | The form of the refusal in `start` | (a) The state `halted`, told, then a throw · (b) A `halted` event · (c) A throw alone | (a) | The PRD gives a failed check as a cause of `halted`. (b) halts an item, and the owner would need an order on it after the CLI is fixed. (c) leaves nothing in the journal. Trade-off: refusal-by-the-cli-probe -> state-then-throw. Basis: PRD(7.3, `halted`), R-118, R-120, LESSON(002) |
| C10 | What the probe writes | (a) One file in its own directory under the runs, and no journal line · (b) Lines in the real journal | (a) | No code would read a line. With (b), the `session` line changes the sequence numbers, and `spendOf` throws on it for lack of a launch line. The cost: only its directory and the listing show that a probe ran. Trade-off: home-of-the-cli-probe -> its-own-directory. Basis: PRECEDENT(field-no-code-reads, R-113), PATTERN(`sessionsIn` in src/meter.ts), PATTERN(`nextName` in src/session-host.ts) |
| C11 | Which hook the probe runs | (a) One `printf` line on `SessionStart` · (b) The recorder and the guard of a run, and this line · (c) A new hook entry | (a) | One line proves three checks: it is there, it holds the env, it comes twice. (b) runs programs that the CLI does not change, needs a hook copy, and still proves no denial with no tool call. (c) adds a file to every hook copy. The cost: a pass says nothing of the other events. Trade-off: handler-of-the-cli-probe -> shell-line. Basis: BRIEF(hook events in a background session), R-041, DOCTRINE(D-1, D-4) |
| C12 | Two checks at once | (a) Nothing: own directories, the last result wins · (b) A lock | (a) | Both ask the same CLI the same thing. A lock can stay after a kill. Trade-off: two-cli-probes-at-once -> last-wins. Basis: R-145 (it refused a lock file for two starts), DOCTRINE(D-1) |
| C13 | How the probe starts, resumes and stops its session | (a) Two pieces taken out of `src/session-host.ts`, `background` and `endSession`, used by the runs and by the probe · (b) An optional prompt, message and journal in `launchSession` and `resumeSession` · (c) The probe runs `claude` by itself | (a) | (b) lets a run be resumed with no message, by mistake. (c) writes the form of the answer of `claude --bg` twice. The cost: two more exports. Trade-off: session-calls-of-the-cli-probe -> shared-pieces. Basis: DOCTRINE(D-2, with R-007 for the id that `background` returns), DOCTRINE(D-1) |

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
| `test/cli.test.ts` | The home is made and the result kept in `beforeEach`: `init` accepts a home that exists. The stub of the `preflight` tests answers `workspace-trust` and `plugin` as today, and passes the other commands to `test/claude-stub.ts` |
| `test/claude-stub.ts` | A launch whose last argument is the settings, and a resume that ends with the id, are those of a probe. The stub runs their `SessionStart` hooks by `sh`, with the `env` of the settings. The resume takes both from the recorded launch. It ends no turn and writes no status |
| `cleanups()` in `test/scene.ts` | It leaves out a launch with no prompt, which it would count as a cleanup |

**One mode for each fault.** `untrusted` exists. The others are new, and act as `faithful` for the rest. The mode `copied` of today does not fit: its listing has no `pid` and no `name`, so check 2 would fail first.

| Check | Fault | How |
|---|---|---|
| 1 | The launch exits 1 | `untrusted` |
| 2 | No entry, or one with no `pid`, `name` or `sessionId` | The `sh` wrapper answers `agents` with a file, as `attach` does in `test/scene.ts` |
| 2, sound | The first listing has no `pid` | `late` |
| 3 | No hook runs | `hookless` |
| 4 | The hook runs with no `env` | `envless` |
| 5 | A copy; the same id and no hook; the same id and no `env` | `copying`, `resumed-hookless`, `resumed-envless` |

**The waits are not waited.** They go through `delay()`, so the fake `setTimeout` of `test/scene.ts` passes them, and `toEnd` drives them. Two costs stay real:

- 40 looks at the listing are 40 processes. Here, 40 calls took 3.1 s with the Node stub and 0.5 s with a `sh` wrapper. That is why the faults of check 2 are answered by `sh`.
- `test/cli.test.ts` has real timers. A sound probe waits for nothing there: the stub runs the hook before it answers, and each wait looks first. The failed check of that file is `copying`, which fails at once.

One fault for each check goes through `start`. The other faults of checks 2 and 5 go through `checkCli` alone, with no repository to build.

| File | What it proves |
|---|---|
| `test/cli-check.test.ts`, new | **The evidence.** One fixture for each check, through `start` with no kept result: the exact problem and fix, a throw, no `launch` line, no item launched, the `state` line `halted` |
| | The other faults of checks 2 and 5, through `checkCli`: the failure in `cli-check.json` |
| | `late`: the probe looks again, and passes |
| | The launch and the resume of a probe carry no prompt |
| | **The evidence.** 2.1.357 with a sound CLI: the warning, then the item is launched. 2.1.358: no warning |
| | A pass is kept: a second start runs no probe. A failure is not: a second start probes again, and starts once the CLI is sound. Another version probes again |
| | Each end of a probe stops its session, and the copy. With a real process as the pid, the resume comes only after its exit, in `late` too. The journal holds no line of the probe |
| | A version that cannot be read is `unknown`, and warns |
| `test/restart.test.ts` | A live run on a failing CLI is adopted and watched to its status. A crashed run is not resumed, and stays open |
| `test/retry.test.ts` | On a failing CLI the retry stays pending, with its status in place. The next start carries it out |
| | A newer start during the probe: the older one throws, and does not remove the status |
| `test/loop.test.ts` | The version changes between two items and the new CLI fails: the first item is done, the second is not launched |
| `test/cleanup.test.ts` | On a failing CLI, no cleanup is launched. The next start cleans |
| `test/session-settings.test.ts` | `probeSettings` holds one hook, on `SessionStart`. Its command, run by `sh` in a directory whose name holds a quote and a space, writes the env as one line, and an empty line with no env |
| `test/session-host.test.ts` | It does not change: launch, resume and stop keep their calls and their journal lines |
| `test/cli.test.ts` | `preflight`: a sound project prints nothing and exits 0; an undeclared version prints one line and exits 0; a failed check is one row beside the others; the probe runs even with a kept pass, and its failure replaces it |
| | The test that says "nothing is written in the home" changes: `cli-check.json` is |

The whole round was proven by two live runs of `craftory preflight` in the toy checkout, on 2.1.358, with a home of their own. They cost 0 tokens.

## Out of scope

- The Remote Control flag and the channel: F-034.
- The trust, the login and the other rows of preflight in `start`: R-252 stays for them.
- A setting for the declared versions, or a check of the version of the supervisor: never needed so far.
- Removing the stopped session of a probe from the listing: `claude rm` was not measured.
- The live run on the installed CLI as evidence: F-032.
