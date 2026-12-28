# Plan — asks-detected-in-time

> Source: design doc `docs/design/asks-detected-in-time.md` · Rulings `R-276 to R-285`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Five parts, one after the other, in one working tree and one PR. Each ends on a green gate.

```
Part 1  start looks each 5 polls, and reads the entry of the session once       R2, R8
Part 2  question, permission: events -> journal -> one printed line             R1, R2, R4 to R8
Part 3  sandbox, dialog: listing -> journal -> one printed line                 R1, R2, R5, R6
Part 4  two reads: the pending boundary, the last event of the main thread      half of R3
Part 5  prose: a turn that ended and held for 60 s -> one printed line          R1, R3, R5
```

All five parts were built in a throwaway copy, with these tests. Each RED reason and each test count is the one
observed. Stryker on `asks.ts` and `boundary.ts` killed 197 mutants of 198. The last one is equivalent: `readFileSync`
with an empty encoding gives a buffer, which the pattern reads as the same text. The changes of `start.ts` were not
mutated. The whole suite was green on the last part: 2210 tests.

Rules, for each part:

- Write the RED tests of a cycle, see each stated failure, then write its GREEN. A `GUARD` passes already:
  write it with the others, and expect no failure.
- A `diff` block is the exact change of the file the text names just before it. The line numbers are those of the
  tree the part starts from.
- Vitest does not check types. At a RED the type check can fail; the gate runs at the end of the part.
- No backlog, ruling, phase or probe number as a reference in code, comments, test titles or the commit. Ids
  as fixture data and the fixture paths are fine. No suppression comment, no `any`.
- A comment only says why. A function has at most 20 lines, a nesting of at most 2, and no boolean parameter.
- No real wait: fake timers and stubs only.
- Titles are Given/When/Then, the body is AAA, the subject is `sut`. A test on a value that no probe recorded, or
  on a changed payload, says `documented` or `built` in its title or in its `describe`.
- Do not run `craftory.ts` by hand: it would use your real home and launch a paid session. Do not call the
  real `gh` or `claude`.
- Give `--no-ext-diff` to `git diff` and `git show`. Stage the files of the part by name. The commit is one
  line, with no body and no trailer. It is signed.
- Do not edit BACKLOG.md or the docs. Do not edit a test helper that the part does not name.
- Every new export is **internal**: the package is private and has no barrel, and the command line does not
  change. So there is no surface gate to pay.
- The tests of start.test.ts, restart.test.ts and cleanup.test.ts run `ps`. The Bash sandbox refuses it
  (`spawnSync ps EPERM`, then many unrelated failures): run these with the sandbox off. The commit needs it off too.

### Where the code corrects the design

1. **The pattern of a pending boundary.** The design has `^BOUNDARY\(…`. No line of a real record matches it: each
   line opens with the run id and the phase. Recorded in docs/probes/PB12/steps.jsonl, line 10:
   `capitalize-text implementation BOUNDARY(implementation): compact`. Part 4 matches the real form, and its test
   reads that recorded record. With the pattern of the design, a stalled boundary would be a `prose`.
2. **The end of an ask needs no memory.** The design says that an ask with an ended line is not raised again. No
   check is needed for it: a request that is closed and a turn end that is followed never open again.
3. **A notification hides a wait on a task today.** `silence.ts` and `prose` share one query, and it skips a
   `Notification`. So a session that waits on a task is still named after one. Part 4 has the test.
4. **A cleanup gets a `prose` too.** One present test of cleanup.test.ts holds a cleanup with an ended turn and no
   status for 65 s: its journal gains an `ask` line. It is what the rule says. Part 5 changes that expectation.
5. **`waiting` with no `waitingFor`** is not in the design. It raises nothing: R-285 is about a value. In the
   records, `waiting` always had one.
6. **A short gap stays.** For a `prose`, the boundary is read after the run was read again and before the line:
   one read of the transcript and one `git rev-parse`. A run that ends in between gets an `ask` line. It harms
   nothing: an ask counts only while its run is open, and a newer start looks 5 s after it began at the earliest.

### What five polls change

The code of the grace period does not change: `deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS`, with 90 s in
crash.ts.

| | 10 polls | 5 polls |
|---|---|---|
| Dead looks inside the grace period | 9 | 18 |
| The look that resumes | the 10th, at 100 s | the 19th, at 95 s |
| The second resume | at 200 s | at 190 s |

With the constant alone changed, 5 tests of the 2129 fail, all in test/start.test.ts:

| Line | Test | Counts |
|---|---|---|
| 623 | a live session is read at each tenth poll | listings |
| 643 | an empty listing and a dead session, for two looks (2 tests) | listings |
| 738 | a session that crashed twice | dead looks |
| 825 | a resume that starts a copy | the last two commands |

The others pass by chance of their long waits. Part 1 moves them too, so that a look is a look: lines 677, 719,
785 and 801 of the same file, and 320, 343, 365, 392, 414 and 464 of test/restart.test.ts. Lines 472 and 505 of
start.test.ts wait 10 s for another reason: `findLaunched` looks ten times for a launch. They get a constant of
their own. No other test counts looks: `nextPolls(120)` in cleanup.test.ts and discard.test.ts, and the 20 polls of
pause.test.ts, are long enough for both.

`npm test` prints `Error: no project is registered at …`: a present test of the command line does that. It is
not a failure.

## Part 1 — Look each five polls, with one read of the listing

### Context

- `src/session-host.ts`: `ListedSession` gains `status` and `waitingFor`. `listedSession(claude, fullId)` is
  exported. `livenessOf(claude: string, fullId: string)` becomes `livenessOf(session: ListedSession | undefined)`
  and calls `claude` no more. `pidOf`, `listedAs` and `isUnlisted` do not change.
- `src/start.ts`: `POLLS_PER_LOOK`, 10 to 5. `handedOff` is the only caller of `livenessOf`.
- `test/session-host.test.ts`: `describe('livenessOf')`, the last one, is replaced; `describe('listedSession')` is new.
- `test/start.test.ts`: the constants, and `describe('a run with no status')`.
- `test/restart.test.ts`: the constants and the waits.

Why one read: a later part needs the liveness and the status from one answer, since two calls can disagree.

Helpers, read-only: test/claude.ts has `stubClaude(root, mode, fullId, pid?)`, the path of the stub, and `calls(root)`.
Modes of the stub used here: `ok` (listed, `pid`, `busy`), `restarted` (a `pid`, no status), `exited` (no `pid`),
`unlisted`, `gap` (the listing prints nothing).

### TDD steps

`npx vitest run test/session-host.test.ts test/start.test.ts test/restart.test.ts`

**RED 1 — the entry and its liveness** (`test/session-host.test.ts`, 10 tests fail). `listedSession` is not exported:
`TypeError: sut is not a function`. `livenessOf` still wants a command:
`TypeError: The "file" argument must be of type string`. Add `listedSession` to the import.

```ts
describe('livenessOf', () => {
  it.each([
    {
      given: 'a session listed with a pid',
      session: { pid: 4343, status: 'busy' },
      expected: 'alive',
    },
    {
      given: 'a session listed with a pid and no status',
      session: { pid: 4343 },
      expected: 'alive',
    },
    {
      given: 'a session listed without a pid',
      session: {},
      expected: 'dead',
    },
    {
      given: 'a session the listing lacks',
      session: undefined,
      expected: 'unknown',
    },
  ])(
    'Given $given, When its liveness is read, Then it is $expected',
    ({ session, expected }) => {
      // Arrange
      const sut = livenessOf;

      // Act
      const result = sut(session);

      // Assert
      expect(result).toBe(expected);
    },
  );
});

describe('listedSession', () => {
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    {
      given: 'a session at work',
      mode: 'ok',
      expected: [FULL_ID, 4343, 'busy'],
    },
    {
      given: 'a session just after a restart of the supervisor',
      mode: 'restarted',
      expected: [FULL_ID, 4343, undefined],
    },
    {
      given: 'a session that ended',
      mode: 'exited',
      expected: [FULL_ID, undefined, undefined],
    },
  ])(
    'Given $given, When it is looked for by its full id, Then its entry is answered by one call',
    ({ mode, expected }) => {
      // Arrange
      const sut = listedSession;

      // Act
      const result = sut(stubClaude(root, mode, FULL_ID, 4343), FULL_ID);

      // Assert
      expect([result?.sessionId, result?.pid, result?.status]).toEqual(
        expected,
      );
      expect(calls(root).map(({ args }) => args)).toEqual([LISTING_ARGS]);
    },
  );

  it.each([
    { given: 'a session the listing lacks', mode: 'unlisted' },
    { given: 'an empty listing', mode: 'gap' },
  ])(
    'Given $given, When it is looked for by its full id, Then there is no entry',
    ({ mode }) => {
      // Arrange
      const sut = listedSession;

      // Act
      const result = sut(stubClaude(root, mode, FULL_ID), FULL_ID);

      // Assert
      expect(result).toBeUndefined();
    },
  );

  it('Given a missing claude, When a session is looked for by its full id, Then there is no entry', () => {
    // Arrange
    const sut = listedSession;

    // Act
    const result = sut(join(root, 'missing'), FULL_ID);

    // Assert
    expect(result).toBeUndefined();
  });
});
```

**GREEN 1** (`src/session-host.ts`, then the caller in `src/start.ts`).

```diff
@@ -30,6 +30,10 @@
   readonly name?: string;
   readonly sessionId?: string;
   readonly pid?: number;
+  // None just after a restart of the supervisor, and none once the session ended.
+  readonly status?: string;
+  // What a session whose status is `waiting` waits for.
+  readonly waitingFor?: string;
 };

 const FIRST_SEQUENCE = 1;
@@ -116,7 +120,7 @@
   return stdout ? JSON.parse(stdout) : undefined;
 };

-const listedSession = (
+export const listedSession = (
   claude: string,
   fullId: string,
 ): ListedSession | undefined =>
@@ -141,8 +145,7 @@
 export const pidOf = (claude: string, fullId: string): number | undefined =>
   listedSession(claude, fullId)?.pid;

-export const livenessOf = (claude: string, fullId: string): Liveness => {
-  const session = listedSession(claude, fullId);
+export const livenessOf = (session: ListedSession | undefined): Liveness => {
   if (session === undefined) return 'unknown';
   return session.pid === undefined ? 'dead' : 'alive';
 };
```

In `src/start.ts`, import `listedSession`. In `handedOff`:

```ts
const liveness = livenessOf(listedSession(claude, open.fullId));
```

