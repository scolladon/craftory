# Design — retry-continue-same-run

> Brief: F-019 (HND-7). `craftory retry <item>` continues the run of an item while the engine has it open: remove
> the old `status`, stop the session, wait for its exit, resume it by its full id. Never a second run beside an open one.
> Status: self-reviewed ×2

## Context

- **What exists.** `start` adopts an open run, waits, ends it and goes on (F-018). `resumeSession` resumes by full
  id and stops a copy. `pidOf` and `exited` tell when a stop has ended. `refuseReplaced` makes the newest start win.
- **What is missing.** The order, and a way to read a closed run as open again. Today `openRun` and `hasOutcome` see
  the old `status` and `blocked` lines, and `unsettledRun` sees the old `settled` line.
- **Measured before.** PB12: one retry went on to `FINISHED`, same session id, same run key, $0.40. PB3: a resume
  sent before the process has exited starts a copy with no guard, 5 of 5.
- **Rulings kept.** R-119, R-121, R-126, R-127, R-129, R-134, R-137, R-140, R-141, R-146, R-149 to R-157. D-1, D-2,
  D-5, D-7, D-8.
- **Rulings touched.** R-116 and R-118: an accept, then `start`, builds the item again (C7). R-118: a halt ends with
  an accept, a skip or a park (C4). R-138: resumes are counted per session (C3). R-135: one more stop cause.

## Requirements

1. R1. A blocked item is retried and ends `FINISHED`: same session id, same state directory, one launch, one outcome
   for each attempt.
2. R2. While the process of the session lives, nothing is resumed.
3. R3. A kill at any step of the retry never gives two sessions nor a second launch. The next `start` goes on.
4. R4. No start launches an item whose run is open in the engine.
5. R5. A retry that is refused writes nothing and calls no `claude`.

## Design

The design assumes the recommended option of each candidate.

```
craftory retry T-001 "the key is rotated"
   │
   ├─ last run of the project not settled ─► refused   (it works, or its end is not done)
   ├─ a pull request is awaited ───────────► refused
   ├─ T-001 never had a session ───────────► refused
   ├─ its status names a pull request ─────► refused   (the engine closed the run: F-020)
   ▼
 journal: retry ─► start, same process ─► journal: start
                                            │  a retry with no `resume` line after it?
                                            ▼
                    remove `status` ─► read the pid ─► claude stop ─► wait for the exit
                                            │
                  newer start? ends here ◄──┤──► status there, or cut? no resume, the run is ended
                                            ▼
                      journal: resume ─► claude --bg --resume <full id> <text>
                                            │
                                            ▼
                           the wait and the end of any adopted run
```

Example of the journal, from the prototype:

```
launch session status blocked stop settled run   ← attempt 1
retry start stop resume status done stop settled run   ← attempt 2, same state directory, same session
launch session ...                                ← the next item
```

### `src/journal.ts`

```ts
export type StopCause = 'status' | 'pause' | 'copy' | 'retry';
export type ResumeCause = 'crash' | 'retry';

| { kind: 'retry'; path: string; stateDir: string; origin: Origin; message?: string }
| { kind: 'resume'; path: string; fullId: string; cause: ResumeCause }
```

- `retry` has no `item`: the state directory names the launch, which holds it, and no code would read it (R-113).
- An old `resume` line has no `cause`. It is read as a crash.

### `src/hand-off.ts`

```ts
export type HandOff = ... & {
  readonly session: Of<'session'> | undefined;
  readonly retry: Of<'retry'> | undefined;
  readonly since: readonly JournalEvent[];      // after the last retry of the launch, else after the launch
};

export const lastHandOff = (home, path): HandOff | undefined;      // the launch of the last `launch` or `retry` line
export const lastRunOf = (home, path, item): Run | undefined;      // the last launch of the item, with its session
export const isOver = (stateDir: string): boolean;                 // the status names a pull request
export const stillUnsettled = (home, run: Run): Run | undefined;   // moved here from start.ts
```

