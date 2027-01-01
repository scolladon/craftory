# Plan — events-file-size-cap

> Source: design doc `docs/design/events-file-size-cap.md` · Rulings `R-383 to R-391`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR.

```
 Part 1  every reader sees all the events files: each line once, in the order of `at`          R2, R3
 Part 2  cutEvents: one step of a cut. Nothing calls it yet but its tests                      R1, R3, R4, R5
 Part 3  start calls it at each look, and the evidence is proven through start                 R1, R2, R3, R6
```

The order is on purpose: no file is set aside before the readers can read it there. Parts 2 and 3 together hold 8 files, over
the ceiling of 6.

Two files come back in a later part. src/recorder.ts: the readers in Part 1, `appendLines` and four `export` in Part 2, with their
first caller. test/start.test.ts: two old tests made ready for the new order in Part 1, the waits in Part 3.

All three were built in this order in a throwaway copy, from the diffs below. Each red was seen there. The type check, the
lint and the whole suite passed after each part: 2,933, then 2,953, then 2,962 tests. The mutation tests ran there on Parts 1 and 2, with the quick
test files only: no mutant of src/events-cut.ts is left, and none on a changed line of src/recorder.ts. They were not run on src/start.ts.

Read down to the end of the kept events below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them. Take them out of this file with a script.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does. Between a RED and its GREEN, the type check may fail.
- test/start.test.ts takes 1 to 2 minutes: give each command that runs it a timeout of 10 minutes.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no suppression comment, no swallowed error. A command returns nothing, a query answers.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- `src` stays flat, one file per concept.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Never touch src/processes.ts.
- Never run the full `npm test` nor the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine, and so is the path of a recorded file.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the PRD, the lessons or the other docs: they come later.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. No command, no setting
and no printed line changes.

Words: a **cut** is five looks of `start`. A file is **set aside** when it has its new name, `events.<time>.<pid>`: it is then an **older file**.

```
 look 1            looks 2 and 3          look 4                     look 5
 rename            5 s, then 10 s: wait   over 10 s: append what     all of it was read back:
                                          is needed to `events`      remove the older file
```

What is kept of each session, and the reader it serves:

| Kept | Reader | Why it is enough |
|---|---|---|
| Each `PermissionRequest` that no later event closes | `openAsks` of src/asks.ts | the event that closed another one is not needed: that request goes too |
| The event of the main thread right after its last `Stop` or `SessionEnd`, or its first event when no turn ended | `turnStart` of src/session-state.ts, since when a session is busy | once it is first in the kept events, no turn end is needed before it |
| The last event of the main thread | `endedTurn` of src/asks.ts, `taskInFlight` of src/silence.ts, `idleSince` of src/session-state.ts | when it ends a turn, it is also what the next turn starts after |
| The last event | the time of a dead session, `transcriptsIn` of src/recorder.ts | only the last one counts |

Where the build differs from the design:

- **The end of the last turn is not kept for itself.** The design keeps it with the event after it. That event alone gives the same readings, so the other one could not be told from a dropped line. `lastTurnOf` becomes `turnStart`, which answers one event.
- **`appendLines(home, lines)` takes the place of `lineOf`.** The recorder alone knows how a line ends, and it takes the home, as `recordEvent` and `readEvents` do.
- **The exports come in Part 2, with their first caller.** Part 1 adds the same functions with no `export`.
- **The test through `start` is not the first red of the build.** It needs all the parts. It is the first red of Part 3.
- **The states on the recorded sessions are compared in memory,** after each event of the two files. Through `start`, two short sessions do it, at each look of one cut.
- **test/hook-copy.test.ts would not catch a new import of the recorder.** It compares the list of the files and their bytes. The tests that run the recorder from its copy are in test/session-settings.test.ts, "When the recorder command runs".

One case is known and left aside: a request that was answered and that is also the first event of its turn would be kept without its
answer, and read as open. It needs a request with no `PreToolUse` before it. None of the recorded ones is so, and the property test says it.

Where each clause of the evidence is proven:

| Clause | Test, in test/events-cut.test.ts unless said |
|---|---|
| Past the cap the file is under it again | Part 3, "Then the events file is under the cap and no other events file is left" |
| The spend of a finished item is the same | Part 3, "Given an item that is done" |
| The pending asks are the same | Part 3, "Given a permission prompt with no answer" |
| The liveness of a live session is the same | Part 3, "Given a session that works in its second turn" and "that has ended its turn"; Part 2, "Given the recorded session of" |
| An event recorded during the cut is not lost | Part 3, "Given a hook that opened the events before a cut", two cases |
| A kill between two steps | Part 2: each step is one call on the files that the step before left, and "killed between the two removals" |
| No poll more often than once a second | Part 3, test/start.test.ts, "each wait is of one second or more", the session and the merge |

## Part 1 — Read the events from every events file

### Context

- `src/recorder.ts`: `readEvents` (line 60) reads `events`, then each `events.*` file. `readEventsSoFar` (68) goes, and its two callers `eventsOf` (74) and `transcriptsIn` (104) call `readEvents`. Their signatures stay.
- `test/recorder.test.ts`: the describe block `readEvents` (131).
- `test/asks.test.ts`: three tests that add a recorded line of an earlier time after a later one. The events are now read by their time, so four of their cases would fail. `followedBy` gives the line the time it would have had.
- `test/start.test.ts`: `waitOn` (701) and the last test (1259). `endTurn` runs the real recorder, which has the real clock, while `recordEvent` has the fake one. The first `endTurn` goes, and `waitOn` holds the path of the transcript, as each real hook does.

```ts
// today                                                                 // after
export const readEvents = (home: string): readonly RecordedEvent[];      // the same. None with no event, where it threw ENOENT
const readEventsSoFar = (home: string): readonly RecordedEvent[];        // gone
// new, not exported in this part
const eventsPath = (home: string): string;
const unlessGone = <Answer>(act: () => Answer): Answer | undefined;      // undefined on ENOENT, any other error goes on
const recordedLinesOf = (file: string): readonly string[];               // none when the file is gone
const olderFilesIn = (home: string): readonly string[];                  // the oldest first
```

- **The order of the two reads counts.** `events` first, then the older files. A rename moves lines from the first to the second. Part 2 has the test that fails when they are swapped.
- **A broken line names `<home>/events`,** also when it is in an older file: test/item-cap.test.ts holds that text.
- **No new import but one of node:fs.** `HOOK_FILES` (src/hook-copy.ts, line 24) lists what a session gets, and src/recorder.ts is in it alone with what it imports. So it does not change. The tests that run the recorder from its copy are in test/session-settings.test.ts.
- `const { code } = error as NodeJS.ErrnoException` has the form that src/budget.ts (98) uses for a caught error.
- `recordEvent` writes the same bytes.

### TDD steps

**GUARD.** The tests that hold an earlier time after a later one. They pass before and after this diff: run test/asks.test.ts and
test/start.test.ts once it is applied.

