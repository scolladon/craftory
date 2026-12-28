# Plan — status-view

> Source: design doc `docs/design/status-view.md` · Rulings `R-295 to R-305`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Six parts, one after the other, in one working tree and one PR.

```
 Part 1  run-record.ts, askLine ──────────┐
 Part 2  age.ts, session-state.ts ────────┤ queries, nothing new is printed     R3, R7
 Part 3  backlog-record.ts ─► start journals the `backlog` line                 R8
 Part 4  LOOK_BRANCH ─► backlog lint leaves the ref of start alone              R2
 Part 5  status-view.ts ─► state or next item, stopped, estimates, counts       R4, R5, R6, R7
 Part 6  the open run in the view ─► `craftory status` prints it                R1, R2, R3
```

The command comes last: no commit offers a `craftory status` that leaves out the open run.
Until then the new exports have no caller but their tests and the later parts.

All six were built in this order in a throwaway copy, with the stubs. Each red below was seen there. The last tree passes the
type check, the lint and the whole suite: 2,415 tests.

Two files come in two parts each. src/start.ts: Part 1 only takes the words of an ask out of it, Part 3 adds the journal line. Before
that move the line would make the file grow. src/cli.ts and its test: Part 4 is a fix that stands alone, Part 6 adds the command.
Merged, either pair goes over the ceiling of 6 files.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does.
- Functions under 20 lines, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or the sibling checkouts.
- The gate runs its three commands at the same time, in one Bash call, with a timeout of 600,000 ms. Send its output to a file, and read back what matters.
- Never run the full `npm test` nor the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the PRD or the other docs.
- src/processes.ts is not touched. src/start.ts has 672 lines before Part 1, 660 after it, 663 after Part 3.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The commands
are the public surface: `craftory status` is new in Part 6, and `USAGE` in src/cli.ts is its only document. The guard already
denies each command of craftory in a session: src/guard.ts does not change.

Lessons, in docs/lessons: 001 (read the run again after a wait), 002 (an order that works in its state), 003 (one word in a
launched prompt: nothing here launches one, no change), 007 (match a recorded line), 008 (the unknown is said, not guessed).

Four points where the code is more precise than the design:

| Point | Rule | Why |
|---|---|---|
| A blocked item that a retry builds again | Its run is open: it is not in the stopped items | A `retry` line gives no new standing. The view would say `is building T-001` and `T-001 is blocked` at once |
| `claude attach` on the session line | Only when the session is alive | On a dead one start resumes it, and an unlisted one may not open. The `silence` line says what helps at the resume limit |
| The spend of a launch with no session line | `at least 0 of … tokens` | No row was read: a bare 0 would be a guess |
| `StandingEvent` of src/scope.ts | Stays private | The view narrows the events by their kind |

Words: a run is **open** until a `status`, `blocked`, `capped` or `halted` line closes it. A hand-off is **settled** once its
`settled` line is there. `HandOff` may have no session line yet; a `Run` has one, with its `shortId` and its `fullId`.

## Part 1 — Read the run record of craft, and share the words of an ask

### Context

- `src/run-record.ts`, new: `runRecord(home, run): string | undefined` and `phaseIn(record): string | undefined`.
- `src/boundary.ts`: `isAtBoundary(home, run)` reads through `runRecord`. Its signature does not change.
- `src/asks.ts`: `WAITS` and `askLine` come from src/start.ts; `askLine` is exported.
- `src/start.ts`: the two leave, and `askLine` is imported.
- `test/run-record.test.ts`, new.

```ts
runRecord(home: string, run: Pick<Run, 'path' | 'fullId' | 'at'>): string | undefined
phaseIn(record: string): string | undefined
askLine(run: Pick<Run, 'name' | 'shortId'>, ask: Ask): string   // the text does not change
```

- The record is `<git common dir>/craft-runs/<run id>.md`. `runIdIfAny` (src/craft.ts) finds the run id in the transcript.
- Lesson 007: the phase is matched on the whole recorded line. The recorded record is line 10 of
  docs/probes/PB12/steps.jsonl, under `ledgers['capitalize-text.md']`. In it `workspace PHASE-DONE(workspace)` comes after
  `planning` started: the second word of the last line is not the phase.
- A record that is a directory, a pipe, a link or unreadable gives undefined, as before: test/boundary.test.ts holds these cases.
- No new constant or type is public. `phaseIn` has no caller before Part 6.

### TDD steps

**1. RED** — test/run-record.test.ts. Run it: the file fails, `Cannot find module '../src/run-record.ts'`.

```diff
diff --git a/test/run-record.test.ts b/test/run-record.test.ts
new file mode 100644
index 0000000..c6ce962
--- /dev/null
+++ b/test/run-record.test.ts
@@ -0,0 +1,94 @@
+import { readFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { describe, expect, it } from 'vitest';
+import { phaseIn } from '../src/run-record.ts';
+
+const STEPS = join(
+  import.meta.dirname,
+  '..',
+  'docs',
+  'probes',
+  'PB12',
+  'steps.jsonl',
+);
+const LEFT_BY_RUN = 10;
+// The recorded run record of craft.
+const RECORD: string = JSON.parse(
+  readFileSync(STEPS, 'utf8').split('\n')[LEFT_BY_RUN - 1] ?? '',
+).ledgers['capitalize-text.md'];
+const cutBefore = (text: string): string => {
+  const index = RECORD.indexOf(text);
+  if (index === -1) throw new Error(`no recorded line holds ${text}`);
+  return RECORD.slice(0, RECORD.lastIndexOf('\n', index) + 1);
+};
+const START = 'toy-1 design PHASE-START(design): 2026-12-22T21:43:39Z\n';
+
+describe('phaseIn', () => {
+  it.each([
+    { given: 'whole', record: RECORD, expected: 'propose' },
+    {
+      given: 'cut before the implementation ends',
+      record: cutBefore(' PHASE-DONE(implementation)'),
+      expected: 'implementation',
+    },
+    {
+      given: 'cut before the implementation starts',
+      record: cutBefore(' PHASE-START(implementation)'),
+      expected: 'planning',
+    },
+  ])(
+    'Given the recorded run record $given, When its phase is read, Then it is $expected',
+    ({ record, expected }) => {
+      // Arrange
+      const sut = phaseIn;
+
+      // Act
+      const result = sut(record);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+
+  it.each([
+    {
+      given: 'the start of a phase told in a note',
+      line: 'toy-1 build NOTE: then PHASE-START(build): 2026-12-22T21:44:47Z',
+    },
+    {
+      given: 'a start whose two names differ',
+      line: 'toy-1 build PHASE-START(verify): 2026-12-22T21:44:47Z',
+    },
+    {
+      given: 'a start with more words after its time',
+      line: 'toy-1 build PHASE-START(build): 2026-12-22T21:44:47Z again',
+    },
+    {
+      given: 'a phase that ended',
+      line: 'toy-1 build PHASE-DONE(build): all green',
+    },
+  ])(
+    'Given $given as the last line, When the phase is read, Then it is the one that started before',
+    ({ line }) => {
+      // Arrange
+      const sut = phaseIn;
+
+      // Act
+      const result = sut(`${START}${line}\n`);
+
+      // Assert
+      expect(result).toBe('design');
+    },
+  );
+
+  it('Given a record where no phase started, When the phase is read, Then there is none', () => {
+    // Arrange
+    const sut = phaseIn;
+
+    // Act
+    const result = sut('toy-1 workspace NOTE: opened\n');
+
+    // Assert
+    expect(result).toBeUndefined();
+  });
+});
```

**1. GREEN** — the record is read in a file of its own, and the boundary uses it.

```diff
diff --git a/src/boundary.ts b/src/boundary.ts
index 511ad30..6f001f9 100644
--- a/src/boundary.ts
+++ b/src/boundary.ts
@@ -1,42 +1,11 @@
-import { execFileSync } from 'node:child_process';
-import { lstatSync, readFileSync } from 'node:fs';
-import { join } from 'node:path';
-import { runIdIfAny } from './craft.ts';
 import type { Run } from './hand-off.ts';
+import { runRecord } from './run-record.ts';
 
-const COMMON_DIRECTORY = [
-  'rev-parse',
-  '--path-format=absolute',
-  '--git-common-dir',
-];
-const RECORDS_DIRECTORY = 'craft-runs';
 // The last line of the record. Each line opens with the run id and the phase that wrote it.
 const PENDING = /\n\S+ \S+ BOUNDARY\([a-z][a-z0-9-]*\): (?:compact|split)\n$/;
 
-const recordOf = (checkout: string, runId: string): string => {
-  const directory = execFileSync('git', COMMON_DIRECTORY, {
-    cwd: checkout,
-    encoding: 'utf8',
-  }).trimEnd();
-  return join(directory, RECORDS_DIRECTORY, `${runId}.md`);
-};
-
-// craft removes the record of a run that it closed. A read of a pipe may never end.
-const endsAtBoundary = (record: string): boolean => {
-  try {
-    return (
-      lstatSync(record).isFile() && PENDING.test(readFileSync(record, 'utf8'))
-    );
-  } catch {
-    // A record that is gone or unreadable shows no boundary: the owner is then told of the wait.
-    return false;
-  }
-};
-
+// With no record there is no sign of a boundary: the owner is then told of the wait.
 export const isAtBoundary = (
   home: string,
   run: Pick<Run, 'path' | 'fullId' | 'at'>,
-): boolean => {
-  const runId = runIdIfAny(home, run);
-  return runId !== undefined && endsAtBoundary(recordOf(run.path, runId));
-};
+): boolean => PENDING.test(runRecord(home, run) ?? '');
diff --git a/src/run-record.ts b/src/run-record.ts
new file mode 100644
index 0000000..cfbbf6e
--- /dev/null
+++ b/src/run-record.ts
@@ -0,0 +1,43 @@
+import { execFileSync } from 'node:child_process';
+import { lstatSync, readFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { runIdIfAny } from './craft.ts';
+import type { Run } from './hand-off.ts';
+
+const COMMON_DIRECTORY = [
+  'rev-parse',
+  '--path-format=absolute',
+  '--git-common-dir',
+];
+const RECORDS_DIRECTORY = 'craft-runs';
+// Each line opens with the run id and the phase that wrote it. A phase can end after another one began.
+const PHASE_START = /^\S+ ([a-z][a-z0-9-]*) PHASE-START\(\1\): \S+$/gm;
+
+const recordFile = (checkout: string, runId: string): string => {
+  const directory = execFileSync('git', COMMON_DIRECTORY, {
+    cwd: checkout,
+    encoding: 'utf8',
+  }).trimEnd();
+  return join(directory, RECORDS_DIRECTORY, `${runId}.md`);
+};
+
+// craft removes the record of a run that it closed. A read of a pipe may never end.
+const textOf = (file: string): string | undefined => {
+  try {
+    return lstatSync(file).isFile() ? readFileSync(file, 'utf8') : undefined;
+  } catch {
+    // A record that is gone or unreadable says nothing of its run.
+    return undefined;
+  }
+};
+
+export const runRecord = (
+  home: string,
+  run: Pick<Run, 'path' | 'fullId' | 'at'>,
+): string | undefined => {
+  const runId = runIdIfAny(home, run);
+  return runId === undefined ? undefined : textOf(recordFile(run.path, runId));
+};
+
+export const phaseIn = (record: string): string | undefined =>
+  [...record.matchAll(PHASE_START)].at(-1)?.[1];
```

GUARD: test/boundary.test.ts passes before and after, unchanged. It fails if a record that cannot be read shows a boundary.

**2. REFACTOR** — move `WAITS` and `askLine`. The bytes of the text do not change.

```diff
diff --git a/src/asks.ts b/src/asks.ts
index bd7fec8..bfac025 100644
--- a/src/asks.ts
+++ b/src/asks.ts
@@ -17,6 +17,7 @@ export type AskKind =
 export type Ask = { readonly ask: AskKind; readonly since: string };
 
 type AskedRun = Pick<Run, 'path' | 'fullId' | 'at'>;
+type NamedRun = Pick<Run, 'name' | 'shortId'>;
 
 const QUESTION_TOOL = 'AskUserQuestion';
 
@@ -35,6 +36,14 @@ const PROMPTS_WITH_EVENT = ['input needed', 'permission prompt'];
 const IDLE = 'idle';
 // A turn that ends at a boundary goes on by itself in less.
 const PROSE_DELAY_MS = 60_000;
+const WAITS: Readonly<Record<AskKind, string>> = {
+  question: 'waits for the owner on a question',
+  permission: 'waits for the owner on a permission prompt',
+  sandbox: 'waits for the owner on a sandbox request',
+  dialog: 'waits for the owner on an open dialog',
+  // It can be a question or a stall: the state is the same.
+  prose: 'waits for the owner, its turn ended with no status',
+};
 
 // An answered question ends with the answers added to its input.
 const endsCall = (request: HookPayload, later: HookPayload): boolean =>
@@ -137,3 +146,6 @@ export const recordAsks = (
     if (isDue(home, run, listed, ask))
       appendEvent(journal, { kind: 'ask', path, fullId, ...ask });
 };
+
+export const askLine = ({ name, shortId }: NamedRun, { ask }: Ask): string =>
+  `${name} ${WAITS[ask]}: claude attach ${shortId} opens it`;
diff --git a/src/start.ts b/src/start.ts
index dfcbfcd..785d1b3 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,4 +1,4 @@
-import { type Ask, type AskKind, pendingAsks, recordAsks } from './asks.ts';
+import { askLine, pendingAsks, recordAsks } from './asks.ts';
 import { readItems } from './backlog.ts';
 import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
 import { capsOf } from './caps.ts';
@@ -136,15 +136,6 @@ const POLLS_PER_LOOK = 5;
 const LOOK_INTERVAL_MS = POLLS_PER_LOOK * POLL_INTERVAL_MS;
 const MERGE_POLL_INTERVAL_MS = 60_000;
 
-const WAITS: Readonly<Record<AskKind, string>> = {
-  question: 'waits for the owner on a question',
-  permission: 'waits for the owner on a permission prompt',
-  sandbox: 'waits for the owner on a sandbox request',
-  dialog: 'waits for the owner on an open dialog',
-  // It can be a question or a stall: the state is the same.
-  prose: 'waits for the owner, its turn ended with no status',
-};
-
 const deliveryOutcome = (
   gh: string,
   { path, item, url }: Delivery,
@@ -427,9 +418,6 @@ const canAsk = (
 ): listed is ListedSession =>
   livenessOf(listed) === 'alive' && silentRun(run, open.stateDir) !== undefined;
 
-const askLine = ({ name, shortId }: Run, { ask }: Ask): string =>
-  `${name} ${WAITS[ask]}: claude attach ${shortId} opens it`;
-
 const tellLook = (
   run: Ordered,
   open: Run,
```