**RED 2 — five polls** (`test/start.test.ts` and `test/restart.test.ts`, 15 tests fail). `start` still looks each
ten polls: the first test gets `['--bg', 'agents']` after five, with no second `agents`; a dead session is resumed
twice as late, or not at all inside the time of the test.

```diff
@@ -41,3 +41,7 @@
 const POLL_MS = 1000;
-const LOOK_MS = 10 * POLL_MS;
+const LOOK_MS = 5 * POLL_MS;
+// The looks at a dead session that its grace period of 90 s holds. The next one resumes it.
+const GRACE_LOOKS = 18;
+// The time that start looks for a launch with no session line.
+const SEARCH_MS = 10 * POLL_MS;
 const UNSEEN =
@@ -469,3 +473,3 @@
     });
-    await vi.advanceTimersByTimeAsync(LOOK_MS);
+    await vi.advanceTimersByTimeAsync(SEARCH_MS);
     await ended;
@@ -502,3 +506,3 @@
     });
-    await vi.advanceTimersByTimeAsync(LOOK_MS);
+    await vi.advanceTimersByTimeAsync(SEARCH_MS);
     await ended;
@@ -622,3 +626,3 @@

-    it('Given a live session, When start polls for the status, Then it reads the listing at each tenth poll and prints nothing', async () => {
+    it('Given a live session, When start polls for the status, Then it reads the listing at each fifth poll and prints nothing', async () => {
       // Arrange
@@ -629,5 +633,5 @@
       await vi.advanceTimersByTimeAsync(LOOK_MS - 1);
-      const beforeTenth = commands();
+      const beforeFifth = commands();
       await vi.advanceTimersByTimeAsync(1);
-      const atTenth = commands();
+      const atFifth = commands();
       await nextLook();
@@ -635,4 +639,4 @@
       // Assert
-      expect(beforeTenth).toEqual(['--bg', 'agents']);
-      expect(atTenth).toEqual(['--bg', 'agents', 'agents']);
+      expect(beforeFifth).toEqual(['--bg', 'agents']);
+      expect(atFifth).toEqual(['--bg', 'agents', 'agents']);
       expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
@@ -683,6 +687,6 @@
         // Act
-        await lookTimes('exited', 9);
+        await lookTimes('exited', GRACE_LOOKS);
         const inGrace = resumes().length;
         await lookTimes('exited', 1);
-        await lookTimes('ok', 12);
+        await lookTimes('ok', GRACE_LOOKS + 1);

@@ -727,5 +731,5 @@
           // Act
-          await lookTimes('exited', 9);
+          await lookTimes('exited', GRACE_LOOKS);
           await lookTimes(between, 1);
-          await lookTimes('exited', 9);
+          await lookTimes('exited', GRACE_LOOKS);

@@ -744,3 +748,3 @@
         // Act
-        await lookTimes('exited', 19);
+        await lookTimes('exited', 2 * GRACE_LOOKS + 1);
         const inSecondGrace = resumes().length;
@@ -748,3 +752,3 @@
         const afterIt = resumes().length;
-        await lookTimes('exited', 12);
+        await lookTimes('exited', GRACE_LOOKS + 1);

@@ -789,3 +793,3 @@
         await launched();
-        await lookTimes('exited', 9);
+        await lookTimes('exited', GRACE_LOOKS);
         cutDuring('agents');
@@ -805,3 +809,3 @@
         await launched();
-        await lookTimes('exited', 9);
+        await lookTimes('exited', GRACE_LOOKS);
         cutDuring('--bg');
@@ -831,3 +835,3 @@
         // Act
-        await lookTimes('copied', 10);
+        await lookTimes('copied', GRACE_LOOKS + 1);

```

```diff
@@ -25,3 +25,5 @@
 const POLL_MS = 1000;
-const LOOK_MS = 10 * POLL_MS;
+const LOOK_MS = 5 * POLL_MS;
+// The looks at a dead session that its grace period of 90 s holds. The next one resumes it.
+const GRACE_LOOKS = 18;
 const PULL_REQUEST = 'https://example.test/toy/pull/1';
@@ -325,3 +327,3 @@
     stubClaude(root, 'exited', WORKING_ID);
-    await pass(18 * LOOK_MS);
+    await pass((2 * GRACE_LOOKS + 1) * LOOK_MS);
     kill();
@@ -331,3 +333,3 @@
     void sut(run);
-    await pass(9 * LOOK_MS);
+    await pass(GRACE_LOOKS * LOOK_MS);
     const inGrace = resumes();
@@ -335,3 +337,3 @@
     const afterGrace = resumes();
-    await pass(12 * LOOK_MS);
+    await pass((GRACE_LOOKS + 1) * LOOK_MS);

@@ -353,3 +355,3 @@
     endWork(FINISHED);
-    await pass(2 * LOOK_MS);
+    await pass(4 * LOOK_MS);

@@ -381,3 +383,3 @@
     // Act
-    await pass(12 * LOOK_MS);
+    await pass(24 * LOOK_MS);

@@ -406,3 +408,3 @@
     // Act
-    await pass(12 * LOOK_MS);
+    await pass(24 * LOOK_MS);

@@ -429,3 +431,3 @@
     // Act
-    await pass(12 * LOOK_MS);
+    await pass((GRACE_LOOKS + 1) * LOOK_MS);

@@ -469,3 +471,3 @@
     stubClaude(root, 'exited', WORKING_ID);
-    await pass(9 * LOOK_MS);
+    await pass(GRACE_LOOKS * LOOK_MS);
     startDuring('agents');
```

The two waits of 24 looks leave room for the check of the CLI, which takes 10 s after the 95 s.

**GREEN 2** (`src/start.ts`).

```ts
const POLLS_PER_LOOK = 5;
```

**REFACTOR.** None.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/session-host.test.ts test/start.test.ts test/restart.test.ts`:
90 tests.

### Commit

`feat(start): look at a silent run each five polls`

## Part 2 — A question and a permission prompt are journaled and printed

### Context

- `src/journal.ts`: `Transition` gains the kinds `ask` and `ask-ended`.
- `src/recorder.ts`: `HookPayload` gains four optional fields. No function changes.
- `src/asks.ts`, new: `AskKind`, `Ask`, `recordAsks(home, run): void`, `pendingAsks(home, fullId): readonly Ask[]`.
- `src/start.ts`: new `Told`, `WAITS`, `asksAt`, `askLine`, `tellLook`; `handedOff` calls `tellLook`.
- `test/asks.test.ts`, new.
- `test/start.test.ts`: new `describe('a session that asks')`; `cutDuring` moves one level up.

From Part 1: `listedSession(claude, fullId): ListedSession | undefined`, `livenessOf(session)`, `POLLS_PER_LOOK` at 5.
In src/start.ts, `silentRun(run, stateDir)` gives the open run, and undefined once it has a status, is closed or has
a changed hook copy. It throws when a newer start took over. `eventsOf(home, fullId)` in src/recorder.ts gives the
events of one session, `[]` with no file. `readJournalSoFar` in src/journal.ts gives `[]` with no journal.

The lines to print, to the byte:

```
toy-T-001-1 waits for the owner on a question: claude attach 92888960 opens it
toy-T-001-1 waits for the owner on a permission prompt: claude attach 92888960 opens it
```

What the code must hold:

- `since` is the `at` of the `PermissionRequest`. With the session id, it names one ask.
- Only a recorded event ends an ask, never the listing. So an allowed command that runs for minutes stays pending
  until its `PostToolUse`. No test may expect another thing.
- The answered question comes back with `answers` added to its input: compare each field of the request, not the
  whole input.
- A `Notification`, a `PreToolUse` and the end of another call close nothing.
- `claude` takes time: `asksAt` reads the run again (`silentRun`) after the listing and before a journal line.
- A session that is dead or not listed raises and ends nothing.
- Nothing is sent to the session. The end of an ask is not printed.

The fixtures. Line numbers start at 1. The two files of docs/probes/PB2 hold `{ ts, ms, payload }`, and
docs/probes/PB14/events-b.jsonl holds `{ at, payload }`. `recordedIn` of the test maps both to `{ at, payload }`.

| File | Line | Event |
|---|---|---|
| PB2/events-manual.jsonl | 4, 5 | `SessionStart`, `UserPromptSubmit` |
| | 7, 8, 9, 10 | `PermissionRequest` of `AskUserQuestion`, `Notification`, `PostToolUse`, `PostToolBatch` |
| | 12 | `PostToolUse` of `ToolSearch` |
| | 17, 18, 19, 20, 21 | `PreToolUse` of `Write`, `PermissionRequest`, `Notification`, `PostToolUse`, `PostToolBatch` |
| | 22, 23, 24, 25 | `Stop` with no task, `SubagentStop`, `Notification` `idle_prompt`, `SessionEnd` |
| PB2/events-auto.jsonl | 7, 8, 9 | the question, `Notification`, `PostToolUse` |
| PB14/events-b.jsonl | 14, 15, 16 | `PermissionRequest` of `Bash`, `Notification`, `SessionEnd` |

### TDD steps

`npx vitest run test/asks.test.ts test/start.test.ts`

**RED 1 — replay of the recorded prompts** (`test/asks.test.ts`, new, 15 tests). The file fails to load:
`Cannot find module '../src/asks.ts'`.

```ts
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pendingAsks, recordAsks } from '../src/asks.ts';
import { appendEvent, readJournalSoFar } from '../src/journal.ts';
import type { RecordedEvent } from '../src/recorder.ts';

const OTHER_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
const SUBAGENT = 'a7e00773686aa29f4';

// The first probes wrote the time of an event as `ms`, the later ones as `at`.
const recordedIn = (...file: readonly string[]): readonly RecordedEvent[] =>
  readFileSync(
    join(import.meta.dirname, '..', 'docs', 'probes', ...file),
    'utf8',
  )
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line))
    .map(({ at, ms, payload }) => ({
      at: at ?? new Date(ms).toISOString(),
      payload,
    }));

const MANUAL = recordedIn('PB2', 'events-manual.jsonl');
const AUTO = recordedIn('PB2', 'events-auto.jsonl');
const PUSH = recordedIn('PB14', 'events-b.jsonl');
const QUESTION_AT = '2026-12-20T23:23:55.117Z';
const WRITE_AT = '2026-12-20T23:24:29.833Z';
const PUSH_AT = '2026-12-25T11:39:11.886Z';

const lineOf = (events: readonly RecordedEvent[], line: number) => {
  const event = events[line - 1];
  if (event === undefined) throw new Error(`no line ${line}`);
  return event;
};

