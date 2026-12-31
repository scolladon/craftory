# Design — stalled-boundary-continue-or-join

> Brief: F-046 (H8, H14, CUT-5). A run waits at a boundary that nobody crosses. After the stall delay, a setting of 5 min by
> default, craftory resumes the session of a `compact` boundary once, and joins the run of a `split` one.
> Status: self-reviewed ×2

## Context

- **What exists.** `handedOff` in `src/start.ts` looks at a silent run every 5 s. A turn that ended with no status is told as an ask
  after 60 s, but not while `isAtBoundary` holds (`src/asks.ts`, R-278). So a boundary that is never crossed waits for ever and in silence.
- **The closest patterns.** `carryOutRetry`: the stop, the exit, the resume (HND-7). `joinYielded`: the join of a run whose journal holds a
  yielded `status` line (R-324).
- **Prior design.** `split-cut-join.md`, `retry-continue-same-run.md`, `stops-leftovers-crash-resume.md`, `asks-detected-in-time.md`,
  `cut-mode-default-override.md`.
- **Rulings kept.** R-130, R-134, R-135, R-141, R-149, R-150, R-160, R-263, R-278, R-318, R-324 to R-336. D-1, D-2, D-6, D-7.
- **Lessons.** 001: the run is read again after each call to `claude`. 007: the pattern below was run on recorded lines. 002 does not
  apply: no order line is written.

## Requirements

1. R1. Before the stall delay, nothing is stopped, launched, journaled or printed for the boundary.
2. R2. After it, a `compact` boundary resumes the same session, once for this boundary, also across a restart of craftory.
3. R3. After it, a `split` boundary starts one joining session, with the run id of the run record.
4. R4. A boundary crossed in time does neither.
5. R5. `craftory policy stall-delay=<minutes>` sets the delay. With none set it is 5.
6. R6. craftory killed at any step, then started again, never has two live sessions and never loses the run.
7. R7. A boundary that is still not crossed after R2 or R3 is told to the owner as an ask.

## Design

The text assumes the recommended option of each candidate.

```
 toy-T-001-1: its turn ended, no status, last line `… BOUNDARY(implementation): <mode>`
      │
      │ each look, 5 s apart: crossed, or the session works again ──► nothing
      ▼
 5 min since the end of the turn
      │
      ▼
 went on here once already? ──yes──► ask: "waits for the owner, its turn ended with no status"
      │ no
      ▼
 claude checked ─► all of the above read again
      │
      ├─ compact ─► claude stop ─► stop {stall} ─► exit ─► resume {stall, boundary: implementation} ─► claude --resume
      │                                                   the same session, the same wait
      │
      └─ split ───► status {yielded, reverse-text, implementation} ─► stop ─► exit ─► the join of F-045
```

### Pinned: the last line of the run record

`PENDING` gains three groups. Each file was cut after the line, then matched.

```ts
/\n(\S+) \S+ BOUNDARY\(([a-z][a-z0-9-]*)\): (compact|split)\n$/      // run id, phase, mode
```

| Recorded line, under `docs/probes/` | Match |
|---|---|
| `F-041/ledger.txt:30` `slugify-text implementation BOUNDARY(implementation): compact` | `slugify-text`, `implementation`, `compact` |
| `F-041/ledger.txt:31` `slugify-text implementation BOUNDARY-CROSSED(implementation): compacted 129256->31175` | none |
| `F-041/ledger.txt:36`, then `:37` (`not compacted: …`) | `documentation`, `compact`, then none |
| `PB10/ledger.txt:31`, `:37`, then `:32`, `:38` | the two boundaries, then none |
| `PB8/ledger-1.txt:28` `swap-case-text implementation BOUNDARY(implementation): split` | `swap-case-text`, `implementation`, `split` |
| `PB8/ledger-2.txt:29` `swap-case-text implementation BOUNDARY-CROSSED(implementation): joined`, then `:36` | none, then `documentation`, `split` |

### Pinned: what else the design leans on

| Fact | Source | What follows |
|---|---|---|
| No line of a boundary holds a time | the lines above | The delay runs from a recorded event (C1) |
| A crossing comes 6 s after its boundary when nothing is compacted, and a compaction takes 22 to 24 s | `PB10.md` | One minute, the lowest delay, is above both |
| The phase of `YIELDED` is the one of the boundary | `PB8/state-1-status.txt`, `PB8/ledger-1.txt:28` | The two name one boundary |
| After `claude stop` the events hold `SessionEnd`, then `SessionStart` with the source `resume` | `PB3/events-s2.jsonl` | The end of the turn before the stop is no longer the last event: no ask and no second resume come from it |
| On a message of a person, the session crosses the boundary (`not compacted: the person spoke first`) and walks on | craft's text, `skills/run/rebuild.md` at `0ef0c5de`. **Not recorded** | A plain message is enough |
| A position that was crossed is not checked again | craft's text, `skills/run/SKILL.md`. **Not recorded** | A phase names one boundary of a run |

