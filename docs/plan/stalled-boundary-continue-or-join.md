# Plan — stalled-boundary-continue-or-join

> Source: design doc `docs/design/stalled-boundary-continue-or-join.md` · Rulings `R-349 to R-360`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR.

```
 Part 1  a pending boundary tells its run, phase and mode, or nothing once craftory went on there    R4, R7
 Part 2  start resumes or joins a run that stalls, after 5 minutes; a kill never loses it            R1, R2, R3, R4, R6, R7
 Part 3  the delay is the one of the project record, 5 minutes with none                             R5 (read)
 Part 4  craftory policy stall-delay=<minutes> sets it                                               R5 (order)
```

The order is on purpose: no command offers the setting before start obeys it. Parts 1 and 2 share one line of thought but
hold 11 files together, over the ceiling of 6. Parts 3 and 4 hold 10.

Two files come back in a later part. src/journal.ts: the lines `stop` and `resume` in Part 1, the line `policy` in Part 4.
src/start.ts: the behaviour in Part 2, one argument in Part 3.

All four were built in this order in a throwaway copy, from the diffs below. Each red was seen there. The type check and
the lint passed after each part, and the whole suite passed at the end: 2,791 tests. The mutation tests were not run.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them. Take them out of this file with a script.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does. Between a RED and its GREEN, the type check may fail.
- test/stall.test.ts takes 1 to 3 minutes, test/cli.test.ts as long: give the command a timeout of 10 minutes.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no suppression comment, no swallowed error. A command returns nothing, a query answers.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- `src` stays flat, one file per concept.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Never run the full `npm test` nor the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine, and so is the path of a recorded file.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the PRD, the lessons or the other docs: they come later.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The one
public change is the entry `stall-delay=<minutes>` of `init` and `policy`, in Part 4. Its surfaces are `USAGE` in
src/cli.ts and the message of an unknown entry in src/approvals.ts, both changed there.

Words: a run is **at a boundary** when the last line of its run record is `<run-id> <phase> BOUNDARY(<next>): <mode>`. It
**stalls** when its turn ended there, with no status, the stall delay ago. A boundary is **passed** when craftory went on
with the run there once.

```
 compact   stop{stall} resume{stall, boundary: implementation} … status done stop settled        one session
 split     status{yielded, reverse-text, implementation} stop    launch{joins} session … done    two sessions, one run
```

Where the build differs from the design:

- **The resume line.** `resumeSession` spreads the cause and the phase of its last parameter on the line, in place of a test for "no phase".
- **The clock of the tests.** `lookAfter(ms)` moves the clock, then lets one look come. No test runs 60 looks.
- **The second end of turn.** The stub writes a turn end of its own when it answers a resume or a join. The test removes the status it leaves, and records `SessionEnd` and `SessionStart` from their recorded lines, then a turn end.
- **The kills.** Before and after each line, as the design says: 4 for `compact` and 8 for `split`, all in one table.

Where each clause of the evidence is proven:

| Clause | Test, in test/stall.test.ts unless said |
|---|---|
| Nothing before the delay | Part 2, "When the stall delay is not over", one ms under it, each mode; Part 3 at one minute |
| `compact`: the same session, once | Part 2, "the same session is resumed once", "ends its turn there again" |
| `split`: one joining session | Part 2, "one session joins the run", "ends its turn there again" |
| Crossed in time does neither | Part 2, "that was crossed", "crossed while the CLI is checked"; Part 1 on the recorded lines |
| Killed at each step | Part 2, "killed $when line $line" |
| An order meanwhile | Part 2, "another start comes", "the run is cut", the two on a pause |
| The setting | Part 3, test/stall-delay.test.ts; Part 4, test/cli.test.ts |

## Part 1 — Tell the boundary where a run waits

### Context

- `src/boundary.ts`: `awaitedBoundary` replaces `isAtBoundary`. Internal. The type `Boundary` is internal too.
- `src/journal.ts`: `'stall'` in `StopCause` (line 13) and `ResumeCause` (line 16), `boundary?` on the kind `resume`. Part 2 writes them.
- `src/asks.ts`: `isDue` reads `awaitedBoundary`. `endedTurn` is exported, `hasHeld` is new and exported: both internal, and Part 2 calls them.
- `test/boundary.test.ts`: the name and the values, one table on the recorded files, one new describe block.
- `test/asks.test.ts`: the mock of src/boundary.ts takes the new name. Its cases stay.

```ts
export type Boundary = { readonly runId: string; readonly phase: string; readonly mode: string };
export const awaitedBoundary = (home: string, run: Pick<Run, 'path' | 'fullId' | 'at' | 'joins'>): Boundary | undefined;
export const endedTurn = (events: readonly RecordedEvent[]): readonly Ask[];                    // none or one
export const hasHeld = (listed: ListedSession, ended: Ask, delayMs: number): boolean;           // idle, and that long ago
```

- src/asks.ts is the only caller of `isAtBoundary`, and test/asks.test.ts the only mock.
- `run.joins` is the run id of a session that joined a run. `runRecord` (src/run-record.ts) then uses it, and reads no transcript.
- `linesOf(home, path)` of src/hand-off.ts gives the lines of the project, and none when there is no journal.
- A boundary is passed when a `resume` line of this session has its phase, or when this session has `joins` and the last yielded `status` line of the project has its phase. Only the last yield counts: a run built again with `retry --fresh` can have the id of the old one.
- Until Part 2, nothing writes a `boundary` on a line. A joined session that ends its turn at the boundary it joined at is asked from this part on.
- The recorded lines are read from docs/probes/F-041/ledger.txt, docs/probes/PB10/ledger.txt, docs/probes/PB8/ledger-1.txt and ledger-2.txt. Never type one.
- Equivalent mutants: `phase === undefined` and `mode === undefined` in `pendingBoundary`. The three groups match together, and the type check asks for the tests.

### TDD steps

**1. RED** — the three groups. Run test/boundary.test.ts and test/asks.test.ts: 35 fail.

| Tests | Why they fail |
|---|---|
| All 23 of test/boundary.test.ts | src/boundary.ts exports no `awaitedBoundary`: `sut is not a function` |
| 12 of `a turn that ended`, in test/asks.test.ts | src/asks.ts still imports `isAtBoundary`, which the mock no longer gives |

