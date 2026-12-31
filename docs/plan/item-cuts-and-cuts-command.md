# Plan — item-cuts-and-cuts-command

> Source: design doc `docs/design/item-cuts-and-cuts-command.md` · Rulings `R-371 to R-382`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Five parts, one after the other, in one working tree and one PR.

```
 Part 1  the run record of craft gets a second name in the state directory; its outcomes are read   R3, R2 (outcomes)
 Part 2  the tokens of the sub-agents, apart; the work time and the wait, from the journal          R4, R1 (times)
 Part 3  the mode of a launch line; the window on the `start` line                                  R2 (mode, window)
 Part 4  one `cuts` line in the journal for each item that is done                                  R1, R2, R3, R7 (record)
 Part 5  `craftory cuts` prints them                                                                R5, R6, R7 (view), R8

 launch ─► look: hard link ─► craft writes, removes its name ─► done ─► cuts line ─► craftory cuts
           Part 1                                                       Parts 2, 3, 4    Part 5
```

The order is on purpose: Parts 1 to 3 give the figures, Part 4 records them, and no command is offered before the record exists.

**Part 4 goes over 6 files.** It has 4 files of its own. The new line also changes the list of journal lines that 10 other test files
compare. They must be in the part that writes the line, or the suite is red after it. Each is an edit of a few lines, in the diff. The plan
names them there in plain text, since `plan-lint.sh` blocks above 6 backticked files.

src/start.ts comes in Parts 1, 3 and 4, src/journal.ts in Parts 3 and 4, src/estimate.ts in Parts 2 and 5: a few lines each time.
The parts stay apart: two of them together pass the ceiling of 6 files.
src/processes.ts, which is never mutated, is not touched.

All five were built in this order in a throwaway copy, from the diffs below. Each red was seen there. The type check and the lint
passed after each GREEN. The whole suite passed after Parts 1, 3 and 5: 2,919 tests, 89 of them new.

The diffs of this file were then taken out of it and applied to a clean copy: the gate of each part passed, then the whole suite.

Stryker ran on age, cut-mode, cuts, cuts-view, meter, run-record and work-time, with their own test files. It lists no mutant alive in
src/age.ts nor src/cuts-view.ts. What it lists on the other new code cannot be seen from outside:

| Mutant | Why it changes nothing |
|---|---|
| src/cuts.ts, `?.kind` after `findLast` | the ids come from the same lines: one is always found |
| src/run-record.ts, `phase = ''` and `?? []` after the pattern | a line that does not match has no outcome, and is left out |

Three more rows stood here, and the mutation run of the session, on the 44 changed hunks, showed each one wrong. A test now kills each:

| Mutant | What tells it apart |
|---|---|
| src/work-time.ts, the filter on `launch` | an `election` line holds an item and the state directory of the run before it: without the filter, the attempts of that run count |
| src/work-time.ts, the filter on `ask` | an `ask-ended` line that no ask raised would count as a wait |
| src/meter.ts, `{}` for two undefined figures | a strict comparison of the row: it declares both keys |

On src/cut-mode.ts, src/meter.ts and src/run-record.ts it also lists code that was there before. The changed lines of the other modules had no mutation run:
the session does it.

Out of the plan: the edit of the PRD (CUT-6) and the tick of BACKLOG.md. A later phase of this run owns them.

Read down to the end of this head, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them. Take them out of this file with a script.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does. Between a RED and its GREEN, the type check may fail.
- test/cli.test.ts takes 1 to 3 minutes, and the gate of Part 4 about as long: give these commands a timeout of 10 minutes.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Run the gate of the part, not the whole suite nor the mutation tests: the session runs them later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine, and so is the path of a recorded file.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Touch no page of docs and not BACKLOG.md.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The one public
change is the command `craftory cuts`, in Part 5. Its only surface is `USAGE` in src/cli.ts, changed there with the test that compares it.

Words: a **run** is one state directory. It has one session, or several when it is split. An **attempt** goes from a `launch` or a `retry`
line to the next line that ends it. An **outcome** is what craft wrote after a boundary: `compacted …`, `not compacted: …` or `joined`.

Where the build differs from the design:

- **`knownSum`** in src/meter.ts replaces the private `knownSpend` of src/estimate.ts. The cuts need the same rule for two figures: a sum with an unknown part is unknown.
- **The optional fields of `ItemCuts` and `RunCuts` also take `undefined`.** The journal is JSON, which drops them: the line has no such key, as the design wants, with no branch for each.
- **The `start` line** is written by `recordStart`, and the two calls of `recordBacklog` become `recordScope`: `start` was already at 20 lines.
- **test/recorded.ts** is new: three test files read the recorded run records with it. The older test/stall.test.ts keeps its own reader.
- **The names of a group are sorted**, so an item in `split` then `compact` and one in `compact` then `split` are in one group.
- **An ask counts only in the attempt where it was raised.** One that no line ended does not run into the next attempt.
- **The sizes come in the order S, M, L; the groups in the order of their first item.** The design shows it and does not say it.

Where each clause of the evidence is proven:

| Clause | Test |
|---|---|
| The outcomes, although craft removed its record | Part 4, test/cuts.test.ts, "Given a run whose record craft removed at its close" |
| … and with no craftory alive at the close | Part 4, the same file, "closed while no craftory was alive" |
| … the link itself: once, not for a cleanup, not with no run id | Part 1, test/run-record.test.ts |
| Two items of one size in two modes, never two sizes | Part 5, test/cuts-view.test.ts, "Given items of two sizes in several modes": the whole text |
| A `compact` run with no compacted boundary is shown as not compacted | Part 5, the same test: T-010 beside T-008, from the recorded outcomes |
| The tokens equal those of the meter | Part 4, test/cuts.test.ts, "Given an item in split": the rows of `spendOf`; Part 2, test/meter.test.ts: 450,045 and 69,192 on the recorded build |
| The main thread and the sub-agents add up | Part 2, a property on 300 seeded sessions |
| The wait is never over the work time | Part 2, test/work-time.test.ts, a property on 2,000 seeded journals |
| What is not known is said, never zero | Part 4, "a session that has no transcript"; Part 5, the table of the boundaries |
| One line for each `done`, none lost by a kill | Part 4, "Given craftory killed before / after the cuts of an item" |
| `craftory cuts` only reads | Part 5, test/cli.test.ts: the journal is the same after it; `cutsView` gets no `claude`, `gh` nor checkout |

## Part 1 — Keep the run record of craft

### Context

- `src/run-record.ts`: `keepRecord`, `readKeptRecord`, `outcomesIn`, `isCompacted` and the type `Outcome`, new, all internal. It already holds `recordFile(checkout, runId)` (line 17), `textOf(file)` (26) and `phaseIn(record)` (46), which the new code uses or copies the form of.
- `src/start.ts`: one call, first in the loop of `handedOff` (line 521), before `listedSession`. An adopted run goes through that loop too.
- `test/recorded.ts`, new: `recordedText(record, first?, last?)` reads the lines of a recorded run record from its file, under `RUN_ID`. Parts 4 and 5 use it.
- `test/run-record.test.ts`: three new blocks. The tests of `phaseIn` do not change.

```ts
export type Outcome = { readonly phase: string; readonly outcome: string };
export const keepRecord = (home: string, run: Pick<Run, 'path' | 'fullId' | 'at' | 'joins' | 'stateDir' | 'cleans'>): void;
export const readKeptRecord = (stateDir: string): string | undefined;
export const outcomesIn = (record: string): readonly Outcome[];   // in the order of the record
export const isCompacted = (outcome: Outcome): boolean;
```

| Recorded line | Outcome |
|---|---|
| docs/probes/F-041/ledger.txt:31 `slugify-text implementation BOUNDARY-CROSSED(implementation): compacted 129256->31175` | `implementation`, `compacted 129256->31175` |
| :37 of the same file | `documentation`, `not compacted: context 100089 below 120000` |
| docs/probes/PB10/ledger.txt:32 and :38 | two `not compacted: …` |
| docs/probes/PB8/ledger-3.txt:29 and :37 | two `joined` |
| docs/probes/F-041/ledger.txt:30 `slugify-text implementation BOUNDARY(implementation): compact` | none |

- craft appends to `<git-common-dir>/craft-runs/<run-id>.md` and removes that name when it closes the run. A hard link is a second name of the same file: it holds the lines written after the link, and stays after the removal.
- The link is `<stateDir>/run-record.md`. It is made once: `existsSync` on it is the first check. craftory never writes in it.
- `runIdIfAny(home, run)` of src/craft.ts gives the id: `joins` when there is one, else from the transcript that the events of the session name. It is undefined until the session has printed its run key.
- A link that fails is no error of the build: there is no record yet, or it is on another file system. The next look tries again. The `catch` holds that reason, as the one of `textOf` does. Only the link is in the `try`: an error of git is still thrown.
- `BOUNDARY-PASSED` is not read: no recorded line holds it. Do not add it.
- Fixtures: `openScene('working', 'MERGED', backlog)`, `nextPolls`, `toEnd`, `sessionIdOf`, `RUN_ID`, `PULL_REQUEST` of test/scene.ts; `stateDirIn`, `writeStatus`, `writeTranscript` of test/session.ts; `recordEvent` of src/recorder.ts; `calls` of test/claude.ts. A look comes after 5 polls. In the mode `working` the session writes no status until the test does.
- Rulings: R-371, R-380, R-278.

### TDD steps

**1. RED** — the outcomes. Run test/run-record.test.ts: 11 fail out of 26. Each fails with `TypeError: sut is not a function`: src/run-record.ts exports neither `outcomesIn` nor `isCompacted`.

```diff
diff --git a/test/recorded.ts b/test/recorded.ts
new file mode 100644
index 0000000..3077589
--- /dev/null
+++ b/test/recorded.ts
@@ -0,0 +1,23 @@
+import { readFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { RUN_ID } from './scene.ts';
+
+const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');
+
+// The run records that craft wrote in live runs, each with its run id.
+export const COMPACT_ONCE = { file: 'F-041/ledger.txt', id: 'slugify-text' };
+export const NEVER_COMPACT = { file: 'PB10/ledger.txt', id: 'swap-case' };
+export const SPLIT = { file: 'PB8/ledger-3.txt', id: 'swap-case-text' };
+
+// From the first line to the last one, both counted from 1, under the run id of a test.
+export const recordedText = (
+  { file, id }: typeof COMPACT_ONCE,
+  first = 1,
+  last?: number,
+): string =>
+  readFileSync(join(PROBES, file), 'utf8')
+    .trimEnd()
+    .split('\n')
+    .slice(first - 1, last)
+    .map((line) => `${line.replaceAll(id, RUN_ID)}\n`)
+    .join('');
diff --git a/test/run-record.test.ts b/test/run-record.test.ts
index 34a9553..04c3e1e 100644
--- a/test/run-record.test.ts
+++ b/test/run-record.test.ts
@@ -1,7 +1,13 @@
 import { readFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { describe, expect, it } from 'vitest';
-import { phaseIn } from '../src/run-record.ts';
+import { isCompacted, outcomesIn, phaseIn } from '../src/run-record.ts';
+import {
+  COMPACT_ONCE,
+  NEVER_COMPACT,
+  recordedText,
+  SPLIT,
+} from './recorded.ts';
 import { seeded } from './seeded.ts';
 
 const STEPS = join(
@@ -161,3 +167,122 @@ describe('phaseIn', () => {
     expect(result).toBeUndefined();
   });
 });
+
+describe('outcomesIn', () => {
+  it.each([
+    {
+      given: 'a run that compacted at its first boundary alone',
+      record: COMPACT_ONCE,
+      expected: [
+        { phase: 'implementation', outcome: 'compacted 129256->31175' },
+        {
+          phase: 'documentation',
+          outcome: 'not compacted: context 100089 below 120000',
+        },
+      ],
+    },
+    {
+      given: 'a run that compacted at no boundary',
+      record: NEVER_COMPACT,
+      expected: [
+        {
+          phase: 'implementation',
+          outcome: 'not compacted: context 86665 below 120000',
+        },
+        {
+          phase: 'documentation',
+          outcome: 'not compacted: context 96553 below 120000',
+        },
+      ],
+    },
+    {
+      given: 'a split run',
+      record: SPLIT,
+      expected: [
+        { phase: 'implementation', outcome: 'joined' },
+        { phase: 'documentation', outcome: 'joined' },
+      ],
+    },
+  ])(
+    'Given the recorded run record of $given, When its outcomes are read, Then there is one for each boundary, in order',
+    ({ record, expected }) => {
+      // Arrange
+      const sut = outcomesIn;
+
+      // Act
+      const result = sut(recordedText(record));
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+
+  it('Given a phase whose name holds a digit and a hyphen, When the outcomes are read, Then its own is there', () => {
+    // Arrange
+    const sut = outcomesIn;
+
+    // Act
+    const result = sut('toy-1 verify-2 BOUNDARY-CROSSED(verify-2): joined\n');
+
+    // Assert
+    expect(result).toEqual([{ phase: 'verify-2', outcome: 'joined' }]);
+  });
+
+  it.each([
+    {
+      given: 'the recorded line that opens a boundary',
+      line: recordedText(COMPACT_ONCE, 30, 30),
+    },
+    {
+      given: 'a boundary whose two names differ',
+      line: 'toy-1 build BOUNDARY-CROSSED(verify): joined',
+    },
+    {
+      given: 'a boundary told in a note',
+      line: 'toy-1 build NOTE: build BOUNDARY-CROSSED(build): joined',
+    },
+    {
+      given: 'a boundary with no outcome',
+      line: 'toy-1 build BOUNDARY-CROSSED(build): ',
+    },
+    {
+      given: 'an outcome cut by a carriage return',
+      line: 'toy-1 build BOUNDARY-CROSSED(build): joined\rx',
+    },
+  ])(
+    'Given $given, When the outcomes are read, Then there is none',
+    ({ line }) => {
+      // Arrange
+      const sut = outcomesIn;
+
+      // Act
+      const result = sut(`${line}\n`);
+
+      // Assert
+      expect(result).toEqual([]);
+    },
+  );
+});
+
+describe('isCompacted', () => {
+  it.each([
+    {
+      given: 'compacted at its first boundary alone',
+      record: COMPACT_ONCE,
+      expected: [true, false],
+    },
+    { given: 'was split', record: SPLIT, expected: [false, false] },
+  ])(
+    'Given the recorded outcomes of a run that $given, When each is asked if it compacted, Then the answers are $expected',
+    ({ record, expected }) => {
+      // Arrange
+      const sut = isCompacted;
+
+      // Act
+      const result = outcomesIn(recordedText(record)).map(sut);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
```

**2. GREEN** — run it: 26 pass.

```diff
diff --git a/src/run-record.ts b/src/run-record.ts
index c16da5d..8b3c38e 100644
--- a/src/run-record.ts
+++ b/src/run-record.ts
@@ -12,8 +12,13 @@ const COMMON_DIRECTORY = [
 const RECORDS_DIRECTORY = 'craft-runs';
 // Each line opens with the run id and the phase that wrote it. A phase can end after another one began.
 const PHASE_START = /^\S+ ([a-z][a-z0-9-]*) PHASE-START\(\1\): \S+$/;
+const CROSSED = /^\S+ ([a-z][a-z0-9-]*) BOUNDARY-CROSSED\(\1\): (.+)$/;
+const COMPACTED = 'compacted';
 const LINE_END = '\n';
 
+// What came of the boundary before this phase, as craft wrote it.
+export type Outcome = { readonly phase: string; readonly outcome: string };
+
 const recordFile = (checkout: string, runId: string): string => {
   const directory = execFileSync('git', COMMON_DIRECTORY, {
     cwd: checkout,
@@ -43,6 +48,15 @@ export const runRecord = (
   return runId === undefined ? undefined : recordOf(run.path, runId);
 };
 
+export const outcomesIn = (record: string): readonly Outcome[] =>
+  record.split(LINE_END).flatMap((line) => {
+    const [, phase = '', outcome] = CROSSED.exec(line) ?? [];
+    return outcome === undefined ? [] : [{ phase, outcome }];
+  });
+
+export const isCompacted = ({ outcome }: Outcome): boolean =>
+  outcome.startsWith(COMPACTED);
+
 export const phaseIn = (record: string): string | undefined =>
   record
     .split(LINE_END)
```