### `src/boundary.ts`

`awaitedBoundary` replaces `isAtBoundary`.

```ts
export type Boundary = { readonly runId: string; readonly phase: string; readonly mode: string };
type AtBoundary = Pick<Run, 'path' | 'fullId' | 'at' | 'joins'>;

const pendingBoundary = (home: string, run: AtBoundary): Boundary | undefined;                // the pattern above
const isPassed = (home: string, run: AtBoundary, boundary: Boundary): boolean;                // the table below
export const awaitedBoundary = (home: string, run: AtBoundary): Boundary | undefined;         // pending and not passed
```

The line must open with the id that named the record: with any other id there is no boundary, and the owner gets the prose ask.

A boundary is passed when craftory went on with the run there once. `linesOf(home, path)` says it:

| The journal holds | It is |
|---|---|
| a `resume` line of this session whose `boundary` is this phase | a `compact` boundary that was resumed |
| this session has `joins`, and the last yielded `status` line of the project has this phase | a `split` boundary that this session joined and did not cross |

The second row stops a loop of joins, one each 5 min up to the cap. It reads the last yield only: a run built again with
`retry --fresh` can have the run id of the old one.

### `src/asks.ts`

- `isDue`: `awaitedBoundary(home, run) === undefined` in place of `!isAtBoundary(home, run)`. So the ask is held back while craftory still
  has something to do, and raised once it has not (R7).
- `endedTurn` is exported. `hasHeld(listed, ended, delay)` is new and exported: the session is idle, and the turn ended that long ago. `isDue`
  and the stall share it.
- `AskedRun` gains `joins`.

### `src/stall.ts`, new

```ts
export const stalledBoundary = (home: string, project: Project, run: Run, listed: ListedSession): Boundary | undefined;
export const resumeStalled = (boundary: Boundary) => (claude: string, home: string, run: Run): void;
```

- `stalledBoundary` reads the events first and the run record last, only once the delay is over.
- `resumeStalled` prints its line, then calls `resumeSession` with the cause `stall`, the phase, and this message:

```
Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.
```

### `src/start.ts`

```ts
const stalledNow = (run: Ordered, open: Run, listed: ListedSession | undefined): Boundary | undefined =>
  canAsk(run, open, listed) ? stalledBoundary(run.home, run.project, open, listed) : undefined;

// The line is the one of a yield whose status was read: the join follows it.
const yieldStalled = async (run: Ordered, open: Run, { runId, phase }: Boundary): Promise<void> => {
  console.log(`${open.name} stops: it stalled at the boundary before ${phase}`);
  appendEvent(journalPath(run.home), { kind: 'status', path: open.path, status: { kind: 'yielded', runId, phase } });
  await settleRun(run, open);
};

const continueStalled = async (run: Ordered, open: Run, boundary: Boundary): Promise<void> => {
  await stopAndExit(run, open, 'stall');
  resumeRun(run, open, resumeStalled(boundary));
};

const passStalled = async (run: Ordered, open: Run, listed: ListedSession | undefined): Promise<void> => {
  if (stalledNow(run, open, listed) === undefined) return;
  await refuseFailingCli(run);
  // The session may have gone on during the check.
  const boundary = stalledNow(run, open, listed);
  if (boundary === undefined) return;
  const pass = boundary.mode === 'split' ? yieldStalled : continueStalled;
  await pass(run, open, boundary);
};
```

| Symbol, line today | Change |
|---|---|
| `handedOff` (474) | `await passStalled(run, open, listed)` after the dead looks |
| `resumeRun` (370) | its last parameter is `(claude: string, home: string, run: Run) => void` |
| `stopAndExit` (382) | its cause also takes `'stall'` |

- `canAsk` reads the run again after the listing. It throws when a newer start came, and gives nothing on a status, a cut or a changed hook copy.
- Neither path removes a `status` before its stop: one that came late wins, since `resumeRun` looks for it.
- `joinYielded` needs no change. It finds the yielded line, and the join prompt is the one of F-045: `--join <run-id>` with the
  policy of the launch. `resume.prompt` is neither there nor read.