const changed = (
  { at, payload }: RecordedEvent,
  fields: Readonly<Record<string, unknown>>,
): RecordedEvent => ({ at, payload: { ...payload, ...fields } });

const runOf = (events: readonly RecordedEvent[]) => ({
  path: '/work/toy',
  fullId: String(lineOf(events, 1).payload.session_id),
  at: lineOf(events, 1).at,
});

const RUN = runOf(MANUAL);

describe('asks', () => {
  let root: string;
  let home: string;

  const journal = () => readJournalSoFar(join(home, 'journal'));
  const pending = (fullId = RUN.fullId) => pendingAsks(home, fullId);

  const record = (events: readonly RecordedEvent[]): void =>
    writeFileSync(
      join(home, 'events'),
      events.map((event) => `${JSON.stringify(event)}\n`).join(''),
    );

  // One look once these events are recorded, at the time of the last one.
  const lookAfter = (
    sut: typeof recordAsks,
    events: readonly RecordedEvent[],
    run = RUN,
  ): void => {
    record(events);
    vi.setSystemTime(events.at(-1)?.at ?? 0);
    sut(home, run);
  };

  // One look after each line.
  const replay = (
    sut: typeof recordAsks,
    events: readonly RecordedEvent[],
    run = RUN,
  ): void => {
    for (const line of events.keys())
      lookAfter(sut, events.slice(0, line + 1), run);
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  describe('a question and a permission prompt', () => {
    it('Given a recorded question with no answer, When the asks are recorded 2 s later, Then it is journaled with its kind and the time it was raised', () => {
      // Arrange
      const sut = recordAsks;
      record(MANUAL.slice(0, 7));
      vi.setSystemTime('2026-12-20T23:23:57.117Z');

      // Act
      sut(home, RUN);

      // Assert
      expect(journal()).toEqual([
        {
          kind: 'ask',
          ...RUN,
          ask: 'question',
          since: QUESTION_AT,
          at: '2026-12-20T23:23:57.117Z',
        },
      ]);
      expect(pending()).toEqual([{ ask: 'question', since: QUESTION_AT }]);
    });

    it.each([
      { probe: 'question', events: MANUAL, line: 6, expected: [] },
      {
        probe: 'question',
        events: MANUAL,
        line: 8,
        expected: [{ ask: 'question', since: QUESTION_AT }],
      },
      { probe: 'question', events: MANUAL, line: 9, expected: [] },
      {
        probe: 'write',
        events: MANUAL,
        line: 19,
        expected: [{ ask: 'permission', since: WRITE_AT }],
      },
      { probe: 'write', events: MANUAL, line: 20, expected: [] },
      {
        probe: 'push',
        events: PUSH,
        line: 15,
        expected: [{ ask: 'permission', since: PUSH_AT }],
      },
      { probe: 'push', events: PUSH, line: 16, expected: [] },
      {
        probe: 'question of the other run',
        events: AUTO,
        line: 8,
        expected: [{ ask: 'question', since: '2026-12-20T23:27:26.401Z' }],
      },
      {
        probe: 'question of the other run',
        events: AUTO,
        line: 9,
        expected: [],
      },
    ])(
      'Given the recorded $probe, When its first $line lines are replayed, Then $expected.length asks are pending',
      ({ events, line, expected }) => {
        // Arrange
        const sut = recordAsks;
        const run = runOf(events);

        // Act
        replay(sut, events.slice(0, line), run);

        // Assert
        expect(pending(run.fullId)).toEqual(expected);
      },
    );

    it('Given a recorded question, When it is answered, Then one line says that it is over', () => {
      // Arrange
      const sut = recordAsks;
      replay(sut, MANUAL.slice(0, 8));

      // Act
      lookAfter(sut, MANUAL.slice(0, 9));
      sut(home, RUN);

      // Assert
      expect(journal().slice(1)).toEqual([
        {
          kind: 'ask-ended',
          ...RUN,
          since: QUESTION_AT,
          at: '2026-12-20T23:24:26.481Z',
        },
      ]);
    });

    it('Given a recorded question then a recorded write, When they are looked at twice each, Then they are two asks with one line each', () => {
      // Arrange
      const sut = recordAsks;

      // Act
      replay(sut, MANUAL.slice(0, 18));
      sut(home, RUN);

      // Assert
      expect(journal().filter(({ kind }) => kind === 'ask')).toMatchObject([
        { ask: 'question', since: QUESTION_AT },
        { ask: 'permission', since: WRITE_AT },
      ]);
    });

    it('Given a recorded question answered between two looks, When the asks are recorded, Then nothing is journaled', () => {
      // Arrange
      const sut = recordAsks;

      // Act
      lookAfter(sut, MANUAL.slice(0, 10));

      // Assert
      expect(journal()).toEqual([]);
    });

    it('Given a recorded question of another session, When the asks are recorded, Then nothing is journaled', () => {
      // Arrange
      const sut = recordAsks;

      // Act
      lookAfter(sut, MANUAL.slice(0, 7), { ...RUN, fullId: OTHER_ID });

      // Assert
      expect(journal()).toEqual([]);
    });

    it('Given a pending ask in two sessions raised at the same time, When one is over, Then the other stays pending', () => {
      // Arrange
      const sut = pendingAsks;
      const file = join(home, 'journal');
      const { path } = RUN;
      const since = QUESTION_AT;
      appendEvent(file, {
        kind: 'session',
        path,
        name: 'toy-T-001-1',
        shortId: '12c837a3',
        fullId: RUN.fullId,
      });
      for (const fullId of [RUN.fullId, OTHER_ID])
        appendEvent(file, {
          kind: 'ask',
          path,
          fullId,
          ask: 'question',
          since,
        });
      appendEvent(file, { kind: 'ask-ended', path, fullId: OTHER_ID, since });

      // Act
      const result = [sut(home, RUN.fullId), sut(home, OTHER_ID)];

      // Assert
      expect(result).toEqual([[{ ask: 'question', since }], []]);
    });
  });

  // The tests of RED 2 go here.
});
```

**GREEN 1.** `src/journal.ts`, `src/recorder.ts`, then `src/asks.ts`. The import of `AskKind` in the journal is a
type only: there is no cycle at run time.

```diff
@@ -1,3 +1,4 @@
 import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
+import type { AskKind } from './asks.ts';
 import type { Caps } from './caps.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
@@ -96,4 +97,18 @@
       readonly cap: number;
     }
