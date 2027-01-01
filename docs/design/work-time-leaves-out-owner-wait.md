# Design — work-time-leaves-out-owner-wait

> Brief: F-053 (ASK-7). The work time of an item leaves out the owner's wait, which stays recorded on its own. `craftory cuts` shows
> the two times and no longer says that one holds the other.
> Status: self-reviewed ×2, no open candidate

## Context

- **What exists.** `docs/design/item-cuts-and-cuts-command.md` (C4) fixed the two figures. `workTimeOf` reads them from the journal,
  `recordCuts` writes them on the `cuts` line of a finished item, `cutsView` prints them.
- **What is wrong.** The work time holds the wait. An item that waited 49 min and worked 6 is shown with 56 min of work.
- **No clock runs.** Both figures are computed from the times of journal lines, once the item is done. "The timer pauses" means that the
  time with a pending ask is not counted as work.
- **The ruling this reverses.** R-374 counts the wait in the work time, because F-048 left the pausing timer out. This item is that
  timer: its brief orders the reversal (C1).
- **Rulings kept.** R-002, R-003, R-280, R-281, R-372, R-375, R-381, R-382. The attempts and the asks of R-374 are read as today.

Where the two figures live today. Lines are those of the current code.

| What | Where | Signature or text |
|---|---|---|
| Computed | `src/work-time.ts`: `WorkTime` (4), `workTimeOf` (74) | `{ readonly workMs: number; readonly waitMs: number }`; `(lines: readonly JournalEvent[], item: string) => WorkTime` |
| Written | `src/cuts.ts`: `ItemCuts`, `cutsOf` (106), `recordCuts` | `ItemCuts = WorkTime & { … }`; `...workTimeOf(lines, item)` |
| Typed in the journal | `src/journal.ts` (199) | `{ kind: 'cuts'; path: string } & ItemCuts` |
| Printed: the only reader | `src/cuts-view.ts`: `itemLines` (59) | `work time: ${lengthText(workMs)}, waiting for the owner in it: ${lengthText(waitMs)}` |
| Length as text | `src/age.ts`: `lengthText` | `(elapsedMs: number) => string`, whole minutes, rounded down |

## Requirements

1. R1. An attempt of 30 min with an ask pending for 10 min of it is shown with 20 min of work and 10 min of wait.
2. R2. An item with no ask keeps its work time.
3. R3. `craftory cuts` shows the two times side by side. Its text no longer says that one holds the other.
4. R4. An item whose `cuts` line was written before this change follows R1 and R2 too. So does one whose line is written after it by a
   `craftory start` that still runs the older code.
5. R5. The wait is the one of today. Nothing else that `craftory cuts` prints changes.

## Design

The `cuts` line keeps its two figures and their meaning. The view takes the wait out.

```
 launch          ask          ask-ended        status
   │── 10 min ────│── 10 min ─────│── 10 min ────│

 cuts line, old and new alike:   workMs = 30 min     waitMs = 10 min
                                          │                  │
                                 workMs - waitMs             │
                                          ▼                  ▼
 craftory cuts:                 work time: 20 min, waiting for the owner: 10 min
```

### `src/cuts-view.ts`

One line of `itemLines` changes:

```ts
`      sessions: ${sessions}, work time: ${lengthText(workMs - waitMs)}, waiting for the owner: ${lengthText(waitMs)}`,
```

### `src/work-time.ts`

No code changes. `workMs` is not the work time that is shown, so the comment on the type says it and why:

```ts
export type WorkTime = {
  // With the wait in it: the cuts lines already written hold it so. The view takes it out.
  readonly workMs: number;
  // The part of it with an ask pending.
  readonly waitMs: number;
};
```

### The lines already written

Three kinds of line can stand in one journal. No field tells which code wrote a line.

| Line | `workMs` | Shown by this design | If new lines held the work alone, with no mark |
|---|---|---|---|
| Written before the change | 30, wait in it | 20 and 10 | 30 and 10, **wrong and silent** |
| Written after it, by a `start` that loaded the older code | 30, wait in it | 20 and 10 | 30 and 10, **wrong and silent** |
| Written after it, by the new code | 30, wait in it | 20 and 10 | 20 and 10 |

- Such lines are no guess. The `cuts` line has been written since F-048, and an item done earlier got one at the next `start`.
- An older craftory that reads a new line prints what it always did, and its text stays true.

### Edge behaviour

| Case | Shown |
|---|---|
| No ask | the whole attempts as work, `waiting for the owner: less than 1 min` as today |
| An ask pending for the whole attempt | `work time: less than 1 min` and the wait |
| Two asks at once | their common time is taken out once: `waitMs` already counts it once |
| An ask still open at a cut | it ends with its attempt, as today. The time up to the retry is in neither figure |
| Seconds | each figure is rounded down alone, so the two can add up to 1 min less than the attempts |