- The cap was read by the poll before the look (`stopAtCap`), and an idle session spends nothing: it is not read again.

### The journal, and a kill at each step

```ts
// src/journal.ts
export type StopCause = … | 'stall';
export type ResumeCause = 'crash' | 'retry' | 'stall';
// on the kind `resume`: the phase after the boundary where the session stalled. None with another cause.
readonly boundary?: string;
```

`Resume` in `src/session-host.ts` gains `boundary?`, and `resumeSession` writes it. `resumesOf` in `src/crash.ts` leaves out the cause `stall`.

| Killed | What is there | The next `craftory start` |
|---|---|---|
| `compact`, before the stop | The session, idle at its boundary | Adopts it. The delay counts from the same end of turn, so it goes on at its first look |
| after `claude stop`, or after the `stop` line | A dead session | Adopts it. It is resumed as a crash after 90 s, with the message of a crash |
| after the `resume` line, before `claude` answered | A dead session, or the resumed one | Dead: as above. Alive: adopted |
| `split`, before the `status` line | The session, idle at its boundary | As for `compact` |
| after the `status` line, up to the launch line | A run whose join is due | The path of F-045: the stop again, the wait, the join |
| after the launch line of the join | As in F-045 | Looks for the session by its name |

A start that adopts a stalled `split` run stops its session twice: `start` ends an unsettled run after the wait, as F-045 does after a kill.
The second stop changes nothing (R-146), and it costs the wait of 5 s with no pid listed.

### An order or an event meanwhile

| What comes | `compact` | `split` |
|---|---|---|
| `craftory pause` | The session is resumed: a pause holds at the end of a session | The session is stopped, and the next `start` joins (R-331) |
| `craftory pause --now` during the stop | `blocked`, no resume | The run is closed by its yield. The join is held, as in F-045 |
| A newer `craftory start` | The older one throws | The same |
| The CLI fails its check | `start` throws. The session is not touched | The same. Nothing is journaled |
| The owner types in the session | A new turn: the wait is over | The same |
| `retry` after the ask of R7 and a `pause --now` | The session is resumed by the retry. If the boundary still holds, the owner is asked again | The same |

### What is printed

Nothing during the wait. One line when craftory acts:

```
toy-T-001-1 is resumed: it stalled at the boundary before implementation
```
```
toy-T-001-1 stops: it stalled at the boundary before implementation
the run reverse-text of T-001 goes on in a new session
```

The last line is the one of F-045. The ask of R7 has the text of today: `… waits for the owner, its turn ended with no status: claude attach …`.

### The setting: `src/stall-delay.ts`, new

```ts
type Setting = Pick<Project, 'stallDelay'>;
export const isStallDelayEntry = (entry: string): boolean;            // starts with `stall-delay=`
export const stallDelayFrom = (entries: readonly string[]): Setting;  // {} with none; the last one wins, each is checked
export const stallDelayOf = (setting: Setting): number;               // in minutes; 5 when the record holds no number of the pattern
export const stallDelayEntryOf = (setting: Setting): string;          // `stall-delay=5`
```

| Typed | Result |
|---|---|
| `stall-delay=10` | 10 minutes, from the next `craftory start`. No yes is asked |
| `stall-delay=0`, `=`, `=5m`, `=10000` | `not a number of minutes from 1 to 9999: <entry>` |
| nothing | `craftory policy` prints `stall-delay=5` |

| Symbol | Change |
|---|---|
| `src/registry.ts` `Project` | `readonly stallDelay?: number`, in minutes |
| `src/journal.ts`, the kind `policy` | `readonly stallDelay: number` |
| `src/cli.ts` `USAGE`, `Settings`, `SettledProject`, `isApprovalEntry`, `settingsFrom`, `settledBy`, `writePolicy`, `runPolicy` | as `accept`, printed after the cut modes. `wideningOf` does not change |
| `src/approvals.ts` `approvalFrom` | the message of an unknown entry names `stall-delay=<minutes>` |

### The pages to change

| Page | Change |
|---|---|
| `docs/PRD.md`, H8, H14, CUT-5 | the setting `stall-delay`; "once, then an ask" |
| `docs/PRD.md`, HND-7 | "a stalled boundary" in the list of what continues the same run. No `status` is there to remove |
| `BACKLOG.md`, `docs/RULINGS.md` | F-046 ticked with the link to this page; the rows of this page |
| `docs/lessons/007-match-a-line-that-was-recorded.md` | its evidence names `src/boundary.ts` and `test/boundary.test.ts` by line |

### Limits

