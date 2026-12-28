# Design — status-view

> Brief: F-040 (OBS-1, ASK-6, BKL-5, H7). `craftory status` shows where the project stands and names the command that
> answers each thing that waits. After each item `start` records the ids that appeared in the backlog and the ids ticked.
> Status: self-reviewed ×3, candidates C1 to C11 adopted as R-295 to R-305

## Context

- **What exists.** `restingState` (`src/project-state.ts`:167) gives the state and what ends it. `pendingAsks`
  (`src/asks.ts`:87), `itemBudget` (`src/budget.ts`:52), `pendingEstimate` (`src/estimate.ts`:47), `openRun`
  (`src/hand-off.ts`:135), `silenceOf` (`src/silence.ts`:26). All are queries. Nothing prints them together.
- **What is missing.** The command, the time in a session state, the engine phase, the record of BKL-5.
- **Name.** `src/status.ts` is the status contract of a run. The view is `src/status-view.ts`.
- **Prior design.** `pause-skip-project-states.md`, `asks-detected-in-time.md`, `estimate-before-start.md`,
  `on-blocked-ask-or-next.md`, `backlog-reader-and-lint.md`.
- **Rulings kept.** R-002, R-072, R-077, R-082, R-086, R-113, R-115, R-118, R-120, R-133, R-150, R-164, R-227, R-228,
  R-231, R-249, R-270, R-276 to R-282, R-291. None is reopened.
- **Lessons.** 001: the journal is read after the answers of `git` and `claude`. 002: a printed command must work in the
  state where it is printed. 007: the phase is matched on a recorded line. 008: an unknown time or spend is said, never guessed.

**A proposed item is already never built by election.** `openItems` keeps only what stands as `accepted`
(`src/scope.ts`:80). `firstReady` and `judge` take their item from it (`src/scheduler.ts`:39 and :48). An id with no line
in the journal is `proposed` (`src/scope.ts`:39). So no election code changes. The one way to build a proposed item is the
owner's own `craftory start <id>` (R-086).

## Requirements

1. R1. `craftory status` prints the view of the project registered at the current directory, and exits 0.
2. R2. It writes nothing in the journal, orders nothing, and cannot make a running `start` fail.
3. R3. While a run is open it shows the item, the session and its state, the time in that state, the phase of craft when its
   run record names one, the spend against the cap, and each pending ask with its kind and age.
4. R4. While no run is open it shows the state of the project with its reason and what ends it, or the item that is next.
5. R5. It shows each blocked, capped and awaiting-merge item with its reason, each estimate to approve, the proposed items,
   and the counts of done, open, skipped and proposed items.
6. R6. Each thing that waits names the command that answers it, and that command works at that moment.
7. R7. What is not known is said to be unknown, or left out. It is never shown as zero.
8. R8. After each item, `start` journals the ids that appeared and the ids ticked, a run adopted after a restart included.

## Design

The text follows the pick of each candidate.

```
craftory status
   │
   ├─► git fetch into refs/craftory/look     its own ref: a fetch into the ref of start can end start
   ├─► claude agents --json --all            the state of the sessions
   └─► the journal, read last                a run may end while git and claude answer
          │
          ├─ a run is open ───────► item · session · phase · spend · asks
          ├─ no run is open ──────► the state and what ends it, or the next item
          └─ always ──────────────► stopped items · estimates · proposed · counts

craftory start                                                         the only one that writes
   fetch ─► `backlog` line ─► launch T-001 … end ─► fetch ─► `backlog` line ─► launch T-002
```

### The output

Printed by the prototype. T-005 is ticked, T-004 skipped, `on-blocked` is `next`.

```
$ craftory status
toy is building T-002
  ends with: its status; when no craftory start runs, craftory start goes on with it
  session: toy-T-002-1, waiting (input needed) for 4 min: claude attach 92888960 opens it
  phase: implementation
  spend: 3487598 of 20000000 tokens
  ask, for 4 min: toy-T-002-1 waits for the owner on a question: claude attach 92888960 opens it
T-001 is blocked: BLOCKED build: tests are red
  ends with: craftory skip or park T-001, or craftory retry T-001 once T-002 has ended
proposed: T-009, T-010
  ends with: craftory accept or park <item>
done 1, open 2, skipped 1, proposed 2
```

With no run open, the first lines are one of these. The rest of the view does not change.