**3. RED** — the link. Run the same file: 6 fail out of 32, with `TypeError: sut is not a function`: there is no `keepRecord`.

```diff
diff --git a/test/run-record.test.ts b/test/run-record.test.ts
index 04c3e1e..ffd891d 100644
--- a/test/run-record.test.ts
+++ b/test/run-record.test.ts
@@ -1,14 +1,30 @@
-import { readFileSync } from 'node:fs';
+import {
+  appendFileSync,
+  mkdirSync,
+  readFileSync,
+  rmSync,
+  writeFileSync,
+} from 'node:fs';
 import { join } from 'node:path';
-import { describe, expect, it } from 'vitest';
-import { isCompacted, outcomesIn, phaseIn } from '../src/run-record.ts';
+import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { recordEvent } from '../src/recorder.ts';
+import {
+  isCompacted,
+  keepRecord,
+  outcomesIn,
+  phaseIn,
+  readKeptRecord,
+} from '../src/run-record.ts';
+import { createStateDir } from '../src/state-dir.ts';
 import {
   COMPACT_ONCE,
   NEVER_COMPACT,
   recordedText,
   SPLIT,
 } from './recorded.ts';
+import { openScene, RUN_ID, type Scene } from './scene.ts';
 import { seeded } from './seeded.ts';
+import { writeTranscript } from './session.ts';
 
 const STEPS = join(
   import.meta.dirname,
@@ -286,3 +302,119 @@ describe('isCompacted', () => {
     },
   );
 });
+
+describe('keepRecord', () => {
+  let scene: Scene;
+  let stateDir: string;
+  let record: string;
+
+  // A join names its run on its launch line.
+  const joined = () => ({
+    path: scene.path,
+    fullId: 'session-1',
+    at: '2026-12-31T09:00:00.000Z',
+    joins: RUN_ID,
+    stateDir,
+  });
+
+  beforeEach(() => {
+    scene = openScene('working');
+    stateDir = createStateDir(scene.root);
+    const records = join(scene.path, '.git', 'craft-runs');
+    mkdirSync(records);
+    record = join(records, `${RUN_ID}.md`);
+  });
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  it('Given a kept record that craft goes on with and then removes, When it is read, Then it holds every line', () => {
+    // Arrange
+    const sut = keepRecord;
+    writeFileSync(record, 'one\n');
+
+    // Act
+    sut(scene.home, joined());
+
+    // Assert
+    appendFileSync(record, 'two\n');
+    rmSync(record);
+    expect(readKeptRecord(stateDir)).toBe('one\ntwo\n');
+  });
+
+  it('Given a run that only the transcript of its session names, When its record is kept, Then it is found', () => {
+    // Arrange
+    const sut = keepRecord;
+    writeFileSync(record, 'one\n');
+    const { joins: _, ...opening } = joined();
+    recordEvent(
+      scene.home,
+      JSON.stringify({
+        session_id: opening.fullId,
+        transcript_path: writeTranscript(stateDir),
+      }),
+    );
+
+    // Act
+    sut(scene.home, opening);
+
+    // Assert
+    expect(readKeptRecord(stateDir)).toBe('one\n');
+  });
+
+  it('Given a record that is kept, When another file takes its name and it is kept again, Then the first one stays', () => {
+    // Arrange
+    const sut = keepRecord;
+    writeFileSync(record, 'one\n');
+    sut(scene.home, joined());
+    rmSync(record);
+    writeFileSync(record, 'another\n');
+
+    // Act
+    sut(scene.home, joined());
+
+    // Assert
+    expect(readKeptRecord(stateDir)).toBe('one\n');
+  });
+
+  it('Given a record that is not there yet, When it is kept at two looks, Then the second one finds it', () => {
+    // Arrange
+    const sut = keepRecord;
+    sut(scene.home, joined());
+    const atFirst = readKeptRecord(stateDir);
+    writeFileSync(record, 'one\n');
+
+    // Act
+    sut(scene.home, joined());
+
+    // Assert
+    expect(atFirst).toBeUndefined();
+    expect(readKeptRecord(stateDir)).toBe('one\n');
+  });
+
+  it('Given a cleanup, When its record is kept, Then nothing is', () => {
+    // Arrange
+    const sut = keepRecord;
+    writeFileSync(record, 'one\n');
+
+    // Act
+    sut(scene.home, { ...joined(), cleans: '/runs/run-1' });
+
+    // Assert
+    expect(readKeptRecord(stateDir)).toBeUndefined();
+  });
+
+  it('Given a session that named no run yet, When its record is kept, Then nothing is, not even the record of no run', () => {
+    // Arrange
+    const sut = keepRecord;
+    writeFileSync(join(scene.path, '.git', 'craft-runs', 'undefined.md'), 'x');
+    const { joins: _, ...opening } = joined();
+
+    // Act
+    sut(scene.home, opening);
+
+    // Assert
+    expect(readKeptRecord(stateDir)).toBeUndefined();
+  });
+});
```

**4. GREEN** — run it: 32 pass.

```diff
diff --git a/src/run-record.ts b/src/run-record.ts
index 8b3c38e..197ddd9 100644
--- a/src/run-record.ts
+++ b/src/run-record.ts
@@ -1,5 +1,5 @@
 import { execFileSync } from 'node:child_process';
-import { lstatSync, readFileSync } from 'node:fs';
+import { existsSync, linkSync, lstatSync, readFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { runIdIfAny } from './craft.ts';
 import type { Run } from './hand-off.ts';
@@ -10,6 +10,7 @@ const COMMON_DIRECTORY = [
   '--git-common-dir',
 ];
 const RECORDS_DIRECTORY = 'craft-runs';
+const KEPT_FILE = 'run-record.md';
 // Each line opens with the run id and the phase that wrote it. A phase can end after another one began.
 const PHASE_START = /^\S+ ([a-z][a-z0-9-]*) PHASE-START\(\1\): \S+$/;
 const CROSSED = /^\S+ ([a-z][a-z0-9-]*) BOUNDARY-CROSSED\(\1\): (.+)$/;
@@ -48,6 +49,26 @@ export const runRecord = (
   return runId === undefined ? undefined : recordOf(run.path, runId);
 };
 
+// A second name in the state directory of the run: craft writes in the same file, and removes only its own name.
+export const keepRecord = (
+  home: string,
+  run: Pick<Run, 'path' | 'fullId' | 'at' | 'joins' | 'stateDir' | 'cleans'>,
+): void => {
+  const kept = join(run.stateDir, KEPT_FILE);
+  if (run.cleans !== undefined || existsSync(kept)) return;
+  const runId = runIdIfAny(home, run);
+  if (runId === undefined) return;
+  const record = recordFile(run.path, runId);
+  try {
+    linkSync(record, kept);
+  } catch {
+    // No record yet, or one on another file system: the run goes on, and its boundaries are told as not recorded.
+  }
+};
+
+export const readKeptRecord = (stateDir: string): string | undefined =>
+  textOf(join(stateDir, KEPT_FILE));
+
 export const outcomesIn = (record: string): readonly Outcome[] =>
   record.split(LINE_END).flatMap((line) => {
     const [, phase = '', outcome] = CROSSED.exec(line) ?? [];
```

**5. RED** — `start` makes the link. Run the same file: 1 fails out of 33, `expected undefined to be '# craft run record …'`: `handedOff` keeps nothing, so the record is lost with its name.

```diff
diff --git a/test/run-record.test.ts b/test/run-record.test.ts
index ffd891d..c35b4eb 100644
--- a/test/run-record.test.ts
+++ b/test/run-record.test.ts
@@ -15,16 +15,26 @@ import {
   phaseIn,
   readKeptRecord,
 } from '../src/run-record.ts';
+import { start } from '../src/start.ts';
 import { createStateDir } from '../src/state-dir.ts';
+import { calls } from './claude.ts';
 import {
   COMPACT_ONCE,
   NEVER_COMPACT,
   recordedText,
   SPLIT,
 } from './recorded.ts';
-import { openScene, RUN_ID, type Scene } from './scene.ts';
+import {
+  nextPolls,
+  openScene,
+  PULL_REQUEST,
+  RUN_ID,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
 import { seeded } from './seeded.ts';
-import { writeTranscript } from './session.ts';
+import { stateDirIn, writeStatus, writeTranscript } from './session.ts';
 
 const STEPS = join(
   import.meta.dirname,
@@ -303,6 +313,9 @@ describe('isCompacted', () => {
   );
 });
 
+const BEFORE_BOUNDARIES = 30;
+const LOOK_POLLS = 5;
+
 describe('keepRecord', () => {
   let scene: Scene;
   let stateDir: string;
@@ -417,4 +430,40 @@ describe('keepRecord', () => {
     // Assert
     expect(readKeptRecord(stateDir)).toBeUndefined();
   });
+
+  it('Given a run that craftory looked at once, When craft goes on and removes its record at the end, Then the state directory holds the whole record', async () => {
+    // Arrange
+    const sut = start;
+    scene.close();
+    scene = openScene(
+      'working',
+      'MERGED',
+      '- [ ] **T-001** Item\n  - deps: none\n',
+    );
+    const started = sut(scene.run);
+    await nextPolls(0);
+    const launch =
+      calls(scene.root).find(({ args }) => args.at(-1)?.startsWith('/craft:'))
+        ?.args ?? [];
+    const file = join(scene.path, '.git', 'craft-runs', `${RUN_ID}.md`);
+    mkdirSync(join(scene.path, '.git', 'craft-runs'));
+    writeFileSync(file, recordedText(COMPACT_ONCE, 1, BEFORE_BOUNDARIES));
+    recordEvent(
+      scene.home,
+      JSON.stringify({
+        session_id: sessionIdOf(1),
+        transcript_path: writeTranscript(stateDirIn(launch)),
+      }),
+    );
+
+    // Act
+    await nextPolls(LOOK_POLLS);
+    appendFileSync(file, recordedText(COMPACT_ONCE, BEFORE_BOUNDARIES + 1));
+    rmSync(file);
+    writeStatus(launch, `FINISHED ${PULL_REQUEST}\n`);
+
+    // Assert
+    expect(await toEnd(started)).toBe('ended');
+    expect(readKeptRecord(stateDirIn(launch))).toBe(recordedText(COMPACT_ONCE));
+  });
 });
```

**6. GREEN** — run test/run-record.test.ts, test/stall.test.ts and test/start.test.ts: 122 pass.

```diff
diff --git a/src/start.ts b/src/start.ts
index 37ff101..2cd3997 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -72,6 +72,7 @@ import {
 } from './project-state.ts';
 import type { Project } from './registry.ts';
 import { isRetryPending, resumeRetried } from './retry.ts';
+import { keepRecord } from './run-record.ts';
 import { nextItem, recordElection, type Scope } from './scheduler.ts';
 import { type AwaitingMerge, awaitedMerge, standingEvent } from './scope.ts';
 import {
@@ -523,6 +524,7 @@ const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
   let deadLooks = 0;
   let open = await silentRunAtNextLook(run, stateDir);
   while (open !== undefined) {
+    keepRecord(run.home, open);
     const listed = listedSession(run.claude, open.fullId);
     told = tellLook(run, open, listed, told);
     deadLooks = livenessOf(listed) === 'dead' ? deadLooks + 1 : 0;
```

**7. REFACTOR** — none.

### Gate

```
npm run typecheck && npx biome check src/run-record.ts src/start.ts test/recorded.ts test/run-record.test.ts && npx vitest run test/run-record.test.ts test/stall.test.ts test/start.test.ts
```

### Commit

`feat: keep the run record of craft after it closes the run`

## Part 2 — Measure the sub-agents, the work time and the wait

### Context

- `src/meter.ts`: `subAgents` on `SessionSpend` (line 30); `turnsOf` (69), `tokensOf` (79) and `tokensIfAny` (85) become `turnsIn`, `spendIn` and `spendIfAny`. `spendOf` (104) keeps its signature. `knownSum` is new.
- `src/work-time.ts`, new: `workTimeOf` and the type `WorkTime`.
- `src/hand-off.ts`: `CLOSINGS` (line 41) is exported.
- `src/estimate.ts`: `knownSpend` (line 64) goes, `finishedIn` (70) calls `knownSum`.
- `test/meter.test.ts`: its rows gain `subAgents`, and one property is new.
- `test/work-time.test.ts`, new.

```ts
export type SessionSpend = { /* as today */ readonly tokens: number | undefined; readonly subAgents: number | undefined };
export const knownSum = (counts: readonly (number | undefined)[]): number | undefined;   // undefined when one is, or when there is none
export type WorkTime = { readonly workMs: number; readonly waitMs: number };
export const workTimeOf = (lines: readonly JournalEvent[], item: string): WorkTime;       // the lines of one project
```

- All internal. Part 4 calls `knownSum` and `workTimeOf`.
- `tokens` does not change: the turns are in the same map by `requestId`, and the last line of a turn wins.
- A turn is of a sub-agent when its file is under `subagents/` and it is no call of `attachment.came`. A compaction call is in `subagents/model-calls/calls.jsonl.record`, but it reads the context of the main thread: it counts there.
- On the recorded build of docs/probes/F-021: 450,045 tokens, 69,192 of the sub-agent. The rest, 380,853, is the main thread (251,432) and its compaction (129,421).
- src/budget.ts and src/estimate.ts read `tokens` as today.
- An attempt opens at a `launch` line of the item, or at a `retry` line, which names its run by its state directory. It ends at the next `status`, `blocked`, `capped`, `halted`, `settled`, `launch`, `cleanup` or `retry`. With no end it counts for nothing.
- The wait is a part of the work time. An ask goes from its `since` to its `ask-ended` line, of the same session and the same `since`, or to the end of the attempt where it was raised. Two asks at once count once. The end of an ask open at a cut comes after the retry: the night between is no wait.
- docs/probes/F-041/journal.jsonl gives 3,385,028 ms of work in two attempts, 2,981,889 of them waiting.
- Fixtures: `seeded` of test/seeded.ts.
- Rulings: R-376, R-374, R-230, R-228, R-280.

### TDD steps

**1. RED** — the sub-agents. Run test/meter.test.ts: 8 fail out of 20. Each row that is read has no `subAgents`. **GUARD**, in the same diff — the two rows that are `UNKNOWN`: they pass today, since an absent key reads as undefined.

