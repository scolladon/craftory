# Plan — silent-session-flagged-once

> Source: design doc `docs/design/silent-session-flagged-once.md` · Rulings `R-409 to R-417`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.

Two parts, one after the other, in one working tree and one PR.

```
 Part 1  read the flag: the journal line, the last sign, the line that silenceOf gives, the delay in ms
 Part 2  write the flag: recordSilence, called by start at each look; the evidence, through start; the PRD

 look, each 5 s ─► canAsk ─► recordSilence ─► journal: { kind: 'silent', path, fullId, since } ─► silenceOf ─► start prints it
                   exists      Part 2                       Part 1                                 Part 1  └─► status shows it
```

Why two and not one: the change touches 10 files, and a part holds 6 at most. After Part 1 nothing writes the line yet. Both land in the same PR.

Both were built in this order in a throwaway copy, from the diffs below. Each red was seen there, for the reason that its table gives.
Both gates passed. 24 mutants of the new lines were set by hand there: the tests of the two parts
killed them all. Stryker was not run.

The whole suite ran once at the end: 3,125 of 3,126 tests passed, against 3,091 tests before. The other one is in test/raise.test.ts. A hook
process that the stub of claude started waited for ever on its input, on a loaded machine, and was ended by hand. That file then passed 3 times
out of 3 alone. The code of this plan is not in that process. When a run of the whole suite hangs, look for a `record-event.ts` process that
uses no CPU.

Read down to the end of this head, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- Each diff has a name, in the comment above it. Take it out with the command below, and do not retype it.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does. Between a RED and its GREEN, the type check may fail.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no type escape, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- `src` stays flat, one file per concept.
- Tests run on the stubs, in a temp home. Never start a live session, never run a craftory command, and never touch the real home.
- Never touch src/processes.ts.
- Run the gate of the part, not `npm test` nor the mutation tests: the session runs them after the last part. The gate has no `--coverage`. Give it a timeout of 10 minutes.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, docs/RULINGS.md, docs/lessons or the design. docs/PRD.md changes in Part 2 only, by its diff.

```sh
# the diff named 1-red, into a file outside the working tree, then applied from the root
name=1-red; out="$(mktemp -d)/$name.diff"
awk -v m="<!-- diff $name -->" '$0==m{f=1;next} f&&/^```$/{exit} f&&!/^```diff$/' docs/plan/silent-session-flagged-once.md > "$out"
git apply "$out"
```

Public surface: the package is private, with no barrel, API report or README. The two new exports, `stallDelayMsOf` and `recordSilence`, are
**internal**. What the owner reads is public: the printed line, the same one in `craftory status`, and SUP-4 in docs/PRD.md, in Part 2.
No code switches over every kind of a journal line, so the new kind `silent` needs no other edit.

Where each clause is proven, in test/silent-session.test.ts unless another file is named:

| Requirement | Test |
|---|---|
| R1, nothing before the delay | "When the stall delay is not over", 1 ms under it; "Given a project whose stall delay is one minute" |
| R2, one line journaled, one printed, no second one | "Then it is flagged once": exactly at the delay, then two more looks |
| R3, an event or a growth within the delay | "within the stall delay, Then it is flagged from that sign": in each row the other sign is the old one |
| R4, neither stopped nor resumed | "Then it is flagged once": what claude was asked is the launch alone, and the start then ends well |
| R5, `status` shows it until the next sign, and writes nothing | test/status-view.test.ts, "Given a session at work that was flagged"; the first test also reads the view |
| R6, a restart | "When craftory is started again during the same silence"; "Given a silence that began before craftory was started again" |
| What the line says, and which row wins | Part 1, test/silence.test.ts |

**For the session, after the last part: the lessons that cite `src/start.ts`.** Part 2 adds two lines in `tellLook`, and its import stays on
one line. Each line from 479 on moves by two. No cited symbol is renamed or removed. No other cited file moves at a cited line.

| Lesson | Cites | After the plan | What is there |
|---|---|---|---|
| 001 | src/start.ts:239 | 239, no change | `stillUnsettled` read again in the end of a run |
| 001 | src/start.ts:597 | 599 | `findLaunched` before the launch of a join |
| 001 | src/start.ts:708 | 710 | `refuseToLaunch` |
| 008 | src/start.ts:747 | 749 | `refuseLeftBlocked` |
| 010 | src/start.ts:530 | 532 | `if (boundary === undefined) return;` in `passStalled` |

The symbols they name in prose, `refuseReplaced`, `settleRun`, `carryOutRetry`, `refusePaused`, `joinYielded`, `refuseLeftBlocked` and
`passStalled`, do not change.

## Part 1 — Read the flag of a silence

### Context

**What it gives.** `silenceOf` says that a session gives no sign of work, when a `silent` line of the journal holds its last sign. It is a
query: it writes nothing. Nothing writes that line before Part 2.

**Files to edit**, these six and no other:

- `src/journal.ts`: one more kind in `Transition`, after `ask-ended`.
- `src/silence.ts`: `grownAt`, `lastSign`, `isFlagged`, none exported; one more row in `silenceOf`, whose signature stays.
- `src/stall-delay.ts`: `export const stallDelayMsOf = (setting: Setting): number`. `MINUTE_MS` comes here from the next file.
- `src/stall.ts`: `stalledBoundary` calls it. Nothing it does changes.
- `test/silence.test.ts`: a nested `describe('a silence that was flagged')` at the end of `describe('silenceOf')`, whose `root` and `home` it uses.
- `test/stall-delay.test.ts`: `describe('stallDelayMsOf')`.

**Signatures as they stand.**