+  | {
+      // The session waits for the owner. `since` is when the ask was raised: with the session, it names one ask.
+      readonly kind: 'ask';
+      readonly path: string;
+      readonly fullId: string;
+      readonly ask: AskKind;
+      readonly since: string;
+    }
+  | {
+      readonly kind: 'ask-ended';
+      readonly path: string;
+      readonly fullId: string;
+      readonly since: string;
+    }
   | { readonly kind: 'run'; readonly runId: string }
   | {
```

```diff
@@ -6,4 +6,9 @@
   readonly background_tasks?: readonly BackgroundTask[];
   readonly transcript_path?: string;
+  readonly hook_event_name?: string;
+  // Set on the events of a sub-agent only.
+  readonly agent_id?: string;
+  readonly tool_name?: string;
+  readonly tool_input?: Readonly<Record<string, unknown>>;
 };
 export type RecordedEvent = {
```

```ts
import type { Run } from './hand-off.ts';
import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';
import { eventsOf, type HookPayload, type RecordedEvent } from './recorder.ts';

export type AskKind = 'question' | 'permission';
export type Ask = { readonly ask: AskKind; readonly since: string };

type AskedRun = Pick<Run, 'path' | 'fullId'>;

const QUESTION_TOOL = 'AskUserQuestion';

const closes = (request: HookPayload, later: HookPayload): boolean =>
  later.hook_event_name === 'SessionEnd' ||
  (later.hook_event_name === 'PostToolUse' &&
    later.tool_name === request.tool_name);

const openRequests = (events: readonly RecordedEvent[]): readonly Ask[] =>
  events
    .filter(
      ({ payload }, index) =>
        payload.hook_event_name === 'PermissionRequest' &&
        !events.slice(index).some((later) => closes(payload, later.payload)),
    )
    .map(({ at, payload }) => ({
      ask: payload.tool_name === QUESTION_TOOL ? 'question' : 'permission',
      since: at,
    }));

export const pendingAsks = (home: string, fullId: string): readonly Ask[] => {
  const lines = readJournalSoFar(journalPath(home));
  const ended = lines
    .filter((line) => line.kind === 'ask-ended')
    .filter((line) => line.fullId === fullId)
    .map(({ since }) => since);
  return lines
    .filter((line) => line.kind === 'ask')
    .filter((line) => line.fullId === fullId && !ended.includes(line.since))
    .map(({ ask, since }) => ({ ask, since }));
};

const isIn = (asks: readonly Ask[], { since }: Ask): boolean =>
  asks.some((ask) => ask.since === since);

export const recordAsks = (home: string, run: AskedRun): void => {
  const { path, fullId } = run;
  const journal = journalPath(home);
  const pending = pendingAsks(home, fullId);
  const open = openRequests(eventsOf(home, fullId));
  for (const { since } of pending.filter((ask) => !isIn(open, ask)))
    appendEvent(journal, { kind: 'ask-ended', path, fullId, since });
  for (const ask of open.filter((one) => !isIn(pending, one)))
    appendEvent(journal, { kind: 'ask', path, fullId, ...ask });
};
```

**RED 2 — which event closes a request** (`test/asks.test.ts`, in place of the comment). 16 tests, 9 fail:

| Test | What the code does |
|---|---|
| followed by the batch of a denied call, the end of the turn, a prompt of the owner, a resume | the ask stays pending, only `SessionEnd` and the tool close it |
| followed by a write of another file, with no recorded input, or of a sub-agent | the ask ends on any `Write` |
| asked by a sub-agent, then the sub-agent ends, or the session is resumed | the ask stays pending |

The 7 others are `GUARD`: another tool, an event of another thread and the end of the session already do what is
expected.

```ts
  describe('built from recorded lines', () => {
    const WRITE = MANUAL.slice(0, 18);
    const OF_SUBAGENT = [
      ...MANUAL.slice(0, 17),
      changed(lineOf(MANUAL, 18), { agent_id: SUBAGENT }),
    ];
    const PENDING_WRITE = [{ ask: 'permission', since: WRITE_AT }];

    it.each([
      { given: 'the batch of a denied call', line: 21 },
      { given: 'the end of the turn', line: 22 },
      { given: 'a prompt of the owner', line: 5 },
      { given: 'a resume of the session', line: 4 },
      { given: 'the end of the session', line: 25 },
    ])(
      'Given a write with no answer, When it is followed by $given, Then the ask is over',
      ({ line }) => {
        // Arrange
        const sut = recordAsks;
        lookAfter(sut, WRITE);

        // Act
        lookAfter(sut, [...WRITE, lineOf(MANUAL, line)]);

        // Assert
        expect(pending()).toEqual([]);
        expect(journal()).toHaveLength(2);
      },
    );

    it.each([
      { given: 'the end of another tool', event: lineOf(MANUAL, 12) },
      {
        given: 'the end of a write of another file',
        event: changed(lineOf(MANUAL, 20), {
          tool_input: { file_path: '/work/other', content: 'Blue\n' },
        }),
      },
      {
        given: 'the end of another tool with the same input',
        event: changed(lineOf(MANUAL, 20), { tool_name: 'Edit' }),
      },
      {
        given: 'the end of a write with no recorded input',
        event: changed(lineOf(MANUAL, 20), { tool_input: undefined }),
      },
      {
        given: 'the same call before it runs',
        event: lineOf(MANUAL, 17),
      },
      {
        given: 'the same call of a sub-agent',
        event: changed(lineOf(MANUAL, 20), { agent_id: SUBAGENT }),
      },
      { given: 'the end of a sub-agent', event: lineOf(MANUAL, 23) },
    ])(
      'Given a write with no answer, When it is followed by $given, Then the ask stays pending',
      ({ event }) => {
        // Arrange
        const sut = recordAsks;
        lookAfter(sut, WRITE);

        // Act
        lookAfter(sut, [...WRITE, event]);

        // Assert
        expect(pending()).toEqual(PENDING_WRITE);
        expect(journal()).toHaveLength(1);
      },
    );

    it.each([
      {
        given: 'the turn of the main thread ends',
        event: lineOf(MANUAL, 22),
        expected: PENDING_WRITE,
      },
      {
        given: 'the sub-agent has its answer',
        event: changed(lineOf(MANUAL, 20), { agent_id: SUBAGENT }),
        expected: [],
      },
      {
        given: 'the sub-agent ends',
        event: changed(lineOf(MANUAL, 23), { agent_id: SUBAGENT }),
        expected: [],
      },
      {
        given: 'the session is resumed',
        event: lineOf(MANUAL, 4),
        expected: [],
      },
    ])(
      'Given a write that a sub-agent asks for, When $given, Then $expected.length asks are pending',
      ({ event, expected }) => {
        // Arrange
        const sut = recordAsks;
        lookAfter(sut, OF_SUBAGENT);

        // Act
        lookAfter(sut, [...OF_SUBAGENT, event]);

        // Assert
        expect(pending()).toEqual(expected);
      },
    );
  });
```

**GREEN 2** (`src/asks.ts`). Import `isDeepStrictEqual` from `node:util`. This takes the place of `closes`.

```ts
// A prompt dies with the process of its session.
const PROCESS_EVENTS: readonly unknown[] = ['SessionStart', 'SessionEnd'];
const THREAD_EVENTS: readonly unknown[] = [
  'PostToolBatch',
  'Stop',
  'SubagentStop',
  'UserPromptSubmit',
];

// An answered question ends with the answers added to its input.
const endsCall = (request: HookPayload, later: HookPayload): boolean =>
  later.hook_event_name === 'PostToolUse' &&
  later.tool_name === request.tool_name &&
  Object.entries(request.tool_input ?? {}).every(([field, value]) =>
    isDeepStrictEqual(later.tool_input?.[field], value),
  );

const closes = (request: HookPayload, later: HookPayload): boolean => {
  if (PROCESS_EVENTS.includes(later.hook_event_name)) return true;
  if (later.agent_id !== request.agent_id) return false;
  return (
    THREAD_EVENTS.includes(later.hook_event_name) || endsCall(request, later)
  );
};
```

**RED 3 — start journals and prints them** (`test/start.test.ts`). 7 tests, 6 fail: nothing calls `recordAsks`, so the
journal has no `ask` line and only the estimate is printed. `Given a recorded question, When the run is cut while
claude lists its sessions` is a `GUARD`: no ask exists yet. It holds the read of the run after the listing.

```diff
@@ -53,4 +53,23 @@
 const LEFT_TO_ITSELF =
   'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach 92888960 opens it, craftory pause --now cuts it';
+
+// A recorded question, its answer and a write with no answer, as events of the session of the stub.
+const [ASKED = '', ANSWERED = '', WRITE = ''] = readFileSync(
+  join(
+    import.meta.dirname,
+    '..',
+    'docs',
+    'probes',
+    'PB2',
+    'events-manual.jsonl',
+  ),
+  'utf8',
+)
+  .split('\n')
+  .filter((_, index) => [6, 8, 17].includes(index))
+  .map((line) => ({ ...JSON.parse(line).payload, session_id: FULL_ID }))
+  .map((payload) => JSON.stringify(payload));
+const QUESTION =
+  'toy-T-001-1 waits for the owner on a question: claude attach 92888960 opens it';

 describe('start', () => {
@@ -625,4 +644,22 @@
     };

+    // What `craftory pause --now` journals, while `claude` runs the given command.
+    const cutDuring = (command: string, mode = 'exited') => {
+      const claude = stubClaude(root, mode, FULL_ID);
+      const cut = JSON.stringify({
+        kind: 'blocked',
+        path: run.project.path,
+        item: 'T-001',
+        reason: 'cut',
+        at: '2026-01-01T00:00:00.000Z',
+      });
+      const write = `[ "$1" = '${command}' ] && echo '${cut}' >> '${join(home, 'journal')}'`;
+      const stub = readFileSync(claude, 'utf8');
+      writeFileSync(
+        claude,
+        stub.replace('exec', () => `${write}\nexec`),
+      );
+    };
+
     it('Given a live session, When start polls for the status, Then it reads the listing at each fifth poll and prints nothing', async () => {
       // Arrange
@@ -769,22 +806,4 @@
       });

-      // What `craftory pause --now` journals, while `claude` runs the given command.
-      const cutDuring = (command: string) => {
-        const claude = stubClaude(root, 'exited', FULL_ID);
-        const cut = JSON.stringify({
-          kind: 'blocked',
-          path: run.project.path,
-          item: 'T-001',
-          reason: 'cut',
-          at: '2026-01-01T00:00:00.000Z',
-        });
-        const write = `[ "$1" = '${command}' ] && echo '${cut}' >> '${join(home, 'journal')}'`;
-        const stub = readFileSync(claude, 'utf8');
-        writeFileSync(
-          claude,
-          stub.replace('exec', () => `${write}\nexec`),
-        );
-      };
-
       it('Given a dead session whose grace period is over, When its run is cut while it is looked at, Then it is not resumed', async () => {
         // Arrange
@@ -850,4 +869,142 @@
         ]);
         await finish(ended);
+      });
+    });
+
+    describe('a session that asks', () => {
+      const asks = () => kinds().filter((kind) => kind.startsWith('ask'));
+
+      it('Given a recorded question with no answer, When start looks twice, Then it is journaled and printed at the first look, and claude is only asked for its listing', async () => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+        const since = new Date().toISOString();
+        recordEvent(home, ASKED);
+
+        // Act
+        await nextLook();
+        const atFirst = [...printed()];
+        await nextLook();
+
+        // Assert
+        expect(atFirst).toEqual([ESTIMATE, QUESTION]);
+        expect(printed()).toEqual(atFirst);
+        expect(journal().slice(3)).toEqual([
+          {
+            kind: 'ask',
+            path: run.project.path,
+            fullId: FULL_ID,
+            ask: 'question',
+            since,
+            at: new Date(Date.parse(since) + LOOK_MS).toISOString(),
+          },
+        ]);
+        expect(commands()).toEqual(['--bg', 'agents', 'agents', 'agents']);
+        await finish(ended);
+      });
+
+      it('Given a recorded write with no answer, When start looks, Then a permission prompt is journaled and printed', async () => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+        recordEvent(home, WRITE);
+
+        // Act
+        await nextLook();
+
+        // Assert
+        expect(asks()).toEqual(['ask']);
+        expect(printed()).toEqual([
+          ESTIMATE,
+          'toy-T-001-1 waits for the owner on a permission prompt: claude attach 92888960 opens it',
+        ]);
+        await finish(ended);
+      });
+
+      it('Given a question that was answered, When start looks, Then its end is journaled and not printed, and the next question is printed', async () => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+
+        // Act
+        for (const payload of [ASKED, ANSWERED, ASKED]) {
+          recordEvent(home, payload);
+          await nextLook();
+        }
+
+        // Assert
+        expect(asks()).toEqual(['ask', 'ask-ended', 'ask']);
+        expect(printed()).toEqual([ESTIMATE, QUESTION, QUESTION]);
+        await finish(ended);
+      });
+
+      it('Given a pending question, When another start comes, Then it prints the question again and journals no other ask', async () => {
+        // Arrange
+        const sut = start;
+        const older = expect(sut(run)).rejects.toThrow(TOOK_OVER);
+        await launched();
+        recordEvent(home, ASKED);
+        await nextLook();
+        vi.mocked(console.log).mockClear();
+
+        // Act
+        const ended = sut(run);
+        await nextLook();
+        await older;
+
+        // Assert
+        expect(printed()).toEqual([
+          'toy-T-001-1 is already building: start waits for its status',
+          QUESTION,
+        ]);
+        expect(asks()).toEqual(['ask']);
+        await finish(ended);
+      });
+
+      it.each([
+        { given: 'dead', mode: 'exited', line: DEAD },
+        { given: 'not listed', mode: 'gap', line: UNSEEN },
+      ])(
+        'Given a session that is $given, When a question comes or is answered, Then no ask is raised and none ends',
+        async ({ mode, line }) => {
+          // Arrange
+          const sut = start;
+          const ended = sut(run);
+          await launched();
+          recordEvent(home, ASKED);
+          await nextLook();
+          stubClaude(root, mode, FULL_ID);
+
+          // Act
+          for (const payload of [ANSWERED, ASKED]) {
+            recordEvent(home, payload);
+            await nextLook();
+          }
+
+          // Assert
+          expect(asks()).toEqual(['ask']);
+          expect(printed()).toEqual([ESTIMATE, QUESTION, line]);
+          await finish(ended);
+        },
+      );
+
+      it('Given a recorded question, When the run is cut while claude lists its sessions, Then no ask is journaled', async () => {
+        // Arrange
+        const sut = start;
+        const ended = expect(sut(run)).rejects.toThrow('T-001 is blocked: cut');
+        await launched();
+        recordEvent(home, ASKED);
+        cutDuring('agents', 'ok');
+
+        // Act
+        await nextLook();
+        await ended;
+
+        // Assert
+        expect(asks()).toEqual([]);
+        expect(printed()).not.toContain(QUESTION);
       });
     });