```diff
diff --git a/test/meter.test.ts b/test/meter.test.ts
index 9e52ac7..ca55cee 100644
--- a/test/meter.test.ts
+++ b/test/meter.test.ts
@@ -1,5 +1,6 @@
 import {
   copyFileSync,
+  mkdirSync,
   mkdtempSync,
   readFileSync,
   rmSync,
@@ -45,22 +46,26 @@ const CLEANUP_TOKENS = 159_842;
 const CLEANUP_FIRST_TURN = 46_346;
 const MAIN_THREAD_TOKENS = 251_432;
 const BUILD_TOKENS = 450_045;
+const SUB_AGENT_TOKENS = 69_192;
+const UNKNOWN = { tokens: undefined, subAgents: undefined };
 const CLEANUP_ROW = {
   kind: 'cleanup',
   item: 'T-004',
   name: 'craftory-toy-cleanup-T-004-3',
   tokens: CLEANUP_TOKENS,
+  subAgents: 0,
 };
 const BUILD_ROW = {
   kind: 'launch',
   item: 'T-004',
   name: 'craftory-toy-T-004-2',
   tokens: BUILD_TOKENS,
+  subAgents: SUB_AGENT_TOKENS,
 };
 const UNREAD_ROWS = [
   { kind: 'launch', item: 'T-005', name: 'craftory-toy-T-005-4' },
   { kind: 'launch', item: 'T-006', name: 'craftory-toy-T-006-5' },
-].map((row) => ({ ...row, tokens: undefined }));
+].map((row) => ({ ...row, ...UNKNOWN }));
 
 const recorded = (fullId: string): string =>
   join(RECORD, 'transcripts', `${fullId}.jsonl`);
@@ -171,6 +176,7 @@ describe('meter', () => {
     expect(result).toContainEqual({
       ...BUILD_ROW,
       tokens: MAIN_THREAD_TOKENS,
+      subAgents: 0,
     });
   });
 
@@ -195,8 +201,8 @@ describe('meter', () => {
 
     // Assert
     expect(result).toEqual([
-      { ...BUILD_ROW, tokens: undefined },
-      { ...CLEANUP_ROW, tokens: undefined },
+      { ...BUILD_ROW, ...UNKNOWN },
+      { ...CLEANUP_ROW, ...UNKNOWN },
       ...UNREAD_ROWS,
     ]);
   });
@@ -218,6 +224,7 @@ describe('meter', () => {
         item: 'T-001',
         name: 'other-T-001-1',
         tokens: CLEANUP_TOKENS,
+        subAgents: 0,
       },
     ]);
   });
@@ -255,7 +262,7 @@ describe('meter', () => {
     const result = sut(home, TOY);
 
     // Assert
-    expect(result).toContainEqual({ ...CLEANUP_ROW, tokens: undefined });
+    expect(result).toContainEqual({ ...CLEANUP_ROW, ...UNKNOWN });
   });
 
   it('Given a transcript whose last line is half written, When the spend is read, Then the lines before it are counted', () => {
@@ -344,6 +351,58 @@ describe('meter', () => {
     expect(result).toEqual(expected);
   });
 
+  it('Given any mix of turns of the main thread, of sub-agents and of compactions, When the spend is read, Then the sub-agents have their own turns alone, never more than the tokens', () => {
+    // Arrange
+    const sut = spendOf;
+    const below = seeded(SEED);
+    const subAgents = join(home, 'transcript', 'subagents');
+    mkdirSync(join(subAgents, 'model-calls'), { recursive: true });
+    const someTokens = (): readonly number[] =>
+      Array.from({ length: below(4) }, () => below(1000));
+    const sessions = Array.from({ length: RUNS }, () => ({
+      main: someTokens(),
+      agent: someTokens(),
+      compaction: someTokens(),
+    }));
+    const sumOf = (counts: readonly number[]): number =>
+      counts.reduce((sum, count) => sum + count, 0);
+    const expected = sessions.map(({ main, agent, compaction }) => ({
+      tokens: sumOf([...main, ...agent, ...compaction]),
+      subAgents: sumOf(agent),
+    }));
+    const usageOf = (tokens: number): string =>
+      usageText([`${tokens}`, '0', '0', '0']);
+    const turns = (counts: readonly number[], firstId: number): string =>
+      counts
+        .map((tokens, id) => turnText(firstId + id, usageOf(tokens)))
+        .join('');
+    const compactions = (counts: readonly number[]): string =>
+      counts
+        .map(
+          (tokens, id) =>
+            `{"attachment":{"came":{"requestId":"${200 + id}","usage":${usageOf(tokens)}}}}\n`,
+        )
+        .join('');
+
+    // Act
+    const result = sessions.map(({ main, agent, compaction }) => {
+      writeTranscript(turns(main, 0));
+      writeFileSync(join(subAgents, 'agent-1.jsonl'), turns(agent, 100));
+      writeFileSync(
+        join(subAgents, 'model-calls', 'calls.jsonl.record'),
+        compactions(compaction),
+      );
+      const [row] = sut(home, TOY, ({ kind }) => kind === 'cleanup');
+      return { tokens: row?.tokens, subAgents: row?.subAgents };
+    });
+
+    // Assert
+    expect(result).toEqual(expected);
+    expect(
+      result.every(({ tokens = 0, subAgents = 0 }) => subAgents <= tokens),
+    ).toBe(true);
+  });
+
   it('Given a broken transcript of another session, When the spend of one session is asked, Then its row alone is given', () => {
     // Arrange
     const sut = spendOf;
```

**2. GREEN** — run it: 20 pass.

```diff
diff --git a/src/meter.ts b/src/meter.ts
index 6924e9d..6fd3e8d 100644
--- a/src/meter.ts
+++ b/src/meter.ts
@@ -33,9 +33,13 @@ export type SessionSpend = {
   readonly name: string;
   // Undefined when there is no transcript to read: that is not zero.
   readonly tokens: number | undefined;
+  // The part of these tokens that the sub-agents spent. Undefined when `tokens` is.
+  readonly subAgents: number | undefined;
 };
 
 type Session = Pick<SessionSpend, 'kind' | 'item' | 'name'>;
+type Spend = Pick<SessionSpend, 'tokens' | 'subAgents'>;
+type Turn = { readonly tokens: number; readonly isSubAgent: boolean };
 type Recorded = Session & { readonly fullId: string };
 
 const TRANSCRIPT_END = '.jsonl';
@@ -66,26 +70,42 @@ const filesOf = (transcript: string): readonly string[] => {
   return [transcript, ...subAgents.map((file) => join(directory, file))];
 };
 
-const turnsOf = (
+// The call that compacts a context is in a file beside the sub-agents, but it reads the main thread.
+const isOfSubAgent = (
+  transcript: string,
   file: string,
-): readonly (readonly [string | undefined, number])[] =>
-  endedLinesOf<Entry>(file)
-    .map(callOf)
-    .flatMap(({ requestId, usage }) =>
-      usage === undefined ? [] : [[requestId, tokensIn(file, usage)] as const],
-    );
+  { attachment }: Entry,
+): boolean => file !== transcript && attachment?.came === undefined;
+
+const turnsIn =
+  (transcript: string) =>
+  (file: string): readonly (readonly [string | undefined, Turn])[] =>
+    endedLinesOf<Entry>(file).flatMap((entry) => {
+      const { requestId, usage } = callOf(entry);
+      if (usage === undefined) return [];
+      const tokens = tokensIn(file, usage);
+      const isSubAgent = isOfSubAgent(transcript, file, entry);
+      return [[requestId, { tokens, isSubAgent }] as const];
+    });
+
+const tokensOf = (turns: readonly Turn[]): number =>
+  sumOf(turns.map(({ tokens }) => tokens));
 
 // One billed turn spans several lines, each with the usage of the whole turn.
-const tokensOf = (transcript: string): number => {
-  const turns = new Map(filesOf(transcript).flatMap(turnsOf));
-  return sumOf([...turns.values()]);
+const spendIn = (transcript: string): Spend => {
+  const byRequest = new Map(filesOf(transcript).flatMap(turnsIn(transcript)));
+  const turns = [...byRequest.values()];
+  return {
+    tokens: tokensOf(turns),
+    subAgents: tokensOf(turns.filter(({ isSubAgent }) => isSubAgent)),
+  };
 };
 
 // Claude Code writes a transcript after the first event, and removes an old one.
-const tokensIfAny = (transcript: string | undefined): number | undefined =>
+const spendIfAny = (transcript: string | undefined): Spend =>
   transcript === undefined || !existsSync(transcript)
-    ? undefined
-    : tokensOf(transcript);
+    ? { tokens: undefined, subAgents: undefined }
+    : spendIn(transcript);
 
 const sessionsIn = (home: string, path: string): readonly Recorded[] => {
   const lines = linesOf(home, path);
@@ -109,8 +129,8 @@ export const spendOf = (
   const wanted = sessionsIn(home, path).filter(isWanted);
   if (wanted.length === 0) return [];
   const transcripts = transcriptsIn(home);
-  return wanted.map(({ fullId, ...session }) => {
-    const tokens = tokensIfAny(transcripts.get(fullId));
-    return { ...session, tokens };
-  });
+  return wanted.map(({ fullId, ...session }) => ({
+    ...session,
+    ...spendIfAny(transcripts.get(fullId)),
+  }));
 };
```

**3. RED** — the work time. Run test/work-time.test.ts: the file fails to load, `Cannot find module '../src/work-time.ts'`.

```diff
diff --git a/test/work-time.test.ts b/test/work-time.test.ts
new file mode 100644
index 0000000..78ee5e0
--- /dev/null
+++ b/test/work-time.test.ts
@@ -0,0 +1,301 @@
+import { readFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { describe, expect, it } from 'vitest';
+import type { JournalEvent, Transition } from '../src/journal.ts';
+import { workTimeOf } from '../src/work-time.ts';
+import { seeded } from './seeded.ts';
+
+const JOURNAL = join(
+  import.meta.dirname,
+  '..',
+  'docs',
+  'probes',
+  'F-041',
+  'journal.jsonl',
+);
+const RECORDED: readonly JournalEvent[] = readFileSync(JOURNAL, 'utf8')
+  .trimEnd()
+  .split('\n')
+  .map((line) => JSON.parse(line));
+const MINUTE_MS = 60_000;
+const SEED = 20_261_231;
+const RUNS = 2000;
+
+const path = '/work/toy';
+const timeAt = (minute: number): string =>
+  new Date(minute * MINUTE_MS).toISOString();
+const at = (minute: number, line: Transition): JournalEvent => ({
+  ...line,
+  at: timeAt(minute),
+});
+// Each item has one run, named after it.
+const launch = (item: string): Transition => ({
+  kind: 'launch',
+  path,
+  item,
+  name: item,
+  prompt: item,
+  flags: [],
+  approvals: {},
+  stateDir: `/runs/${item}`,
+});
+const retry = (item: string): Transition => ({
+  kind: 'retry',
+  path,
+  stateDir: `/runs/${item}`,
+  origin: 'cli',
+});
+const ask = (since: number, fullId = 'session-1'): Transition => ({
+  kind: 'ask',
+  path,
+  fullId,
+  ask: 'question',
+  since: timeAt(since),
+});
+const askEnded = (since: number, fullId = 'session-1'): Transition => ({
+  kind: 'ask-ended',
+  path,
+  fullId,
+  since: timeAt(since),
+});
+const STATUS: Transition = {
+  kind: 'status',
+  path,
+  status: { kind: 'finished', url: 'https://example.test/1' },
+};
+const BLOCKED: Transition = { kind: 'blocked', path, item: 'A', reason: 'red' };
+const SETTLED: Transition = { kind: 'settled', path, stateDir: '/runs/A' };
+const ENDS: readonly Transition[] = [
+  STATUS,
+  BLOCKED,
+  { kind: 'capped', path, item: 'A', tokens: 1, reason: 'cap' },
+  { kind: 'halted', path, item: 'A', reason: 'unknown' },
+  SETTLED,
+  launch('B'),
+  {
+    kind: 'cleanup',
+    path,
+    item: 'A',
+    name: 'cleanup',
+    prompt: 'clean',
+    stateDir: '/runs/C',
+    cleans: '/runs/A',
+  },
+  retry('B'),
+];
+
+describe('workTimeOf', () => {
+  it('Given the recorded journal of a run cut during a question and retried, When its work time is read, Then it is that of its two attempts, with the wait in it', () => {
+    // Arrange
+    const sut = workTimeOf;
+
+    // Act
+    const result = sut(RECORDED, 'T-008');
+
+    // Assert
+    expect(result).toEqual({ workMs: 3_385_028, waitMs: 2_981_889 });
+  });
+
+  it.each(ENDS)(
+    'Given an attempt followed by a line of kind $kind, When the work time is read, Then the attempt ends there',
+    (end) => {
+      // Arrange
+      const sut = workTimeOf;
+      const lines = [
+        at(1, launch('A')),
+        at(2, { kind: 'stop', path, shortId: 'a', cause: 'status' }),
+        at(4, end),
+        at(9, SETTLED),
+      ];
+
+      // Act
+      const result = sut(lines, 'A');
+
+      // Assert
+      expect(result).toEqual({ workMs: 3 * MINUTE_MS, waitMs: 0 });
+    },
+  );
+
+  it.each([
+    {
+      given: 'a yield then its join',
+      lines: [
+        at(0, launch('A')),
+        at(10, STATUS),
+        at(20, launch('A')),
+        at(25, STATUS),
+      ],
+      work: 15,
+    },
+    {
+      given: 'a launch that never started',
+      lines: [
+        at(0, launch('A')),
+        at(3, SETTLED),
+        at(5, launch('A')),
+        at(9, STATUS),
+      ],
+      work: 7,
+    },
+    {
+      given: 'an attempt with no end',
+      lines: [at(0, launch('A'))],
+      work: 0,
+    },
+    {
+      given: 'another item built and retried between two attempts',
+      lines: [
+        at(0, launch('A')),
+        at(5, BLOCKED),
+        at(10, launch('B')),
+        at(12, STATUS),
+        at(20, retry('B')),
+        at(30, STATUS),
+        at(40, retry('A')),
+        at(45, STATUS),
+      ],
+      work: 10,
+    },
+  ])(
+    'Given $given, When the work time is read, Then only the attempts of the item count',
+    ({ lines, work }) => {
+      // Arrange
+      const sut = workTimeOf;
+
+      // Act
+      const result = sut(lines, 'A');
+
+      // Assert
+      expect(result).toEqual({ workMs: work * MINUTE_MS, waitMs: 0 });
+    },
+  );
+
+  it.each([
+    {
+      given: 'an ask still open at a cut, and ended after the retry',
+      lines: [
+        at(0, launch('A')),
+        at(3, ask(2)),
+        at(10, BLOCKED),
+        at(600, retry('A')),
+        at(601, askEnded(2)),
+        at(610, STATUS),
+      ],
+      wait: 8,
+    },
+    {
+      given: 'two asks that overlap',
+      lines: [
+        at(0, launch('A')),
+        at(3, ask(2)),
+        at(5, ask(4)),
+        at(6, askEnded(2)),
+        at(8, askEnded(4)),
+        at(10, STATUS),
+      ],
+      wait: 6,
+    },
+    {
+      given: 'an ask inside another one',
+      lines: [
+        at(0, launch('A')),
+        at(3, ask(2)),
+        at(5, ask(4)),
+        at(6, askEnded(4)),
+        at(9, askEnded(2)),
+        at(10, STATUS),
+      ],
+      wait: 7,
+    },
+    {
+      given: 'two asks apart, the later one written first',
+      lines: [
+        at(0, launch('A')),
+        at(6, ask(6)),
+        at(6, ask(2)),
+        at(4, askEnded(2)),
+        at(7, askEnded(6)),
+        at(10, STATUS),
+      ],
+      wait: 3,
+    },
+    {
+      given: 'an ask raised with the launch',
+      lines: [
+        at(1, launch('A')),
+        at(2, ask(1)),
+        at(3, askEnded(1)),
+        at(10, STATUS),
+      ],
+      wait: 2,
+    },
+    {
+      given: 'an ask whose end is of another session',
+      lines: [
+        at(0, launch('A')),
+        at(3, ask(2)),
+        at(4, askEnded(2, 'session-2')),
+        at(10, STATUS),
+      ],
+      wait: 8,
+    },
+    {
+      given: 'asks before and after the attempt',
+      lines: [
+        at(0, launch('B')),
+        at(1, ask(1)),
+        at(2, STATUS),
+        at(3, launch('A')),
+        at(5, STATUS),
+        at(6, launch('B')),
+        at(7, ask(7)),
+        at(8, STATUS),
+      ],
+      wait: 0,
+    },
+  ])(
+    'Given $given, When the wait is read, Then it is the time of the attempt with an ask pending',
+    ({ lines, wait }) => {
+      // Arrange
+      const sut = workTimeOf;
+
+      // Act
+      const result = sut(lines, 'A');
+
+      // Assert
+      expect(result.waitMs).toBe(wait * MINUTE_MS);
+    },
+  );
+
+  it('Given any journal in the order of time, When the work time is read, Then the wait is never over it nor under zero', () => {
+    // Arrange
+    const sut = workTimeOf;
+    const below = seeded(SEED);
+    const lineAt = (minute: number): JournalEvent => {
+      const since = Math.max(0, minute - below(6));
+      const lines = [
+        launch('A'),
+        launch('B'),
+        retry('A'),
+        STATUS,
+        ask(since),
+        ask(since, 'session-2'),
+        askEnded(since),
+        askEnded(since, 'session-2'),
+      ];
+      return at(minute, lines[below(lines.length)] ?? STATUS);
+    };
+    const journals = Array.from({ length: RUNS }, () =>
+      Array.from({ length: 2 + below(20) }, (_, minute) => lineAt(minute)),
+    );
+
+    // Act
+    const result = journals.map((lines) => sut(lines, 'A'));
+
+    // Assert
+    expect(result.some(({ waitMs }) => waitMs > 0)).toBe(true);
+    expect(
+      result.filter(({ workMs, waitMs }) => waitMs < 0 || waitMs > workMs),
+    ).toEqual([]);
+  });
+});
```

