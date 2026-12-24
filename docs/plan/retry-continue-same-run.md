# Plan — retry-continue-same-run

> Source: design doc `docs/design/retry-continue-same-run.md` · Rulings `R-158 to R-166`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR. Each ends on a green gate.

```
Part 1  a retry line opens a run again, and names its attempt     R1, R3    R-158, R-165
Part 2  a resume has a cause, and a retry starts the count again  R1        R-160
Part 3  start carries out a retry that the journal holds          R1 to R3  R-158
Part 4  craftory retry writes it, start refuses an open run       R1 to R5  R-159, R-161 to R-164, R-166
```

The parts share src/start.ts, src/hand-off.ts and src/journal.ts. They stay apart because each one touches six files, the
most a part may hold.

The steps, and the file that does each one, at the end of Part 4:

```
craftory retry T-001 "words"
  src/cli.ts ─► src/retry.ts orderRetry ─► journal: retry
             ─► src/start.ts start ─► adopt ─► carryOutRetry
                  removeStatus ─► pidOf ─► stopSession 'retry' ─► exited ─► silentRun ─► resumeRetried
                ─► the wait and the end of any adopted run
```

Everything was built in this order in a throwaway copy. Each RED reason was seen there.

| After | `npm test` | Tests | Files |
|---|---|---|---|
| today | passes | 480 | 27 |
| Part 1 | passes | 484 | 27 |
| Part 2 | passes | 486 | 27 |
| Part 3 | passes | 508 | 28 |
| Part 4 | passes | 520 | 28 |

You write the tests, so your count can differ. The coverage was 100 % after each part.

What differs from the design:

- The field `cause` of a `resume` line is optional in the type (`cause?`). Old lines have none, so the type says what
  the journal holds. The argument of `resumeSession` stays required: no new line can lack it. It also keeps
  test/silence.test.ts out of Part 2, which is at the limit of six files.
- The tests of the refusals and of the command go through `craftory` in test/cli.test.ts, not in test/retry.test.ts,
  which holds what `start` does with a retry line. Same evidence.
- A halted item that nobody accepted: `start T-001` already launches nothing. It tells that the project is halted
  and exits 0, as today. The new refusal is reached only once the item is accepted again.
- The two crash resumes after a retry are tested in test/crash.test.ts, on the count, not through a whole run.
- The kill before the `retry` line has no test: nothing is written then.

Rules, for each part:

- Red test first. Write the tests of the cycle, see each stated failure, then write the GREEN. A `GUARD` passes already.
- The code of src below was seen green with these tests. Each `diff` block is the output of git: put it in a file
  **outside the working tree**, then `git apply <file>` from the root, or type it. The tests are yours to write.
- Vitest does not check types. The gate runs the type check at the end of the part.
- **Read the run again** after each call to `claude` or `gh` and each `delay()`, before a journal line, a stop or a
  launch (docs/lessons/001-read-the-run-again-after-a-wait.md). From Part 1 on, the state directory alone does not
  name an attempt: compare the time of the retry line too, through `stillUnsettled`.
- `refuseReplaced` runs before each launch and each resume.
- The tests of a wait use fake timers. In src, a wait goes through `delay()` of src/delay.ts, or `exited()` that uses it.
- A kill is simulated by the mock of src/journal.ts (test/hand-off.test.ts) or by `vi.clearAllTimers()`
  (test/restart.test.ts), never by a signal.
- A test signals only a process that it started with `startProcess` of test/process.ts. test/signal-guard.ts stays in
  `setupFiles` of vitest.config.ts. Never run the real `claude` or `gh`, nor craftory.ts by hand.
- Old journal lines lack the new fields. Read them as such: no crash, no migration.
- Each read of the journal filters on the path of the project: all projects share one journal.
- Text that a session wrote goes through `printable()` before it is printed or thrown.
- The words of the owner go to `claude` as one argument of argv, with the fixed text. Never through a shell.
- **Never print the output of `ps` with the environment (`axeww`), and never write it to a file.** It holds the
  tokens of the user.
- src/processes.ts does not change. **Never run mutation testing**: a later phase does it.
- At most 20 lines for a function, 2 for a nesting, no boolean parameter. A comment only says why.
- Titles are Given/When/Then, the body is AAA, the subject is `sut`.
- No backlog, ruling, phase or probe number as a reference in code, comments, test titles or the commit. Ids as
  fixture data (`T-001`) are fine. No suppression comment, no `any`.
- A hook refuses `git diff` and `git show` without a literal `--no-ext-diff`, even as text inside a shell command. It
  also refuses a shell command with quoted text that holds brackets or backticks: write such text with the Write tool.
- A probe that writes state runs in a `mktemp` directory.
- Stage the files of the part by name. The commit is one line: no body, no trailer, no trace of an AI.
- Do not edit BACKLOG.md or the docs.

Public surface: the package is private and has no barrel, no API report and no README. The only surface is the command
line: the usage text of src/cli.ts and its check in test/cli.test.ts, both in Part 4. Every new export is internal.

Not a failure of the part: `npm test` prints `Error: no project is registered at …`, `Workspace not trusted.`
and `cat: … pull-requests: No such file or directory`. Present tests do that. It takes one to two minutes.

Helpers in test/, read-only unless a part names them:

- claude.ts: `stubClaude(root, mode, fullId, pid?): string` is the path of a stub. A second call on the same
  root changes the mode and keeps the record. `calls(root)` gives each call with `args`, `cwd` and `env`.
- claude-stub.ts, mode `faithful`: the launch number n is the session `aaaaaaa<n>`, it writes `FINISHED` at once, and
  it is dead once stopped. `working`: the same, but the first session has no status until the test writes it. `ok`: a
  session that lives and writes nothing.
- process.ts: `startProcess(env?)` gives `child` and `pid`, `endProcess(started)` ends it and waits for the exit.
- session.ts: `endTurn(launchArgs, fullId)`, `writeStatus(launchArgs, content)`. gh.ts: `stubGh(root, ...pullRequests)`.
- git.ts: `createAuthor`, `publish`, `remoteIn`, `git`.

## Part 1 — A retry line opens a run again, and names its attempt

### Context

- `src/journal.ts`: the `retry` event and the stop cause `'retry'`. Nothing in src writes them yet.
- `src/hand-off.ts`: `HandOff` gets `retry`. `lastHandOff` reads the last `launch` **or** `retry` line. `stillUnsettled`
  moves here from src/start.ts, is exported, and compares the attempt.
- `src/leftovers.ts`: `endLeftovers` takes the `Run`, reads it again after the exit, and writes `settled` itself.
- `src/pause.ts`: `cutRun` no longer calls `settle`.
- `src/start.ts`: loses its `stillUnsettled`. `settleRun` no longer calls `settle`.
- `test/hand-off.test.ts`: one new `describe` at the end of `describe('a hand-off')`.