```

**GREEN 3** (`src/start.ts`).

```diff
@@ -1,2 +1,3 @@
+import { type Ask, type AskKind, pendingAsks, recordAsks } from './asks.ts';
 import { readItems } from './backlog.ts';
 import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
@@ -68,4 +69,5 @@
 import {
   isUnlisted,
+  type ListedSession,
   listedSession,
   livenessOf,
@@ -112,4 +114,10 @@
   readonly status?: Status;
   readonly outcome: Transition | undefined;
+};
+
+// What this start printed of a run: its last line of silence, and when each ask was raised.
+type Told = {
+  readonly silence: string | undefined;
+  readonly asks: readonly string[];
 };

@@ -125,4 +133,9 @@
 const LOOK_INTERVAL_MS = POLLS_PER_LOOK * POLL_INTERVAL_MS;
 const MERGE_POLL_INTERVAL_MS = 60_000;
+
+const WAITS: Readonly<Record<AskKind, string>> = {
+  question: 'waits for the owner on a question',
+  permission: 'waits for the owner on a permission prompt',
+};

 const deliveryOutcome = (
@@ -400,15 +413,42 @@
 };

+// `claude` takes time: the run may be over, or another start may have it.
+const asksAt = (
+  run: Ordered,
+  open: Run,
+  listed: ListedSession | undefined,
+): readonly Ask[] => {
+  if (livenessOf(listed) !== 'alive') return [];
+  if (silentRun(run, open.stateDir) === undefined) return [];
+  recordAsks(run.home, open);
+  return pendingAsks(run.home, open.fullId);
+};
+
+const askLine = ({ name, shortId }: Run, { ask }: Ask): string =>
+  `${name} ${WAITS[ask]}: claude attach ${shortId} opens it`;
+
+const tellLook = (
+  run: Ordered,
+  open: Run,
+  listed: ListedSession | undefined,
+  told: Told,
+): Told => {
+  const silence = silenceOf(livenessOf(listed), run.home, open);
+  if (silence !== undefined && silence !== told.silence) console.log(silence);
+  const asks = asksAt(run, open, listed).filter(
+    ({ since }) => !told.asks.includes(since),
+  );
+  for (const ask of asks) console.log(askLine(open, ask));
+  return { silence, asks: [...told.asks, ...asks.map(({ since }) => since)] };
+};
+
 const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