**4. GREEN** — run test/work-time.test.ts and test/hand-off.test.ts: 72 pass.

```diff
diff --git a/src/hand-off.ts b/src/hand-off.ts
index 1503ebf..d9f3305 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -38,7 +38,13 @@ export type Run = HandOff & {
 export const isOpening = (event: JournalEvent): event is Opening =>
   event.kind === 'launch' || event.kind === 'cleanup';
 
-const CLOSINGS: readonly string[] = ['status', 'blocked', 'capped', 'halted'];
+// The lines that end the session of a run.
+export const CLOSINGS: readonly string[] = [
+  'status',
+  'blocked',
+  'capped',
+  'halted',
+];
 const LOOKS = 10;
 const LOOK_INTERVAL_MS = 1000;
 
diff --git a/src/work-time.ts b/src/work-time.ts
new file mode 100644
index 0000000..439cd1c
--- /dev/null
+++ b/src/work-time.ts
@@ -0,0 +1,84 @@
+import { CLOSINGS } from './hand-off.ts';
+import type { JournalEvent } from './journal.ts';
+
+export type WorkTime = {
+  readonly workMs: number;
+  // The part of the work time with an ask pending.
+  readonly waitMs: number;
+};
+
+type Span = { readonly from: number; readonly to: number };
+
+const ENDS: readonly string[] = [
+  ...CLOSINGS,
+  'settled',
+  'launch',
+  'cleanup',
+  'retry',
+];
+
+const timeOf = ({ at }: JournalEvent): number => Date.parse(at);
+
+// A retry line has no item: its state directory names the run it opens again.
+const attemptsOf = (
+  lines: readonly JournalEvent[],
+  item: string,
+): readonly Span[] => {
+  const launches = lines
+    .filter((line) => line.kind === 'launch')
+    .filter((line) => line.item === item);
+  const stateDirs = launches.map(({ stateDir }) => stateDir);
+  return lines.flatMap((line, index) => {
+    const isOpened =
+      (line.kind === 'launch' || line.kind === 'retry') &&
+      stateDirs.includes(line.stateDir);
+    const end = lines.slice(index + 1).find(({ kind }) => ENDS.includes(kind));
+    return isOpened && end ? [{ from: timeOf(line), to: timeOf(end) }] : [];
+  });
+};
+
+const asksIn = (lines: readonly JournalEvent[]): readonly Span[] => {
+  const ends = lines.filter((line) => line.kind === 'ask-ended');
+  return lines
+    .filter((line) => line.kind === 'ask')
+    .map(({ fullId, since }) => {
+      const end = ends.find(
+        (line) => line.fullId === fullId && line.since === since,
+      );
+      return { from: Date.parse(since), to: end ? timeOf(end) : Infinity };
+    });
+};
+
+// An ask that no line ends before the attempt does ends with it: the time up to a retry is no wait.
+const waitsIn = ({ from, to }: Span, asks: readonly Span[]): readonly Span[] =>
+  asks
+    .filter((ask) => ask.from >= from)
+    .map((ask) => ({ from: ask.from, to: Math.min(ask.to, to) }));
+
+const lengthOf = (spans: readonly Span[]): number =>
+  spans.reduce((sum, { from, to }) => sum + to - from, 0);
+
+// The time that at least one of them covers.
+const coveredBy = (spans: readonly Span[]): number =>
+  spans
+    .toSorted((one, other) => one.from - other.from)
+    .reduce(
+      ({ length, until }, { from, to }) => ({
+        length: length + Math.max(0, to - Math.max(from, until)),
+        until: Math.max(until, to),
+      }),
+      { length: 0, until: 0 },
+    ).length;
+
+// The lines of one project.
+export const workTimeOf = (
+  lines: readonly JournalEvent[],
+  item: string,
+): WorkTime => {
+  const attempts = attemptsOf(lines, item);
+  const asks = asksIn(lines);
+  return {
+    workMs: lengthOf(attempts),
+    waitMs: coveredBy(attempts.flatMap((attempt) => waitsIn(attempt, asks))),
+  };
+};
```

**5. REFACTOR** — `knownSpend` of the estimate becomes `knownSum` of the meter, for Part 4. Run test/meter.test.ts and test/estimate.test.ts: 87 pass. No test changes: those of the estimate hold it, an unknown launch and no launch included.

```diff
diff --git a/src/estimate.ts b/src/estimate.ts
index f0532b9..ba191ab 100644
--- a/src/estimate.ts
+++ b/src/estimate.ts
@@ -4,7 +4,7 @@ import { needsApproval } from './estimate-settings.ts';
 import { linesOf } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, type JournalEvent, type Transition } from './journal.ts';
-import { type SessionSpend, spendOf } from './meter.ts';
+import { knownSum, spendOf } from './meter.ts';
 import { type ProjectState, tell } from './project-state.ts';
 import type { Project } from './registry.ts';
 
@@ -60,13 +60,6 @@ export const pendingEstimate = (
   return last?.kind === 'estimate' ? last : undefined;
 };
 
-// Undefined when a launch has no transcript, or when none has one.
-const knownSpend = (rows: readonly SessionSpend[]): number | undefined => {
-  const known = rows.flatMap(({ tokens }) => tokens ?? []);
-  if (known.length === 0 || known.length < rows.length) return undefined;
-  return known.reduce((sum, tokens) => sum + tokens, 0);
-};
-
 const finishedIn = (
   home: string,
   { path }: Project,
@@ -81,7 +74,8 @@ const finishedIn = (
     ({ kind, item }) => kind === 'launch' && isDone(item),
   );
   return items.flatMap(({ id, size }) => {
-    const spent = knownSpend(rows.filter(({ item }) => item === id));
+    const own = rows.filter(({ item }) => item === id);
+    const spent = knownSum(own.map(({ tokens }) => tokens));
     if (spent === undefined) return [];
     return [{ size, spent, estimated: lastEstimate(lines, id)?.tokens }];
   });
diff --git a/src/meter.ts b/src/meter.ts
index 6fd3e8d..8a6c64b 100644
--- a/src/meter.ts
+++ b/src/meter.ts
@@ -53,6 +53,15 @@ const isCount = (value: unknown): value is number =>
 const sumOf = (counts: readonly number[]): number =>
   counts.reduce((sum, count) => sum + count, 0);
 
+// Undefined when one of the counts is not known, or when there is none: a part of a spend is not a spend.
+export const knownSum = (
+  counts: readonly (number | undefined)[],
+): number | undefined => {
+  const known = counts.filter((count) => count !== undefined);
+  if (known.length === 0 || known.length < counts.length) return undefined;
+  return sumOf(known);
+};
+
 // A sum with a bad count compares with no cap. The error holds no text of the transcript.
 const tokensIn = (file: string, usage: Usage): number => {
   const counts = USAGE_FIELDS.map((field) => usage?.[field]);
```

### Gate

```
npm run typecheck && npx biome check src/meter.ts src/work-time.ts src/hand-off.ts src/estimate.ts test/meter.test.ts test/work-time.test.ts && npx vitest run test/meter.test.ts test/work-time.test.ts test/hand-off.test.ts test/estimate.test.ts test/budget.test.ts
```

### Commit

`feat: measure the tokens of the sub-agents and the work time of an item`

## Part 3 — Read the mode of a launch, journal the window of a start

### Context

- `src/cut-mode.ts`: `MODE_FLAG` and `launchedCutMode`, new. `isCutMode` (line 16) is there.
- `src/craft.ts`: `flagsOf` (line 50) takes `MODE_FLAG` in place of the text `'--boundaries'` (52). The flags do not change.
- `src/journal.ts`: the member `'start' | 'pause'` of `Transition` (line 163) becomes two members. `start` gains `autoCompactWindow?: number`.
- `src/start.ts`: the `start` line (765) is written by `recordStart`, new, right above `start`.
- `test/cut-mode.test.ts`: one new block.
- `test/start.test.ts`: one new table of three cases.

```ts
export const MODE_FLAG = '--boundaries';
export const launchedCutMode = (flags: readonly string[]): CutMode | undefined;   // the word after MODE_FLAG
```

- Both internal. Part 4 reads the mode of a run and the window of a session with them.
- A join has no such flag, and neither has a run launched before there were cut modes: undefined.
- `autoCompactWindowOf(project)` of src/auto-compact-window.ts gives `{ autoCompactWindow }`, or `{}` for none or for a value that no entry gives. Spread it.
- Each session of a `start` gets the window of the project record that this `start` read. So it is a fact of the `start` line. The `launch` and `cleanup` lines still hold none: do not add it there.
- Only the owner's `start` writes the line. Its place, first of all, does not change: `startsOf` counts these lines.
- Rulings: R-373, R-363, R-364, R-369, R-322.

### TDD steps

**1. RED** — the mode. Run test/cut-mode.test.ts: 8 fail out of 44, with `TypeError: sut is not a function`: there is no `launchedCutMode`.

```diff
diff --git a/test/cut-mode.test.ts b/test/cut-mode.test.ts
index 7f18064..eb04474 100644
--- a/test/cut-mode.test.ts
+++ b/test/cut-mode.test.ts
@@ -4,6 +4,7 @@ import {
   cutModeOf,
   cutModesFrom,
   isCutModeEntry,
+  launchedCutMode,
 } from '../src/cut-mode.ts';
 import { seeded } from './seeded.ts';
 
@@ -200,3 +201,34 @@ describe('cutModeOf', () => {
     expect(result).toEqual(expected);
   });
 });
+
+describe('launchedCutMode', () => {
+  it.each([
+    { flags: ['--boundaries', 'continue'], expected: 'continue' },
+    {
+      flags: ['--policy', 'push=always', '--boundaries', 'compact'],
+      expected: 'compact',
+    },
+    {
+      flags: ['--boundaries', 'split', '--config', 'toy'],
+      expected: 'split',
+    },
+    { flags: [], expected: undefined },
+    { flags: ['--policy', 'push=always'], expected: undefined },
+    { flags: ['compact', '--config', 'split'], expected: undefined },
+    { flags: ['--boundaries', 'auto'], expected: undefined },
+    { flags: ['--boundaries'], expected: undefined },
+  ])(
+    'Given the flags $flags of a launch, When its cut mode is read, Then it is $expected',
+    ({ flags, expected }) => {
+      // Arrange
+      const sut = launchedCutMode;
+
+      // Act
+      const result = sut(flags);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
```

**2. GREEN** — run test/cut-mode.test.ts and test/craft.test.ts: 94 pass.

```diff
diff --git a/src/craft.ts b/src/craft.ts
index 3df62b0..754d8b3 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -1,7 +1,7 @@
 import { statSync } from 'node:fs';
 import { type Approvals, approvalsOf, entriesOf } from './approvals.ts';
 import { autoCompactWindowOf } from './auto-compact-window.ts';
-import { cutModeOf } from './cut-mode.ts';
+import { cutModeOf, MODE_FLAG } from './cut-mode.ts';
 import type { Join, Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { copyHooks, hookHash } from './hook-copy.ts';
@@ -49,7 +49,7 @@ const policyFlags = (policy: Approvals): readonly string[] =>
 
 const flagsOf = ({ project, item }: LaunchedItem): readonly string[] => [
   ...policyFlags(project.policy),
-  '--boundaries',
+  MODE_FLAG,
   cutModeOf(project, item),
   ...(project.config === undefined ? [] : ['--config', project.config]),
 ];
diff --git a/src/cut-mode.ts b/src/cut-mode.ts
index 50f69e4..0b9e89a 100644
--- a/src/cut-mode.ts
+++ b/src/cut-mode.ts
@@ -9,6 +9,8 @@ export type CutModes = Readonly<Record<string, string>>;
 
 type Setting = Pick<Project, 'cutModes'>;
 
+// The flag of craft that holds the mode of a run.
+export const MODE_FLAG = '--boundaries';
 const PROJECT_ENTRY = 'cut-mode';
 const DEFAULT: CutMode = 'continue';
 const ENTRY = new RegExp(`^(cut-mode(?:-${ITEM_ID.source})?)=(\\w+)$`);
@@ -38,6 +40,14 @@ const firstKnown = (...modes: readonly (string | undefined)[]): CutMode =>
 export const cutModeOf = ({ cutModes = {} }: Setting, item: string): CutMode =>
   firstKnown(cutModes[`${PROJECT_ENTRY}-${item}`], cutModes[PROJECT_ENTRY]);
 
+// The flags are those of a launch line. A join has none, and neither has a run launched before there were cut modes.
+export const launchedCutMode = (
+  flags: readonly string[],
+): CutMode | undefined => {
+  const mode = flags.find((_, index) => flags[index - 1] === MODE_FLAG);
+  return isCutMode(mode) ? mode : undefined;
+};
+
 export const cutModeEntriesOf = ({
   cutModes = {},
 }: Setting): readonly string[] => {
```

**3. RED** — the window. Run test/start.test.ts: 1 fails out of 52. It is "Given a project that holds a window": the line has no `autoCompactWindow`. **GUARD**, in the same diff — "no window" and "a window that no entry gives": they pass today, since no code writes the key.

```diff
diff --git a/test/start.test.ts b/test/start.test.ts
index 0c6e039..e166fca 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -234,6 +234,41 @@ describe('start', () => {
     expect(JSON.stringify(calls(root))).not.toContain(TOKEN);
   });
 
+  it.each([
+    {
+      given: 'a window',
+      setting: { autoCompactWindow: 200_000 },
+      expected: { autoCompactWindow: 200_000 },
+    },
+    { given: 'no window', setting: {}, expected: {} },
+    {
+      given: 'a window that no entry gives',
+      setting: { autoCompactWindow: 99_999 },
+      expected: {},
+    },
+  ])(
+    'Given a project that holds $given, When it is started, Then the start line holds the window its sessions get',
+    async ({ setting, expected }) => {
+      // Arrange
+      const sut = start;
+      stubClaude(root, 'finished', FULL_ID);
+
+      // Act
+      const ended = sut({ ...run, project: { ...run.project, ...setting } });
+      await nextPoll();
+      await ended;
+
+      // Assert
+      expect(journal()[0]).toStrictEqual({
+        kind: 'start',
+        path: run.project.path,
+        ...expected,
+        origin: 'cli',
+        at: expect.any(String),
+      });
+    },
+  );
+
   it.each(['toy', 'other'])(
     'Given an item of toy that is building, When a second start is asked on the same path under the name %s, Then the first one throws, the second one waits and nothing starts',
     async (name) => {
```

**4. GREEN** — run test/start.test.ts and test/pause.test.ts: 61 pass.

```diff
diff --git a/src/journal.ts b/src/journal.ts
index edc79fb..1220bb5 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -160,7 +160,14 @@ export type Transition =
       readonly url: string;
     }
   | {
-      readonly kind: 'start' | 'pause';
+      readonly kind: 'start';
+      readonly path: string;
+      // The window of each session that this start launches. Absent when the project has none.
+      readonly autoCompactWindow?: number;
+      readonly origin: Origin;
+    }
+  | {
+      readonly kind: 'pause';
       readonly path: string;
       readonly origin: Origin;
     }
diff --git a/src/start.ts b/src/start.ts
index 2cd3997..11a5d98 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,5 +1,6 @@
 import { askLine, pendingAsks, recordAsks } from './asks.ts';
 import { autoAcceptOf } from './auto-accept.ts';
+import { autoCompactWindowOf } from './auto-compact-window.ts';
 import { readItems } from './backlog.ts';
 import { recordBacklog } from './backlog-record.ts';
 import type { Boundary } from './boundary.ts';
@@ -760,11 +761,19 @@ const buildNext = (run: Ordered, scope: Scope): Promise<void> => {
   );
 };
 
+const recordStart = ({ home, project }: Start): void =>
+  appendEvent(journalPath(home), {
+    kind: 'start',
+    path: project.path,
+    ...autoCompactWindowOf(project),
+    origin: 'cli',
+  });
+
 export const start = async (asked: Start): Promise<void> => {
   const { claude, home, project, item } = asked;
   const { path } = project;
   capsOf(project);
-  appendEvent(journalPath(home), { kind: 'start', path, origin: 'cli' });
+  recordStart(asked);
   const run = { ...asked, order: startsOf(asked) };
   await findLaunched(claude, home, path);
   const last = unsettledRun(home, path);
```