- **The work time is never under zero.** The wait is covered time inside the attempts, so it is at most their sum. The property on 2,000
  seeded journals in `test/work-time.test.ts` holds it, for old lines too: the code that computes them does not change.
- The recorded run of `docs/probes/F-041/journal.jsonl`: 3,385,028 ms less 2,981,889 is 403,139 ms. It reads 6 min of work and 49 min of
  wait, where it read 56 and 49.

### Documents in step

- `docs/PRD.md`, CUT-6 (435): the sentence `The owner's wait is a part of the work time, until the timer of ASK-7 pauses it.` becomes
  `The work time leaves out the owner's wait (ASK-7): the line holds the time of the attempts and the wait, and the command takes the wait out.`
- `docs/RULINGS.md` is append-only. The ruling of C1 is added, and R-374 gets `Superseded by` with its number, for the wait in the work time
  that is shown and for the text of the view. Its definition of an attempt and of the wait stands.
- `docs/design/item-cuts-and-cuts-command.md` stays: it records what F-048 decided.

## Decision candidates

| # | Choice | Alternatives (≤3) | Recommendation | Why |
|---|---|---|---|---|
| C1 | What the work time of an item is | (a) The time of its attempts with no ask pending, beside the wait, and the text drops `in it` · (b) The wait stays in it, as in R-374 | (a) | The brief orders (a) and names R-374 as what it changes. R-374 held only while no item paused the timer. It is superseded on this point. Level: story. Trade-off: work-time-of-an-item -> wait-left-out. Basis: BRIEF(the work time of an item stops while an ask is pending). |
| C2 | What becomes of the `cuts` lines whose `workMs` holds the wait | (a) The line keeps its two figures and their meaning, old and new; the view takes the wait out · (b) New lines hold the work alone under a new field name, and the view reads both forms · (c) The line drops both figures, and the view computes them from the journal at each look | (a) | Each old line is right at once, with no branch and no new field, whatever code wrote it. (b) gives the same text with two forms to read for ever. (c) goes against R-372 and the brief, which records the wait. To write the work alone under the same name is not an option: old lines would be wrong with no word. The cost of (a): `workMs` is not the time shown, and a comment says so. Level: contract. Trade-off: recorded-figure-that-holds-another -> taken-out-when-shown. Basis: BRIEF(the cuts lines written before), R-372, PRINCIPLE(a clear refusal beats a silent wrong result), DOCTRINE(D-1). |

## Test strategy

Vitest, Given/When/Then, `sut`, fake timers. No live run. The gate is the type check, the lint and the unit tests.

First red test, in `test/cuts.test.ts`, from the journal lines to the text: `Given an attempt of 30 min with an ask pending for 10 min of it,
When its cuts are recorded and viewed, Then it has 20 min of work and 10 min of wait`.

| Clause of the evidence | Test |
|---|---|
| 30 min with an ask of 10 gives 20 and 10 | the first red test. It uses `launch`, `append`, `record` and `itemOf` of the file, moves the clock with `vi.setSystemTime`, then calls `cutsView` |
| An item with no ask keeps its work time | the second row of that test: 30 min, `less than 1 min` |
| `cuts` shows the two times, with no `in it` | `test/cuts-view.test.ts`: the whole text, compared as today. `T-008` and `T-011` (`workMs` 56, `waitMs` 49) read `work time: 7 min, waiting for the owner: 49 min` |
| The lines written before | the same two fixtures: they are the older line, field for field, and are not edited |

- Only the expected text changes in the existing tests: the six `sessions:` lines of `test/cuts-view.test.ts` and the one of
  `test/cli.test.ts` (2814).
- `test/work-time.test.ts` does not change, nor do the recorded figures in `test/cuts.test.ts`. They prove that the line keeps its
  meaning.
- Mutation on the changed line: `workMs + waitMs` in place of the subtraction gives 105 min for `T-008`, and the text differs.

Seen on a throwaway copy, with the change of `src/cuts-view.ts` and the first red test in its two rows:

| Check | Seen |
|---|---|
| The two rows, from the journal lines to the text | both pass |
| `test/cuts.test.ts`, `test/cuts-view.test.ts`, `test/work-time.test.ts`, `test/cli.test.ts` | 3 of 296 tests fail, all on the old text: two in `cuts-view`, one in `cli` |
| The rest of the suite, the type check, the lint, mutation | not run |

## Out of scope

- A live timer, or the work time of an item that is not done: no command shows one.
- A limit on the work time: no requirement holds one.
- A new name for `workMs`: old lines hold this one (C2).
- A line of the journal rewritten: the journal is append-only.
- The median of the work times: `craftory cuts` compares tokens.