Signatures after this part:

```ts
{ kind: 'retry'; path: string; stateDir: string; origin: Origin; message?: string }   // Transition
export type StopCause = 'status' | 'pause' | 'copy' | 'retry';
export const stillUnsettled = (home: string, run: Run): Run | undefined;
export const endLeftovers = async (home: string, run: Run, sessionPid: number | undefined): Promise<void>;
```

Two attempts of a run share one state directory. The fault this part prevents:

```
 slower process    stop ─ waits for the exit ────────────────────┬─ SIGKILL the resumed session, writes `settled`
 another one               settled ─ retry ─ the session resumes ┘
```

What must hold:

- `since` starts after the last `retry` line of the launch, else after the launch. So `openRun`, `unsettledRun`,
  `isSettled` and `hasOutcome` need no change: the `status`, `blocked` and `settled` lines of attempt 1 are out of it.
- The session is found by the **name** on the launch, not in `since`: its line comes before the retry.
- A `retry` line names its launch by the state directory. It can be the launch of an older run than the last one.
- With no retry in the journal the comparison is the present one: `retry` is undefined on both sides.
- From the check in `endLeftovers` to its `settled` line there is no wait.
- `settle` stays exported: `findLaunched` uses it for a launch that never started, and `endLeftovers` for the rest.
- src/leftovers.ts imports src/hand-off.ts, which imports nothing of it: no cycle.

Fixtures in test/hand-off.test.ts to use: `append`, `journal`, `kinds`, `launchIn(stateDir, item?, name?)`,
`sessionOf(name, shortId)`, `toEnd`, and the constants `STATUS`, `REFUSED`, `NAME`, `FULL_ID`, `LATE_MS`. The test
`Given craftory killed while the session exits` shows a stub that lists a live pid.

### TDD steps

Red run: `npx vitest run test/hand-off.test.ts -t "opened again"`. All in a new
`describe('a run opened again by a retry')`.

| Entry | Test | Why it fails today |
|---|---|---|
| RED | `Given a retry of the run that was $place, When start is asked, Then it waits on that run and journals its new end once`, for the last run and for one with a settled T-002 after it | the `retry` line is ignored, so the run is settled: `start` writes a `state` line and ends, it does not wait |
| RED | `Given a $ender that waits for the exit of a session, When another process settles the run and it is retried, Then the first one ends no process and does not settle the retry`, for `start` and for `pause --now` | after the exit, `leftover` and `settled` lines come after the `retry` line |

First test, by hand in the journal: launch, session, `status`, `blocked`, `stop`, `settled`, then `retry`, then
`resume`. **Keep the `resume` line**: from Part 3 on, a retry without one is carried out. The state directory exists and
holds no `status`. After `LATE_MS` only `start` was added. Then write `FINISHED <url>` in it, wait one poll, and the
next lines are `status`, `done`, `stop`, `settled`, with `done` on T-001.

Second test: the live process is one of `startProcess()`, listed by the stub under the full id. Sequence:

1. Append launch and session. For `start`, append a `blocked` line and call `start(run)`. For `pause --now`, call
   `cutRun(run.claude, home, run.project)`: its run must be open.
2. One poll later, append `settled`, then `retry`.
3. Start a second process with `CRAFT_DRIVER_STATE` set to the state directory: it stands for the resumed session.
4. End the first process and wait for its exit. The slower one resolves (`ended`).
5. After the `retry` line there is no `leftover` and no `settled`. Do not check `signalCode`: it is set late.

GREEN:

```diff
diff --git a/src/hand-off.ts b/src/hand-off.ts
index 80f5ea6..c1d5911 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -8,6 +8,7 @@ type Of<Kind> = Extract<JournalEvent, { readonly kind: Kind }>;
 
 export type HandOff = Omit<Of<'launch'>, 'kind' | 'at'> & {
   readonly session: Of<'session'> | undefined;
+  readonly retry: Of<'retry'> | undefined;
   readonly since: readonly JournalEvent[];
 };
 
@@ -19,7 +20,22 @@ export type Run = HandOff & {
 const LOOKS = 10;
 const LOOK_INTERVAL_MS = 1000;
 
-// The last launch of the project, with the lines of the project after it.
+// A retry opens its launch again: the lines of the attempts before it are out of `since`.
+const handOffOf = (
+  events: readonly JournalEvent[],
+  launch: Of<'launch'>,
+): HandOff => {
+  const retry = events
+    .filter((event) => event.kind === 'retry')
+    .findLast(({ stateDir }) => stateDir === launch.stateDir);
+  const session = events
+    .filter((event) => event.kind === 'session')
+    .findLast(({ name }) => name === launch.name);
+  const since = events.slice(events.indexOf(retry ?? launch) + 1);
+  return { ...launch, session, retry, since };
+};
+
+// The launch or the retry that comes last in the project, with the lines after it.
 export const lastHandOff = (
   home: string,
   path: string,
@@ -27,11 +43,13 @@ export const lastHandOff = (
   const events = readJournalSoFar(journalPath(home)).filter(
     (event) => 'path' in event && event.path === path,
   );
-  const launch = events.findLast((event) => event.kind === 'launch');
-  if (launch === undefined) return undefined;
-  const since = events.slice(events.indexOf(launch) + 1);
-  const session = since.findLast((event) => event.kind === 'session');
-  return { ...launch, session, since };
+  const last = events.findLast(
+    (event) => event.kind === 'launch' || event.kind === 'retry',
+  );
+  const launch = events
+    .filter((event) => event.kind === 'launch')
+    .findLast(({ stateDir }) => stateDir === last?.stateDir);
+  return launch && handOffOf(events, launch);
 };
 
 const isSettled = ({ since, stateDir }: HandOff): boolean =>
@@ -54,6 +72,16 @@ export const unsettledRun = (home: string, path: string): Run | undefined => {
   return { ...last, shortId, fullId };
 };
 
+// Since it was read, the run may be settled, then followed by a launch or opened again by a retry.
+export const stillUnsettled = (
+  home: string,
+  { path, stateDir, retry }: Run,
+): Run | undefined => {
+  const last = unsettledRun(home, path);
+  const isSame = last?.stateDir === stateDir && last.retry?.at === retry?.at;
+  return isSame ? last : undefined;
+};
+
 export const openRun = (home: string, path: string): Run | undefined => {
   const run = unsettledRun(home, path);
   const closed = run?.since.some(
diff --git a/src/journal.ts b/src/journal.ts
index cd72a27..b604d00 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -4,7 +4,7 @@ import type { Status } from './status.ts';
 
 export type Origin = 'cli';
 
-export type StopCause = 'status' | 'pause' | 'copy';
+export type StopCause = 'status' | 'pause' | 'copy' | 'retry';
 
 export type Transition =
   | {
@@ -46,6 +46,13 @@ export type Transition =
       readonly path: string;
       readonly fullId: string;
     }
+  | {
+      readonly kind: 'retry';
+      readonly path: string;
+      readonly stateDir: string;
+      readonly origin: Origin;
+      readonly message?: string;
+    }
   | { readonly kind: 'run'; readonly runId: string }
   | {
       readonly kind: 'status';
diff --git a/src/leftovers.ts b/src/leftovers.ts
index e517a1c..9c9f3fb 100644
--- a/src/leftovers.ts
+++ b/src/leftovers.ts
@@ -1,18 +1,20 @@
+import { type Run, settle, stillUnsettled } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent } from './journal.ts';
 import { endProcess, exited, processesOf } from './processes.ts';
 
-type EndedRun = { readonly path: string; readonly stateDir: string };
-
 // While the session exits, its own last hooks still run: they are not leftovers.
 export const endLeftovers = async (
   home: string,
-  { path, stateDir }: EndedRun,
+  run: Run,
   sessionPid: number | undefined,
 ): Promise<void> => {
   await exited(sessionPid);
+  if (stillUnsettled(home, run) === undefined) return;
+  const { path, stateDir } = run;
   for (const { pid, command } of processesOf(stateDir)) {
     endProcess(pid);
     appendEvent(journalPath(home), { kind: 'leftover', path, pid, command });
   }
+  settle(home, run);
 };
diff --git a/src/pause.ts b/src/pause.ts
index 0e7e429..8139e1a 100644
--- a/src/pause.ts
+++ b/src/pause.ts
@@ -1,4 +1,4 @@
-import { openRun, settle } from './hand-off.ts';
+import { openRun } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent } from './journal.ts';
 import { endLeftovers } from './leftovers.ts';
@@ -21,5 +21,4 @@ export const cutRun = async (
   const { item } = run;
   appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
   await endLeftovers(home, run, pid);
-  settle(home, run);
 };
diff --git a/src/start.ts b/src/start.ts
index ca01073..92fa635 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -10,7 +10,7 @@ import {
   openRun,
   promptAfter,
   type Run,
-  settle,
+  stillUnsettled,
   unsettledHandOff,
   unsettledRun,
 } from './hand-off.ts';
@@ -99,15 +99,6 @@ const hasOutcome = ({ item, since }: Run): boolean =>
       OUTCOMES.includes(event.kind) && 'item' in event && event.item === item,
   );
 
-// Another start may have settled the run and launched the next one since it was read.
-const stillUnsettled = (
-  home: string,
-  { path, stateDir }: Run,
-): Run | undefined => {
-  const last = unsettledRun(home, path);
-  return last?.stateDir === stateDir ? last : undefined;
-};
-
 const journalEnd = ({ gh, home }: Start, run: Run): void => {
   if (hasOutcome(run)) return;
   const { path } = run;
@@ -130,7 +121,6 @@ const settleRun = async (
   const pid = pidOf(claude, run.fullId);
   stopSession(claude, home, run, hasStatus ? 'status' : 'pause');
   await endLeftovers(home, run, pid);
-  settle(home, run);
   if (hasStatus) recordRunId(home, run.fullId);
 };
 
```