- **No stall was ever recorded.** Each recorded boundary was crossed. That craft crosses on this message comes from its text alone.
- **A kill between the stop and the resume line** gives the resume of a crash. If that session then stalls at the same boundary, it is resumed
  once more, as a stall. It ends there.
- **A `status` written more than 5 min after its boundary**, once the yield is journaled: `removeYield` removes it before the join.
- **A turn that begins during the listing call that comes right before the stop** is stopped with its session: the events are not read
  again between that call and the stop. The window is one call to `claude agents`, and no such case was seen.

### Tried

A throwaway copy holds this code. The type check and the lint of `src` pass. The run records are the recorded ones, cut at their line.

| Check | Seen |
|---|---|
| `src` | 234 lines added, 25 removed, in 10 files, 2 of them new. The texts of `USAGE` and `approvals.ts` were not changed |
| 290 s after the end of the turn | no stop, no launch, for each mode |
| Then `compact` | `stop resume status done`, one session, the same id |
| Then `split` | `status stop launch session status done`, two sessions, `--join reverse-text` |
| Crossed, 400 s | one launch, no stop. The ask of today |
| A resumed session that ends its turn at the same boundary, 700 s more | no second resume, one ask for that end of turn. One more came before it, for the first end of turn: the stub records no `SessionEnd` at a stop, Claude Code does |
| Killed before and after each line, 2 for `compact` and 4 for `split` | 12 of 12: one `done`, one resume or one join that ran |
| Existing tests | with the renamed function in two files, only 8 fail, all in the `policy` block of `test/cli.test.ts`: the new entry is printed and journaled |
| Mutation, a real session | not run |

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | Since when the delay runs | (a) The recorded end of the turn · (b) The time of the file of the run record · (c) The first look that saw the boundary | (a) | The prose delay runs from it too, and it outlives a restart. (b) is a second clock for the same moment. (c) starts again at each restart. Level: story. Trade-off: time-of-a-session-state -> recorded-events. Basis: R-301, PATTERN(`endedTurn` in src/asks.ts), BRIEF(a turn that ended). |
| C2 | What makes the resume of a boundary happen once | (a) The `resume` line holds the phase of the boundary · (b) One stall resume for each session, with no field · (c) The memory of `start` | (a) | A run has several boundaries, so (b) leaves the second one stalled. (c) is lost at a restart. The field is read by the code. Level: contract. Trade-off: stall-resumed-once -> phase-on-the-resume-line. Basis: BRIEF(resumes the same session once), R-013, R-141. |
| C3 | A boundary still not crossed after craftory went on once | (a) The prose ask of today is raised · (b) Silence, as today · (c) Resumed or joined again after each delay | (a) | (c) spends up to the cap, and the brief says once. (b) is a wait that nobody sees. (a) is H10 again: nothing is left to do for craftory. Level: story. Trade-off: boundary-that-stalls-twice -> asks-the-owner. Basis: BRIEF(once), DOCTRINE(D-9), PRINCIPLE(a clear refusal beats a silent wrong result). |
| C4 | The cause on the `stop` and `resume` lines | (a) A new cause `stall` on both, not counted in the 2 resumes after a crash · (b) The cause `retry` · (c) The cause `crash`, counted | (a) | (b) starts the count of the crashes again, and no owner gave an order. (c) takes a resume from a real crash. Level: contract. Trade-off: resumes-after-a-stall -> not-counted. Basis: R-135, R-160. |
| C5 | How a stalled `split` boundary becomes a join | (a) craftory journals the yielded `status` line itself, then the path of F-045 · (b) A new kind of line · (c) craftory writes the missing `status` and `resume.prompt` files | (a) | The line is the hand-off that `joinAfter` reads, so each step after it is already proven. (b) needs each reader to know it. (c) forges what only the engine writes. Level: contract. Trade-off: session-that-goes-on-with-a-run -> launch-line-with-its-run. Basis: R-324, R-325, BRIEF(joined as F-045 does). |
| C6 | The form of the setting | (a) `stall-delay=<minutes>`, an entry of `policy`, held in the project record · (b) The same in seconds · (c) A constant | (a) | The brief asks for a setting and speaks in minutes. The lowest value, 1 min, is above the longest compaction measured, 24.4 s. R-138 and R-283 made constants of other values. Level: contract. Trade-off: form-of-a-project-setting -> policy-entry. Basis: BRIEF(a setting, 5 min by default), R-286, R-317, PATTERN(src/auto-accept.ts). |
| C7 | Whether a change of the delay asks for a yes | (a) No, in either direction · (b) Yes when it gets shorter | (a) | It widens neither what is approved nor what is built. Level: story. Trade-off: policy-that-widens-nothing -> not-asked. Basis: R-318. |
| C8 | A delay in the record that craftory did not write | (a) The default, 5 · (b) `start` refuses | (a) | Read as it is, `null` would end the wait at once. Level: story. Trade-off: record-that-holds-an-unknown-value -> default. Basis: PRECEDENT(R-337). |
| C9 | What `start` prints | (a) One line when it acts, nothing during the wait · (b) Also one line when the wait at a boundary begins | (a) | A line that spends money is always printed. A boundary is crossed in seconds in each recorded run, so (b) tells a wait that is no news. Level: story. Trade-off: showing-a-silent-row -> printed-on-change. Basis: DOCTRINE(D-6), R-334, BRIEF(nothing happens before the delay). |
| C10 | The message of the resume | (a) A fixed text of craftory, which says to continue the same run · (b) The text of craft's own continue prompt | (a) | craft's prompt says that it comes from its plugin and gives an outcome that craftory does not know. (b) would be a false statement. Level: story. Trade-off: message-of-a-resume -> fixed-text. Basis: R-139, PATTERN(`RETRY_MESSAGE` in src/retry.ts). |
| C11 | A kill between the stop and the resume line | (a) Left to the resume of a crash · (b) An order line first, as a retry has | (a) | The run goes on either way, 90 s later. A retry needs its line because its run is closed: this one is open. (b) adds a kind and its reader. Level: mechanics. Trade-off: stalled-session-left-stopped -> resumed-as-a-crash. Basis: R-137, R-149, DOCTRINE(D-1). |
| C12 | A pause given before the resume of a `compact` boundary | (a) The session is resumed · (b) The pause holds it back | (a) | A pause takes effect at the end of a session, and this one has not ended. The resume of a crash does the same. `pause --now` cuts it. Level: story. Trade-off: pause-during-a-stall -> holds-at-the-end-of-the-session. Basis: BRIEF(ORD-4), PATTERN(`resumeDead` in src/start.ts). |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers, the stubs. No live run. The gate is the type check, the lint and the tests.