-  const { claude, home } = run;
-  let told: string | undefined;
+  let told: Told = { silence: undefined, asks: [] };
   let deadLooks = 0;
   let open = await silentRunAtNextLook(run, stateDir);
   while (open !== undefined) {
-    const liveness = livenessOf(listedSession(claude, open.fullId));
-    const silence = silenceOf(liveness, home, open);
-    if (silence !== undefined && silence !== told) console.log(silence);
-    told = silence;
-    deadLooks = liveness === 'dead' ? deadLooks + 1 : 0;
+    const listed = listedSession(run.claude, open.fullId);
+    told = tellLook(run, open, listed, told);
+    deadLooks = livenessOf(listed) === 'dead' ? deadLooks + 1 : 0;
     if (deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS) {
       await resumeDead(run, open);
```

**REFACTOR.** None: `tellLook` keeps `handedOff` under 20 lines.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/asks.test.ts test/start.test.ts test/recorder.test.ts test/journal.test.ts`.
The first two files hold 74 tests.

### Commit

`feat(start): journal and print a question and a permission prompt`

## Part 3 — A sandbox request and a dialog are journaled and printed

### Context

- `src/asks.ts`: `AskKind` gains `sandbox` and `dialog`; `recordAsks(home, run)` becomes `recordAsks(home, run, listed)`.
- `src/start.ts`: `WAITS` gains two lines; `asksAt` gives the entry of the listing.
- `test/claude-stub.ts`: a mode `waiting: <prompt>`.
- `test/asks.test.ts`: the new parameter, and a new `describe`.
- `test/start.test.ts`: one new `it.each` in `describe('a session that asks')`.

From Part 1: `ListedSession` has `status?` and `waitingFor?`. From Part 2: `openRequests(events)`,
`pendingAsks(home, fullId)`, `isIn(asks, ask)` which compares `since`.

What the code must hold:

- `sandbox request` gives `sandbox`. `input needed` and `permission prompt` give nothing: the events hold them. Any
  other value gives `dialog`, so a value of a later CLI is not silent.
- These two kinds have no event. `since` is the time of the look that saw it first. While the listing still shows the
  kind that is pending, it is the same ask. When it does not, the ask is over.
- An open permission request does not hide a sandbox request: both are pending.
- These values come from the documentation of Claude Code. No probe recorded them: the titles say so.

### TDD steps

`npx vitest run test/asks.test.ts test/start.test.ts`

**Set the stub up first** (`test/claude-stub.ts`). Nothing reads `waitingFor` yet, so the present tests stay green.

```diff
@@ -210,5 +210,13 @@
   restarted: { pid: LIVE.pid },
 };
-const PROCESS = PROCESS_BY_MODE[mode] ?? LIVE;
+// Mode `waiting: <prompt>`: the session waits on that prompt.
+const WAITING = 'waiting: ';
+const WAITING_FOR = {
+  status: 'waiting',
+  waitingFor: mode.slice(WAITING.length),
+};
+const PROCESS = mode.startsWith(WAITING)
+  ? { ...LIVE, ...WAITING_FOR }
+  : (PROCESS_BY_MODE[mode] ?? LIVE);

 const listing = (): string =>
```

**RED 1 — the kinds of the listing** (`test/asks.test.ts`). 11 new tests, 7 fail: `recordAsks` ignores its third
argument, so no ask is journaled. The 4 cases of `Given a session with no event that waits for …` are `GUARD`: nothing is
raised yet.

```diff
@@ -13,4 +13,5 @@
 import { appendEvent, readJournalSoFar } from '../src/journal.ts';
 import type { RecordedEvent } from '../src/recorder.ts';
+import type { ListedSession } from '../src/session-host.ts';

 const OTHER_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
@@ -56,4 +57,11 @@

 const RUN = runOf(MANUAL);
+// A prompt that the events hold ends on an event only: its listing says `busy` in each replay.
+const BUSY: ListedSession = { pid: 4343, status: 'busy' };
+const waitingFor = (prompt: string): ListedSession => ({
+  pid: 4343,
+  status: 'waiting',
+  waitingFor: prompt,
+});

 describe('asks', () => {
@@ -78,5 +86,5 @@
     record(events);
     vi.setSystemTime(events.at(-1)?.at ?? 0);
-    sut(home, run);
+    sut(home, run, BUSY);
   };

@@ -111,5 +119,5 @@

       // Act
-      sut(home, RUN);
+      sut(home, RUN, BUSY);

       // Assert
@@ -183,5 +191,5 @@
       // Act
       lookAfter(sut, MANUAL.slice(0, 9));
-      sut(home, RUN);
+      sut(home, RUN, BUSY);

       // Assert
@@ -202,5 +210,5 @@
       // Act
       replay(sut, MANUAL.slice(0, 18));
-      sut(home, RUN);
+      sut(home, RUN, BUSY);

       // Assert
@@ -371,3 +379,114 @@
     );
   });
+
+  describe('built from the documented values of the listing', () => {
+    const AT = '2026-12-28T10:00:00.000Z';
+    const LATER = '2026-12-28T10:00:05.000Z';
+    const lookAt = (
+      sut: typeof recordAsks,
+      at: string,
+      listed: ListedSession,
+    ): void => {
+      vi.setSystemTime(at);
+      sut(home, RUN, listed);
+    };
+
+    it.each([
+      { prompt: 'sandbox request', ask: 'sandbox' },
+      { prompt: 'dialog open', ask: 'dialog' },
+      { prompt: 'worker request', ask: 'dialog' },
+      { prompt: 'a prompt of a later version', ask: 'dialog' },
+    ])(
+      'Given a session that waits for "$prompt", When it is looked at twice, Then one ask of the kind $ask is raised at the first look',
+      ({ prompt, ask }) => {
+        // Arrange
+        const sut = recordAsks;
+
+        // Act
+        lookAt(sut, AT, waitingFor(prompt));
+        lookAt(sut, LATER, waitingFor(prompt));
+
+        // Assert
+        expect(journal()).toEqual([
+          { kind: 'ask', ...RUN, ask, since: AT, at: AT },
+        ]);
+        expect(pending()).toEqual([{ ask, since: AT }]);
+      },
+    );
+
+    it('Given a pending sandbox request, When the session works then waits for another one, Then the first is over and the second is another ask', () => {
+      // Arrange
+      const sut = recordAsks;
+      lookAt(sut, AT, waitingFor('sandbox request'));
+
+      // Act
+      lookAt(sut, LATER, BUSY);
+      const whileItWorks = pending();
+      const again = '2026-12-28T10:00:10.000Z';
+      lookAt(sut, again, waitingFor('sandbox request'));
+
+      // Assert
+      expect(whileItWorks).toEqual([]);
+      expect(journal()[1]).toEqual({
+        kind: 'ask-ended',
+        ...RUN,
+        since: AT,
+        at: LATER,
+      });
+      expect(pending()).toEqual([{ ask: 'sandbox', since: again }]);
+    });
+
+    it('Given a pending sandbox request, When the session waits for a dialog, Then the sandbox request is over and the dialog is pending', () => {
+      // Arrange
+      const sut = recordAsks;
+      lookAt(sut, AT, waitingFor('sandbox request'));
+
+      // Act
+      lookAt(sut, LATER, waitingFor('dialog open'));
+
+      // Assert
+      expect(pending()).toEqual([{ ask: 'dialog', since: LATER }]);
+    });
+
+    it.each([
+      { given: 'input needed', listed: waitingFor('input needed') },
+      { given: 'permission prompt', listed: waitingFor('permission prompt') },
+      { given: 'nothing it names', listed: { pid: 4343, status: 'waiting' } },
+      {
+        given: 'a dialog that its status denies',
+        listed: { ...waitingFor('dialog open'), status: 'busy' },
+      },
+    ])(
+      'Given a session with no event that waits for $given, When it is looked at, Then no ask is raised',
+      ({ listed }) => {
+        // Arrange
+        const sut = recordAsks;
+
+        // Act
+        lookAt(sut, AT, listed);
+
+        // Assert
+        expect(journal()).toEqual([]);
+      },
+    );
+
+    it('Given a recorded push with no answer, When its session waits for a sandbox request then works, Then only the sandbox request is over', () => {
+      // Arrange
+      const sut = recordAsks;
+      const run = runOf(PUSH);
+      const push = { ask: 'permission', since: PUSH_AT };
+      const events = PUSH.slice(0, 14);
+      lookAfter(sut, events, run);
+
+      // Act
+      vi.setSystemTime(AT);
+      sut(home, run, waitingFor('sandbox request'));
+      const whileItWaits = pending(run.fullId);
+      sut(home, run, BUSY);
+
+      // Assert
+      expect(whileItWaits).toEqual([push, { ask: 'sandbox', since: AT }]);
+      expect(pending(run.fullId)).toEqual([push]);
+    });
+  });
 });
```

**RED 2 — start prints them** (`test/start.test.ts`). The 2 tests fail: only the estimate is printed.

```diff
@@ -992,4 +992,30 @@
       );

+      it.each([
+        { prompt: 'sandbox request', wait: 'on a sandbox request' },
+        { prompt: 'dialog open', wait: 'on an open dialog' },
+      ])(
+        'Given a session listed with the documented value "$prompt", When start looks twice, Then the ask is printed once',
+        async ({ prompt, wait }) => {
+          // Arrange
+          const sut = start;
+          const ended = sut(run);
+          await launched();
+          stubClaude(root, `waiting: ${prompt}`, FULL_ID);
+
+          // Act
+          await nextLook();
+          await nextLook();
+
+          // Assert
+          expect(printed()).toEqual([
+            ESTIMATE,
+            `toy-T-001-1 waits for the owner ${wait}: claude attach 92888960 opens it`,
+          ]);
+          expect(asks()).toEqual(['ask']);
+          await finish(ended);
+        },
+      );
+
       it('Given a recorded question, When the run is cut while claude lists its sessions, Then no ask is journaled', async () => {
         // Arrange
```

**GREEN** (`src/asks.ts`, then `src/start.ts`). The type `Record<AskKind, string>` of `WAITS` asks for the two new lines.

```diff
@@ -4,6 +4,7 @@
 import { appendEvent, readJournalSoFar } from './journal.ts';
 import { eventsOf, type HookPayload, type RecordedEvent } from './recorder.ts';
+import type { ListedSession } from './session-host.ts';

-export type AskKind = 'question' | 'permission';
+export type AskKind = 'question' | 'permission' | 'sandbox' | 'dialog';
 export type Ask = { readonly ask: AskKind; readonly since: string };

@@ -19,4 +20,8 @@
   'UserPromptSubmit',
 ];
+const WAITING = 'waiting';
+const SANDBOX_REQUEST = 'sandbox request';
+// The recorded events hold these two, with the time they were raised.
+const PROMPTS_WITH_EVENT = ['input needed', 'permission prompt'];

 // An answered question ends with the answers added to its input.
@@ -48,4 +53,16 @@
     }));

+// The listing gives no time: a prompt it still shows is the one that is pending.
+const listedAsks = (
+  { status, waitingFor }: ListedSession,
+  pending: readonly Ask[],
+): readonly Ask[] => {
+  if (status !== WAITING || waitingFor === undefined) return [];
+  if (PROMPTS_WITH_EVENT.includes(waitingFor)) return [];
+  const kind = waitingFor === SANDBOX_REQUEST ? 'sandbox' : 'dialog';
+  const known = pending.find(({ ask }) => ask === kind);
+  return [known ?? { ask: kind, since: new Date().toISOString() }];
+};
+
 export const pendingAsks = (home: string, fullId: string): readonly Ask[] => {
   const lines = readJournalSoFar(journalPath(home));
@@ -63,9 +80,19 @@
   asks.some((ask) => ask.since === since);

-export const recordAsks = (home: string, run: AskedRun): void => {
+const openAsks = (
+  events: readonly RecordedEvent[],
+  listed: ListedSession,
+  pending: readonly Ask[],
+): readonly Ask[] => [...openRequests(events), ...listedAsks(listed, pending)];
+
+export const recordAsks = (
+  home: string,
+  run: AskedRun,
+  listed: ListedSession,
+): void => {
   const { path, fullId } = run;
   const journal = journalPath(home);
   const pending = pendingAsks(home, fullId);
-  const open = openRequests(eventsOf(home, fullId));
+  const open = openAsks(eventsOf(home, fullId), listed, pending);
   for (const { since } of pending.filter((ask) => !isIn(open, ask)))
     appendEvent(journal, { kind: 'ask-ended', path, fullId, since });
```

```diff
@@ -137,4 +137,6 @@
   question: 'waits for the owner on a question',
   permission: 'waits for the owner on a permission prompt',
+  sandbox: 'waits for the owner on a sandbox request',
+  dialog: 'waits for the owner on an open dialog',
 };

@@ -419,7 +421,7 @@
   listed: ListedSession | undefined,
 ): readonly Ask[] => {
-  if (livenessOf(listed) !== 'alive') return [];
+  if (listed === undefined || livenessOf(listed) !== 'alive') return [];
   if (silentRun(run, open.stateDir) === undefined) return [];
-  recordAsks(run.home, open);
+  recordAsks(run.home, open, listed);
   return pendingAsks(run.home, open.fullId);
 };
```

**REFACTOR.** `openAsks` is there so that `recordAsks` stays short.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/asks.test.ts test/start.test.ts`: 87 tests.

### Commit

`feat(start): journal and print a sandbox request and a dialog`

## Part 4 — Read a pending boundary and the last event of the main thread

### Context

- `src/boundary.ts`, new: `isAtBoundary(home, run): boolean`. Part 5 calls it.
- `src/recorder.ts`: new `lastOfMainThread(events): RecordedEvent | undefined`.
- `src/silence.ts`: `taskInFlight` uses it. Today it has the same search, and a `Notification` ends it.
- `test/boundary.test.ts`, new.
- `test/silence.test.ts`: one new test. The present ones do not change.

craft keeps a record of each run in `craft-runs/<run-id>.md`, in the git common directory. Its first line is a title. Each
other line is `<run-id> <phase> <text>`, and ends with a line end. While a boundary is pending, the last line is one
of these two; once it is crossed, another line comes after:

```
capitalize-text documentation BOUNDARY(documentation): compact
capitalize-text documentation BOUNDARY(documentation): split
capitalize-text documentation BOUNDARY-CROSSED(documentation): compacted 128769->38574
```

What the code must hold:

- The record is only read. No run id or no record means no boundary: a cleanup session has none, and craft removes
  the record of a run that it closed.
- `git rev-parse --path-format=absolute --git-common-dir` finds the directory from a linked worktree too.
- With no run id, `git` is not called.

Read-only: `runIdIfAny(home, { fullId, at })` in src/craft.ts gives the run id that the transcript of the session names, or
undefined. `writeTranscript(directory)` in test/session.ts writes a recorded transcript that names the run `reverse-text`.
`git` and `commitFile` are in test/git.ts. Line 10 of docs/probes/PB12/steps.jsonl holds a whole recorded record,
in `ledgers['capitalize-text.md']`; the test gives it the id `reverse-text`.

### TDD steps

`npx vitest run test/boundary.test.ts test/silence.test.ts`

**RED 1 — the boundary** (`test/boundary.test.ts`, new, 9 tests). The file fails to load:
`Cannot find module '../src/boundary.ts'`.

```ts
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isAtBoundary } from '../src/boundary.ts';
import { recordEvent } from '../src/recorder.ts';
import { commitFile, git } from './git.ts';
import { writeTranscript } from './session.ts';

const FULL_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
const RECORDED_ID = 'capitalize-text';
// The run key that the recorded transcript holds.
const RUN_ID = 'reverse-text';
const STEPS = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB12',
  'steps.jsonl',
);
const LEFT_BY_RUN = 10;
// The recorded run record of craft, under the id that the transcript names.
const RECORD: readonly string[] = JSON.parse(
  readFileSync(STEPS, 'utf8').split('\n')[LEFT_BY_RUN - 1] ?? '',
)
  .ledgers[`${RECORDED_ID}.md`].replaceAll(RECORDED_ID, RUN_ID)
  .trimEnd()
  .split('\n');
const upTo = (text: string): readonly string[] => {
  const line = RECORD.findIndex((recorded) => recorded.includes(text));
  if (line === -1) throw new Error(`no recorded line holds ${text}`);
  return RECORD.slice(0, line + 1);
};
const AT_BOUNDARY = upTo(' BOUNDARY(documentation): compact');

describe('isAtBoundary', () => {
  let root: string;
  let home: string;
  let path: string;

  const run = () => ({ path, fullId: FULL_ID, at: '2026-12-22T21:41:57.487Z' });

  const recordTranscript = (transcript: string): void =>
    recordEvent(
      home,
      JSON.stringify({ session_id: FULL_ID, transcript_path: transcript }),
    );

  const writeRecord = (lines: readonly string[]): void => {
    const records = join(root, 'toy', '.git', 'craft-runs');
    mkdirSync(records);
    writeFileSync(join(records, `${RUN_ID}.md`), `${lines.join('\n')}\n`);
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    path = join(root, 'toy');
    mkdirSync(home);
    git(root, 'init', path);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    {
      given: 'the boundary before a phase',
      lines: AT_BOUNDARY,
      expected: true,
    },
    {
      given: 'the same boundary, crossed',
      lines: upTo(' BOUNDARY-CROSSED(documentation): '),
      expected: false,
    },
    {
      given: 'a later step of the run',
      lines: RECORD,
      expected: false,
    },
  ])(
    'Given a recorded run record that ends with $given, When its boundary is read, Then it is pending: $expected',
    ({ lines, expected }) => {
      // Arrange
      const sut = isAtBoundary;
      recordTranscript(writeTranscript(root));
      writeRecord(lines);

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toBe(expected);
    },
  );

  it.each([
    { line: 'BOUNDARY(design): split', expected: true },
    { line: 'BOUNDARY(design): compact, says a note', expected: false },
    { line: 'note: BOUNDARY(design): compact', expected: false },
  ])(
    'Given a run record built to end with "$line", When its boundary is read, Then it is pending: $expected',
    ({ line, expected }) => {
      // Arrange
      const sut = isAtBoundary;
      recordTranscript(writeTranscript(root));
      writeRecord([...AT_BOUNDARY, `${RUN_ID} design ${line}`]);

      // Act
      const result = sut(home, run());

      // Assert
      expect(result).toBe(expected);
    },
  );

  it('Given a project that is a linked worktree, When its boundary is read, Then the record of the shared git directory is read', () => {
    // Arrange
    const sut = isAtBoundary;
    recordTranscript(writeTranscript(root));
    writeRecord(AT_BOUNDARY);
    commitFile(path, 'README.md', 'toy\n');
    git(path, 'worktree', 'add', '../linked', '-b', 'linked');

    // Act
    const result = sut(home, { ...run(), path: join(root, 'linked') });

    // Assert
    expect(result).toBe(true);
  });

  it('Given a run with no record any more, When its boundary is read, Then none is pending', () => {
    // Arrange
    const sut = isAtBoundary;
    recordTranscript(writeTranscript(root));

    // Act
    const result = sut(home, run());

    // Assert
    expect(result).toBe(false);
  });

  it('Given a session that opened no run, When its boundary is read, Then none is pending and git is not asked', () => {
    // Arrange
    const sut = isAtBoundary;
    const transcript = join(root, 'transcript.jsonl');
    writeFileSync(transcript, '{}\n');
    recordTranscript(transcript);

    // Act
    const result = sut(home, { ...run(), path: root });

    // Assert
    expect(result).toBe(false);
  });
});
```

**GREEN 1** (`src/boundary.ts`).

```ts
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runIdIfAny } from './craft.ts';
import type { Run } from './hand-off.ts';