```diff
diff --git a/test/asks.test.ts b/test/asks.test.ts
index 1979d2b..25abcc0 100644
--- a/test/asks.test.ts
+++ b/test/asks.test.ts
@@ -49,6 +49,15 @@ const lineOf = (events: readonly RecordedEvent[], line: number) => {
   return event;
 };
 
+// Built: a recorded line that comes a second after these events, whatever its own time.
+const followedBy = (
+  events: readonly RecordedEvent[],
+  { payload }: RecordedEvent,
+): readonly RecordedEvent[] => {
+  const last = Date.parse(lineOf(events, events.length).at);
+  return [...events, { at: new Date(last + 1000).toISOString(), payload }];
+};
+
 const changed = (
   { at, payload }: RecordedEvent,
   fields: Readonly<Record<string, unknown>>,
@@ -423,7 +432,7 @@ describe('asks', () => {
         lookSince(sut, ENDED);
 
         // Act
-        lookSince(sut, [...ENDED, lineOf(MANUAL, line)], {
+        lookSince(sut, followedBy(ENDED, lineOf(MANUAL, line)), {
           after: 65_000,
           listed: BUSY,
         });
@@ -456,7 +465,7 @@ describe('asks', () => {
         lookAfter(sut, WRITE);
 
         // Act
-        lookAfter(sut, [...WRITE, lineOf(MANUAL, line)]);
+        lookAfter(sut, followedBy(WRITE, lineOf(MANUAL, line)));
 
         // Assert
         expect(pending()).toEqual([]);
@@ -586,7 +595,7 @@ describe('asks', () => {
         lookAfter(sut, OF_SUBAGENT);
 
         // Act
-        lookAfter(sut, [...OF_SUBAGENT, event]);
+        lookAfter(sut, followedBy(OF_SUBAGENT, event));
 
         // Assert
         expect(pending()).toEqual(expected);
diff --git a/test/start.test.ts b/test/start.test.ts
index 1f3cbbf..69f2c4d 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -32,7 +32,12 @@ import { ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
 import { CAPS } from './scene.ts';
-import { endTurn, writeStatus } from './session.ts';
+import {
+  endTurn,
+  stateDirIn,
+  writeStatus,
+  writeTranscript,
+} from './session.ts';
 
 const TOKEN = 'a-token-of-the-owner';
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
@@ -703,6 +708,7 @@ describe('start', () => {
         home,
         JSON.stringify({
           session_id: FULL_ID,
+          transcript_path: writeTranscript(stateDirIn(launchArgs())),
           hook_event_name: 'Stop',
           background_tasks: [{ description }],
         }),
@@ -1261,7 +1267,6 @@ describe('start', () => {
       const sut = start;
       const ended = sut(run);
       await launched();
-      endTurn(launchArgs(), FULL_ID);
 
       // Act
       for (const description of ['Design', 'Design', 'Plan']) {
```

**RED.** Run test/recorder.test.ts: 6 fail.

| Test | Why it fails |
|---|---|
| Given no recorded event, When the events are read, Then there is none | `ENOENT`: the file is read with no check |
| Given older events and newer ones | the older file is not read |
| Given older events and no newer one | the same |
| Given a line that is in both files | the same |
| Given an old line written after a newer one | the lines are in the order of the file |
| Given a line that is not JSON in the older file | `ENOENT` is thrown, and not the error of the line: the older file is not read |

**GUARD**, in the same diff. "Given events that are a directory" passes: `EISDIR` goes on today, and must still do so. "Given a file whose
name only looks like the one of the events" passes: only `events` is read.

```diff
diff --git a/test/recorder.test.ts b/test/recorder.test.ts
index cc4aeaa..c61f83d 100644
--- a/test/recorder.test.ts
+++ b/test/recorder.test.ts
@@ -1,6 +1,7 @@
 import {
   chmodSync,
   lstatSync,
+  mkdirSync,
   mkdtempSync,
   readFileSync,
   rmSync,
@@ -156,14 +157,102 @@ describe('recorder', () => {
       },
     );
 
-    it('Given no recorded event, When the events are read, Then it throws ENOENT', () => {
+    it('Given no recorded event, When the events are read, Then there is none', () => {
       // Arrange
       const sut = readEvents;
 
+      // Act
+      const result = sut(home);
+
+      // Assert
+      expect(result).toEqual([]);
+    });
+
+    it('Given events that are a directory, When they are read, Then the error goes on', () => {
+      // Arrange
+      const sut = readEvents;
+      mkdirSync(events);
+
       // Act / Assert
       expect(() => sut(home)).toThrow(
-        expect.objectContaining({ code: 'ENOENT' }),
+        expect.objectContaining({ code: 'EISDIR' }),
+      );
+    });
+
+    describe('in two files', () => {
+      const LATER = '2026-12-21T09:30:01.000Z';
+      const LATEST = '2026-12-21T09:30:02.000Z';
+      const eventAt = (at: string) => ({ at, payload: { session_id: 's-1' } });
+      const write = (name: string, ...ats: readonly string[]): void =>
+        writeFileSync(
+          join(home, name),
+          ats.map((at) => `${JSON.stringify(eventAt(at))}\n`).join(''),
+        );
+
+      it.each([
+        {
+          given: 'older events and newer ones',
+          older: [INSTANT],
+          live: [LATER],
+          expected: [INSTANT, LATER],
+        },
+        {
+          given: 'older events and no newer one',
+          older: [INSTANT, LATER],
+          live: [],
+          expected: [INSTANT, LATER],
+        },
+        {
+          given: 'a line that is in both files',
+          older: [INSTANT, LATER],
+          live: [LATER, LATEST],
+          expected: [INSTANT, LATER, LATEST],
+        },
+        {
+          given: 'an old line written after a newer one',
+          older: [],
+          live: [LATER, LATEST, INSTANT],
+          expected: [INSTANT, LATER, LATEST],
+        },
+      ])(
+        'Given $given, When the events are read, Then each one is there once, in the order of their time',
+        ({ older, live, expected }) => {
+          // Arrange
+          const sut = readEvents;
+          write('events.1798795800000.4343', ...older);
+          write('events', ...live);
+
+          // Act
+          const result = sut(home);
+
+          // Assert
+          expect(result).toEqual(expected.map(eventAt));
+        },
       );
+
+      it('Given a file whose name only looks like the one of the events, When the events are read, Then it is not read', () => {
+        // Arrange
+        const sut = readEvents;
+        write('events', INSTANT);
+        write('events-copy', LATER);
+
+        // Act
+        const result = sut(home);
+
+        // Assert
+        expect(result).toEqual([eventAt(INSTANT)]);
+      });
+
+      it('Given a line that is not JSON in the older file, When the events are read, Then it throws and names the events file, not the line', () => {
+        // Arrange
+        const sut = readEvents;
+        writeFileSync(`${events}.1798795800000.4343`, '{"said": SECRET}\n');
+
+        // Act / Assert
+        expect(() => sut(home)).toThrow(
+          new Error(`a line of ${events} is not JSON`),
+        );
+      });
     });
   });
 
```

**GREEN.** Run test/recorder.test.ts, test/asks.test.ts and test/start.test.ts: all pass.