REFACTOR: none. Checked: with `last.retry?.at === retry?.at` left out, both rows of the second test are red.

### Gate

`npx vitest run test/hand-off.test.ts test/restart.test.ts test/pause.test.ts test/start.test.ts && npm run typecheck && npm run lint`

Then the phase gate, `npm test`.

### Commit

`feat: read a run as open again after a retry line`

## Part 2 — A resume has a cause, and a retry starts the count again

### Context

- `src/journal.ts`: `ResumeCause`, and the optional `cause` of a `resume` line.
- `src/session-host.ts`: `resumeSession` takes the cause and the text. The crash text leaves this file.
- `src/crash.ts`: holds the crash text. `resumesOf` counts after the last resume of a retry.
- `test/session-host.test.ts`: `describe('resumeSession')`, three calls to give the new argument. Its constant
  `MESSAGE` goes: test/crash.test.ts takes it.
- `test/crash.test.ts`: the count, the cause and the exact text.
- `test/start.test.ts`: one line, `cause: 'crash'`, in the `resume` line that the test `Given a dead session, When the
  grace period is over` expects.

Signatures after this part:

```ts
export type ResumeCause = 'crash' | 'retry';
type Resume = { readonly cause: ResumeCause; readonly message: string };                      // src/session-host.ts
export const resumeSession = (claude: string, home: string, session: DeadSession, resume: Resume): void;
```

`resumesOf` and `resumeCrashed` keep their signatures.

What must hold:

- The crash text does not change by one byte. It moves.
- The `resume` line is still written before `claude` is called.
- An old `resume` line has no `cause` and counts as a crash.
- The count filters on the path and the full id first: the retry of another session starts nothing again.
- The resume of the retry itself is not counted.
- src/silence.ts reads `resumesOf` too: after a retry, a dead session is told without the limit again. No change there.

### TDD steps

Red run: `npx vitest run test/crash.test.ts test/session-host.test.ts test/start.test.ts`.

| Entry | Test | Why |
|---|---|---|
| RED | session-host: `Given a dead session, When it is resumed, Then claude resumes its full id in the checkout with the message and no option, and the resume is journaled with its cause`, called with `{ cause: 'retry', message: 'The key is rotated.' }` | `claude` gets the crash text, the argument is ignored |
| RED | crash: `Given a session that crashes three times, …`, now with the whole `resume` lines and the text given to `claude` | the lines have no `cause` |
| RED | crash: `Given two crashes, a retry, then a crash, When the resumes are counted, Then only the one after the retry of that session counts`, with a last retry of another session | 4, not 1 |
| RED | start: `Given a dead session, When the grace period is over, …` | the line has no `cause` |
| GUARD | crash: `Given resumes written without a cause, When they are counted, Then they count as crashes` | every line counts today |

GREEN:

```diff
diff --git a/src/crash.ts b/src/crash.ts
index deefa63..d52f3d8 100644
--- a/src/crash.ts
+++ b/src/crash.ts
@@ -12,15 +12,20 @@ type CrashedRun = {
 // The supervisor of Claude Code may restart a dead session by itself.
 export const GRACE_PERIOD_MS = 90_000;
 export const RESUME_LIMIT = 2;
+const RESUME_MESSAGE =
+  'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';
 
+// A retry starts the count again.
 export const resumesOf = (
   home: string,
   { path, fullId }: Pick<CrashedRun, 'path' | 'fullId'>,
-): number =>
-  readJournalSoFar(journalPath(home)).filter(
-    (event) =>
-      event.kind === 'resume' && event.path === path && event.fullId === fullId,
-  ).length;
+): number => {
+  const resumes = readJournalSoFar(journalPath(home))
+    .filter((event) => event.kind === 'resume')
+    .filter((event) => event.path === path && event.fullId === fullId);
+  const retried = resumes.findLastIndex(({ cause }) => cause === 'retry');
+  return resumes.slice(retried + 1).length;
+};
 
 export const resumeCrashed = (
   claude: string,
@@ -32,5 +37,5 @@ export const resumeCrashed = (
   console.log(
     `${run.name} is resumed after a crash, ${resumes + 1} of ${RESUME_LIMIT}`,
   );
-  resumeSession(claude, home, run);
+  resumeSession(claude, home, run, { cause: 'crash', message: RESUME_MESSAGE });
 };
diff --git a/src/journal.ts b/src/journal.ts
index b604d00..1829520 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -6,6 +6,8 @@ export type Origin = 'cli';
 
 export type StopCause = 'status' | 'pause' | 'copy' | 'retry';
 
+export type ResumeCause = 'crash' | 'retry';
+
 export type Transition =
   | {
       readonly kind: 'launch';
@@ -45,6 +47,8 @@ export type Transition =
       readonly kind: 'resume';
       readonly path: string;
       readonly fullId: string;
+      // The lines written before a run could be retried have none: they follow a crash.
+      readonly cause?: ResumeCause;
     }
   | {
       readonly kind: 'retry';
diff --git a/src/session-host.ts b/src/session-host.ts
index c6c42e2..06edbd8 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -2,6 +2,7 @@ import { execFileSync, spawnSync } from 'node:child_process';
 import { journalPath } from './home.ts';
 import {
   appendEvent,
+  type ResumeCause,
   readJournalSoFar,
   type StopCause,
   type Transition,
@@ -21,6 +22,7 @@ export type Launch = {
 export type Liveness = 'alive' | 'dead' | 'unknown';
 
 type StoppedSession = { readonly path: string; readonly shortId: string };
+type Resume = { readonly cause: ResumeCause; readonly message: string };
 type DeadSession = StoppedSession & { readonly fullId: string };
 
 type ListedSession = {
@@ -35,8 +37,6 @@ const NAME_SEPARATOR = '-';
 const BACKGROUNDED = /backgrounded · (\S+)/;
 const LISTING = ['agents', '--json', '--all'];
 const EMPTY_LISTING = '[]';
-const RESUME_MESSAGE =
-  'Your session ended before the run did. Check the state of the work, then continue the same run to its end. If you were waiting for an answer from the owner, ask again: do not answer in their place.';
 
 const nextSequence = (journal: string): number =>
   readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
@@ -127,9 +127,10 @@ export const resumeSession = (
   claude: string,
   home: string,
   { path, shortId, fullId }: DeadSession,
+  { cause, message }: Resume,
 ): void => {
-  appendEvent(journalPath(home), { kind: 'resume', path, fullId });
-  const resume = ['--bg', '--resume', fullId, RESUME_MESSAGE];
+  appendEvent(journalPath(home), { kind: 'resume', path, fullId, cause });
+  const resume = ['--bg', '--resume', fullId, message];
   const answered = shortIdOf(runClaude(claude, path, resume));
   if (answered === shortId) return;
   // Another id is a copy of the session, which runs beside it with no guard.
```

REFACTOR: none.

### Gate

`npx vitest run test/crash.test.ts test/session-host.test.ts test/start.test.ts test/silence.test.ts && npm run typecheck && npm run lint`

Then the phase gate, `npm test`.

### Commit

`feat: journal the cause of a resume, and count crashes again after a retry`

## Part 3 — Start carries out a retry that the journal holds

### Context

- `src/state-dir.ts`: `removeStatus`.
- `src/retry.ts`: new, with `isRetryPending` and `resumeRetried`. Part 4 adds the order.
- `src/start.ts`: `carryOutRetry`, new and private. `adopt` calls it first. `resumeRun` takes the way to resume.
- `test/session.ts`: `stateDirIn` is exported.
- `test/claude-stub.ts`: a new mode `blocked`.
- `test/retry.test.ts`: new. The tests append the `retry` line themselves: no command writes it yet.

Signatures after this part:

```ts
export const removeStatus = (stateDir: string): void;                              // src/state-dir.ts
export const isRetryPending = ({ retry, since }: Run): boolean;                    // src/retry.ts
export const resumeRetried = (claude: string, home: string, run: Run): void;       // src/retry.ts
const resumeRun = (run: Ordered, stopped: Run, resume: typeof resumeCrashed | typeof resumeRetried): void;
const carryOutRetry = async (run: Ordered, open: Run): Promise<void>;
```

Used as they are: `pidOf(claude, fullId)` and `stopSession(claude, home, run, cause)` of src/session-host.ts,
`exited(pid)` of src/processes.ts, `silentRun` in src/start.ts.

Order of the steps, each one for a reason:

| Step | Reason |
|---|---|
| Remove `status` | craft refuses to write a status over another one, and `silentRun` reads the old one as an end |
| Read the pid, **then** stop | after a stop the listing has no pid, and there is nothing to wait for |
| Wait for the exit, then resume | a resume sent before the exit starts a copy of the session with no guard |

What must hold:

- `removeStatus` uses `force`. A retry killed after the removal is carried out from its first step: the file is gone.
- `resumeRun` calls `silentRun` after the wait. It throws for a newer start, and returns nothing when a new `status` is
  there or when the run was cut. No resume then, and `start` goes on with the end of the run.
- A retry is pending while no `resume` line comes after it. After that line the run is an adopted one like any other.
- The printed line is exactly `toy-T-001-1 is resumed by a retry`. The line `… is already building …` follows it.
- The fixed text is exactly `The owner has removed what blocked this run. Continue the same run to its end.` The words
  of the owner follow after one empty line, in the same argument.
- Killed after the `resume` line and before `claude`: the session is dead, so it is resumed 90 s later as a crash, with
  the crash text. The words are lost to the session. This is ruled, not a fault to fix.

### TDD steps

The helper first. Mode `blocked` of the stub: the first session ends `BLOCKED build: tests are red`. A resume is not a
launch: it answers the short id of its session, makes it alive again and writes `FINISHED`. The flag `wx` makes the stub
fail when the old `status` is still there, as craft does.

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index fefaf68..0de17db 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -1,9 +1,11 @@
-import { appendFileSync, readFileSync } from 'node:fs';
-import { endTurn, writeElection, writeStatus } from './session.ts';
+import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { endTurn, stateDirIn, writeElection, writeStatus } from './session.ts';
 
 const [record = '', mode = '', fullId = '', pid = '', ...args] =
   process.argv.slice(2);
 const FINISHED = 'FINISHED https://example.test/toy/pull/1\n';