```diff
diff --git a/test/asks.test.ts b/test/asks.test.ts
index 12a5d36..1979d2b 100644
--- a/test/asks.test.ts
+++ b/test/asks.test.ts
@@ -10,12 +10,12 @@ import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { pendingAsks, recordAsks } from '../src/asks.ts';
-import { isAtBoundary } from '../src/boundary.ts';
+import { awaitedBoundary } from '../src/boundary.ts';
 import { appendEvent, readJournalSoFar } from '../src/journal.ts';
 import type { RecordedEvent } from '../src/recorder.ts';
 import type { ListedSession } from '../src/session-host.ts';
 
-vi.mock(import('../src/boundary.ts'), () => ({ isAtBoundary: vi.fn() }));
+vi.mock(import('../src/boundary.ts'), () => ({ awaitedBoundary: vi.fn() }));
 
 const OTHER_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
 const SUBAGENT = 'a7e00773686aa29f4';
@@ -108,7 +108,7 @@ describe('asks', () => {
     home = join(root, 'home');
     mkdirSync(home);
     vi.useFakeTimers({ toFake: ['Date'] });
-    vi.mocked(isAtBoundary).mockReset().mockReturnValue(false);
+    vi.mocked(awaitedBoundary).mockReset();
   });
 
   afterEach(() => {
@@ -380,7 +380,11 @@ describe('asks', () => {
     it('Given a turn that ended at a boundary, When the boundary is crossed later, Then the ask is raised then, and not before', () => {
       // Arrange
       const sut = recordAsks;
-      vi.mocked(isAtBoundary).mockReturnValueOnce(true);
+      vi.mocked(awaitedBoundary).mockReturnValueOnce({
+        runId: 'capitalize-text',
+        phase: 'documentation',
+        mode: 'compact',
+      });
 
       // Act
       lookSince(sut, ENDED);
@@ -390,7 +394,7 @@ describe('asks', () => {
       // Assert
       expect(atBoundary).toEqual([]);
       expect(pending()).toEqual(PROSE);
-      expect(isAtBoundary).toHaveBeenCalledWith(home, RUN);
+      expect(awaitedBoundary).toHaveBeenCalledWith(home, RUN);
     });
 
     it('Given a turn that ended, When it is looked at before 60 s and after its ask, Then its boundary is read once', () => {
@@ -402,7 +406,7 @@ describe('asks', () => {
         lookSince(sut, ENDED, { after });
 
       // Assert
-      expect(isAtBoundary).toHaveBeenCalledOnce();
+      expect(awaitedBoundary).toHaveBeenCalledOnce();
       expect(journal()).toHaveLength(1);
     });
 
diff --git a/test/boundary.test.ts b/test/boundary.test.ts
index 36f7435..70ee5c1 100644
--- a/test/boundary.test.ts
+++ b/test/boundary.test.ts
@@ -19,7 +19,7 @@ import {
   it,
   onTestFinished,
 } from 'vitest';
-import { isAtBoundary } from '../src/boundary.ts';
+import { awaitedBoundary } from '../src/boundary.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { commitFile, git } from './git.ts';
 import { writeTranscript } from './session.ts';
@@ -28,14 +28,8 @@ const FULL_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
 const RECORDED_ID = 'capitalize-text';
 // The run key that the recorded transcript holds.
 const RUN_ID = 'reverse-text';
-const STEPS = join(
-  import.meta.dirname,
-  '..',
-  'docs',
-  'probes',
-  'PB12',
-  'steps.jsonl',
-);
+const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');
+const STEPS = join(PROBES, 'PB12', 'steps.jsonl');
 const LEFT_BY_RUN = 10;
 // The recorded run record of craft, under the id that the transcript names.
 const RECORD: readonly string[] = JSON.parse(
@@ -50,7 +44,11 @@ const upTo = (text: string): readonly string[] => {
   return RECORD.slice(0, line + 1);
 };
 const AT_BOUNDARY = upTo(' BOUNDARY(documentation): compact');
+const PENDING = { runId: RUN_ID, phase: 'documentation', mode: 'compact' };
 const NO_ACCESS = 0o000;
+// A recorded run record of craft, as it was once this line was written.
+const recordedUpTo = (file: string, line: number): readonly string[] =>
+  readFileSync(join(PROBES, file), 'utf8').split('\n').slice(0, line);
 
 // A read of a pipe with no writer never ends: this one makes it end, on a pending boundary.
 const makePipe = (record: string, pending: string): void => {
@@ -67,7 +65,7 @@ const makePipe = (record: string, pending: string): void => {
   });
 };
 
-describe('isAtBoundary', () => {
+describe('awaitedBoundary', () => {
   let root: string;
   let home: string;
   let path: string;
@@ -80,10 +78,10 @@ describe('isAtBoundary', () => {
       JSON.stringify({ session_id: FULL_ID, transcript_path: transcript }),
     );
 
-  const writeRecord = (lines: readonly string[]): void => {
+  const writeRecord = (lines: readonly string[], runId = RUN_ID): void => {
     const records = join(root, 'toy', '.git', 'craft-runs');
     mkdirSync(records);
-    writeFileSync(join(records, `${RUN_ID}.md`), `${lines.join('\n')}\n`);
+    writeFileSync(join(records, `${runId}.md`), `${lines.join('\n')}\n`);
   };
 
   beforeEach(() => {
@@ -102,23 +100,23 @@ describe('isAtBoundary', () => {
     {
       given: 'the boundary before a phase',
       lines: AT_BOUNDARY,
-      expected: true,
+      expected: PENDING,
     },
     {
       given: 'the same boundary, crossed',
       lines: upTo(' BOUNDARY-CROSSED(documentation): '),
-      expected: false,
+      expected: undefined,
     },
     {
       given: 'a later step of the run',
       lines: RECORD,
-      expected: false,
+      expected: undefined,
     },
   ])(
-    'Given a recorded run record that ends with $given, When its boundary is read, Then it is pending: $expected',
+    'Given a recorded run record that ends with $given, When its boundary is read, Then it is $expected',
     ({ lines, expected }) => {
       // Arrange
-      const sut = isAtBoundary;
+      const sut = awaitedBoundary;
       recordTranscript(writeTranscript(root));
       writeRecord(lines);
 
@@ -126,19 +124,72 @@ describe('isAtBoundary', () => {
       const result = sut(home, run());
 
       // Assert
-      expect(result).toBe(expected);
+      expect(result).toEqual(expected);
     },
   );
 
   it.each([
-    { line: 'BOUNDARY(design): split', expected: true },
-    { line: 'BOUNDARY(design): compact, says a note', expected: false },
-    { line: 'note: BOUNDARY(design): compact', expected: false },
+    {
+      file: 'F-041/ledger.txt',
+      line: 30,
+      runId: 'slugify-text',
+      expected: { phase: 'implementation', mode: 'compact' },
+    },
+    { file: 'F-041/ledger.txt', line: 31, runId: 'slugify-text' },
+    {
+      file: 'F-041/ledger.txt',
+      line: 36,
+      runId: 'slugify-text',
+      expected: { phase: 'documentation', mode: 'compact' },
+    },
+    { file: 'F-041/ledger.txt', line: 37, runId: 'slugify-text' },
+    {
+      file: 'PB10/ledger.txt',
+      line: 31,
+      runId: 'swap-case',
+      expected: { phase: 'implementation', mode: 'compact' },
+    },
+    { file: 'PB10/ledger.txt', line: 32, runId: 'swap-case' },
+    {
+      file: 'PB8/ledger-1.txt',
+      line: 28,
+      runId: 'swap-case-text',
+      expected: { phase: 'implementation', mode: 'split' },
+    },
+    { file: 'PB8/ledger-2.txt', line: 29, runId: 'swap-case-text' },
+    {
+      file: 'PB8/ledger-2.txt',
+      line: 36,
+      runId: 'swap-case-text',
+      expected: { phase: 'documentation', mode: 'split' },
+    },
+  ])(
+    'Given the recorded $file up to its line $line, When its boundary is read, Then its run, its phase and its mode are told, or nothing once it is crossed',
+    ({ file, line, runId, expected }) => {
+      // Arrange
+      const sut = awaitedBoundary;
+      writeRecord(recordedUpTo(file, line), runId);
+
+      // Act
+      const result = sut(home, { ...run(), joins: runId });
+
+      // Assert
+      expect(result).toEqual(expected && { runId, ...expected });
+    },
+  );
+
+  it.each([
+    {
+      line: 'BOUNDARY(design): split',
+      expected: { runId: RUN_ID, phase: 'design', mode: 'split' },
+    },
+    { line: 'BOUNDARY(design): compact, says a note', expected: undefined },
+    { line: 'note: BOUNDARY(design): compact', expected: undefined },
   ])(
-    'Given a run record built to end with "$line", When its boundary is read, Then it is pending: $expected',
+    'Given a run record built to end with "$line", When its boundary is read, Then it is $expected',
     ({ line, expected }) => {
       // Arrange
-      const sut = isAtBoundary;
+      const sut = awaitedBoundary;
       recordTranscript(writeTranscript(root));
       writeRecord([...AT_BOUNDARY, `${RUN_ID} design ${line}`]);
 
@@ -146,13 +197,13 @@ describe('isAtBoundary', () => {
       const result = sut(home, run());
 
       // Assert
-      expect(result).toBe(expected);
+      expect(result).toEqual(expected);
     },
   );
 
   it('Given a project that is a linked worktree, When its boundary is read, Then the record of the shared git directory is read', () => {
     // Arrange
-    const sut = isAtBoundary;
+    const sut = awaitedBoundary;
     recordTranscript(writeTranscript(root));
     writeRecord(AT_BOUNDARY);
     commitFile(path, 'README.md', 'toy\n');
@@ -162,7 +213,7 @@ describe('isAtBoundary', () => {
     const result = sut(home, { ...run(), path: join(root, 'linked') });
 
     // Assert
-    expect(result).toBe(true);
+    expect(result).toEqual(PENDING);
   });
 
   it.each([
@@ -187,7 +238,7 @@ describe('isAtBoundary', () => {
     'Given a run record built as $given, When its boundary is read, Then none is pending',
     ({ make }) => {
       // Arrange
-      const sut = isAtBoundary;
+      const sut = awaitedBoundary;
       recordTranscript(writeTranscript(root));
       const pending = join(root, 'pending.md');
       writeFileSync(pending, `${AT_BOUNDARY.join('\n')}\n`);
@@ -199,25 +250,25 @@ describe('isAtBoundary', () => {
       const result = sut(home, run());
 
       // Assert
-      expect(result).toBe(false);
+      expect(result).toBeUndefined();
     },
   );
 
   it('Given a run with no record any more, When its boundary is read, Then none is pending', () => {
     // Arrange
-    const sut = isAtBoundary;
+    const sut = awaitedBoundary;
     recordTranscript(writeTranscript(root));
 
     // Act
     const result = sut(home, run());
 
     // Assert
-    expect(result).toBe(false);
+    expect(result).toBeUndefined();
   });
 
   it('Given a session that opened no run, When its boundary is read, Then none is pending and git is not asked', () => {
     // Arrange
-    const sut = isAtBoundary;
+    const sut = awaitedBoundary;
     const transcript = join(root, 'transcript.jsonl');
     writeFileSync(transcript, '{}\n');
     recordTranscript(transcript);
@@ -226,6 +277,6 @@ describe('isAtBoundary', () => {
     const result = sut(home, { ...run(), path: root });
 
     // Assert
-    expect(result).toBe(false);
+    expect(result).toBeUndefined();
   });
 });
```

**2. GREEN** — the name, the groups, and `hasHeld` taken out of `isDue`. Run both files: 85 pass.

```diff
diff --git a/src/asks.ts b/src/asks.ts
index bfac025..96a2932 100644
--- a/src/asks.ts
+++ b/src/asks.ts
@@ -1,5 +1,5 @@
 import { isDeepStrictEqual } from 'node:util';
-import { isAtBoundary } from './boundary.ts';
+import { awaitedBoundary } from './boundary.ts';
 import type { Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
@@ -16,7 +16,7 @@ export type AskKind =
   'question' | 'permission' | 'sandbox' | 'dialog' | 'prose';
 export type Ask = { readonly ask: AskKind; readonly since: string };
 
-type AskedRun = Pick<Run, 'path' | 'fullId' | 'at'>;
+type AskedRun = Pick<Run, 'path' | 'fullId' | 'at' | 'joins'>;
 type NamedRun = Pick<Run, 'name' | 'shortId'>;
 
 const QUESTION_TOOL = 'AskUserQuestion';
@@ -86,7 +86,7 @@ const listedAsks = (
   return [known ?? { ask: kind, since: new Date().toISOString() }];
 };
 
-const endedTurn = (events: readonly RecordedEvent[]): readonly Ask[] => {
+export const endedTurn = (events: readonly RecordedEvent[]): readonly Ask[] => {
   const last = lastOfMainThread(events);
   if (last?.payload.hook_event_name !== 'Stop') return [];
   if (last.payload.background_tasks?.[0] !== undefined) return [];
@@ -108,17 +108,23 @@ export const pendingAsks = (home: string, fullId: string): readonly Ask[] => {
 const isIn = (asks: readonly Ask[], { since }: Ask): boolean =>
   asks.some((ask) => ask.since === since);
 
+// The session did nothing since its turn ended, and for that long.
+export const hasHeld = (
+  { status = IDLE }: ListedSession,
+  { since }: Ask,
+  delayMs: number,
+): boolean => status === IDLE && Date.now() - Date.parse(since) >= delayMs;
+
 // The boundary is read last: it takes a call to git and a read of the transcript.
 const isDue = (
   home: string,
   run: AskedRun,
-  { status = IDLE }: ListedSession,
-  { ask, since }: Ask,
+  listed: ListedSession,
+  ask: Ask,
 ): boolean => {
-  if (ask !== 'prose') return true;
-  if (status !== IDLE) return false;
-  if (Date.now() - Date.parse(since) < PROSE_DELAY_MS) return false;
-  return !isAtBoundary(home, run);
+  if (ask.ask !== 'prose') return true;
+  if (!hasHeld(listed, ask, PROSE_DELAY_MS)) return false;
+  return awaitedBoundary(home, run) === undefined;
 };
 
 const openAsks = (
diff --git a/src/boundary.ts b/src/boundary.ts
index 6f001f9..abc3343 100644
--- a/src/boundary.ts
+++ b/src/boundary.ts
@@ -1,11 +1,25 @@
 import type { Run } from './hand-off.ts';
 import { runRecord } from './run-record.ts';
 
+export type Boundary = {
+  readonly runId: string;
+  // The phase after the boundary.
+  readonly phase: string;
+  readonly mode: string;
+};
+
+type AtBoundary = Pick<Run, 'path' | 'fullId' | 'at' | 'joins'>;
+
 // The last line of the record. Each line opens with the run id and the phase that wrote it.
-const PENDING = /\n\S+ \S+ BOUNDARY\([a-z][a-z0-9-]*\): (?:compact|split)\n$/;
+const PENDING = /\n(\S+) \S+ BOUNDARY\(([a-z][a-z0-9-]*)\): (compact|split)\n$/;
 
 // With no record there is no sign of a boundary: the owner is then told of the wait.
-export const isAtBoundary = (
+export const awaitedBoundary = (
   home: string,
-  run: Pick<Run, 'path' | 'fullId' | 'at'>,
-): boolean => PENDING.test(runRecord(home, run) ?? '');
+  run: AtBoundary,
+): Boundary | undefined => {
+  const [, runId, phase, mode] = PENDING.exec(runRecord(home, run) ?? '') ?? [];
+  if (runId === undefined || phase === undefined || mode === undefined)
+    return undefined;
+  return { runId, phase, mode };
+};
```

**3. RED** — a boundary that was passed. Run test/boundary.test.ts: 3 fail, since `awaitedBoundary` never reads the journal
and answers the boundary: "a resume of the session at this boundary", and the yields at `documentation`, alone or last.

GUARD, in the same diff: the 6 other rows pass already, for the same reason. They stop a reading that is too wide: another
phase, session or project, a yield that no session joined, an older yield, no yield.