`openRun`, `unsettledRun`, `isSettled`, `hasOutcome` and `settleRun` read `since`. The lines of attempt 1 are out of
it, so they need no change. The session is found by the name on the launch (R-142), not in `since`: its line comes
before the retry.

### Two attempts in one state directory

Lesson 001 compares the state directory. **That is not enough after a retry.**

```
 pause --now   stop ─ blocked ─ exit ─ settled
 start         ........ stop ─ wait for the exit ─────────────┬─ SIGKILL what holds the state directory ─ settled
 retry                                   retry ─ start ─ resume                    ▲
                                                          the resumed session ─────┘
```

Two processes can end one run (R-146). The slower one then ends the attempt it never read. In the prototype, with
the state directory alone: the process of attempt 2 got `SIGKILL`, and a `settled` line came after the `retry`
line, so nobody waited for attempt 2.

| Change | Why |
|---|---|
| `stillUnsettled` also compares `retry?.at` | It names the attempt. No new field |
| `settleAfterExit(home, run, pid)` calls it after `exited(pid)`, and returns when the run is another one | The wait is where the retry can come |
| `settleRun` calls it once more after `pidOf`, before `claude stop` | A retry can resume the session while `claude agents` answers |
| `settleAfterExit` writes `settled` itself. `settleRun` and `cutRun` no longer do | From the check to `settled` there is no wait |

A retry is refused while the last run is not settled. That alone leaves the case above: the faster process has
written `settled`. The rest of the older process, `recordRunId` and the look for the next item, does no harm. A
`run` line is tied to nothing, and `refuseBuilding` throws before a launch.

### `src/retry.ts`, new

```ts
export type RetryOrder = { readonly item: string; readonly message: string | undefined };

export const orderRetry = (home: string, project: Project, order: RetryOrder): void;   // refuses, or appends `retry`
export const isRetryPending = ({ retry, since }: Run): boolean;                        // no `resume` in `since`
export const resumeRetried = (claude: string, home: string, run: Run): void;           // one printed line, then the resume
```

The text is the one of PB12. The owner's words follow after an empty line, in the same argument:

```
The owner has removed what blocked this run. Continue the same run to its end.

the key is rotated
```

| Refused because | Printed, exit 1 |
|---|---|
| The last run of the project is not settled | `toy-T-001-1 has not ended: craftory start goes on with it` |
| A merge is awaited | `T-002 waits for the merge of <url>` |
| No launch of the item has a session | `T-009 has no run to continue` |
| The engine closed the run | `the run of T-001 is over: FINISHED <url>` (through `printable`) |

### Other files

| File | Change |
|---|---|
| `src/start.ts` | `adopt` first calls `carryOutRetry` when a retry is pending. `resumeRun(run, stopped, resume)` takes `resumeCrashed` or `resumeRetried`: both read the run again and call `refuseReplaced` before, and stop the session again when it was cut during the resume. `buildFrom` calls `refuseOpen(run, item)` before a launch |
| `src/session-host.ts` | `resumeSession(claude, home, session, { cause, message })`. The crash text moves to `src/crash.ts` |
| `src/crash.ts` | `resumesOf` counts the `resume` lines after the last one whose cause is `retry` |
| `src/state-dir.ts` | `removeStatus(stateDir)`, with `force`: a cut run has none |
| `src/leftovers.ts`, `src/pause.ts` | See above |
| `src/cli.ts` | `retry <item> [<message>]`, then `start` with no item. Three positionals are a usage error |

```ts
// A retry cut before its resume is carried out from its first step.
const carryOutRetry = async (run: Ordered, open: Run): Promise<void> => {
  const { claude, home } = run;
  removeStatus(open.stateDir);
  const pid = pidOf(claude, open.fullId);
  refuseReplaced(run);
  stopSession(claude, home, open, 'retry');
  await exited(pid);
  resumeRun(run, open, resumeRetried);
};
```