```diff
diff --git a/src/recorder.ts b/src/recorder.ts
index 5b83c33..fe8227d 100644
--- a/src/recorder.ts
+++ b/src/recorder.ts
@@ -1,4 +1,4 @@
-import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
+import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
 import { join } from 'node:path';
 
 export type BackgroundTask = { readonly description: string };
@@ -20,10 +20,14 @@ export type RecordedEvent = {
 
 const MISSING_HOME = 'the craftory home argument is missing';
 const EVENTS_FILE = 'events';
+const OLDER_EVENTS_START = `${EVENTS_FILE}.`;
+const NO_FILE = 'ENOENT';
 const LINE_END = '\n';
 const NOTIFICATION = 'Notification';
 const COMPACTION = 'compact';
 
+const eventsPath = (home: string): string => join(home, EVENTS_FILE);
+
 export const recordEvent = (
   home: string | undefined,
   payload: string,
@@ -33,10 +37,7 @@ export const recordEvent = (
     at: new Date().toISOString(),
     payload: JSON.parse(payload),
   };
-  appendFileSync(
-    join(home, EVENTS_FILE),
-    `${JSON.stringify(event)}${LINE_END}`,
-  );
+  appendFileSync(eventsPath(home), `${JSON.stringify(event)}${LINE_END}`);
 };
 
 // The error of `JSON.parse` holds a piece of the line: a transcript can hold a secret.
@@ -57,25 +58,48 @@ export const endedLinesOf = <Entry>(file: string): readonly Entry[] =>
     .slice(0, -1)
     .map(parsedLine<Entry>(file));
 
-export const readEvents = (home: string): readonly RecordedEvent[] => {
-  const events = join(home, EVENTS_FILE);
-  return readFileSync(events, 'utf8')
-    .split(LINE_END)
-    .filter((line) => line !== '')
-    .map(parsedLine<RecordedEvent>(events));
+// The start of another project can remove or rename an events file at any time.
+const unlessGone = <Answer>(act: () => Answer): Answer | undefined => {
+  try {
+    return act();
+  } catch (error) {
+    const { code } = error as NodeJS.ErrnoException;
+    if (code !== NO_FILE) throw error;
+    return undefined;
+  }
 };
 
-const readEventsSoFar = (home: string): readonly RecordedEvent[] => {
-  const events = join(home, EVENTS_FILE);
-  if (lstatSync(events, { throwIfNoEntry: false }) === undefined) return [];
-  return readEvents(home);
+const recordedLinesOf = (file: string): readonly string[] =>
+  (unlessGone(() => readFileSync(file, 'utf8')) ?? '')
+    .split(LINE_END)
+    .filter((line) => line !== '');
+
+// The oldest first: their names hold the time of their cut.
+const olderFilesIn = (home: string): readonly string[] =>
+  readdirSync(home)
+    .filter((name) => name.startsWith(OLDER_EVENTS_START))
+    .toSorted()
+    .map((name) => join(home, name));
+
+const byTime = (one: RecordedEvent, other: RecordedEvent): number =>
+  Date.parse(one.at) - Date.parse(other.at);
+
+// A cut moves lines from `events` to an older file: read in the other order, they could be in neither.
+// It then writes the lines it keeps after newer ones, and they are in two files for a time.
+export const readEvents = (home: string): readonly RecordedEvent[] => {
+  const events = eventsPath(home);
+  const live = recordedLinesOf(events);
+  const older = olderFilesIn(home).flatMap(recordedLinesOf);
+  return [...new Set([...older, ...live])]
+    .map(parsedLine<RecordedEvent>(events))
+    .toSorted(byTime);
 };
 
 export const eventsOf = (
   home: string,
   fullId: string,
 ): readonly RecordedEvent[] =>
-  readEventsSoFar(home).filter(({ payload }) => payload.session_id === fullId);
+  readEvents(home).filter(({ payload }) => payload.session_id === fullId);
 
 // Claude Code fires a start of the session there too: its process goes on.
 export const isCompaction = ({
@@ -105,7 +129,7 @@ export const transcriptsIn = (
   home: string,
 ): ReadonlyMap<unknown, string | undefined> =>
   new Map(
-    readEventsSoFar(home).map(({ payload }) => [
+    readEvents(home).map(({ payload }) => [
       payload.session_id,
       payload.transcript_path,
     ]),
```

**REFACTOR.** None.

### Gate

```sh
npm run typecheck && npx biome check src/recorder.ts test/recorder.test.ts test/asks.test.ts test/start.test.ts && npx vitest run test/recorder.test.ts test/asks.test.ts test/start.test.ts test/hook-copy.test.ts test/session-settings.test.ts test/item-cap.test.ts test/stall.test.ts
```

### Commit

`feat: read the recorded events from every events file, in the order of their time`

## Part 2 — Cut the events down to those that are read

### Context

- `src/events-cut.ts`: new. `neededOf` and `cutEvents`, both exported and internal. Part 3 calls `cutEvents`.
- `src/asks.ts`: `openRequests` (line 65) is exported and answers the events. `askOf` makes an `Ask` of one, and `openAsks` (130) calls it.
- `src/session-state.ts`: `busySince` (22) becomes `turnStart`, exported, which answers the event. `aliveState` (43) takes its `at`.
- `src/session-settings.ts`: `HOOK_TIMEOUT_SECONDS` (9) is exported.
- `src/recorder.ts`: `eventsPath`, `unlessGone`, `recordedLinesOf` and `olderFilesIn` of Part 1 are exported. `appendLines` is new, and `recordEvent` calls it.
- `test/events-cut.test.ts`: new.

```ts
export const openRequests = (events: readonly RecordedEvent[]): readonly RecordedEvent[];          // was readonly Ask[]
export const turnStart = (events: readonly RecordedEvent[]): RecordedEvent | undefined;            // was busySince, a time
export const appendLines = (home: string, lines: readonly string[]): void;                         // one append
export const neededOf = (events: readonly RecordedEvent[]): readonly RecordedEvent[];              // of one session, in order
export const cutEvents = (home: string): void;                                                     // one step
```

- **One step at each call.** No older file: set `events` aside when it is over the cap. Each older file at rest: append what is missing, or remove them when nothing is. Else nothing.
- **Boundaries.** At 4,000,000 bytes nothing is cut. At 10 seconds exactly the older file stays.
- **The pid in the name** keeps two craftory that cut in the same millisecond from renaming over each other.
- **The oldest file is removed first.** Were the newest gone alone, a request of the oldest whose answer was in it would be open again.
- **Never a new file over `events`.** A hook that opened it before would write in a file that is gone.
- Helpers: `seeded` of test/seeded.ts. The recorded events are docs/probes/PB12/events-t003.jsonl and docs/probes/PB9/events-a.jsonl.
- The test replaces two calls of node:fs, `readdirSync` and `rmSync`, to act in the place of another craftory. `meanwhile` is empty by default, so they are the real ones.

### TDD steps

**RED 1.** Run test/events-cut.test.ts. The file does not load: `Cannot find module '../src/events-cut.ts'`. First test: "Given a first
turn that works, When the events that are needed are asked, Then only those that a reader asks for are given, in order".