```diff
diff --git a/test/boundary.test.ts b/test/boundary.test.ts
index 70ee5c1..29b4639 100644
--- a/test/boundary.test.ts
+++ b/test/boundary.test.ts
@@ -20,6 +20,7 @@ import {
   onTestFinished,
 } from 'vitest';
 import { awaitedBoundary } from '../src/boundary.ts';
+import { appendEvent, type Transition } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { commitFile, git } from './git.ts';
 import { writeTranscript } from './session.ts';
@@ -279,4 +280,97 @@ describe('awaitedBoundary', () => {
     // Assert
     expect(result).toBeUndefined();
   });
+
+  describe('once craftory went on with the run', () => {
+    const { phase } = PENDING;
+    const blocked = { kind: 'blocked', phase: 'design', reason: 'x' } as const;
+    const journal = (...lines: readonly Transition[]): void => {
+      for (const line of lines) appendEvent(join(home, 'journal'), line);
+    };
+    const resumed = (
+      fields: Partial<Extract<Transition, { readonly kind: 'resume' }>> = {},
+    ): Transition => ({
+      kind: 'resume',
+      path,
+      fullId: FULL_ID,
+      cause: 'stall',
+      boundary: phase,
+      ...fields,
+    });
+    const yielded = (at: string): Transition => ({
+      kind: 'status',
+      path,
+      status: { kind: 'yielded', runId: RUN_ID, phase: at },
+    });
+
+    beforeEach(() => {
+      recordTranscript(writeTranscript(root));
+      writeRecord(AT_BOUNDARY);
+    });
+
+    it.each([
+      {
+        given: 'a resume of the session at this boundary',
+        line: () => resumed(),
+        expected: undefined,
+      },
+      {
+        given: 'a resume of the session at another boundary',
+        line: () => resumed({ boundary: 'design' }),
+        expected: PENDING,
+      },
+      {
+        given: 'a resume of another session at this boundary',
+        line: () => resumed({ fullId: 'other' }),
+        expected: PENDING,
+      },
+      {
+        given: 'a resume at this boundary in another project',
+        line: () => resumed({ path: '/work/other' }),
+        expected: PENDING,
+      },
+      {
+        given: 'a yield at this boundary, that no session joined',
+        line: () => yielded(phase),
+        expected: PENDING,
+      },
+    ])(
+      'Given $given, When the boundary of the session is read, Then it is $expected',
+      ({ line, expected }) => {
+        // Arrange
+        const sut = awaitedBoundary;
+        journal(line());
+
+        // Act
+        const result = sut(home, run());
+
+        // Assert
+        expect(result).toEqual(expected);
+      },
+    );
+
+    it.each([
+      { phases: [phase], expected: undefined },
+      { phases: ['design', phase], expected: undefined },
+      { phases: [phase, 'design'], expected: PENDING },
+      { phases: [], expected: PENDING },
+    ])(
+      'Given a session that joined after the yields at $phases, When its boundary is read, Then only the last yield counts: it is $expected',
+      ({ phases, expected }) => {
+        // Arrange
+        const sut = awaitedBoundary;
+        journal(
+          ...phases.map(yielded),
+          { kind: 'status', path, status: blocked },
+          resumed({ fullId: 'other' }),
+        );
+
+        // Act
+        const result = sut(home, { ...run(), joins: RUN_ID });
+
+        // Assert
+        expect(result).toEqual(expected);
+      },
+    );
+  });
 });
```

**4. GREEN** — what the journal says. Run both files: 94 pass.

```diff
diff --git a/src/boundary.ts b/src/boundary.ts
index abc3343..a7db7c3 100644
--- a/src/boundary.ts
+++ b/src/boundary.ts
@@ -1,4 +1,5 @@
-import type { Run } from './hand-off.ts';
+import { linesOf, type Run } from './hand-off.ts';
+import type { JournalEvent } from './journal.ts';
 import { runRecord } from './run-record.ts';
 
 export type Boundary = {
@@ -14,7 +15,7 @@ type AtBoundary = Pick<Run, 'path' | 'fullId' | 'at' | 'joins'>;
 const PENDING = /\n(\S+) \S+ BOUNDARY\(([a-z][a-z0-9-]*)\): (compact|split)\n$/;
 
 // With no record there is no sign of a boundary: the owner is then told of the wait.
-export const awaitedBoundary = (
+const pendingBoundary = (
   home: string,
   run: AtBoundary,
 ): Boundary | undefined => {
@@ -23,3 +24,51 @@ export const awaitedBoundary = (
     return undefined;
   return { runId, phase, mode };
 };
+
+const yieldedPhase = (event: JournalEvent): string | undefined =>
+  event.kind === 'status' && event.status.kind === 'yielded'
+    ? event.status.phase
+    : undefined;
+
+const wasResumed = (
+  lines: readonly JournalEvent[],
+  { fullId }: AtBoundary,
+  { phase }: Boundary,
+): boolean =>
+  lines.some(
+    (line) =>
+      line.kind === 'resume' &&
+      line.fullId === fullId &&
+      line.boundary === phase,
+  );
+
+// Only the last yield counts: a run built again can have the id of the one before it.
+const wasJoined = (
+  lines: readonly JournalEvent[],
+  { joins }: AtBoundary,
+  { phase }: Boundary,
+): boolean =>
+  joins !== undefined &&
+  lines.map(yieldedPhase).findLast((yielded) => yielded !== undefined) ===
+    phase;
+
+// craftory goes on with the run once at each boundary.
+const isPassed = (
+  home: string,
+  run: AtBoundary,
+  boundary: Boundary,
+): boolean => {
+  const lines = linesOf(home, run.path);
+  return wasResumed(lines, run, boundary) || wasJoined(lines, run, boundary);
+};
+
+// The boundary where craftory still has to go on with the run, if nothing else does.
+export const awaitedBoundary = (
+  home: string,
+  run: AtBoundary,
+): Boundary | undefined => {
+  const boundary = pendingBoundary(home, run);
+  return boundary === undefined || isPassed(home, run, boundary)
+    ? undefined
+    : boundary;
+};
diff --git a/src/journal.ts b/src/journal.ts
index 2499f29..8a7203d 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -11,9 +11,9 @@ import type { Status } from './status.ts';
 export type Origin = 'cli';
 
 export type StopCause =
-  'status' | 'pause' | 'cap' | 'copy' | 'retry' | 'discard' | 'halt';
+  'status' | 'pause' | 'cap' | 'copy' | 'retry' | 'discard' | 'halt' | 'stall';
 
-export type ResumeCause = 'crash' | 'retry';
+export type ResumeCause = 'crash' | 'retry' | 'stall';
 
 export type Transition =
   | {
@@ -60,6 +60,8 @@ export type Transition =
       readonly fullId: string;
       // The lines written before a run could be retried have none: they follow a crash.
       readonly cause?: ResumeCause;
+      // The phase after the boundary where the session stalled. None with another cause.
+      readonly boundary?: string;
     }
   | {
       readonly kind: 'retry';
```

**5. REFACTOR** — none.

### Gate

```
npx tsc --noEmit
npx biome check src/boundary.ts src/journal.ts src/asks.ts test/boundary.test.ts test/asks.test.ts
npx vitest run test/boundary.test.ts test/asks.test.ts
```

### Commit

`feat: ask the owner at a boundary where the run was already resumed or joined`

## Part 2 — Go on with a run that stalls at a boundary

### Context

- `src/crash.ts`: `resumesOf` (line 21) leaves out the cause `stall`.
- `src/session-host.ts`: `Resume` (line 25) gains `boundary?`. `resumeSession` (line 163) writes it.
- `src/stall.ts`, new: `stalledBoundary` and `resumeStalled`. Both internal.
- `src/start.ts`: `stalledNow`, `yieldStalled`, `continueStalled` and `passStalled`, new and private, before `handedOff` (line 474), which calls the last one. `resumeRun` (line 370) and `stopAndExit` (line 382) take wider parameters.
- `test/crash.test.ts`: one test.
- `test/stall.test.ts`, new.

```ts
export const stalledBoundary = (home: string, run: Run, listed: ListedSession): Boundary | undefined;   // Part 3 adds project
export const resumeStalled = (boundary: Boundary) => (claude: string, home: string, run: Run): void;
```

What is printed, whole lines:

```
toy-T-001-1 is resumed: it stalled at the boundary before implementation
toy-T-001-1 stops: it stalled at the boundary before implementation
the run reverse-text of T-001 goes on in a new session                       (there already, from launchDue)
```

The message of the resume:

```
Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.
```

From Part 1:

- `awaitedBoundary(home, run)` of src/boundary.ts answers `{ runId, phase, mode }`, or nothing when the boundary was crossed or passed.
- `endedTurn(events)` and `hasHeld(listed, ended, delayMs)` of src/asks.ts. The delay runs from the recorded end of the turn, so it outlives a restart.
- `'stall'` is a `StopCause` and a `ResumeCause`. The `resume` line can hold `boundary`.

In src/start.ts, already there:

- `canAsk(run, open, listed)`: the session is alive, and the run is still open with no status. It throws when a newer start came.
- `refuseFailingCli(run)`: takes seconds when the version of `claude` changed. It throws when the check fails. Hence the second `stalledNow`.
- `settleRun(run, open)`: stops the session with the cause `status`, since the yielded line is there, waits for its exit, and writes no `settled` line while a join is due. `joinYielded` then joins the run. It does not change.
- `resumeRun` resumes nothing when a status came or the run was cut meanwhile.
- A plain pause does not hold back the resume of a `compact` boundary. It holds back the join.
- A kill between the stop and the resume line leaves a dead session: the next start resumes it as a crash, after 90 s. No order line is written before the stop.

In the tests:

- `openScene('working')` of test/scene.ts: the first session has no status until the test writes it, each later one finishes. A resumed one finishes too.
- `cutAt`, `withCuts`: a kill before or after a line of the journal, counted from `cutAt`.
- The run id of a recorded record is replaced by `reverse-text`, the one of the recorded transcript that test/session.ts writes.
- `lookAfter(ms)`: the next look of start comes at that time. Call it right after `launched` or another `lookAfter`.
- `stallAgain(word)`: the session started with this word leaves no status, so it is at work again.
- A check of the CLI launches, resumes and stops a session of its own, in the same record of calls. `resumes()` counts the first session only, and `STOP` names it.

### TDD steps

**1. RED** — the count of the crashes. Run test/crash.test.ts: 1 fails, `Given a crash between two stalls`: `expected 3 to be 1`, each resume counts.

```diff
diff --git a/test/crash.test.ts b/test/crash.test.ts
index ccfb7f8..827e1f4 100644
--- a/test/crash.test.ts
+++ b/test/crash.test.ts
@@ -71,6 +71,20 @@ describe('crash', () => {
     expect(result).toBe(1);
   });
 
+  it('Given a crash between two stalls, When the resumes are counted, Then only the one after the crash counts', () => {
+    // Arrange
+    const sut = resumesOf;
+    resumed(PATH, FULL_ID, 'stall');
+    resumed(PATH, FULL_ID, 'crash');
+    resumed(PATH, FULL_ID, 'stall');
+
+    // Act
+    const result = sut(home, { path: PATH, fullId: FULL_ID });
+
+    // Assert
+    expect(result).toBe(1);
+  });
+
   it('Given resumes written without a cause, When they are counted, Then they count as crashes', () => {
     // Arrange
     const sut = resumesOf;
```

**2. GREEN** — run it: 5 pass.

```diff
diff --git a/src/crash.ts b/src/crash.ts
index d52f3d8..e7a8cc1 100644
--- a/src/crash.ts
+++ b/src/crash.ts
@@ -15,14 +15,15 @@ export const RESUME_LIMIT = 2;
 const RESUME_MESSAGE =
   'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';
 
-// A retry starts the count again.
+// A retry starts the count again. A stall is no crash.
 export const resumesOf = (
   home: string,
   { path, fullId }: Pick<CrashedRun, 'path' | 'fullId'>,
 ): number => {
   const resumes = readJournalSoFar(journalPath(home))
     .filter((event) => event.kind === 'resume')
-    .filter((event) => event.path === path && event.fullId === fullId);
+    .filter((event) => event.path === path && event.fullId === fullId)
+    .filter(({ cause }) => cause !== 'stall');
   const retried = resumes.findLastIndex(({ cause }) => cause === 'retry');
   return resumes.slice(retried + 1).length;
 };
```