**5. REFACTOR** — none.

### Gate

```
npm run typecheck && npx biome check src/cut-mode.ts src/craft.ts src/journal.ts src/start.ts test/cut-mode.test.ts test/start.test.ts && npx vitest run test/cut-mode.test.ts test/craft.test.ts test/start.test.ts test/pause.test.ts test/journal.test.ts
```

### Commit

`feat: journal the auto-compact window of each start`

## Part 4 — Record the cuts of an item that is done

### Context

- `src/cuts.ts`, new: `recordCuts` and the types `ItemCuts` and `RunCuts`.
- `src/journal.ts`: the kind `cuts`, before `election` (line 191 before Part 3).
- `src/start.ts`: `recordScope`, new, right above `refuseStopped` (line 600 before Part 1). It replaces the two calls of `recordBacklog`, in `buildFrom` and in `start`.
- `test/cuts.test.ts`, new. Step 1 writes the tests of `recordCuts`, step 3 those of `start`.

Ten more test files compare the list of the journal lines. Each gets `cuts` in it, all in the diff of step 3: test/changed-hook-copy.test.ts,
test/cleanup-cap.test.ts, test/cleanup.test.ts, test/cli.test.ts, test/estimate.test.ts, test/hand-off.test.ts, test/loop.test.ts,
test/retry.test.ts, test/split.test.ts, test/start.test.ts.

```ts
export type RunCuts = {
  readonly mode?: CutMode | undefined;                          // none on a run launched before the modes
  readonly windows: readonly (number | null)[];                 // one for each launch line; null is no window
  readonly boundaries?: readonly Outcome[] | undefined;         // none when the record was not kept
};
export type ItemCuts = WorkTime & {
  readonly item: string;
  readonly size?: Size | undefined;                             // none when the backlog gives no S, M or L
  readonly runs: readonly RunCuts[];                            // one for each state directory, in order
  readonly sessions: number;
  readonly tokens?: number | undefined;                         // none when a session has no transcript
  readonly subAgents?: number | undefined;
};
export const recordCuts = (home: string, scope: Pick<Scope, 'path' | 'items'>): void;
```

- All internal. The line: `{ kind: 'cuts', path } & ItemCuts`. Part 5 reads it.
- From Part 1: `readKeptRecord(stateDir)`, `outcomesIn(record)`, the type `Outcome`, in src/run-record.ts; `recordedText` and `NEVER_COMPACT` in test/recorded.ts.
- From Part 2: `knownSum`, the rows of `spendOf` with `subAgents`, `workTimeOf` and the type `WorkTime`.
- From Part 3: `launchedCutMode(flags)`, `autoCompactWindow` on the `start` line.
- An item is due when its last line among `done` and `cuts` is `done`. So a kill before the line loses nothing, and an item done before this feature gets its line at the first start.
- All the launches of the item count, a discarded run too. Its cleanups do not.
- The window of a launch is that of the last `start` line of the project before it. `linesOf(home, path)` gives the lines of one project.
- The size is the one of the backlog that `start` has just fetched, in `scope.items`.
- A second start can write the same line twice: the last one counts.
- Fixtures: `recordFinished` and `recordSpend` of test/spend.ts; `openScene`, `cutAt`, `toEnd`, `nextPolls` of test/scene.ts. A test that kills at a line of the journal mocks src/journal.ts with `withCuts`, as test/split.test.ts does. One turn of the recorded transcript is 87,598 tokens.
- In test/hand-off.test.ts two constants count the lines of a hand-off: they go from 13 to 14 and from 10 to 11.
- Rulings: R-371 to R-375, R-377, R-381, R-247.

### TDD steps

**1. RED** — the record. Run test/cuts.test.ts: the file fails to load, `Cannot find module '../src/cuts.ts'`.

```diff
diff --git a/test/cuts.test.ts b/test/cuts.test.ts
new file mode 100644
index 0000000..468e9c6
--- /dev/null
+++ b/test/cuts.test.ts
@@ -0,0 +1,284 @@
+import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
+import { tmpdir } from 'node:os';
+import { join } from 'node:path';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { recordCuts } from '../src/cuts.ts';
+import { journalPath } from '../src/home.ts';
+import {
+  appendEvent,
+  readJournalSoFar,
+  type Transition,
+} from '../src/journal.ts';
+import { NEVER_COMPACT, recordedText } from './recorded.ts';
+import { recordFinished, recordSpend } from './spend.ts';
+
+const TOY = '/work/toy';
+const OTHER = '/work/other';
+const MINUTE_MS = 60_000;
+const STATUS: Transition = {
+  kind: 'status',
+  path: TOY,
+  status: { kind: 'finished', url: 'https://example.test/1' },
+};
+const YIELDED: Transition = {
+  kind: 'status',
+  path: TOY,
+  status: { kind: 'yielded', runId: 'toy', phase: 'implementation' },
+};
+
+describe('recordCuts', () => {
+  let home: string;
+
+  // Each line comes one minute after the one before it.
+  const append = (line: Transition): void => {
+    vi.setSystemTime(Date.now() + MINUTE_MS);
+    appendEvent(journalPath(home), line);
+  };
+  const toy = () => ({ home, path: TOY, append });
+  const itemOf = (id: string, size?: string) => ({
+    id,
+    size,
+    done: true,
+    title: 'Item',
+    deps: [],
+  });
+  const record = (...items: readonly ReturnType<typeof itemOf>[]): void =>
+    recordCuts(home, { path: TOY, items });
+  const cuts = () =>
+    readJournalSoFar(journalPath(home)).filter(({ kind }) => kind === 'cuts');
+  const start = (path: string, autoCompactWindow?: number): void =>
+    append({
+      kind: 'start',
+      path,
+      ...(autoCompactWindow === undefined ? {} : { autoCompactWindow }),
+      origin: 'cli',
+    });
+  // A launch of the item A, and its session.
+  const launch = (
+    name: string,
+    stateDir: string,
+    flags: readonly string[] = [],
+  ): void => {
+    append({
+      kind: 'launch',
+      path: TOY,
+      item: 'A',
+      name,
+      prompt: 'A',
+      flags,
+      approvals: {},
+      stateDir,
+    });
+    append({ kind: 'session', path: TOY, name, shortId: name, fullId: name });
+    recordSpend(home, name, 100);
+  };
+
+  beforeEach(() => {
+    vi.useFakeTimers({ toFake: ['Date'] });
+    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
+  });
+
+  afterEach(() => {
+    vi.useRealTimers();
+    rmSync(home, { recursive: true, force: true });
+  });
+
+  it('Given an item done with no cuts line, When the cuts are recorded, Then one line holds its size, its run and its figures', () => {
+    // Arrange
+    const sut = record;
+    recordFinished(toy(), 'A', 500);
+
+    // Act
+    sut(itemOf('B', 'M'), itemOf('A', 'S'));
+
+    // Assert
+    expect(cuts()).toStrictEqual([
+      {
+        kind: 'cuts',
+        path: TOY,
+        item: 'A',
+        size: 'S',
+        runs: [{ windows: [null] }],
+        sessions: 1,
+        tokens: 500,
+        subAgents: 0,
+        workMs: 2 * MINUTE_MS,
+        waitMs: 0,
+        at: expect.any(String),
+      },
+    ]);
+  });
+
+  it('Given an item whose cuts are recorded, When they are recorded again, Then no line is added', () => {
+    // Arrange
+    const sut = record;
+    recordFinished(toy(), 'A', 500);
+    sut(itemOf('A', 'S'));
+
+    // Act
+    sut(itemOf('A', 'S'));
+
+    // Assert
+    expect(cuts()).toHaveLength(1);
+  });
+
+  it('Given an item recorded and another one done since, When the cuts are recorded, Then only the other one has a new line', () => {
+    // Arrange
+    const sut = record;
+    recordFinished(toy(), 'A', 500);
+    sut(itemOf('A', 'S'));
+    recordFinished(toy(), 'B', 20);
+
+    // Act
+    sut(itemOf('A', 'S'), itemOf('B', 'M'));
+
+    // Assert
+    expect(cuts()).toMatchObject([{ item: 'A' }, { item: 'B' }]);
+  });
+
+  it('Given an item built and done again since its cuts, When the cuts are recorded, Then a new line counts all its launches', () => {
+    // Arrange
+    const sut = record;
+    recordFinished(toy(), 'A', 500);
+    sut(itemOf('A', 'S'));
+    launch('toy-A-2', '/runs/run-2');
+    append(STATUS);
+    append({ kind: 'done', path: TOY, item: 'A' });
+
+    // Act
+    sut(itemOf('A', 'S'));
+
+    // Assert
+    expect(cuts()).toMatchObject([
+      { sessions: 1, tokens: 500 },
+      { sessions: 2, tokens: 600 },
+    ]);
+  });
+
+  it('Given two items done, one that is not and one of another project, When the cuts are recorded, Then the two have a line, each with its own figures', () => {
+    // Arrange
+    const sut = record;
+    recordFinished(toy(), 'B', 20, 1);
+    recordFinished({ ...toy(), path: OTHER }, 'C', 7);
+    recordFinished(toy(), 'D', 300);
+    launch('toy-A-1', '/runs/run-1');
+    append({ kind: 'blocked', path: TOY, item: 'A', reason: 'red' });
+
+    // Act
+    sut();
+
+    // Assert
+    expect(cuts()).toMatchObject([
+      {
+        item: 'B',
+        runs: [{ windows: [null] }, { windows: [null] }],
+        sessions: 2,
+        tokens: 21,
+      },
+      { item: 'D', runs: [{ windows: [null] }], sessions: 1, tokens: 300 },
+    ]);
+  });
+
+  it('Given an item whose cleanup spent tokens, When its cuts are recorded, Then they hold its own sessions alone', () => {
+    // Arrange
+    const sut = record;
+    recordFinished(toy(), 'A', 500);
+    const name = 'toy-cleanup-A-2';
+    append({
+      kind: 'cleanup',
+      path: TOY,
+      item: 'A',
+      name,
+      prompt: 'clean',
+      stateDir: '/runs/run-2',
+      cleans: 'toy-A-1',
+    });
+    append({ kind: 'session', path: TOY, name, shortId: name, fullId: name });
+    recordSpend(home, name, 9);
+
+    // Act
+    sut(itemOf('A', 'S'));
+
+    // Assert
+    expect(cuts()).toMatchObject([
+      { runs: [{ windows: [null] }], sessions: 1, tokens: 500 },
+    ]);
+  });
+
+  it('Given an item with a session that has no transcript, When its cuts are recorded, Then they hold no token at all', () => {
+    // Arrange
+    const sut = record;
+    recordFinished(toy(), 'A', 500, undefined);
+
+    // Act
+    sut(itemOf('A', 'S'));
+
+    // Assert
+    const [line] = cuts();
+    expect(line).toMatchObject({ sessions: 2 });
+    expect(line).not.toHaveProperty('tokens');
+    expect(line).not.toHaveProperty('subAgents');
+  });
+
+  it.each([
+    { given: 'no size', items: [itemOf('A')] },
+    { given: 'another word', items: [itemOf('A', 'XL')] },
+    { given: 'no such item', items: [itemOf('B', 'S')] },
+  ])(
+    'Given a backlog that holds $given, When the cuts of the item are recorded, Then they hold no size',
+    ({ items }) => {
+      // Arrange
+      const sut = record;
+      recordFinished(toy(), 'A', 500);
+
+      // Act
+      sut(...items);
+
+      // Assert
+      expect(cuts()).toHaveLength(1);
+      expect(cuts()[0]).not.toHaveProperty('size');
+    },
+  );
+
+  it('Given a run whose window changed before a join, then a fresh one in another mode, When the cuts are recorded, Then each run holds its mode, the window of each launch and what was kept of its boundaries', () => {
+    // Arrange
+    const sut = record;
+    const fresh = join(home, 'run-2');
+    start(TOY, 200_000);
+    start(OTHER, 300_000);
+    launch('toy-A-1', home, ['--boundaries', 'compact', '--config', 'toy']);
+    append(YIELDED);
+    start(TOY);
+    launch('toy-A-2', home, ['--policy', 'push=always']);
+    append({ kind: 'blocked', path: TOY, item: 'A', reason: 'red' });
+    start(TOY, 140_000);
+    launch('toy-A-3', fresh, ['--boundaries', 'split']);
+    start(TOY, 500_000);
+    append(STATUS);
+    append({ kind: 'done', path: TOY, item: 'A' });
+    writeFileSync(join(home, 'run-record.md'), recordedText(NEVER_COMPACT));
+
+    // Act
+    sut(itemOf('A', 'S'));
+
+    // Assert
+    expect(cuts()).toHaveLength(1);
+    expect(cuts()[0]).toHaveProperty('runs', [
+      {
+        mode: 'compact',
+        windows: [200_000, null],
+        boundaries: [
+          {
+            phase: 'implementation',
+            outcome: 'not compacted: context 86665 below 120000',
+          },
+          {
+            phase: 'documentation',
+            outcome: 'not compacted: context 96553 below 120000',
+          },
+        ],
+      },
+      { mode: 'split', windows: [140_000] },
+    ]);
+  });
+});
```

**2. GREEN** — run it: 11 pass.