GUARD: test/asks.test.ts, and test/start.test.ts with its printed `waits for the owner on a question` lines, pass before and after, unchanged.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx --no-install vitest run test/run-record.test.ts test/boundary.test.ts test/asks.test.ts test/start.test.ts & c=$!; wait $a && wait $b && wait $c
```

### Commit

`refactor: read the run record of craft in one place`

## Part 2 — Tell the state of a session, and since when

### Context

- `src/age.ts`, new: `ageOf(since: string): string`.
- `src/session-state.ts`, new: `sessionStateOf(listed, { events, asks }): SessionState`.
- `src/recorder.ts`: `mainThreadOf`, taken out of `lastOfMainThread`, whose result does not change.
- `src/session-host.ts`: `listedSessions(claude)` gets `export`. Part 6 needs the whole listing before it reads the journal.
- `test/age.test.ts` and `test/session-state.test.ts`, new.

```ts
type SessionState = { readonly state: string; readonly since: string | undefined }
sessionStateOf(listed: ListedSession | undefined, read: { events: readonly RecordedEvent[]; asks: readonly Ask[] }): SessionState
mainThreadOf(events: readonly RecordedEvent[]): readonly RecordedEvent[]
```

| Listing | `state` | `since` |
|---|---|---|
| `status: waiting` | `waiting (<waitingFor>)`, or `waiting` | the first ask given |
| `status: busy` | `busy` | the first event of the main thread after its last `Stop` or `SessionEnd` |
| `status: idle` | `idle` | the last event of the main thread, when it is a `Stop` or a `SessionEnd` |
| a pid, no status | `alive` | undefined |
| no pid | `dead` | the last recorded event |
| undefined | `unknown` | undefined |
| another word | that word | undefined |

- Lesson 008: a time that the events do not give is undefined. The caller then leaves it out.
- The words of the listing are the text of another program: they go through `printable` (src/printable.ts).
- docs/probes/PB2/events-manual.jsonl has 25 events of one session. It writes the time as `ms`, not `at`.

### TDD steps

**1. RED** — test/age.test.ts. Run it: the file fails, `Cannot find module '../src/age.ts'`.

```diff
diff --git a/test/age.test.ts b/test/age.test.ts
new file mode 100644
index 0000000..b063d4c
--- /dev/null
+++ b/test/age.test.ts
@@ -0,0 +1,43 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { ageOf } from '../src/age.ts';
+
+const NOW = '2026-12-28T12:00:00.000Z';
+const SECOND_MS = 1000;
+const MINUTE_MS = 60 * SECOND_MS;
+
+describe('ageOf', () => {
+  beforeEach(() => {
+    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
+  });
+
+  afterEach(() => {
+    vi.useRealTimers();
+  });
+
+  it.each([
+    { given: '59 s', elapsed: 59 * SECOND_MS, expected: 'less than 1 min' },
+    { given: '1 min', elapsed: MINUTE_MS, expected: '1 min' },
+    { given: '119 s', elapsed: 119 * SECOND_MS, expected: '1 min' },
+    { given: '59 min', elapsed: 59 * MINUTE_MS, expected: '59 min' },
+    { given: '60 min', elapsed: 60 * MINUTE_MS, expected: '1 h 0 min' },
+    { given: '184 min', elapsed: 184 * MINUTE_MS, expected: '3 h 4 min' },
+    {
+      given: 'a time still to come',
+      elapsed: -MINUTE_MS,
+      expected: 'less than 1 min',
+    },
+  ])(
+    'Given $given, When the age is read, Then it is $expected',
+    ({ elapsed, expected }) => {
+      // Arrange
+      const sut = ageOf;
+      const since = new Date(Date.parse(NOW) - elapsed).toISOString();
+
+      // Act
+      const result = sut(since);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
```

**1. GREEN**

```diff
diff --git a/src/age.ts b/src/age.ts
new file mode 100644
index 0000000..f46d841
--- /dev/null
+++ b/src/age.ts
@@ -0,0 +1,11 @@
+const MS_PER_MINUTE = 60_000;
+const MINUTES_PER_HOUR = 60;
+
+export const ageOf = (since: string): string => {
+  const elapsed = Date.now() - Date.parse(since);
+  const minutes = Math.floor(elapsed / MS_PER_MINUTE);
+  if (minutes < 1) return 'less than 1 min';
+  if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
+  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
+  return `${hours} h ${minutes % MINUTES_PER_HOUR} min`;
+};
```

**2. RED** — test/session-state.test.ts. Run it: the file fails, `Cannot find module '../src/session-state.ts'`.

```diff
diff --git a/test/session-state.test.ts b/test/session-state.test.ts
new file mode 100644
index 0000000..92306e7
--- /dev/null
+++ b/test/session-state.test.ts
@@ -0,0 +1,163 @@
+import { readFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { describe, expect, it } from 'vitest';
+import type { Ask } from '../src/asks.ts';
+import type { RecordedEvent } from '../src/recorder.ts';
+import type { ListedSession } from '../src/session-host.ts';
+import { sessionStateOf } from '../src/session-state.ts';
+
+const MANUAL = join(
+  import.meta.dirname,
+  '..',
+  'docs',
+  'probes',
+  'PB2',
+  'events-manual.jsonl',
+);
+// This probe wrote the time of an event as `ms`.
+const RECORDED: readonly RecordedEvent[] = readFileSync(MANUAL, 'utf8')
+  .trimEnd()
+  .split('\n')
+  .map((line) => JSON.parse(line))
+  .map(({ ms, payload }) => ({ at: new Date(ms).toISOString(), payload }));
+const upTo = (name: string): readonly RecordedEvent[] => {
+  const index = RECORDED.findIndex(
+    ({ payload }) => payload.hook_event_name === name,
+  );
+  if (index === -1) throw new Error(`no recorded event is ${name}`);
+  return RECORDED.slice(0, index + 1);
+};
+const built = (
+  at: string,
+  name: string,
+  fields: Readonly<Record<string, unknown>> = {},
+): RecordedEvent => ({ at, payload: { hook_event_name: name, ...fields } });
+
+const FIRST_AT = '2026-12-20T23:23:51.965Z';
+const STOP_AT = '2026-12-20T23:24:46.101Z';
+const SUBAGENT_STOP_AT = '2026-12-20T23:24:47.047Z';
+const END_AT = '2026-12-20T23:26:45.180Z';
+const LATER = '2026-12-20T23:27:00.000Z';
+const LATEST = '2026-12-20T23:28:00.000Z';
+const ASKS: readonly Ask[] = [
+  { ask: 'question', since: '2026-12-20T23:23:55.117Z' },
+  { ask: 'permission', since: '2026-12-20T23:24:29.833Z' },
+];
+const alive = (fields: Partial<ListedSession>): ListedSession => ({
+  pid: 4343,
+  ...fields,
+});
+
+describe('sessionStateOf', () => {
+  it.each([
+    {
+      given: 'a session that waits, with two pending asks',
+      listed: alive({ status: 'waiting', waitingFor: 'input needed' }),
+      asks: ASKS,
+      expected: {
+        state: 'waiting (input needed)',
+        since: '2026-12-20T23:23:55.117Z',
+      },
+    },
+    {
+      given: 'a session that waits, with no ask in the journal',
+      listed: alive({ status: 'waiting', waitingFor: 'input needed' }),
+      expected: { state: 'waiting (input needed)', since: undefined },
+    },
+    {
+      given: 'a session that waits for nothing named',
+      listed: alive({ status: 'waiting' }),
+      expected: { state: 'waiting', since: undefined },
+    },
+    {
+      given: 'a prompt with control characters',
+      listed: alive({ status: 'waiting', waitingFor: 'a\u001b[2Jb' }),
+      expected: { state: 'waiting (a [2Jb)', since: undefined },
+    },
+    {
+      given: 'a busy session in its first turn',
+      listed: alive({ status: 'busy' }),
+      events: upTo('PostToolBatch'),
+      expected: { state: 'busy', since: FIRST_AT },
+    },
+    {
+      given: 'a busy session that began a turn after another one',
+      listed: alive({ status: 'busy' }),
+      events: [
+        ...upTo('SubagentStop'),
+        built(LATER, 'UserPromptSubmit'),
+        built(LATEST, 'PreToolUse'),
+      ],
+      expected: { state: 'busy', since: LATER },
+    },
+    {
+      given: 'a busy session whose last event ended a turn',
+      listed: alive({ status: 'busy' }),
+      events: upTo('Stop'),
+      expected: { state: 'busy', since: undefined },
+    },
+    {
+      given: 'an idle session after the end of a sub-agent',
+      listed: alive({ status: 'idle' }),
+      events: upTo('SubagentStop'),
+      expected: { state: 'idle', since: STOP_AT },
+    },
+    {
+      given: 'an idle session that was closed',
+      listed: alive({ status: 'idle' }),
+      events: RECORDED,
+      expected: { state: 'idle', since: END_AT },
+    },
+    {
+      given: 'an idle session whose last event ended no turn',
+      listed: alive({ status: 'idle' }),
+      events: upTo('UserPromptSubmit'),
+      expected: { state: 'idle', since: undefined },
+    },
+    {
+      given: 'an idle session with no event',
+      listed: alive({ status: 'idle' }),
+      events: [],
+      expected: { state: 'idle', since: undefined },
+    },
+    {
+      given: 'a session with a process and no status',
+      listed: alive({}),
+      expected: { state: 'alive', since: undefined },
+    },
+    {
+      given: 'a word nobody knows',
+      listed: alive({ status: 'napping\u001b[2J' }),
+      expected: { state: 'napping [2J', since: undefined },
+    },
+    {
+      given: 'a session with no process',
+      listed: { status: 'idle' },
+      events: upTo('SubagentStop'),
+      expected: { state: 'dead', since: SUBAGENT_STOP_AT },
+    },
+    {
+      given: 'a session with no process and no event',
+      listed: {},
+      events: [],
+      expected: { state: 'dead', since: undefined },
+    },
+    {
+      given: 'a session that the listing does not show',
+      listed: undefined,
+      expected: { state: 'unknown', since: undefined },
+    },
+  ])(
+    'Given $given, When its state is read, Then it is $expected.state since $expected.since',
+    ({ listed, events = RECORDED, asks = [], expected }) => {
+      // Arrange
+      const sut = sessionStateOf;
+
+      // Act
+      const result = sut(listed, { events, asks });
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
```

**2. GREEN**

```diff
diff --git a/src/recorder.ts b/src/recorder.ts
index 6441ba2..5b83c33 100644
--- a/src/recorder.ts
+++ b/src/recorder.ts
@@ -84,17 +84,22 @@ export const isCompaction = ({
 }: HookPayload): boolean =>
   hook_event_name === 'SessionStart' && source === COMPACTION;
 
-// Where the main thread stands. A notification only tells of a wait, and a compaction ends none: nothing went on.
-export const lastOfMainThread = (
+// A notification only tells of a wait, and a compaction ends none: nothing went on.
+export const mainThreadOf = (
   events: readonly RecordedEvent[],
-): RecordedEvent | undefined =>
-  events.findLast(
+): readonly RecordedEvent[] =>
+  events.filter(
     ({ payload }) =>
       payload.agent_id === undefined &&
       payload.hook_event_name !== NOTIFICATION &&
       !isCompaction(payload),
   );
 
+// Where the main thread stands.
+export const lastOfMainThread = (
+  events: readonly RecordedEvent[],
+): RecordedEvent | undefined => mainThreadOf(events).at(-1);
+
 // By session id. A session that enters a worktree takes its transcript along: only its last event has the path.
 export const transcriptsIn = (
   home: string,
diff --git a/src/session-host.ts b/src/session-host.ts
index 8d5f543..e39b4b2 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -113,7 +113,7 @@ const fullIdOf = (launch: Launch, shortId: string): string => {
 };
 
 // The listing at times prints nothing while the session lives.
-const listedSessions = (
+export const listedSessions = (
   claude: string,
 ): readonly ListedSession[] | undefined => {
   const { stdout } = spawnSync(claude, LISTING, { encoding: 'utf8' });
diff --git a/src/session-state.ts b/src/session-state.ts
new file mode 100644
index 0000000..c525ef5
--- /dev/null
+++ b/src/session-state.ts
@@ -0,0 +1,56 @@
+import type { Ask } from './asks.ts';
+import { printable } from './printable.ts';
+import { mainThreadOf, type RecordedEvent } from './recorder.ts';
+import { type ListedSession, livenessOf } from './session-host.ts';
+
+export type SessionState = {
+  readonly state: string;
+  // Undefined when nothing recorded says it: the listing gives no time.
+  readonly since: string | undefined;
+};
+
+type Read = {
+  readonly events: readonly RecordedEvent[];
+  readonly asks: readonly Ask[];
+};
+
+const TURN_ENDS: readonly unknown[] = ['Stop', 'SessionEnd'];
+
+const endsTurn = ({ payload }: RecordedEvent): boolean =>
+  TURN_ENDS.includes(payload.hook_event_name);
+
+const busySince = (events: readonly RecordedEvent[]): string | undefined => {
+  const main = mainThreadOf(events);
+  return main[main.findLastIndex(endsTurn) + 1]?.at;
+};
+
+const idleSince = (events: readonly RecordedEvent[]): string | undefined => {
+  const last = mainThreadOf(events).at(-1);
+  return last !== undefined && endsTurn(last) ? last.at : undefined;
+};
+
+const waitingState = ({ waitingFor }: ListedSession): string =>
+  waitingFor === undefined ? 'waiting' : `waiting (${printable(waitingFor)})`;
+
+const aliveState = (
+  listed: ListedSession,
+  { events, asks }: Read,
+): SessionState => {
+  const { status } = listed;
+  if (status === undefined) return { state: 'alive', since: undefined };
+  if (status === 'waiting')
+    return { state: waitingState(listed), since: asks[0]?.since };
+  if (status === 'busy') return { state: status, since: busySince(events) };
+  if (status === 'idle') return { state: status, since: idleSince(events) };
+  return { state: printable(status), since: undefined };
+};
+
+export const sessionStateOf = (
+  listed: ListedSession | undefined,
+  read: Read,
+): SessionState => {
+  if (listed === undefined) return { state: 'unknown', since: undefined };
+  if (livenessOf(listed) === 'dead')
+    return { state: 'dead', since: read.events.at(-1)?.at };
+  return aliveState(listed, read);
+};
```

GUARD: test/recorder.test.ts, test/silence.test.ts and test/asks.test.ts read `lastOfMainThread`. They pass before and after, unchanged.

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx --no-install vitest run test/age.test.ts test/session-state.test.ts test/recorder.test.ts test/silence.test.ts test/asks.test.ts test/session-host.test.ts & c=$!; wait $a && wait $b && wait $c
```

### Commit

`feat: read the state of a session and the time it has lasted`

## Part 3 — Journal the ids that appear in the backlog, and the ids ticked

### Context

- `src/backlog-record.ts`, new: `recordBacklog(home: string, scope: Scope): void`.
- `src/journal.ts`: the `backlog` kind of `Transition`: `path`, `appeared`, `ticked`.
- `src/start.ts`: one call after each of the two `freshScope`, in `buildFrom` and in `start`. Three lines more.
- `test/backlog-record.test.ts`, new. `test/loop.test.ts`: a new block.
- Eleven more test files that list the exact lines of a journal: the table below. They change by one mechanical diff, given in
  step 2. That is why this part has more files than the others: the line and its lists cannot be in two green commits.

- `Scope` (src/scheduler.ts) is `{ events, path, items }`. `freshScope` fetches, then reads the journal: the events are fresh.
- The line is compared with all the `backlog` lines of the same path. Nothing new: no line. The first line holds every id.
- Lesson 001: the end of a run that a second start adopted goes through the same two calls, so its lines are the same.
- No reader of the journal takes the new line for something else: `refuseHeldBack` looks for a pause, a park or a skip only.
- No election code changes: an id with no order is `proposed`, and `openItems` keeps the accepted ones.
- Do not filter the line out in test/scene.ts: it would hide it from the tests that must see it.

The 80 existing tests that fail with the line, and what the diff of step 2 does to each:

| File, in test/ | Tests | Change |
|---|---|---|
| start.test.ts | 18: `turn ends with no status`; `an item of toy that is building` ×2; `an item accepted while another builds` ×2; `an election journaled while an item builds`; `a session line written with no path`; `a launch that was refused`; `a run that ends with` ×6; `an empty listing`, `a dead session` for two looks; `a recorded question with no answer`; `a process left by the run` | `backlog` after the first `start`; after `settled` for the line with no path; each `slice` one further |
| estimate.test.ts | 24: the median; killed at `estimate`, `launch` or `state` ×7; the default or the cap changed ×2; estimates always approved ×2; another start, a pause, a park or a skip while a setting is read ×9; a start that an order ended ×2; a run launched with no estimate | the list; the cuts one line further; the line to follow is `backlog`, not `start` |
| item-cap.test.ts | 11: over its cap; the status wins ×2; a broken line ×2; killed at `stop`, `capped`, `settled` ×6 | the lists, the slices, the cuts |
| cleanup.test.ts | 8: one system session; killed at a line of a merge ×7 | the list, the cuts |
| cli-check.test.ts | 5: `Given a CLI that …, When start is called` | the list |
| loop.test.ts | 4: three accepted items; a pull request still open; a session that cannot be stopped; a blocked line that closes its run | the lists; a second line where the run ticked an item |
| changed-hook-copy.test.ts | 3: a copy that changed while craftory was dead ×2; paused now | the cut one line further, `kindsAfter(7)` |
| hand-off.test.ts | 3: an elected item not launched yet; another start that goes on ×2 | `HAND_OFF_LINES` 13, `ELECTION_LINE` 10, the lists |
| cli.test.ts, no-cap.test.ts, parallel.test.ts, pause.test.ts | 1 each: the entry; a run launched before the caps; two projects interleaved; a start that waits | the list, or the cut |

To check that none is left: `grep -n "'start'," test/*.test.ts`, then the gate.

### TDD steps

**1. RED** — test/backlog-record.test.ts. Run it: the file fails, `Cannot find module '../src/backlog-record.ts'`.

```diff
diff --git a/test/backlog-record.test.ts b/test/backlog-record.test.ts
new file mode 100644
index 0000000..18e7f37
--- /dev/null
+++ b/test/backlog-record.test.ts
@@ -0,0 +1,157 @@
+import { mkdtempSync, rmSync } from 'node:fs';
+import { tmpdir } from 'node:os';
+import { join } from 'node:path';
+import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { readItems } from '../src/backlog.ts';
+import { recordBacklog } from '../src/backlog-record.ts';
+import { journalPath } from '../src/home.ts';
+import { readJournalSoFar } from '../src/journal.ts';
+
+const TOY = '/work/toy';
+const OTHER = '/work/other';
+// Each word is an id, with a `+` in front of it when the item is ticked.
+const itemsOf = (words: string) =>
+  readItems(
+    words
+      .split(' ')
+      .map((word) => {
+        const box = word.startsWith('+') ? 'x' : ' ';
+        return `- [${box}] **${word.replace('+', '')}** Item`;
+      })
+      .join('\n'),
+  );
+
+describe('recordBacklog', () => {
+  let home: string;
+
+  const events = () => readJournalSoFar(journalPath(home));
+  const record = (words: string, path = TOY): void =>
+    recordBacklog(home, { events: events(), path, items: itemsOf(words) });
+
+  beforeEach(() => {
+    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
+  });
+
+  afterEach(() => {
+    rmSync(home, { recursive: true, force: true });
+  });
+
+  it('Given a project with no line, When its backlog is recorded, Then the line holds every id and each ticked one', () => {
+    // Arrange
+    const sut = record;
+
+    // Act
+    sut('A +B');
+
+    // Assert
+    expect(events()).toEqual([
+      {
+        kind: 'backlog',
+        path: TOY,
+        appeared: ['A', 'B'],
+        ticked: ['B'],
+        at: expect.any(String),
+      },
+    ]);
+  });
+
+  it.each([
+    {
+      given: 'a new id',
+      before: ['A B'],
+      now: 'A B C',
+      appeared: ['C'],
+      ticked: [],
+    },
+    {
+      given: 'a tick',
+      before: ['A B'],
+      now: '+A B',
+      appeared: [],
+      ticked: ['A'],
+    },
+    {
+      given: 'a new id and a tick',
+      before: ['A B'],
+      now: '+A B C',
+      appeared: ['C'],
+      ticked: ['A'],
+    },
+    {
+      given: 'a new id that is ticked',
+      before: ['A'],
+      now: 'A +C',
+      appeared: ['C'],
+      ticked: ['C'],
+    },
+    {
+      given: 'a new id written twice',
+      before: ['A'],
+      now: 'A +C +C',
+      appeared: ['C'],
+      ticked: ['C'],
+    },
+    {
+      given: 'a new id after two lines',
+      before: ['A', 'A B'],
+      now: 'A B C',
+      appeared: ['C'],
+      ticked: [],
+    },
+  ])(
+    'Given $given since the last line, When the backlog is recorded, Then only what is new is in the line',
+    ({ before, now, appeared, ticked }) => {
+      // Arrange
+      const sut = record;
+      for (const words of before) sut(words);
+
+      // Act
+      sut(now);
+
+      // Assert
+      expect(events()).toHaveLength(before.length + 1);
+      expect(events().at(-1)).toMatchObject({ appeared, ticked });
+    },
+  );
+
+  it.each([
+    { given: 'nothing new', before: ['A +B'], now: 'A +B' },
+    { given: 'an id that is lost', before: ['A B'], now: 'A' },
+    {
+      given: 'an id that is lost, then back',
+      before: ['A B', 'A'],
+      now: 'A B',
+    },
+    { given: 'a tick taken back', before: ['A +B'], now: 'A B' },
+    {
+      given: 'a tick taken back, then given again',
+      before: ['A +B', 'A B'],
+      now: 'A +B',
+    },
+  ])(
+    'Given $given, When the backlog is recorded, Then there is no line',
+    ({ before, now }) => {
+      // Arrange
+      const sut = record;
+      for (const words of before) sut(words);
+
+      // Act
+      sut(now);
+
+      // Assert
+      expect(events()).toHaveLength(1);
+    },
+  );
+
+  it('Given the same ids in another project, When the backlog is recorded, Then the line holds every id', () => {
+    // Arrange
+    const sut = record;
+    sut('A B', OTHER);
+
+    // Act
+    sut('A B');
+
+    // Assert
+    expect(events().at(-1)).toMatchObject({ path: TOY, appeared: ['A', 'B'] });
+  });
+});
```

**1. GREEN**

```diff
diff --git a/src/backlog-record.ts b/src/backlog-record.ts
new file mode 100644
index 0000000..e956124
--- /dev/null
+++ b/src/backlog-record.ts
@@ -0,0 +1,35 @@
+import type { Item } from './backlog.ts';
+import { journalPath } from './home.ts';
+import { appendEvent, type JournalEvent } from './journal.ts';
+import type { Scope } from './scheduler.ts';
+
+type Line = Extract<JournalEvent, { readonly kind: 'backlog' }>;
+
+const linesIn = ({ events, path }: Scope): readonly Line[] =>
+  events
+    .filter((event) => event.kind === 'backlog')
+    .filter((line) => line.path === path);
+
+// An id written twice in the backlog is one item.
+const newIds = (
+  items: readonly Item[],
+  known: readonly string[],
+): readonly string[] => [
+  ...new Set(items.map(({ id }) => id).filter((id) => !known.includes(id))),
+];
+
+// The first line of a project holds every id: the next ones are compared with it.
+export const recordBacklog = (home: string, scope: Scope): void => {
+  const { path, items } = scope;
+  const lines = linesIn(scope);
+  const appeared = newIds(
+    items,
+    lines.flatMap((line) => line.appeared),
+  );
+  const ticked = newIds(
+    items.filter(({ done }) => done),
+    lines.flatMap((line) => line.ticked),
+  );
+  if (appeared.length === 0 && ticked.length === 0) return;
+  appendEvent(journalPath(home), { kind: 'backlog', path, appeared, ticked });
+};
diff --git a/src/journal.ts b/src/journal.ts
index ee91097..f1410b8 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -168,6 +168,13 @@ export type Transition =
       readonly origin: Origin;
     }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
+  | {
+      // The ids of the backlog that no line before held, and the ids ticked since.
+      readonly kind: 'backlog';
+      readonly path: string;
+      readonly appeared: readonly string[];
+      readonly ticked: readonly string[];
+    }
   | {
       readonly kind: 'election';
       readonly stateDir: string;
```

**2. RED** — the new block of test/loop.test.ts, and the lists. Run the 12 files: 81 fail of 545.

| Tests | Why they fail |
|---|---|
| `an item published while T-001 builds`, 3 of its 4 tests | `expected [] to deeply equal [ …(3) ]`: start writes no `backlog` line |
| 78 of the 80 tests of the table | The list holds a line that start does not write, or the cut falls one line too early |

GUARD, in the same diff:

- `Given the item accepted by the owner`: an accepted item is built today. It fails if the record changes the election.
- The other two of the 80, `When the project is paused now` and `Given a run launched with no estimate`: only their cut moved. They pass now, and fail after step 2 GREEN with the old cut.

```diff
diff --git a/test/changed-hook-copy.test.ts b/test/changed-hook-copy.test.ts
index 1a89328..cfddfac 100644
--- a/test/changed-hook-copy.test.ts
+++ b/test/changed-hook-copy.test.ts
@@ -98,7 +98,7 @@ describe('a hook copy that changed', () => {
   // craftory is dead while the session of T-001 works.
   const openKilled = async (): Promise<void> => {
     scene = openScene('working');
-    cutAt({ when: 'after', line: 3, kind: 'session' });
+    cutAt({ when: 'after', line: 4, kind: 'session' });
     await toEnd(start(scene.run));
     cutAt(undefined);
     endTurn(firstLaunch(), FIRST_ID);
@@ -284,7 +284,7 @@ describe('a hook copy that changed', () => {
 
       // Assert
       expect(end).toBe('ended');
-      expect(kindsAfter(6)).toEqual([
+      expect(kindsAfter(7)).toEqual([
         'start',
         'halted',
         'stop',
diff --git a/test/cleanup.test.ts b/test/cleanup.test.ts
index c05d34d..85f6590 100644
--- a/test/cleanup.test.ts
+++ b/test/cleanup.test.ts
@@ -80,8 +80,9 @@ describe('the cleanup after a merge by the owner', () => {
     expect(scene.launchesOf('T-001')).toHaveLength(1);
     expect(scene.launchesOf('T-002')).toHaveLength(1);
     expect(scene.earlyLaunches()).toEqual([]);
-    expect(scene.kinds().slice(3, 21)).toEqual([
+    expect(scene.kinds().slice(3, 22)).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'status',
@@ -280,7 +281,7 @@ describe('the cleanup after a merge by the owner', () => {
     // Arrange
     const sut = start;
     scene = openScene('unmerged');
-    cutAt({ when: 'after', line: 3, kind: 'session' });
+    cutAt({ when: 'after', line: 4, kind: 'session' });
     await toEnd(sut(scene.run));
     cutAt(undefined);
 
@@ -298,13 +299,13 @@ describe('the cleanup after a merge by the owner', () => {
   });
 
   it.each<Cut>([
-    { when: 'after', line: 5, kind: 'done' },
-    { when: 'after', line: 9, kind: 'cleanup' },
-    { when: 'before', line: 10, kind: 'session' },
-    { when: 'after', line: 10, kind: 'session' },
-    { when: 'after', line: 11, kind: 'status' },
-    { when: 'before', line: 13, kind: 'settled' },
-    { when: 'after', line: 13, kind: 'settled' },
+    { when: 'after', line: 6, kind: 'done' },
+    { when: 'after', line: 10, kind: 'cleanup' },
+    { when: 'before', line: 11, kind: 'session' },
+    { when: 'after', line: 11, kind: 'session' },
+    { when: 'after', line: 12, kind: 'status' },
+    { when: 'before', line: 14, kind: 'settled' },
+    { when: 'after', line: 14, kind: 'settled' },
   ])(
     'Given craftory killed $when the line $kind of a merge, When it is started again, Then one cleanup is over before one launch',
     async (cut) => {
diff --git a/test/cli-check.test.ts b/test/cli-check.test.ts
index e5eac5d..f827357 100644
--- a/test/cli-check.test.ts
+++ b/test/cli-check.test.ts
@@ -523,7 +523,7 @@ describe('a start that checks its CLI', () => {
       const reason = `claude 2.1.358: ${failure?.problem}`;
       expect(failure?.problem).toContain(problem);
       expect(end).toBe(`toy is halted: ${reason}`);
-      expect(scene.kinds().slice(3)).toEqual(['start', 'state']);
+      expect(scene.kinds().slice(3)).toEqual(['start', 'backlog', 'state']);
       expect(scene.journal().at(-1)).toMatchObject({
         state: 'halted',
         reason,
diff --git a/test/cli.test.ts b/test/cli.test.ts
index c54ab4a..c9320ae 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -2496,6 +2496,7 @@ describe('craftory', () => {
     expect(printed).toBe(`${[LIMIT, CAP_LIMIT, ...DECLARATION].join('\n')}\n`);
     expect(readJournal(join(home, 'journal')).map(({ kind }) => kind)).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'status',
diff --git a/test/estimate.test.ts b/test/estimate.test.ts
index 8b25588..53f8fde 100644
--- a/test/estimate.test.ts
+++ b/test/estimate.test.ts
@@ -84,8 +84,9 @@ describe('the estimate of an item', () => {
     await sut({ S: 5 });
 
     // Assert
-    expect(scene.kinds().slice(before, before + 3)).toEqual([
+    expect(scene.kinds().slice(before, before + 4)).toEqual([
       'start',
+      'backlog',
       'estimate',
       'launch',
     ]);
@@ -342,9 +343,9 @@ describe('the estimate of an item', () => {
   });
 
   it.each<Cut>([
-    { when: 'before', line: 2, kind: 'estimate' },
-    { when: 'after', line: 2, kind: 'estimate' },
-    { when: 'before', line: 3, kind: 'launch' },
+    { when: 'before', line: 3, kind: 'estimate' },
+    { when: 'after', line: 3, kind: 'estimate' },
+    { when: 'before', line: 4, kind: 'launch' },
   ])(
     'Given craftory killed $when the line $kind, When it is started again, Then the same estimate is recorded once and the item is launched once',
     async (cut) => {
@@ -372,7 +373,7 @@ describe('the estimate of an item', () => {
     async ({ settings, cap, figures: expected }) => {
       // Arrange
       const sut = start;
-      cutAt({ when: 'after', line: 2, kind: 'estimate' });
+      cutAt({ when: 'after', line: 3, kind: 'estimate' });
       await startWith({ S: 5 });
       cutAt(undefined);
       const { project } = scene.run;
@@ -433,7 +434,7 @@ describe('the estimate of an item', () => {
 
       // Assert
       expect(end).toBe('ended');
-      expect(kinds).toEqual(['start', 'estimate', 'state']);
+      expect(kinds).toEqual(['start', 'backlog', 'estimate', 'state']);
       expect(scene.printed()).toContain(
         toldToApprove('T-001', 'estimate 5 tokens (default of size S)'),
       );
@@ -574,7 +575,7 @@ describe('the estimate of an item', () => {
     expect(launched()).toEqual(['T-002']);
   });
 
-  // The line lands at the first read of that setting that follows the line of this start.
+  // The line lands at the first read of that setting that follows the backlog line of this start.
   const startedWhileRead = (
     read: 'estimates' | 'caps',
     line: Transition,
@@ -583,7 +584,7 @@ describe('the estimate of an item', () => {
     const project = {
       ...settings,
       get [read]() {
-        if (scene.kinds().at(-1) === 'start') scene.append(line);
+        if (scene.kinds().at(-1) === 'backlog') scene.append(line);
         return settings[read];
       },
     };
@@ -805,10 +806,10 @@ describe('the estimate of an item', () => {
   });
 
   it.each<Cut>([
-    { when: 'before', line: 2, kind: 'estimate' },
-    { when: 'after', line: 2, kind: 'estimate' },
-    { when: 'before', line: 3, kind: 'state' },
-    { when: 'after', line: 3, kind: 'state' },
+    { when: 'before', line: 3, kind: 'estimate' },
+    { when: 'after', line: 3, kind: 'estimate' },
+    { when: 'before', line: 4, kind: 'state' },
+    { when: 'after', line: 4, kind: 'state' },
   ])(
     'Given craftory killed $when the line $kind of an estimate to approve, When it is started again, Then the estimate and the state are each recorded once, and nothing is launched',
     async (cut) => {
@@ -825,7 +826,7 @@ describe('the estimate of an item', () => {
       // Assert
       const recorded = scene
         .kinds()
-        .filter((kind) => kind !== 'accept' && kind !== 'start');
+        .filter((kind) => !['accept', 'start', 'backlog'].includes(kind));
       expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
       expect(end).toBe('ended');
       expect(recorded).toEqual(['estimate', 'state']);
@@ -836,7 +837,7 @@ describe('the estimate of an item', () => {
     // Arrange
     const sut = startWith;
     const { path } = scene;
-    cutAt({ when: 'after', line: 3, kind: 'session' });
+    cutAt({ when: 'after', line: 4, kind: 'session' });
     await toEnd(start({ ...scene.run, item: 'T-003' }));
     cutAt(undefined);
 
diff --git a/test/hand-off.test.ts b/test/hand-off.test.ts
index 958a2d9..9e36812 100644
--- a/test/hand-off.test.ts
+++ b/test/hand-off.test.ts
@@ -34,8 +34,8 @@ const POLL_MS = 1000;
 const MAX_POLLS = 60;
 const LATE_MS = 8 * POLL_MS;
 const PULL_REQUEST = 'https://example.test/toy/pull/1';
-const HAND_OFF_LINES = 12;
-const ELECTION_LINE = 9;
+const HAND_OFF_LINES = 13;
+const ELECTION_LINE = 10;
 const cutting = vi.hoisted(
   (): { cut: Cut | undefined; lines: number; last: string } => ({
     cut: undefined,
@@ -455,6 +455,7 @@ describe('a hand-off', () => {
         ...before,
         'start',
         ...others.map(({ kind }) => kind),
+        'backlog',
       ]);
     });
 
@@ -529,6 +530,7 @@ describe('a hand-off', () => {
         ...before,
         'start',
         ...others.map(({ kind }) => kind),
+        'backlog',
       ]);
       expect(() => spent()).toThrow('ENOENT');
     });
diff --git a/test/item-cap.test.ts b/test/item-cap.test.ts
index eb66e69..a414acc 100644
--- a/test/item-cap.test.ts
+++ b/test/item-cap.test.ts
@@ -101,6 +101,7 @@ describe('an item at its cap', () => {
     expect(end).toBe(`T-001 is capped: ${REASON}`);
     expect(kindsFromStart()).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'stop',
@@ -136,8 +137,9 @@ describe('an item at its cap', () => {
     await end;
 
     // Assert
-    expect(kindsFromStart().slice(0, 7)).toEqual([
+    expect(kindsFromStart().slice(0, 8)).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'status',
@@ -166,7 +168,7 @@ describe('an item at its cap', () => {
     await end;
 
     // Assert
-    expect(kindsFromStart().slice(3, 7)).toEqual([
+    expect(kindsFromStart().slice(4, 8)).toEqual([
       'stop',
       'status',
       'done',
@@ -224,7 +226,7 @@ describe('an item at its cap', () => {
 
       // Assert
       expect(ended).toBe(`T-001 is blocked: ${reason}`);
-      expect(kindsFromStart().slice(3)).toEqual([
+      expect(kindsFromStart().slice(4)).toEqual([
         'stop',
         'blocked',
         'settled',
@@ -368,12 +370,12 @@ describe('an item at its cap', () => {
   });
 
   it.each<Cut>([
-    { when: 'before', line: 4, kind: 'stop' },
-    { when: 'after', line: 4, kind: 'stop' },
-    { when: 'before', line: 5, kind: 'capped' },
-    { when: 'after', line: 5, kind: 'capped' },
-    { when: 'before', line: 6, kind: 'settled' },
-    { when: 'after', line: 6, kind: 'settled' },
+    { when: 'before', line: 5, kind: 'stop' },
+    { when: 'after', line: 5, kind: 'stop' },
+    { when: 'before', line: 6, kind: 'capped' },
+    { when: 'after', line: 6, kind: 'capped' },
+    { when: 'before', line: 7, kind: 'settled' },
+    { when: 'after', line: 7, kind: 'settled' },
   ])(
     'Given craftory killed $when the line $kind of a stop at the cap, When it is started again, Then the item is capped and settled once, and nothing is resumed or launched',
     async (cut) => {
diff --git a/test/loop.test.ts b/test/loop.test.ts
index eafcf50..e2bd7a0 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -38,6 +38,8 @@ const FINISHED_KINDS = [
   'run',
 ];
 const ITEM_ORDER = 'craftory retry, accept, skip or park <item>';
+const NEW_ITEM = '- [ ] **T-010** Found on the way\n  - deps: none\n';
+const EVERY_ID = ITEMS.map(({ id }) => id);
 const RED_TESTS = 'BLOCKED build: tests are red';
 // The record is read back from JSON as it is.
 const UNKNOWN_SETTING: Pick<Project, 'onBlocked'> = JSON.parse(
@@ -91,6 +93,12 @@ describe('the loop', () => {
     stubClaude(root, 'ok', fullIdOf(session));
   const publishTicked = (...ticked: readonly string[]) =>
     publish(author, 'BACKLOG.md', backlogWith(...ticked));
+  const publishNew = (...ticked: readonly string[]) =>
+    publish(author, 'BACKLOG.md', `${backlogWith(...ticked)}${NEW_ITEM}`);
+  const backlogLines = () =>
+    journal().flatMap((event) =>
+      event.kind === 'backlog' ? [[event.appeared, event.ticked]] : [],
+    );
 
   const launched = () => vi.advanceTimersByTimeAsync(0);
   const endSession = async (
@@ -204,10 +212,14 @@ describe('the loop', () => {
     expect(kinds()).toEqual([
       ...ITEMS.map(() => 'accept'),
       'start',
+      'backlog',
       ...FINISHED_KINDS,
+      'backlog',
       'election',
       ...FINISHED_KINDS,
+      'backlog',
       ...FINISHED_KINDS,
+      'backlog',
       'state',
     ]);
     expect(journal()).toContainEqual(
@@ -306,6 +318,7 @@ describe('the loop', () => {
     // Assert
     expect(kindsAfter).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'status',
@@ -315,6 +328,7 @@ describe('the loop', () => {
       'run',
       'state',
       'done',
+      'backlog',
       'launch',
       'session',
     ]);
@@ -600,6 +614,7 @@ describe('the loop', () => {
     // Assert
     expect(kinds().slice(ITEMS.length)).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'status',
@@ -878,6 +893,7 @@ describe('the loop', () => {
     expect(callsOf('stop')).toEqual([]);
     expect(kinds().slice(ITEMS.length)).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'blocked',
@@ -1102,4 +1118,99 @@ describe('the loop', () => {
     expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
     expect(states().map(({ state }) => state)).toEqual(['paused']);
   });
+
+  describe('an item published while T-001 builds', () => {
+    const buildRest = async (): Promise<void> => {
+      await finish(2, 'MERGED');
+      publishNew(...EVERY_ID);
+      await finish(3, 'MERGED');
+    };
+
+    it.each([
+      { given: 'no election', prompt: undefined, ignored: [] },
+      {
+        given: 'an election that names it',
+        prompt: '/craft:run T-010\n',
+        ignored: ['T-010 is not open'],
+      },
+    ])(
+      'Given $given, When T-001 ends, Then the item is journaled with the tick of T-001, and is not built',
+      async ({ prompt, ignored }) => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+        if (prompt !== undefined)
+          writeElection(launchArgs(1), 'It is new.\n', prompt);
+        publishNew('T-001');
+
+        // Act
+        await finish(1, 'MERGED');
+        await buildRest();
+        await ended;
+
+        // Assert
+        expect(backlogLines()).toEqual([
+          [EVERY_ID, []],
+          [['T-010'], ['T-001']],
+          [[], ['T-002', 'T-003']],
+        ]);
+        expect(prompts()).toEqual(EVERY_ID.map(promptOf));
+        expect(
+          journal().flatMap((event) =>
+            event.kind === 'election' ? [event.ignored] : [],
+          ),
+        ).toEqual(ignored);
+      },
+    );
+
+    it('Given a second start that adopts T-001, When T-001 ends, Then the lines are the same and the item is not built', async () => {
+      // Arrange
+      const sut = start;
+      const replaced = expect(sut(run)).rejects.toThrow('a newer craftory');
+      await launched();
+      const ended = sut(run);
+      await vi.advanceTimersByTimeAsync(POLL_MS);
+      await replaced;
+      publishNew('T-001');
+
+      // Act
+      await finish(1, 'MERGED');
+      await buildRest();
+      await ended;
+
+      // Assert
+      expect(backlogLines()).toEqual([
+        [EVERY_ID, []],
+        [['T-010'], ['T-001']],
+        [[], ['T-002', 'T-003']],
+      ]);
+      expect(prompts()).toEqual(EVERY_ID.map(promptOf));
+    });
+
+    it('Given the item accepted by the owner, When start is asked again, Then it is built', async () => {
+      // Arrange
+      const sut = start;
+      const first = sut(run);
+      await launched();
+      publishNew('T-001');
+      await finish(1, 'MERGED');
+      await buildRest();
+      await first;
+      appendEvent(join(home, 'journal'), {
+        kind: 'accept',
+        path: run.project.path,
+        item: 'T-010',
+        origin: 'cli',
+      });
+
+      // Act
+      const ended = sut(run);
+      await finish(4, 'MERGED');
+      await ended;
+
+      // Assert
+      expect(prompts()).toEqual([...EVERY_ID, 'T-010'].map(promptOf));
+    });
+  });
 });
diff --git a/test/no-cap.test.ts b/test/no-cap.test.ts
index 29edf08..b850f97 100644
--- a/test/no-cap.test.ts
+++ b/test/no-cap.test.ts
@@ -41,7 +41,7 @@ describe('a project with no cap', () => {
   it('Given a run launched before the caps, When start is asked, Then it is refused until they are set, then the run goes on', async () => {
     // Arrange
     const sut = start;
-    cutAt({ when: 'after', line: 3, kind: 'session' });
+    cutAt({ when: 'after', line: 4, kind: 'session' });
     await toEnd(sut(scene.run));
     cutAt(undefined);
 
diff --git a/test/parallel.test.ts b/test/parallel.test.ts
index afea19d..0fb250b 100644
--- a/test/parallel.test.ts
+++ b/test/parallel.test.ts
@@ -136,8 +136,10 @@ describe('several projects in one home', () => {
     // Assert
     expect(kindsBefore).toEqual([
       'start',
+      'backlog',
       'launch',
       'start',
+      'backlog',
       'launch',
       'session',
       'session',
diff --git a/test/pause.test.ts b/test/pause.test.ts
index d590880..599fe1d 100644
--- a/test/pause.test.ts
+++ b/test/pause.test.ts
@@ -275,6 +275,7 @@ describe('cutRun', () => {
     expect(stops()).toEqual([{ args: ['stop', '92888960'], cwd: path }]);
     expect(kinds()).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'stop',
diff --git a/test/start.test.ts b/test/start.test.ts
index 9703783..0fc283d 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -172,18 +172,19 @@ describe('start', () => {
       endTurn(launchArgs(), FULL_ID);
       await nextPoll();
       expect(readEvents(home)).toHaveLength(turn);
-      expect(kinds()).toEqual(['start', 'launch', 'session']);
+      expect(kinds()).toEqual(['start', 'backlog', 'launch', 'session']);
       expect(vi.getTimerCount()).toBe(1);
     }
     writeStatus(launchArgs(), `FINISHED ${URL}\n`);
     await vi.advanceTimersByTimeAsync(POLL_MS - 1);
-    expect(kinds()).toEqual(['start', 'launch', 'session']);
+    expect(kinds()).toEqual(['start', 'backlog', 'launch', 'session']);
     await vi.advanceTimersByTimeAsync(1);
     await ended;
 
     // Assert
     expect(journal()).toEqual([
       expect.objectContaining({ kind: 'start' }),
+      expect.objectContaining({ kind: 'backlog' }),
       expect.objectContaining({
         kind: 'launch',
         stateDir: join(root, 'home-runs', runs()[0] ?? ''),
@@ -254,7 +255,13 @@ describe('start', () => {
       // Assert
       expect(vi.getTimerCount()).toBe(1);
       expect(calls(root)).toHaveLength(2);
-      expect(kinds()).toEqual(['start', 'launch', 'session', 'start']);
+      expect(kinds()).toEqual([
+        'start',
+        'backlog',
+        'launch',
+        'session',
+        'start',
+      ]);
       expect(runs()).toHaveLength(1);
     },
   );
@@ -275,6 +282,7 @@ describe('start', () => {
     // Assert
     expect(kinds()).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'accept',
@@ -300,7 +308,14 @@ describe('start', () => {
     await replaced;
 
     // Assert
-    expect(kinds()).toEqual(['start', 'launch', 'session', 'accept', 'start']);
+    expect(kinds()).toEqual([
+      'start',
+      'backlog',
+      'launch',
+      'session',
+      'accept',
+      'start',
+    ]);
     expect(runs()).toHaveLength(1);
   });
 
@@ -346,6 +361,7 @@ describe('start', () => {
     // Assert
     expect(kinds()).toEqual([
       'start',
+      'backlog',
       'launch',
       'session',
       'election',
@@ -508,6 +524,7 @@ describe('start', () => {
       'session',
       'start',
       'settled',
+      'backlog',
       'launch',
       'session',
       'status',
@@ -538,6 +555,7 @@ describe('start', () => {
     // Assert
     expect(kinds()).toEqual([
       'start',
+      'backlog',
       'launch',
       'start',
       'settled',
@@ -615,7 +633,7 @@ describe('start', () => {
       // Assert
       const { path } = run.project;
       const at = expect.any(String);
-      expect(journal().slice(3)).toEqual([
+      expect(journal().slice(4)).toEqual([
         { kind: 'status', path, status, at },
         { kind: outcome, path, item: 'T-001', reason, at },
         { kind: 'stop', path, shortId: SHORT_ID, cause: 'status', at },
@@ -709,7 +727,7 @@ describe('start', () => {
         // Assert
         expect(printed()).toEqual([ESTIMATE, line]);
         expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
-        expect(kinds()).toEqual(['start', 'launch', 'session']);
+        expect(kinds()).toEqual(['start', 'backlog', 'launch', 'session']);
         expect(vi.getTimerCount()).toBe(1);
         await finish(ended);
         expect(kinds()).toContain('done');
@@ -900,7 +918,7 @@ describe('start', () => {
         // Assert
         expect(atFirst).toEqual([ESTIMATE, QUESTION]);
         expect(printed()).toEqual(atFirst);
-        expect(journal().slice(3)).toEqual([
+        expect(journal().slice(4)).toEqual([
           {
             kind: 'ask',
             path: run.project.path,
@@ -1150,13 +1168,14 @@ describe('start', () => {
       // Assert
       expect(whileItRuns).toEqual([
         'start',
+        'backlog',
         'launch',
         'session',
         'status',
         'done',
         'stop',
       ]);
-      expect(journal().slice(5, 7)).toEqual([
+      expect(journal().slice(6, 8)).toEqual([
         {
           kind: 'stop',
           path: run.project.path,
```

**2. GREEN**

```diff
diff --git a/src/start.ts b/src/start.ts
index 785d1b3..6395134 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,5 +1,6 @@
 import { askLine, pendingAsks, recordAsks } from './asks.ts';
 import { readItems } from './backlog.ts';
+import { recordBacklog } from './backlog-record.ts';
 import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
 import { capsOf } from './caps.ts';
 import {
@@ -620,6 +621,7 @@ const buildFrom = async (
     await build(run, item, stateDir);
     built = [...built, item];
     scope = freshScope(run);
+    recordBacklog(run.home, scope);
     const election = readElection(stateDir);
     endTurn(run, scope, { item, stateDir, election });
     item = itemToBuild(run, scope, election?.prompt);
@@ -652,6 +654,7 @@ export const start = async (asked: Start): Promise<void> => {
   await mergeDecided(run);
   await cleanUp(run);
   const scope = freshScope(run);
+  recordBacklog(home, scope);
   // The item that ended above is the one asked for: it is not built a second time.
   const wanted = ended?.item === item ? undefined : item;
   const named = namedItem(run, wanted ?? itemToRebuild(home, path));
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx --no-install vitest run test/backlog-record.test.ts test/changed-hook-copy.test.ts test/cleanup.test.ts test/cli-check.test.ts test/cli.test.ts test/estimate.test.ts test/hand-off.test.ts test/item-cap.test.ts test/loop.test.ts test/no-cap.test.ts test/parallel.test.ts test/pause.test.ts test/start.test.ts test/journal.test.ts test/retry.test.ts test/discard.test.ts test/restart.test.ts & c=$!; wait $a && wait $b && wait $c
```

It takes about 2 to 4 minutes.

### Commit

`feat: journal the ids that appear in the backlog and the ids ticked`

## Part 4 — Look at the backlog without the ref of start

### Context

- `src/default-branch.ts`: `LOOK_BRANCH`, and an optional `ref` on the two functions.
- `src/cli.ts`: `lintBacklog` passes `LOOK_BRANCH` to both.
- `test/default-branch.test.ts`, `test/cli.test.ts` (its `backlog lint` block).

```ts
// today                                          // after
fetchDefaultBranch(checkout): void                fetchDefaultBranch(checkout, ref = DEFAULT_BRANCH): void
readFromDefaultBranch(checkout, file): string     readFromDefaultBranch(checkout, file, ref = DEFAULT_BRANCH): string
```

- Why: two fetches into one ref at the same time make one fail, `cannot lock ref`, and a failed fetch ends a running start.
  Of two loops of 40 fetches, 21 failed with one ref and none with two.
- `freshScope` in src/start.ts keeps the default. It is not touched.

### TDD steps

**1. RED** — run the two files: 2 fail, 175 pass.

| Test | Why it fails |
|---|---|
| `a newer one is fetched for a look` | The second argument is ignored: `expected 'second' to be 'first'` |
| `a newer one is linted` | The lint moves the ref of start: `expected '- [ ] **F-1** One' to be '- [x] **T-000** Ticked'` |

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index c9320ae..2ec08d1 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -16,6 +16,10 @@ import { PassThrough } from 'node:stream';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { craftory, type Invocation } from '../src/cli.ts';
 import { launchCraft } from '../src/craft.ts';
+import {
+  fetchDefaultBranch,
+  readFromDefaultBranch,
+} from '../src/default-branch.ts';
 import { runsPath } from '../src/home.ts';
 import { appendEvent, readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
@@ -2121,6 +2125,21 @@ describe('craftory', () => {
       // Assert
       expect(print).not.toHaveBeenCalled();
     });
+
+    it('Given a backlog that a start fetched, When a newer one is linted, Then the ref of start stays where it was', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      fetchDefaultBranch(checkout);
+      const before = readFromDefaultBranch(checkout, 'BACKLOG.md');
+      publish(author, 'BACKLOG.md', '- [ ] **F-1** One\n');
+
+      // Act
+      await sut('backlog', 'lint');
+
+      // Assert
+      expect(readFromDefaultBranch(checkout, 'BACKLOG.md')).toBe(before);
+    });
   });
 
   describe('preflight', () => {
diff --git a/test/default-branch.test.ts b/test/default-branch.test.ts
index fc05226..5978f70 100644
--- a/test/default-branch.test.ts
+++ b/test/default-branch.test.ts
@@ -11,6 +11,7 @@ import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it } from 'vitest';
 import {
   fetchDefaultBranch,
+  LOOK_BRANCH,
   readFromDefaultBranch,
 } from '../src/default-branch.ts';
 import { commitFile, createAuthor, git, publish, remoteIn } from './git.ts';
@@ -96,6 +97,20 @@ describe('the default branch of the remote', () => {
     expect(text).toBe('replaced\n');
   });
 
+  it('Given a branch that was fetched, When a newer one is fetched for a look, Then the look reads the new text and the first ref keeps the old one', () => {
+    // Arrange
+    const sut = fetchDefaultBranch;
+    sut(checkout);
+    publish(author, FILE, 'second\n');
+
+    // Act
+    sut(checkout, LOOK_BRANCH);
+
+    // Assert
+    expect(readFromDefaultBranch(checkout, FILE, LOOK_BRANCH)).toBe('second\n');
+    expect(readFromDefaultBranch(checkout, FILE)).toBe('first\n');
+  });
+
   it('Given a remote that is gone after a first fetch, When the default branch is fetched again, Then it throws', () => {
     // Arrange
     const sut = fetchDefaultBranch;
```

**1. GREEN**

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 2f647ac..962c7c3 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -23,7 +23,11 @@ import {
   widenedCaps,
 } from './caps.ts';
 import { checkCli, lastCheck, untestedWarning } from './cli-check.ts';
-import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
+import {
+  fetchDefaultBranch,
+  LOOK_BRANCH,
+  readFromDefaultBranch,
+} from './default-branch.ts';
 import { pendingEstimate } from './estimate.ts';
 import {
   type EstimateSettings,
@@ -239,8 +243,8 @@ const runInit = async (
 };
 
 const lintBacklog = ({ path, backlog }: Project): void => {
-  fetchDefaultBranch(path);
-  const faults = findFaults(readFromDefaultBranch(path, backlog));
+  fetchDefaultBranch(path, LOOK_BRANCH);
+  const faults = findFaults(readFromDefaultBranch(path, backlog, LOOK_BRANCH));
   for (const { line, reason } of faults)
     console.log(`${backlog}:${line}: ${printable(reason)}`);
   if (faults.length > 0) throw new Error(`${backlog} has faulty lines`);
diff --git a/src/default-branch.ts b/src/default-branch.ts
index 1b395a2..4b777a5 100644
--- a/src/default-branch.ts
+++ b/src/default-branch.ts
@@ -1,20 +1,28 @@
 import { execFileSync } from 'node:child_process';
 
 const DEFAULT_BRANCH = 'refs/craftory/default';
+// For a command that only looks: two fetches into one ref at once make one of them fail, and that ends a start.
+export const LOOK_BRANCH = 'refs/craftory/look';
 
 const git = (checkout: string, args: readonly string[]): string =>
   execFileSync('git', args, { cwd: checkout, encoding: 'utf8' });
 
-export const fetchDefaultBranch = (checkout: string): void => {
+export const fetchDefaultBranch = (
+  checkout: string,
+  ref = DEFAULT_BRANCH,
+): void => {
   git(checkout, [
     'fetch',
     '--quiet',
     '--no-tags',
     '--no-write-fetch-head',
     'origin',
-    `+HEAD:${DEFAULT_BRANCH}`,
+    `+HEAD:${ref}`,
   ]);
 };
 
-export const readFromDefaultBranch = (checkout: string, file: string): string =>
-  git(checkout, ['cat-file', 'blob', `${DEFAULT_BRANCH}:${file}`]);
+export const readFromDefaultBranch = (
+  checkout: string,
+  file: string,
+  ref = DEFAULT_BRANCH,
+): string => git(checkout, ['cat-file', 'blob', `${ref}:${file}`]);
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx --no-install vitest run test/default-branch.test.ts test/cli.test.ts & c=$!; wait $a && wait $b && wait $c
```

177 tests pass, in about 2 minutes: test/cli.test.ts takes most of it.

### Commit

`fix: keep backlog lint from ending a start that fetches at the same time`

## Part 5 — The view of a project

### Context

- `src/status-view.ts`, new: `statusView(look): readonly string[]`, one entry per printed line.
- `src/project-state.ts`: `endedBy`, `stateLines`, `proposedIds`, `PROPOSED_ORDER` and `ID_SEPARATOR` are exported. `tell` prints the same bytes.
- `src/estimate.ts`: `approvalState` gets `export`.
- `test/status-view.test.ts`, new.

```ts
statusView(look: { home: string; project: Project }): readonly string[]   // Part 6 adds `claude`
stateLines(name: string, state: ProjectState): readonly string[]
endedBy(order: string): string                                              // '  ends with: <order>'
proposedIds(scope: Scope): readonly string[]
approvalState(item: string, shown: string): ProjectState
```

- The order of the head, when nothing builds: `restingState`, then the last check of the CLI that failed, then the estimate of the
  next item, then the next item. It is the order in which start meets them.
- The next item is `nextItem(scope, last && promptAfter(last))`, as in `buildNext` of src/start.ts.
- While a hand-off is not settled the head is `is building <item>`, or `is cleaning up after <item>`. Part 6 adds the lines under it.
- Lesson 002: `refuseBusy` in src/retry.ts refuses a retry while a run is not settled or a merge is awaited. `busyWith` reads the same
  two queries, and adds `once <item> has ended`. A test types the shown retry with `orderRetry`.
- Lesson 008: an item lost from the backlog is still shown as blocked. Only a tick takes it out.
- Lesson 001: the journal is read after the fetch.
- The state in the head and the stopped item below it can say the same: the design keeps both.
- Tests. `openScene(mode, state, backlog)` of test/scene.ts gives a home, a checkout, a remote, and T-001, T-002, T-003 accepted.
  `scene.append` writes a journal line. `publish(join(scene.root, 'author'), …)` moves the remote. `scene.close()` ends it.
  `answerClaude(root, { agents: { text } })` of test/claude.ts sets the listing.

### TDD steps

**1. RED** — test/status-view.test.ts. Run it: the file fails, `Cannot find module '../src/status-view.ts'`. Its 36 tests:

| Block | What it shows |
|---|---|
| A blocked item and nothing that builds | The whole output, as one list |
| The stopped items, 7 rows | `once T-002 has ended`, `--cap <tokens>`, a merge awaited, blocked twice, skipped, retried |
| Ticked, or lost from the backlog | Left out; still shown |
| The retry typed, 2 rows | `orderRetry` accepts it: the last line of the journal is `retry` |
| The head, 10 rows, and the project that goes on | Each state, the next item, the election, a run, a pause during a run, a cleanup |
| The failed check of the CLI, 3 rows | `halted` only when an item is ready; no control character |
| The estimates, 6 rows | On the next item, on another one, no figure, no approval needed, approved, parked |
| The counts | Each id once, a tick over any order |
| Nothing is written | The journal and refs/craftory/default are the same before and after |
| An item published while T-001 builds | Proposed in the view, and never launched |
| A remote that is gone | It throws |

```diff
diff --git a/test/status-view.test.ts b/test/status-view.test.ts
new file mode 100644
index 0000000..60a42f7
--- /dev/null
+++ b/test/status-view.test.ts
@@ -0,0 +1,609 @@
+import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { afterEach, describe, expect, it } from 'vitest';
+import { fetchDefaultBranch } from '../src/default-branch.ts';
+import type { Transition } from '../src/journal.ts';
+import type { Project } from '../src/registry.ts';
+import { orderRetry } from '../src/retry.ts';
+import { start } from '../src/start.ts';
+import { statusView } from '../src/status-view.ts';
+import { answerClaude } from './claude.ts';
+import { git, publish, remoteIn } from './git.ts';
+import { openScene, PULL_REQUEST, type Scene, toEnd } from './scene.ts';
+
+const RED = 'BLOCKED build: tests are red';
+const SPENT = '3 of 2 tokens spent';
+const START = '  ends with: craftory start';
+const BUILDING =
+  '  ends with: its status; when no craftory start runs, craftory start goes on with it';
+const ANY_ORDER = 'craftory retry, accept, skip or park <item>';
+const MERGE_END = '  ends with: the pull request merged or closed';
+const ACCEPT_ALL = '  ends with: craftory accept or park <item>';
+const ALWAYS = { approval: 'always' } as const;
+const THREE_OPEN = 'done 0, open 3, skipped 0, proposed 0';
+// T-003 depends on T-001. A `+` in front of an id ticks it.
+const backlogOf = (words: string): string =>
+  words
+    .split(' ')
+    .map((word) => {
+      const id = word.replace('+', '');
+      const deps = id === 'T-003' ? 'T-001' : 'none';
+      return `- [${word === id ? ' ' : 'x'}] **${id}** Item\n  - deps: ${deps}\n`;
+    })
+    .join('');
+
+const stopped = (reason: string, retry: string): readonly string[] => [
+  `T-001 is ${reason}`,
+  `  ends with: craftory skip or park T-001, or ${retry}`,
+];
+
+// The lines of a stopped item, an estimate or a proposed item: those of the head are indented after the first one.
+const afterHead = (lines: readonly string[]): readonly string[] => {
+  const next = lines.findIndex(
+    (line, index) => index > 0 && !line.startsWith('  '),
+  );
+  return lines.slice(next, -1);
+};
+
+describe('statusView', () => {
+  let scene: Scene;
+
+  const open = (words = 'T-001 T-002 T-003'): void => {
+    scene = openScene('faithful', 'MERGED', backlogOf(words));
+  };
+  const view = (settings: Partial<Project> = {}): readonly string[] =>
+    statusView({
+      home: scene.home,
+      project: { ...scene.run.project, ...settings },
+    });
+  const append = (...events: readonly Transition[]): void => {
+    for (const event of events) scene.append(event);
+  };
+  const order = (
+    kind: 'accept' | 'park' | 'skip',
+    item: string,
+  ): Transition => ({
+    kind,
+    path: scene.path,
+    item,
+    origin: 'cli',
+  });
+  const stateDirOf = (item: string): string => join(scene.root, `run-${item}`);
+  const launch = (item: string): readonly Transition[] => [
+    {
+      kind: 'launch',
+      path: scene.path,
+      item,
+      name: `toy-${item}`,
+      prompt: item,
+      flags: [],
+      approvals: {},
+      stateDir: stateDirOf(item),
+    },
+    {
+      kind: 'session',
+      path: scene.path,
+      name: `toy-${item}`,
+      shortId: `short-${item}`,
+      fullId: `full-${item}`,
+    },
+  ];
+  const settled = (item: string): Transition => ({
+    kind: 'settled',
+    path: scene.path,
+    stateDir: stateDirOf(item),
+  });
+  const blocked = (item: string): Transition => ({
+    kind: 'blocked',
+    path: scene.path,
+    item,
+    reason: RED,
+  });
+  const capped = (item: string): Transition => ({
+    kind: 'capped',
+    path: scene.path,
+    item,
+    tokens: 3,
+    reason: SPENT,
+  });
+  const awaiting = (item: string): Transition => ({
+    kind: 'awaiting-merge',
+    path: scene.path,
+    item,
+    url: PULL_REQUEST,
+  });
+  const estimate = (item: string, tokens?: number): Transition => ({
+    kind: 'estimate',
+    path: scene.path,
+    item,
+    cap: 20,
+    ...(tokens === undefined ? {} : { tokens }),
+  });
+  const halted = (item: string): Transition => ({
+    kind: 'halted',
+    path: scene.path,
+    item,
+    reason: 'a new verb',
+  });
+  const done = (item: string): Transition => ({
+    kind: 'done',
+    path: scene.path,
+    item,
+  });
+  const pause = (): Transition => ({
+    kind: 'pause',
+    path: scene.path,
+    origin: 'cli',
+  });
+  const retried = (item: string): Transition => ({
+    kind: 'retry',
+    path: scene.path,
+    stateDir: stateDirOf(item),
+    origin: 'cli',
+  });
+  const cleanup = (item: string): Transition => ({
+    kind: 'cleanup',
+    path: scene.path,
+    item,
+    name: `toy-cleanup-${item}`,
+    prompt: 'clean',
+    stateDir: join(scene.root, 'run-cleanup'),
+    cleans: stateDirOf(item),
+  });
+  const elect = (ended: string, item: string): void => {
+    mkdirSync(stateDirOf(ended));
+    writeFileSync(join(stateDirOf(ended), 'next.md'), 'It is urgent.\n');
+    writeFileSync(
+      join(stateDirOf(ended), 'next.prompt'),
+      `/craft:run ${item}\n`,
+    );
+  };
+  const run = (item: string, end: Transition): readonly Transition[] => [
+    ...launch(item),
+    end,
+    settled(item),
+  ];
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  it('Given a blocked item and nothing that builds, When the view is read, Then its reason and the orders that work are shown', () => {
+    // Arrange
+    const sut = view;
+    open();
+    append(...run('T-001', blocked('T-001')));
+
+    // Act
+    const result = sut();
+
+    // Assert
+    expect(result).toEqual([
+      `toy is waiting: T-001 is blocked: ${RED}`,
+      `  ends with: ${ANY_ORDER}`,
+      ...stopped(`blocked: ${RED}`, 'craftory retry T-001'),
+      'done 0, open 2, skipped 0, proposed 0',
+    ]);
+  });
+
+  it.each([
+    {
+      given: 'a blocked item, and T-002 that builds',
+      events: () => [...run('T-001', blocked('T-001')), ...launch('T-002')],
+      lines: stopped(
+        `blocked: ${RED}`,
+        'craftory retry T-001 once T-002 has ended',
+      ),
+    },
+    {
+      given: 'a capped item, and T-002 that builds',
+      events: () => [...run('T-001', capped('T-001')), ...launch('T-002')],
+      lines: stopped(
+        `capped: ${SPENT}`,
+        'craftory retry --cap <tokens> T-001 once T-002 has ended',
+      ),
+    },
+    {
+      given: 'a capped item',
+      events: () => run('T-001', capped('T-001')),
+      lines: stopped(`capped: ${SPENT}`, 'craftory retry --cap <tokens> T-001'),
+    },
+    {
+      given: 'a blocked item, and T-002 whose merge is awaited',
+      events: () => [
+        ...run('T-001', blocked('T-001')),
+        ...run('T-002', awaiting('T-002')),
+      ],
+      lines: [
+        ...stopped(
+          `blocked: ${RED}`,
+          'craftory retry T-001 once T-002 has ended',
+        ),
+        `T-002 waits for the merge of ${PULL_REQUEST}`,
+        MERGE_END,
+      ],
+    },
+    {
+      given: 'an item that was blocked twice',
+      events: () => [
+        ...run('T-001', blocked('T-001')),
+        ...run('T-001', blocked('T-001')),
+      ],
+      lines: stopped(`blocked: ${RED}`, 'craftory retry T-001'),
+    },
+    {
+      given: 'a blocked item that was skipped since',
+      events: () => [...run('T-001', blocked('T-001')), order('skip', 'T-001')],
+      lines: [],
+    },
+    {
+      given: 'a blocked item that a retry builds again',
+      events: () => [...run('T-001', blocked('T-001')), retried('T-001')],
+      lines: [],
+    },
+  ])(
+    'Given $given, When the view is read, Then the stopped items are shown once, with the orders that work',
+    ({ events, lines }) => {
+      // Arrange
+      const sut = view;
+      open();
+      append(...events());
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(afterHead(result)).toEqual(lines);
+    },
+  );
+
+  it.each([
+    { given: 'ticked', words: '+T-001 T-002', lines: [] },
+    {
+      given: 'lost from the backlog',
+      words: 'T-002',
+      lines: stopped(`blocked: ${RED}`, 'craftory retry T-001'),
+    },
+  ])(
+    'Given a blocked item that is $given, When the view is read, Then its lines are $lines',
+    ({ words, lines }) => {
+      // Arrange
+      const sut = view;
+      open(words);
+      append(...run('T-001', blocked('T-001')));
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(afterHead(result)).toEqual(lines);
+    },
+  );
+
+  it.each([
+    {
+      given: 'a blocked item',
+      events: () => run('T-001', blocked('T-001')),
+      cap: undefined,
+    },
+    {
+      given: 'a capped item',
+      events: () => run('T-001', capped('T-001')),
+      cap: 30_000_000,
+    },
+  ])(
+    'Given $given and nothing that builds, When the retry of the view is typed, Then it is not refused',
+    async ({ events, cap }) => {
+      // Arrange
+      const sut = view;
+      open();
+      append(...events());
+      const listing = [{ sessionId: 'full-T-001' }];
+      const { home, project } = scene.run;
+      const claude = answerClaude(scene.root, {
+        agents: { text: JSON.stringify(listing) },
+      });
+
+      // Act
+      const shown = sut().join('\n');
+      await orderRetry(
+        { claude, home, confirm: async () => undefined },
+        project,
+        { item: 'T-001', message: undefined, mode: 'continue', cap },
+      );
+
+      // Assert
+      expect(shown).not.toContain(' has ended');
+      expect(scene.kinds().at(-1)).toBe('retry');
+    },
+  );
+
+  it.each([
+    {
+      given: 'no start was ever run',
+      events: () => [],
+      lines: ['toy builds nothing: T-001 is next', START],
+    },
+    {
+      given: 'the project is paused',
+      events: () => [pause()],
+      lines: ['toy is paused: craftory pause', START],
+    },
+    {
+      given: 'an item halted the project',
+      events: () => run('T-001', halted('T-001')),
+      lines: ['toy is halted: T-001: a new verb', `  ends with: ${ANY_ORDER}`],
+    },
+    {
+      given: 'the first item that is ready is parked',
+      events: () => [order('park', 'T-001')],
+      lines: ['toy builds nothing: T-002 is next', START],
+    },
+    {
+      given: 'an election names T-002',
+      events: () => {
+        elect('T-001', 'T-002');
+        return run('T-001', order('accept', 'T-001'));
+      },
+      lines: ['toy builds nothing: T-002 is next', START],
+    },
+    {
+      given: 'only a dependent of a parked item is left',
+      events: () => [order('park', 'T-001'), order('skip', 'T-002')],
+      lines: [
+        'toy is stalled: T-003 depends on T-001 (parked)',
+        `  ends with: the dependency ticked, or ${ANY_ORDER}`,
+      ],
+    },
+    {
+      given: 'each item is skipped',
+      events: () =>
+        ['T-001', 'T-002', 'T-003'].map((item) => order('skip', item)),
+      lines: [
+        'toy is done: every accepted item is done or skipped',
+        '  ends with: a new item, accepted',
+      ],
+    },
+    {
+      given: 'T-002 builds',
+      events: () => launch('T-002'),
+      lines: ['toy is building T-002', BUILDING],
+    },
+    {
+      given: 'a pause came while T-002 builds',
+      events: () => [...launch('T-002'), pause()],
+      lines: ['toy is building T-002', BUILDING],
+    },
+    {
+      given: 'a cleanup of T-001 runs',
+      events: () => [...run('T-001', done('T-001')), cleanup('T-001')],
+      lines: ['toy is cleaning up after T-001', BUILDING],
+    },
+  ])(
+    'Given $given, When the view is read, Then it opens with $lines',
+    ({ events, lines }) => {
+      // Arrange
+      const sut = view;
+      open();
+      append(...events());
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(result.slice(0, 2)).toEqual(lines);
+    },
+  );
+
+  it('Given a blocked item in a project that goes on, When the view is read, Then the next item and the blocked one are shown', () => {
+    // Arrange
+    const sut = view;
+    open();
+    append(...run('T-001', blocked('T-001')));
+
+    // Act
+    const result = sut({ onBlocked: 'next' });
+
+    // Assert
+    expect(result).toEqual([
+      'toy builds nothing: T-002 is next',
+      START,
+      ...stopped(`blocked: ${RED}`, 'craftory retry T-001'),
+      'done 0, open 2, skipped 0, proposed 0',
+    ]);
+  });
+
+  const failCheck = (): void =>
+    writeFileSync(
+      join(scene.home, 'cli-check.json'),
+      JSON.stringify({
+        version: '9.9.9',
+        failure: { problem: 'no hook\u001b ran', fix: 'claude\u001b install' },
+      }),
+    );
+
+  it.each([
+    {
+      given: 'an item is ready',
+      events: () => [],
+      lines: [
+        'toy is halted: claude 9.9.9: no hook  ran',
+        '  ends with: claude  install',
+      ],
+    },
+    {
+      given: 'the project is paused',
+      events: () => [pause()],
+      lines: ['toy is paused: craftory pause', START],
+    },
+    {
+      given: 'T-001 builds',
+      events: () => launch('T-001'),
+      lines: ['toy is building T-001', BUILDING],
+    },
+  ])(
+    'Given a last check of the CLI that failed and $given, When the view is read, Then it opens with $lines',
+    ({ events, lines }) => {
+      // Arrange
+      const sut = view;
+      open();
+      append(...events());
+      failCheck();
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(result.slice(0, 2)).toEqual(lines);
+    },
+  );
+
+  const toApprove = (item: string, figure: string): string =>
+    `${item} has an estimate to approve: ${figure}, cap 20 tokens`;
+  const approval = (item: string): string =>
+    `  ends with: craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`;
+
+  it('Given an estimate to approve on the next item, When the view is read, Then the project waits for it', () => {
+    // Arrange
+    const sut = view;
+    open();
+    append(estimate('T-001', 5));
+
+    // Act
+    const result = sut({ estimates: ALWAYS });
+
+    // Assert
+    expect(result).toEqual([
+      `toy is waiting: ${toApprove('T-001', '5 tokens')}`,
+      approval('T-001'),
+      toApprove('T-001', '5 tokens'),
+      approval('T-001'),
+      THREE_OPEN,
+    ]);
+  });
+
+  it.each([
+    {
+      given: 'an estimate to approve on another item',
+      events: () => [estimate('T-002', 5)],
+      settings: ALWAYS,
+      lines: [toApprove('T-002', '5 tokens'), approval('T-002')],
+    },
+    {
+      given: 'an item with no figure to approve',
+      events: () => [estimate('T-002')],
+      settings: ALWAYS,
+      lines: [toApprove('T-002', 'no estimate'), approval('T-002')],
+    },
+    {
+      given: 'an estimate under the threshold',
+      events: () => [estimate('T-002', 5)],
+      settings: { approval: 6 },
+      lines: [],
+    },
+    {
+      given: 'an estimate that was approved',
+      events: () => [estimate('T-002', 5), order('accept', 'T-002')],
+      settings: ALWAYS,
+      lines: [],
+    },
+    {
+      given: 'an estimate of an item that was parked',
+      events: () => [estimate('T-002', 5), order('park', 'T-002')],
+      settings: ALWAYS,
+      lines: [],
+    },
+  ])(
+    'Given $given, When the view is read, Then the next item is shown and the estimates are $lines',
+    ({ events, settings, lines }) => {
+      // Arrange
+      const sut = view;
+      open();
+      append(...events());
+
+      // Act
+      const result = sut({ estimates: settings });
+
+      // Assert
+      expect(result[0]).toBe('toy builds nothing: T-001 is next');
+      expect(afterHead(result)).toEqual(lines);
+    },
+  );
+
+  it('Given items in each standing and an id written twice, When the view is read, Then the proposed ones are named and each id is counted once', () => {
+    // Arrange
+    const sut = view;
+    open('T-001 T-002 T-003 T-004 +T-005 T-009 T-009 T-010 +T-011 T-012');
+    append(
+      order('skip', 'T-004'),
+      order('accept', 'T-005'),
+      order('park', 'T-012'),
+      ...run('T-001', done('T-001')),
+      order('accept', 'T-002'),
+    );
+
+    // Act
+    const result = sut();
+
+    // Assert
+    expect(result.slice(2)).toEqual([
+      'proposed: T-009, T-010',
+      ACCEPT_ALL,
+      'done 3, open 2, skipped 1, proposed 2',
+    ]);
+  });
+
+  it('Given a run that is open, When the view is read, Then the journal and the branch that start fetched stay as they were', () => {
+    // Arrange
+    const sut = view;
+    open();
+    append(...run('T-001', blocked('T-001')), ...launch('T-002'));
+    fetchDefaultBranch(scene.path);
+    const branch = git(scene.path, 'rev-parse', 'refs/craftory/default');
+    const before = scene.journal();
+    publish(join(scene.root, 'author'), 'BACKLOG.md', backlogOf('T-010'));
+
+    // Act
+    const result = sut();
+
+    // Assert
+    expect(result).toContain('proposed: T-010');
+    expect(scene.journal()).toEqual(before);
+    expect(git(scene.path, 'rev-parse', 'refs/craftory/default')).toBe(branch);
+  });
+
+  it('Given an item published while T-001 builds, When its run has ended, Then the view shows it as proposed', async () => {
+    // Arrange
+    const sut = view;
+    open('T-001');
+    publish(
+      join(scene.root, 'author'),
+      'BACKLOG.md',
+      backlogOf('+T-001 T-010'),
+    );
+    await toEnd(start({ ...scene.run, item: 'T-001' }));
+
+    // Act
+    const result = sut();
+
+    // Assert
+    expect(scene.launchesOf('T-010')).toEqual([]);
+    expect(result).toEqual([
+      'toy is waiting: not accepted yet: T-010',
+      ACCEPT_ALL,
+      'proposed: T-010',
+      ACCEPT_ALL,
+      'done 1, open 0, skipped 0, proposed 1',
+    ]);
+  });
+
+  it('Given a remote that is gone, When the view is read, Then it throws', () => {
+    // Arrange
+    const sut = view;
+    open();
+    rmSync(remoteIn(scene.root), { recursive: true });
+
+    // Act / Assert
+    expect(() => sut()).toThrow('Command failed: git fetch');
+  });
+});
```

**1. GREEN**

```diff
diff --git a/src/estimate.ts b/src/estimate.ts
index 91070f9..f0532b9 100644
--- a/src/estimate.ts
+++ b/src/estimate.ts
@@ -182,7 +182,7 @@ const isDue = (
   return last.tokens !== tokens || last.cap !== cap;
 };
 
-const approvalState = (item: string, shown: string): ProjectState => ({
+export const approvalState = (item: string, shown: string): ProjectState => ({
   state: 'waiting',
   reason: `${item} has an estimate to approve: ${shown}`,
   endedBy: `craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`,
diff --git a/src/project-state.ts b/src/project-state.ts
index fab58e1..0850dc8 100644
--- a/src/project-state.ts
+++ b/src/project-state.ts
@@ -20,11 +20,13 @@ export type ProjectState = {
   readonly endedBy: string;
 };
 
+const LINE_END = '\n';
 const REASON_SEPARATOR = '; ';
-const ID_SEPARATOR = ', ';
 const ITEM_ORDER = 'craftory retry, accept, skip or park <item>';
 const CAPPED_ORDER = 'craftory retry --cap <tokens>, skip or park <item>';
 const MIXED_ORDER = `${ITEM_ORDER}; for a capped item, ${CAPPED_ORDER}`;
+export const PROPOSED_ORDER = 'craftory accept or park <item>';
+export const ID_SEPARATOR = ', ';
 const DONE: ProjectState = {
   state: 'done',
   reason: 'every accepted item is done or skipped',
@@ -145,21 +147,24 @@ const blockedState = (
   };
 };
 
-const proposedState = ({
+export const proposedIds = ({
   events,
   path,
   items,
-}: Scope): ProjectState | undefined => {
-  const proposed = items
+}: Scope): readonly string[] =>
+  items
     .filter(
       ({ done, id }) => !done && standingOf(events, path, id) === 'proposed',
     )
     .map(({ id }) => id);
+
+const proposedState = (scope: Scope): ProjectState | undefined => {
+  const proposed = proposedIds(scope);
   if (proposed.length === 0) return undefined;
   return {
     state: 'waiting',
     reason: `not accepted yet: ${proposed.join(ID_SEPARATOR)}`,
-    endedBy: 'craftory accept or park <item>',
+    endedBy: PROPOSED_ORDER,
   };
 };
 
@@ -205,14 +210,22 @@ const isTold = (
   );
 };
 
+export const endedBy = (order: string): string => `  ends with: ${order}`;
+
+export const stateLines = (
+  name: string,
+  state: ProjectState,
+): readonly string[] => [
+  `${name} is ${state.state}: ${state.reason}`,
+  endedBy(state.endedBy),
+];
+
 export const tell = (
   home: string,
   { name, path }: Project,
   state: ProjectState,
 ): void => {
-  console.log(
-    `${name} is ${state.state}: ${state.reason}\n  ends with: ${state.endedBy}`,
-  );
+  console.log(stateLines(name, state).join(LINE_END));
   const journal = journalPath(home);
   if (isTold(readJournalSoFar(journal), path, state)) return;
   appendEvent(journal, { kind: 'state', path, ...state });
diff --git a/src/status-view.ts b/src/status-view.ts
new file mode 100644
index 0000000..db5032d
--- /dev/null
+++ b/src/status-view.ts
@@ -0,0 +1,196 @@
+import { readItems } from './backlog.ts';
+import { lastCheck } from './cli-check.ts';
+import {
+  fetchDefaultBranch,
+  LOOK_BRANCH,
+  readFromDefaultBranch,
+} from './default-branch.ts';
+import { approvalState, pendingEstimate } from './estimate.ts';
+import { needsApproval } from './estimate-settings.ts';
+import {
+  type HandOff,
+  lastHandOff,
+  openRun,
+  promptAfter,
+  unsettledHandOff,
+} from './hand-off.ts';
+import { journalPath } from './home.ts';
+import { type JournalEvent, readJournalSoFar } from './journal.ts';
+import { onBlockedOf } from './on-blocked.ts';
+import { printable } from './printable.ts';
+import {
+  endedBy,
+  ID_SEPARATOR,
+  PROPOSED_ORDER,
+  type ProjectState,
+  proposedIds,
+  restingState,
+  stateLines,
+} from './project-state.ts';
+import type { Project } from './registry.ts';
+import { nextItem, type Scope } from './scheduler.ts';
+import {
+  awaitedMerge,
+  openItems,
+  type Standing,
+  standingEvent,
+  standingOf,
+} from './scope.ts';
+
+export type Look = { readonly home: string; readonly project: Project };
+
+type Read = Look & { readonly scope: Scope };
+type Lines = readonly string[];
+type Stopped = Extract<
+  JournalEvent,
+  { readonly kind: 'blocked' | 'capped' | 'awaiting-merge' }
+>;
+
+const RUN_ORDER =
+  'its status; when no craftory start runs, craftory start goes on with it';
+const MERGE_ORDER = 'the pull request merged or closed';
+const COUNTS: Readonly<Record<string, Standing>> = {
+  done: 'done',
+  open: 'accepted',
+  skipped: 'skipped',
+  proposed: 'proposed',
+};
+
+const isTicked = ({ items }: Scope, id: string): boolean =>
+  items.some((item) => item.id === id && item.done);
+
+// The CLI is checked right before a launch: its failure holds a project only when an item is ready.
+const checkState = (home: string): ProjectState | undefined => {
+  const { version, failure } = lastCheck(home) ?? {};
+  if (failure === undefined) return undefined;
+  return {
+    state: 'halted',
+    reason: printable(`claude ${version}: ${failure.problem}`),
+    endedBy: printable(failure.fix),
+  };
+};
+
+const estimateState = (
+  { project, scope }: Read,
+  item: string,
+): ProjectState | undefined => {
+  const pending = pendingEstimate(scope.events, scope.path, item);
+  if (pending === undefined) return undefined;
+  const { tokens, cap } = pending;
+  if (!needsApproval(project.estimates, tokens)) return undefined;
+  const figure = tokens === undefined ? 'no estimate' : `${tokens} tokens`;
+  return approvalState(item, `${figure}, cap ${cap} tokens`);
+};
+
+const readyItem = ({ home, scope }: Read): string | undefined => {
+  const last = lastHandOff(home, scope.path);
+  return nextItem(scope, last && promptAfter(last));
+};
+
+// In the order in which a start meets them.
+const restLines = (read: Read): Lines => {
+  const { home, project, scope } = read;
+  const item = readyItem(read);
+  const state =
+    restingState(scope, onBlockedOf(project)) ??
+    checkState(home) ??
+    (item && estimateState(read, item));
+  if (state) return stateLines(project.name, state);
+  return [
+    `${project.name} builds nothing: ${item} is next`,
+    endedBy('craftory start'),
+  ];
+};
+
+const runLines = ({ project }: Read, { item, cleans }: HandOff): Lines => [
+  `${project.name} is ${cleans === undefined ? 'building' : 'cleaning up after'} ${item}`,
+  endedBy(RUN_ORDER),
+];
+
+const headLines = (read: Read): Lines => {
+  const building = unsettledHandOff(read.home, read.scope.path);
+  return building === undefined ? restLines(read) : runLines(read, building);
+};
+
+const isStop = (event: JournalEvent): event is Stopped =>
+  event.kind === 'blocked' ||
+  event.kind === 'capped' ||
+  event.kind === 'awaiting-merge';
+
+// A retry gives its item no new standing. A line lost from the backlog is no proof that its item is done.
+const stoppedIn = ({ home, scope }: Read): readonly Stopped[] => {
+  const { events, path } = scope;
+  const retried = openRun(home, path)?.item;
+  return events
+    .filter(isStop)
+    .filter((event) => standingEvent(events, path, event.item) === event)
+    .filter(({ item }) => item !== retried && !isTicked(scope, item));
+};
+
+// A retry is refused until then.
+const busyWith = ({ home, scope }: Read): string | undefined =>
+  unsettledHandOff(home, scope.path)?.item ??
+  awaitedMerge(scope.events, scope.path)?.item;
+
+const stoppedLines = (read: Read, stopped: Stopped): Lines => {
+  const { item, kind } = stopped;
+  if (kind === 'awaiting-merge')
+    return [
+      `${item} waits for the merge of ${stopped.url}`,
+      endedBy(MERGE_ORDER),
+    ];
+  const retry = kind === 'capped' ? `--cap <tokens> ${item}` : item;
+  const busy = busyWith(read);
+  const once = busy === undefined ? '' : ` once ${busy} has ended`;
+  return [
+    `${item} is ${kind}: ${stopped.reason}`,
+    endedBy(`craftory skip or park ${item}, or craftory retry ${retry}${once}`),
+  ];
+};
+
+const estimateLines = (read: Read): Lines => {
+  const { events, path, items } = read.scope;
+  return openItems(events, path, items).flatMap(({ id }) => {
+    const state = estimateState(read, id);
+    return state === undefined ? [] : [state.reason, endedBy(state.endedBy)];
+  });
+};
+
+const proposedLines = ({ scope }: Read): Lines => {
+  const proposed = [...new Set(proposedIds(scope))];
+  if (proposed.length === 0) return [];
+  return [`proposed: ${proposed.join(ID_SEPARATOR)}`, endedBy(PROPOSED_ORDER)];
+};
+
+const countsLine = ({ scope }: Read): string => {
+  const { events, path, items } = scope;
+  const standings = [...new Set(items.map(({ id }) => id))].map((id) =>
+    isTicked(scope, id) ? 'done' : standingOf(events, path, id),
+  );
+  return Object.entries(COUNTS)
+    .map(([name, standing]) => {
+      const { length } = standings.filter((other) => other === standing);
+      return `${name} ${length}`;
+    })
+    .join(ID_SEPARATOR);
+};
+
+// The journal is read last: a run may end while git answers.
+const scopeOf = ({ home, project }: Look): Scope => {
+  const { path, backlog } = project;
+  fetchDefaultBranch(path, LOOK_BRANCH);
+  const items = readItems(readFromDefaultBranch(path, backlog, LOOK_BRANCH));
+  return { events: readJournalSoFar(journalPath(home)), path, items };
+};
+
+export const statusView = (look: Look): Lines => {
+  const read = { ...look, scope: scopeOf(look) };
+  const stopped = stoppedIn(read);
+  return [
+    ...headLines(read),
+    ...stopped.flatMap((event) => stoppedLines(read, event)),
+    ...estimateLines(read),
+    ...proposedLines(read),
+    countsLine(read),
+  ];
+};
```

GUARD: test/project-state.test.ts, test/loop.test.ts and test/estimate.test.ts compare the text of `tell` and of an estimate to approve. They pass before and after, unchanged.

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx --no-install vitest run test/status-view.test.ts test/project-state.test.ts test/estimate.test.ts test/loop.test.ts & c=$!; wait $a && wait $b && wait $c
```

### Commit

`feat: build the view of a project from its journal and its backlog`

## Part 6 — The open run in the view, and the command

### Context

- `src/budget.ts`: `spendLine(home, project, run: HandOff): string`; `runBudget`, taken out of `cleanupExcess`. `itemBudget` keeps its signature.
- `src/status-view.ts`: the lines of the open run, and `claude` in `Look`.
- `src/cli.ts`: `craftory status` in `USAGE` and in `craftory`. It prints one line per entry. An argument is a usage error.
- `test/budget.test.ts`, `test/status-view.test.ts`, `test/cli.test.ts`.

```
toy is building T-002
  ends with: its status; when no craftory start runs, craftory start goes on with it
  session: toy-T-002-1, waiting (input needed) for 4 min: claude attach 92888960 opens it
  silence: <silenceOf>              only when it says something, for a run that is open with no status written
  phase: implementation             not for a cleanup, and only when the run record names one
  spend: 3487598 of 20000000 tokens
  ask, for 4 min: toy-T-002-1 waits for the owner on a question: claude attach 92888960 opens it
```

- From the parts before: `ageOf` (src/age.ts), `sessionStateOf` (src/session-state.ts), `listedSessions` and `livenessOf`
  (src/session-host.ts), `runRecord` and `phaseIn` (src/run-record.ts), `askLine` and `pendingAsks` (src/asks.ts), `silenceOf` (src/silence.ts).
- Lesson 001: git, then `claude agents`, then the journal. The listing is read whole, since the run is not known yet. A test writes the end of the run while claude answers.
- Lesson 008: a session with no transcript, or not seen yet, gives `at least <spent> of <cap> tokens: a session has no transcript`.
- A cleanup counts against the system cap, by the name of its session. An item counts all its launches.
- An ask is pending only while its run is open. A session that wrote its status is ending: its silence is not shown.
- A listing that prints nothing is `undefined` from `listedSessions`: the session is then `unknown`.
- Public surface: the command. `USAGE` is its document, and one regular expression in test/cli.test.ts holds the whole of it.
- Tests. `writeTranscript(directory)` of test/session.ts writes the recorded transcript: 87,598 tokens, and the run key `RUN_ID`.
  `recordEvent(home, payload)` ties it to a session. `scene.meanwhile(command, …events)` writes journal lines while claude answers.

### TDD steps

**1. RED** — test/budget.test.ts. Run it: the 5 rows of `When its spend is told` fail, `sut is not a function`.

```diff
diff --git a/test/budget.test.ts b/test/budget.test.ts
index b03ee8f..a1f615e 100644
--- a/test/budget.test.ts
+++ b/test/budget.test.ts
@@ -7,6 +7,7 @@ import {
   itemBudget,
   refuseNoRaise,
   refuseSpent,
+  spendLine,
 } from '../src/budget.ts';
 import { lastHandOff, type Run } from '../src/hand-off.ts';
 import { appendEvent, type Transition } from '../src/journal.ts';
@@ -234,6 +235,57 @@ describe('the budget of an item', () => {
     expect(result?.reason).toContain('is not JSON');
     expect(result?.reason).not.toContain('\u001b');
   });
+
+  const NOT_WHOLE = ': a session has no transcript';
+
+  it.each([
+    {
+      given: 'an item with two launches',
+      lines: [...launch('T-001', 'first'), ...launch('T-001', 'second')],
+      spent: ['first', 'second'],
+      expected: '20 of 100 tokens',
+    },
+    {
+      given: 'an item whose first launch has no transcript',
+      lines: [...launch('T-001', 'first'), ...launch('T-001', 'second')],
+      spent: ['second'],
+      expected: `at least 10 of 100 tokens${NOT_WHOLE}`,
+    },
+    {
+      given: 'a launch with no session line',
+      lines: launch('T-001', 'first').slice(0, 1),
+      spent: [],
+      expected: `at least 0 of 100 tokens${NOT_WHOLE}`,
+    },
+    {
+      given: 'a cleanup',
+      lines: [...launch('T-001', 'first'), ...cleanup('T-001', 'cleaner')],
+      spent: ['first', 'cleaner'],
+      expected: '10 of 5 tokens',
+    },
+    {
+      given: 'a cleanup with no transcript',
+      lines: [...launch('T-001', 'first'), ...cleanup('T-001', 'cleaner')],
+      spent: ['first'],
+      expected: `at least 0 of 5 tokens${NOT_WHOLE}`,
+    },
+  ])(
+    'Given $given, When its spend is told, Then the line is "$expected"',
+    ({ lines, spent, expected }) => {
+      // Arrange
+      const sut = spendLine;
+      openJournal(lines);
+      for (const name of spent) recordSpend(home, name, 10);
+      const run = lastHandOff(home, TOY);
+      if (run === undefined) throw new Error('no run');
+
+      // Act
+      const result = sut(home, PROJECT, run);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
 });
 
 describe('refuseSpent', () => {
```

**1. GREEN**

```diff
diff --git a/src/budget.ts b/src/budget.ts
index 7848ec1..b81efa1 100644
--- a/src/budget.ts
+++ b/src/budget.ts
@@ -1,6 +1,6 @@
 import { capsOf } from './caps.ts';
 import { pendingDiscard } from './cleanup.ts';
-import { linesOf, type Run } from './hand-off.ts';
+import { type HandOff, linesOf, type Run } from './hand-off.ts';
 import type { JournalEvent, Transition } from './journal.ts';
 import { type SessionSpend, spendOf } from './meter.ts';
 import { printable } from './printable.ts';
@@ -49,24 +49,68 @@ const cappedTokensOf = (
     .map(({ tokens }) => tokens);
 
 // The runs before a fresh retry count too, or each fresh retry would have a whole new cap.
-export const itemBudget = (
+const itemRows = (
   home: string,
-  project: Project,
+  path: string,
   item: string,
-): Budget => {
-  const { path } = project;
-  const lines = linesOf(home, path);
-  const rows = spendOf(
+): readonly SessionSpend[] =>
+  spendOf(
     home,
     path,
     (session) => session.kind === 'launch' && session.item === item,
   );
+
+const budgetOf = (
+  home: string,
+  project: Project,
+  item: string,
+  rows: readonly SessionSpend[],
+): Budget => {
+  const lines = linesOf(home, project.path);
   return {
     spent: Math.max(sumOf(rows), ...cappedTokensOf(lines, item)),
     cap: Math.max(capsOf(project).item, ...raisesOf(lines, item)),
   };
 };
 
+export const itemBudget = (
+  home: string,
+  project: Project,
+  item: string,
+): Budget => budgetOf(home, project, item, itemRows(home, project.path, item));
+
+const runRows = (
+  home: string,
+  { path, item, name, cleans }: HandOff,
+): readonly SessionSpend[] =>
+  cleans === undefined
+    ? itemRows(home, path, item)
+    : spendOf(home, path, (session) => session.name === name);
+
+const runBudget = (
+  home: string,
+  project: Project,
+  { item, cleans }: HandOff,
+  rows: readonly SessionSpend[],
+): Budget =>
+  cleans === undefined
+    ? budgetOf(home, project, item, rows)
+    : { spent: sumOf(rows), cap: capsOf(project).system };
+
+export const spendLine = (
+  home: string,
+  project: Project,
+  run: HandOff,
+): string => {
+  const rows = runRows(home, run);
+  const { spent, cap } = runBudget(home, project, run, rows);
+  const shown = `${spent} of ${cap} tokens`;
+  const isWhole =
+    run.session !== undefined &&
+    rows.every(({ tokens }) => tokens !== undefined);
+  return isWhole ? shown : `at least ${shown}: a session has no transcript`;
+};
+
 export const refuseSpent = (budget: Budget, item: string): void => {
   if (!isReached(budget)) return;
   const { spent, cap } = budget;
@@ -101,13 +145,12 @@ const itemExcess = (
 const cleanupExcess = (
   home: string,
   project: Project,
-  { path, name }: Run,
+  run: Run,
 ): Excess | undefined => {
-  const cap = capsOf(project).system;
-  const rows = spendOf(home, path, (session) => session.name === name);
-  const spent = sumOf(rows);
-  if (!isReached({ spent, cap })) return undefined;
-  const reason = `${name} spent ${spent} of ${cap} tokens: craftory policy system-cap=<tokens> raises the cap of the next one`;
+  const budget = runBudget(home, project, run, runRows(home, run));
+  if (!isReached(budget)) return undefined;
+  const { spent, cap } = budget;
+  const reason = `${run.name} spent ${spent} of ${cap} tokens: craftory policy system-cap=<tokens> raises the cap of the next one`;
   return { tokens: spent, reason };
 };
 
```

GUARD: the other tests of test/budget.test.ts, test/item-cap.test.ts and test/cleanup-cap.test.ts hold `itemBudget` and the reason of a stop at a cap. They pass before and after, unchanged.

**2. RED** — test/status-view.test.ts. Run it: 11 fail, 37 pass.

| Tests of `a run that is open` | Why they fail |
|---|---|
| The whole view; the session rows; no session line; a cleanup; a listing that prints nothing | The view stops after `ends with:` |
| Two pending asks | `expected [] to deeply equal [ …(2) ]` |
| A session that ended, 2 rows | No session line |
| A run that ends while claude answers | Claude is not asked: the view still says `is building` |

GUARD, in the same diff: `an ask that ended` and `an ask of a run that is closed` expect no ask line, and none is printed yet. They fail if a pending ask is read with no look at its end or at its run.

```diff
diff --git a/test/status-view.test.ts b/test/status-view.test.ts
index 60a42f7..d1ca0ed 100644
--- a/test/status-view.test.ts
+++ b/test/status-view.test.ts
@@ -1,15 +1,18 @@
 import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
-import { afterEach, describe, expect, it } from 'vitest';
+import { afterEach, describe, expect, it, vi } from 'vitest';
+import type { AskKind } from '../src/asks.ts';
 import { fetchDefaultBranch } from '../src/default-branch.ts';
 import type { Transition } from '../src/journal.ts';
+import { recordEvent } from '../src/recorder.ts';
 import type { Project } from '../src/registry.ts';
 import { orderRetry } from '../src/retry.ts';
 import { start } from '../src/start.ts';
 import { statusView } from '../src/status-view.ts';
 import { answerClaude } from './claude.ts';
 import { git, publish, remoteIn } from './git.ts';
-import { openScene, PULL_REQUEST, type Scene, toEnd } from './scene.ts';
+import { openScene, PULL_REQUEST, RUN_ID, type Scene, toEnd } from './scene.ts';
+import { writeTranscript } from './session.ts';
 
 const RED = 'BLOCKED build: tests are red';
 const SPENT = '3 of 2 tokens spent';
@@ -53,6 +56,7 @@ describe('statusView', () => {
   };
   const view = (settings: Partial<Project> = {}): readonly string[] =>
     statusView({
+      claude: scene.run.claude,
       home: scene.home,
       project: { ...scene.run.project, ...settings },
     });
@@ -530,6 +534,279 @@ describe('statusView', () => {
     },
   );
 
+  describe('a run that is open', () => {
+    const NOW = Date.now();
+    const FOUR_MINUTES_MS = 240_000;
+    const BEFORE = new Date(NOW - FOUR_MINUTES_MS).toISOString();
+    const FULL_ID = 'full-T-002';
+    const NAME = 'toy-T-002';
+    const ATTACH = 'claude attach short-T-002 opens it';
+    const UNSPENT =
+      '  spend: at least 0 of 20000000 tokens: a session has no transcript';
+    const QUESTION = `  ask, for 4 min: ${NAME} waits for the owner on a question: ${ATTACH}`;
+    const WAITING = {
+      sessionId: FULL_ID,
+      pid: 4343,
+      status: 'waiting',
+      waitingFor: 'input needed',
+    };
+
+    const listed = (...sessions: readonly object[]): void => {
+      answerClaude(scene.root, { agents: { text: JSON.stringify(sessions) } });
+    };
+    const asked = (ask: AskKind, since = BEFORE): Transition => ({
+      kind: 'ask',
+      path: scene.path,
+      fullId: FULL_ID,
+      ask,
+      since,
+    });
+    const answered = (since: string): Transition => ({
+      kind: 'ask-ended',
+      path: scene.path,
+      fullId: FULL_ID,
+      since,
+    });
+    const record = (payload: object): void =>
+      recordEvent(
+        scene.home,
+        JSON.stringify({ session_id: FULL_ID, ...payload }),
+      );
+    const writeRecord = (record: string): void => {
+      const records = join(scene.path, '.git', 'craft-runs');
+      mkdirSync(records);
+      writeFileSync(join(records, `${RUN_ID}.md`), record);
+    };
+    const openRun = (words?: string): void => {
+      open(words);
+      vi.setSystemTime(NOW);
+      append(...launch('T-002'));
+      listed(WAITING);
+    };
+
+    it('Given a run that waits, a blocked, a skipped, a ticked and a proposed item, When the view is read, Then each line of the journal is in it', () => {
+      // Arrange
+      const sut = view;
+      open('T-001 T-002 T-003 T-004 +T-005 T-009');
+      vi.setSystemTime(NOW);
+      append(
+        order('skip', 'T-004'),
+        ...run('T-001', blocked('T-001')),
+        ...launch('T-002'),
+        asked('question'),
+      );
+      listed(WAITING);
+      record({
+        transcript_path: writeTranscript(scene.root),
+        hook_event_name: 'UserPromptSubmit',
+      });
+      writeRecord(`${RUN_ID} build PHASE-START(build): 2026-12-22T21:44:47Z\n`);
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(result).toEqual([
+        'toy is building T-002',
+        BUILDING,
+        `  session: ${NAME}, waiting (input needed) for 4 min: ${ATTACH}`,
+        '  phase: build',
+        '  spend: 87598 of 20000000 tokens',
+        QUESTION,
+        ...stopped(
+          `blocked: ${RED}`,
+          'craftory retry T-001 once T-002 has ended',
+        ),
+        'proposed: T-009',
+        ACCEPT_ALL,
+        'done 1, open 2, skipped 1, proposed 1',
+      ]);
+    });
+
+    it.each([
+      {
+        given: 'two pending asks',
+        events: () => [
+          asked('question'),
+          asked('dialog', new Date(NOW).toISOString()),
+        ],
+        lines: [
+          QUESTION,
+          `  ask, for less than 1 min: ${NAME} waits for the owner on an open dialog: ${ATTACH}`,
+        ],
+      },
+      {
+        given: 'an ask that ended',
+        events: () => [asked('question'), answered(BEFORE)],
+        lines: [],
+      },
+      {
+        given: 'an ask of a run that is closed',
+        events: () => [asked('question'), blocked('T-002')],
+        lines: [],
+      },
+    ])(
+      'Given $given, When the view is read, Then its asks are $lines',
+      ({ events, lines }) => {
+        // Arrange
+        const sut = view;
+        openRun();
+        append(...events());
+
+        // Act
+        const result = sut();
+
+        // Assert
+        expect(result.filter((line) => line.startsWith('  ask'))).toEqual(
+          lines,
+        );
+      },
+    );
+
+    it.each([
+      {
+        given: 'a busy session',
+        session: { ...WAITING, status: 'busy' },
+        lines: [`  session: ${NAME}, busy: ${ATTACH}`],
+      },
+      {
+        given: 'a session with no process',
+        session: { sessionId: FULL_ID },
+        lines: [
+          `  session: ${NAME}, dead`,
+          `  silence: ${NAME} is dead, with no status`,
+        ],
+      },
+      {
+        given: 'a session that is not listed',
+        session: {},
+        lines: [
+          `  session: ${NAME}, unknown`,
+          `  silence: ${NAME} may be alive or dead: the session listing does not show it`,
+        ],
+      },
+    ])(
+      'Given $given and nothing recorded, When the view is read, Then no time and no phase is shown',
+      ({ session, lines }) => {
+        // Arrange
+        const sut = view;
+        openRun();
+        listed(session);
+
+        // Act
+        const result = sut();
+
+        // Assert
+        expect(result.slice(2, -1)).toEqual([...lines, UNSPENT]);
+      },
+    );
+
+    it('Given a listing that prints nothing, When the view is read, Then the session is unknown', () => {
+      // Arrange
+      const sut = view;
+      openRun();
+      answerClaude(scene.root, { agents: { text: '' } });
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(result[2]).toBe(`  session: ${NAME}, unknown`);
+    });
+
+    it.each([
+      {
+        given: 'a status that is written',
+        end: () => {
+          mkdirSync(stateDirOf('T-002'));
+          writeFileSync(join(stateDirOf('T-002'), 'status'), `${RED}\n`);
+        },
+      },
+      {
+        given: 'a line that closes the run',
+        end: () => append(blocked('T-002')),
+      },
+    ])(
+      'Given a session that ended and $given, When the view is read, Then its silence is not shown',
+      ({ end }) => {
+        // Arrange
+        const sut = view;
+        openRun();
+        listed({ sessionId: FULL_ID });
+        end();
+
+        // Act
+        const result = sut();
+
+        // Assert
+        expect(result.slice(2, 4)).toEqual([
+          `  session: ${NAME}, dead`,
+          UNSPENT,
+        ]);
+      },
+    );
+
+    it('Given a launch with no session line, When the view is read, Then the session is not seen yet and its spend is not zero', () => {
+      // Arrange
+      const sut = view;
+      open();
+      append(...launch('T-002').slice(0, 1));
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(result.slice(0, -1)).toEqual([
+        'toy is building T-002',
+        BUILDING,
+        `  session: ${NAME}, not seen yet`,
+        UNSPENT,
+      ]);
+    });
+
+    it('Given a cleanup, When the view is read, Then it counts against the system cap and shows no phase', () => {
+      // Arrange
+      const sut = view;
+      open();
+      const name = 'toy-cleanup-T-001';
+      append(...run('T-001', done('T-001')), cleanup('T-001'), {
+        kind: 'session',
+        path: scene.path,
+        name,
+        shortId: 'short',
+        fullId: FULL_ID,
+      });
+      listed({ ...WAITING, status: 'busy' });
+      record({ transcript_path: writeTranscript(scene.root) });
+      writeRecord(`${RUN_ID} build PHASE-START(build): 2026-12-22T21:44:47Z\n`);
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(result.slice(0, -1)).toEqual([
+        'toy is cleaning up after T-001',
+        BUILDING,
+        `  session: ${name}, busy for less than 1 min: claude attach short opens it`,
+        '  spend: 87598 of 1000000 tokens',
+      ]);
+    });
+
+    it('Given a run that ends while claude answers, When the view is read, Then its end is shown', () => {
+      // Arrange
+      const sut = view;
+      open();
+      append(...launch('T-002'));
+      scene.meanwhile('agents', blocked('T-002'), settled('T-002'));
+
+      // Act
+      const result = sut();
+
+      // Assert
+      expect(result[0]).toBe(`toy is waiting: T-002 is blocked: ${RED}`);
+    });
+  });
+
   it('Given items in each standing and an id written twice, When the view is read, Then the proposed ones are named and each id is counted once', () => {
     // Arrange
     const sut = view;
```

**2. GREEN**

```diff
diff --git a/src/status-view.ts b/src/status-view.ts
index db5032d..305477c 100644
--- a/src/status-view.ts
+++ b/src/status-view.ts
@@ -1,4 +1,7 @@
+import { ageOf } from './age.ts';
+import { type Ask, askLine, pendingAsks } from './asks.ts';
 import { readItems } from './backlog.ts';
+import { spendLine } from './budget.ts';
 import { lastCheck } from './cli-check.ts';
 import {
   fetchDefaultBranch,
@@ -12,6 +15,7 @@ import {
   lastHandOff,
   openRun,
   promptAfter,
+  type Run,
   unsettledHandOff,
 } from './hand-off.ts';
 import { journalPath } from './home.ts';
@@ -27,7 +31,9 @@ import {
   restingState,
   stateLines,
 } from './project-state.ts';
+import { eventsOf } from './recorder.ts';
 import type { Project } from './registry.ts';
+import { phaseIn, runRecord } from './run-record.ts';
 import { nextItem, type Scope } from './scheduler.ts';
 import {
   awaitedMerge,
@@ -36,10 +42,26 @@ import {
   standingEvent,
   standingOf,
 } from './scope.ts';
+import {
+  type ListedSession,
+  type Liveness,
+  listedSessions,
+  livenessOf,
+} from './session-host.ts';
+import { type SessionState, sessionStateOf } from './session-state.ts';
+import { silenceOf } from './silence.ts';
+import { holdsStatus } from './state-dir.ts';
 
-export type Look = { readonly home: string; readonly project: Project };
+export type Look = {
+  readonly claude: string;
+  readonly home: string;
+  readonly project: Project;
+};
 
-type Read = Look & { readonly scope: Scope };
+type Read = Look & {
+  readonly listing: readonly ListedSession[];
+  readonly scope: Scope;
+};
 type Lines = readonly string[];
 type Stopped = Extract<
   JournalEvent,
@@ -102,14 +124,76 @@ const restLines = (read: Read): Lines => {
   ];
 };
 
-const runLines = ({ project }: Read, { item, cleans }: HandOff): Lines => [
-  `${project.name} is ${cleans === undefined ? 'building' : 'cleaning up after'} ${item}`,
+const isClosed = (home: string, { path, stateDir }: Run): boolean =>
+  openRun(home, path)?.stateDir !== stateDir;
+
+// An ask is pending only while its run is open.
+const asksOf = (home: string, run: Run): readonly Ask[] =>
+  isClosed(home, run) ? [] : pendingAsks(home, run.fullId);
+
+const phaseLines = (home: string, run: Run): Lines => {
+  if (run.cleans !== undefined) return [];
+  const phase = phaseIn(runRecord(home, run) ?? '');
+  return phase === undefined ? [] : [`  phase: ${phase}`];
+};
+
+const sessionLine = (
+  { name, shortId }: Run,
+  liveness: Liveness,
+  { state, since }: SessionState,
+): string => {
+  const lasting = since === undefined ? '' : ` for ${ageOf(since)}`;
+  const opening =
+    liveness === 'alive' ? `: claude attach ${shortId} opens it` : '';
+  return `  session: ${name}, ${state}${lasting}${opening}`;
+};
+
+// A session that wrote its status ends: its silence means nothing.
+const silenceLines = (home: string, run: Run, liveness: Liveness): Lines => {
+  if (isClosed(home, run) || holdsStatus(run.stateDir)) return [];
+  const silence = silenceOf(liveness, home, run);
+  return silence === undefined ? [] : [`  silence: ${silence}`];
+};
+
+const sessionLines = ({ home, listing }: Read, run: Run): Lines => {
+  const { fullId } = run;
+  const listed = listing.find(({ sessionId }) => sessionId === fullId);
+  const liveness = livenessOf(listed);
+  const events = eventsOf(home, fullId);
+  const state = sessionStateOf(listed, { events, asks: asksOf(home, run) });
+  return [
+    sessionLine(run, liveness, state),
+    ...silenceLines(home, run, liveness),
+    ...phaseLines(home, run),
+  ];
+};
+
+const askLines = (home: string, run: Run): Lines =>
+  asksOf(home, run).map(
+    (ask) => `  ask, for ${ageOf(ask.since)}: ${askLine(run, ask)}`,
+  );
+
+const runLines = (read: Read, building: HandOff): Lines => {
+  const { home, project } = read;
+  const { name, session } = building;
+  const spend = `  spend: ${spendLine(home, project, building)}`;
+  if (session === undefined) return [`  session: ${name}, not seen yet`, spend];
+  const { shortId, fullId } = session;
+  const run = { ...building, shortId, fullId };
+  return [...sessionLines(read, run), spend, ...askLines(home, run)];
+};
+
+const buildingLines = (read: Read, building: HandOff): Lines => [
+  `${read.project.name} is ${building.cleans === undefined ? 'building' : 'cleaning up after'} ${building.item}`,
   endedBy(RUN_ORDER),
+  ...runLines(read, building),
 ];
 
 const headLines = (read: Read): Lines => {
   const building = unsettledHandOff(read.home, read.scope.path);
-  return building === undefined ? restLines(read) : runLines(read, building);
+  return building === undefined
+    ? restLines(read)
+    : buildingLines(read, building);
 };
 
 const isStop = (event: JournalEvent): event is Stopped =>
@@ -175,16 +259,18 @@ const countsLine = ({ scope }: Read): string => {
     .join(ID_SEPARATOR);
 };
 
-// The journal is read last: a run may end while git answers.
-const scopeOf = ({ home, project }: Look): Scope => {
-  const { path, backlog } = project;
+// The journal is read last: a run may end while git and claude answer.
+const readAll = (look: Look): Read => {
+  const { path, backlog } = look.project;
   fetchDefaultBranch(path, LOOK_BRANCH);
   const items = readItems(readFromDefaultBranch(path, backlog, LOOK_BRANCH));
-  return { events: readJournalSoFar(journalPath(home)), path, items };
+  const listing = listedSessions(look.claude) ?? [];
+  const events = readJournalSoFar(journalPath(look.home));
+  return { ...look, listing, scope: { events, path, items } };
 };
 
 export const statusView = (look: Look): Lines => {
-  const read = { ...look, scope: scopeOf(look) };
+  const read = readAll(look);
   const stopped = stoppedIn(read);
   return [
     ...headLines(read),
```

**3. RED** — test/cli.test.ts. Run it: 22 fail, 153 pass.

| Tests | Why they fail |
|---|---|
| `status`, 2 tests | The command is not known: the usage is thrown |
| `it throws its usage`, 20 rows, `status T-001` included | The usage does not name `craftory status` |

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 2ec08d1..46a251b 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -2142,6 +2142,39 @@ describe('craftory', () => {
     });
   });
 
+  describe('status', () => {
+    it('Given a registered project, When its status is asked, Then the view is printed line by line and nothing is journaled', async () => {
+      // Arrange
+      const sut = invoke;
+      publish(author, 'BACKLOG.md', '- [ ] **T-001** Item\n');
+      await sut(...INIT);
+      print.mockClear();
+
+      // Act
+      await sut('status');
+
+      // Assert
+      expect(print.mock.calls).toEqual([
+        ['toy is waiting: not accepted yet: T-001'],
+        ['  ends with: craftory accept or park <item>'],
+        ['proposed: T-001'],
+        ['  ends with: craftory accept or park <item>'],
+        ['done 0, open 0, skipped 0, proposed 1'],
+      ]);
+      expect(readdirSync(home)).not.toContain('journal');
+    });
+
+    it('Given a directory that is not registered, When the status is asked, Then it throws', async () => {
+      // Arrange
+      const sut = invoke;
+
+      // Act / Assert
+      await expect(sut('status')).rejects.toThrow(
+        `no project is registered at ${checkout}`,
+      );
+    });
+  });
+
   describe('preflight', () => {
     const answers = (): Answers => {
       const craft = join(root, 'craft');
@@ -2488,6 +2521,7 @@ describe('craftory', () => {
     [['backlog', 'show']],
     [['backlog', 'lint', 'extra']],
     [['preflight', 'extra']],
+    [['status', 'T-001']],
   ])(
     'Given the arguments %j, When craftory runs, Then it throws its usage',
     async (args) => {
@@ -2496,7 +2530,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
       );
     },
   );
```

**3. GREEN**

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 962c7c3..56967da 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -53,6 +53,7 @@ import { printable } from './printable.ts';
 import { type Project, readProjects, registerProject } from './registry.ts';
 import { type Host, orderRetry, type RetryOrder } from './retry.ts';
 import { start } from './start.ts';
+import { statusView } from './status-view.ts';
 
 export type Invocation = {
   readonly args: readonly string[];
@@ -68,6 +69,7 @@ export type Invocation = {
 const HOME_DIRECTORY = '.craftory';
 const BACKLOG_LINT = 'backlog lint';
 const PREFLIGHT = 'preflight';
+const STATUS = 'status';
 const WORD_SEPARATOR = ' ';
 const LINE_END = '\n';
 const USAGE = [
@@ -87,6 +89,7 @@ const USAGE = [
   '                        on-blocked=ask|next]...',
   '       craftory backlog lint',
   '       craftory preflight',
+  '       craftory status',
 ].join(LINE_END);
 const PROJECT_OPTIONS = {
   name: { type: 'string' },
@@ -273,6 +276,12 @@ const runPreflight = async (
   if (count > 0) throw new Error(`preflight: failed checks: ${count}`);
 };
 
+const showStatus = (invocation: Invocation, project: Project): void => {
+  const { claude } = invocation;
+  const home = homeOf(invocation);
+  for (const line of statusView({ claude, home, project })) console.log(line);
+};
+
 const homeOf = ({ userHome }: Invocation): string =>
   join(userHome, HOME_DIRECTORY);
 
@@ -436,5 +445,7 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
     return lintBacklog(projectAt(home, directory));
   if (words.join(WORD_SEPARATOR) === PREFLIGHT)
     return runPreflight(invocation, home, projectAt(home, directory));
+  if (words.join(WORD_SEPARATOR) === STATUS)
+    return showStatus(invocation, projectAt(home, directory));
   throw new Error(USAGE);
 };
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx --no-install vitest run test/budget.test.ts test/item-cap.test.ts test/cleanup-cap.test.ts test/status-view.test.ts test/cli.test.ts & c=$!; wait $a && wait $b && wait $c
```

It takes about 2 to 4 minutes.

### Commit

`feat: show where a project stands with craftory status`