**3. RED** — a `compact` boundary. Run test/stall.test.ts: 6 fail out of 10. Today start waits for ever.

| Test | Why it fails |
|---|---|
| "the same session is resumed once" | `still waiting`: nothing resumes the session |
| "ends its turn there again" | No ask is raised: the boundary holds it back, and nothing was resumed there |
| 4 "killed $when line $line" | `still waiting`: no line is written, so no kill comes |

GUARD, in the same diff: "When the stall delay is not over" and "that was crossed", in both modes, pass already: nothing
acts at a boundary, and a crossed one is asked today.

```diff
diff --git a/test/stall.test.ts b/test/stall.test.ts
new file mode 100644
index 0000000..e38a2f3
--- /dev/null
+++ b/test/stall.test.ts
@@ -0,0 +1,271 @@
+import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { afterEach, describe, expect, it, vi } from 'vitest';
+import type * as Journal from '../src/journal.ts';
+import { recordEvent } from '../src/recorder.ts';
+import { start } from '../src/start.ts';
+import { calls } from './claude.ts';
+import {
+  cutAt,
+  nextPolls,
+  openScene,
+  POLL_MS,
+  PULL_REQUEST,
+  promptOf,
+  RUN_ID,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
+import { stateDirIn, writeTranscript } from './session.ts';
+
+vi.mock('../src/journal.ts', async (original) => {
+  const { withCuts } = await import('./scene.ts');
+  return withCuts(await original<typeof Journal>());
+});
+
+const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');
+// The recorded run records of craft, and their line that opens a boundary.
+const COMPACT = { file: 'F-041/ledger.txt', id: 'slugify-text', line: 30 };
+const SPLIT = { file: 'PB8/ledger-1.txt', id: 'swap-case-text', line: 28 };
+type Lines = typeof COMPACT;
+const linesUpTo = ({ file, id, line }: Lines): string =>
+  readFileSync(join(PROBES, file), 'utf8')
+    .split('\n')
+    .slice(0, line)
+    .map((text) => `${text.replaceAll(id, RUN_ID)}\n`)
+    .join('');
+const payloadAt = (file: string, line: number): object =>
+  JSON.parse(
+    readFileSync(join(PROBES, file), 'utf8').split('\n')[line - 1] ?? '',
+  ).payload;
+
+const ITEM = 'T-001';
+const BACKLOG = `- [ ] **${ITEM}** Item\n  - deps: none\n`;
+const MESSAGE =
+  'Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.';
+const proseOf = (session: number): string =>
+  `toy-T-001-${session} waits for the owner, its turn ended with no status: claude attach aaaaaaa${session} opens it`;
+const STALL_MS = 300_000;
+const PROSE_MS = 60_000;
+const LOOK_MS = 5000;
+// A stop of a session, then its resume.
+const SESSION_END = payloadAt('PB3/events-s2.jsonl', 15);
+const SESSION_RESUMED = payloadAt('PB3/events-s2.jsonl', 16);
+const MODES = [
+  { mode: 'compact', lines: COMPACT },
+  { mode: 'split', lines: SPLIT },
+];
+
+describe('a run that stalls at a boundary', () => {
+  let scene: Scene;
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const bgCalls = () =>
+    calls(scene.root)
+      .map(({ args }) => args)
+      .filter(([command]) => command === '--bg');
+  const launches = () =>
+    bgCalls().filter((args) => args.at(-1)?.startsWith('/craft:run'));
+  // The check of the CLI resumes a session of its own.
+  const resumes = () =>
+    bgCalls().filter(
+      ([, option, id]) => option === '--resume' && id === sessionIdOf(1),
+    );
+  const stateDir = (): string => stateDirIn(launches()[0] ?? []);
+  const countOf = (kind: string): number =>
+    scene.kinds().filter((other) => other === kind).length;
+  const recordFile = (): string =>
+    join(scene.path, '.git', 'craft-runs', `${RUN_ID}.md`);
+  const record = (session: number, payload: object): void =>
+    recordEvent(
+      scene.home,
+      JSON.stringify({
+        ...payload,
+        session_id: sessionIdOf(session),
+        transcript_path: writeTranscript(stateDir()),
+      }),
+    );
+  const endTurn = (session: number): void =>
+    record(session, { hook_event_name: 'Stop' });
+  // The session that this word starts or resumes ends its turn, and leaves no status.
+  const stallAgain = (word: string): void => {
+    const stub = readFileSync(scene.run.claude, 'utf8');
+    const [, command = ''] = stub.split('exec ');
+    writeFileSync(
+      scene.run.claude,
+      stub.replace(
+        'exec',
+        () =>
+          `case "$*" in *' ${word} '*) ${command.trimEnd()}; rm -f '${stateDir()}/status'; exit 0;; esac\nexec`,
+      ),
+    );
+  };
+  // The run record of the run that the first session opens holds these lines.
+  const open = (lines: Lines): void => {
+    scene = openScene('working', 'MERGED', BACKLOG);
+    mkdirSync(join(scene.path, '.git', 'craft-runs'));
+    writeFileSync(recordFile(), linesUpTo(lines));
+  };
+  // The test moves the clock: `toEnd` would move it too.
+  const launched = async (sut: typeof start) => {
+    const started = sut(scene.run);
+    started.catch(() => undefined);
+    await nextPolls(0);
+    return { end: () => toEnd(started) };
+  };
+  // The next look comes this long after now.
+  const lookAfter = async (delayMs: number): Promise<void> => {
+    vi.setSystemTime(Date.now() + delayMs - LOOK_MS);
+    await nextPolls(LOOK_MS / POLL_MS);
+  };
+  const finish = (): void =>
+    writeFileSync(join(stateDir(), 'status'), `FINISHED ${PULL_REQUEST}\n`);
+  // What claude was asked, but for the listings.
+  const asked = () =>
+    calls(scene.root)
+      .filter(({ args }) => args[0] !== 'agents')
+      .map(({ args }) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)));
+
+  it.each(MODES)(
+    'Given a turn that ended at a recorded $mode boundary, When the stall delay is not over, Then nothing is stopped, launched, journaled or printed',
+    async ({ lines }) => {
+      // Arrange
+      const sut = start;
+      open(lines);
+      const { end } = await launched(sut);
+      const [journaled, printed] = [scene.journal(), [...scene.printed()]];
+      endTurn(1);
+
+      // Act
+      await lookAfter(STALL_MS - 1);
+
+      // Assert
+      expect(asked()).toEqual([promptOf(ITEM)]);
+      expect(scene.journal()).toEqual(journaled);
+      expect(scene.printed()).toEqual(printed);
+      finish();
+      await end();
+    },
+  );
+
+  it('Given a turn that ended at a recorded compact boundary, When the stall delay is over, Then the same session is resumed once', async () => {
+    // Arrange
+    const sut = start;
+    open(COMPACT);
+    const { end } = await launched(sut);
+    const { length } = scene.journal();
+    endTurn(1);
+
+    // Act
+    await lookAfter(STALL_MS);
+    const ended = await end();
+
+    // Assert
+    const line = { path: scene.path, cause: 'stall', at: expect.any(String) };
+    const fullId = sessionIdOf(1);
+    const boundary = 'implementation';
+    expect(ended).toBe('ended');
+    expect(scene.journal().slice(length, length + 2)).toEqual([
+      { ...line, kind: 'stop', shortId: 'aaaaaaa1' },
+      { ...line, kind: 'resume', fullId, boundary },
+    ]);
+    expect(resumes()).toEqual([['--bg', '--resume', fullId, MESSAGE]]);
+    expect(launches()).toHaveLength(1);
+    expect(scene.printed()).toContain(
+      'toy-T-001-1 is resumed: it stalled at the boundary before implementation',
+    );
+    expect([countOf('done'), countOf('ask')]).toEqual([1, 0]);
+  });
+
+  it.each([{ given: 'resumed', lines: COMPACT, word: '--resume', session: 1 }])(
+    'Given a run that was $given at its boundary, When its session ends its turn there again, Then the owner is asked once, and nothing else is resumed or launched, also after a restart',
+    async ({ lines, word, session }) => {
+      // Arrange
+      const sut = start;
+      open(lines);
+      await launched(sut);
+      stallAgain(word);
+      endTurn(1);
+      await lookAfter(STALL_MS);
+      const { length } = asked();
+      record(session, SESSION_END);
+      record(session, SESSION_RESUMED);
+      endTurn(session);
+
+      // Act
+      await lookAfter(PROSE_MS);
+      await lookAfter(STALL_MS);
+      const { end } = await launched(sut);
+      await lookAfter(STALL_MS);
+
+      // Assert
+      expect(asked()).toHaveLength(length);
+      expect(countOf('ask')).toBe(1);
+      // Each start prints it once.
+      expect(
+        scene.printed().filter((line) => line === proseOf(session)),
+      ).toHaveLength(2);
+      finish();
+      await end();
+    },
+  );
+
+  it.each([
+    { mode: 'compact', lines: { ...COMPACT, line: 31 } },
+    { mode: 'split', lines: { ...SPLIT, file: 'PB8/ledger-2.txt', line: 29 } },
+  ])(
+    'Given a recorded $mode boundary that was crossed, When the stall delay is over, Then nothing is stopped or launched, and the owner is asked',
+    async ({ lines }) => {
+      // Arrange
+      const sut = start;
+      open(lines);
+      const { end } = await launched(sut);
+      endTurn(1);
+
+      // Act
+      await lookAfter(STALL_MS);
+
+      // Assert
+      expect(asked()).toEqual([promptOf(ITEM)]);
+      expect(scene.printed().at(-1)).toBe(proseOf(1));
+      finish();
+      await end();
+    },
+  );
+
+  it.each([
+    { when: 'before', line: 1, lines: COMPACT },
+    { when: 'after', line: 1, lines: COMPACT },
+    { when: 'before', line: 2, lines: COMPACT },
+    { when: 'after', line: 2, lines: COMPACT },
+  ] as const)(
+    'Given craftory killed $when line $line of the way on from $lines.file, When it is started again, Then the run goes on once and is done once',
+    async ({ when, line, lines }) => {
+      // Arrange
+      const sut = start;
+      open(lines);
+      const first = await launched(sut);
+      endTurn(1);
+      cutAt({ when, line, kind: '' });
+      await lookAfter(STALL_MS);
+      const killed = await first.end();
+      cutAt(undefined);
+
+      // Act
+      const { end } = await launched(sut);
+      const ended = await end();
+
+      // Assert
+      expect(killed).toContain(`killed ${when}`);
+      expect(ended).toBe('ended');
+      expect([launches().length, resumes().length]).toEqual(
+        lines === COMPACT ? [1, 1] : [2, 0],
+      );
+      expect(countOf('done')).toBe(1);
+    },
+  );
+});
```

**4. GREEN** — src/stall.ts, and the resume. Run it: 10 pass.