```diff
diff --git a/src/cuts.ts b/src/cuts.ts
new file mode 100644
index 0000000..a8b6b8d
--- /dev/null
+++ b/src/cuts.ts
@@ -0,0 +1,122 @@
+import { isSize, type Size } from './backlog.ts';
+import { type CutMode, launchedCutMode } from './cut-mode.ts';
+import { linesOf } from './hand-off.ts';
+import { journalPath } from './home.ts';
+import { appendEvent, type JournalEvent } from './journal.ts';
+import { knownSum, spendOf } from './meter.ts';
+import { type Outcome, outcomesIn, readKeptRecord } from './run-record.ts';
+import type { Scope } from './scheduler.ts';
+import { type WorkTime, workTimeOf } from './work-time.ts';
+
+// The journal is JSON: a figure that is undefined is not in the line.
+export type RunCuts = {
+  // None on a run launched before there were cut modes.
+  readonly mode?: CutMode | undefined;
+  // One for each launch line of the run. Null is no window.
+  readonly windows: readonly (number | null)[];
+  // None when the record of the run was not kept: that is not a run with no boundary.
+  readonly boundaries?: readonly Outcome[] | undefined;
+};
+
+export type ItemCuts = WorkTime & {
+  readonly item: string;
+  // None when the backlog gives no known size.
+  readonly size?: Size | undefined;
+  // One for each state directory, in order.
+  readonly runs: readonly RunCuts[];
+  readonly sessions: number;
+  // None when a session has no transcript: that is not zero.
+  readonly tokens?: number | undefined;
+  readonly subAgents?: number | undefined;
+};
+
+type Launch = Extract<JournalEvent, { readonly kind: 'launch' }>;
+type Lines = readonly JournalEvent[];
+
+// An item built and done again is recorded again.
+const unrecordedIn = (lines: Lines): readonly string[] => {
+  const marks = lines.filter(
+    (line) => line.kind === 'done' || line.kind === 'cuts',
+  );
+  const ids = [...new Set(marks.map(({ item }) => item))];
+  return ids.filter(
+    (id) => marks.findLast(({ item }) => item === id)?.kind === 'done',
+  );
+};
+
+// Each session of a start gets the window of the project that the start read.
+const windowOf = (lines: Lines, launch: Launch): number | null =>
+  lines
+    .slice(0, lines.indexOf(launch))
+    .filter((line) => line.kind === 'start')
+    .at(-1)?.autoCompactWindow ?? null;
+
+const runCutsOf = (
+  lines: Lines,
+  launches: readonly Launch[],
+  stateDir: string,
+): RunCuts => {
+  const own = launches.filter((launch) => launch.stateDir === stateDir);
+  const record = readKeptRecord(stateDir);
+  return {
+    // A join holds no mode: the launch that opened the run does.
+    mode: launchedCutMode(own.flatMap(({ flags }) => flags)),
+    windows: own.map((launch) => windowOf(lines, launch)),
+    boundaries: record === undefined ? undefined : outcomesIn(record),
+  };
+};
+
+const runsOf = (lines: Lines, item: string): readonly RunCuts[] => {
+  const launches = lines
+    .filter((line) => line.kind === 'launch')
+    .filter((line) => line.item === item);
+  const stateDirs = [...new Set(launches.map(({ stateDir }) => stateDir))];
+  return stateDirs.map((stateDir) => runCutsOf(lines, launches, stateDir));
+};
+
+const spendIn = (
+  home: string,
+  path: string,
+  item: string,
+): Pick<ItemCuts, 'sessions' | 'tokens' | 'subAgents'> => {
+  const rows = spendOf(
+    home,
+    path,
+    (session) => session.kind === 'launch' && session.item === item,
+  );
+  return {
+    sessions: rows.length,
+    tokens: knownSum(rows.map(({ tokens }) => tokens)),
+    subAgents: knownSum(rows.map(({ subAgents }) => subAgents)),
+  };
+};
+
+const cutsOf = (
+  home: string,
+  { path, items }: Pick<Scope, 'path' | 'items'>,
+  item: string,
+): ItemCuts => {
+  const lines = linesOf(home, path);
+  const size = items.find(({ id }) => id === item)?.size;
+  return {
+    item,
+    size: isSize(size) ? size : undefined,
+    runs: runsOf(lines, item),
+    ...spendIn(home, path, item),
+    ...workTimeOf(lines, item),
+  };
+};
+
+// One line for each item that is done and has none since. Its transcripts are deleted later: the line keeps their figures.
+export const recordCuts = (
+  home: string,
+  scope: Pick<Scope, 'path' | 'items'>,
+): void => {
+  const { path } = scope;
+  for (const item of unrecordedIn(linesOf(home, path)))
+    appendEvent(journalPath(home), {
+      kind: 'cuts',
+      path,
+      ...cutsOf(home, scope, item),
+    });
+};
diff --git a/src/journal.ts b/src/journal.ts
index 1220bb5..d39b898 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -3,6 +3,7 @@ import type { AskKind } from './asks.ts';
 import type { AutoAccept } from './auto-accept.ts';
 import type { Caps } from './caps.ts';
 import type { CutModes } from './cut-mode.ts';
+import type { ItemCuts } from './cuts.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
 import type { OnBlocked } from './on-blocked.ts';
 import type { ProjectState } from './project-state.ts';
@@ -194,6 +195,8 @@ export type Transition =
       readonly appeared: readonly string[];
       readonly ticked: readonly string[];
     }
+  // What a finished item took. An item built and done again has a new line: the last one counts.
+  | ({ readonly kind: 'cuts'; readonly path: string } & ItemCuts)
   | {
       readonly kind: 'election';
       readonly stateDir: string;
```

**3. RED** — `start` records. Run test/cuts.test.ts and the nine others below: 23 fail out of 411. No code calls `recordCuts`: no line `cuts` is in any journal.

| Test file | Failures |
|---|---|
| test/changed-hook-copy.test.ts | 2 |
| test/cleanup-cap.test.ts | 1 |
| test/cleanup.test.ts | 1 |
| test/cuts.test.ts | 5 |
| test/estimate.test.ts | 1 |
| test/hand-off.test.ts | 2 |
| test/loop.test.ts | 3 |
| test/retry.test.ts | 1 |
| test/split.test.ts | 1 |
| test/start.test.ts | 6 |

test/cli.test.ts has one more, "Given a shell, When the entry initialises a project then starts an item". It is slow: run it at the gate.

```diff
diff --git a/test/changed-hook-copy.test.ts b/test/changed-hook-copy.test.ts
index cfddfac..e269b4e 100644
--- a/test/changed-hook-copy.test.ts
+++ b/test/changed-hook-copy.test.ts
@@ -221,12 +221,16 @@ describe('a hook copy that changed', () => {
   });
 
   it.each([
-    { cause: 'merge', told: `T-001 is halted: ${CLEANUP_CHANGED}` },
+    {
+      cause: 'merge',
+      told: `T-001 is halted: ${CLEANUP_CHANGED}`,
+      recorded: ['cuts'],
+    },
     // This start did not build the item: it tells the state, then ends.
-    { cause: 'discard', told: 'ended' },
+    { cause: 'discard', told: 'ended', recorded: [] },
   ] as const)(
     'Given a cleanup that works for a $cause, When its copy changes, Then the project is halted, the cleanup is stopped and nothing else is launched',
-    async ({ cause, told }) => {
+    async ({ cause, told, recorded }) => {
       // Arrange
       const { end } = await openCleaning(cause);
       const before = scene.kinds().length;
@@ -241,6 +245,7 @@ describe('a hook copy that changed', () => {
         'halted',
         'stop',
         'settled',
+        ...recorded,
         'state',
       ]);
       expect(scene.printed()).toContainEqual(
@@ -261,7 +266,13 @@ describe('a hook copy that changed', () => {
 
     // Assert
     expect(result).toBe(`T-001 is halted: ${CLEANUP_CHANGED}`);
-    expect(kindsAfter(before)).toEqual(['halted', 'stop', 'settled', 'state']);
+    expect(kindsAfter(before)).toEqual([
+      'halted',
+      'stop',
+      'settled',
+      'cuts',
+      'state',
+    ]);
   });
 
   it.each([
diff --git a/test/cleanup-cap.test.ts b/test/cleanup-cap.test.ts
index 4c13ebc..ae48921 100644
--- a/test/cleanup-cap.test.ts
+++ b/test/cleanup-cap.test.ts
@@ -77,11 +77,12 @@ describe('a cleanup at its cap', () => {
 
     // Assert
     expect([first, ...later]).toEqual(['ended', 'ended', 'ended']);
-    expect(kindsFromCleanup().slice(0, 5)).toEqual([
+    expect(kindsFromCleanup().slice(0, 6)).toEqual([
       'cleanup',
       'session',
       'stop',
       'settled',
+      'cuts',
       'launch',
     ]);
     expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
diff --git a/test/cleanup.test.ts b/test/cleanup.test.ts
index 7510d1c..4c87ab9 100644
--- a/test/cleanup.test.ts
+++ b/test/cleanup.test.ts
@@ -94,7 +94,7 @@ describe('the cleanup after a merge by the owner', () => {
     expect(scene.launchesOf('T-001')).toHaveLength(1);
     expect(scene.launchesOf('T-002')).toHaveLength(1);
     expect(scene.earlyLaunches()).toEqual([]);
-    expect(scene.kinds().slice(3, 22)).toEqual([
+    expect(scene.kinds().slice(3, 23)).toEqual([
       'start',
       'backlog',
       'launch',
@@ -112,6 +112,7 @@ describe('the cleanup after a merge by the owner', () => {
       'status',
       'stop',
       'settled',
+      'cuts',
       'launch',
       'session',
     ]);
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 7d84166..44fc6dd 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -3020,6 +3020,7 @@ describe('craftory', () => {
       'stop',
       'settled',
       'run',
+      'cuts',
       'state',
     ]);
   });
diff --git a/test/cuts.test.ts b/test/cuts.test.ts
index 468e9c6..eaf1a3b 100644
--- a/test/cuts.test.ts
+++ b/test/cuts.test.ts
@@ -1,17 +1,44 @@
-import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
+import {
+  appendFileSync,
+  mkdirSync,
+  mkdtempSync,
+  rmSync,
+  writeFileSync,
+} from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { recordCuts } from '../src/cuts.ts';
 import { journalPath } from '../src/home.ts';
+import type * as Journal from '../src/journal.ts';
 import {
   appendEvent,
   readJournalSoFar,
   type Transition,
 } from '../src/journal.ts';
+import { spendOf } from '../src/meter.ts';
+import { recordEvent } from '../src/recorder.ts';
+import { start } from '../src/start.ts';
+import { calls } from './claude.ts';
 import { NEVER_COMPACT, recordedText } from './recorded.ts';
+import {
+  cutAt,
+  nextPolls,
+  openScene,
+  PULL_REQUEST,
+  RUN_ID,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
+import { stateDirIn, writeStatus, writeTranscript } from './session.ts';
 import { recordFinished, recordSpend } from './spend.ts';
 
+vi.mock('../src/journal.ts', async (original) => {
+  const { withCuts } = await import('./scene.ts');
+  return withCuts(await original<typeof Journal>());
+});
+
 const TOY = '/work/toy';
 const OTHER = '/work/other';
 const MINUTE_MS = 60_000;
@@ -46,7 +73,7 @@ describe('recordCuts', () => {
     recordCuts(home, { path: TOY, items });
   const cuts = () =>
     readJournalSoFar(journalPath(home)).filter(({ kind }) => kind === 'cuts');
-  const start = (path: string, autoCompactWindow?: number): void =>
+  const startLine = (path: string, autoCompactWindow?: number): void =>
     append({
       kind: 'start',
       path,
@@ -244,16 +271,16 @@ describe('recordCuts', () => {
     // Arrange
     const sut = record;
     const fresh = join(home, 'run-2');
-    start(TOY, 200_000);
-    start(OTHER, 300_000);
+    startLine(TOY, 200_000);
+    startLine(OTHER, 300_000);
     launch('toy-A-1', home, ['--boundaries', 'compact', '--config', 'toy']);
     append(YIELDED);
-    start(TOY);
+    startLine(TOY);
     launch('toy-A-2', home, ['--policy', 'push=always']);
     append({ kind: 'blocked', path: TOY, item: 'A', reason: 'red' });
-    start(TOY, 140_000);
+    startLine(TOY, 140_000);
     launch('toy-A-3', fresh, ['--boundaries', 'split']);
-    start(TOY, 500_000);
+    startLine(TOY, 500_000);
     append(STATUS);
     append({ kind: 'done', path: TOY, item: 'A' });
     writeFileSync(join(home, 'run-record.md'), recordedText(NEVER_COMPACT));
@@ -282,3 +309,159 @@ describe('recordCuts', () => {
     ]);
   });
 });
+
+describe('the cuts of an item that is started', () => {
+  const ITEM = 'T-001';
+  const BACKLOG = `- [ ] **${ITEM}** Item\n  - size: S\n  - deps: none\n`;
+  // A recorded line before the first boundary.
+  const BEFORE_BOUNDARIES = 20;
+  const LOOK_POLLS = 5;
+  const TURN_TOKENS = 87_598;
+  const OUTCOMES = [
+    {
+      phase: 'implementation',
+      outcome: 'not compacted: context 86665 below 120000',
+    },
+    {
+      phase: 'documentation',
+      outcome: 'not compacted: context 96553 below 120000',
+    },
+  ];
+  // The line of the journal that holds the cuts, for an item done at once.
+  const CUTS_LINE = 10;
+  const COMPACT_CUTS = {
+    kind: 'cuts',
+    path: expect.any(String),
+    item: ITEM,
+    size: 'S',
+    runs: [{ mode: 'compact', windows: [140_000], boundaries: OUTCOMES }],
+    sessions: 1,
+    tokens: TURN_TOKENS,
+    subAgents: 0,
+    workMs: expect.any(Number),
+    waitMs: 0,
+    at: expect.any(String),
+  };
+  let scene: Scene;
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const cuts = () => scene.journal().filter(({ kind }) => kind === 'cuts');
+  const launched = (): readonly string[] =>
+    calls(scene.root).find(({ args }) => args.at(-1)?.startsWith('/craft:'))
+      ?.args ?? [];
+  const recordFile = (): string =>
+    join(scene.path, '.git', 'craft-runs', `${RUN_ID}.md`);
+  // The run of a session at work, whose record is there at the first look of craftory.
+  const openRun = async (sut: typeof start) => {
+    scene = openScene('working', 'MERGED', BACKLOG);
+    const project = {
+      ...scene.run.project,
+      cutModes: { 'cut-mode': 'compact' },
+      autoCompactWindow: 140_000,
+    };
+    const run = { ...scene.run, project };
+    const started = sut(run);
+    // A test that starts craftory again leaves this one behind.
+    started.catch(() => undefined);
+    await nextPolls(0);
+    mkdirSync(join(scene.path, '.git', 'craft-runs'));
+    writeFileSync(
+      recordFile(),
+      recordedText(NEVER_COMPACT, 1, BEFORE_BOUNDARIES),
+    );
+    recordEvent(
+      scene.home,
+      JSON.stringify({
+        session_id: sessionIdOf(1),
+        transcript_path: writeTranscript(stateDirIn(launched())),
+      }),
+    );
+    await nextPolls(LOOK_POLLS);
+    return { run, started };
+  };
+  // craft writes its last lines, removes its record, and the session writes its status.
+  const closeRun = (): void => {
+    appendFileSync(
+      recordFile(),
+      recordedText(NEVER_COMPACT, BEFORE_BOUNDARIES + 1),
+    );
+    rmSync(recordFile());
+    writeStatus(launched(), `FINISHED ${PULL_REQUEST}\n`);
+  };
+
+  it('Given a run whose record craft removed at its close, When its item is done, Then its cuts hold the outcomes of that record', async () => {
+    // Arrange
+    const sut = start;
+    const { started } = await openRun(sut);
+
+    // Act
+    closeRun();
+    const end = await toEnd(started);
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(cuts()).toStrictEqual([COMPACT_CUTS]);
+  });
+
+  it('Given a run looked at once, then closed while no craftory was alive, When craftory is started again, Then the cuts of its item are the same', async () => {
+    // Arrange
+    const sut = start;
+    const { run, started } = await openRun(sut);
+
+    // Act
+    const again = sut(run);
+    closeRun();
+    const end = await toEnd(again);
+
+    // Assert
+    expect(end).toBe('ended');
+    await expect(started).rejects.toThrow('a newer craftory start took over');
+    expect(cuts()).toStrictEqual([COMPACT_CUTS]);
+  });
+
+  it('Given an item in split, When it is done, Then its cuts count its three sessions in one run, and their tokens are those of the meter', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('split', 'MERGED', BACKLOG);
+    const project = { ...scene.run.project, cutModes: { 'cut-mode': 'split' } };
+
+    // Act
+    const end = await toEnd(sut({ ...scene.run, project }));
+
+    // Assert
+    const spent = spendOf(scene.home, scene.path).map(({ tokens }) => tokens);
+    expect(end).toBe('ended');
+    expect(spent).toEqual([TURN_TOKENS, TURN_TOKENS, TURN_TOKENS]);
+    expect(cuts()).toMatchObject([
+      {
+        runs: [{ mode: 'split', windows: [null, null, null] }],
+        sessions: 3,
+        tokens: 3 * TURN_TOKENS,
+      },
+    ]);
+    expect(cuts()[0]).not.toHaveProperty('runs.0.boundaries');
+  });
+
+  it.each(['before', 'after'] as const)(
+    'Given craftory killed %s the cuts of an item, When it is started again, Then the item has one line of cuts',
+    async (when) => {
+      // Arrange
+      const sut = start;
+      scene = openScene('faithful', 'MERGED', BACKLOG);
+      cutAt({ when, line: CUTS_LINE, kind: 'cuts' });
+      const killed = await toEnd(sut(scene.run));
+      cutAt(undefined);
+
+      // Act
+      const end = await toEnd(sut(scene.run));
+
+      // Assert
+      expect(killed).toBe(`killed ${when} cuts`);
+      expect(end).toBe('ended');
+      expect(cuts()).toHaveLength(1);
+    },
+  );
+});
diff --git a/test/estimate.test.ts b/test/estimate.test.ts
index 27d1e33..13398ed 100644
--- a/test/estimate.test.ts
+++ b/test/estimate.test.ts
@@ -84,9 +84,12 @@ describe('the estimate of an item', () => {
     await sut({ S: 5 });
 
     // Assert
-    expect(scene.kinds().slice(before, before + 4)).toEqual([
+    expect(scene.kinds().slice(before, before + 7)).toEqual([
       'start',
       'backlog',
+      'cuts',
+      'cuts',
+      'cuts',
       'estimate',
       'launch',
     ]);
diff --git a/test/hand-off.test.ts b/test/hand-off.test.ts
index 9e36812..d0b9e6b 100644
--- a/test/hand-off.test.ts
+++ b/test/hand-off.test.ts
@@ -34,8 +34,8 @@ const POLL_MS = 1000;
 const MAX_POLLS = 60;
 const LATE_MS = 8 * POLL_MS;
 const PULL_REQUEST = 'https://example.test/toy/pull/1';
-const HAND_OFF_LINES = 13;
-const ELECTION_LINE = 10;
+const HAND_OFF_LINES = 14;
+const ELECTION_LINE = 11;
 const cutting = vi.hoisted(
   (): { cut: Cut | undefined; lines: number; last: string } => ({
     cut: undefined,
@@ -506,7 +506,7 @@ describe('a hand-off', () => {
       recordTurn();
     });
 
-    it('Given another start that ends the run and launches the next item meanwhile, When this one goes on, Then it stops nothing, launches nothing and journals nothing', async () => {
+    it('Given another start that ends the run and launches the next item meanwhile, When this one goes on, Then it stops nothing, launches nothing and journals only what is done', async () => {
       // Arrange
       const sut = start;
       const { path } = run.project;
@@ -531,6 +531,7 @@ describe('a hand-off', () => {
         'start',
         ...others.map(({ kind }) => kind),
         'backlog',
+        'cuts',
       ]);
       expect(() => spent()).toThrow('ENOENT');
     });
diff --git a/test/loop.test.ts b/test/loop.test.ts
index 6f79b6b..214fe12 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -215,11 +215,14 @@ describe('the loop', () => {
       'backlog',
       ...FINISHED_KINDS,
       'backlog',
+      'cuts',
       'election',
       ...FINISHED_KINDS,
       'backlog',
+      'cuts',
       ...FINISHED_KINDS,
       'backlog',
+      'cuts',
       'state',
     ]);
     expect(journal()).toContainEqual(
@@ -329,6 +332,7 @@ describe('the loop', () => {
       'state',
       'done',
       'backlog',
+      'cuts',
       'launch',
       'session',
     ]);
@@ -424,6 +428,7 @@ describe('the loop', () => {
     expect(kindsAfter.slice(kindsBefore.length)).toEqual([
       'start',
       'done',
+      'cuts',
       'launch',
       'session',
     ]);
diff --git a/test/retry.test.ts b/test/retry.test.ts
index 22fd4a3..68c2b06 100644
--- a/test/retry.test.ts
+++ b/test/retry.test.ts
@@ -225,7 +225,7 @@ describe('a retry', () => {
     expect(
       sinceRetry()
         .map(({ kind }) => kind)
-        .slice(0, 10),
+        .slice(0, 11),
     ).toEqual([
       'retry',
       'start',
@@ -236,6 +236,7 @@ describe('a retry', () => {
       'stop',
       'settled',
       'run',
+      'cuts',
       'launch',
     ]);
     expect(readFileSync(join(stateDir, 'status'), 'utf8')).toBe(
diff --git a/test/split.test.ts b/test/split.test.ts
index b8557bc..07a76ae 100644
--- a/test/split.test.ts
+++ b/test/split.test.ts
@@ -198,6 +198,7 @@ describe('a split run', () => {
       'stop',
       'settled',
       'run',
+      'cuts',
       'state',
     ]);
     expect(runs).toEqual([RUN_ID]);
diff --git a/test/start.test.ts b/test/start.test.ts
index e166fca..1f3cbbf 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -204,6 +204,7 @@ describe('start', () => {
       expect.objectContaining({ kind: 'stop', cause: 'status' }),
       expect.objectContaining({ kind: 'settled' }),
       expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
+      expect.objectContaining({ kind: 'cuts', item: 'T-001' }),
       expect.objectContaining({ kind: 'state', state: 'done' }),
     ]);
   });
@@ -326,6 +327,7 @@ describe('start', () => {
       'stop',
       'settled',
       'run',
+      'cuts',
       'state',
     ]);
   });
@@ -427,6 +429,7 @@ describe('start', () => {
         content: `FINISHED ${URL}0\n`,
         status: { kind: 'finished', url: `${URL}0` },
         outcomes: [{ kind: 'done', item: 'T-001' }],
+        recorded: [{ kind: 'cuts', item: 'T-001' }],
       },
       {
         content: 'BLOCKED build: tests are red\n',
@@ -438,10 +441,11 @@ describe('start', () => {
             reason: 'BLOCKED build: tests are red',
           },
         ],
+        recorded: [],
       },
     ])(
       'Given its status is $content, When another item is started, Then that end is journaled and the item is launched',
-      async ({ content, status, outcomes }) => {
+      async ({ content, status, outcomes, recorded }) => {
         // Arrange
         const sut = start;
         writeStatus(missedArgs, content);
@@ -459,6 +463,7 @@ describe('start', () => {
           expect.objectContaining({ kind: 'stop' }),
           expect.objectContaining({ kind: 'settled' }),
           expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
+          ...recorded.map((line) => expect.objectContaining(line)),
           expect.objectContaining({ kind: 'launch' }),
           expect.objectContaining({ kind: 'session', name: 'toy-T-002-3' }),
           expect.objectContaining({ kind: 'status' }),
@@ -466,6 +471,7 @@ describe('start', () => {
           expect.objectContaining({ kind: 'stop' }),
           expect.objectContaining({ kind: 'settled' }),
           expect.objectContaining({ kind: 'run' }),
+          expect.objectContaining({ kind: 'cuts', item: 'T-002' }),
           expect.objectContaining({ kind: 'state' }),
         ]);
       },
@@ -567,6 +573,7 @@ describe('start', () => {
       'stop',
       'settled',
       'run',
+      'cuts',
       'state',
     ]);
   });
@@ -601,6 +608,7 @@ describe('start', () => {
       'stop',
       'settled',
       'run',
+      'cuts',
       'state',
     ]);
   });
```

