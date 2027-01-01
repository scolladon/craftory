# Design — machine-stays-awake

> Brief: F-054 (SUP-3). While `craftory start` has a session at work or an ask pending, the Mac does not go to sleep by itself. It may
> sleep again when neither holds, and when `start` ends or is killed. A setting of the project turns this off.
> Status: self-reviewed ×2, no open candidate

## Context

- **What exists.** `start` never acts on the sleep of the machine. A build on a Mac left alone pauses when it sleeps (E22, R8).
- **Where `start` waits with no limit.** Two places only, both in `src/start.ts`:

| Wait | Function | Who works |
|---|---|---|
| for the status of a session | `handedOff` (525), each launch, join, cleanup and adoption goes through it | the session, or the owner who has an ask to answer |
| for the merge of a pull request | `lookAtMerge` (285), `delay(MERGE_POLL_INTERVAL_MS)` | nobody |

- **Patterns to follow.** A program of the system is a name that the entry passes: `claude` and `gh` go from `craftory.ts` through
  `Invocation` to `Start`. Tests pass the path of a stub. A setting is one file, as `src/on-blocked.ts`.
- **Settled by rulings, not asked again:**

| Question | Answer | Ruling |
|---|---|---|
| Form and place of a project setting | an entry of `policy` and of `--policy` at `init`, in a field of its own in the record, written on the policy line | R-354, R-361 |
| A record with none set | the default, which `policy` prints | R-294, R-321 |
| A record with an unknown value | the default | R-337 |
| A change while `start` runs | holds from the next `start` | R-288 |
| A yes from the owner | none: it widens neither what is approved nor what is built | R-318 |
| The known costs | told here, printed by no command | R-343 |

## Requirements

1. R1. The system command runs while a session works, and while an ask is pending.
2. R2. It has ended when `start` waits for a merge with no session at work.
3. R3. It ends when `start` ends, by its end or by an error, and when `start` is killed, by any signal.
4. R4. With `keep-awake=never` it is never started.
5. R5. `policy` and `--policy` of `init` take `keep-awake=always` and `keep-awake=never`. Any other value is refused and changes nothing.
6. R6. Only the adapter and the entry know the command. When it cannot be started, `start` says so and goes on.

## Design

```
 start ─┬─ session of T-001 ─┬─ merge? ─ not yet ─ wait 60 s, … ─┬─ merged ─ cleanup session ─┬─ session of T-002 ─┬─ end
        │                    │                                   │                            │                    │
 awake  ├────────────────────────────────────┤                            ├─────────────────────────────────────────┤
        hold()                               release()                   hold()             hold(): no effect      release()
```

Example: T-001 works for 40 min and asks a question after 10. One `caffeinate` runs for the 40 min. Its pull request waits all night: no
`caffeinate` runs, and the Mac sleeps. If the pull request is merged already at the first look, the same `caffeinate` goes on to T-002.

### The system command, pinned

Source: `man caffeinate` on macOS 27.3.

| Fact | Text of the man page |
|---|---|
| `-i` | "Create an assertion to prevent the system from idle sleeping." |
| `-s` | "Create an assertion to prevent the system from sleeping. This assertion is valid only when system is running on AC power." |
| `-w` | "Waits for the process with the specified pid to exit. Once the the process exits, the assertion is also released. This option is ignored when used with utility option." |
| With no utility | "those assertions will persist until caffeinate exits" |

`IOKit/pwr_mgt/IOPMLib.h` of the installed SDK says what the two assertions are:

| Flag | Assertion (seen in `pmset -g assertions`) | Header |
|---|---|---|
| `-i` | `PreventUserIdleSystemSleep` | "The system may still sleep for lid close, Apple menu, low battery, or other sleep reasons." |
| `-s` | `PreventSystemSleep` | "This assertion is deprecated. Do not use it." Since 10.9 |

So the command is `caffeinate -i -w <pid of craftory>`. On battery `-i` holds too, until the battery is low. The display may sleep.

Run with the real command, from Node 22.22:

| Case | Seen |
|---|---|
| The parent gets `SIGKILL`, `SIGTERM`, `SIGINT` or `SIGHUP` | `caffeinate` gone, and its assertion with it, at the look 0.3 s later |
| The parent sends `SIGTERM` to it | it ends by that signal, the assertion is gone |
| Held, held again, released, held | 1, 1, 0, 1 assertion for this pid |
| `-w` with the pid of no process | it ends at once, exit 0 |
| An unknown flag | usage, exit 1 |
| The program does not exist (`ENOENT`) | no throw: the child has no `pid`, and an `error` event comes later |
| `child.kill()` on that child **before** its `error` event | `true`, and **`SIGTERM` reaches the process group of the parent** |
| `child.kill()` on it after the event | `false`, nothing is sent |

The seventh row is a trap of Node: the handle of a failed child holds the pid 0. `release` can run in that window, as when `start` throws
right after `hold`. So `release` signals only a child that has a pid. Seen: with the check the process lives, without it the process dies.

The sixth row holds for an absent program only. Seen in review: `spawn` throws at once when the program is a link to itself (`ELOOP`), a
file that is no program (`ENOEXEC`), a path through a file (`ENOTDIR`) or a run that is denied (`EPERM`). So `started` listens to the
event and catches the throw. Both print the same line, and a throw leaves no child.

Not measured: an idle sleep that `caffeinate` prevents, and how soon a Mac sleeps after a release. The design needs neither figure.

### `src/caffeinate.ts`, new: the adapter

```ts
export type Awake = {
  readonly hold: () => void;
  readonly release: () => void;
};

// The command ends by itself when craftory does, whatever ends it.
const tellNotHeld = ({ message }: Error): void =>
  console.log(printable(`the machine may sleep: ${message}`));

const started = (caffeinate: string): ChildProcess | undefined => {
  try {
    return spawn(caffeinate, ['-i', '-w', String(process.pid)], {
      stdio: 'ignore',
    }).on('error', tellNotHeld);
  } catch (error) {
    // Node emits an event for some causes, and throws for the others.
    tellNotHeld(error as Error);
    return undefined;
  }
};

export const awakeBy = (caffeinate: string): Awake => {
  let child: ChildProcess | undefined;
  return {
    hold: () => {
      child ??= started(caffeinate);
    },
    release: () => {
      // A signal to a child that did not start reaches the process group of craftory.
      if (child?.pid !== undefined) child.kill();
      child = undefined;
    },
  };
};
```

`child` is the one mutable value. It belongs to one `start` and nothing else reads it. Two starts hold the machine each on their own.

### `src/keep-awake.ts`, new: the setting

The shape of `src/on-blocked.ts`, without its `widened…` function:

| Export | Signature |
|---|---|
| `KeepAwake` | `'always' \| 'never'` |
| `isKeepAwakeEntry` | `(entry: string) => boolean`, prefix `keep-awake=` |
| `keepAwakeFrom` | `(entries: readonly string[]) => Pick<Project, 'keepAwake'>`; the last entry wins, each is checked; throws `not always or never: <entry>` |
| `keepAwakeOf` | `(setting) => KeepAwake`; `keepAwake === 'never' ? 'never' : 'always'` |
| `keepAwakeEntryOf` | `(setting) => string` |

An unknown value reads as `always`. It builds nothing more and drops no error, so the trap of `docs/lessons/008` does not apply.

### `src/start.ts`

```ts
// Start gains `readonly caffeinate: string`, required: the type check names each caller.
type Ordered = Start & { readonly order: number; readonly awake: Awake };

const stayAwake = ({ awake, project }: Ordered): void => {
  if (keepAwakeOf(project) === 'always') awake.hold();
};

export const start = async (asked: Start): Promise<void> => {
  capsOf(asked.project);
  recordStart(asked);
  const awake = awakeBy(asked.caffeinate);
  try {
    await buildProject({ ...asked, order: startsOf(asked), awake });
  } finally {
    awake.release();
  }
};
```

- `buildProject(run: Ordered)` is the rest of the `start` of today (786 to 800), unchanged.
- `handedOff` calls `stayAwake(run)` first.
- `lookAtMerge` calls `run.awake.release()` right before `await delay(MERGE_POLL_INTERVAL_MS)`. It and `mergeDecided` take an `Ordered`.

### The other files