```
toy is stalled: T-001 is blocked: BLOCKED build: tests are red; T-003 depends on T-001 (blocked)
  ends with: the dependency ticked, or craftory retry, accept, skip or park <item>

toy is waiting: T-001 has an estimate to approve: 4000000 tokens, cap 20000000 tokens
  ends with: craftory accept T-001 then craftory start T-001, or craftory skip or park T-001

toy builds nothing: T-001 is next
  ends with: craftory start
```

The other lines of an item:

```
T-LOST is capped: 3 of 2 tokens spent
  ends with: craftory skip or park T-LOST, or craftory retry --cap <tokens> T-LOST once T-001 has ended
T-001 waits for the merge of https://example.test/toy/pull/1
  ends with: the pull request merged or closed
```

### What each line reads

| Line | Source | Rule |
|---|---|---|
| `is building` | `unsettledHandOff`, `openRun` | A cleanup reads `is cleaning up after T-001`. A launch with no session line yet: `session: toy-T-002-2, not seen yet` |
| state | `restingState`, then the last check of the CLI, then for the next item: its spend at its cap (`spentRefusal`), its run still open (`openRefusal`), its estimate | The order in which `start` meets them. A refusal reads `is waiting`, with the words of the error of `start` |
| next item | `itemOfDiscard` when no halt, pause or merge holds the project, else `nextItem(scope, last && promptAfter(last))` | A pending discard comes before any stall, block or election. Else the same election as `buildNext` in `src/start.ts` |
| `session` | the listing, the recorded events | See below |
| `silence` | `silenceOf` | Only when it says something: a background task, a dead session, a listing gap |
| `phase` | the run record of craft | See below. Not for a cleanup |
| `spend` | `spendLine`, new in `src/budget.ts` | A cleanup counts against `system-cap`. A session with no transcript: `at least 0 of 20000000 tokens: a session has no transcript` |
| `ask` | `pendingAsks` of the open run | Only while its run is open (R-281), and not for a dead session. The words of `askLine` |
| stopped items | the last standing of each id in the journal | An id ticked in the backlog is left out. One whose line is lost stays: a lost line is no proof (lesson 008) |
| estimates | each open item with a `pendingEstimate` that `needsApproval` | One that needs no approval is not shown |
| `proposed` | unticked ids that stand as `proposed` | From the backlog as it is now, not from the `backlog` lines |
| counts | the ids of the backlog | done: ticked or standing `done` (R-096). open: accepted (PRD §6). The blocked, capped, parked and awaiting ones are in none |

### The commands

| Item | Nothing builds, no merge awaited | Else |
|---|---|---|
| blocked | `craftory skip or park T-001, or craftory retry T-001` | `… or craftory retry T-001 once T-002 has ended` |
| blocked or capped, its spend at its cap (`retryOrder`) | the same with `retry --cap <tokens> T-001` | the same |

`refuseBusy` in `src/retry.ts` refuses a retry while a run is not settled or a merge is awaited: the view reads the same two
queries. `accept` is not named: it does not help while the run of the item is open (R-164). The text of `tellPassedOver`
(R-291) does not change: it is printed when `start` is about to launch, and its words fit that moment.

While the transcript of an item cannot be read, `start` and each retry of the item are refused, `--fresh` included: the view
names `craftory skip or park T-001` alone, on the line of a stopped item and for the next one. When a stop holds the
project, the head above keeps the general order of `start`.

The view gives a retry in the words of `start`. That retry can still be refused for a reason that only it checks: a session
no longer listed, a hook copy that changed, the pending discard of another item. Its refusal then names the order.

### The state of a session, and the time in it

The listing gives `status` and `waitingFor`, and no time: none of the 376 entries recorded in `docs/probes/` has a time
but `startedAt`. The time comes from the recorded events.

| Listing | Shown | Since |
|---|---|---|
| `status: waiting` | `waiting (input needed)` | the first pending ask |
| `status: busy` | `busy` | the first event of the main thread after its last `Stop` or `SessionEnd` |
| `status: idle` | `idle` | the last event of the main thread, when it is a `Stop` or a `SessionEnd` |
| a pid, no status | `alive` | not shown |
| no pid | `dead` | the last recorded event |
| not listed, or no answer | `unknown` | not shown |
| another word | that word, through `printable` | not shown |

With no `start` running, no ask is journaled. The session line still says `waiting (input needed)` and names `claude attach`.