```diff
diff --git a/src/session-host.ts b/src/session-host.ts
index 7454846..37a2394 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -22,7 +22,12 @@ export type Launch = {
 export type Liveness = 'alive' | 'dead' | 'unknown';
 
 type StoppedSession = { readonly path: string; readonly shortId: string };
-type Resume = { readonly cause: ResumeCause; readonly message: string };
+type Resume = {
+  readonly cause: ResumeCause;
+  readonly message: string;
+  // The phase after the boundary where the session stalled.
+  readonly boundary?: string;
+};
 type DeadSession = StoppedSession & { readonly fullId: string };
 
 export type ListedSession = {
@@ -164,9 +169,9 @@ export const resumeSession = (
   claude: string,
   home: string,
   { path, shortId, fullId }: DeadSession,
-  { cause, message }: Resume,
+  { message, ...why }: Resume,
 ): void => {
-  appendEvent(journalPath(home), { kind: 'resume', path, fullId, cause });
+  appendEvent(journalPath(home), { kind: 'resume', path, fullId, ...why });
   const answered = background(claude, path, ['--resume', fullId, message]);
   if (answered === shortId) return;
   // Another id is a copy of the session, which runs beside it with no guard.
diff --git a/src/stall.ts b/src/stall.ts
new file mode 100644
index 0000000..c8ccc64
--- /dev/null
+++ b/src/stall.ts
@@ -0,0 +1,35 @@
+import { endedTurn, hasHeld } from './asks.ts';
+import { awaitedBoundary, type Boundary } from './boundary.ts';
+import type { Run } from './hand-off.ts';
+import { eventsOf } from './recorder.ts';
+import { type ListedSession, resumeSession } from './session-host.ts';
+
+// A run that a boundary did not stop goes on in less than half a minute.
+const STALL_DELAY_MS = 300_000;
+const STALL_MESSAGE =
+  'Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.';
+
+// The run record is read last: it takes a call to git and a read of the transcript.
+export const stalledBoundary = (
+  home: string,
+  run: Run,
+  listed: ListedSession,
+): Boundary | undefined =>
+  endedTurn(eventsOf(home, run.fullId)).some((ended) =>
+    hasHeld(listed, ended, STALL_DELAY_MS),
+  )
+    ? awaitedBoundary(home, run)
+    : undefined;
+
+export const resumeStalled =
+  ({ phase }: Boundary) =>
+  (claude: string, home: string, run: Run): void => {
+    console.log(
+      `${run.name} is resumed: it stalled at the boundary before ${phase}`,
+    );
+    resumeSession(claude, home, run, {
+      cause: 'stall',
+      message: STALL_MESSAGE,
+      boundary: phase,
+    });
+  };
diff --git a/src/start.ts b/src/start.ts
index 0185c45..7d20111 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -2,6 +2,7 @@ import { askLine, pendingAsks, recordAsks } from './asks.ts';
 import { autoAcceptOf } from './auto-accept.ts';
 import { readItems } from './backlog.ts';
 import { recordBacklog } from './backlog-record.ts';
+import type { Boundary } from './boundary.ts';
 import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
 import { capsOf } from './caps.ts';
 import {
@@ -82,6 +83,7 @@ import {
   stopSession,
 } from './session-host.ts';
 import { silenceOf } from './silence.ts';
+import { resumeStalled, stalledBoundary } from './stall.ts';
 import {
   type Election,
   holdsStatus,
@@ -370,7 +372,7 @@ const silentRunAtNextLook = async (
 const resumeRun = (
   run: Ordered,
   stopped: Run,
-  resume: typeof resumeCrashed | typeof resumeRetried,
+  resume: (claude: string, home: string, run: Run) => void,
 ): void => {
   const { claude, home } = run;
   if (silentRun(run, stopped.stateDir) === undefined) return;
@@ -382,7 +384,7 @@ const resumeRun = (
 const stopAndExit = async (
   run: Ordered,
   old: Run,
-  cause: 'retry' | 'discard',
+  cause: 'retry' | 'discard' | 'stall',
 ): Promise<void> => {
   const { claude, home } = run;
   const pid = pidOf(claude, old.fullId);
@@ -471,6 +473,34 @@ const tellLook = (
   return { silence, asks: [...told.asks, ...asks.map(({ since }) => since)] };
 };
 
+const stalledNow = (
+  run: Ordered,
+  open: Run,
+  listed: ListedSession | undefined,
+): Boundary | undefined =>
+  canAsk(run, open, listed)
+    ? stalledBoundary(run.home, open, listed)
+    : undefined;
+
+const continueStalled = async (
+  run: Ordered,
+  open: Run,
+  boundary: Boundary,
+): Promise<void> => {
+  await stopAndExit(run, open, 'stall');
+  resumeRun(run, open, resumeStalled(boundary));
+};
+
+const passStalled = async (
+  run: Ordered,
+  open: Run,
+  listed: ListedSession | undefined,
+): Promise<void> => {
+  const boundary = stalledNow(run, open, listed);
+  if (boundary?.mode !== 'compact') return;
+  await continueStalled(run, open, boundary);
+};
+
 const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
   let told: Told = { silence: undefined, asks: [] };
   let deadLooks = 0;
@@ -483,6 +513,7 @@ const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
       await resumeDead(run, open);
       deadLooks = 0;
     }
+    await passStalled(run, open, listed);
     open = await silentRunAtNextLook(run, stateDir);
   }
 };
```

**5. RED** — a `split` boundary. Run test/stall.test.ts: 11 fail out of 21, since start only goes on at a `compact` one: "one session
joins the run", the row `joined`, 8 kills, and "a pause during the wait at a split boundary", where the session is not stopped.

```diff
diff --git a/test/stall.test.ts b/test/stall.test.ts
index e38a2f3..83e9fb7 100644
--- a/test/stall.test.ts
+++ b/test/stall.test.ts
@@ -42,6 +42,7 @@ const payloadAt = (file: string, line: number): object =>
 
 const ITEM = 'T-001';
 const BACKLOG = `- [ ] **${ITEM}** Item\n  - deps: none\n`;
+const JOIN_PROMPT = `/craft:run --policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always --join ${RUN_ID}`;
 const MESSAGE =
   'Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.';
 const proseOf = (session: number): string =>
@@ -52,6 +53,7 @@ const LOOK_MS = 5000;
 // A stop of a session, then its resume.
 const SESSION_END = payloadAt('PB3/events-s2.jsonl', 15);
 const SESSION_RESUMED = payloadAt('PB3/events-s2.jsonl', 16);
+const STOP = 'stop aaaaaaa1';
 const MODES = [
   { mode: 'compact', lines: COMPACT },
   { mode: 'split', lines: SPLIT },
@@ -181,7 +183,48 @@ describe('a run that stalls at a boundary', () => {
     expect([countOf('done'), countOf('ask')]).toEqual([1, 0]);
   });
 
-  it.each([{ given: 'resumed', lines: COMPACT, word: '--resume', session: 1 }])(
+  it('Given a turn that ended at a recorded split boundary, When the stall delay is over, Then the session is stopped and one session joins the run', async () => {
+    // Arrange
+    const sut = start;
+    open(SPLIT);
+    const { end } = await launched(sut);
+    const { length } = scene.journal();
+    endTurn(1);
+
+    // Act
+    await lookAfter(STALL_MS);
+    const ended = await end();
+
+    // Assert
+    const status = {
+      kind: 'yielded',
+      runId: RUN_ID,
+      phase: 'implementation',
+    };
+    const [yielded, stop, launch] = scene.journal().slice(length);
+    expect(ended).toBe('ended');
+    expect(yielded).toMatchObject({ kind: 'status', status });
+    expect(stop).toMatchObject({ kind: 'stop', cause: 'status' });
+    expect(launch).toMatchObject({ kind: 'launch', joins: RUN_ID });
+    expect(launches().map((args) => args.at(-1))).toEqual([
+      promptOf(ITEM),
+      JOIN_PROMPT,
+    ]);
+    expect(new Set(launches().map(stateDirIn)).size).toBe(1);
+    expect(resumes()).toEqual([]);
+    expect(scene.printed()).toEqual(
+      expect.arrayContaining([
+        'toy-T-001-1 stops: it stalled at the boundary before implementation',
+        `the run ${RUN_ID} of ${ITEM} goes on in a new session`,
+      ]),
+    );
+    expect([countOf('done'), countOf('ask')]).toEqual([1, 0]);
+  });
+
+  it.each([
+    { given: 'resumed', lines: COMPACT, word: '--resume', session: 1 },
+    { given: 'joined', lines: SPLIT, word: '--join', session: 2 },
+  ])(
     'Given a run that was $given at its boundary, When its session ends its turn there again, Then the owner is asked once, and nothing else is resumed or launched, also after a restart',
     async ({ lines, word, session }) => {
       // Arrange
@@ -242,6 +285,14 @@ describe('a run that stalls at a boundary', () => {
     { when: 'after', line: 1, lines: COMPACT },
     { when: 'before', line: 2, lines: COMPACT },
     { when: 'after', line: 2, lines: COMPACT },
+    { when: 'before', line: 1, lines: SPLIT },
+    { when: 'after', line: 1, lines: SPLIT },
+    { when: 'before', line: 2, lines: SPLIT },
+    { when: 'after', line: 2, lines: SPLIT },
+    { when: 'before', line: 3, lines: SPLIT },
+    { when: 'after', line: 3, lines: SPLIT },
+    { when: 'before', line: 4, lines: SPLIT },
+    { when: 'after', line: 4, lines: SPLIT },
   ] as const)(
     'Given craftory killed $when line $line of the way on from $lines.file, When it is started again, Then the run goes on once and is done once',
     async ({ when, line, lines }) => {
@@ -268,4 +319,28 @@ describe('a run that stalls at a boundary', () => {
       expect(countOf('done')).toBe(1);
     },
   );
+
+  it('Given a pause during the wait at a split boundary, When the stall delay is over, Then the session is stopped, and the next start joins the run', async () => {
+    // Arrange
+    const sut = start;
+    open(SPLIT);
+    const { end } = await launched(sut);
+    endTurn(1);
+    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });
+
+    // Act
+    await lookAfter(STALL_MS);
+    await end();
+    const whilePaused = asked();
+    const later = await launched(sut);
+    await later.end();
+
+    // Assert
+    expect(whilePaused).toEqual([promptOf(ITEM), STOP]);
+    expect(launches().map((args) => args.at(-1))).toEqual([
+      promptOf(ITEM),
+      JOIN_PROMPT,
+    ]);
+    expect(countOf('done')).toBe(1);
+  });
 });
```

**6. GREEN** — the yield that craftory writes. Run it: 21 pass.

```diff
diff --git a/src/start.ts b/src/start.ts
index 7d20111..d9a7cbb 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -482,6 +482,19 @@ const stalledNow = (
     ? stalledBoundary(run.home, open, listed)
     : undefined;
 
+// The line is the one of a yield whose status was read: the join follows it.
+const yieldStalled = async (
+  run: Ordered,
+  open: Run,
+  { runId, phase }: Boundary,
+): Promise<void> => {
+  const { name, path } = open;
+  console.log(`${name} stops: it stalled at the boundary before ${phase}`);
+  const status = { kind: 'yielded', runId, phase } as const;
+  appendEvent(journalPath(run.home), { kind: 'status', path, status });
+  await settleRun(run, open);
+};
+
 const continueStalled = async (
   run: Ordered,
   open: Run,
@@ -497,8 +510,9 @@ const passStalled = async (
   listed: ListedSession | undefined,
 ): Promise<void> => {
   const boundary = stalledNow(run, open, listed);
-  if (boundary?.mode !== 'compact') return;
-  await continueStalled(run, open, boundary);
+  if (boundary === undefined) return;
+  const pass = boundary.mode === 'split' ? yieldStalled : continueStalled;
+  await pass(run, open, boundary);
 };
 
 const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
```

**7. RED** — what comes during the check of the CLI. Run test/stall.test.ts: 6 fail out of 36, since nothing is checked before the stop:
"crossed while the CLI is checked" and "a CLI that fails its check", in both modes, and "another start comes while `claude --bg` answers", in both modes.