**4. GREEN** — run the same files: all pass.

```diff
diff --git a/src/start.ts b/src/start.ts
index 11a5d98..81db906 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -31,6 +31,7 @@ import {
   resumeCrashed,
   resumesOf,
 } from './crash.ts';
+import { recordCuts } from './cuts.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
 import { type Offer, offerOf, recordOffer } from './estimate.ts';
@@ -600,6 +601,11 @@ const freshScope = ({ home, project }: Start): Scope => {
   return { events, path, items, autoAccept: autoAcceptOf(project) };
 };
 
+const recordScope = (home: string, scope: Scope): void => {
+  recordBacklog(home, scope);
+  recordCuts(home, scope);
+};
+
 const refuseStopped = ({ events, path }: Scope, item: string): void => {
   const last = standingEvent(events, path, item);
   if (last !== undefined && 'reason' in last)
@@ -742,7 +748,7 @@ const buildFrom = async (
     await build(run, item, stateDir);
     built = [...built, item];
     scope = freshScope(run);
-    recordBacklog(run.home, scope);
+    recordScope(run.home, scope);
     const election = readElection(stateDir);
     endTurn(run, scope, { item, stateDir, election });
     item = itemToBuild(run, scope, election?.prompt);
@@ -784,7 +790,7 @@ export const start = async (asked: Start): Promise<void> => {
   await mergeDecided(run);
   await cleanUp(run);
   const scope = freshScope(run);
-  recordBacklog(home, scope);
+  recordScope(home, scope);
   // The item that ended above is the one asked for: it is not built a second time.
   const wanted = ended?.item === item ? undefined : item;
   const named = namedItem(run, wanted ?? itemToRebuild(home, path));
```

**5. REFACTOR** — none.

### Gate

```
npm run typecheck && npx biome check src/cuts.ts src/journal.ts src/start.ts test/cuts.test.ts test/changed-hook-copy.test.ts test/cleanup-cap.test.ts test/cleanup.test.ts test/cli.test.ts test/estimate.test.ts test/hand-off.test.ts test/loop.test.ts test/retry.test.ts test/split.test.ts test/start.test.ts && npx vitest run test/cuts.test.ts test/changed-hook-copy.test.ts test/cleanup-cap.test.ts test/cleanup.test.ts test/cli.test.ts test/estimate.test.ts test/hand-off.test.ts test/loop.test.ts test/retry.test.ts test/split.test.ts test/start.test.ts
```

### Commit

`feat: record the cuts of each item that is done`

## Part 5 — Compare the cuts with `craftory cuts`

### Context

- `src/cuts-view.ts`, new: `cutsView`, on the model of src/status-view.ts: a list of lines, that src/cli.ts prints.
- `src/age.ts`: the text of `ageOf` (line 4) goes in `lengthText`, exported. `ageOf` calls it: test/age.test.ts holds both.
- `src/estimate.ts`: `medianOf` (line 30) is exported.
- `src/cli.ts`: `CUTS` beside `STATUS` (98), one line in `USAGE` (101), `showCuts` beside `showStatus` (334), one test of the words in `craftory` (503).
- `test/cuts-view.test.ts`, new.
- `test/cli.test.ts`: a block `cuts` before the block `preflight` (2617), a row in the table of the usage (2987), and the pattern of the usage (2996).

```ts
export const cutsView = (home: string, path: string): readonly string[];
export const lengthText = (elapsedMs: number): string;
export const medianOf = (values: readonly number[]): number | undefined;
```

- **The command `craftory cuts` is public.** Its surfaces are `USAGE` and the test that compares it. There is no README, and the PRD is out of this part. The functions are internal.
- From Part 4: the journal lines `cuts` and the types `ItemCuts` and `RunCuts` of src/cuts.ts. From Part 1: `isCompacted`, `outcomesIn`, and `recordedText`, `COMPACT_ONCE`, `NEVER_COMPACT` of test/recorded.ts.
- The whole text of the view is in the first test. Keep each word.

| Case | Printed |
|---|---|
| no finished item | `no finished item to compare` |
| the name of a group | the mode, then `, window <tokens>` when a session had one; two values: `compact and split`, `split, window 200000 and none` |
| no mode on the launch | the group `no mode` |
| tokens not known | `tokens not known, a session has no transcript`; the item is out of the median |
| no record kept | `boundaries: not recorded`; nothing in `continue`, where craft writes no boundary |
| `compact`, a record kept, no boundary that compacted | `not compacted: no boundary compacted this run`, then each outcome |
| no size | the last line of the text |

- A size with one group is shown too. Nothing sums or compares two sizes.
- An outcome goes through `printable`: a session can write in the record, and a raw character could drive the terminal.
- `craftory cuts T-001` is the usage, exit 1. A directory that is not registered is refused by `projectAt`, as for `status`.
- The command writes nothing. It calls neither `claude`, `gh` nor `git`.
- Rulings: R-375, R-378, R-379, R-381, R-382, R-295, R-300.

### TDD steps

**1. RED** — the view. Run test/cuts-view.test.ts: the file fails to load, `Cannot find module '../src/cuts-view.ts'`.

```diff
diff --git a/test/cuts-view.test.ts b/test/cuts-view.test.ts
new file mode 100644
index 0000000..f914063
--- /dev/null
+++ b/test/cuts-view.test.ts
@@ -0,0 +1,285 @@
+import { mkdtempSync, rmSync } from 'node:fs';
+import { tmpdir } from 'node:os';
+import { join } from 'node:path';
+import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import type { ItemCuts, RunCuts } from '../src/cuts.ts';
+import { cutsView } from '../src/cuts-view.ts';
+import { journalPath } from '../src/home.ts';
+import { appendEvent } from '../src/journal.ts';
+import { outcomesIn } from '../src/run-record.ts';
+import { COMPACT_ONCE, NEVER_COMPACT, recordedText } from './recorded.ts';
+
+const TOY = '/work/toy';
+const MINUTE_MS = 60_000;
+const COMPACTED_ONCE = outcomesIn(recordedText(COMPACT_ONCE));
+const NOT_COMPACTED = outcomesIn(recordedText(NEVER_COMPACT));
+const CONTINUE: RunCuts = { mode: 'continue', windows: [null] };
+const cutsOf = (item: string, more: Partial<ItemCuts> = {}): ItemCuts => ({
+  item,
+  size: 'S',
+  runs: [CONTINUE],
+  sessions: 1,
+  tokens: 100,
+  subAgents: 30,
+  workMs: 6 * MINUTE_MS,
+  waitMs: 0,
+  ...more,
+});
+
+describe('cutsView', () => {
+  let home: string;
+
+  const record = (path: string, ...items: readonly ItemCuts[]): void => {
+    for (const cuts of items)
+      appendEvent(journalPath(home), { kind: 'cuts', path, ...cuts });
+  };
+  const groupsIn = (lines: readonly string[]): readonly string[] =>
+    lines
+      .filter((line) => /^ {2}\S/.test(line))
+      .map((line) => line.trim().replace(/: .*/, ''));
+
+  beforeEach(() => {
+    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
+  });
+
+  afterEach(() => {
+    rmSync(home, { recursive: true, force: true });
+  });
+
+  it('Given items of two sizes in several modes, When the cuts are viewed, Then each size stands apart, with a group for each mode and window', () => {
+    // Arrange
+    const sut = cutsView;
+    const compact = { mode: 'compact' } as const;
+    record(
+      TOY,
+      cutsOf('T-011', {
+        size: 'M',
+        runs: [{ mode: 'split', windows: [null, null, null] }],
+        sessions: 3,
+        tokens: undefined,
+        subAgents: undefined,
+        workMs: 56 * MINUTE_MS,
+        waitMs: 49 * MINUTE_MS,
+      }),
+      cutsOf('T-012', { size: undefined }),
+      cutsOf('T-005', { tokens: 8_246_744, subAgents: 1_500_000 }),
+      cutsOf('T-008', {
+        runs: [{ ...compact, windows: [null], boundaries: COMPACTED_ONCE }],
+        tokens: 6_927_507,
+        subAgents: 900_000,
+        workMs: 56 * MINUTE_MS,
+        waitMs: 49 * MINUTE_MS,
+      }),
+      cutsOf('T-010', {
+        runs: [{ ...compact, windows: [140_000], boundaries: NOT_COMPACTED }],
+        tokens: 5_457_312,
+        subAgents: 700_000,
+        workMs: 7 * MINUTE_MS,
+      }),
+      cutsOf('T-013', { size: undefined }),
+    );
+    // A line that names an item, but holds no cuts.
+    appendEvent(journalPath(home), { kind: 'done', path: TOY, item: 'T-005' });
+
+    // Act
+    const result = sut(home, TOY);
+
+    // Assert
+    expect(result).toEqual([
+      'size S',
+      '  continue: median 8246744 tokens, items with known tokens: 1',
+      '    T-005: 8246744 tokens, main thread 6746744, sub-agents 1500000',
+      '      sessions: 1, work time: 6 min, waiting for the owner in it: less than 1 min',
+      '  compact: median 6927507 tokens, items with known tokens: 1',
+      '    T-008: 6927507 tokens, main thread 6027507, sub-agents 900000',
+      '      sessions: 1, work time: 56 min, waiting for the owner in it: 49 min',
+      '      before implementation: compacted 129256->31175',
+      '      before documentation: not compacted: context 100089 below 120000',
+      '  compact, window 140000: median 5457312 tokens, items with known tokens: 1',
+      '    T-010: 5457312 tokens, main thread 4757312, sub-agents 700000',
+      '      sessions: 1, work time: 7 min, waiting for the owner in it: less than 1 min',
+      '      not compacted: no boundary compacted this run',
+      '      before implementation: not compacted: context 86665 below 120000',
+      '      before documentation: not compacted: context 96553 below 120000',
+      'size M',
+      '  split: no median, items with known tokens: 0',
+      '    T-011: tokens not known, a session has no transcript',
+      '      sessions: 3, work time: 56 min, waiting for the owner in it: 49 min',
+      '      boundaries: not recorded',
+      'not compared, their size in the backlog is not S, M or L: T-012, T-013',
+    ]);
+  });
+
+  it('Given no finished item but one of another project, When the cuts are viewed, Then the text says that there is none', () => {
+    // Arrange
+    const sut = cutsView;
+    record('/work/other', cutsOf('T-001'));
+
+    // Act
+    const result = sut(home, TOY);
+
+    // Assert
+    expect(result).toEqual(['no finished item to compare']);
+  });
+
+  it('Given items of one group, one with tokens not known, When the cuts are viewed, Then the median is that of the others', () => {
+    // Arrange
+    const sut = cutsView;
+    record(
+      TOY,
+      cutsOf('T-001', { tokens: 100 }),
+      cutsOf('T-002', { tokens: undefined, subAgents: undefined }),
+      cutsOf('T-003', { tokens: 900 }),
+      cutsOf('T-004', { tokens: 200 }),
+    );
+
+    // Act
+    const result = sut(home, TOY);
+
+    // Assert
+    expect(result).toContain(
+      '  continue: median 200 tokens, items with known tokens: 3',
+    );
+  });
+
+  it('Given an item recorded twice, with another size since, When the cuts are viewed, Then only its last line counts', () => {
+    // Arrange
+    const sut = cutsView;
+    record(
+      TOY,
+      cutsOf('T-001', { tokens: 100 }),
+      cutsOf('T-002', { size: 'M' }),
+      cutsOf('T-001', { size: 'L', tokens: 700 }),
+    );
+
+    // Act
+    const result = sut(home, TOY);
+
+    // Assert
+    expect(result.filter((line) => line.startsWith('size'))).toEqual([
+      'size M',
+      'size L',
+    ]);
+    expect(result).toContain(
+      '    T-001: 700 tokens, main thread 670, sub-agents 30',
+    );
+  });
+
+  it.each([
+    {
+      given: 'a run launched with no mode',
+      runs: [{ windows: [null] }],
+      expected: 'no mode',
+    },
+    {
+      given: 'two runs in two modes',
+      runs: [
+        { mode: 'split' as const, windows: [null] },
+        { mode: 'compact' as const, windows: [null] },
+      ],
+      expected: 'compact and split',
+    },
+    {
+      given: 'a window that was removed before a join',
+      runs: [{ mode: 'split' as const, windows: [200_000, null, 200_000] }],
+      expected: 'split, window 200000 and none',
+    },
+  ])(
+    'Given an item with $given, When the cuts are viewed, Then its group is $expected, apart from the others',
+    ({ runs, expected }) => {
+      // Arrange
+      const sut = cutsView;
+      record(TOY, cutsOf('T-001', { runs }), cutsOf('T-002'));
+
+      // Act
+      const result = sut(home, TOY);
+
+      // Assert
+      expect(groupsIn(result)).toEqual([expected, 'continue']);
+    },
+  );
+
+  it('Given two items whose runs had the same two modes in another order, When the cuts are viewed, Then they are in one group', () => {
+    // Arrange
+    const sut = cutsView;
+    const split: RunCuts = { mode: 'split', windows: [null] };
+    record(
+      TOY,
+      cutsOf('T-001', { runs: [split, CONTINUE] }),
+      cutsOf('T-002', { runs: [CONTINUE, split] }),
+    );
+
+    // Act
+    const result = sut(home, TOY);
+
+    // Assert
+    expect(groupsIn(result)).toEqual(['continue and split']);
+  });
+
+  it.each([
+    { given: 'continue with no record', run: CONTINUE, expected: [] },
+    {
+      given: 'compact with no record',
+      run: { mode: 'compact' as const, windows: [null] },
+      expected: ['      boundaries: not recorded'],
+    },
+    {
+      given: 'no mode and no record',
+      run: { windows: [null] },
+      expected: ['      boundaries: not recorded'],
+    },
+    {
+      given: 'compact with a record that holds no boundary',
+      run: { mode: 'compact' as const, windows: [null], boundaries: [] },
+      expected: ['      not compacted: no boundary compacted this run'],
+    },
+    {
+      given: 'split with a record that holds a joined boundary',
+      run: {
+        mode: 'split' as const,
+        windows: [null],
+        boundaries: [{ phase: 'design', outcome: 'joined' }],
+      },
+      expected: ['      before design: joined'],
+    },
+    {
+      given: 'an outcome that holds a control character',
+      run: {
+        mode: 'split' as const,
+        windows: [null],
+        boundaries: [{ phase: 'design', outcome: 'joined\u001b[2J' }],
+      },
+      expected: ['      before design: joined [2J'],
+    },
+  ])(
+    'Given a run in $given, When the cuts are viewed, Then what is said of its boundaries is $expected',
+    ({ run, expected }) => {
+      // Arrange
+      const sut = cutsView;
+      record(TOY, cutsOf('T-001', { runs: [run] }));
+
+      // Act
+      const result = sut(home, TOY);
+
+      // Assert
+      expect(result.slice(4)).toEqual(expected);
+    },
+  );
+
+  it.each(['tokens', 'subAgents'])(
+    'Given a line that holds no %s, When the cuts are viewed, Then its tokens are said to be not known',
+    (figure) => {
+      // Arrange
+      const sut = cutsView;
+      record(TOY, cutsOf('T-001', { [figure]: undefined }));
+
+      // Act
+      const result = sut(home, TOY);
+
+      // Assert
+      expect(result).toContain(
+        '    T-001: tokens not known, a session has no transcript',
+      );
+    },
+  );
+});
```