### The phase

The last `PHASE-START` of the run record. Recorded lines, `docs/probes/PB12/steps.jsonl`:10:

```
capitalize-text planning PHASE-START(planning): 2026-12-22T21:43:39Z
capitalize-text implementation BOUNDARY-CROSSED(implementation): not compacted: context 118475 below 120000
capitalize-text workspace PHASE-DONE(workspace): worktree ../craftory-toy-capitalize-text on …
capitalize-text implementation PHASE-START(implementation): 2026-12-22T21:44:47Z
```

The third line shows why the second word of the last line is not the phase: a phase can end after another one began.
`/^\S+ ([a-z][a-z0-9-]*) PHASE-START\(\1\): \S+$/`, on each line between two `\n`, finds, on the whole record, `workspace`, `design`, `planning`,
`implementation`, `documentation`, `propose`. No record, or none of these lines: no `phase` line.

### The record of BKL-5: `src/backlog-record.ts`, new

```ts
| {
    // The ids of the backlog that no line before held, and the ids ticked since.
    readonly kind: 'backlog';
    readonly path: string;
    readonly appeared: readonly string[];
    readonly ticked: readonly string[];
  }

export const recordBacklog = (home: string, scope: Scope): void => …
```

- It compares the backlog just fetched with all the `backlog` lines of the project. Nothing new: no line.
- The first line of a project holds every id: it is the starting point. A project started by an older craftory gets it at its
  next `start`.
- `start` calls it after each of its two `freshScope`. The line after the end of an item holds what came during it.
- Seen: T-010 is published while T-001 builds, and T-001 is ticked.

```
start   backlog appeared=[T-001,T-002,T-003] ticked=[]   launch T-001   done T-001
backlog appeared=[T-010] ticked=[T-001]   launch T-002   done T-002   launch T-003   done T-003
```

T-010 is never launched. The `backlog` lines are the same when a second `start` adopts T-001.

### The files

| File | Change |
|---|---|
| `src/status-view.ts`, new | `statusView({ claude, home, project }): readonly string[]`, a query. About 250 lines |
| `src/session-state.ts`, new | `sessionStateOf(listed, events, asks)`: `{ state, since }` |
| `src/run-record.ts`, new | `runRecord(home, run): string \| undefined`, moved out of `src/boundary.ts`, and `phaseIn(record)` |
| `src/backlog-record.ts`, new | `recordBacklog` |
| `src/age.ts`, new | `ageOf(since)`: `less than 1 min`, `12 min`, `3 h 4 min` |
| `src/boundary.ts` | `isAtBoundary` reads through `runRecord`. Its tests do not change |
| `src/asks.ts` | `WAITS` and `askLine` come from `src/start.ts`, exported |
| `src/budget.ts` | `runBudget`, taken out of `cleanupExcess`, and `spendLine` |
| `src/project-state.ts` | `stateLines`, taken out of `tell` |
| `src/recorder.ts` | `mainThreadOf`, taken out of `lastOfMainThread` |
| `src/default-branch.ts` | `LOOK_BRANCH`, and an optional `ref` on the two functions |
| `src/estimate.ts`, `src/session-host.ts`, `src/scope.ts` | `approvalState`, `listedSessions` and `StandingEvent` are exported |
| `src/journal.ts` | the `backlog` event |
| `src/start.ts` | two calls of `recordBacklog`; `WAITS` and `askLine` leave. 672 lines become 663 |
| `src/cli.ts` | `status` in the usage and in `craftory`; it prints the lines. An argument is a usage error. `lintBacklog` passes `LOOK_BRANCH`: it fetches into the ref of `start` today, and can end one (R-296) |

`printable` is applied where text of another program enters: the status and `waitingFor` of the listing, and the failure of
the CLI check. The reasons of the journal went through it when they were written.

### Edge behaviour