+const BLOCKED = 'BLOCKED build: tests are red\n';
 const ELECTING_PROMPT = '/craft:run T-001';
 const SHORT_ID_LENGTH = 8;
 const COPY_ID = 'c0b1c0b1';
@@ -35,6 +37,7 @@ appendFileSync(
 
 // Mode `faithful`: one session for each launch, dead once it is stopped. Each stop exits 0.
 // Mode `working`: the same, but the first session has no status until the test writes it.
+// Mode `blocked`: the same as `faithful`, but the first session ends blocked, then finished once it is resumed.
 const recorded = (): readonly (readonly string[])[] =>
   readFileSync(record, 'utf8')
     .trimEnd()
@@ -46,8 +49,14 @@ const idAt = (index: number): string => `aaaaaaa${index + 1}`;
 const fullIdAt = (index: number): string =>
   `${idAt(index)}${fullId.slice(SHORT_ID_LENGTH)}`;
 
-const isStopped = (id: string): boolean =>
-  recorded().some(([command, target]) => command === 'stop' && target === id);
+const isStopped = (id: string): boolean => {
+  const own = recorded().filter(
+    ([command, option, target]) =>
+      (command === 'stop' && option === id) ||
+      (option === '--resume' && target?.startsWith(id)),
+  );
+  return own.at(-1)?.[0] === 'stop';
+};
 
 const sessionAt = (launch: readonly string[], index: number): object => ({
   kind: 'background',
@@ -57,27 +66,44 @@ const sessionAt = (launch: readonly string[], index: number): object => ({
   ...(isStopped(idAt(index)) ? {} : { pid: Number(pid) }),
 });
 
+// craft refuses to write a status over another one: the flag fails when the old one is still there.
+const endResumed = (launches: readonly (readonly string[])[]): void => {
+  const [, , resumedId = ''] = args;
+  const id = resumedId.slice(0, SHORT_ID_LENGTH);
+  process.stdout.write(`backgrounded · ${id} · resumed\n`);
+  const launch = launches.find((_, index) => idAt(index) === id) ?? [];
+  endTurn(launch, resumedId);
+  writeFileSync(join(stateDirIn(launch), 'status'), FINISHED, { flag: 'wx' });
+};
+
 const endRunAt = (index: number): void => {
   process.stdout.write(`backgrounded · ${idAt(index)} · ${args[2]}\n`);
   if (mode === 'working' && index === 0) return;
   endTurn(args, fullIdAt(index));
+  if (mode === 'blocked' && index === 0) {
+    writeStatus(args, BLOCKED);
+    return;
+  }
   if (args.at(-1) === ELECTING_PROMPT)
     writeElection(args, 'It is urgent.\n', '/craft:run T-003\n');
   writeStatus(args, FINISHED);
 };
 
 const faithful = (): void => {
-  const launches = recorded().filter(([command]) => command === '--bg');
+  const launches = recorded().filter(
+    ([command, option]) => command === '--bg' && option !== '--resume',
+  );
   const listed = [
     INTERACTIVE_DECOY,
     BACKGROUND_DECOY,
     ...launches.map(sessionAt),
   ];
   if (args[0] === 'agents') process.stdout.write(JSON.stringify(listed));
-  if (args[0] === '--bg') endRunAt(launches.length - 1);
+  if (resumed) endResumed(launches);
+  else if (args[0] === '--bg') endRunAt(launches.length - 1);
 };
 
-if (mode === 'faithful' || mode === 'working') {
+if (['faithful', 'working', 'blocked'].includes(mode)) {
   faithful();
   process.exit(0);
 }
diff --git a/test/session.ts b/test/session.ts
index 8a9ab88..762a8c0 100644
--- a/test/session.ts
+++ b/test/session.ts
@@ -28,7 +28,7 @@ export const endTurn = (launch: readonly string[], fullId: string): void => {
       });
 };
 
-const stateDirIn = (launch: readonly string[]): string =>
+export const stateDirIn = (launch: readonly string[]): string =>
   settingsIn(launch).env.CRAFT_DRIVER_STATE ?? '';
 
 export const writeStatus = (launch: readonly string[], content: string): void =>
```

Shape of test/retry.test.ts: take from test/hand-off.test.ts the mock of src/journal.ts with `cutting`, `CUTS`, `toEnd`
and the `beforeEach`. Changes:

- The mode is `blocked`, and the last step of the `beforeEach` is `await toEnd(start(run))`. Each test begins with T-001
  blocked and settled.
- `MAX_POLLS` is 150: one row waits more than 90 s.
- An attempt has 8 lines: `start stop resume status done stop settled run`. Set `cutting.lines` to 0 after the `retry`
  line that the test appends.

A session that the owner attached, listed with a process that lives:

```ts
const attach = () => {
  const attached = startProcess();
  const listing = JSON.stringify([
    { id: 'aaaaaaa1', sessionId: BLOCKED_ID, pid: attached.pid },
  ]);
  const stub = readFileSync(run.claude, 'utf8');
  writeFileSync(
    run.claude,
    stub.replace(
      'exec',
      () => `[ "$1" = agents ] && echo '${listing}' && exit 0\nexec`,
    ),
  );
  const exit = async () => {
    writeFileSync(run.claude, stub);
    await endProcess(attached);
  };
  return exit;
};
```

`BLOCKED_ID` is `aaaaaaa1` and the rest of `FULL_ID`. The replacement is a function: a `$` in a plain string is special.

Red run: `npx vitest run test/retry.test.ts`. Today no code reads a pending retry: `start` finds the old `status`,
journals it a second time, and resumes nothing.

| Entry | Test | Seen |
|---|---|---|
| RED | `Given a blocked item, When it is retried, Then it ends finished in the same session and the same state directory, launched once` | no resume |
| RED | `Given a retry with the words of the owner, When the session is resumed, Then they follow the fixed text in one argument`, with a quote, a `$` and a backtick | no resume |
| RED | `Given a blocked item whose session is alive, When it is retried, Then nothing is resumed until its process has exited` | the stop has the cause `status`, not `retry` |
| RED | `Given craftory killed $when line $line of a retry, When it is started again, Then the session is resumed once and T-001 is launched once`, 16 rows | no resume, `done` is 0 |
| RED | in `describe('that waits for the exit of the session')`: `Given $event, When the process has exited, Then nothing is resumed`, 3 rows | the reasons are those of the old status, and a newer start ends nothing |

What each one checks:

- First: the resume is `--bg --resume <full id> <text>`; the lines are `retry start stop resume status done stop settled
  run`, then `launch`; the `status` file of the first state directory is `FINISHED`; the printed line.
- Kills: `killed` is the error of the mock, then `ended`, one resume, one launch of T-001, 3 `done`. The text of the
  resume is the fixed one with the words, except for `after` line 3 (`resume`): the crash text.
- The 3 rows also check the reasons of the `blocked` lines after the `retry` line. Without that check two of them pass
  before the GREEN.

| Row | Do, one poll after `start` | End | Reasons |
|---|---|---|---|
| the project is paused now | `cutRun(run.claude, home, run.project)`, awaited only after the exit | `ended` | `cut by craftory pause --now` |
| the session writes a new status | write `BLOCKED review: a finding is left` in the state directory | `ended` | that text |
| a newer start comes | append a `start` line | `a newer craftory start took over toy` | none |

GREEN:

```diff
diff --git a/src/retry.ts b/src/retry.ts
new file mode 100644
index 0000000..9868ba0
--- /dev/null
+++ b/src/retry.ts
@@ -0,0 +1,19 @@
+import type { Run } from './hand-off.ts';
+import { resumeSession } from './session-host.ts';
+
+const RETRY_MESSAGE =
+  'The owner has removed what blocked this run. Continue the same run to its end.';
+const PARAGRAPH = '\n\n';
+
+export const isRetryPending = ({ retry, since }: Run): boolean =>
+  retry !== undefined && !since.some(({ kind }) => kind === 'resume');
+
+export const resumeRetried = (claude: string, home: string, run: Run): void => {
+  console.log(`${run.name} is resumed by a retry`);
+  const words = run.retry?.message;
+  const message =
+    words === undefined
+      ? RETRY_MESSAGE
+      : [RETRY_MESSAGE, words].join(PARAGRAPH);
+  resumeSession(claude, home, run, { cause: 'retry', message });
+};
diff --git a/src/start.ts b/src/start.ts
index 92fa635..4f80238 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -18,6 +18,7 @@ import { journalPath, runsPath } from './home.ts';
 import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
 import { endLeftovers } from './leftovers.ts';
 import { printable } from './printable.ts';
+import { exited } from './processes.ts';
 import {
   heldState,
   type ProjectState,
@@ -25,6 +26,7 @@ import {
   tell,
 } from './project-state.ts';
 import type { Project } from './registry.ts';
+import { isRetryPending, resumeRetried } from './retry.ts';
 import { nextItem, recordElection, type Scope } from './scheduler.ts';
 import { type AwaitingMerge, awaitedMerge, standingEvent } from './scope.ts';
 import { livenessOf, pidOf, stopSession } from './session-host.ts';
@@ -34,6 +36,7 @@ import {
   holdsStatus,
   readElection,
   readStatus,
+  removeStatus,
 } from './state-dir.ts';
 import { deliveryOf, parseStatus, type Status } from './status.ts';
 import { outcomeOf } from './vcs-host.ts';
@@ -199,12 +202,26 @@ const silentRunAtNextLook = async (
 };
 
 // `craftory pause --now` may cut the run while `claude` answers, before or during the resume.
-const resumeRun = (run: Ordered, crashed: Run): void => {
+const resumeRun = (
+  run: Ordered,
+  stopped: Run,
+  resume: typeof resumeCrashed | typeof resumeRetried,
+): void => {
+  const { claude, home } = run;
+  if (silentRun(run, stopped.stateDir) === undefined) return;
+  resume(claude, home, stopped);
+  if (openRun(home, stopped.path) === undefined)
+    stopSession(claude, home, stopped, 'pause');
+};
+
+// A retry cut before its resume is carried out from its first step.
+const carryOutRetry = async (run: Ordered, open: Run): Promise<void> => {
   const { claude, home } = run;
-  if (silentRun(run, crashed.stateDir) === undefined) return;
-  resumeCrashed(claude, home, crashed);
-  if (openRun(home, crashed.path) === undefined)
-    stopSession(claude, home, crashed, 'pause');
+  removeStatus(open.stateDir);
+  const pid = pidOf(claude, open.fullId);
+  stopSession(claude, home, open, 'retry');
+  await exited(pid);
+  resumeRun(run, open, resumeRetried);
 };
 
 const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
@@ -219,14 +236,16 @@ const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
     told = silence;
     deadLooks = liveness === 'dead' ? deadLooks + 1 : 0;
     if (deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS) {
-      resumeRun(run, open);
+      resumeRun(run, open, resumeCrashed);
       deadLooks = 0;
     }
     open = await silentRunAtNextLook(run, stateDir);
   }
 };
 
-const adopt = async (run: Ordered, { name, stateDir }: Run): Promise<void> => {
+const adopt = async (run: Ordered, last: Run): Promise<void> => {
+  const { name, stateDir } = last;
+  if (isRetryPending(last)) await carryOutRetry(run, last);
   if (silentRun(run, stateDir) === undefined) return;
   console.log(`${name} is already building: start waits for its status`);
   await handedOff(run, stateDir);
diff --git a/src/state-dir.ts b/src/state-dir.ts
index 47efe16..cce0fdc 100644
--- a/src/state-dir.ts
+++ b/src/state-dir.ts
@@ -1,4 +1,4 @@
-import { lstatSync, mkdtempSync, readFileSync } from 'node:fs';
+import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
 import { join } from 'node:path';
 
 const RUN_DIR_PREFIX = 'run-';
@@ -27,6 +27,9 @@ export const holdsStatus = (stateDir: string): boolean =>
 export const readStatus = (stateDir: string): string =>
   read(stateDir, STATUS_FILE);
 
+export const removeStatus = (stateDir: string): void =>
+  rmSync(join(stateDir, STATUS_FILE), { force: true });
+
 export const readElection = (stateDir: string): Election | undefined => {
   if (!holds(stateDir, PROMPT_FILE)) return undefined;
   return {
```

REFACTOR: none. Run test/retry.test.ts twice: it starts real processes.

### Gate

`npx vitest run test/retry.test.ts test/restart.test.ts test/start.test.ts test/hand-off.test.ts && npm run typecheck && npm run lint`

Then the phase gate, `npm test`.

### Commit

`feat: carry out a journaled retry in the same session`

## Part 4 — `craftory retry`, and no second run beside an open one

### Context

- `src/hand-off.ts`: `lastRunOf` and `isOver`. `runOf` and `linesOf` are taken out of the present code, private.
- `src/retry.ts`: `RetryOrder` and `orderRetry`.
- `src/cli.ts`: the command, the usage text, and `positionalsOf`, shared with `itemFrom`.
- `src/start.ts`: `refuseOpen`, private, called by `buildFrom` right after `refuseBuilding`.
- `test/cli.test.ts`: `describe('retry')`, and the usage test.
- `test/loop.test.ts`: two tests change, two are new.

Signatures after this part:

```ts
export const lastRunOf = (home: string, path: string, item: string): Run | undefined; // its last launch, with a session
export const isOver = (stateDir: string): boolean;                                    // the status names a pull request
export type RetryOrder = { readonly item: string; readonly message: string | undefined };
export const orderRetry = (home: string, project: Project, order: RetryOrder): void;  // refuses, or appends `retry`
```

The refusals, in this order. Each one writes nothing and calls no `claude`:

| Case | Error |
|---|---|
| The last run of the project is not settled | `toy-T-001-1 has not ended: craftory start goes on with it` |
| A merge is awaited | `T-002 waits for the merge of <url>` |
| No launch of the item has a session | `T-009 has no run to continue` |
| The status names a pull request | `the run of T-001 is over: FINISHED <url>`, through `printable` |

And for `start`: `the run of T-001 is still open: craftory retry T-001 continues it`.

What must hold:

- The usage line is `craftory retry <item> [<message>]`, between `skip` and `pause`, indented like them.
- With no words the `retry` line has no `message` key. The type refuses `message: undefined`.
- `retry` ends with `runStart(invocation, [])`: a start with **no** item. The run of the item is adopted, not named.
- A third positional is a usage error, so words without quotes are never cut in silence.
- `isOver` is false with no `status` at all: a run cut by `pause --now` is open.
- An item whose pull request was closed is still built again by `start`: its run is over.
- `refuseOpen` comes before the new state directory is made: a refusal leaves nothing.
- `accept` does not change: it stays a plain order.

### TDD steps

Two cycles, one commit. The order matters: the refusal of cycle 2 names the command of cycle 1.

**Cycle 1, the command.** Red run: `npx vitest run test/cli.test.ts`.

Make the mode of the stub a parameter: `invokeOn(mode)` returns what `invoke` is today, and `invoke` becomes
`invokeOn('finished')`. In `describe('retry')` the backlog has T-001 and T-002 open, the project is initialised, and
the mode is `blocked`: `start T-001` rejects with `T-001 is blocked`. These tests use real timers, and none of them
waits a poll. The full id of the first session is `aaaaaaa1` and the rest of `FULL_ID`.

| Entry | Test | Why it fails today |
|---|---|---|
| RED | `Given a blocked item, When it is retried with words, Then the order is journaled with them and the item ends done in the same session, launched once` | the usage is thrown |
| RED | `Given another item built after the blocked one, When the blocked one is retried without words, Then its own session is resumed`; the `retry` line has no `message` | the usage is thrown |
| RED | `Given $state, When T-001 is retried, Then it throws, journals nothing and calls no claude`, 6 rows | the usage is thrown, not the refusal |
| RED | the usage test, all rows, with the new line, and two new rows: `['retry']` and `['retry', 'T-001', 'the', 'key']` | the text has no `retry` line |

The 6 rows, and how each one is set up:

| Row | Set up |
|---|---|
| an item that works | the present `launchItem('T-001')` |
| a retry not carried out yet | T-001 blocked, then append a `retry` line |
| a merge awaited for T-002 | T-001 blocked, then append an `awaiting-merge` line on T-002 |
| an item that was never launched | `start T-002` in the mode `finished` |
| a run that ended finished | T-001 blocked, then write `FINISHED <url>` in its state directory |
| a run that ended not merged | the same, with `BLOCKED integrate: not merged <url>` |

Check the exact message with `toThrow(new Error(…))`: a string matches a part only. Compare the whole journal and all
the calls before and after.

GREEN: the hunks of src/hand-off.ts, src/retry.ts and src/cli.ts below.

**Cycle 2, start refuses.** Red run:
`npx vitest run test/loop.test.ts -t "run open|cut by a pause|blocked item T-001|was closed"`.

| Entry | Test | Why |
|---|---|---|
| RED | `Given T-001 $state with its run open, When start would build it, Then it throws, names the retry and launches nothing`, for `blocked` (`start T-001`) and `halted then accepted` (bare `start`) | T-001 is launched a second time |
| RED | `Given T-001 cut by a pause, with no status, When start is asked for it, Then it throws, names the retry and launches nothing` | the same |
| GUARD | `Given the blocked item T-001, When start is asked for T-002, Then T-002 is built` | another item is not refused |
| GUARD | `Given T-001 whose pull request was closed, When start is asked for it, Then it is built again` | nothing refuses it today; with `isOver` always false it goes red |

- The first test replaces `Given a halted project, When the item that halted it is accepted, …`.
- The first guard is the row `T-002` of `Given the blocked item T-001, When start is asked for %s, …`. The row `T-001`
  goes.
- For the cut, call `cutRun(run.claude, home, run.project)` while a start waits, then advance one poll.
- Check `prompts()` after `await launched()`, **before** you await the refusal. Without the GREEN, `start` waits for
  ever under fake timers and the test would end on its time limit of 30 s.

GREEN: the hunks of src/start.ts.

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 94edd2c..5c38a99 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -8,6 +8,7 @@ import { appendEvent } from './journal.ts';
 import { cutRun } from './pause.ts';
 import { printable } from './printable.ts';
 import { type Project, readProjects } from './registry.ts';
+import { orderRetry } from './retry.ts';
 import { start } from './start.ts';
 
 export type Invocation = {
@@ -30,6 +31,7 @@ const USAGE = [
   '       craftory accept <item>',
   '       craftory park <item>',
   '       craftory skip <item>',
+  '       craftory retry <item> [<message>]',
   '       craftory pause [--now]',
   '       craftory backlog lint',
 ].join(LINE_END);
@@ -72,12 +74,11 @@ const projectAt = (home: string, directory: string): Project => {
   return project;
 };
 
+const positionalsOf = (args: readonly string[]): readonly string[] =>
+  parseArgs({ args: [...args], allowPositionals: true }).positionals;
+
 const itemFrom = (args: readonly string[]): string => {
-  const { positionals } = parseArgs({
-    args: [...args],
-    allowPositionals: true,
-  });
-  const [item, ...others] = positionals;
+  const [item, ...others] = positionalsOf(args);
   if (!item || others.length > 0) throw new Error(USAGE);
   return item;
 };
@@ -108,6 +109,18 @@ const runStart = (
   return start({ claude, gh, home, project: projectAt(home, directory), item });
 };
 
+const runRetry = (
+  invocation: Invocation,
+  args: readonly string[],
+): Promise<void> => {
+  const [item, message, ...others] = positionalsOf(args);
+  if (!item || others.length > 0) throw new Error(USAGE);
+  const home = homeOf(invocation);
+  const project = projectAt(home, invocation.directory);
+  orderRetry(home, project, { item, message });
+  return runStart(invocation, []);
+};
+
 const orderItem = (
   invocation: Invocation,
   kind: 'accept' | 'park' | 'skip',
@@ -139,6 +152,7 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
   if (command === 'start') return runStart(invocation, args);
   if (command === 'accept' || command === 'park' || command === 'skip')
     return orderItem(invocation, command, itemFrom(args));
+  if (command === 'retry') return runRetry(invocation, args);
   if (command === 'pause') return orderPause(invocation, args);
   if (words.join(WORD_SEPARATOR) === BACKLOG_LINT)
     return lintBacklog(projectAt(home, directory));
diff --git a/src/hand-off.ts b/src/hand-off.ts
index c1d5911..f6a1098 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -2,7 +2,8 @@ import { delay } from './delay.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';
 import { namedSession } from './session-host.ts';
-import { readElection } from './state-dir.ts';
+import { holdsStatus, readElection, readStatus } from './state-dir.ts';
+import { deliveryOf, parseStatus } from './status.ts';
 
 type Of<Kind> = Extract<JournalEvent, { readonly kind: Kind }>;
 
@@ -20,6 +21,17 @@ export type Run = HandOff & {
 const LOOKS = 10;
 const LOOK_INTERVAL_MS = 1000;
 
+const runOf = (handOff: HandOff): Run | undefined => {
+  if (handOff.session === undefined) return undefined;
+  const { shortId, fullId } = handOff.session;
+  return { ...handOff, shortId, fullId };
+};
+
+const linesOf = (home: string, path: string): readonly JournalEvent[] =>
+  readJournalSoFar(journalPath(home)).filter(
+    (event) => 'path' in event && event.path === path,
+  );
+
 // A retry opens its launch again: the lines of the attempts before it are out of `since`.
 const handOffOf = (
   events: readonly JournalEvent[],
@@ -40,9 +52,7 @@ export const lastHandOff = (
   home: string,
   path: string,
 ): HandOff | undefined => {
-  const events = readJournalSoFar(journalPath(home)).filter(
-    (event) => 'path' in event && event.path === path,
-  );
+  const events = linesOf(home, path);
   const last = events.findLast(
     (event) => event.kind === 'launch' || event.kind === 'retry',
   );
@@ -52,6 +62,23 @@ export const lastHandOff = (
   return launch && handOffOf(events, launch);
 };
 
+export const lastRunOf = (
+  home: string,
+  path: string,
+  item: string,
+): Run | undefined => {
+  const events = linesOf(home, path);
+  const launch = events
+    .filter((event) => event.kind === 'launch')
+    .findLast((event) => event.item === item);
+  return launch && runOf(handOffOf(events, launch));
+};
+
+// craft closes its run before it writes a status that names a pull request.
+export const isOver = (stateDir: string): boolean =>
+  holdsStatus(stateDir) &&
+  deliveryOf(parseStatus(readStatus(stateDir))) !== undefined;
+
 const isSettled = ({ since, stateDir }: HandOff): boolean =>
   since.some(
     (event) => event.kind === 'settled' && event.stateDir === stateDir,
@@ -67,9 +94,7 @@ export const unsettledHandOff = (
 
 export const unsettledRun = (home: string, path: string): Run | undefined => {
   const last = unsettledHandOff(home, path);
-  if (last?.session === undefined) return undefined;
-  const { shortId, fullId } = last.session;
-  return { ...last, shortId, fullId };
+  return last && runOf(last);
 };
 
 // Since it was read, the run may be settled, then followed by a launch or opened again by a retry.
diff --git a/src/retry.ts b/src/retry.ts
index 9868ba0..1292604 100644
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,10 +1,58 @@
-import type { Run } from './hand-off.ts';
+import { isOver, lastRunOf, type Run, unsettledHandOff } from './hand-off.ts';
+import { journalPath } from './home.ts';
+import { appendEvent, readJournalSoFar } from './journal.ts';
+import { printable } from './printable.ts';
+import type { Project } from './registry.ts';
+import { awaitedMerge } from './scope.ts';
 import { resumeSession } from './session-host.ts';
+import { readStatus } from './state-dir.ts';
+
+export type RetryOrder = {
+  readonly item: string;
+  readonly message: string | undefined;
+};
 
 const RETRY_MESSAGE =
   'The owner has removed what blocked this run. Continue the same run to its end.';
 const PARAGRAPH = '\n\n';
 
+const refuseBusy = (home: string, path: string): void => {
+  const building = unsettledHandOff(home, path);
+  if (building !== undefined)
+    throw new Error(
+      `${building.name} has not ended: craftory start goes on with it`,
+    );
+  const merge = awaitedMerge(readJournalSoFar(journalPath(home)), path);
+  if (merge !== undefined)
+    throw new Error(`${merge.item} waits for the merge of ${merge.url}`);
+};
+
+const stateDirToRetry = (home: string, path: string, item: string): string => {
+  const run = lastRunOf(home, path, item);
+  if (run === undefined) throw new Error(`${item} has no run to continue`);
+  const { stateDir } = run;
+  if (!isOver(stateDir)) return stateDir;
+  const status = printable(readStatus(stateDir));
+  throw new Error(`the run of ${item} is over: ${status}`);
+};
+
+export const orderRetry = (
+  home: string,
+  { path }: Project,
+  { item, message }: RetryOrder,
+): void => {
+  refuseBusy(home, path);
+  const stateDir = stateDirToRetry(home, path, item);
+  const words = message === undefined ? {} : { message };
+  appendEvent(journalPath(home), {
+    kind: 'retry',
+    path,
+    stateDir,
+    origin: 'cli',
+    ...words,
+  });
+};
+
 export const isRetryPending = ({ retry, since }: Run): boolean =>
   retry !== undefined && !since.some(({ kind }) => kind === 'resume');
 
diff --git a/src/start.ts b/src/start.ts
index 4f80238..37fd4eb 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -6,7 +6,9 @@ import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
 import {
   findLaunched,
+  isOver,
   lastHandOff,
+  lastRunOf,
   openRun,
   promptAfter,
   type Run,
@@ -284,6 +286,14 @@ const refuseBuilding = (run: Ordered): void => {
     throw new Error(`an item is building: ${building.name}`);
 };
 
+const refuseOpen = ({ home, project }: Start, item: string): void => {
+  const last = lastRunOf(home, project.path, item);
+  if (last === undefined || isOver(last.stateDir)) return;
+  throw new Error(
+    `the run of ${item} is still open: craftory retry ${item} continues it`,
+  );
+};
+
 const build = async (
   run: Ordered,
   item: string,
@@ -299,6 +309,7 @@ const buildFrom = async (run: Ordered, first?: string): Promise<void> => {
   let item = first;
   while (item !== undefined) {
     refuseBuilding(run);
+    refuseOpen(run, item);
     const stateDir = newStateDir(run.home);
     await build(run, item, stateDir);
     const scope = freshScope(run);
```

REFACTOR: none.

### Gate

`npx vitest run test/cli.test.ts test/loop.test.ts test/retry.test.ts test/hand-off.test.ts && npm run typecheck && npm run lint`

Then the phase gate, `npm test`.

### Commit

`feat: add craftory retry, and refuse to start an item whose run is open`