```ts
// src/silence.ts
export const silenceOf = (liveness: Liveness, home: string, session: Session): string | undefined
// src/recorder.ts: every event of the session, its sub-agents included, sorted by time
export const eventsOf = (home: string, fullId: string): readonly RecordedEvent[]   // { at: string, payload: HookPayload }
// src/journal.ts: [] when there is no journal yet
export const readJournalSoFar = (journal: string): readonly JournalEvent[]
// src/stall-delay.ts: in minutes, 5 for none set or an unknown value
export const stallDelayOf = ({ stallDelay }: Setting): number
```

**What to know.**

- The last sign is the later of two times: `at` of the last recorded event, and the time of the transcript file. Both are ISO texts of one form, so they sort as texts.
- The path is `transcript_path` of that last event. It can be absent, or name a file that is not there: `statSync` with `throwIfNoEntry: false` gives undefined. Any other error throws: do not catch it.
- The order of the rows: dead, unknown, flagged, background task.
- The line holds no age. It would change at each minute, and `start` prints each change.
- **The trap.** The clock of the test is fake, and the time of a file is real. Each test that writes a transcript sets its time with `utimesSync`.
- An `ask` line holds a `fullId` and a `since` too, and a permission request can be the last event. So one row proves that only the kind `silent` counts.

### TDD steps

**1. RED** — `1-red`. Run test/silence.test.ts and test/stall-delay.test.ts: 9 of 67 fail.

| Test | Why it fails |
|---|---|
| "When that silence is flagged, Then it gives no sign of work", the first 5 rows | `silenceOf` does not read the journal: it gives undefined |
| The same, row "a turn end with a live task" | it gives `toy-T-003-1 waits on a background task: Design` |
| The 3 rows of `stallDelayMsOf` | not exported: `TypeError: sut is not a function` |

The same diff holds the **GUARD** tests. They pass before and after:

| Test | Why it passes now |
|---|---|
| The 5 rows "Then nothing is said" | nothing reads a `silent` line yet. They hold the three comparisons of `isFlagged` and the two signs once it does |
| "Given a session that was flagged, When it is dead" and "unknown" | these rows come first, and stay first |