const COMMON_DIRECTORY = [
  'rev-parse',
  '--path-format=absolute',
  '--git-common-dir',
];
const RECORDS_DIRECTORY = 'craft-runs';
// The last line of the record. Each line opens with the run id and the phase that wrote it.
const PENDING = /\n\S+ \S+ BOUNDARY\([a-z][a-z0-9-]*\): (?:compact|split)\n$/;

const recordOf = (checkout: string, runId: string): string => {
  const directory = execFileSync('git', COMMON_DIRECTORY, {
    cwd: checkout,
    encoding: 'utf8',
  }).trimEnd();
  return join(directory, RECORDS_DIRECTORY, `${runId}.md`);
};

// craft removes the record of a run that it closed.
export const isAtBoundary = (
  home: string,
  run: Pick<Run, 'path' | 'fullId' | 'at'>,
): boolean => {
  const runId = runIdIfAny(home, run);
  if (runId === undefined) return false;
  const record = recordOf(run.path, runId);
  if (statSync(record, { throwIfNoEntry: false }) === undefined) return false;
  return PENDING.test(readFileSync(record, 'utf8'));
};
```

**RED 2 — a notification is not a step** (`test/silence.test.ts`). It fails: the result is undefined, since the
notification is the last event of the main thread and holds no task.

```diff
@@ -40,4 +40,12 @@
   'events-a.jsonl',
 );
+const IDLE_EVENTS = join(
+  import.meta.dirname,
+  '..',
+  'docs',
+  'probes',
+  'PB2',
+  'events-manual.jsonl',
+);
 const PAYLOADS = readFileSync(EVENTS, 'utf8')
   .split('\n')
@@ -50,4 +58,10 @@
   .map((line) => ({ ...JSON.parse(line).payload, session_id: FULL_ID }))
   .map((payload) => JSON.stringify(payload));
+// What the CLI fires 60 s after a turn end.
+const IDLE_PROMPT = JSON.stringify({
+  ...JSON.parse(readFileSync(IDLE_EVENTS, 'utf8').split('\n')[23] ?? '')
+    .payload,
+  session_id: FULL_ID,
+});
 const LINE_OF = {
   runningTurn: 6,
@@ -191,4 +205,17 @@
   });