| File | Change |
|---|---|
| `craftory.ts` | `caffeinate: 'caffeinate'` in the invocation |
| `src/cli.ts` | `Invocation` gains `caffeinate`, and `runStart` passes it. `keep-awake` joins `Settings`, `SettledProject`, `isApprovalEntry`, `settingsFrom`, `writePolicy`, `settledBy` and `shownEntriesOf`, where it is printed after `stall-delay`. `wideningOf` does not change. The two usage texts end with `auto-compact-window=<tokens>\|keep-awake=always\|never]...` |
| `src/registry.ts` | `readonly keepAwake?: KeepAwake;` with the comment of its neighbours |
| `src/journal.ts` | `readonly keepAwake: KeepAwake;` on the `policy` line |
| `src/approvals.ts` | the refusal (35) ends its list with `auto-compact-window=<tokens>, or keep-awake=always or never` |
| `docs/PRD.md` | SUP-3 names the entry, its default, `always`, the next `start`, no yes, and the limits: a closed lid, a low battery |

### Edge behaviour

| Case | What happens |
|---|---|
| Between two sessions: end of a run, CLI check, `git fetch`, next launch | still held. A release there could let an idle Mac sleep between two items |
| The check of the CLI before the first launch, or after a merge wait | not held, for some seconds |
| A session that the listing does not show | still held: it may be alive (E21) |
| A dead session, in its grace period | still held: its resume comes within about 95 s |
| A session dead past the resume limit | still held, as `start` looks on with no end today. F-056 ends that wait, and the hold with it |
| `start` adopts a live session | held at once |
| A newer `start` took over | the older one throws and releases, the newer one holds |
| `start` is killed while a session works | released, and the session goes on without it until the next `start` |
| `caffeinate` cannot be started | one line, `the machine may sleep: spawn caffeinate ENOENT`, for each hold. The build goes on |
| Somebody else kills `caffeinate` | not seen until the next hold after a release. Never observed: it waits (D-1) |

Known cost: on battery, a pending ask keeps the Mac awake until the owner answers or the battery is low. `keep-awake=never` is the way out.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | When the machine is held awake | (a) From the first wait for a session until `start` waits for a merge or ends · (b) For each session alone, released at each end · (c) At each look, only while the listing shows the session alive | (a) | (b) leaves gaps of some seconds between two items, and a Mac idle for hours may sleep in one: the night's build stops. (c) does too, and also lets go of a session that the listing misses or that is about to be resumed. The cost of (a): a session dead past the resume limit holds the Mac until F-056 ends that wait. That case was never observed. Level: story. Trade-off: machine-held-awake -> until-start-waits-for-a-merge. Basis: BRIEF(it has ended when start waits for a merge with no session at work), DOCTRINE(D-1). |
| C2 | How the command ends when `start` is killed | (a) `-w` with the pid of craftory: the command watches it · (b) Signal handlers in craftory · (c) `caffeinate` runs craftory as its utility | (a) | No handler sees `SIGKILL`, so (b) leaves the Mac awake for ever then. (c) holds for the whole life of craftory, the merge wait included. (a) was seen to end on four signals. Level: mechanics. Trade-off: child-that-ends-with-craftory -> watches-its-pid. Basis: BRIEF(it ends when start is killed), PRINCIPLE(a fact about a system command comes from its current docs). |
| C3 | Which sleep is prevented | (a) `-i`, the idle sleep, on AC and on battery · (b) `-i -s`, as PB9 ran | (a) | The header of the system says not to use the assertion of `-s`, and the man page says that it counts on AC only. `-i` covers AC and battery. PB9 shows that the two together held a Mac for 20 h, not that `-s` was needed. Level: story. Trade-off: sleep-that-is-prevented -> idle-sleep. Basis: BRIEF(a closed lid still puts the machine to sleep), PRINCIPLE(a fact about a system command comes from its current docs), DOCTRINE(D-1). |
| C4 | The name, the values and the default of the setting | (a) `keep-awake=always\|never`, `always` with none set · (b) `keep-awake=on\|off` · (c) `never` with none set | (a) | `always` and `never` are the two words that approvals and `estimate-approval` take. The brief says that the setting turns the feature off, so it is on with none set. Level: contract. Trade-off: form-of-a-project-setting -> policy-entry. Basis: PRECEDENT(R-361), PATTERN(src/estimate-settings.ts), BRIEF(a setting of the project turns this off). |
| C5 | What `start` does when the command cannot be started | (a) It prints one line with the cause and goes on · (b) It refuses to start | (a) | The build needs no awake machine to be right, only to go on. The error event comes after the launch, so (b) would stop `start` over a live session. It would also refuse each platform that has no such command. The line is there, so nothing is silent. Level: story. Trade-off: machine-that-cannot-be-held -> told-and-goes-on. Basis: PRINCIPLE(no swallowed exception), BRIEF(while start has a session at work), DOCTRINE(D-1). |