**2. GREEN** — run test/cuts-view.test.ts, test/age.test.ts, test/status-view.test.ts and test/estimate.test.ts: 177 pass.

```diff
diff --git a/src/age.ts b/src/age.ts
index f46d841..1615b06 100644
--- a/src/age.ts
+++ b/src/age.ts
@@ -1,11 +1,13 @@
 const MS_PER_MINUTE = 60_000;
 const MINUTES_PER_HOUR = 60;
 
-export const ageOf = (since: string): string => {
-  const elapsed = Date.now() - Date.parse(since);
-  const minutes = Math.floor(elapsed / MS_PER_MINUTE);
+export const lengthText = (elapsedMs: number): string => {
+  const minutes = Math.floor(elapsedMs / MS_PER_MINUTE);
   if (minutes < 1) return 'less than 1 min';
   if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
   const hours = Math.floor(minutes / MINUTES_PER_HOUR);
   return `${hours} h ${minutes % MINUTES_PER_HOUR} min`;
 };
+
+export const ageOf = (since: string): string =>
+  lengthText(Date.now() - Date.parse(since));
diff --git a/src/cuts-view.ts b/src/cuts-view.ts
new file mode 100644
index 0000000..8d1728b
--- /dev/null
+++ b/src/cuts-view.ts
@@ -0,0 +1,105 @@
+import { lengthText } from './age.ts';
+import { SIZES } from './backlog.ts';
+import type { ItemCuts, RunCuts } from './cuts.ts';
+import { medianOf } from './estimate.ts';
+import { linesOf } from './hand-off.ts';
+import { printable } from './printable.ts';
+import { isCompacted } from './run-record.ts';
+
+type Lines = readonly string[];
+
+const NO_ITEM = 'no finished item to compare';
+const NO_MODE = 'no mode';
+const NO_WINDOW = 'none';
+const VALUE_SEPARATOR = ' and ';
+const ID_SEPARATOR = ', ';
+
+// An item that was built and done again has a line for each time: the last one counts all its launches.
+const lastCutsIn = (home: string, path: string): readonly ItemCuts[] => {
+  const lines = linesOf(home, path).filter((line) => line.kind === 'cuts');
+  return lines.filter(
+    (line) => lines.findLast(({ item }) => item === line.item) === line,
+  );
+};
+
+// In one order: the same values name the same group.
+const distinct = (values: readonly string[]): string =>
+  [...new Set(values)].toSorted().join(VALUE_SEPARATOR);
+
+const groupOf = ({ runs }: ItemCuts): string => {
+  const modes = distinct(runs.map(({ mode }) => mode ?? NO_MODE));
+  const windows = distinct(
+    runs.flatMap((run) =>
+      run.windows.map((tokens) => `${tokens ?? NO_WINDOW}`),
+    ),
+  );
+  return windows === NO_WINDOW ? modes : `${modes}, window ${windows}`;
+};
+
+const spendText = ({ tokens, subAgents }: ItemCuts): string =>
+  tokens === undefined || subAgents === undefined
+    ? 'tokens not known, a session has no transcript'
+    : `${tokens} tokens, main thread ${tokens - subAgents}, sub-agents ${subAgents}`;
+
+// In continue, craft writes no boundary: there is nothing to miss.
+const boundaryLines = ({ mode, boundaries }: RunCuts): Lines => {
+  if (boundaries === undefined)
+    return mode === 'continue' ? [] : ['      boundaries: not recorded'];
+  const hasNotCompacted = mode === 'compact' && !boundaries.some(isCompacted);
+  return [
+    ...(hasNotCompacted
+      ? ['      not compacted: no boundary compacted this run']
+      : []),
+    ...boundaries.map(
+      ({ phase, outcome }) => `      before ${phase}: ${printable(outcome)}`,
+    ),
+  ];
+};
+
+const itemLines = (cuts: ItemCuts): Lines => {
+  const { item, sessions, workMs, waitMs, runs } = cuts;
+  return [
+    `    ${item}: ${spendText(cuts)}`,
+    `      sessions: ${sessions}, work time: ${lengthText(workMs)}, waiting for the owner in it: ${lengthText(waitMs)}`,
+    ...runs.flatMap(boundaryLines),
+  ];
+};
+
+const groupLines = (name: string, items: readonly ItemCuts[]): Lines => {
+  const known = items.flatMap(({ tokens }) => tokens ?? []);
+  const median = medianOf(known);
+  const figure = median === undefined ? 'no median' : `median ${median} tokens`;
+  return [
+    `  ${name}: ${figure}, items with known tokens: ${known.length}`,
+    ...items.flatMap(itemLines),
+  ];
+};
+
+const sizeLines = (size: string, items: readonly ItemCuts[]): Lines => {
+  if (items.length === 0) return [];
+  const groups = [...Map.groupBy(items, groupOf)];
+  return [
+    `size ${size}`,
+    ...groups.flatMap(([name, alike]) => groupLines(name, alike)),
+  ];
+};
+
+const unsizedLines = (items: readonly ItemCuts[]): Lines => {
+  if (items.length === 0) return [];
+  const ids = items.map(({ item }) => item).join(ID_SEPARATOR);
+  return [`not compared, their size in the backlog is not S, M or L: ${ids}`];
+};
+
+export const cutsView = (home: string, path: string): Lines => {
+  const cuts = lastCutsIn(home, path);
+  if (cuts.length === 0) return [NO_ITEM];
+  return [
+    ...SIZES.flatMap((size) =>
+      sizeLines(
+        size,
+        cuts.filter((item) => item.size === size),
+      ),
+    ),
+    ...unsizedLines(cuts.filter(({ size }) => size === undefined)),
+  ];
+};
diff --git a/src/estimate.ts b/src/estimate.ts
index ba191ab..d8cbe5e 100644
--- a/src/estimate.ts
+++ b/src/estimate.ts
@@ -27,7 +27,7 @@ type Figure = { readonly tokens?: number; readonly source: string };
 
 const DECIDING: readonly string[] = ['estimate', 'accept', 'launch'];
 
-const medianOf = (values: readonly number[]): number | undefined => {
+export const medianOf = (values: readonly number[]): number | undefined => {
   const sorted = values.toSorted((one, other) => one - other);
   const upper = sorted[Math.floor(sorted.length / 2)];
   const lower = sorted[Math.ceil(sorted.length / 2) - 1];
```

**3. RED** — the command. Run test/cli.test.ts: 28 fail out of 217.

| Tests | Why they fail |
|---|---|
| the 25 of "Given the arguments …, Then it throws its usage" | the usage has no `craftory cuts` |
| the 3 of the block `cuts` | `cuts` is no command: each throws the usage |

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 44fc6dd..4b02f46 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -2614,6 +2614,67 @@ describe('craftory', () => {
     });
   });
 
+  describe('cuts', () => {
+    it('Given a finished item and one of another project, When the cuts are asked, Then those of the project are printed line by line and nothing is journaled', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      const cuts = {
+        kind: 'cuts',
+        size: 'S',
+        runs: [{ mode: 'continue', windows: [null] }],
+        sessions: 1,
+        tokens: 100,
+        subAgents: 30,
+        workMs: 360_000,
+        waitMs: 0,
+      } as const;
+      const journal = join(home, 'journal');
+      appendEvent(journal, { ...cuts, path: checkout, item: 'T-001' });
+      appendEvent(journal, { ...cuts, path: '/work/other', item: 'T-002' });
+      const before = readFileSync(journal, 'utf8');
+      print.mockClear();
+
+      // Act
+      await sut('cuts');
+
+      // Assert
+      expect(print.mock.calls).toEqual([
+        ['size S'],
+        ['  continue: median 100 tokens, items with known tokens: 1'],
+        ['    T-001: 100 tokens, main thread 70, sub-agents 30'],
+        [
+          '      sessions: 1, work time: 6 min, waiting for the owner in it: less than 1 min',
+        ],
+      ]);
+      expect(readFileSync(journal, 'utf8')).toBe(before);
+    });
+
+    it('Given a project with no journal yet, When the cuts are asked, Then there is no item to compare and no journal is made', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      print.mockClear();
+
+      // Act
+      await sut('cuts');
+
+      // Assert
+      expect(print.mock.calls).toEqual([['no finished item to compare']]);
+      expect(readdirSync(home)).not.toContain('journal');
+    });
+
+    it('Given a directory that is not registered, When the cuts are asked, Then it throws', async () => {
+      // Arrange
+      const sut = invoke;
+
+      // Act / Assert
+      await expect(sut('cuts')).rejects.toThrow(
+        `no project is registered at ${checkout}`,
+      );
+    });
+  });
+
   describe('preflight', () => {
     const answers = (): Answers => {
       const craft = join(root, 'craft');
@@ -2985,6 +3046,7 @@ describe('craftory', () => {
     [['backlog', 'lint', 'extra']],
     [['preflight', 'extra']],
     [['status', 'T-001']],
+    [['cuts', 'T-001']],
   ])(
     'Given the arguments %j, When craftory runs, Then it throws its usage',
     async (args) => {
@@ -2993,7 +3055,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {31}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {24}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {31}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {24}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status\n {7}craftory cuts$/,
       );
     },
   );
```

**4. GREEN** — run it: 217 pass.

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 98cbffb..84a9378 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -43,6 +43,7 @@ import {
   cutModesFrom,
   isCutModeEntry,
 } from './cut-mode.ts';
+import { cutsView } from './cuts-view.ts';
 import {
   fetchDefaultBranch,
   LOOK_BRANCH,
@@ -96,6 +97,7 @@ const HOME_DIRECTORY = '.craftory';
 const BACKLOG_LINT = 'backlog lint';
 const PREFLIGHT = 'preflight';
 const STATUS = 'status';
+const CUTS = 'cuts';
 const WORD_SEPARATOR = ' ';
 const LINE_END = '\n';
 const USAGE = [
@@ -120,6 +122,7 @@ const USAGE = [
   '       craftory backlog lint',
   '       craftory preflight',
   '       craftory status',
+  '       craftory cuts',
 ].join(LINE_END);
 const PROJECT_OPTIONS = {
   name: { type: 'string' },
@@ -337,6 +340,10 @@ const showStatus = (invocation: Invocation, project: Project): void => {
   for (const line of statusView({ claude, home, project })) console.log(line);
 };
 
+const showCuts = (home: string, { path }: Project): void => {
+  for (const line of cutsView(home, path)) console.log(line);
+};
+
 const homeOf = ({ userHome }: Invocation): string =>
   join(userHome, HOME_DIRECTORY);
 
@@ -518,5 +525,7 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
     return runPreflight(invocation, home, projectAt(home, directory));
   if (words.join(WORD_SEPARATOR) === STATUS)
     return showStatus(invocation, projectAt(home, directory));
+  if (words.join(WORD_SEPARATOR) === CUTS)
+    return showCuts(home, projectAt(home, directory));
   throw new Error(USAGE);
 };
```

**5. REFACTOR** — none.

### Gate

```
npm run typecheck && npx biome check src/cuts-view.ts src/age.ts src/estimate.ts src/cli.ts test/cuts-view.test.ts test/cli.test.ts && npx vitest run test/cuts-view.test.ts test/age.test.ts test/status-view.test.ts test/estimate.test.ts test/cli.test.ts
```

### Commit

`feat: compare the cut modes on finished items with craftory cuts`