`refuseReplaced` comes after the answer of `claude agents`: a newer start may have resumed the session meanwhile.

craft refuses to write a `status` over another one (exit 4 of its driver script, by craft's text). The removal is needed, not tidy.

### A kill at each step

Killed before and after each of the 9 journal lines of a retry, then `craftory start`:

| Killed | The next `start` |
|---|---|
| Before the `retry` line | The item is still blocked, its `status` still there. The owner types the retry again |
| After `retry`, `start` or `stop`, or during the wait for the exit | Does every step from the removal. One resume, with the owner's words |
| **After the `resume` line, before `claude` starts** | Nothing is resumed for 90 s. Then one resume, as a crash, with the crash text. **The owner's words are lost to the session**, not to the journal |
| During the resume, or later | An adopted run, as in F-018 |

The third row is the time between an append and the start of a process. Closing it is possible (C1, option c), at the
price of a session told twice.

`retry` line first or removal first:

| Order | Killed between the two | Another reader between the two |
|---|---|---|
| `retry`, then removal | The next start removes the `status` and goes on. Nothing is lost | A `start` knows that the retry is pending. `pause --now` sees the old `status` and stops nothing: no session works then. The next `start` carries out the retry |
| Removal, then `retry` | The order and the words are lost, the item stays blocked | None |

HND-5 says the same: journal it before any file changes.

### Edge behaviour

| Case | What happens |
|---|---|
| The owner attached the blocked session, and it works | It is stopped. The resume waits for its exit |
| It writes a new `status` while it is stopped | No resume. That status is the end of the attempt. Killed right there, the next start removes it, and the resumed session has to write it again |
| It had finished before the retry | `status` holds `FINISHED`: refused as over. The item stays blocked in the journal, and `start T-001` can build it again, as today |
| `pause --now` during the wait for the exit | No resume. The item is blocked again |
| A start of the project is alive | It can only be between `settled` and its next launch. It ends, or throws. The retry is the newest start |
| Two retries in a row | The second is refused: the first one is not settled |
| The project is paused | The `start` of the retry ends the pause (R-122) |
| The retried run ends blocked again | Told, exit 0 (R-155). It can be retried again |
| Blocked again for the same reason | Printed, but no second `state` line: R-120 starts again at a launch only |
| The retried run is done | The loop goes on: its election, then the next item |
| `claude` refuses the resume | `start` throws. The next start waits 90 s, then resumes as a crash |
| A listing gap hides the pid of an attached session | No exit to wait for. The resume starts a copy, which is stopped (R-140). The run goes on as a crash 90 s later |

Limits, not seen on a real run: a retry of a halted item, of a run cut by `pause --now`, and of a run whose main
branch moved since. `BLOCKED integrate: ambiguous PR history` is written after craft closed the run, but reads as
open. By craft's text, the retry then costs one turn and gets the same line.

### Tried

A throwaway copy holds this code.

| Check | Seen |
|---|---|
| `src` | 147 lines added, 45 removed. Type check passes on `src` |
| New checks | 30: the evidence, 18 kills, `pause --now` at two points, two processes ending one run, the refusals. All as written above. A newer start during the wait for the exit, and two retries in a row, were read in the code, not run |
| Existing tests, unchanged | 462 of 480 pass. 18 fail: 12 rows of the usage text, 4 on the shape of a `resume`, 2 on C7 (`test/loop.test.ts`: "Given a halted project, When the item that halted it is accepted" and "Given the blocked item T-001, When start is asked for T-001") |
| State directory alone in `stillUnsettled` | Red: `SIGKILL` on attempt 2 and a `settled` line after `retry` |
| Mutation, lint, real session | Not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | The line that opens the run again, and its order | (a) `retry` first, then the removal, the stop, the exit, `resume`, `claude` · (b) The removal, then `retry`, and the rest as (a) · (c) As (a), but `resume` is written after `claude` answered | (a) | HND-5 journals before a file changes. (b) loses the order and the words when killed between the two. (c) never loses the words, but a kill during the resume stops a working session and tells it the same twice, and it breaks R-056. The price of (a): the words are lost in the gap between the `resume` line and `claude`. Trade-off: opening-a-closed-run -> retry-line-first. ASK(a\|b\|c): the owner asked for this choice |
| C2 | Who waits on the retried run | (a) `retry` writes the order, then becomes the `start` of the project. It is refused while the last run is not settled or a merge is awaited · (b) `retry` writes the order and returns. The owner types `start` | (a) | One command, and a live start gives way as for any newer start (R-150). The steps are in `start` in both: (b) saves one call, and nothing happens until `start` is typed. The price of (a): `retry` holds the terminal and goes on with the next items. Trade-off: carrying-out-a-retry -> becomes-the-start. ASK(a\|b): R-125 has `pause --now` do its own work and return |
| C3 | A retry and the 2 crash resumes | (a) It does not count, and the count starts again after it · (b) It does not count, and the earlier crashes still do · (c) It counts | (a) | The owner has looked at the run, so a new crash is a new fact. (c) needs no `cause`, but after one crash and one retry no crash is resumed. The price of (a): each retry can pay 2 more resumes. Each one is an order of the owner, so it ends. Trade-off: resumes-after-a-retry -> starts-again. ASK(a\|b\|c): it changes R-138, and R-152 refused a count that starts again at a restart |
| C4 | Which items can be retried | (a) Any item whose run the engine has open: blocked, halted, cut by `pause --now` · (b) Blocked and cut · (c) Blocked by a `status` only | (a) | (a) reads the run, not the standing, so an item accepted again can be retried too. With C7 (a), a halted item under (b), or a cut one under (c), could not be built again at all. The price: a halt is an unknown verb, and what a retry does to that run was never seen. Trade-off: item-that-can-be-retried -> run-still-open. ASK(a\|b\|c): R-118 names three orders that end a halt, and a retry goes past it |
| C5 | How craftory knows that the engine has the run open | (a) From the `status` file: over when it names a pull request (`FINISHED`, `BLOCKED integrate: not merged`), else open. `retry` prints `the run of T-001 is over: <status>` and does nothing · (b) From craft's ledger in `.git/craft-runs` · (c) It always resumes, and craft answers | (a) | craft's text: a driven stop leaves the ledger open, and only its Done step closes it. (b) is the true sign, but ties craftory to a private file, and the slug has to be known. (c) pays a turn. The price of (a): a ledger closed by hand reads as open, and `ambiguous PR history` too. Trade-off: sign-of-an-open-run -> status-file. ASK(a\|b\|c): the owner asked for this choice |
| C6 | An item that is not the last run | (a) It is retried, when the last run of the project is settled and no merge is awaited · (b) Only the last run can be retried | (a) | R-116 lets the owner build T-002 while T-001 is blocked. With (b) and C7 (a), T-001 is then stuck until F-020. `lastRunOf` is needed by C7 anyway. A retry beside an awaited merge would hide that merge: `awaitedMerge` reads the last one only. The price: that retry is refused and has to be typed again after the merge, and a run continued on an older base was never seen. Trade-off: retry-of-an-older-run -> allowed-when-idle. ASK(a\|b): the owner asked for this choice |
| C7 | `start` of an item whose run is open | (a) It throws before the launch: `the run of T-001 is still open: craftory retry T-001 continues it`. `accept` stays a plain order · (b) `start` carries out a retry by itself · (c) As today: a second run | (a) | (c) is what F-019 forbids. PB12: it costs $0.40, ends `BLOCKED resolve`, and becomes the last run of the item, so a later retry continues the wrong one. (b) pays, and tells the session that the cause is gone when nobody said so. The price of (a): once T-001 is accepted again, a bare `start` that reaches it throws and does not go on to T-003. And until F-020, an item whose old run was discarded by hand cannot be built again. Trade-off: start-of-an-open-run -> refused. ASK(a\|b\|c): it reverses a part of R-116 and R-118, and changes two tests |
| C8 | Two attempts in one state directory | (a) `stillUnsettled` also compares the time of the `retry` line, and is called after the wait for the exit · (b) The state directory alone | (a) | (b) killed the resumed session in the prototype. Trade-off: sign-of-the-same-attempt -> retry-line. Basis: lesson 001, HND-5 |
| C9 | How the owner's words are given | (a) One optional argument after the item · (b) A `--message` flag | (a) | It is the shortest, and three arguments are a usage error, so words without quotes are never cut in silence. Trade-off: optional-words-of-an-order -> positional. Basis: R-084, DOCTRINE(D-1) |

C4, C6 and C7 hold together. With C7 (c), C4 (b) and C6 (b) leave no item stuck.

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No paid run, no signal to a process the test did not start.

**What the second evidence covers.** "A retry while the session is alive resumes nothing" is two cases:

| Case | Expected |
|---|---|
| The run is open and works | Refused. No journal line, no `claude` call |
| The item is blocked, and its session lives (the owner attached it) | Stopped once. No resume while the process lives, one after its exit |

First red tests, in `test/retry.test.ts` (new):

- `Given a blocked item, When it is retried, Then it ends FINISHED in the same session and the same state directory, launched once`
- `Given a blocked item whose session is alive, When it is retried, Then nothing is resumed until its process has exited`
- `Given an item that works, When it is retried, Then it throws, journals nothing and calls no claude`

Then:

- `Given a retry with the words of the owner, When the session is resumed, Then they follow the fixed text in one argument` (with a quote, a `$` and a backtick)
- `Given craftory killed $when line $line of a retry, When it is started again, Then the session is resumed once and T-001 is launched once`. The row after `resume` expects the crash text, after 100 s
- `Given two processes that end one run, When the item is retried before the second one is done, Then the second one ends no process and does not settle the retry`. The live start must be an **adopted** run: a start that waits on its own launch does not end a cut run
- `Given a retry that waits for the exit, When the project is paused now, Then nothing is resumed and the item is blocked`
- `Given a retry that waits for the exit, When a newer start comes, Then the older one does not resume`
- `Given a session resumed twice after crashes, When its item is retried and it crashes again, Then it is resumed twice more`
- `Given T-002 was built after T-001 was blocked, When T-001 is retried, Then the session of T-001 is resumed`
- `Given a run that ended as $status, When its item is retried, Then it throws that the run is over`, for `FINISHED` and `not merged`
- `Given a pull request that is awaited, When another item is retried, Then it throws and journals nothing`
- `Given $standing item T-001 whose run is open, When start is asked for it, Then it throws and launches nothing`, for blocked, halted, cut and accepted again. It replaces the two tests of `test/loop.test.ts`; the row `T-002` of the second one stays

| Existing file | Change |
|---|---|
| `test/claude-stub.ts` | Mode `blocked`: the first run ends `BLOCKED`. A resume is not counted as a launch, answers its own short id, makes the session alive again, and writes `FINISHED` with the `wx` flag. The flag fails when the old `status` is still there, as craft does |
| `test/session.ts` | Exports `stateDirIn` |
| `test/session-host.test.ts`, `test/crash.test.ts`, `test/silence.test.ts`, `test/start.test.ts` | The new argument of `resumeSession`, the `cause` of a `resume` |
| `test/cli.test.ts` | The usage text, `retry` with no item and with three arguments, one retry through `craftory` |

Kills use the mock of `src/journal.ts` of `test/hand-off.test.ts`. The mode that lists a live pid uses `startProcess`.
`test/signal-guard.ts` stays in `setupFiles`. `src/processes.ts` does not change: no `mutation` label.

## Out of scope

- `retry --fresh`, and a retry of a run the engine closed: F-020, which removes what the old run left.
- The owner's confirmation: F-026. A raised cap: F-028. A retry asked by message: F-038.
- The words of the owner in a crash resume: only the gap of C1 needs them (D-1).