GUARD, in the same diff:

| Test | Why it passes already |
|---|---|
| 5 rows "Then it is stalled" | `endedTurn` and `hasHeld` come from Part 1. They hold the status, the prompt, the stop and the task in flight |
| "another start comes while `claude stop` answers" | `silentRun` in `resumeRun` throws |
| "the run is cut", "a status comes" | `resumeRun` looks for both |
| "a pause during the wait at a compact boundary" | `resumeRun` does not read it, and the loop does at the end |

```diff
diff --git a/test/stall.test.ts b/test/stall.test.ts
index 83e9fb7..4e473e4 100644
--- a/test/stall.test.ts
+++ b/test/stall.test.ts
@@ -1,8 +1,11 @@
 import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { afterEach, describe, expect, it, vi } from 'vitest';
+import { openRun, type Run } from '../src/hand-off.ts';
 import type * as Journal from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
+import type { ListedSession } from '../src/session-host.ts';
+import { stalledBoundary } from '../src/stall.ts';
 import { start } from '../src/start.ts';
 import { calls } from './claude.ts';
 import {
@@ -50,10 +53,16 @@ const proseOf = (session: number): string =>
 const STALL_MS = 300_000;
 const PROSE_MS = 60_000;
 const LOOK_MS = 5000;
+const NEXT_VERSION = '2.1.359';
+const TOOK_OVER = 'a newer craftory start took over toy';
 // A stop of a session, then its resume.
 const SESSION_END = payloadAt('PB3/events-s2.jsonl', 15);
 const SESSION_RESUMED = payloadAt('PB3/events-s2.jsonl', 16);
+const IDLE: ListedSession = { pid: 4343, status: 'idle' };
+const BUSY: ListedSession = { pid: 4343, status: 'busy' };
 const STOP = 'stop aaaaaaa1';
+// The check of the CLI waits for its own sessions.
+const CHECK_POLLS = 30;
 const MODES = [
   { mode: 'compact', lines: COMPACT },
   { mode: 'split', lines: SPLIT },
@@ -93,6 +102,17 @@ describe('a run that stalls at a boundary', () => {
     );
   const endTurn = (session: number): void =>
     record(session, { hook_event_name: 'Stop' });
+  // The shell runs this right before the stub answers the command.
+  const during = (command: string, effect: string): void => {
+    const stub = readFileSync(scene.run.claude, 'utf8');
+    writeFileSync(
+      scene.run.claude,
+      stub.replace(
+        'exec',
+        () => `[ "$1" = ${command} ] && { ${effect}; }\nexec`,
+      ),
+    );
+  };
   // The session that this word starts or resumes ends its turn, and leaves no status.
   const stallAgain = (word: string): void => {
     const stub = readFileSync(scene.run.claude, 'utf8');
@@ -124,6 +144,11 @@ describe('a run that stalls at a boundary', () => {
     vi.setSystemTime(Date.now() + delayMs - LOOK_MS);
     await nextPolls(LOOK_MS / POLL_MS);
   };
+  const atWork = (): Run => {
+    const run = openRun(scene.home, scene.path);
+    if (run === undefined) throw new Error('no run is open');
+    return run;
+  };
   const finish = (): void =>
     writeFileSync(join(stateDir(), 'status'), `FINISHED ${PULL_REQUEST}\n`);
   // What claude was asked, but for the listings.
@@ -320,6 +345,186 @@ describe('a run that stalls at a boundary', () => {
     },
   );
 
+  it.each([
+    { given: 'an idle session', listed: IDLE, isStalled: true },
+    { given: 'a busy session', listed: BUSY, isStalled: false },
+    {
+      given: 'a prompt of the owner since',
+      listed: IDLE,
+      since: payloadAt('PB2/events-manual.jsonl', 5),
+      isStalled: false,
+    },
+    {
+      given: 'a stop of the session since',
+      listed: IDLE,
+      since: SESSION_END,
+      isStalled: false,
+    },
+    {
+      given: 'a turn end since, with a task in flight',
+      listed: IDLE,
+      since: payloadAt('PB12/events-t003.jsonl', 34),
+      isStalled: false,
+    },
+  ])(
+    'Given a turn that ended at a boundary and $given, When the stall delay is over, Then it is stalled: $isStalled',
+    async ({ listed, since, isStalled }) => {
+      // Arrange
+      const sut = stalledBoundary;
+      open(COMPACT);
+      const { end } = await launched(start);
+      endTurn(1);
+      if (since !== undefined) record(1, since);
+      vi.setSystemTime(Date.now() + STALL_MS);
+
+      // Act
+      const result = sut(scene.home, atWork(), listed);
+
+      // Assert
+      expect(result !== undefined).toBe(isStalled);
+      finish();
+      await end();
+    },
+  );
+
+  it.each(MODES)(
+    'Given a $mode boundary that is crossed while the CLI is checked, When start goes on, Then its session is left alone',
+    async ({ lines }) => {
+      // Arrange
+      const sut = start;
+      open(lines);
+      const { end } = await launched(sut);
+      endTurn(1);
+      scene.answerAs('working', NEXT_VERSION);
+      const crossed = linesUpTo({ ...COMPACT, line: 31 })
+        .split('\n')
+        .at(-2);
+      // The check launches a session of its own.
+      during('--bg', `echo '${crossed}' >> '${recordFile()}'`);
+
+      // Act
+      await lookAfter(STALL_MS);
+      await nextPolls(CHECK_POLLS);
+
+      // Assert
+      expect(bgCalls().length).toBeGreaterThan(1);
+      expect(asked()).not.toContain(STOP);
+      expect([countOf('stop'), countOf('status')]).toEqual([0, 0]);
+      finish();
+      await end();
+    },
+  );
+
+  it.each(MODES)(
+    'Given a stall at a $mode boundary and a CLI that fails its check, When start goes on, Then it throws, and its session is left alone',
+    async ({ lines }) => {
+      // Arrange
+      const sut = start;
+      open(lines);
+      const { end } = await launched(sut);
+      const { length } = scene.journal();
+      endTurn(1);
+      scene.answerAs('hookless', NEXT_VERSION);
+
+      // Act
+      await lookAfter(STALL_MS);
+      const ended = await end();
+
+      // Assert
+      expect(ended).toContain('toy is halted: claude 2.1.359');
+      expect(asked()).not.toContain(STOP);
+      expect(scene.kinds().slice(length)).toEqual(['state']);
+    },
+  );
+
+  it.each([
+    { mode: 'compact', lines: COMPACT, command: '--bg', stopped: 0 },
+    { mode: 'compact', lines: COMPACT, command: 'stop', stopped: 1 },
+    { mode: 'split', lines: SPLIT, command: '--bg', stopped: 0 },
+  ])(
+    'Given a stall at a $mode boundary, When another start comes while `claude $command` answers, Then the first one throws and does not go on with the run',
+    async ({ lines, command, stopped }) => {
+      // Arrange
+      const sut = start;
+      open(lines);
+      const { end } = await launched(sut);
+      endTurn(1);
+      if (command === '--bg') scene.answerAs('working', NEXT_VERSION);
+      scene.meanwhile(command, {
+        kind: 'start',
+        path: scene.path,
+        origin: 'cli',
+      });
+
+      // Act
+      await lookAfter(STALL_MS);
+      const ended = await end();
+
+      // Assert
+      expect(ended).toBe(TOOK_OVER);
+      expect(asked().filter((words) => words === STOP)).toHaveLength(stopped);
+      expect([launches().length, resumes().length]).toEqual([1, 0]);
+      expect(countOf('status')).toBe(0);
+    },
+  );
+
+  it('Given a stall at a compact boundary, When the run is cut while its session is stopped, Then it is not resumed', async () => {
+    // Arrange
+    const sut = start;
+    open(COMPACT);
+    const { end } = await launched(sut);
+    endTurn(1);
+    const { path } = scene;
+    scene.meanwhile(
+      'stop',
+      { kind: 'blocked', path, item: ITEM, reason: 'cut' },
+      { kind: 'settled', path, stateDir: stateDir() },
+    );
+
+    // Act
+    await lookAfter(STALL_MS);
+    await end();
+
+    // Assert
+    expect(asked()).toEqual([promptOf(ITEM), STOP]);
+  });
+
+  it('Given a stall at a compact boundary, When a status comes while its session is stopped, Then the status wins and it is not resumed', async () => {
+    // Arrange
+    const sut = start;
+    open(COMPACT);
+    const { end } = await launched(sut);
+    endTurn(1);
+    during('stop', `echo 'FINISHED ${PULL_REQUEST}' > '${stateDir()}/status'`);
+
+    // Act
+    await lookAfter(STALL_MS);
+    const ended = await end();
+
+    // Assert
+    expect(ended).toBe('ended');
+    expect(resumes()).toEqual([]);
+    expect(countOf('done')).toBe(1);
+  });
+
+  it('Given a pause during the wait at a compact boundary, When the stall delay is over, Then the session is resumed, and the pause holds at its end', async () => {
+    // Arrange
+    const sut = start;
+    open(COMPACT);
+    const { end } = await launched(sut);
+    endTurn(1);
+    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });
+
+    // Act
+    await lookAfter(STALL_MS);
+    await end();
+
+    // Assert
+    expect(resumes()).toHaveLength(1);
+    expect(countOf('done')).toBe(1);
+    expect(scene.printed().at(-1)).toContain('toy is paused');
+  });
+
   it('Given a pause during the wait at a split boundary, When the stall delay is over, Then the session is stopped, and the next start joins the run', async () => {
     // Arrange
     const sut = start;
```

**8. GREEN** — the check, then a second look at the boundary. Run test/stall.test.ts and test/crash.test.ts: 41 pass.

```diff
diff --git a/src/start.ts b/src/start.ts
index d9a7cbb..33137a6 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -509,6 +509,9 @@ const passStalled = async (
   open: Run,
   listed: ListedSession | undefined,
 ): Promise<void> => {
+  if (stalledNow(run, open, listed) === undefined) return;
+  await refuseFailingCli(run);
+  // The session may have gone on during the check.
   const boundary = stalledNow(run, open, listed);
   if (boundary === undefined) return;
   const pass = boundary.mode === 'split' ? yieldStalled : continueStalled;
```

**9. REFACTOR** — none.

### Gate

```
npx tsc --noEmit
npx biome check src/crash.ts src/session-host.ts src/stall.ts src/start.ts test/crash.test.ts test/stall.test.ts
npx vitest run test/crash.test.ts test/stall.test.ts
```

### Commit

`feat: resume or join a run that stalls at a boundary`

## Part 3 — Read the stall delay of the project

### Context

- `src/stall-delay.ts`, new: four functions, of the shape of src/auto-accept.ts. All internal. Part 4 calls the three on the entries.
- `src/registry.ts`: `stallDelay?` on `Project`, in minutes. A record written before it has none.
- `src/stall.ts`: `stalledBoundary` takes the project. The constant of 5 minutes goes.
- `src/start.ts`: `stalledNow` passes `run.project`. One line.
- `test/stall-delay.test.ts`, new.
- `test/stall.test.ts`: one test more, `launched` takes the start to run, and one call takes the project.

```ts
type Setting = Pick<Project, 'stallDelay'>;
export const isStallDelayEntry = (entry: string): boolean;
export const stallDelayFrom = (entries: readonly string[]): Setting;   // {} with none; the last one wins, each is checked
export const stallDelayOf = (setting: Setting): number;                // in minutes
export const stallDelayEntryOf = (setting: Setting): string;           // stall-delay=5
export const stalledBoundary = (home: string, project: Project, run: Run, listed: ListedSession): Boundary | undefined;
```