+  it('Given a turn end with a live task, then a recorded notification, When the silence of the live session is read, Then the task is still named', () => {
+    // Arrange
+    const sut = silenceOf;
+    recordUpTo(LINE_OF.stopWithTask);
+    recordEvent(home, IDLE_PROMPT);
+
+    // Act
+    const result = sut('alive', home, SESSION);
+
+    // Assert
+    expect(result).toBe(WAIT);
+  });
+
   it('Given a call that a guard denied, then a turn end with a live task, When the silence of the live session is read, Then the task is named', () => {
     // Arrange
```

**GREEN 2** (`src/recorder.ts`, `src/silence.ts`).

```diff
@@ -7,5 +7,5 @@
   readonly transcript_path?: string;
   readonly hook_event_name?: string;
-  // Set on the events of a sub-agent only.
+  // The hooks of a sub-agent carry the session id of its parent, and its own agent id.
   readonly agent_id?: string;
   readonly tool_name?: string;
@@ -20,4 +20,5 @@
 const EVENTS_FILE = 'events';
 const LINE_END = '\n';
+const NOTIFICATION = 'Notification';

 export const recordEvent = (
@@ -67,4 +68,14 @@
   readEventsSoFar(home).filter(({ payload }) => payload.session_id === fullId);

+// Where the main thread stands. A notification only tells of a wait: nothing went on.
+export const lastOfMainThread = (
+  events: readonly RecordedEvent[],
+): RecordedEvent | undefined =>
+  events.findLast(
+    ({ payload }) =>
+      payload.agent_id === undefined &&
+      payload.hook_event_name !== NOTIFICATION,
+  );
+
 // By session id. A session that enters a worktree takes its transcript along: only its last event has the path.
 export const transcriptsIn = (
```

```diff
@@ -1,5 +1,5 @@
 import { RESUME_LIMIT, resumesOf } from './crash.ts';
 import { printable } from './printable.ts';
-import { type BackgroundTask, eventsOf } from './recorder.ts';
+import { type BackgroundTask, eventsOf, lastOfMainThread } from './recorder.ts';
 import type { Liveness } from './session-host.ts';

@@ -17,12 +17,9 @@
 };

-// The hooks of a sub-agent carry the session id of its parent, and its own agent id.
 const taskInFlight = (
   home: string,
   fullId: string,
 ): BackgroundTask | undefined =>
-  eventsOf(home, fullId).findLast(
-    ({ payload }) => payload.agent_id === undefined,
-  )?.payload.background_tasks?.[0];
+  lastOfMainThread(eventsOf(home, fullId))?.payload.background_tasks?.[0];

 // Undefined when no sign says more: the absence of a status alone decides nothing.
```

**REFACTOR.** None.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/boundary.test.ts test/silence.test.ts test/recorder.test.ts`.
The first two files hold 25 tests.

### Commit

`feat(session): read a pending boundary and the last step of the main thread`

## Part 5 — A turn that ended with no status is an ask after 60 s

### Context

- `src/asks.ts`: `AskKind` gains `prose`; new `endedTurn` and `isDue`; the run of `recordAsks` now needs its `at` too.
- `src/start.ts`: `WAITS` gains one line.
- `test/asks.test.ts`: a new `describe('a turn that ended')`; `isAtBoundary` is mocked for the whole file.
- `test/start.test.ts`: one new test.
- `test/claude-stub.ts`: a mode `idle`.
- `test/cleanup.test.ts`: one expectation.

From Part 4: `isAtBoundary(home, run)` in src/boundary.ts, and `lastOfMainThread(events)` in src/recorder.ts, which skips the
events of a sub-agent and each `Notification`. From Part 3: `openAsks(events, listed, pending)`.

The line to print, to the byte:

```
toy-T-001-1 waits for the owner, its turn ended with no status: claude attach 92888960 opens it
```

It does not say "question": the state can be a stall.

What the code must hold. A `prose` is raised when all of these hold:

1. The last event of the main thread is a `Stop` with no background task.
2. Its `at` is 60 s old or more. No timer is kept: a restart of `start` loses nothing.
3. The listing says `idle`, or has no status.
4. No boundary is pending. It is read last, and only when the ask has no line yet.

It is over when another event of the main thread follows the `Stop`, whatever the listing says.

Fixture: line 34 of docs/probes/PB12/events-t003.jsonl is a `Stop` with a task in flight.

### TDD steps

`npx vitest run test/asks.test.ts test/start.test.ts test/cleanup.test.ts`

**Set the stub up first** (`test/claude-stub.ts`).

```diff
@@ -207,4 +207,5 @@
 const PROCESS_BY_MODE: Readonly<Record<string, object>> = {
   exited: {},
+  idle: { ...LIVE, status: 'idle' },
   copied: {},
   restarted: { pid: LIVE.pid },
```

**RED — the ended turn.** 11 tests fail: no code raises a `prose`, so the pending asks are `[]`, `isAtBoundary` is
called 0 times, and `start` prints the estimate only.

- `test/asks.test.ts`: 15 new tests, 9 fail. The 6 others are `GUARD`, since nothing is raised yet: 59.999 s, `busy`,
  `waiting`, a task in flight, a prompt of the owner, the end of the session.

```diff
@@ -11,7 +11,10 @@
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { pendingAsks, recordAsks } from '../src/asks.ts';
+import { isAtBoundary } from '../src/boundary.ts';
 import { appendEvent, readJournalSoFar } from '../src/journal.ts';
 import type { RecordedEvent } from '../src/recorder.ts';
 import type { ListedSession } from '../src/session-host.ts';
+
+vi.mock(import('../src/boundary.ts'), () => ({ isAtBoundary: vi.fn() }));

 const OTHER_ID = '0a8cdda2-9f00-4096-a4be-0dbcfe47995b';
@@ -35,4 +38,5 @@
 const AUTO = recordedIn('PB2', 'events-auto.jsonl');
 const PUSH = recordedIn('PB14', 'events-b.jsonl');
+const WITH_TASK = recordedIn('PB12', 'events-t003.jsonl');
 const QUESTION_AT = '2026-12-20T23:23:55.117Z';
 const WRITE_AT = '2026-12-20T23:24:29.833Z';
@@ -104,4 +108,5 @@
     mkdirSync(home);
     vi.useFakeTimers({ toFake: ['Date'] });
+    vi.mocked(isAtBoundary).mockReset().mockReturnValue(false);
   });

@@ -272,4 +277,140 @@
   });

+  describe('a turn that ended', () => {
+    const STOP_AT = '2026-12-20T23:24:46.101Z';
+    const ENDED = MANUAL.slice(0, 22);
+    const PROSE = [{ ask: 'prose', since: STOP_AT }];
+    const IDLE: ListedSession = { pid: 4343, status: 'idle' };
+    const lookSince = (
+      sut: typeof recordAsks,
+      events: readonly RecordedEvent[],
+      { after = 60_000, listed = IDLE, run = RUN } = {},
+    ): void => {
+      record(events);
+      const last = events.findLast(
+        ({ payload }) => payload.hook_event_name === 'Stop',
+      );
+      vi.setSystemTime(Date.parse(last?.at ?? '') + after);
+      sut(home, run, listed);
+    };
+
+    it.each([
+      { after: 59_999, lines: 22, expected: [] },
+      { after: 60_000, lines: 22, expected: PROSE },
+      { after: 60_079, lines: 24, expected: PROSE },
+    ])(
+      'Given the first $lines lines of the recorded run, When $after ms are over since its turn ended, Then $expected.length asks are pending',
+      ({ after, lines, expected }) => {
+        // Arrange
+        const sut = recordAsks;
+
+        // Act
+        lookSince(sut, MANUAL.slice(0, lines), { after });
+
+        // Assert
+        expect(pending()).toEqual(expected);
+      },
+    );
+
+    it.each([
+      { status: 'idle', listed: IDLE, expected: PROSE },
+      { status: 'no status', listed: { pid: 4343 }, expected: PROSE },
+      { status: 'busy', listed: BUSY, expected: [] },
+      {
+        status: 'waiting',
+        listed: waitingFor('input needed'),
+        expected: [],
+      },
+    ])(
+      'Given a turn that ended 60 s ago, When the session is listed as $status, Then $expected.length asks are pending',
+      ({ listed, expected }) => {
+        // Arrange
+        const sut = recordAsks;
+
+        // Act
+        lookSince(sut, ENDED, { listed });
+
+        // Assert
+        expect(pending()).toEqual(expected);
+      },
+    );
+
+    it('Given a recorded turn end built with no list of tasks, When 60 s are over, Then it is an ask', () => {
+      // Arrange
+      const sut = recordAsks;
+      const stop = changed(lineOf(MANUAL, 22), { background_tasks: undefined });
+
+      // Act
+      lookSince(sut, [stop]);
+
+      // Assert
+      expect(pending()).toEqual(PROSE);
+    });
+
+    it('Given a recorded turn end with a task in flight, When 60 s are over, Then no ask is raised', () => {
+      // Arrange
+      const sut = recordAsks;
+      const run = runOf(WITH_TASK);
+
+      // Act
+      lookSince(sut, WITH_TASK.slice(0, 34), { run });
+
+      // Assert
+      expect(journal()).toEqual([]);
+    });
+
+    it('Given a turn that ended at a boundary, When the boundary is crossed later, Then the ask is raised then, and not before', () => {
+      // Arrange
+      const sut = recordAsks;
+      vi.mocked(isAtBoundary).mockReturnValueOnce(true);
+
+      // Act
+      lookSince(sut, ENDED);
+      const atBoundary = pending();
+      lookSince(sut, ENDED, { after: 65_000 });
+
+      // Assert
+      expect(atBoundary).toEqual([]);
+      expect(pending()).toEqual(PROSE);
+      expect(isAtBoundary).toHaveBeenCalledWith(home, RUN);
+    });
+
+    it('Given a turn that ended, When it is looked at before 60 s and after its ask, Then its boundary is read once', () => {
+      // Arrange
+      const sut = recordAsks;
+
+      // Act
+      for (const after of [59_999, 60_000, 65_000])
+        lookSince(sut, ENDED, { after });
+
+      // Assert
+      expect(isAtBoundary).toHaveBeenCalledOnce();
+      expect(journal()).toHaveLength(1);
+    });
+
+    it.each([
+      { given: 'the end of a sub-agent', line: 23, expected: PROSE },
+      { given: 'a notification', line: 24, expected: PROSE },
+      { given: 'a prompt of the owner', line: 5, expected: [] },
+      { given: 'the end of the session', line: 25, expected: [] },
+    ])(
+      'Given a turn that ended and its ask, When the events are built to go on with $given, Then $expected.length asks are pending',
+      ({ line, expected }) => {
+        // Arrange
+        const sut = recordAsks;
+        lookSince(sut, ENDED);
+
+        // Act
+        lookSince(sut, [...ENDED, lineOf(MANUAL, line)], {
+          after: 65_000,
+          listed: BUSY,
+        });
+
+        // Assert
+        expect(pending()).toEqual(expected);
+      },
+    );
+  });
+
   describe('built from recorded lines', () => {
     const WRITE = MANUAL.slice(0, 18);
```

- `test/start.test.ts`: 1 test.

```diff
@@ -54,6 +54,6 @@
   'toy-T-001-1 is dead, with no status, after 2 resumes: claude attach 92888960 opens it, craftory pause --now cuts it';

-// A recorded question, its answer and a write with no answer, as events of the session of the stub.
-const [ASKED = '', ANSWERED = '', WRITE = ''] = readFileSync(
+// A recorded question, its answer, a write and the end of the turn, as events of the session of the stub.
+const [ASKED = '', ANSWERED = '', WRITE = '', TURN_ENDED = ''] = readFileSync(
   join(
     import.meta.dirname,
@@ -67,7 +67,9 @@
 )
   .split('\n')
-  .filter((_, index) => [6, 8, 17].includes(index))
+  .filter((_, index) => [6, 8, 17, 21].includes(index))
   .map((line) => ({ ...JSON.parse(line).payload, session_id: FULL_ID }))
   .map((payload) => JSON.stringify(payload));
+const PROSE =
+  'toy-T-001-1 waits for the owner, its turn ended with no status: claude attach 92888960 opens it';
 const QUESTION =
   'toy-T-001-1 waits for the owner on a question: claude attach 92888960 opens it';
@@ -1018,4 +1020,25 @@
       );

+      it('Given a recorded turn end and an idle session, When it holds for 60 s, Then start prints it at that look and not before, and once', async () => {
+        // Arrange
+        const sut = start;
+        const ended = sut(run);
+        await launched();
+        recordEvent(home, TURN_ENDED);
+        stubClaude(root, 'idle', FULL_ID);
+
+        // Act
+        await vi.advanceTimersByTimeAsync(11 * LOOK_MS);
+        const before = [...printed()];
+        await nextLook();
+        await nextLook();
+
+        // Assert
+        expect(before).toEqual([ESTIMATE]);
+        expect(printed()).toEqual([ESTIMATE, PROSE]);
+        expect(asks()).toEqual(['ask']);
+        await finish(ended);
+      });
+
       it('Given a recorded question, When the run is cut while claude lists its sessions, Then no ask is journaled', async () => {
         // Arrange
```

- `test/cleanup.test.ts`: in the test `Given a run that ended not merged, When its pull request is merged`, the
  cleanup ends its turn, writes no status, and 65 polls pass. The `ask` line is missing.

```diff
@@ -81,5 +81,5 @@
     expect(scene.launchesOf('T-002')).toHaveLength(1);
     expect(scene.earlyLaunches()).toEqual([]);
-    expect(scene.kinds().slice(3, 20)).toEqual([
+    expect(scene.kinds().slice(3, 21)).toEqual([
       'start',
       'launch',
@@ -94,4 +94,5 @@
       'cleanup',
       'session',
+      'ask',
       'status',
       'stop',
```

**GREEN** (`src/asks.ts`, then `src/start.ts`).

```diff
@@ -1,13 +1,20 @@
 import { isDeepStrictEqual } from 'node:util';
+import { isAtBoundary } from './boundary.ts';
 import type { Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
-import { eventsOf, type HookPayload, type RecordedEvent } from './recorder.ts';
+import {
+  eventsOf,
+  type HookPayload,
+  lastOfMainThread,
+  type RecordedEvent,
+} from './recorder.ts';
 import type { ListedSession } from './session-host.ts';

-export type AskKind = 'question' | 'permission' | 'sandbox' | 'dialog';
+export type AskKind =
+  'question' | 'permission' | 'sandbox' | 'dialog' | 'prose';
 export type Ask = { readonly ask: AskKind; readonly since: string };

-type AskedRun = Pick<Run, 'path' | 'fullId'>;
+type AskedRun = Pick<Run, 'path' | 'fullId' | 'at'>;

 const QUESTION_TOOL = 'AskUserQuestion';
@@ -24,4 +31,7 @@
 // The recorded events hold these two, with the time they were raised.
 const PROMPTS_WITH_EVENT = ['input needed', 'permission prompt'];
+const IDLE = 'idle';
+// A turn that ends at a boundary goes on by itself in less.
+const PROSE_DELAY_MS = 60_000;

 // An answered question ends with the answers added to its input.
@@ -65,4 +75,11 @@
 };

+const endedTurn = (events: readonly RecordedEvent[]): readonly Ask[] => {
+  const last = lastOfMainThread(events);
+  if (last?.payload.hook_event_name !== 'Stop') return [];
+  if (last.payload.background_tasks?.[0] !== undefined) return [];
+  return [{ ask: 'prose', since: last.at }];
+};
+
 export const pendingAsks = (home: string, fullId: string): readonly Ask[] => {
   const lines = readJournalSoFar(journalPath(home));
@@ -80,9 +97,26 @@
   asks.some((ask) => ask.since === since);

+// The boundary is read last: it takes a call to git and a read of the transcript.
+const isDue = (
+  home: string,
+  run: AskedRun,
+  { status = IDLE }: ListedSession,
+  { ask, since }: Ask,
+): boolean => {
+  if (ask !== 'prose') return true;
+  if (status !== IDLE) return false;
+  if (Date.now() - Date.parse(since) < PROSE_DELAY_MS) return false;
+  return !isAtBoundary(home, run);
+};
+
 const openAsks = (
   events: readonly RecordedEvent[],
   listed: ListedSession,
   pending: readonly Ask[],
-): readonly Ask[] => [...openRequests(events), ...listedAsks(listed, pending)];
+): readonly Ask[] => [
+  ...openRequests(events),
+  ...listedAsks(listed, pending),
+  ...endedTurn(events),
+];

 export const recordAsks = (
@@ -98,4 +132,5 @@
     appendEvent(journal, { kind: 'ask-ended', path, fullId, since });
   for (const ask of open.filter((one) => !isIn(pending, one)))
-    appendEvent(journal, { kind: 'ask', path, fullId, ...ask });
+    if (isDue(home, run, listed, ask))
+      appendEvent(journal, { kind: 'ask', path, fullId, ...ask });
 };
```

```diff
@@ -139,4 +139,6 @@
   sandbox: 'waits for the owner on a sandbox request',
   dialog: 'waits for the owner on an open dialog',
+  // It can be a question or a stall: the state is the same.
+  prose: 'waits for the owner, its turn ended with no status',
 };

```

**REFACTOR.** None.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/asks.test.ts test/start.test.ts test/cleanup.test.ts`: 128 tests.

### Commit

`feat(start): say when a turn ended with no status for 60 seconds`