```diff
diff --git a/test/events-cut.test.ts b/test/events-cut.test.ts
new file mode 100644
index 0000000..6c96764
--- /dev/null
+++ b/test/events-cut.test.ts
@@ -0,0 +1,186 @@
+import { readFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { describe, expect, it } from 'vitest';
+import { endedTurn, openRequests } from '../src/asks.ts';
+import { neededOf } from '../src/events-cut.ts';
+import {
+  type HookPayload,
+  lastOfMainThread,
+  type RecordedEvent,
+} from '../src/recorder.ts';
+import type { ListedSession } from '../src/session-host.ts';
+import { sessionStateOf } from '../src/session-state.ts';
+import { seeded } from './seeded.ts';
+
+const INSTANT = Date.parse('2026-12-31T10:00:00.000Z');
+const SUBAGENT = 'a7e00773686aa29f4';
+const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');
+
+const recordedIn = (file: string): readonly RecordedEvent[] =>
+  readFileSync(join(PROBES, file), 'utf8')
+    .trimEnd()
+    .split('\n')
+    .map((line) => JSON.parse(line));
+
+// The event of this second.
+const eventAt = (second: number, payload: HookPayload): RecordedEvent => ({
+  at: new Date(INSTANT + second * 1000).toISOString(),
+  payload: { session_id: 's-1', ...payload },
+});
+
+const WRITE = { tool_name: 'Write', tool_input: { file_path: '/work/a' } };
+const LISTED: readonly ListedSession[] = [
+  { pid: 4343, status: 'busy' },
+  { pid: 4343, status: 'idle' },
+  {},
+];
+
+// All that craftory reads from the events of a session.
+const readingsOf = (events: readonly RecordedEvent[]) => ({
+  requests: openRequests(events),
+  ended: endedTurn(events),
+  last: lastOfMainThread(events),
+  states: LISTED.map((listed) => sessionStateOf(listed, { events, asks: [] })),
+  transcript: events.at(-1)?.payload.transcript_path,
+});
+
+describe('neededOf', () => {
+  const START = eventAt(0, {
+    hook_event_name: 'SessionStart',
+    source: 'startup',
+  });
+  const PROMPT = eventAt(1, { hook_event_name: 'UserPromptSubmit' });
+  const TOOL = eventAt(2, { ...WRITE, hook_event_name: 'PreToolUse' });
+  const ASKED = eventAt(3, { ...WRITE, hook_event_name: 'PermissionRequest' });
+  const DONE = eventAt(4, { ...WRITE, hook_event_name: 'PostToolUse' });
+  const STOP = eventAt(5, { hook_event_name: 'Stop' });
+  const NOTIFIED = eventAt(6, { hook_event_name: 'Notification' });
+  const NEXT_PROMPT = eventAt(7, { hook_event_name: 'UserPromptSubmit' });
+  const NEXT_TOOL = eventAt(8, { ...WRITE, hook_event_name: 'PreToolUse' });
+  const OF_AGENT = eventAt(3, {
+    hook_event_name: 'PermissionRequest',
+    ...WRITE,
+    agent_id: SUBAGENT,
+  });
+  const END = eventAt(9, { hook_event_name: 'SessionEnd' });
+
+  it.each([
+    {
+      given: 'a first turn that works',
+      events: [START, PROMPT, TOOL],
+      expected: [START, TOOL],
+    },
+    {
+      given: 'a request with no answer',
+      events: [START, PROMPT, TOOL, ASKED, NOTIFIED],
+      expected: [START, ASKED, NOTIFIED],
+    },
+    {
+      given: 'a request that was answered',
+      events: [START, PROMPT, TOOL, ASKED, DONE],
+      expected: [START, DONE],
+    },
+    {
+      given: 'a request of a sub-agent and a turn that ended',
+      events: [START, PROMPT, OF_AGENT, STOP],
+      expected: [OF_AGENT, STOP],
+    },
+    {
+      given: 'a turn that ended, then a notification',
+      events: [START, PROMPT, STOP, NOTIFIED],
+      expected: [STOP, NOTIFIED],
+    },
+    {
+      given: 'a second turn that works',
+      events: [START, PROMPT, STOP, NEXT_PROMPT, TOOL, NEXT_TOOL],
+      expected: [NEXT_PROMPT, NEXT_TOOL],
+    },
+    {
+      given: 'a session that ended',
+      events: [START, PROMPT, STOP, END],
+      expected: [END],
+    },
+  ])(
+    'Given $given, When the events that are needed are asked, Then only those that a reader asks for are given, in order',
+    ({ events, expected }) => {
+      // Arrange
+      const sut = neededOf;
+
+      // Act
+      const result = sut(events);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+
+  it.each(['PB12/events-t003.jsonl', 'PB9/events-a.jsonl'])(
+    'Given the recorded session of %s, When it is cut after any of its events, Then what is read from it is the same, at once and at its end',
+    (file) => {
+      // Arrange
+      const sut = neededOf;
+      const events = recordedIn(file);
+
+      for (let cut = 1; cut <= events.length; cut += 1) {
+        const soFar = events.slice(0, cut);
+
+        // Act
+        const result = sut(soFar);
+
+        // Assert
+        expect(readingsOf(result)).toEqual(readingsOf(soFar));
+        expect(readingsOf([...result, ...events.slice(cut)])).toEqual(
+          readingsOf(events),
+        );
+      }
+    },
+  );
+
+  // The recorded calls have it so: a request comes right after the `PreToolUse` of its call.
+  it('Given turns drawn from a seed, When they are cut after any event, Then what is read once they went on is the same as with no cut', () => {
+    // Arrange
+    const sut = neededOf;
+    const draw = seeded(49);
+    const steps = [
+      ['SessionStart'],
+      ['UserPromptSubmit'],
+      ['PreToolUse', 'PermissionRequest'],
+      ['PreToolUse', 'PermissionRequest'],
+      ['Notification'],
+      ['PostToolUse'],
+      ['PostToolBatch'],
+      ['Stop'],
+      ['SubagentStop'],
+      ['SessionEnd'],
+    ];
+    const drawStep = (): readonly HookPayload[] => {
+      const fields = {
+        ...WRITE,
+        source: draw(2) === 0 ? 'startup' : 'compact',
+        ...(draw(3) === 0 && { agent_id: SUBAGENT }),
+      };
+      const names = steps[draw(steps.length)] ?? [];
+      return names.map((hook_event_name) => ({ ...fields, hook_event_name }));
+    };
+
+    for (let round = 0; round < 500; round += 1) {
+      const events = Array.from({ length: 12 }, drawStep)
+        .flat()
+        .map((payload, second) =>
+          eventAt(second, {
+            ...payload,
+            transcript_path: `/transcripts/${second}.jsonl`,
+          }),
+        );
+      const cut = 1 + draw(events.length);
+
+      // Act
+      const result = sut(events.slice(0, cut));
+
+      // Assert
+      expect(readingsOf([...result, ...events.slice(cut)])).toEqual(
+        readingsOf(events),
+      );
+    }
+  });
+});
```

**GREEN 1.** Run test/events-cut.test.ts, test/asks.test.ts and test/session-state.test.ts: all pass. The last two do not change: the asks and the
times are the same.

```diff
diff --git a/src/asks.ts b/src/asks.ts
index 96a2932..59dd98b 100644
--- a/src/asks.ts
+++ b/src/asks.ts
@@ -62,17 +62,19 @@ const closes = (request: HookPayload, later: HookPayload): boolean => {
   );
 };
 
-const openRequests = (events: readonly RecordedEvent[]): readonly Ask[] =>
-  events
-    .filter(
-      ({ payload }, index) =>
-        payload.hook_event_name === 'PermissionRequest' &&
-        !events.slice(index).some((later) => closes(payload, later.payload)),
-    )
-    .map(({ at, payload }) => ({
-      ask: payload.tool_name === QUESTION_TOOL ? 'question' : 'permission',
-      since: at,
-    }));
+export const openRequests = (
+  events: readonly RecordedEvent[],
+): readonly RecordedEvent[] =>
+  events.filter(
+    ({ payload }, index) =>
+      payload.hook_event_name === 'PermissionRequest' &&
+      !events.slice(index).some((later) => closes(payload, later.payload)),
+  );
+
+const askOf = ({ at, payload }: RecordedEvent): Ask => ({
+  ask: payload.tool_name === QUESTION_TOOL ? 'question' : 'permission',
+  since: at,
+});
 
 // The listing gives no time: a prompt it still shows is the one that is pending.
 const listedAsks = (
@@ -132,7 +134,7 @@ const openAsks = (
   listed: ListedSession,
   pending: readonly Ask[],
 ): readonly Ask[] => [
-  ...openRequests(events),
+  ...openRequests(events).map(askOf),
   ...listedAsks(listed, pending),
   ...endedTurn(events),
 ];
diff --git a/src/events-cut.ts b/src/events-cut.ts
new file mode 100644
index 0000000..65c4747
--- /dev/null
+++ b/src/events-cut.ts
@@ -0,0 +1,16 @@
+import { openRequests } from './asks.ts';
+import { lastOfMainThread, type RecordedEvent } from './recorder.ts';
+import { turnStart } from './session-state.ts';
+
+// Of one session: the events that its readers ask for, whatever comes later.
+export const neededOf = (
+  events: readonly RecordedEvent[],
+): readonly RecordedEvent[] => {
+  const read = [
+    ...openRequests(events),
+    turnStart(events),
+    lastOfMainThread(events),
+    events.at(-1),
+  ];
+  return events.filter((event) => read.includes(event));
+};
diff --git a/src/session-state.ts b/src/session-state.ts
index c525ef5..7498b63 100644
--- a/src/session-state.ts
+++ b/src/session-state.ts
@@ -19,9 +19,12 @@ const TURN_ENDS: readonly unknown[] = ['Stop', 'SessionEnd'];
 const endsTurn = ({ payload }: RecordedEvent): boolean =>
   TURN_ENDS.includes(payload.hook_event_name);
 
-const busySince = (events: readonly RecordedEvent[]): string | undefined => {
+// None when the turn has ended.
+export const turnStart = (
+  events: readonly RecordedEvent[],
+): RecordedEvent | undefined => {
   const main = mainThreadOf(events);
-  return main[main.findLastIndex(endsTurn) + 1]?.at;
+  return main[main.findLastIndex(endsTurn) + 1];
 };
 
 const idleSince = (events: readonly RecordedEvent[]): string | undefined => {
@@ -40,7 +43,7 @@ const aliveState = (
   if (status === undefined) return { state: 'alive', since: undefined };
   if (status === 'waiting')
     return { state: waitingState(listed), since: asks[0]?.since };
-  if (status === 'busy') return { state: status, since: busySince(events) };
+  if (status === 'busy') return { state: status, since: turnStart(events)?.at };
   if (status === 'idle') return { state: status, since: idleSince(events) };
   return { state: printable(status), since: undefined };
 };
```