First red test, in `test/stall.test.ts` (new): `Given a turn that ended at a recorded compact boundary, When the stall delay is over, Then the
same session is resumed once`.

| Clause of the evidence | Test, on the recorded files |
|---|---|
| Nothing before the delay | one second under it, each mode: no `stop`, no second `--bg`. With `stallDelay: 1` the same at one minute |
| `compact` resumes the same session, once | `F-041/ledger.txt` cut at 30: the stop, the full id, the message, the two causes, `boundary`, the printed line. Then a new end of turn there: no second resume, one ask, also after a restart |
| `split` starts one joining session | `PB8/ledger-1.txt`: the yielded line, the prompt of the join, one state directory, one `done`. Then a joined session that ends its turn at that boundary: no third session, one ask |
| Crossed in time does neither | `F-041/ledger.txt` cut at 31 |
| Killed at each step | before and after the lines 1 and 2 of `compact`, and 1 to 4 of `split` |

| File | What else it proves |
|---|---|
| `test/boundary.test.ts` | the three groups on the recorded lines; passed or not: another session, another phase, a yield of an older run |
| `test/asks.test.ts` | the mock takes the new name; the cases stay |
| `test/stall-delay.test.ts` | the entries, the refusals, the unknown values, the default |
| `test/stall.test.ts` | a crossing, a `pause --now` and a newer start during the CLI check or the stop; a busy session, and one with a task in flight, are not stalled |
| `test/crash.test.ts` | a stall resume is not counted |
| `test/cli.test.ts` | the printed entry, the `policy` line, no yes, the usage |

Helpers: `openScene('working')`, `cutAt`, `nextPolls` and `toEnd` of `test/scene.ts`; `endTurn` of `test/session.ts`. The run id of a recorded
record is replaced by `reverse-text`, the one of the recorded transcript, as `test/boundary.test.ts` does. The stub records no `SessionEnd` and
no `SessionStart`: a test of the ask after a resume writes both first, as `PB3/events-s2.jsonl` holds them.

Mutation runs on the changed lines only.

## Out of scope

- The auto-compact window (F-047), the record of the cuts (F-048), the cap of the events file (F-049).
- SUP-4, a session that reads as working and does nothing: M6.
- The reminder of a plain session (HND-7): M9.
- A row in `craftory status` for a run that waits at a boundary: the evidence does not ask for it.
- A live stall: none was recorded, and none can be ordered.