## Test strategy

Vitest, Given/When/Then, `sut`. `start` runs with fake timers. The gate is the type check, the lint and the unit tests. Mutation runs on
`src/caffeinate.ts`, `src/keep-awake.ts` and the changed lines. `src/processes.ts` does not change.

**The stub**, `test/caffeinate.ts`. It writes its pid and its arguments, then ends with the process that `-w` names, as the real one does:

```sh
#!/bin/sh
echo "$$ $*" >> '<record>'
while kill -0 "$3" 2>/dev/null; do sleep 0.1; done
```

- `caffeinated(root)` gives the recorded pids and arguments. `isRunning(pid)` sends the signal 0, which `test/signal-guard.ts` lets through.
- `spawn` answers before the stub has written. `until(isSo)` loops on `setImmediate` of `node:timers/promises`, which the fake timers leave
  alone: the clock of the test does not move. `vi.waitFor` would move it.
- The scenes that do not look at it pass `/usr/bin/true`, which exists on macOS and on the CI image, and leaves no process behind.

First red test, in `test/awake.test.ts`: `Given a session at work, When start waits for its status, Then the system command runs`.

| Clause of the evidence | Test |
|---|---|
| Runs while a session works | `openScene('working', 'OPEN')`: one running stub, its arguments are `-i -w <process.pid>` |
| Runs while an ask is pending | mode `waiting: sandbox request`, six polls: the journal holds `ask`, the same one stub runs |
| Ended when `start` waits for a merge | the same scene as the first, then the status `FINISHED …/pull/1`: the journal holds `awaiting-merge`, no stub runs, `start` still waits |
| Ends when `start` is killed | the real `craftory.ts start T-001` in a child process, as `runEntry` of `test/cli.test.ts` starts it: `HOME` is the root, the stubs are first on the `PATH`. Once the stub runs with `-w <pid of the child>`, the child gets `SIGKILL` and the stub ends |
| Never started with the setting off | `keepAwake: 'never'`: `expect(await toEnd(…)).toBe('ended')` first (`docs/lessons/010`), then no call is recorded |

| Other behaviour | Test |
|---|---|
| Three items whose pull requests are merged | one call in all: no gap between two items |
| A cleanup after a merge wait | a second call |
| `start` throws | no stub runs after the rejection |
| The program is absent | `ended`, each item built, the line printed |
| The program is a link to itself | `hold` does not throw, the line printed |
| `release` with nothing held | no throw |
| `hold` then `release` at once on an absent program | in a child process with `detached: true`, which must end with the code 0. **Never in the process of the tests**: with the check removed, the signal would end the whole run |
| The setting | `test/keep-awake.test.ts`, the shape of `test/on-blocked.test.ts`, its seeded property included |
| The command line | `test/cli.test.ts`: `policy` and `init` with the entry, a refused value that changes nothing, no question asked; `keep-awake=always` in each printed list, `keepAwake` in the policy lines, the usage text. `test/approvals.test.ts`: the text of the refusal |

`caffeinate: '/usr/bin/true'` is added to the `Start` or `Invocation` of `test/scene.ts` and of the tests `cli`, `hand-off`, `loop`,
`parallel`, `pause`, `restart`, `retry` and `start`.

Seen on a throwaway copy, with the adapter and the change of `src/start.ts`, before the setting was added to the command line:

| Check | Seen |
|---|---|
| The five clauses of the evidence | the command ran or had ended as said. For the setting off, no failed start was printed on an absent program |
| Three merged items | one call |
| The existing suite, with the new field in its scenes only | 3049 tests pass |
| The type check | passes |
| The setting on the command line, the lint, mutation | not run |

## Out of scope

- A platform other than macOS: the brief leaves it out. `start` says there that the machine may sleep, and goes on.
- A closed lid, a low battery, a sleep asked by the owner: no assertion prevents them (E22, R8).
- The display: it may sleep, the sessions do not need it.
- A row in `preflight` or in `status`: no evidence asks for one.
- The end of the wait on a session dead past the resume limit: F-056.
- The sessions after craftory is killed: nothing holds the machine for them until the next `start`.
