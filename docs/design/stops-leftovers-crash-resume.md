# Design — stops-leftovers-crash-resume

> Brief: F-016 (SES-5, SES-6, H11). Every stop is journaled with its cause. The processes an ended item
> leaves are ended and journaled. A dead session that craftory did not stop is resumed after the grace
> period, twice at most.
> Status: self-reviewed ×2

## Context

- **What exists.** `stopSession` runs `claude stop` and returns before the session has exited. `recordEnd`
  and `cutRun` call it. `start` says `is dead` and does nothing more.
- **What is missing.** The record of the stop, the search for leftover processes, and the resume.
- **Rulings kept.** R-002 (flat files), R-013 (a `kind` per event), R-056 (the event before the launch),
  R-063 (one-second poll), R-110 (the project's path on each event), R-119 (a `blocked` line closes a run),
  R-125 (the command does the cut), R-127 (a stop on every status), R-128 (`pid` decides), R-132 (a look
  each 10 s).
- **Ruling touched.** R-129 holds "until each stop is journaled with its cause". See C2.
- **PRD text touched.** SES-5 calls the grace period "a setting". See C5.

## Requirements

1. R1. Each `claude stop` that craftory ran is one journal line, with its cause.
2. R2. When a run ends, its leftover processes are ended and journaled, after the session has exited.
3. R3. No signal goes to a process that is not proven to be one of the run.
4. R4. No resume of a session that is alive, unknown, or still inside the grace period.
5. R5. A third crash gets no resume. The count survives in the journal.
6. R6. No test signals a real process that it did not start.

## Design

The design assumes the recommended option of each candidate.

```
a look, each 10 s (R-132)
   ├─ alive or unknown ─► dead looks = 0
   └─ dead ─► dead looks + 1 ─► 10th in a row (90 s)? ─ no ─► next look
                                      │ yes
                                      ├─ 2 resumes in the journal ─► nothing, the line says what to do
                                      └─ else ─► journal `resume` ─► claude --bg --resume <full id> '<text>'
                                                       ├─ same short id ─► dead looks = 0
                                                       └─ other id: a copy ─► stop it, cause `copy`

the end of a run
   recordEnd: status, outcome ─┐
                               ├─► pid from the listing ─► claude stop ─► `stop` line
   cutRun ─────────────────────┘                                             │
                                      (cutRun: `blocked` line, at once) ◄────┤
                                                                             ▼
                        next item ◄── kill and journal each leftover ◄── that pid has exited
```

Example, a session that dies three times. What `start` prints:

```
toy-T-001-1 is dead, with no status
toy-T-001-1 is resumed after a crash, 1 of 2
toy-T-001-1 is dead, with no status
toy-T-001-1 is resumed after a crash, 2 of 2
toy-T-001-1 is dead, with no status, after 2 resumes: claude attach 92888960 opens it, craftory pause --now cuts it
```

What the journal holds at the end of an item that left a server:

```json
{"kind":"stop","path":"/work/toy","shortId":"92888960","cause":"status","at":"…"}
{"kind":"leftover","path":"/work/toy","pid":51840,"command":"node server.js","at":"…"}
```

### Why wait for the exit

PB3, over 12 stops: the process exits 0.9 to 2.4 s after `claude stop` returned.

| Look for leftovers | What goes wrong |
|---|---|
| when `claude stop` returns | the session can still be running its `SessionEnd` hook: it is recorded within a second of the stop (PB2). That hook is craftory's own recorder, a `node` with the state directory in its environment. It would be killed as a leftover |
| when the `pid` leaves the listing | the same: that is up to 1 s before the exit |
| when the process has exited | nothing |

No resume follows a stop here. F-019 will need the same proof, for its resume.

### Which process belongs to the run

`CRAFT_DRIVER_STATE=<state directory>` is in the settings env of the session. Its children inherit it. The
directory comes from `mkdtemp`, so one run has it.

**Measured** on 2026-12-23: macOS (Darwin 27.3.0, SIP enabled), Node 22.22.3. Only processes started by the
probe were signalled.

*What the environment shows* (`ps axeww`), one process each with the variable:

| Process | Seen |
|---|---|
| `node`, `/usr/bin/python3` | yes |
| `node` that deleted the variable from its own `process.env` | yes |
| `node` that sets `process.title` | **no** |
| `/bin/sh`, `/bin/bash`, `/bin/zsh`, `/bin/sleep`, `/usr/bin/tail`, `/usr/bin/git` | **no**: macOS hides the environment of its own binaries |

*False matches*, one process each without the variable:

| Process | Text search | This design |
|---|---|---|
| `CRAFT_DRIVER_STATE=<dir>` in its **arguments** (a `grep`, an editor) | match | no match |
| the directory alone in its arguments | no match | no match |
| `CRAFT_DRIVER_STATE=<dir>X` in its environment | match | no match |

*The signs compared.* A parent started four shells, then exited. "Orphan" had lost its shell before.

| Leftover | Environment | Tree of the pid, taken before the stop | Process group of the session |
|---|---|---|---|
| `node`, its shell still there | yes | yes | no: a detached shell has its own group |
| `node`, an orphan (parent is 1) | yes | **no** | no |
| `node`, not detached | yes | yes | yes |
| `/bin/sleep` and each `/bin/sh` | **no** | yes | the not detached one only |

- E14 is about orphans. The environment is the only sign here that finds them and also proves the run.
- `lsof` lists open files and current directories. A leftover server sits in the checkout or the worktree,
  not in the state directory, and an editor of the owner sits there too. It proves nothing. It takes
  145 ms, against 33 ms for `ps` with the environment and 25 ms without.
- `ps` with the environment prints 413 KB for the whole machine. `execFileSync` throws over 1 MB by
  default, so the limit is lifted.
- A line break in an argument or in a variable is printed as `\012`: it cannot forge a line.

**Assumed, not measured:** Linux. `ps axeww -o pid=,command=` is the BSD form that procps also takes, and
Linux has no hidden binaries. No Linux was at hand (no Docker daemon). The CI runs on `ubuntu-latest`: the
first push tells.

**What is never matched:**

| Process | Why |
|---|---|
| craftory | the variable is in the settings of the session, not in its own environment (R-061). Exception: craftory typed inside that very session |
| the supervisor of Claude Code | it is started outside the session, and hosts it. Exception: a command of the session starts a new supervisor while the old one is down |
| the session itself | PB3 shows it runs in a spare process of the supervisor, started before the settings are known. By then it has exited anyway |
| a session of another project, or the next run | another state directory |

A daemon that the session was the first to start (`tmux`, `gpg-agent`) does carry the sign, and is ended.

### `src/processes.ts`, new

```ts
type Process = { readonly pid: number; readonly command: string };

const EXIT_POLL_MS = 100;
const LISTED = /^ *(\d+) (.*)$/gm;

// False when no process has this pid any more. The signal 0 only tests the pid.
const signal = (pid: number, name: 0 | 'SIGKILL'): boolean => {
  try {
    return process.kill(pid, name);
  } catch {
    return false;
  }
};

export const exited = async (pid: number | undefined): Promise<void> => {
  while (pid !== undefined && signal(pid, 0)) await delay(EXIT_POLL_MS);
};

const listed = (selection: string): ReadonlyMap<number, string>; // ps <selection> -o pid=,command=

// A process that only names the directory in its arguments is not one of the run.
export const processesOf = (stateDir: string): readonly Process[] => {
  const sign = ` ${stateDirSetting(stateDir)} `;
  const full = listed('axeww');
  return [...listed('axww')]
    .map(([pid, command]) => ({ pid, command }))
    .filter(({ pid, command }) => `${full.get(pid)?.slice(command.length)} `.includes(sign));
};

export const endProcess = (pid: number): void => {
  signal(pid, 'SIGKILL');
};
```

- Two listings: the second gives the command alone. What the first has after it is the environment. No
  environment is ever written to the journal.
- `SIGKILL`: the item has ended, and one signal is then enough. `SIGTERM` needs a second wait.
- The wait has no limit, as the wait for the status has none (R-063). 12 stops of 12 ended.
- `process.kill`, and not the `kill` command: the tests can guard it (see Test strategy).

### `src/leftovers.ts`, new

```ts
export const endLeftovers = async (
  home: string,
  { path, stateDir }: EndedRun,
  sessionPid: number | undefined,
): Promise<void>
```

It awaits `exited(sessionPid)`. Then, for each process of `processesOf(stateDir)`, it calls `endProcess` and
appends the `leftover` line.

### `src/crash.ts`, new

```ts
export const GRACE_PERIOD_MS = 90_000;
export const RESUME_LIMIT = 2;
export const resumesOf = (home: string, { path, fullId }): number;   // `resume` lines of that session
export const resumeCrashed = (claude: string, home: string, run: CrashedRun): void;
```

`resumeCrashed` returns at the limit. Else it prints the line and calls `resumeSession`. One run is one
session, so the count is per run. An item accepted again gets a new session, and two new resumes.

### `src/session-host.ts`

```ts
export const pidOf = (claude: string, fullId: string): number | undefined;
export const stopSession = (claude: string, home: string, { path, shortId }, cause: StopCause): void;
export const resumeSession = (claude: string, home: string, { path, shortId, fullId }): void;
```

- `pidOf` and `livenessOf` share the read of the listing. A listing gap gives no pid, so no wait.
- `stopSession` appends the `stop` line once `claude stop` returned. A failed stop leaves no line.
- `resumeSession` appends the `resume` line **before** the command, as a launch does (R-056). A refused
  resume then counts too.
- PB3: 24 resumes of 24 under the same full id also kept the short id. Another short id is a copy.

The text of the resume:

```
Your session ended before the run did. Check the state of the work, then continue the same run to its end.
If you were waiting for an answer from the owner, ask again: do not answer in their place.
```

### `src/journal.ts`

```ts
export type StopCause = 'status' | 'pause' | 'copy';

| { kind: 'stop';     path: string; shortId: string; cause: StopCause }
| { kind: 'leftover'; path: string; pid: number; command: string }
| { kind: 'resume';   path: string; fullId: string }
```

Each holds the id that the command was given. The `session` line ties the two ids. `openRun` and
`nextSequence` read none of the three kinds: a resumed run stays open, and the next name keeps its number.

### `src/start.ts`, `src/pause.ts`, `src/silence.ts` and others

| File | Change |
|---|---|
| `src/start.ts` | `handedOff` counts the dead looks in a row, and resumes when `deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS`. `recordEnd` becomes async: status, outcome, stop, leftovers, run id |
| `src/pause.ts` | `cutRun` becomes async: stop, `blocked` line at once, then leftovers. When the status came first, the `start` that reads it ends the leftovers |
| `src/silence.ts` | `silenceOf(liveness, home, session)`: the caller reads the liveness once. The dead line names the ways out at the limit |
| `src/session-settings.ts` | `stateDirSetting(stateDir)` gives `CRAFT_DRIVER_STATE=<dir>` |
| `src/delay.ts` | `delay`, moved out of `start.ts`, which `pause.ts` imports |
| `src/cli.ts` | `orderPause` awaits `cutRun` |

The grace period counts **looks**, not clock time. A machine that sleeps for an hour in the middle does not
use it up. Nine looks are not enough: the tenth is 90 s after the first.

### Edge behaviour

| Case | What happens |
|---|---|
| The supervisor restarts the session in time | It did so after about 15 s in a craft probe (CLI 2.1.302). A look says `alive`: the count is 0 again. craftory resumes nothing |
| A listing gap inside the grace period | The count is 0 again. The resume comes later, never sooner |
| The status is written during the grace period | The poll sees it within 1 s. The run ends as usual |
| `pause --now` with no `start` alive | It waits for the exit, then ends and journals the leftovers. It returns 1 to 3 s later than today |
| `pause --now` on a dead session, or a status whose session has died | craftory runs `claude stop`, as today. What that answers was never run. If it fails, the command throws, as today: after the outcome in `start`, and with the run still open in `pause`. No new way to fail |
| A resume that `claude` refuses | `start` throws Node's error, as for a launch (R-050). The run stays open |
| A resume that starts a copy | The copy is stopped, cause `copy`. The try counts. 90 s later the second try |
| An idle session ended by the supervisor after an hour | As a crash (C4) |
| The owner types `claude stop` on the session | As a crash: it comes back after 90 s. `craftory pause --now` stops it for good |
| A leftover exits by itself just before the signal | The signal is lost, the line is written |
| A second `start` while the first waits for the exit | The run is closed: it may launch the next item. The state directories differ. The first one then refuses to launch: `an item is building`. While the other launch has not written its `session` line, both can launch, as today (F-017) |
| `pause --now` while `start` looks at a dead session or resumes it | `start` reads the run again. Cut before the resume: no resume. Cut during it: the session is stopped again, cause `pause`. Not covered: a `claude stop` of the dead session that returns after the resume did. How long it takes was never measured |
| The listing gives no `pid` while the session still exits (a listing gap, or a status written while `pause --now` stops the session) | There is no exit to wait for. The recorder of its `SessionEnd` hook can be ended and journaled as a leftover: that one event is lost |

Limits:

- On macOS a leftover that is a system binary (`/bin/zsh`, `/bin/sleep`) is not found, nor one that changed
  its title. Its `node` children are.
- A container is not found.
- A copy has no state directory (PB3). What it left in its half second is not found.
- No **crash** was ever resumed live: PB3 resumed stopped sessions.
- `claude stop` on a dead session: one `claude stop <short id>` on a stopped toy session would tell, for
  free.

### Tried

A throwaway copy holds this code: 234 lines added and 36 removed in `src`, 107 of them in the 4 new files.
The tests came first. Red: no resume (3 tests), no `stop` line (1), no `processes.ts` (1 file).

| Check | Seen |
|---|---|
| All tests | 397 pass, 3 runs of 3. 11 are new |
| Type check, lint | Pass |
| Existing expectations | Changed where they list journal kinds (a `stop` line) or calls (one more `agents`) |
| "Two starts wait for the same merge" | One launches and the other refuses, as before, but the roles swap: `recordEnd` is now async. The test is changed to match |
| The guard of the tests | A process started outside `startProcess` got no signal, and its test failed |
| Mutation | **Not run here.** See Test strategy |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What proves that a stop has ended | (a) The exit of the process whose `pid` was listed before the stop. For a crash, where craftory stopped nothing: 90 s of dead looks in a row · (b) (a), and a crash also waits for the exit of the last `pid` seen · (c) The `pid` leaves the listing | (a) | (c) gave a copy (PB3, step 70), and would kill the recorder's last hook. (b) keeps one more value in the loop for a process alive 90 s after its `pid` left the listing: seen up to 1 s, never 90. If it happens, the copy is stopped (C7). Trade-off: sign-of-an-ended-stop -> listed-pid-exited. Basis: PB3, DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C2 | How a stop is journaled, and R-129 | (a) A `stop` line with the short id and the cause (`status`, `pause`, `copy`), written once `claude stop` returned. R-129's sign stays: a closed run was stopped by craftory · (b) The same line, and it replaces R-129: a session whose last line is a `stop` gets no resume · (c) The cause on the `status` and `blocked` lines, no new kind | (a) | Every stop of a run today is followed or preceded at once by the line that closes it, so (b) adds a read that changes no result. It is needed when a stop leaves a run open: a cap (F-028) or a retry (F-019). The price of (a): `pause --now` killed between its two lines leaves an open run, which a live `start` would resume. (c) has no place for a copy. Trade-off: sign-of-an-own-stop -> closed-run. Basis: R-129, DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C3 | How leftovers are found and proven | (a) The state directory in their environment, read with `ps`, arguments excluded, then `SIGKILL` · (b) (a), and the tree of the session's pid taken before the stop · (c) The tree alone | (a) | (c) misses every orphan, which is what E14 saw. (b) also finds the system binaries of macOS, but a pid kept across the wait can be reused, so it needs a second proof. Nobody has seen such a leftover do harm. The price of (a): a `/bin/zsh` or a `/bin/sleep` stays. Trade-off: proof-of-a-leftover -> state-directory-in-environment. Basis: the measures above, DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C4 | An idle session ended by the supervisor after an hour | (a) A crash like another: it is resumed, and the text says to ask again · (b) No resume when its last main event is a `Stop`: one line, and the owner decides · (c) Resumed, but not counted | (a) | It needs no code, and H11 says the same: dead, no status, not stopped by craftory. A question comes back on the screen instead of dying in silence. The price: up to two turns, and two resumes used. (b) also leaves a session that stalled dead, and what the events hold after such an end was never seen. (c) never ends. Trade-off: idle-session-ended -> resumed-as-a-crash. Basis: PRD(H11), DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C5 | Where the 90 s and the limit of 2 live | (a) Constants in `src/crash.ts` · (b) Fields of the project record, with `init` flags | (a) | No settings file exists, and nobody asked for another value. R-108 and R-132 chose constants for the same reason. The PRD says "a setting": (a) leaves that text ahead of the code. Trade-off: value-with-a-default -> constant. Basis: R-108, DOCTRINE(D-1). ASK(c): the owner asked for this choice in the brief |
| C6 | What the resume says, and what `start` prints | (a) The fixed text above. One line for the crash, one per resume, one at the limit with the two ways out · (b) The same, and no line for a resume · (c) The text of PB12: "Continue the same run to its end" | (a) | SCH-3 asks for a fixed text. (c) says nothing of a question that waits: the model could answer it itself. (b) hides that money is spent again. Leftovers print nothing: the journal has them. Trade-off: showing-a-silent-row -> printed-on-change. Basis: R-130, SCH-3. ASK(c): the owner asked for this choice in the brief |
| C7 | A resume that answers another id | (a) craftory stops the copy, and journals it · (b) Left for F-019 | (a) | A copy works on the same checkout with no guard and no recorder. It was seen 5 times, exits 0, and says nothing to craftory. HND-7 asks for the stop. It is three lines. Trade-off: copy-of-a-session -> stopped-at-once. Basis: PRD(HND-7), PB3 |

## Test strategy

Vitest, Given/When/Then, `sut`, no network, the existing stubs, no paid run.

**First, before any code that sends a signal: the guard.** Stryker replaces a string by `""` and drops a
`.filter()`. In `processesOf` either one matches **every process of the user**. With a real signal behind
it, one mutation run would kill the owner's session, or the CI runner.

| Layer | How |
|---|---|
| `test/signal-guard.ts`, a `setupFiles` entry of `vitest.config.ts` | It wraps `process.kill`. Signal 0 passes. Any other signal passes only for a pid in `started`. Else it throws, and `afterEach` fails the test. The same `afterEach` ends every process the test started |
| `test/process.ts` | `startProcess(env, ...args)` spawns an idle `node` that ends by itself after 60 s, and records it in `started`. `endProcess` ends it and waits for the exit |
| The pid of the stub | `99_999_999` by default. It is over the highest pid of macOS and of Linux: no process can have it. Today's 4343 can be a real process, and a test would wait for its exit |
| The entry run in a shell (`test/cli.test.ts`) | It has no guard. Stryker's vitest runner sets the active mutant in the test worker, not in the environment, so that process runs the plain code |

No mutation run, local or in the CI, before the guard is there. Mutate `src/processes.ts` in the CI only.

| File | What it proves |
|---|---|
| `test/processes.test.ts`, new | One process of the run among four others (prefix, other variable, arguments, no sign), in a directory with a space. The command holds no environment. The exit is seen within 100 ms, not before. No pid: no timer |
| `test/start.test.ts` | 9 dead looks: no resume. The 10th: one, with the full id, the text and no option. `ok`, `gap` and `unlisted` inside the period start it again. A third crash: 2 resumes, the line of the limit, still one timer. A copy is stopped. A leftover is ended after the exit of the session, a process of another directory is not |
| `test/pause.test.ts` | The `blocked` line is there at once, the leftover is ended after the exit. A stop that fails leaves no line |
| `test/crash.test.ts`, new | `resumesOf` counts the lines of that session and that project only |
| `test/session-host.test.ts` | `pidOf`, the `stop` line, the `resume` line before a refused command |
| `test/silence.test.ts` | It passes a liveness. The dead line below and at the limit |

**Helpers to extend**

| File | Change |
|---|---|
| `test/claude-stub.ts` | It takes the pid as an argument. Mode `copied` lists no pid, and answers another short id to a resume |
| `test/claude.ts` | `stubClaude(root, mode, fullId, pid = NO_PROCESS)` |

## Out of scope

- The item made `blocked` past the limit: SUP-5, M6. `start` keeps polling and says so.
- The hand-off journaled before it is carried out: F-017.
- A new `start` that adopts the open run, dead or alive: F-018. It still refuses.
- `retry`: F-019. It reuses `pidOf`, `exited` and `resumeSession`.
- A message to the owner: F-038.
- Leftovers of a run that craftory no longer knows, after a reboot: SUP-2.
