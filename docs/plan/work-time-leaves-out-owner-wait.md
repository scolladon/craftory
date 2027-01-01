# Plan — work-time-leaves-out-owner-wait

> Source: design doc `docs/design/work-time-leaves-out-owner-wait.md` · Rulings R-400, R-401

One part. The change is one template line, one comment, the expected text of the tests and one sentence of the PRD. A split would leave
a part with a red gate or with tests alone.

| Requirement | Held by |
|---|---|
| R1, 30 min with an ask of 10 gives 20 and 10 | step 1, first row |
| R2, no ask keeps its work time | step 1, second row |
| R3, two times side by side, no `in it` | steps 1 to 3 |
| R4, the lines already written | step 2: `T-008` and `T-011` are older lines, field for field |
| R5, the wait and the rest of the text do not change | step 2, whole text compared, and the guard of step 4 |

## Part 1 — the work time that is shown leaves out the wait

### Context

**What is wrong.** A `cuts` line of the journal holds `workMs`, the time of the attempts with the owner's wait in it, and `waitMs`, the
wait. `craftory cuts` prints `workMs` as the work time. It must print `workMs - waitMs`. The line itself keeps its two figures and their
meaning, so a line written before reads right with no mark and no branch.

**Files to edit**, these six and no other:

- `src/cuts-view.ts`
- `src/work-time.ts`
- `test/cuts.test.ts`
- `test/cuts-view.test.ts`
- `test/cli.test.ts`
- `docs/PRD.md`

**Do not touch.** The code of workTimeOf, src/cuts.ts, src/journal.ts, test/work-time.test.ts, the fixtures (`workMs`, `waitMs`) and the
recorded figures of the existing tests, docs/RULINGS.md, BACKLOG.md, docs/design/.

**Code as it stands.**

- src/cuts-view.ts, `itemLines` (59 to 66), not exported. `const itemLines = (cuts: ItemCuts): Lines`. It takes
  `{ item, sessions, workMs, waitMs, runs }` from `cuts`. The line to change is 63:

  ```ts
  `      sessions: ${sessions}, work time: ${lengthText(workMs)}, waiting for the owner in it: ${lengthText(waitMs)}`,
  ```

- src/cuts-view.ts, `export const cutsView = (home: string, path: string): readonly string[]` (93). Its signature does not change.
- src/work-time.ts, `export type WorkTime` (4 to 8): `{ readonly workMs: number; readonly waitMs: number }`, with the comment
  `// The part of the work time with an ask pending.` above `waitMs`. That comment becomes false.
- src/age.ts, `lengthText(elapsedMs: number): string`: whole minutes rounded down, `less than 1 min` under one, `1 h 45 min` over an hour.
- No clamp at zero is needed. The wait is covered time inside the attempts, and the property on seeded journals of
  test/work-time.test.ts (285) holds `waitMs <= workMs`.

**Helpers of test/cuts.test.ts**, all inside `describe('recordCuts')` (56 to 348), which fakes `Date` in its `beforeEach`:

| Name | Lines | What it does |
|---|---|---|
| `MINUTE_MS`, `STATUS` | 44, 45 | 60,000; the `finished` status line of `TOY`, which ends an attempt |
| `append(line: Transition): void` | 60 | moves the clock **one minute**, then writes the line |
| `itemOf(id: string, size?: string)` | 65 | a done item of the backlog |
| `record(...items): void` | 72 | calls `recordCuts` for `TOY` |
| `launch(name: string, stateDir: string, flags?: readonly string[]): void` | 84 | appends the `launch` of item `A`, then its `session` (two minutes in all), and a spend of 100 tokens |

The `fullId` of a launched session is its `name`. An `ask-ended` line ends the `ask` line with the same `fullId` and the same `since`,
and the wait starts at `since`, not at the time of the `ask` line.

**Public surface.** No new export. `LAUNCHED_AT` and `atMinute` are local to the test file.

**House rules.** Titles in Given/When/Then. AAA body with the three comments. The tested function is named `sut`. Functions of at most
20 lines, no boolean parameter, named constants, immutable values. A comment says why, never what. No id of a ruling, a requirement, a
backlog item or a design in source or test. No lint or type suppression.

**Session guards.** A command that runs craftory or names its home directory is refused on purpose: do not work around it.
`git diff` and `git show` take `--no-ext-diff` right after the verb, with literal arguments.

### TDD steps

**1. RED — `test/cuts.test.ts`, from the journal lines to the text.**

Add the import after the one of `recordCuts`:

```ts
import { cutsView } from '../src/cuts-view.ts';
```

Add under `MINUTE_MS`:

```ts
const LAUNCHED_AT = Date.parse('2026-01-01T10:00:00.000Z');
const atMinute = (minute: number): number => LAUNCHED_AT + minute * MINUTE_MS;
```