| Case | What is shown |
|---|---|
| No `start` was ever run | `toy builds nothing: T-001 is next`, `craftory start` |
| `start` was killed while T-001 builds | `is building T-001`, the session as listed, and `craftory start goes on with it` |
| `start` is between two items | `builds nothing: T-002 is next`, for the seconds it takes |
| `pause` given while T-001 builds | `is building`: a pause takes effect after the hand-off (ORD-4). Then `paused` |
| The last check of the CLI failed, an item is ready | `toy is halted: claude 9.9.9: no hook ran`, with its fix |
| The same, with a run open | `is building`. The next `start` prints the halt again |
| An id is accepted twice, or twice in the backlog | Counted once |
| The transcript of a finished item is broken | The view names `craftory start`, and `start` then throws with the name of the file, as in `estimate-before-start.md`. Never seen: accepted |
| The fetch fails | The command throws, as `backlog lint` does |
| A transcript cannot be read | The view stays. A stopped item, the next item and the `spend:` line each say `the spend of … cannot be read: …`, and the phase says `cannot be read: …` |
| `craftory status` typed inside an item session | Denied by the guard, as each command of craftory (`src/guard.ts`:56) |

### Tried

A throwaway copy holds this code. It passes the type check of `src` and the lint. The stubs, real git, no live session.

| Probe | Seen |
|---|---|
| Two loops of 40 fetches into `refs/craftory/default`, while 40 commits are pushed | 21 fail: `cannot lock ref 'refs/craftory/default': is at … but expected …`. In `start` that error ends the loop |
| The same, one of the two into `refs/craftory/look` | 0 fail |
| The view, about 15 times in the states above | Each output of this document. The journal is the same byte for byte |
| The existing suite | 99 tests fail: 19 on the text of the usage, 80 that list the exact lines of a journal. With `recordBacklog` turned off, the 19 only |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Does `status` write? | (a) It only reads; `start` alone journals · (b) It also journals the state and the asks it sees | (a) | A view that writes can race a `start`, and the evidence is that the view matches the journal. A query has no effect. Trade-off: look-that-writes -> read-only. Basis: PRINCIPLE(CQS), DOCTRINE(D-2), R-120 |
| C2 | How `status` reads the backlog | (a) A fetch into a ref of its own · (b) A fetch into the ref of `start` · (c) No fetch, the ref as `start` left it | (a) | BKL-3 asks for a fetch. (b) made 21 of 80 fetches fail, and a failed fetch ends `start`. (c) misses what came since, and fails before the first `start`. Trade-off: look-beside-a-start -> own-ref. Basis: PRD(BKL-3), R-077 |
| C3 | What is shown when no `start` runs | (a) The state computed now, else the next item and `craftory start`; with a run open, the same view, which says what to do if no `start` runs · (b) The last journaled state · (c) A pid on the `start` line, to say whether one runs | (a) | (b) is stale after each order. (c) was refused by R-150, and `craftory start` is right in both cases, since it takes over. Trade-off: project-state-storage -> computed. Basis: R-120, R-150, R-149, DOCTRINE(D-1) |
| C4 | How the ids that appear are recorded | (a) One `backlog` line, compared with the lines before it; the first one holds every id · (b) The backlog before and after the item, in the memory of `start` · (c) A file in the home | (a) | (b) loses the item whose `start` was ended during the wait for its merge, which is where ids get ticked. (c) puts state out of the journal, against OBS-2. Cost: 80 existing tests list one more line. Trade-off: sign-of-a-seen-id -> journal-lines. Basis: PRD(BKL-5, OBS-2), PRECEDENT(R-280), R-149 |
| C5 | A line when nothing changed | (a) None · (b) An empty line after each item | (a) | No line says the same. Trade-off: record-with-nothing-new -> no-line. Basis: R-120, DOCTRINE(D-1) |
| C6 | One project or all | (a) The one registered at the current directory · (b) All of them · (c) A name as an argument | (a) | Every command does so. (b) makes one fetch per project and names commands that must be typed elsewhere. Trade-off: project-of-a-command -> current-directory. Basis: PRECEDENT(R-072), DOCTRINE(D-1) |
| C7 | The time in a session state | (a) From the recorded events; left out when they do not say · (b) A new journal line at each change · (c) `startedAt` of the listing | (a) | R-130 journals no change of a session. (c) is the start of the process, not of the state. Trade-off: time-of-a-session-state -> recorded-events. Basis: R-130, R-276, lesson 008 |
| C8 | Asks when no `start` watches | (a) The journaled ones, beside the state the listing gives · (b) Detect them again in the view | (a) | The brief reuses the pending asks. The session line already says `waiting (input needed)` and how to open it. Trade-off: sign-of-a-pending-ask -> journal-lines. Basis: PRECEDENT(R-280), DOCTRINE(D-1) |
| C9 | The sign of the phase | (a) The last `PHASE-START` · (b) The second word of the last line | (a) | The recorded lines above: (b) says `workspace` during `implementation`. Trade-off: sign-of-the-phase -> last-phase-start. Basis: lesson 007, PRECEDENT(R-278) |
| C10 | The CLI check that failed | (a) Read from its file, as `halted`, when an item is ready · (b) Left out | (a) | SCH-4 lists it as a halt, and I7 wants `status` to show it. No line of the journal but `state` holds it. Trade-off: halt-with-no-item -> last-check. Basis: PRD(SCH-4, I7), R-265, R-270 |
| C11 | Ages or clock times | (a) Ages alone · (b) Clock times | (a) | OBS-1 asks for an age. OBS-4, the timezone, comes with M7. Trade-off: form-of-a-time -> age. Basis: PRD(OBS-1), DOCTRINE(D-1) |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the existing stubs, no live session. The first red test: a journal with one
blocked item gives its line and its commands.