| Value | Typed | In the record |
|---|---|---|
| `1` to `9999` | taken | taken |
| `0`, empty, `05`, `5m`, `1.5`, `1e3`, `10000` | `not a number of minutes from 1 to 9999: <entry>` | 5 minutes |
| `null`, `true`, the text `"10"`, a list | | 5 minutes |

- The record is JSON that is read back unchecked. Read as it is, `null` would end the wait at once.
- The start reads the project once, at its launch: a change holds from the next `craftory start`.

### TDD steps

**1. RED** — the setting. Run test/stall-delay.test.ts: the file fails to load, there is no src/stall-delay.ts.

```diff
diff --git a/test/stall-delay.test.ts b/test/stall-delay.test.ts
new file mode 100644
index 0000000..db78af6
--- /dev/null
+++ b/test/stall-delay.test.ts
@@ -0,0 +1,122 @@
+import { describe, expect, it } from 'vitest';
+import type { Project } from '../src/registry.ts';
+import {
+  isStallDelayEntry,
+  stallDelayEntryOf,
+  stallDelayFrom,
+  stallDelayOf,
+} from '../src/stall-delay.ts';
+
+// The record is read back from JSON as it is, so it can hold any value.
+const recorded = (value: unknown): Pick<Project, 'stallDelay'> =>
+  JSON.parse(JSON.stringify({ stallDelay: value }));
+
+describe('isStallDelayEntry', () => {
+  it.each([
+    { entry: 'stall-delay=5', expected: true },
+    { entry: 'stall-delay=', expected: true },
+    { entry: 'stall-delay', expected: false },
+    { entry: 'no-stall-delay=5', expected: false },
+    { entry: 'accept=ask', expected: false },
+  ])(
+    'Given the entry $entry, When it is asked if it sets the stall delay, Then the answer is $expected',
+    ({ entry, expected }) => {
+      // Arrange
+      const sut = isStallDelayEntry;
+
+      // Act
+      const result = sut(entry);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
+describe('stallDelayFrom', () => {
+  it.each([
+    { entries: [], expected: {} },
+    { entries: ['stall-delay=1'], expected: { stallDelay: 1 } },
+    { entries: ['stall-delay=9999'], expected: { stallDelay: 9999 } },
+    {
+      entries: ['stall-delay=10', 'stall-delay=7'],
+      expected: { stallDelay: 7 },
+    },
+  ])(
+    'Given the entries $entries, When they are read, Then the last one holds',
+    ({ entries, expected }) => {
+      // Arrange
+      const sut = stallDelayFrom;
+
+      // Act
+      const result = sut(entries);
+
+      // Assert
+      expect(result).toStrictEqual(expected);
+    },
+  );
+
+  it.each(['0', '', '05', '-5', '5m', ' 5', '1.5', '1e3', '10000'])(
+    'Given the value "%s" before a sound one, When the entries are read, Then it throws and names it',
+    (value) => {
+      // Arrange
+      const sut = stallDelayFrom;
+      const entry = `stall-delay=${value}`;
+
+      // Act / Assert
+      expect(() => sut([entry, 'stall-delay=5'])).toThrow(
+        new Error(`not a number of minutes from 1 to 9999: ${entry}`),
+      );
+    },
+  );
+});
+
+describe('stallDelayOf', () => {
+  it.each([1, 10, 9999])(
+    'Given a record that holds %d, When the stall delay is read, Then it is that number of minutes',
+    (minutes) => {
+      // Arrange
+      const sut = stallDelayOf;
+
+      // Act
+      const result = sut(recorded(minutes));
+
+      // Assert
+      expect(result).toBe(minutes);
+    },
+  );
+
+  it.each([undefined, null, 0, -1, 1.5, 10_000, '10', true, [10], {}])(
+    'Given a record that holds %j, When the stall delay is read, Then it is 5 minutes',
+    (value) => {
+      // Arrange
+      const sut = stallDelayOf;
+
+      // Act
+      const result = sut(recorded(value));
+
+      // Assert
+      expect(result).toBe(5);
+    },
+  );
+});
+
+describe('stallDelayEntryOf', () => {
+  it.each([
+    { setting: {}, expected: 'stall-delay=5' },
+    { setting: { stallDelay: 10 }, expected: 'stall-delay=10' },
+    { setting: recorded(null), expected: 'stall-delay=5' },
+  ])(
+    'Given the setting $setting, When its entry is asked, Then it is $expected',
+    ({ setting, expected }) => {
+      // Arrange
+      const sut = stallDelayEntryOf;
+
+      // Act
+      const result = sut(setting);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
```

**2. GREEN** — run it: 34 pass.

```diff
diff --git a/src/registry.ts b/src/registry.ts
index 4e42f2a..b1ab48a 100644
--- a/src/registry.ts
+++ b/src/registry.ts
@@ -25,6 +25,8 @@ export type Project = {
   readonly autoAccept?: AutoAccept;
   // The records written before there were cut modes have none.
   readonly cutModes?: CutModes;
+  // In minutes. The records written before there was a stall delay have none.
+  readonly stallDelay?: number;
 };
 
 type Registry = Readonly<Record<string, Project>>;
diff --git a/src/stall-delay.ts b/src/stall-delay.ts
new file mode 100644
index 0000000..4913e0d
--- /dev/null
+++ b/src/stall-delay.ts
@@ -0,0 +1,31 @@
+import type { Project } from './registry.ts';
+
+type Setting = Pick<Project, 'stallDelay'>;
+
+const PREFIX = 'stall-delay=';
+const DEFAULT_MINUTES = 5;
+const MINUTES = /^[1-9]\d{0,3}$/;
+
+export const isStallDelayEntry = (entry: string): boolean =>
+  entry.startsWith(PREFIX);
+
+const minutesFrom = (entry: string): number => {
+  const minutes = entry.slice(PREFIX.length);
+  if (MINUTES.test(minutes)) return Number(minutes);
+  throw new Error(`not a number of minutes from 1 to 9999: ${entry}`);
+};
+
+// The last entry wins, and each one is checked.
+export const stallDelayFrom = (entries: readonly string[]): Setting => {
+  const stallDelay = entries.map(minutesFrom).at(-1);
+  return stallDelay === undefined ? {} : { stallDelay };
+};
+
+// In minutes. The record is read back unchecked: a value such as null would end the wait at once.
+export const stallDelayOf = ({ stallDelay }: Setting): number =>
+  typeof stallDelay === 'number' && MINUTES.test(String(stallDelay))
+    ? stallDelay
+    : DEFAULT_MINUTES;
+
+export const stallDelayEntryOf = (setting: Setting): string =>
+  `${PREFIX}${stallDelayOf(setting)}`;
```

**3. RED** — the delay of the record. Run test/stall.test.ts: 2 fail out of 37.

| Test | Why it fails |
|---|---|
| "Given a project whose stall delay is one minute" | `[0, 0]`, not `[0, 1]`: start waits 5 minutes for each project |
| "and an idle session … it is stalled: true" | `stalledBoundary` takes no project yet: its parameters are one place off |

```diff
diff --git a/test/stall.test.ts b/test/stall.test.ts
index 4e473e4..ed3466c 100644
--- a/test/stall.test.ts
+++ b/test/stall.test.ts
@@ -51,7 +51,8 @@ const MESSAGE =
 const proseOf = (session: number): string =>
   `toy-T-001-${session} waits for the owner, its turn ended with no status: claude attach aaaaaaa${session} opens it`;
 const STALL_MS = 300_000;
-const PROSE_MS = 60_000;
+const MINUTE_MS = 60_000;
+const PROSE_MS = MINUTE_MS;
 const LOOK_MS = 5000;
 const NEXT_VERSION = '2.1.359';
 const TOOK_OVER = 'a newer craftory start took over toy';
@@ -133,8 +134,8 @@ describe('a run that stalls at a boundary', () => {
     writeFileSync(recordFile(), linesUpTo(lines));
   };
   // The test moves the clock: `toEnd` would move it too.
-  const launched = async (sut: typeof start) => {
-    const started = sut(scene.run);
+  const launched = async (sut: typeof start, run = scene.run) => {
+    const started = sut(run);
     started.catch(() => undefined);
     await nextPolls(0);
     return { end: () => toEnd(started) };
@@ -208,6 +209,24 @@ describe('a run that stalls at a boundary', () => {
     expect([countOf('done'), countOf('ask')]).toEqual([1, 0]);
   });
 
+  it('Given a project whose stall delay is one minute, When a turn that ended at a recorded compact boundary holds, Then its session is resumed at one minute and not before', async () => {
+    // Arrange
+    const sut = start;
+    open(COMPACT);
+    const project = { ...scene.run.project, stallDelay: 1 };
+    const { end } = await launched(sut, { ...scene.run, project });
+    endTurn(1);
+
+    // Act
+    await lookAfter(MINUTE_MS - 1);
+    const before = resumes().length;
+    await nextPolls(LOOK_MS / POLL_MS);
+
+    // Assert
+    expect([before, resumes().length]).toEqual([0, 1]);
+    await end();
+  });
+
   it('Given a turn that ended at a recorded split boundary, When the stall delay is over, Then the session is stopped and one session joins the run', async () => {
     // Arrange
     const sut = start;
@@ -378,7 +397,7 @@ describe('a run that stalls at a boundary', () => {
       vi.setSystemTime(Date.now() + STALL_MS);
 
       // Act
-      const result = sut(scene.home, atWork(), listed);
+      const result = sut(scene.home, scene.run.project, atWork(), listed);
 
       // Assert
       expect(result !== undefined).toBe(isStalled);
```

**4. GREEN** — run it: 37 pass.

```diff
diff --git a/src/stall.ts b/src/stall.ts
index c8ccc64..3e944a0 100644
--- a/src/stall.ts
+++ b/src/stall.ts
@@ -2,21 +2,23 @@ import { endedTurn, hasHeld } from './asks.ts';
 import { awaitedBoundary, type Boundary } from './boundary.ts';
 import type { Run } from './hand-off.ts';
 import { eventsOf } from './recorder.ts';
+import type { Project } from './registry.ts';
 import { type ListedSession, resumeSession } from './session-host.ts';
+import { stallDelayOf } from './stall-delay.ts';
 
-// A run that a boundary did not stop goes on in less than half a minute.
-const STALL_DELAY_MS = 300_000;
+const MINUTE_MS = 60_000;
 const STALL_MESSAGE =
   'Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.';
 
 // The run record is read last: it takes a call to git and a read of the transcript.
 export const stalledBoundary = (
   home: string,
+  project: Project,
   run: Run,
   listed: ListedSession,
 ): Boundary | undefined =>
   endedTurn(eventsOf(home, run.fullId)).some((ended) =>
-    hasHeld(listed, ended, STALL_DELAY_MS),
+    hasHeld(listed, ended, stallDelayOf(project) * MINUTE_MS),
   )
     ? awaitedBoundary(home, run)
     : undefined;
diff --git a/src/start.ts b/src/start.ts
index 33137a6..37ff101 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -479,7 +479,7 @@ const stalledNow = (
   listed: ListedSession | undefined,
 ): Boundary | undefined =>
   canAsk(run, open, listed)
-    ? stalledBoundary(run.home, open, listed)
+    ? stalledBoundary(run.home, run.project, open, listed)
     : undefined;
 
 // The line is the one of a yield whose status was read: the join follows it.
```

**5. REFACTOR** — none.

### Gate

```
npx tsc --noEmit
npx biome check src/stall-delay.ts src/registry.ts src/stall.ts src/start.ts test/stall-delay.test.ts test/stall.test.ts
npx vitest run test/stall-delay.test.ts test/stall.test.ts
```