Add in `describe('recordCuts')`, after the test of the two launches with a sub-agent (ends at 285):

```ts
  it.each([
    {
      given: 'an ask pending for 10 min of it',
      asked: [
        { minute: 10, kind: 'ask' as const, ask: 'question' as const },
        { minute: 20, kind: 'ask-ended' as const },
      ],
      work: '20 min',
      wait: '10 min',
    },
    { given: 'no ask', asked: [], work: '30 min', wait: 'less than 1 min' },
  ])(
    'Given an attempt of 30 min with $given, When its cuts are recorded and viewed, Then it has $work of work and $wait of wait',
    ({ asked, work, wait }) => {
      // Arrange
      const sut = cutsView;
      const fullId = 'toy-A-1';
      const since = new Date(atMinute(10)).toISOString();
      const appendAt = (minute: number, line: Transition): void => {
        vi.setSystemTime(atMinute(minute - 1));
        append(line);
      };
      vi.setSystemTime(atMinute(-1));
      launch(fullId, '/runs/run-1');
      for (const { minute, ...line } of asked)
        appendAt(minute, { ...line, path: TOY, fullId, since });
      appendAt(30, STATUS);
      append({ kind: 'done', path: TOY, item: 'A' });
      record(itemOf('A', 'S'));

      // Act
      const result = sut(home, TOY);

      // Assert
      expect(result).toContain(
        `      sessions: 1, work time: ${work}, waiting for the owner: ${wait}`,
      );
    },
  );
```

Expected failures:

- first row: the code prints `work time: 30 min, waiting for the owner in it: 10 min`. The wait is counted as work.
- second row: the code prints `work time: 30 min, waiting for the owner in it: less than 1 min`. The figure is right, the text still
  says `in it`.

**2. RED — the whole text in the existing tests.** Change the expected strings only, never a fixture.

| File and line | New expected text |
|---|---|
| `test/cuts-view.test.ts` 92, 163, 167 | `      sessions: 1, work time: 6 min, waiting for the owner: less than 1 min` |
| `test/cuts-view.test.ts` 95 (`T-008`) | `      sessions: 1, work time: 7 min, waiting for the owner: 49 min` |
| `test/cuts-view.test.ts` 100 (`T-010`) | `      sessions: 1, work time: 7 min, waiting for the owner: less than 1 min` |
| `test/cuts-view.test.ts` 107 (`T-011`) | `      sessions: 3, work time: 7 min, waiting for the owner: 49 min` |
| `test/cli.test.ts` 2814 | `      sessions: 1, work time: 6 min, waiting for the owner: less than 1 min` |

Expected failures: two tests of `test/cuts-view.test.ts` and one of `test/cli.test.ts`. The code still prints `in it`, and 56 min for
`T-008` and `T-011`. With step 1, 5 tests of the 296 in the four files are red.

**3. GREEN — `src/cuts-view.ts`, line 63:**

```ts
    `      sessions: ${sessions}, work time: ${lengthText(workMs - waitMs)}, waiting for the owner: ${lengthText(waitMs)}`,
```

The four files pass.

**4. GUARD — `test/work-time.test.ts` and the recorded figures of `test/cuts.test.ts` (132, 281).** They pass before and after, with no
edit: what is computed and written does not change.

**5. REFACTOR — the comments of `WorkTime` in `src/work-time.ts`.** No code changes.

```ts
export type WorkTime = {
  // With the wait in it: the cuts lines already written hold it so. The view takes it out.
  readonly workMs: number;
  // The part of it with an ask pending.
  readonly waitMs: number;
};
```

**6. Document in step — `docs/PRD.md`, CUT-6 (435 to 436).** Replace the sentence
`The owner's wait is a part of the work time, until the timer of ASK-7 pauses it.` by
`The work time leaves out the owner's wait (ASK-7): the line holds the time of the attempts and the wait, and the command takes the wait out.`
Wrap the lines of the paragraph as the file does, under 96 columns with two spaces of indent. Change no other word.

**Mutants of the changed line that the tests must kill** (mutation itself runs in a later phase):

| In place of `workMs - waitMs` | First row of step 1 | `T-008` |
|---|---|---|
| `workMs + waitMs` | 40 min, not 20 | 1 h 45 min, not 7 |
| `workMs` | 30 min, not 20 | 56 min, not 7 |
| `waitMs` | 10 min, not 20 | 49 min, not 7 |

### Gate

```sh
npm run typecheck
npm run lint
npx vitest run test/cuts.test.ts test/cuts-view.test.ts test/cli.test.ts test/work-time.test.ts
```

All three exit 0. The four test files can take some minutes: run the three commands in parallel, and send the output of vitest to a file
outside the working tree. Do not run `npm test`: the session does, at the end of the phase.

### Commit

`feat: leave the owner's wait out of the work time that craftory cuts shows`