**Evidence 1, the view built from a journal matches that journal** — `test/status-view.test.ts`, new:

| Given | Then |
|---|---|
| A journal with an open run, a blocked, a skipped and a proposed item | The whole output above, compared as one text |
| No run, for each of: nothing, blocked, stalled, paused, halted, a merge awaited, all done | The state, its reason and what ends it |
| An estimate to approve, on the next item and on another one; one that needs no approval | `waiting`; the next item and the estimate; no line |
| A cleanup that runs; a launch with no session line | `cleaning up after`, the system cap; `not seen yet` |
| An ask pending, two pending, one ended, one of an ended run | One line each for the first two; none; none |
| A session with no transcript | `at least`, never `0 of` alone |
| Any of these views | The journal and `refs/craftory/default` are the same before and after |

**Evidence 2, an id that appears is proposed and not built** — `test/loop.test.ts`, with the stub mode `working`, since the
other modes end a run at once:

| Given | Then |
|---|---|
| T-010 published while T-001 builds, then `FINISHED` | `backlog` holds T-010; the prompts are T-001, T-002, T-003; `status` lists T-010 |
| The same, and the election of T-001 names T-010 | The election is ignored: `T-010 is not open` |
| The same, `start` replaced by a second one during T-001 | The same lines |
| `accept T-010` after that | T-010 is launched, and is proposed no more |

**Evidence 3, a blocked item shows its reason and its commands** — `test/status-view.test.ts`:

| Given | Then |
|---|---|
| Blocked, nothing builds | The reason, `skip or park`, `retry T-001` |
| Blocked, T-002 builds; blocked, a merge awaited | `once T-002 has ended` |
| Capped | `retry --cap <tokens>` |
| Blocked, then its line lost; blocked, then ticked | Shown; not shown |
| Each command shown, typed at that moment | None is refused by `refuseBusy` |

| File | What it proves |
|---|---|
| `test/backlog-record.test.ts`, new | The first line, a new id, a tick, both, nothing new, another project, an id twice, an id lost then back |
| `test/session-state.test.ts`, new | Each row of its table, on `docs/probes/PB2/events-manual.jsonl` read from its file; a word nobody knows; control characters |
| `test/run-record.test.ts`, new | `phaseIn` on the record of `docs/probes/PB12/steps.jsonl`, whole and cut before `implementation` starts; a `PHASE-START` inside another line; no record |
| `test/age.test.ts`, new | 59 s, 1 min, 59 min, 60 min, 184 min |
| `test/budget.test.ts` | `spendLine`: an item with two launches, a cleanup, an unknown spend |
| `test/default-branch.test.ts` | A fetch into the ref of the view leaves the one of `start` where it was |
| `test/cli.test.ts` | `status` prints the lines; `status T-001` is a usage error; `backlog lint` leaves `refs/craftory/default` where it was |

The 80 tests that list the lines of a journal gain `backlog` after `start`. A filter in `test/scene.ts` would hide the line
from the tests that must see it: change the lists.

Mutation runs on the changed lines, one `--mutate` with all the ranges, never `src/processes.ts`.

## Out of scope

- All the projects in one view, and a `--json` form: not asked (D-1).
- Which `start` is alive: no sign of it is recorded (R-150).
- The titles of the proposed items: OBS-1 and BKL-5 ask for the items, and `start` prints ids.
- A detection of asks with no `start`: M6 brings the service that watches.
- The digest, which will read the `backlog` lines: M7.
- A live run of the view: F-041.