### Commit

`feat: read the stall delay from the project record`

## Part 4 — Set the stall delay with policy and init

### Context

- `src/cli.ts`: `USAGE`, `Settings`, `SettledProject`, `isApprovalEntry`, `settingsFrom`, `writePolicy`, `settledBy`, `runPolicy`. As `accept`, printed after the cut modes. `wideningOf` does not change: no yes is asked, in either direction.
- `src/journal.ts`: `stallDelay` on the kind `policy`, always written.
- `src/approvals.ts`: the message of an unknown entry, in `approvalFrom`. One string.
- `test/cli.test.ts`: three new tests, the pattern of the usage, and the printed and journaled entries that change.
- `test/approvals.test.ts`: the same words in its message, for 10 tests.

From Part 3, in src/stall-delay.ts: `isStallDelayEntry`, `stallDelayFrom`, `stallDelayOf`, `stallDelayEntryOf`, and `stallDelay?` on `Project`.

```
$ craftory policy stall-delay=10
…
cut-mode=continue
stall-delay=10
limit: …
applies from the next craftory start
```

- `stallDelay` is written on every `policy` event, 5 when the project holds none, as `autoAccept` is.
- An `init` without the entry leaves the field out of the record, as for `accept`.
- Public: this entry is the only one of the plan. Its surfaces are `USAGE` and the message of `approvalFrom`, both in this part.

### TDD steps

**1. RED** — the entry. Run test/cli.test.ts and test/approvals.test.ts: 45 fail out of 242.

| Tests | Why they fail |
|---|---|
| 10 of test/approvals.test.ts | The message does not name `stall-delay=<minutes>` |
| 24 "craftory runs, Then it throws its usage" | The usage does not name it |
| 8 of `policy` | No `stall-delay=5` is printed, or no `stallDelay` is on the `policy` event |
| "its stall delay is raised", "typed at init" | `not an approval: stall-delay=10`: the entry goes to `approvalsFrom` |
| "a stall delay of zero" | The same refusal, in place of the one on the minutes |

```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index baf6d41..bd51a3d 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, or stall-delay=<minutes>; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index a75cc32..3aadd1b 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -1797,6 +1797,7 @@ describe('craftory', () => {
         ['on-blocked=ask'],
         ['accept=ask'],
         ['cut-mode=continue'],
+        ['stall-delay=5'],
         [LIMIT],
         [CAP_LIMIT],
       ]);
@@ -1834,6 +1835,7 @@ describe('craftory', () => {
           onBlocked: 'ask',
           autoAccept: 'ask',
           cutModes: {},
+          stallDelay: 5,
           origin: 'cli',
           at,
         })),
@@ -1849,6 +1851,7 @@ describe('craftory', () => {
         ['on-blocked=ask'],
         ['accept=ask'],
         ['cut-mode=continue'],
+        ['stall-delay=5'],
         [LIMIT],
         [CAP_LIMIT],
         ['applies from the next craftory start'],
@@ -1921,6 +1924,7 @@ describe('craftory', () => {
           onBlocked: 'ask',
           autoAccept: 'ask',
           cutModes: {},
+          stallDelay: 5,
           origin: 'cli',
           at,
         },
@@ -1942,6 +1946,7 @@ describe('craftory', () => {
         ['on-blocked=ask'],
         ['accept=ask'],
         ['cut-mode=continue'],
+        ['stall-delay=5'],
         [LIMIT],
         [CAP_LIMIT],
       ]);
@@ -1989,6 +1994,7 @@ describe('craftory', () => {
         'on-blocked=ask',
         'accept=ask',
         'cut-mode=continue',
+        'stall-delay=5',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2143,6 +2149,7 @@ describe('craftory', () => {
         'on-blocked=next',
         'accept=ask',
         'cut-mode=continue',
+        'stall-delay=5',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2240,6 +2247,7 @@ describe('craftory', () => {
         'on-blocked=next',
         'accept=always',
         'cut-mode=continue',
+        'stall-delay=5',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2326,6 +2334,7 @@ describe('craftory', () => {
         'cut-mode=compact',
         'cut-mode-T-001=compact',
         'cut-mode-T-002=compact',
+        'stall-delay=5',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2382,6 +2391,66 @@ describe('craftory', () => {
       },
     );
 
+    it('Given a project and no terminal, When its stall delay is raised, another entry is set, then it is lowered, Then no yes is asked, it is kept by the other order, and each one is journaled and printed', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      await sut('policy', 'stall-delay=10');
+      await sut('policy', 'push=never');
+      const kept = recordOf('toy')?.stallDelay;
+      print.mockClear();
+
+      // Act
+      await sut('policy', 'stall-delay=1');
+
+      // Assert
+      expect(kept).toBe(10);
+      expect(recordOf('toy')?.stallDelay).toBe(1);
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', stallDelay: 10 },
+        { kind: 'policy', stallDelay: 10 },
+        { kind: 'policy', stallDelay: 1 },
+      ]);
+      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
+        ...CAP_ENTRIES,
+        'on-blocked=ask',
+        'accept=ask',
+        'cut-mode=continue',
+        'stall-delay=1',
+        LIMIT,
+        CAP_LIMIT,
+        'applies from the next craftory start',
+      ]);
+    });
+
+    it('Given a stall delay typed at init, When the project is registered, Then its record holds it', async () => {
+      // Arrange
+      const sut = invoke;
+
+      // Act
+      await sut(...INIT, '--policy', 'stall-delay=10');
+
+      // Assert
+      expect(recordOf('toy')?.stallDelay).toBe(10);
+    });
+
+    it('Given a terminal and a wider entry then a stall delay of zero, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const before = readProjects(home);
+      const { input, output, questions } = terminal('y');
+      const order = invocation('policy', 'integrate=always', 'stall-delay=0');
+
+      // Act / Assert
+      await expect(sut({ ...order, input, output })).rejects.toThrow(
+        new Error('not a number of minutes from 1 to 9999: stall-delay=0'),
+      );
+      expect(questions).toEqual([]);
+      expect(readProjects(home)).toEqual(before);
+      expect(readdirSync(home)).not.toContain('journal');
+    });
+
     it('Given a directory that is not registered, When its policy is changed, Then it throws and nothing is journaled', async () => {
       // Arrange
       const sut = invoke;
@@ -2860,7 +2929,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
       );
     },
   );
```

**2. GREEN** — run both files: 242 pass.

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 79f2c39..c3eb94f 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, or stall-delay=<minutes>; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/cli.ts b/src/cli.ts
index f017b3c..1cb745c 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -66,6 +66,12 @@ import { type Failure, failuresOf } from './preflight.ts';
 import { printable } from './printable.ts';
 import { type Project, readProjects, registerProject } from './registry.ts';
 import { type Host, orderRetry, type RetryOrder } from './retry.ts';
+import {
+  isStallDelayEntry,
+  stallDelayEntryOf,
+  stallDelayFrom,
+  stallDelayOf,
+} from './stall-delay.ts';
 import { start } from './start.ts';
 import { statusView } from './status-view.ts';
 
@@ -92,7 +98,7 @@ const USAGE = [
   '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
   '                               on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
-  '                               cut-mode-<item>=continue|compact|split]...',
+  '                               cut-mode-<item>=continue|compact|split|stall-delay=<minutes>]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
@@ -102,7 +108,7 @@ const USAGE = [
   '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
   '                        on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
-  '                        cut-mode-<item>=continue|compact|split]...',
+  '                        cut-mode-<item>=continue|compact|split|stall-delay=<minutes>]...',
   '       craftory backlog lint',
   '       craftory preflight',
   '       craftory status',
@@ -132,7 +138,13 @@ const CONFIG_NAME = /^\w[\w-]*$/;
 
 type Settings = Pick<
   Project,
-  'policy' | 'caps' | 'estimates' | 'onBlocked' | 'autoAccept' | 'cutModes'
+  | 'policy'
+  | 'caps'
+  | 'estimates'
+  | 'onBlocked'
+  | 'autoAccept'
+  | 'cutModes'
+  | 'stallDelay'
 >;
 type SettledProject = Project & {
   readonly caps: Partial<Caps>;
@@ -140,6 +152,7 @@ type SettledProject = Project & {
   readonly onBlocked: OnBlocked;
   readonly autoAccept: AutoAccept;
   readonly cutModes: CutModes;
+  readonly stallDelay: number;
 };
 
 const isApprovalEntry = (entry: string): boolean =>
@@ -147,7 +160,8 @@ const isApprovalEntry = (entry: string): boolean =>
   !isEstimateEntry(entry) &&
   !isOnBlockedEntry(entry) &&
   !isAutoAcceptEntry(entry) &&
-  !isCutModeEntry(entry);
+  !isCutModeEntry(entry) &&
+  !isStallDelayEntry(entry);
 
 const settingsFrom = (entries: readonly string[]): Settings => ({
   policy: approvalsFrom(entries.filter(isApprovalEntry)),
@@ -156,6 +170,7 @@ const settingsFrom = (entries: readonly string[]): Settings => ({
   ...onBlockedFrom(entries.filter(isOnBlockedEntry)),
   ...autoAcceptFrom(entries.filter(isAutoAcceptEntry)),
   cutModes: cutModesFrom(entries.filter(isCutModeEntry)),
+  ...stallDelayFrom(entries.filter(isStallDelayEntry)),
 });
 
 const projectFrom = (args: readonly string[], directory: string): Project => {
@@ -404,8 +419,8 @@ const orderPause = async (
 };
 
 const writePolicy = (home: string, project: SettledProject): void => {
-  const { path, policy, caps, estimates, onBlocked, autoAccept, cutModes } =
-    project;
+  const { path, policy, caps, estimates } = project;
+  const { onBlocked, autoAccept, cutModes, stallDelay } = project;
   registerProject(home, project);
   appendEvent(journalPath(home), {
     kind: 'policy',
@@ -416,6 +431,7 @@ const writePolicy = (home: string, project: SettledProject): void => {
     onBlocked,
     autoAccept,
     cutModes,
+    stallDelay,
     origin: 'cli',
   });
 };
@@ -428,6 +444,7 @@ const settledBy = (project: Project, given: Settings): SettledProject => ({
   onBlocked: given.onBlocked ?? onBlockedOf(project),
   autoAccept: given.autoAccept ?? autoAcceptOf(project),
   cutModes: { ...project.cutModes, ...given.cutModes },
+  stallDelay: given.stallDelay ?? stallDelayOf(project),
 });
 
 const setPolicy = async (
@@ -458,6 +475,7 @@ const runPolicy = async (
     onBlockedEntryOf(project),
     autoAcceptEntryOf(project),
     ...cutModeEntriesOf(project),
+    stallDelayEntryOf(project),
   ];
   for (const entry of shown) console.log(entry);
   console.log(LIMIT);
diff --git a/src/journal.ts b/src/journal.ts
index 8a7203d..d242136 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -173,6 +173,8 @@ export type Transition =
       readonly onBlocked: OnBlocked;
       readonly autoAccept: AutoAccept;
       readonly cutModes: CutModes;
+      // In minutes.
+      readonly stallDelay: number;
       readonly origin: Origin;
     }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
```

**3. REFACTOR** — none.

### Gate

```
npx tsc --noEmit
npx biome check src/cli.ts src/journal.ts src/approvals.ts test/cli.test.ts test/approvals.test.ts
npx vitest run test/cli.test.ts test/approvals.test.ts
```

### Commit

`feat: set the stall delay with policy and init`