**RED 2.** Run test/events-cut.test.ts: 9 fail, each test of `cutEvents`, with `sut is not a function`: src/events-cut.ts has no
`cutEvents`. In "killed between the two removals" the message is inside the one of `toThrow`.

**GUARD**, in the same diff. "Given events that another craftory renames right after the home is listed" passes: Part 1 reads `events`
first.

```diff
diff --git a/test/events-cut.test.ts b/test/events-cut.test.ts
index 6c96764..a081f87 100644
--- a/test/events-cut.test.ts
+++ b/test/events-cut.test.ts
@@ -1,18 +1,51 @@
-import { readFileSync } from 'node:fs';
+import type * as Fs from 'node:fs';
+import {
+  existsSync,
+  mkdtempSync,
+  readdirSync,
+  readFileSync,
+  renameSync,
+  rmSync,
+  writeFileSync,
+} from 'node:fs';
+import { tmpdir } from 'node:os';
 import { join } from 'node:path';
-import { describe, expect, it } from 'vitest';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { endedTurn, openRequests } from '../src/asks.ts';
-import { neededOf } from '../src/events-cut.ts';
+import { cutEvents, neededOf } from '../src/events-cut.ts';
 import {
   type HookPayload,
   lastOfMainThread,
   type RecordedEvent,
+  readEvents,
 } from '../src/recorder.ts';
 import type { ListedSession } from '../src/session-host.ts';
 import { sessionStateOf } from '../src/session-state.ts';
 import { seeded } from './seeded.ts';
 
+// What another craftory does while this one lists its home or removes a file. By default, nothing.
+const meanwhile = vi.hoisted(() => ({
+  listed: undefined as ((names: string[]) => string[]) | undefined,
+  removing: undefined as ((file: string) => void) | undefined,
+}));
+
+vi.mock('node:fs', async (original) => {
+  const real = await original<typeof Fs>();
+  return {
+    ...real,
+    readdirSync: (directory: string, options?: object) =>
+      meanwhile.listed?.(real.readdirSync(directory)) ??
+      real.readdirSync(directory, options),
+    rmSync: (file: string, options?: object) => {
+      meanwhile.removing?.(file);
+      real.rmSync(file, options);
+    },
+  };
+});
+
+const CAP = 4_000_000;
 const INSTANT = Date.parse('2026-12-31T10:00:00.000Z');
+const TIMEOUT_MS = 10_000;
 const SUBAGENT = 'a7e00773686aa29f4';
 const PROBES = join(import.meta.dirname, '..', 'docs', 'probes');
 
@@ -27,6 +60,17 @@ const eventAt = (second: number, payload: HookPayload): RecordedEvent => ({
   at: new Date(INSTANT + second * 1000).toISOString(),
   payload: { session_id: 's-1', ...payload },
 });
+const textOf = (events: readonly RecordedEvent[]): string =>
+  events.map((event) => `${JSON.stringify(event)}\n`).join('');
+// One line of this size, its end included.
+const lineOfSize = (size: number): string => {
+  const { length } = textOf([
+    eventAt(0, { hook_event_name: 'Stop', said: '' }),
+  ]);
+  return textOf([
+    eventAt(0, { hook_event_name: 'Stop', said: 'x'.repeat(size - length) }),
+  ]);
+};
 
 const WRITE = { tool_name: 'Write', tool_input: { file_path: '/work/a' } };
 const LISTED: readonly ListedSession[] = [
@@ -184,3 +228,191 @@ describe('neededOf', () => {
     }
   });
 });
+
+describe('cutEvents', () => {
+  let home: string;
+  let events: string;
+
+  beforeEach(() => {
+    home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
+    events = join(home, 'events');
+    vi.useFakeTimers({ toFake: ['Date'] });
+    vi.setSystemTime(INSTANT);
+  });
+
+  afterEach(() => {
+    meanwhile.listed = undefined;
+    meanwhile.removing = undefined;
+    vi.useRealTimers();
+    rmSync(home, { recursive: true, force: true });
+  });
+
+  const olderFile = (ageMs: number): string =>
+    `${events}.${INSTANT - ageMs}.4343`;
+  const textIn = (file: string): string => readFileSync(file, 'utf8');
+
+  const PROMPT = eventAt(1, { hook_event_name: 'UserPromptSubmit' });
+  const TOOL = eventAt(2, { hook_event_name: 'PreToolUse' });
+  const STOP = eventAt(3, { hook_event_name: 'Stop' });
+  const OTHER = eventAt(2, { hook_event_name: 'Stop', session_id: 's-2' });
+  const THIRD = eventAt(3, { hook_event_name: 'Stop', session_id: 's-3' });
+  const NEXT = eventAt(4, { hook_event_name: 'UserPromptSubmit' });
+
+  describe('with no older file', () => {
+    it('Given events one byte over the cap, When they are cut, Then they are in an older file that has the time and the process in its name', () => {
+      // Arrange
+      const sut = cutEvents;
+      const text = lineOfSize(CAP + 1);
+      writeFileSync(events, text);
+
+      // Act
+      sut(home);
+
+      // Assert
+      const older = `events.${INSTANT}.${process.pid}`;
+      expect(readdirSync(home)).toEqual([older]);
+      expect(textIn(join(home, older))).toBe(text);
+    });
+
+    it('Given events at the cap, When they are cut, Then they stay as they are', () => {
+      // Arrange
+      const sut = cutEvents;
+      const text = lineOfSize(CAP);
+      writeFileSync(events, text);
+
+      // Act
+      sut(home);
+
+      // Assert
+      expect(readdirSync(home)).toEqual(['events']);
+      expect(textIn(events)).toBe(text);
+    });
+
+    it('Given no recorded event, When the events are cut, Then nothing is written', () => {
+      // Arrange
+      const sut = cutEvents;
+
+      // Act
+      sut(home);
+
+      // Assert
+      expect(readdirSync(home)).toEqual([]);
+    });
+  });
+
+  describe('with an older file', () => {
+    it('Given an older file of the time a hook has to write, When the events are cut, Then nothing changes', () => {
+      // Arrange
+      const sut = cutEvents;
+      const older = olderFile(TIMEOUT_MS);
+      writeFileSync(older, textOf([PROMPT, STOP]));
+      writeFileSync(events, lineOfSize(CAP + 1));
+
+      // Act
+      sut(home);
+
+      // Assert
+      expect(textIn(older)).toBe(textOf([PROMPT, STOP]));
+      expect(textIn(events)).toBe(lineOfSize(CAP + 1));
+    });
+
+    it('Given an older file no hook can write in, When the events are cut, Then what is needed of each session and is not in the events is added to them, and the file stays', () => {
+      // Arrange
+      const sut = cutEvents;
+      const older = olderFile(TIMEOUT_MS + 1);
+      writeFileSync(older, textOf([PROMPT, TOOL, OTHER, STOP, THIRD]));
+      writeFileSync(events, textOf([NEXT]));
+
+      // Act
+      sut(home);
+
+      // Assert
+      expect(textIn(events)).toBe(textOf([NEXT, OTHER, THIRD]));
+      expect(existsSync(older)).toBe(true);
+    });
+
+    it('Given an older file and events that hold all that is needed of it, When the events are cut, Then the older file is gone and the events stay as they are', () => {
+      // Arrange
+      const sut = cutEvents;
+      writeFileSync(olderFile(TIMEOUT_MS + 1), textOf([PROMPT, OTHER, STOP]));
+      writeFileSync(events, textOf([OTHER, STOP]));
+
+      // Act
+      sut(home);
+
+      // Assert
+      expect(readdirSync(home)).toEqual(['events']);
+      expect(textIn(events)).toBe(textOf([OTHER, STOP]));
+    });
+
+    it('Given an older file that another craftory removed since it was listed, When the events are cut, Then the cut goes on', () => {
+      // Arrange
+      const sut = cutEvents;
+      writeFileSync(events, textOf([STOP]));
+      meanwhile.listed = () => [`events.${INSTANT - TIMEOUT_MS - 1}.4343`];
+
+      // Act
+      sut(home);
+
+      // Assert
+      expect(textIn(events)).toBe(textOf([STOP]));
+    });
+  });
+
+  describe('with two older files', () => {
+    it('Given one that a hook can still write in, When the events are cut, Then nothing changes', () => {
+      // Arrange
+      const sut = cutEvents;
+      writeFileSync(olderFile(TIMEOUT_MS + 1), textOf([PROMPT]));
+      writeFileSync(olderFile(TIMEOUT_MS), textOf([STOP]));
+
+      // Act
+      sut(home);
+
+      // Assert
+      expect(readdirSync(home)).toHaveLength(2);
+      expect(existsSync(events)).toBe(false);
+    });
+
+    it('Given a request in the oldest and its answer in the other, When craftory is killed between the two removals, Then the request is not open again', () => {
+      // Arrange
+      const sut = cutEvents;
+      const newest = olderFile(TIMEOUT_MS + 1);
+      const request = eventAt(1, {
+        ...WRITE,
+        hook_event_name: 'PermissionRequest',
+      });
+      const answer = eventAt(2, { ...WRITE, hook_event_name: 'PostToolUse' });
+      writeFileSync(olderFile(TIMEOUT_MS + 2), textOf([request]));
+      writeFileSync(newest, textOf([answer]));
+      writeFileSync(events, textOf([STOP]));
+      meanwhile.listed = (names) => names.toReversed();
+      meanwhile.removing = (file) => {
+        if (file === newest) throw new Error('killed');
+      };
+
+      // Act
+      expect(() => sut(home)).toThrow('killed');
+
+      // Assert
+      expect(readdirSync(home)).toHaveLength(2);
+      expect(readEvents(home)).toEqual([answer, STOP]);
+    });
+  });
+
+  it('Given events that another craftory renames right after the home is listed, When they are read, Then each one is there', () => {
+    // Arrange
+    const sut = readEvents;
+    writeFileSync(events, textOf([PROMPT, STOP]));
+    meanwhile.listed = (names) => {
+      renameSync(events, olderFile(0));
+      return names.filter((name) => name !== 'events');
+    };
+
+    // Act
+    const result = sut(home);
+
+    // Assert
+    expect(result).toEqual([PROMPT, STOP]);
+  });
+});
```