<!-- diff 1-red -->
```diff
diff --git a/test/silence.test.ts b/test/silence.test.ts
index c193a9d..2ff189d 100644
--- a/test/silence.test.ts
+++ b/test/silence.test.ts
@@ -4,10 +4,12 @@ import {
   readFileSync,
   realpathSync,
   rmSync,
+  utimesSync,
+  writeFileSync,
 } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
-import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { appendEvent } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { silenceOf } from '../src/silence.ts';
@@ -23,6 +25,10 @@ const SESSION = {
 };
 const WAIT = `${NAME} waits on a background task: Design capitalize function`;
 const DEAD = `${NAME} is dead, with no status`;
+const UNKNOWN = `${NAME} may be alive or dead: the session listing does not show it`;
+const FLAGGED = `${NAME} gives no sign of work: it is stuck or in a long call, claude attach 0a8cdda2 opens it`;
+const FIRST_AT = '2026-12-22T14:02:10.000Z';
+const LATER_AT = '2026-12-22T14:02:11.000Z';
 const EVENTS = join(
   import.meta.dirname,
   '..',
@@ -152,7 +158,7 @@ describe('silenceOf', () => {
     {
       given: 'an empty listing',
       liveness: 'unknown',
-      expected: `${NAME} may be alive or dead: the session listing does not show it`,
+      expected: UNKNOWN,
     },
   ] as const)(
     'Given $given whose last turn end holds a live task, When its silence is read, Then the task is not named',
@@ -268,4 +274,169 @@ describe('silenceOf', () => {
     // Assert
     expect(result).toBe(`${NAME} waits on a background task: [31mDesign it 0m`);
   });
+
+  describe('a silence that was flagged', () => {
+    const recordAt = (at: string, payload: object = {}): void => {
+      vi.setSystemTime(at);
+      recordEvent(
+        home,
+        JSON.stringify({
+          session_id: FULL_ID,
+          hook_event_name: 'PreToolUse',
+          ...payload,
+        }),
+      );
+    };
+    // The time of a file is real: the clock of the test does not set it.
+    const transcriptGrownAt = (at: string): string => {
+      const transcript = join(root, 'transcript.jsonl');
+      writeFileSync(transcript, '');
+      utimesSync(transcript, new Date(at), new Date(at));
+      return transcript;
+    };
+    const flag = (since: string, fullId = FULL_ID): void =>
+      appendEvent(join(home, 'journal'), {
+        kind: 'silent',
+        path: SESSION.path,
+        fullId,
+        since,
+      });
+
+    beforeEach(() => {
+      vi.useFakeTimers({ toFake: ['Date'] });
+    });
+
+    afterEach(() => {
+      vi.useRealTimers();
+    });
+
+    it.each([
+      {
+        given: 'an event, and no transcript path',
+        since: FIRST_AT,
+        arrange: () => recordAt(FIRST_AT),
+      },
+      {
+        given: 'an event, and a transcript that is not there',
+        since: FIRST_AT,
+        arrange: () =>
+          recordAt(FIRST_AT, { transcript_path: join(root, 'none.jsonl') }),
+      },
+      {
+        given: 'an event that is later than its transcript',
+        since: LATER_AT,
+        arrange: () =>
+          recordAt(LATER_AT, { transcript_path: transcriptGrownAt(FIRST_AT) }),
+      },
+      {
+        given: 'a transcript that grew after the last event',
+        since: LATER_AT,
+        arrange: () =>
+          recordAt(FIRST_AT, { transcript_path: transcriptGrownAt(LATER_AT) }),
+      },
+      {
+        given: 'an event of a sub-agent',
+        since: LATER_AT,
+        arrange: () => {
+          recordAt(FIRST_AT);
+          recordAt(LATER_AT, { agent_id: 'a1' });
+        },
+      },
+      {
+        given: 'a turn end with a live task',
+        since: FIRST_AT,
+        arrange: () =>
+          recordAt(FIRST_AT, {
+            hook_event_name: 'Stop',
+            background_tasks: [{ description: 'Design' }],
+          }),
+      },
+    ])(
+      'Given a live session whose last sign is $given, When that silence is flagged, Then it gives no sign of work',
+      ({ since, arrange }) => {
+        // Arrange
+        const sut = silenceOf;
+        arrange();
+        flag(since);
+
+        // Act
+        const result = sut('alive', home, SESSION);
+
+        // Assert
+        expect(result).toBe(FLAGGED);
+      },
+    );
+
+    it.each([
+      {
+        given: 'a flag of another session',
+        arrange: () => {
+          recordAt(FIRST_AT);
+          flag(FIRST_AT, OTHER_ID);
+        },
+      },
+      {
+        given: 'a flag, then an event',
+        arrange: () => {
+          recordAt(FIRST_AT);
+          flag(FIRST_AT);
+          recordAt(LATER_AT);
+        },
+      },
+      {
+        given: 'a flag, then a transcript that grew',
+        arrange: () => {
+          recordAt(FIRST_AT, { transcript_path: transcriptGrownAt(FIRST_AT) });
+          flag(FIRST_AT);
+          transcriptGrownAt(LATER_AT);
+        },
+      },
+      {
+        given: 'an ask that was raised by the last event',
+        arrange: () => {
+          recordAt(FIRST_AT, { hook_event_name: 'PermissionRequest' });
+          appendEvent(join(home, 'journal'), {
+            kind: 'ask',
+            path: SESSION.path,
+            fullId: FULL_ID,
+            ask: 'permission',
+            since: FIRST_AT,
+          });
+        },
+      },
+      { given: 'a flag, and no recorded event', arrange: () => flag(FIRST_AT) },
+    ])(
+      'Given $given, When the silence of the live session is read, Then nothing is said',
+      ({ arrange }) => {
+        // Arrange
+        const sut = silenceOf;
+        arrange();
+
+        // Act
+        const result = sut('alive', home, SESSION);
+
+        // Assert
+        expect(result).toBeUndefined();
+      },
+    );
+
+    it.each([
+      { liveness: 'dead', expected: DEAD },
+      { liveness: 'unknown', expected: UNKNOWN },
+    ] as const)(
+      'Given a session that was flagged, When it is $liveness, Then it is "$expected"',
+      ({ liveness, expected }) => {
+        // Arrange
+        const sut = silenceOf;
+        recordAt(FIRST_AT);
+        flag(FIRST_AT);
+
+        // Act
+        const result = sut(liveness, home, SESSION);
+
+        // Assert
+        expect(result).toBe(expected);
+      },
+    );
+  });
 });
diff --git a/test/stall-delay.test.ts b/test/stall-delay.test.ts
index db78af6..d545f09 100644
--- a/test/stall-delay.test.ts
+++ b/test/stall-delay.test.ts
@@ -4,6 +4,7 @@ import {
   isStallDelayEntry,
   stallDelayEntryOf,
   stallDelayFrom,
+  stallDelayMsOf,
   stallDelayOf,
 } from '../src/stall-delay.ts';
 
@@ -101,6 +102,26 @@ describe('stallDelayOf', () => {
   );
 });
 
+describe('stallDelayMsOf', () => {
+  it.each([
+    { setting: {}, expected: 300_000 },
+    { setting: { stallDelay: 1 }, expected: 60_000 },
+    { setting: recorded(null), expected: 300_000 },
+  ])(
+    'Given the setting $setting, When its delay is asked in milliseconds, Then it is $expected',
+    ({ setting, expected }) => {
+      // Arrange
+      const sut = stallDelayMsOf;
+
+      // Act
+      const result = sut(setting);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
 describe('stallDelayEntryOf', () => {
   it.each([
     { setting: {}, expected: 'stall-delay=5' },
```

**2. GREEN** — `1-green`. The 67 tests pass.

<!-- diff 1-green -->
```diff
diff --git a/src/journal.ts b/src/journal.ts
index 57ee84f..7a0c5a9 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -119,6 +119,13 @@ export type Transition =
       readonly fullId: string;
       readonly since: string;
     }
+  | {
+      // A session at work gives no sign. `since` is its last sign: with the session, it names one silence.
+      readonly kind: 'silent';
+      readonly path: string;
+      readonly fullId: string;
+      readonly since: string;
+    }
   | { readonly kind: 'run'; readonly runId: string }
   | {
       readonly kind: 'status';
diff --git a/src/silence.ts b/src/silence.ts
index 7e4a344..503320a 100644
--- a/src/silence.ts
+++ b/src/silence.ts
@@ -1,4 +1,7 @@
+import { statSync } from 'node:fs';
 import { RESUME_LIMIT, resumesOf } from './crash.ts';
+import { journalPath } from './home.ts';
+import { readJournalSoFar } from './journal.ts';
 import { printable } from './printable.ts';
 import { type BackgroundTask, eventsOf, lastOfMainThread } from './recorder.ts';
 import type { Liveness } from './session-host.ts';
@@ -22,16 +25,43 @@ const taskInFlight = (
 ): BackgroundTask | undefined =>
   lastOfMainThread(eventsOf(home, fullId))?.payload.background_tasks?.[0];
 
+// Undefined when Claude Code has not written the file yet.
+const grownAt = (transcript: string | undefined): string | undefined =>
+  transcript === undefined
+    ? undefined
+    : statSync(transcript, { throwIfNoEntry: false })?.mtime.toISOString();
+
+// The two times have one form: the later one sorts last.
+const lastSign = (home: string, fullId: string): string | undefined => {
+  const last = eventsOf(home, fullId).at(-1);
+  return [last?.at, grownAt(last?.payload.transcript_path)]
+    .filter((at) => at !== undefined)
+    .toSorted()
+    .at(-1);
+};
+
+const isFlagged = (
+  home: string,
+  fullId: string,
+  since: string | undefined,
+): boolean =>
+  readJournalSoFar(journalPath(home)).some(
+    (line) =>
+      line.kind === 'silent' && line.fullId === fullId && line.since === since,
+  );
+
 // Undefined when no sign says more: the absence of a status alone decides nothing.
 export const silenceOf = (
   liveness: Liveness,
   home: string,
   session: Session,
 ): string | undefined => {
-  const { name, fullId } = session;
+  const { name, shortId, fullId } = session;
   if (liveness === 'dead') return deadLine(home, session);
   if (liveness === 'unknown')
     return `${name} may be alive or dead: the session listing does not show it`;
+  if (isFlagged(home, fullId, lastSign(home, fullId)))
+    return `${name} gives no sign of work: it is stuck or in a long call, claude attach ${shortId} opens it`;
   const task = taskInFlight(home, fullId);
   if (task === undefined) return undefined;
   return `${name} waits on a background task: ${printable(task.description)}`;
diff --git a/src/stall-delay.ts b/src/stall-delay.ts
index 4913e0d..76ff1cf 100644
--- a/src/stall-delay.ts
+++ b/src/stall-delay.ts
@@ -4,6 +4,7 @@ type Setting = Pick<Project, 'stallDelay'>;
 
 const PREFIX = 'stall-delay=';
 const DEFAULT_MINUTES = 5;
+const MINUTE_MS = 60_000;
 const MINUTES = /^[1-9]\d{0,3}$/;
 
 export const isStallDelayEntry = (entry: string): boolean =>
@@ -27,5 +28,8 @@ export const stallDelayOf = ({ stallDelay }: Setting): number =>
     ? stallDelay
     : DEFAULT_MINUTES;
 
+export const stallDelayMsOf = (setting: Setting): number =>
+  stallDelayOf(setting) * MINUTE_MS;
+
 export const stallDelayEntryOf = (setting: Setting): string =>
   `${PREFIX}${stallDelayOf(setting)}`;
diff --git a/src/stall.ts b/src/stall.ts
index 3e944a0..3092753 100644
--- a/src/stall.ts
+++ b/src/stall.ts
@@ -4,9 +4,8 @@ import type { Run } from './hand-off.ts';
 import { eventsOf } from './recorder.ts';
 import type { Project } from './registry.ts';
 import { type ListedSession, resumeSession } from './session-host.ts';
-import { stallDelayOf } from './stall-delay.ts';
+import { stallDelayMsOf } from './stall-delay.ts';
 
-const MINUTE_MS = 60_000;
 const STALL_MESSAGE =
   'Your run stopped at a boundary between two phases, and nothing continued it. Continue the same run to its end.';
 
@@ -18,7 +17,7 @@ export const stalledBoundary = (
   listed: ListedSession,
 ): Boundary | undefined =>
   endedTurn(eventsOf(home, run.fullId)).some((ended) =>
-    hasHeld(listed, ended, stallDelayOf(project) * MINUTE_MS),
+    hasHeld(listed, ended, stallDelayMsOf(project)),
   )
     ? awaitedBoundary(home, run)
     : undefined;
```

**3. GUARD** — test/stall.test.ts passes with no edit: a stalled boundary waits as long as before.

**4. REFACTOR** — none left: the move of `MINUTE_MS` is in the GREEN diff.

### Gate

```sh
npx tsc --noEmit && npx biome check src/journal.ts src/silence.ts src/stall-delay.ts src/stall.ts test/silence.test.ts test/stall-delay.test.ts && npx vitest run test/silence.test.ts test/stall-delay.test.ts test/stall.test.ts
```

Seen in the throwaway copy: exit 0, 3 files, 107 tests, 47 s.

### Commit

`feat: say that a session gives no sign of work once its silence is flagged`

## Part 2 — Flag the silence of a session at work

### Context

**What it gives.** At each look, `start` writes one `silent` line for a busy session whose last sign is as old as the stall delay, then prints
the line that Part 1 gives. `craftory status` shows it with no change in its code.

**Files to edit**, these five and no other:

- `src/silence.ts`: `recordSilence`, exported, above `silenceOf`.
- `src/start.ts`: `tellLook` (line 473), not exported, and the import of `silenceOf` (line 91).
- `test/silent-session.test.ts`, new: the evidence, through `start`.
- `test/status-view.test.ts`: a nested `describe('a silence that was flagged')` in `describe('a run that is open')`.
- `docs/PRD.md`: SUP-4 (line 524).

**Signatures.**

```ts
// new, the command beside the query silenceOf
export const recordSilence = (home: string, project: Project, { path, fullId }: Pick<Session, 'path' | 'fullId'>, { status }: ListedSession): void
// src/start.ts, both as they stand, and their signatures stay
const tellLook = (run: Ordered, open: Run, listed: ListedSession | undefined, told: Told): Told
const canAsk = (run: Ordered, open: Run, listed: ListedSession | undefined): listed is ListedSession
// src/silence.ts, from Part 1, not exported
const lastSign = (home: string, fullId: string): string | undefined
const isFlagged = (home: string, fullId: string, since: string | undefined): boolean
// src/stall-delay.ts, from Part 1
export const stallDelayMsOf = (setting: Setting): number
```

**What to know.**

- `canAsk` moves to the top of `tellLook` and is still called once. `claude agents` takes time, so `canAsk` reads the run again after it: no flag for a run that is over. It throws when a newer `start` came. docs/lessons/001-read-the-run-again-after-a-wait.md has the reason.
- Only the status `busy` counts. `idle`, `waiting` and no status flag nothing.
- At exactly the delay, the session is flagged: the comparison is `<` on the way out.
- The flag stops nothing, resumes nothing and holds nothing back.

**Helpers**, all there already:

| Name | From | What it does |
|---|---|---|
| `openScene(mode, state, backlog)` | test/scene.ts | a temp home, a project, a stub of claude. It fakes `Date` and `setTimeout`. A mode that the stub does not know, `alive` here, lists the session as `busy`; `working` gives no status and cannot serve |
| `nextPolls(n)`, `toEnd(started)` | test/scene.ts | n polls of 1 s; the text `ended`, or the message of the error |
| `scene.meanwhile(command, ...lines)` | test/scene.ts | writes these journal lines while claude answers this command |
| `writeTranscript(dir)`, `stateDirIn(args)`, `writeStatus(args, text)` | test/session.ts | the recorded transcript; the state directory of a launch; its status |
| `openRun`, `listed`, `record`, `append`, `BEFORE`, `NOW`, `ATTACH`, `NAME` | test/status-view.test.ts, `a run that is open` | the run of T-002, its listing, its events |

- In the mode `alive`, each session has the one id `92888960-5d0c-4b7e-9f43-0c7a3f1f5b11`, and not the `aaaaaaa1…` of `sessionIdOf`.
- `start` looks each 5 polls. `lookAfter(ms)` moves the clock so that the next look comes exactly that long after now.
- **The trap of Part 1 holds here**: `grow` writes the transcript, then sets its time to the fake clock with `utimesSync`.
- Each test reads how its start ended, `expect(await end()).toBe('ended')`: a start that crashed does nothing too. docs/lessons/010-assert-how-a-start-ended.md.
- The end of a run throws when no event named a transcript. So the test with no event records one after its assertion, before it writes the status.

### TDD steps

**1. RED** — `2-red`. Run test/silent-session.test.ts and test/status-view.test.ts: 9 of 109 fail, all in the first file. No code writes a `silent` line.

| Test | Why it fails |
|---|---|
| "Then it is flagged once" | the journal has no new line: `expected [] to deeply equal [ { kind: 'silent', … } ]` |
| "Then it is flagged at one minute and not before" | `[0, 0]`, not `[0, 1]` |
| "within the stall delay, Then it is flagged from that sign and not before", 3 rows | nothing before, as it must be, and nothing after: `[]` |
| "Then the second silence is flagged too" | `[]`, not two lines |
| "Then it is printed by the new start and not journaled again" | no `silent` line, not 1 |
| "Given a silence that began before craftory was started again" | `[]`, not the line with the first `since` |
| "Given a session at work whose transcript is not there" | `[]`, not the line with the time of the event |

The same diff holds the **GUARD** tests. They pass before and after:

| Test | Why it passes now |
|---|---|
| "When the stall delay is not over" | nothing is ever flagged. It holds the comparison with the delay |
| The 3 rows "Given a session whose listing reads" | the same. They hold the status `busy` |
| "Given a session at work with no recorded event" | the same. It holds the check of an undefined `since` |
| "When the run is cut" and "When a newer start comes while claude lists the session" | the same. The first one fails when `recordSilence` does not wait for `canAsk` |
| The 3 rows of test/status-view.test.ts | Part 1 reads the line, which the test writes itself |

<!-- diff 2-red -->
```diff
diff --git a/test/silent-session.test.ts b/test/silent-session.test.ts
new file mode 100644
index 0000000..fcd9de0
--- /dev/null
+++ b/test/silent-session.test.ts
@@ -0,0 +1,370 @@
+import { utimesSync } from 'node:fs';
+import { join } from 'node:path';
+import { afterEach, describe, expect, it, vi } from 'vitest';
+import type { JournalEvent, Transition } from '../src/journal.ts';
+import { recordEvent } from '../src/recorder.ts';
+import type { Project } from '../src/registry.ts';
+import { start } from '../src/start.ts';
+import { statusView } from '../src/status-view.ts';
+import { calls } from './claude.ts';
+import {
+  nextPolls,
+  openScene,
+  POLL_MS,
+  PULL_REQUEST,
+  promptOf,
+  type Scene,
+  toEnd,
+} from './scene.ts';
+import { stateDirIn, writeStatus, writeTranscript } from './session.ts';
+
+const ITEM = 'T-001';
+const BACKLOG = `- [ ] **${ITEM}** Item\n  - deps: none\n`;
+// The stub does not know this mode: it lists its session as busy.
+const BUSY = 'alive';
+// The stub gives this id to the session of each launch.
+const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
+const FLAGGED =
+  'toy-T-001-1 gives no sign of work: it is stuck or in a long call, claude attach 92888960 opens it';
+const TOOK_OVER = 'a newer craftory start took over toy';
+const MINUTE_MS = 60_000;
+const STALL_MS = 300_000;
+const LOOK_MS = 5000;
+
+describe('a session at work that gives no sign', () => {
+  let scene: Scene;
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const open = (mode = BUSY): void => {
+    scene = openScene(mode, 'MERGED', BACKLOG);
+  };
+  // The test moves the clock: `toEnd` would move it too.
+  const launched = async (
+    sut: typeof start,
+    settings: Partial<Project> = {},
+  ) => {
+    const project = { ...scene.run.project, ...settings };
+    const started = sut({ ...scene.run, project });
+    started.catch(() => undefined);
+    await nextPolls(0);
+    return { end: () => toEnd(started) };
+  };
+  const launch = (): readonly string[] =>
+    calls(scene.root)
+      .map(({ args }) => args)
+      .find((args) => args.at(-1) === promptOf(ITEM)) ?? [];
+  const now = (): string => new Date().toISOString();
+  const wait = (elapsedMs: number): void => {
+    vi.setSystemTime(Date.now() + elapsedMs);
+  };
+  // The next look comes this long after now.
+  const lookAfter = async (delayMs: number): Promise<void> => {
+    wait(delayMs - LOOK_MS);
+    await nextPolls(LOOK_MS / POLL_MS);
+  };
+  // The time of a file is real: the clock of the test does not set it.
+  const grow = (): string => {
+    const transcript = writeTranscript(stateDirIn(launch()));
+    utimesSync(transcript, new Date(), new Date());
+    return transcript;
+  };
+  const record = (transcript: string, payload: object = {}): void =>
+    recordEvent(
+      scene.home,
+      JSON.stringify({
+        session_id: FULL_ID,
+        transcript_path: transcript,
+        hook_event_name: 'PreToolUse',
+        tool_name: 'Bash',
+        ...payload,
+      }),
+    );
+  const transcriptFile = (): string =>
+    join(stateDirIn(launch()), 'transcript.jsonl');
+  const flags = (): readonly JournalEvent[] =>
+    scene.journal().filter(({ kind }) => kind === 'silent');
+  const flagOf = (since: string): object => ({
+    kind: 'silent',
+    path: scene.path,
+    fullId: FULL_ID,
+    since,
+    at: expect.any(String),
+  });
+  const toldFlags = () => scene.printed().filter((line) => line === FLAGGED);
+  const view = (): readonly string[] =>
+    statusView({
+      claude: scene.run.claude,
+      home: scene.home,
+      project: scene.run.project,
+    });
+  // What claude was asked, but for the listings.
+  const asked = () =>
+    calls(scene.root)
+      .filter(({ args }) => args[0] !== 'agents')
+      .map(({ args }) => args.at(-1));
+  const finish = (): void =>
+    writeStatus(launch(), `FINISHED ${PULL_REQUEST}\n`);
+
+  it('Given a session at work whose last event is a tool call, When the stall delay is over, Then it is flagged once', async () => {
+    // Arrange
+    const sut = start;
+    open();
+    const { end } = await launched(sut);
+    record(grow());
+    const since = now();
+    const { length } = scene.journal();
+    const printed = [...scene.printed()];
+
+    // Act
+    await lookAfter(STALL_MS);
+    const atDelay = scene.journal().slice(length);
+    await lookAfter(LOOK_MS);
+    await lookAfter(STALL_MS);
+
+    // Assert
+    expect(atDelay).toEqual([flagOf(since)]);
+    expect(scene.journal().slice(length)).toEqual(atDelay);
+    expect(scene.printed()).toEqual([...printed, FLAGGED]);
+    expect(view()).toContain(`  silence: ${FLAGGED}`);
+    expect(asked()).toEqual([promptOf(ITEM)]);
+    finish();
+    expect(await end()).toBe('ended');
+  });
+
+  it('Given a session at work whose last event is a tool call, When the stall delay is not over, Then nothing is journaled, printed or asked of claude', async () => {
+    // Arrange
+    const sut = start;
+    open();
+    const { end } = await launched(sut);
+    record(grow());
+    const [journaled, printed] = [scene.journal(), [...scene.printed()]];
+
+    // Act
+    await lookAfter(STALL_MS - 1);
+
+    // Assert
+    expect(scene.journal()).toEqual(journaled);
+    expect(scene.printed()).toEqual(printed);
+    expect(asked()).toEqual([promptOf(ITEM)]);
+    finish();
+    expect(await end()).toBe('ended');
+  });
+
+  it('Given a project whose stall delay is one minute, When a session at work gives no sign, Then it is flagged at one minute and not before', async () => {
+    // Arrange
+    const sut = start;
+    open();
+    const { end } = await launched(sut, { stallDelay: 1 });
+    record(grow());
+
+    // Act
+    await lookAfter(MINUTE_MS - 1);
+    const before = flags().length;
+    await lookAfter(LOOK_MS);
+
+    // Assert
+    expect([before, flags().length]).toEqual([0, 1]);
+    finish();
+    expect(await end()).toBe('ended');
+  });
+
+  it.each([
+    {
+      given: 'an event comes, and its transcript does not grow',
+      sign: () => record(transcriptFile()),
+    },
+    {
+      given: 'an event of a sub-agent comes',
+      sign: () => record(transcriptFile(), { agent_id: 'a1' }),
+    },
+    { given: 'the transcript grows, and no event comes', sign: () => grow() },
+  ])(
+    'Given a session at work, When $given within the stall delay, Then it is flagged from that sign and not before',
+    async ({ sign }) => {
+      // Arrange
+      const sut = start;
+      open();
+      const { end } = await launched(sut);
+      record(grow());
+      wait(MINUTE_MS);
+      sign();
+      const since = now();
+
+      // Act
+      await lookAfter(STALL_MS - 1);
+      const before = flags();
+      await lookAfter(LOOK_MS);
+
+      // Assert
+      expect(before).toEqual([]);
+      expect(flags()).toEqual([flagOf(since)]);
+      finish();
+      expect(await end()).toBe('ended');
+    },
+  );
+
+  it('Given a session that was flagged, When it goes on and then gives no sign again, Then the second silence is flagged too', async () => {
+    // Arrange
+    const sut = start;
+    open();
+    const { end } = await launched(sut);
+    record(grow());
+    const first = now();
+    await lookAfter(STALL_MS);
+    record(grow());
+    const second = now();
+
+    // Act
+    await lookAfter(LOOK_MS);
+    const between = view();
+    await lookAfter(STALL_MS);
+
+    // Assert
+    expect(between).not.toContain(`  silence: ${FLAGGED}`);
+    expect(flags()).toEqual([flagOf(first), flagOf(second)]);
+    expect(toldFlags()).toHaveLength(2);
+    finish();
+    expect(await end()).toBe('ended');
+  });
+
+  it('Given a session that was flagged, When craftory is started again during the same silence, Then it is printed by the new start and not journaled again', async () => {
+    // Arrange
+    const sut = start;
+    open();
+    const first = await launched(sut);
+    record(grow());
+    await lookAfter(STALL_MS);
+
+    // Act
+    const { end } = await launched(sut);
+    await lookAfter(LOOK_MS);
+    await lookAfter(LOOK_MS);
+
+    // Assert
+    expect(flags()).toHaveLength(1);
+    expect(toldFlags()).toHaveLength(2);
+    expect(await first.end()).toBe(TOOK_OVER);
+    finish();
+    expect(await end()).toBe('ended');
+  });
+
+  it('Given a silence that began before craftory was started again, When the stall delay is over, Then it is flagged from the same sign', async () => {
+    // Arrange
+    const sut = start;
+    open();
+    await launched(sut);
+    record(grow());
+    const since = now();
+    wait(STALL_MS - LOOK_MS - 1);
+
+    // Act
+    const { end } = await launched(sut);
+    await lookAfter(LOOK_MS);
+    const before = flags().length;
+    await lookAfter(LOOK_MS);
+
+    // Assert
+    expect(before).toBe(0);
+    expect(flags()).toEqual([flagOf(since)]);
+    finish();
+    expect(await end()).toBe('ended');
+  });
+
+  it('Given a session at work whose transcript is not there, When the stall delay is over, Then it is flagged from its last event', async () => {
+    // Arrange
+    const sut = start;
+    open();
+    const { end } = await launched(sut);
+    record(join(scene.root, 'none.jsonl'));
+    const since = now();
+
+    // Act
+    await lookAfter(STALL_MS);
+
+    // Assert
+    expect(flags()).toEqual([flagOf(since)]);
+    finish();
+    expect(await end()).toBe('ended');
+  });
+
+  it.each(['idle', 'restarted', 'waiting: sandbox request'])(
+    'Given a session whose listing reads "%s", When it gives no sign for the stall delay, Then it is not flagged',
+    async (mode) => {
+      // Arrange
+      const sut = start;
+      open(mode);
+      const { end } = await launched(sut);
+      record(grow());
+
+      // Act
+      await lookAfter(STALL_MS);
+
+      // Assert
+      expect(flags()).toEqual([]);
+      expect(toldFlags()).toEqual([]);
+      finish();
+      expect(await end()).toBe('ended');
+    },
+  );
+
+  it('Given a session at work with no recorded event, When the stall delay is over, Then it is not flagged', async () => {
+    // Arrange
+    const sut = start;
+    open();
+    const { end } = await launched(sut);
+
+    // Act
+    await lookAfter(STALL_MS);
+
+    // Assert
+    expect(flags()).toEqual([]);
+    // The end of a run reads the transcript that an event names.
+    record(grow());
+    finish();
+    expect(await end()).toBe('ended');
+  });
+
+  it.each([
+    {
+      given: 'the run is cut',
+      line: (path: string): Transition => ({
+        kind: 'blocked',
+        path,
+        item: ITEM,
+        reason: 'cut',
+      }),
+      expected: 'T-001 is blocked: cut',
+    },
+    {
+      given: 'a newer start comes',
+      line: (path: string): Transition => ({
+        kind: 'start',
+        path,
+        origin: 'cli',
+      }),
+      expected: TOOK_OVER,
+    },
+  ])(
+    'Given a silence as long as the stall delay, When $given while claude lists the session, Then it is not flagged',
+    async ({ line, expected }) => {
+      // Arrange
+      const sut = start;
+      open();
+      const { end } = await launched(sut);
+      record(grow());
+      scene.meanwhile('agents', line(scene.path));
+
+      // Act
+      await lookAfter(STALL_MS);
+      const ended = await end();
+
+      // Assert
+      expect(flags()).toEqual([]);
+      expect(toldFlags()).toEqual([]);
+      expect(ended).toBe(expected);
+    },
+  );
+});
diff --git a/test/status-view.test.ts b/test/status-view.test.ts
index 07bc286..4b04a11 100644
--- a/test/status-view.test.ts
+++ b/test/status-view.test.ts
@@ -1,4 +1,4 @@
-import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
+import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { afterEach, describe, expect, it, vi } from 'vitest';
 import type { AskKind } from '../src/asks.ts';
@@ -1252,6 +1252,63 @@ describe('statusView', () => {
       );
     });
 
+    describe('a silence that was flagged', () => {
+      const NOW_AT = new Date(NOW).toISOString();
+      const FLAG = `  silence: ${NAME} gives no sign of work: it is stuck or in a long call, ${ATTACH}`;
+      // The time of a file is real: the clock of the test does not set it.
+      const grownAt = (at: string): string => {
+        const transcript = writeTranscript(scene.root);
+        utimesSync(transcript, new Date(at), new Date(at));
+        return transcript;
+      };
+      const recordAt = (at: string): void => {
+        vi.setSystemTime(at);
+        record({
+          transcript_path: grownAt(BEFORE),
+          hook_event_name: 'PreToolUse',
+        });
+        vi.setSystemTime(NOW);
+      };
+
+      it.each([
+        { given: 'no sign since', sign: () => {}, lines: [FLAG] },
+        { given: 'an event since', sign: () => recordAt(NOW_AT), lines: [] },
+        {
+          given: 'a transcript that grew since',
+          sign: () => {
+            grownAt(NOW_AT);
+          },
+          lines: [],
+        },
+      ])(
+        'Given a session at work that was flagged and $given, When the view is read, Then its silence is $lines and the journal does not change',
+        ({ sign, lines }) => {
+          // Arrange
+          const sut = view;
+          openRun();
+          listed({ ...WAITING, status: 'busy' });
+          recordAt(BEFORE);
+          append({
+            kind: 'silent',
+            path: scene.path,
+            fullId: FULL_ID,
+            since: BEFORE,
+          });
+          sign();
+          const journaled = scene.journal();
+
+          // Act
+          const result = sut();
+
+          // Assert
+          expect(result.filter((line) => line.startsWith('  silence'))).toEqual(
+            lines,
+          );
+          expect(scene.journal()).toEqual(journaled);
+        },
+      );
+    });
+
     it('Given a listing that prints nothing, When the view is read, Then the session is unknown', () => {
       // Arrange
       const sut = view;
```

**2. GREEN** — `2-green`. The 109 tests pass. The diff holds SUP-4 of docs/PRD.md, true from here on.

<!-- diff 2-green -->
```diff
diff --git a/docs/PRD.md b/docs/PRD.md
index 27e8522..440d42c 100644
--- a/docs/PRD.md
+++ b/docs/PRD.md
@@ -522,7 +522,10 @@ has data (CUT-8).
   it, `always` with none set. A change holds from the next `craftory start` and asks for no
   yes. A closed lid and a low battery still put the machine to sleep.
 - **SUP-4** A session that reads as working, with no recorded event and no transcript growth
-  for the stall delay, is flagged and told to the owner once. craftory does not kill it.
+  for the stall delay, is flagged and told to the owner once for each silence. A long tool
+  call gives no sign either and reads the same: the line says that it can be one.
+  `craftory status` shows the flag until the next sign of the session. craftory does not
+  kill it.
 - **SUP-5** A session that dies more often than the resume limit makes its item `blocked`.
 - **SUP-6** While the VCS host cannot be reached craftory starts no session and fails no
   item. It goes on when the host answers again.
diff --git a/src/silence.ts b/src/silence.ts
index 503320a..2213392 100644
--- a/src/silence.ts
+++ b/src/silence.ts
@@ -1,10 +1,12 @@
 import { statSync } from 'node:fs';
 import { RESUME_LIMIT, resumesOf } from './crash.ts';
 import { journalPath } from './home.ts';
-import { readJournalSoFar } from './journal.ts';
+import { appendEvent, readJournalSoFar } from './journal.ts';
 import { printable } from './printable.ts';
 import { type BackgroundTask, eventsOf, lastOfMainThread } from './recorder.ts';
-import type { Liveness } from './session-host.ts';
+import type { Project } from './registry.ts';
+import type { ListedSession, Liveness } from './session-host.ts';
+import { stallDelayMsOf } from './stall-delay.ts';
 
 type Session = {
   readonly name: string;
@@ -13,6 +15,8 @@ type Session = {
   readonly fullId: string;
 };
 
+const WORKING = 'busy';
+
 const deadLine = (home: string, session: Session): string => {
   const line = `${session.name} is dead, with no status`;
   if (resumesOf(home, session) < RESUME_LIMIT) return line;
@@ -50,6 +54,19 @@ const isFlagged = (
       line.kind === 'silent' && line.fullId === fullId && line.since === since,
   );
 
+export const recordSilence = (
+  home: string,
+  project: Project,
+  { path, fullId }: Pick<Session, 'path' | 'fullId'>,
+  { status }: ListedSession,
+): void => {
+  const since = lastSign(home, fullId);
+  if (status !== WORKING || since === undefined) return;
+  if (Date.now() - Date.parse(since) < stallDelayMsOf(project)) return;
+  if (isFlagged(home, fullId, since)) return;
+  appendEvent(journalPath(home), { kind: 'silent', path, fullId, since });
+};
+
 // Undefined when no sign says more: the absence of a status alone decides nothing.
 export const silenceOf = (
   liveness: Liveness,
diff --git a/src/start.ts b/src/start.ts
index 359e028..22b2035 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -88,7 +88,7 @@ import {
   pidOf,
   stopSession,
 } from './session-host.ts';
-import { silenceOf } from './silence.ts';
+import { recordSilence, silenceOf } from './silence.ts';
 import { resumeStalled, stalledBoundary } from './stall.ts';
 import {
   type Election,
@@ -476,9 +476,11 @@ const tellLook = (
   listed: ListedSession | undefined,
   told: Told,
 ): Told => {
+  const isOpen = canAsk(run, open, listed);
+  if (isOpen) recordSilence(run.home, run.project, open, listed);
   const silence = silenceOf(livenessOf(listed), run.home, open);
   if (silence !== undefined && silence !== told.silence) console.log(silence);
-  if (!canAsk(run, open, listed)) return { ...told, silence };
+  if (!isOpen) return { ...told, silence };
   recordAsks(run.home, open, listed);
   const asks = pendingAsks(run.home, open.fullId).filter(
     ({ since }) => !told.asks.includes(since),
```

**3. GUARD** — test/silence.test.ts, test/stall.test.ts and test/asks.test.ts pass with no edit: the other rows, the stalled boundaries and the
asks go through the same look.

**4. REFACTOR** — none.

**Set by hand in the throwaway copy**, one at a time, against the three test files silent-session, silence and stall-delay:

| Mutant | Tests that fail |
|---|---|
| `if (isOpen)`: always; never | 1 ("When the run is cut"); 9 |
| `status !== WORKING`: `&&` for `\|\|`; taken out; `busy` emptied | 4; 3; 9 |
| `since === undefined` taken out | 1 ("with no recorded event") |
| `<` by `<=`; the line of the delay taken out | 4; 7 |
| The line of `isFlagged` in `recordSilence` taken out | 2 |
| `.toSorted()`; `.filter(…)` taken out | 3; 5 |
| The time of the event taken out; that of the file taken out | 8; 3 |
| `throwIfNoEntry` by true; no option; each `?.` taken out; the check of the path | 10; 10; 10, 3, 3; 12 |
| `isFlagged` with no kind; no `fullId`; no `since` | 1; 1; 4 |
| The flag not read in `silenceOf` | 9 |
| `* MINUTE_MS` by `/ MINUTE_MS` | 10 |

### Gate

```sh
npx tsc --noEmit && npx biome check src/silence.ts src/start.ts test/silent-session.test.ts test/status-view.test.ts && npx vitest run test/silent-session.test.ts test/status-view.test.ts test/silence.test.ts test/stall.test.ts test/asks.test.ts
```

Seen in the throwaway copy: exit 0, 5 files, 241 tests, 48 s. Biome does not read docs/PRD.md.

### Commit

`feat: flag a session at work that gives no sign for the stall delay`