**GREEN 2.** Run test/events-cut.test.ts and test/recorder.test.ts: all pass.

```diff
diff --git a/src/events-cut.ts b/src/events-cut.ts
index 65c4747..9efc705 100644
--- a/src/events-cut.ts
+++ b/src/events-cut.ts
@@ -1,7 +1,22 @@
+import { renameSync, rmSync, statSync } from 'node:fs';
 import { openRequests } from './asks.ts';
-import { lastOfMainThread, type RecordedEvent } from './recorder.ts';
+import {
+  appendLines,
+  eventsPath,
+  lastOfMainThread,
+  olderFilesIn,
+  type RecordedEvent,
+  readEvents,
+  recordedLinesOf,
+  unlessGone,
+} from './recorder.ts';
+import { HOOK_TIMEOUT_SECONDS } from './session-settings.ts';
 import { turnStart } from './session-state.ts';
 
+const CAP_BYTES = 4_000_000;
+// A hook that opened the file before its name changed can still write in it.
+const LAST_WRITE_MS = HOOK_TIMEOUT_SECONDS * 1000;
+
 // Of one session: the events that its readers ask for, whatever comes later.
 export const neededOf = (
   events: readonly RecordedEvent[],
@@ -14,3 +29,41 @@ export const neededOf = (
   ];
   return events.filter((event) => read.includes(event));
 };
+
+const neededLinesIn = (home: string): readonly string[] =>
+  [
+    ...Map.groupBy(
+      readEvents(home),
+      ({ payload }) => payload.session_id,
+    ).values(),
+  ]
+    .flatMap(neededOf)
+    .map((event) => JSON.stringify(event));
+
+// The name is new each time: a rename over another file would lose it.
+const setAside = (home: string): void => {
+  const events = eventsPath(home);
+  unlessGone(() => {
+    if (statSync(events).size > CAP_BYTES)
+      renameSync(events, `${events}.${Date.now()}.${process.pid}`);
+  });
+};
+
+const isAtRest = (file: string): boolean =>
+  Date.now() - Number(file.split('.').at(-2)) > LAST_WRITE_MS;
+
+// The files go at a later look than the one that writes, once what is needed of them was read back.
+// The oldest goes first: a newer one can hold the end of what an older one opened.
+const fold = (home: string, older: readonly string[]): void => {
+  const held = new Set(recordedLinesOf(eventsPath(home)));
+  const missing = neededLinesIn(home).filter((line) => !held.has(line));
+  if (missing.length > 0) appendLines(home, missing);
+  else for (const file of older) rmSync(file, { force: true });
+};
+
+// One step at each look: a kill between two of them loses nothing.
+export const cutEvents = (home: string): void => {
+  const older = olderFilesIn(home);
+  if (older.length === 0) setAside(home);
+  else if (older.every(isAtRest)) fold(home, older);
+};
diff --git a/src/recorder.ts b/src/recorder.ts
index fe8227d..0b1efe9 100644
--- a/src/recorder.ts
+++ b/src/recorder.ts
@@ -26,7 +26,13 @@ const LINE_END = '\n';
 const NOTIFICATION = 'Notification';
 const COMPACTION = 'compact';
 
-const eventsPath = (home: string): string => join(home, EVENTS_FILE);
+export const eventsPath = (home: string): string => join(home, EVENTS_FILE);
+
+export const appendLines = (home: string, lines: readonly string[]): void =>
+  appendFileSync(
+    eventsPath(home),
+    lines.map((line) => `${line}${LINE_END}`).join(''),
+  );
 
 export const recordEvent = (
   home: string | undefined,
@@ -37,7 +43,7 @@ export const recordEvent = (
     at: new Date().toISOString(),
     payload: JSON.parse(payload),
   };
-  appendFileSync(eventsPath(home), `${JSON.stringify(event)}${LINE_END}`);
+  appendLines(home, [JSON.stringify(event)]);
 };
 
 // The error of `JSON.parse` holds a piece of the line: a transcript can hold a secret.
@@ -59,7 +65,7 @@ export const endedLinesOf = <Entry>(file: string): readonly Entry[] =>
     .map(parsedLine<Entry>(file));
 
 // The start of another project can remove or rename an events file at any time.
-const unlessGone = <Answer>(act: () => Answer): Answer | undefined => {
+export const unlessGone = <Answer>(act: () => Answer): Answer | undefined => {
   try {
     return act();
   } catch (error) {
@@ -69,13 +75,13 @@ const unlessGone = <Answer>(act: () => Answer): Answer | undefined => {
   }
 };
 
-const recordedLinesOf = (file: string): readonly string[] =>
+export const recordedLinesOf = (file: string): readonly string[] =>
   (unlessGone(() => readFileSync(file, 'utf8')) ?? '')
     .split(LINE_END)
     .filter((line) => line !== '');
 
 // The oldest first: their names hold the time of their cut.
-const olderFilesIn = (home: string): readonly string[] =>
+export const olderFilesIn = (home: string): readonly string[] =>
   readdirSync(home)
     .filter((name) => name.startsWith(OLDER_EVENTS_START))
     .toSorted()
diff --git a/src/session-settings.ts b/src/session-settings.ts
index 189664b..0cadf8d 100644
--- a/src/session-settings.ts
+++ b/src/session-settings.ts
@@ -6,7 +6,7 @@ const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
 // The key can also come from the supervisor: only the settings of the session empty it.
 export const NO_API_KEY = { ANTHROPIC_API_KEY: '' };
 const GUARDED_TOOLS = 'Bash|Write|Edit|NotebookEdit';
-const HOOK_TIMEOUT_SECONDS = 10;
+export const HOOK_TIMEOUT_SECONDS = 10;
 const RECORDED_EVENTS: readonly string[] = [
   'InstructionsLoaded',
   'SessionStart',
```

**REFACTOR.** None.

### Gate

```sh
npm run typecheck && npx biome check src/events-cut.ts src/recorder.ts src/asks.ts src/session-state.ts src/session-settings.ts test/events-cut.test.ts && npx vitest run test/events-cut.test.ts test/recorder.test.ts test/asks.test.ts test/session-state.test.ts test/session-settings.test.ts test/hook-copy.test.ts
```

### Commit

`feat: cut the recorded events down to those that craftory reads`

## Part 3 — Cut at each look of start

### Context

- `src/start.ts`: `handedOff` (line 524) calls `cutEvents(run.home)` right after `keepRecord(run.home, open)`. Nothing else changes, and no interval does: `POLL_INTERVAL_MS` is 1000, `POLLS_PER_LOOK` 5, `MERGE_POLL_INTERVAL_MS` 60,000.
- `test/events-cut.test.ts`: a third describe block, `start with events over the cap`.
- `test/start.test.ts`: two tests in the block `a run with no status`, on the waits.

Helpers, all there today:

- test/scene.ts: `openScene('working')` gives a first session with no status until the test writes one. `nextPolls(5)` is one look. `sessionIdOf(1)` is the id of that session. `toEnd` says how `start` ended.
- **`toEnd` moves the clock too.** Called before the looks, it makes them come twice as fast. Here it comes last, in `finish`.
- test/spend.ts: `recordFinished(place, item, ...tokens)` and `recordSpend(home, fullId, tokens)`.
- test/session.ts: `writeStatus(launch, content)`.
- **Each recorded event of the open session holds `transcript_path`,** as the real ones do. Without it, the last event has no transcript and `start` ends with `no recorded transcript`.

The late hook: the test opens `events` for append before the file passes the cap, and writes through that descriptor after look 1, or after look 3, when 10
seconds have passed. Two wrong cuts were tried on it. One that writes a new file in place of the old one fails both cases. One that does not wait fails the second.

### TDD steps

**RED.** Run test/events-cut.test.ts: the 7 new tests fail, with `expected 48… to be less than 4000000`: nothing cuts the file. First test: "Given
events over the cap, When start has looked at its session for 25 seconds, Then the events file is under the cap and no other events file is left".

**GUARD**, in the same diff. The two tests of test/start.test.ts pass: no wait is under one second today. With `POLL_INTERVAL_MS` or
`MERGE_POLL_INTERVAL_MS` at 500, one of them failed in the throwaway copy. Do not try it again in the working tree.

```diff
diff --git a/test/events-cut.test.ts b/test/events-cut.test.ts
index a081f87..4b0ff49 100644
--- a/test/events-cut.test.ts
+++ b/test/events-cut.test.ts
@@ -1,27 +1,44 @@
 import type * as Fs from 'node:fs';
 import {
+  closeSync,
   existsSync,
   mkdtempSync,
+  openSync,
   readdirSync,
   readFileSync,
   renameSync,
   rmSync,
+  statSync,
   writeFileSync,
+  writeSync,
 } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { endedTurn, openRequests } from '../src/asks.ts';
 import { cutEvents, neededOf } from '../src/events-cut.ts';
+import { spendOf } from '../src/meter.ts';
 import {
+  eventsOf,
   type HookPayload,
   lastOfMainThread,
   type RecordedEvent,
   readEvents,
+  recordEvent,
 } from '../src/recorder.ts';
 import type { ListedSession } from '../src/session-host.ts';
 import { sessionStateOf } from '../src/session-state.ts';
+import { start } from '../src/start.ts';
+import {
+  nextPolls,
+  openScene,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
 import { seeded } from './seeded.ts';
+import { writeStatus } from './session.ts';
+import { recordFinished, recordSpend } from './spend.ts';
 
 // What another craftory does while this one lists its home or removes a file. By default, nothing.
 const meanwhile = vi.hoisted(() => ({
@@ -416,3 +433,182 @@ describe('cutEvents', () => {
     expect(result).toEqual([PROMPT, STOP]);
   });
 });
+
+describe('start with events over the cap', () => {
+  // The new name, two looks at a file that a hook can still write in, the kept lines, the removal.
+  const LOOKS = 5;
+  const OPEN_SESSION = sessionIdOf(1);
+  let scene: Scene;
+  let events: string;
+
+  beforeEach(() => {
+    scene = openScene('working');
+    events = join(scene.home, 'events');
+  });
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const record = (payload: HookPayload): void =>
+    recordEvent(scene.home, JSON.stringify(payload));
+  // Each hook of a session gives the path of its transcript.
+  const recordOpen = (payload: HookPayload): void =>
+    record({
+      session_id: OPEN_SESSION,
+      transcript_path: join(scene.home, `${OPEN_SESSION}.jsonl`),
+      ...payload,
+    });
+  const passTheCap = (): void => {
+    for (let count = 0; count < 16; count += 1)
+      record({ session_id: 's-0', said: 'x'.repeat(300_000) });
+  };
+  const sizes = (): readonly number[] =>
+    readdirSync(scene.home)
+      .filter((name) => name.startsWith('events'))
+      .map((name) => statSync(join(scene.home, name)).size);
+  const nextLook = () => nextPolls(5);
+
+  // A promise returned as it is would be awaited with the set-up.
+  type Building = { readonly started: Promise<void> };
+
+  const openBuilding = async (sut: typeof start): Promise<Building> => {
+    const started = sut(scene.run);
+    await nextPolls(0);
+    recordSpend(scene.home, OPEN_SESSION, 20);
+    return { started };
+  };
+  // `toEnd` moves the clock too: it comes last.
+  const finish = async ({ started }: Building): Promise<void> => {
+    writeStatus(scene.launchesOf('T-001')[0] ?? [], 'BLOCKED build: red\n');
+    expect(await toEnd(started)).toBe('T-001 is blocked: BLOCKED build: red');
+  };
+
+  // What the query answers now, then after each look of a whole cut.
+  const throughTheCut = async <Answer>(
+    query: () => Answer,
+  ): Promise<readonly Answer[]> => {
+    passTheCap();
+    const answers = [query()];
+    for (let look = 0; look < LOOKS; look += 1) {
+      await nextLook();
+      answers.push(query());
+    }
+    expect(sizes()).toHaveLength(1);
+    expect(sizes()[0]).toBeLessThan(CAP);
+    return answers;
+  };
+
+  it('Given events over the cap, When start has looked at its session for 25 seconds, Then the events file is under the cap and no other events file is left', async () => {
+    // Arrange
+    const sut = start;
+    const building = await openBuilding(sut);
+
+    // Act
+    const [before = [], ...after] = await throughTheCut(sizes);
+
+    // Assert
+    expect(before[0]).toBeGreaterThan(CAP);
+    expect(after.map(({ length }) => length)).toEqual([1, 1, 1, 2, 1]);
+    await finish(building);
+  });
+
+  it('Given an item that is done, When the events are cut, Then its spend is the same after each look', async () => {
+    // Arrange
+    const sut = start;
+    recordFinished(scene, 'T-009', 40);
+    const building = await openBuilding(sut);
+
+    // Act
+    const spends = await throughTheCut(() =>
+      spendOf(scene.home, scene.path, ({ item }) => item === 'T-009').map(
+        ({ tokens }) => tokens,
+      ),
+    );
+
+    // Assert
+    expect(spends).toEqual(Array(LOOKS + 1).fill([40]));
+    await finish(building);
+  });
+
+  it('Given a permission prompt with no answer, When the events are cut, Then it is journaled once and stays pending', async () => {
+    // Arrange
+    const sut = start;
+    const building = await openBuilding(sut);
+    recordOpen({ ...WRITE, hook_event_name: 'PreToolUse' });
+    recordOpen({ ...WRITE, hook_event_name: 'PermissionRequest' });
+
+    // Act
+    const asks = await throughTheCut(() =>
+      scene.kinds().filter((kind) => kind.startsWith('ask')),
+    );
+
+    // Assert
+    expect(asks).toEqual([[], ...Array(LOOKS).fill(['ask'])]);
+    await finish(building);
+  });
+
+  it.each([
+    {
+      given: 'works in its second turn',
+      names: ['UserPromptSubmit', 'Stop', 'UserPromptSubmit', 'PreToolUse'],
+      since: [20, undefined, 30],
+    },
+    {
+      given: 'has ended its turn',
+      names: ['UserPromptSubmit', 'PreToolUse', 'Stop', 'Notification'],
+      since: [undefined, 20, 30],
+    },
+  ])(
+    'Given a session that $given, When the events are cut, Then its state is the same after each look, listed as busy, idle or dead',
+    async ({ names, since }) => {
+      // Arrange
+      const sut = start;
+      const building = await openBuilding(sut);
+      const opened = Date.now();
+      for (const [index, hook_event_name] of names.entries()) {
+        vi.setSystemTime(opened + index * 10);
+        recordOpen({ hook_event_name });
+      }
+
+      // Act
+      const states = await throughTheCut(() => {
+        const read = { events: eventsOf(scene.home, OPEN_SESSION), asks: [] };
+        return LISTED.map((listed) => sessionStateOf(listed, read).since);
+      });
+
+      // Assert
+      const expected = since.map(
+        (ms) => ms && new Date(opened + ms).toISOString(),
+      );
+      expect(states).toEqual(Array(LOOKS + 1).fill(expected));
+      await finish(building);
+    },
+  );
+
+  it.each([
+    { when: 'right after the file has its new name', look: 1 },
+    { when: 'at the end of the time it has', look: 3 },
+  ])(
+    'Given a hook that opened the events before a cut, When it writes $when, Then its event is there once the cut is over',
+    async ({ look }) => {
+      // Arrange
+      const sut = start;
+      const building = await openBuilding(sut);
+      const late = eventAt(0, { session_id: 's-2', hook_event_name: 'Stop' });
+      const hook = openSync(events, 'a');
+
+      // Act
+      let looks = 0;
+      await throughTheCut(() => {
+        if (looks === look) writeSync(hook, textOf([late]));
+        looks += 1;
+      });
+      closeSync(hook);
+
+      // Assert
+      expect(eventsOf(scene.home, 's-2')).toEqual([late]);
+      await finish(building);
+    },
+  );
+});
diff --git a/test/start.test.ts b/test/start.test.ts
index 69f2c4d..dd8936c 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -758,6 +758,44 @@ describe('start', () => {
       await finish(ended);
     });
 
+    it('Given a live session, When start waits for it during four looks, Then each wait is of one second or more', async () => {
+      // Arrange
+      const sut = start;
+      const ended = sut(run);
+      await launched();
+      const waits = vi.spyOn(globalThis, 'setTimeout');
+
+      // Act
+      for (let look = 0; look < 4; look += 1) await nextLook();
+
+      // Assert
+      const delays = waits.mock.calls.map(([, ms]) => ms);
+      expect(delays).toHaveLength(20);
+      expect(Math.min(...delays.map(Number))).toBeGreaterThanOrEqual(1000);
+      await finish(ended);
+    });
+
+    it('Given a pull request that is open, When start waits for its merge, Then each wait is of one second or more', async () => {
+      // Arrange
+      const sut = start;
+      stubClaude(root, 'finished', FULL_ID);
+      stubGh(root, { state: 'OPEN', url: URL });
+      const ended = sut(run);
+      await nextPoll();
+      const waits = vi.spyOn(globalThis, 'setTimeout');
+
+      // Act
+      await vi.advanceTimersByTimeAsync(3 * 60_000);
+
+      // Assert
+      const delays = waits.mock.calls.map(([, ms]) => ms);
+      expect(delays).toHaveLength(3);
+      expect(Math.min(...delays.map(Number))).toBeGreaterThanOrEqual(1000);
+      stubGh(root, { state: 'MERGED', url: URL });
+      await vi.advanceTimersByTimeAsync(60_000);
+      await ended;
+    });
+
     it.each([
       { given: 'an empty listing', mode: 'gap', line: UNSEEN },
       { given: 'a dead session', mode: 'exited', line: DEAD },
```

**GREEN.** Run test/events-cut.test.ts and test/start.test.ts: all pass.

```diff
diff --git a/src/start.ts b/src/start.ts
index 81db906..f679f23 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -35,6 +35,7 @@ import { recordCuts } from './cuts.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
 import { type Offer, offerOf, recordOffer } from './estimate.ts';
+import { cutEvents } from './events-cut.ts';
 import {
   findLaunched,
   isCutCleanup,
@@ -527,6 +528,7 @@ const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
   let open = await silentRunAtNextLook(run, stateDir);
   while (open !== undefined) {
     keepRecord(run.home, open);
+    cutEvents(run.home);
     const listed = listedSession(run.claude, open.fullId);
     told = tellLook(run, open, listed, told);
     deadLooks = livenessOf(listed) === 'dead' ? deadLooks + 1 : 0;
```

**REFACTOR.** None.

### Gate

```sh
npm run typecheck && npx biome check src/start.ts test/events-cut.test.ts test/start.test.ts && npx vitest run test/events-cut.test.ts test/start.test.ts test/item-cap.test.ts test/stall.test.ts
```

### Commit

`feat: cut the events file past 4 MB while start waits for a session`
