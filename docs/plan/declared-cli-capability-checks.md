# Plan — declared-cli-capability-checks

> Source: design doc `docs/design/declared-cli-capability-checks.md` · Rulings `R-262 to R-274`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR.

```
 Part 1  the pieces     background, endSession, listedAs · probeSettings · newStateDir
            │
 Part 2  the check      checkCli ─► cli-check.json          craftory preflight runs it each time
            │
 Part 3  start, items   hasPassed? ─no─► checkCli ─► fails: halted, exit 1 · passes: warning, launch
            │
 Part 4  start, rest    the same before a cleanup, the resume of a crash, a retry
```

Each part is green alone. Merge the four together.

Why two files come back: src/start.ts changes in Parts 1, 3 and 4, since the items need the kept pass in nine test files at once, and the three other places have cases of their own. test/cli.test.ts changes in Part 2 for `preflight` and in Part 3 for `start`. One part would hold twenty files.

All four were built in this order in a throwaway copy. Each red below was seen there, and the full test run, the types and the lint passed after each part.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: `npm run typecheck` does. After a RED diff alone, types can be wrong; after the GREEN diff they are right.
- test/cli.test.ts and test/start.test.ts start real processes and take minutes. Send the output to a file, with a timeout of 600,000 ms.
- Stack traces and `Workspace not trusted` lines are printed by passing tests. Read the summary, not these.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Never start a live session: the tests use a stub for `claude`. Never touch the real home. `git` is real, on throwaway repositories.
- Never run the mutation tests in a part, nor the full `npm run test:unit`: they run once, later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, docs/PRD.md or the other docs.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**.
No command is added, and `USAGE` does not change. What the public command `craftory preflight` prints changes in Part 2, and what `craftory start` prints in Part 3. test/cli.test.ts and test/cli-check.test.ts hold the exact texts.

Do not change src/preflight.ts, src/retry.ts, src/crash.ts, src/cleanup.ts, src/journal.ts, test/preflight.test.ts or test/session-host.test.ts.

**Time in the tests.** No failing fixture waits for real.

- test/cli-check.test.ts and every test that calls `start` directly have fake timers (`setTimeout`, `Date`). Each wait of the check goes through `delay()`, so `toEnd` and `nextPolls` of test/scene.ts pass it.
- test/cli.test.ts has real timers. The stub runs the hook before it answers and each wait looks first, so a sound check waits for nothing. The one failed check there is `copying`, which fails at once.
- Forty looks at the listing are forty real processes. The faults of the listing are therefore answered by the `sh` wrapper (about 0.5 s), never by the Node stub (about 3 s).

Words: the **check session** is the background session with no prompt that `checkCli` launches, stops, resumes and stops. A **kept result** is `cli-check.json` in the home. `seen` is the file where the hook of a check session writes one line at each start.

## Part 1 — The pieces of a check session

### Context

- `src/session-host.ts`: `background` and `endSession` are taken out of the launch, the resume and the stop. `listedAs` is new, and its type `ListedSession` is exported.
- `src/session-settings.ts`: `probeSettings`. `sessionSettings` does not change.
- `src/state-dir.ts`: `newStateDir` moves here.
- `src/start.ts`: it imports `newStateDir`. Nothing else changes.
- `test/session-settings.test.ts`: a `describe('probeSettings')` at the end.

```ts
// new, src/session-host.ts
background(claude: string, path: string, args: readonly string[]): string   // --bg and these, answers the short id
endSession(claude: string, path: string, shortId: string): void             // claude stop, no journal line
listedAs(claude: string, shortId: string): ListedSession | undefined        // a query
// new, src/session-settings.ts
probeSettings(directory: string, seen: string): SessionSettings
// was private in src/start.ts, now in src/state-dir.ts
newStateDir(home: string): string
```

Facts:

- `launchSession`, `resumeSession` and `stopSession` keep their calls, their journal lines and their order. `prompt` and `message` stay required.
- `listedAs` reads with `listedSessions`, where a listing that prints nothing is `undefined`. `sessionsAt`, used by a launch, throws on it: do not merge the two.
- `listedAs` has no caller before Part 2. It lands here so that src/session-host.ts changes once.
- src/state-dir.ts now imports `runsPath` from src/home.ts, which imports no file of src: no cycle.
- The hook copy of a run holds neither src/state-dir.ts nor src/session-settings.ts.

### TDD steps

RED. Apply this diff, then run test/session-settings.test.ts. Both new tests fail with `TypeError: sut is not a function`, since src/session-settings.ts exports no `probeSettings`:

1. The settings hold the env of the directory and one hook, on `SessionStart`.
2. Its command, run by `sh` in a directory whose name holds a quote and a space, writes the directory with the env, and an empty line with none.

```diff
diff --git a/test/session-settings.test.ts b/test/session-settings.test.ts
index 33e068f..95d131b 100644
--- a/test/session-settings.test.ts
+++ b/test/session-settings.test.ts
@@ -12,6 +12,7 @@ import { afterEach, beforeEach, describe, expect, it } from 'vitest';
 import { copyHooks } from '../src/hook-copy.ts';
 import { readEvents } from '../src/recorder.ts';
 import {
+  probeSettings,
   type SessionSettings,
   sessionSettings,
 } from '../src/session-settings.ts';
@@ -390,3 +391,60 @@ describe('the guard command', () => {
     expect(result).toMatchObject({ status: 1, stdout: '' });
   });
 });
+
+describe('probeSettings', () => {
+  const DIRECTORY = '/h-runs/run-a1';
+  let root: string;
+
+  beforeEach(() => {
+    root = mkdtempSync(join(tmpdir(), 'craftory-test-'));
+  });
+
+  afterEach(() => {
+    rmSync(root, { recursive: true, force: true });
+  });
+
+  it('Given a directory, When the settings of a check session are built, Then they hold its env and one hook, on SessionStart', () => {
+    // Arrange
+    const sut = probeSettings;
+
+    // Act
+    const settings = sut(DIRECTORY, '/h-runs/run-a1/seen');
+
+    // Assert
+    expect(settings).toEqual({
+      env: { CRAFT_DRIVER_STATE: DIRECTORY },
+      disableAllHooks: false,
+      hooks: {
+        SessionStart: [
+          {
+            hooks: [
+              {
+                type: 'command',
+                command: `printf '%s\\n' "$CRAFT_DRIVER_STATE" >> '/h-runs/run-a1/seen'`,
+                timeout: 10,
+              },
+            ],
+          },
+        ],
+      },
+    });
+  });
+
+  it('Given a directory whose name holds a quote and a space, When a shell runs the hook with the env, then with none, Then the file holds the directory, then an empty line', () => {
+    // Arrange
+    const sut = probeSettings;
+    const directory = join(root, "my run's");
+    const seen = join(directory, 'seen');
+    mkdirSync(directory);
+
+    // Act
+    const { env, hooks } = sut(directory, seen);
+    const command = hooks.SessionStart?.[0]?.hooks[0]?.command ?? '';
+    for (const given of [env, {}])
+      spawnSync('/bin/sh', ['-c', command], { env: given });
+
+    // Assert
+    expect(readFileSync(seen, 'utf8')).toBe(`${directory}\n\n`);
+  });
+});
```

GREEN. Apply this diff:

```diff
diff --git a/src/session-host.ts b/src/session-host.ts
index 0a561d5..76159e2 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -25,7 +25,7 @@ type StoppedSession = { readonly path: string; readonly shortId: string };
 type Resume = { readonly cause: ResumeCause; readonly message: string };
 type DeadSession = StoppedSession & { readonly fullId: string };
 
-type ListedSession = {
+export type ListedSession = {
   readonly id?: string;
   readonly name?: string;
   readonly sessionId?: string;
@@ -66,6 +66,21 @@ const shortIdOf = (output: string): string => {
   return shortId;
 };
 
+// Answers the short id of the session it started.
+export const background = (
+  claude: string,
+  path: string,
+  args: readonly string[],
+): string => shortIdOf(runClaude(claude, path, ['--bg', ...args]));
+
+export const endSession = (
+  claude: string,
+  path: string,
+  shortId: string,
+): void => {
+  runClaude(claude, path, ['stop', shortId]);
+};
+
 // Throws when the listing prints nothing: that says nothing of a session.
 const sessionsAt = (claude: string, path: string): readonly ListedSession[] =>
   JSON.parse(runClaude(claude, path, LISTING));
@@ -107,6 +122,13 @@ const listedSession = (
 ): ListedSession | undefined =>
   listedSessions(claude)?.find(({ sessionId }) => sessionId === fullId);
 
+// Unlike the listing of a launch, one that prints nothing gives no entry.
+export const listedAs = (
+  claude: string,
+  shortId: string,
+): ListedSession | undefined =>
+  listedSessions(claude)?.find(({ id }) => id === shortId);
+
 // Claude Code forgets an old session: `claude stop` fails on it.
 export const isUnlisted = (claude: string, fullId: string): boolean => {
   const listed = listedSessions(claude);
@@ -131,7 +153,7 @@ export const stopSession = (
   { path, shortId }: StoppedSession,
   cause: StopCause,
 ): void => {
-  runClaude(claude, path, ['stop', shortId]);
+  endSession(claude, path, shortId);
   appendEvent(journalPath(home), { kind: 'stop', path, shortId, cause });
 };
 
@@ -142,8 +164,7 @@ export const resumeSession = (
   { cause, message }: Resume,
 ): void => {
   appendEvent(journalPath(home), { kind: 'resume', path, fullId, cause });
-  const resume = ['--bg', '--resume', fullId, message];
-  const answered = shortIdOf(runClaude(claude, path, resume));
+  const answered = background(claude, path, ['--resume', fullId, message]);
   if (answered === shortId) return;
   // Another id is a copy of the session, which runs beside it with no guard.
   stopSession(claude, home, { path, shortId: answered }, 'copy');
@@ -153,8 +174,8 @@ export const launchSession = (launch: Launch): void => {
   const { claude, home, name, prompt } = launch;
   const { path } = launch.project;
   const settings = JSON.stringify(launch.settings);
-  const args = ['--bg', '--name', name, '--settings', settings, prompt];
-  const shortId = shortIdOf(runClaude(claude, path, args));
+  const args = ['--name', name, '--settings', settings, prompt];
+  const shortId = background(claude, path, args);
   const fullId = fullIdOf(launch, shortId);
   const journal = journalPath(home);
   appendEvent(journal, { kind: 'session', path, name, shortId, fullId });
diff --git a/src/session-settings.ts b/src/session-settings.ts
index cf584fd..71e482e 100644
--- a/src/session-settings.ts
+++ b/src/session-settings.ts
@@ -58,6 +58,22 @@ const guardGroup = (entry: string, args: readonly string[]): HookGroup => ({
   hooks: [{ ...hookOf(entry, args), onFailure: 'block' }],
 });
 
+// Each start of the session adds one line to this file: what its environment holds as the state directory.
+const lineTo = (file: string): CommandHook => ({
+  type: 'command',
+  command: `printf '%s\\n' "$${STATE_DIR_VARIABLE}" >> ${shellWord(file)}`,
+  timeout: HOOK_TIMEOUT_SECONDS,
+});
+
+export const probeSettings = (
+  directory: string,
+  seen: string,
+): SessionSettings => ({
+  env: { [STATE_DIR_VARIABLE]: directory },
+  disableAllHooks: false,
+  hooks: { SessionStart: [{ hooks: [lineTo(seen)] }] },
+});
+
 export const sessionSettings = (
   home: string,
   stateDir: string,
diff --git a/src/start.ts b/src/start.ts
index 74f815a..64d0006 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,4 +1,3 @@
-import { mkdirSync } from 'node:fs';
 import { readItems } from './backlog.ts';
 import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
 import { capsOf } from './caps.ts';
@@ -32,7 +31,7 @@ import {
   unsettledHandOff,
   unsettledRun,
 } from './hand-off.ts';
-import { journalPath, runsPath } from './home.ts';
+import { journalPath } from './home.ts';
 import { changedCopyHalt, isHookCopyChanged } from './hook-copy.ts';
 import {
   appendEvent,
@@ -58,9 +57,9 @@ import { type AwaitingMerge, awaitedMerge, standingEvent } from './scope.ts';
 import { isUnlisted, livenessOf, pidOf, stopSession } from './session-host.ts';
 import { silenceOf } from './silence.ts';
 import {
-  createStateDir,
   type Election,
   holdsStatus,
+  newStateDir,
   readElection,
   readStatus,
   removeStatus,
@@ -235,12 +234,6 @@ const mergeDecided = async (run: Start): Promise<void> => {
   }
 };
 
-const newStateDir = (home: string): string => {
-  const runs = runsPath(home);
-  mkdirSync(runs, { recursive: true });
-  return createStateDir(runs);
-};
-
 const startsOf = ({ home, project }: Start): number =>
   readJournalSoFar(journalPath(home)).filter(
     (event) => event.kind === 'start' && event.path === project.path,
diff --git a/src/state-dir.ts b/src/state-dir.ts
index cce0fdc..2a7b367 100644
--- a/src/state-dir.ts
+++ b/src/state-dir.ts
@@ -1,5 +1,12 @@
-import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
+import {
+  lstatSync,
+  mkdirSync,
+  mkdtempSync,
+  readFileSync,
+  rmSync,
+} from 'node:fs';
 import { join } from 'node:path';
+import { runsPath } from './home.ts';
 
 const RUN_DIR_PREFIX = 'run-';
 const STATUS_FILE = 'status';
@@ -21,6 +28,12 @@ const read = (stateDir: string, file: string): string =>
 export const createStateDir = (parent: string): string =>
   mkdtempSync(join(parent, RUN_DIR_PREFIX));
 
+export const newStateDir = (home: string): string => {
+  const runs = runsPath(home);
+  mkdirSync(runs, { recursive: true });
+  return createStateDir(runs);
+};
+
 export const holdsStatus = (stateDir: string): boolean =>
   holds(stateDir, STATUS_FILE);
 
```

GUARD. test/session-host.test.ts, unchanged, passes before and after: it holds the arguments of the launch, of the resume and of the stop, and their journal lines. test/state-dir.test.ts passes too: `createStateDir` does not change.

REFACTOR. None: the two pieces taken out are the refactor.

### Gate

`npx vitest run test/session-settings.test.ts test/session-host.test.ts test/state-dir.test.ts test/hook-copy.test.ts & t=$!; npm run typecheck & c=$!; npm run lint & l=$!; s=0; for p in $t $c $l; do wait $p || s=1; done; [ $s = 0 ]`

### Commit

`refactor: take the start and the stop of a background session out of a run`

## Part 2 — The check, and preflight runs it

### Context

- `src/cli-check.ts`, new: the version, the warning, the check session, the kept result.
- `src/cli.ts`: `runPreflight` is async, takes the home, prints the warning first and runs the check last.
- `test/claude.ts`: `stubClaude` answers `--version`; `keepCheck` and `answerBefore` are new; `clausesOf` is taken out of `answerClaude`, which does not change for its callers.
- `test/claude-stub.ts`: a check session, and one mode for each fault.
- `test/cli-check.test.ts`, new.
- `test/cli.test.ts`: the `describe('preflight')`.

```ts
// new, src/cli-check.ts
type Cli = { readonly claude: string; readonly home: string; readonly project: Project };
type CliCheck = { readonly version: string; readonly failure?: Failure };   // Failure is the one of src/preflight.ts
TESTED_VERSIONS: readonly string[]                                          // 2.1.356, 2.1.358
versionOf(claude: string): string                                           // a query: `unknown` when it gives none
untestedWarning(claude: string): string | undefined                         // a query
lastCheck(home: string): CliCheck | undefined                               // a query
checkCli(cli: Cli): Promise<void>                                           // a command: the check session, then the file
// changed, private in src/cli.ts
runPreflight(invocation: Invocation, home: string, project: Project): Promise<void>
// test/claude.ts
stubClaude(root, mode, fullId, pid?, version = '2.1.358'): string
keepCheck(home: string): void                                               // writes a pass on 2.1.358, by hand
answerBefore(claude: string, root: string, answers: Answers): string        // these commands print, the others reach the stub
```

Facts:

- craftory.ts passes `claude: 'claude'`: nothing to change there. A registered project implies that the home exists, since `projectAt` reads its record there and throws otherwise. `newStateDir` makes the `-runs` directory.
- The stub answers `--version` in its `sh` wrapper, before `exec`, and does not record the call. The recorded calls and the session numbers of the existing tests do not move. Tests that insert a line at the first `exec` of the wrapper still do.
- A launch whose last argument is the settings is the one of a check session. In a mode of `faithful`, the stub numbers it as any session: the first is `aaaaaaa1`.
- Each test reads the problem and the fix word for word. The text of `claude` goes through `printable`.
- `exited(undefined)` returns at once, and the resume would then start a copy. So the check waits for a listed `pid` and keeps it.
- Each session is stopped in a `finally`, by the id that its start answered: a copy is stopped too.
- `runPreflight` prints the other rows before the check: an error there hides none of them.
- `ready()` and `claudeOn()` of test/cli.test.ts rewrite the same stub file: the last call wins.

### TDD steps

RED, cycle 1, the check. Apply this diff, then run test/cli-check.test.ts. The file fails to load, since src/cli-check.ts does not exist. Its tests:

1. A sound CLI, and one whose first listing has no pid (`late`): launch with no prompt, stop, resume with no message, stop; the pass is kept; no journal.
2. `untrusted`: the text of `claude` is in the problem, and nothing is stopped.
3. Five faults of the listing: 40 looks, 9,750 ms of fake time, then the entry or `none` is in the problem.
4. `hookless`, `envless`, `resumed-hookless`, `resumed-envless`, `copying`: the failure is kept, each started session is stopped.
5. A process that lives on after its stop: the resume waits for its exit, in `late` too.
6. A pass replaces a kept failure, and each check has its own directory. No kept result: `undefined`.
7. The warning: none for the two tested versions, one line for 2.1.357 and for an unreadable version. A missing `claude` is `unknown`.

GUARD in the same diff: the changes of test/claude.ts and test/claude-stub.ts alone break no existing test, because no code of src asks for the version yet.

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index 40ca08e..357c866 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -1,6 +1,7 @@
 import { execFileSync } from 'node:child_process';
 import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
+import type { SessionSettings } from '../src/session-settings.ts';
 import { endTurn, stateDirIn, writeElection, writeStatus } from './session.ts';
 
 const [record = '', mode = '', fullId = '', pid = '', ...args] =
@@ -46,6 +47,19 @@ appendFileSync(
 // Modes `dirty`, `lost` and `crashed`: the same as `unmerged`, but a cleanup ends blocked, writes nothing, or dies.
 // Mode `refused`: the same as `unmerged`, for each session of an item.
 // Mode `forgotten`: the same as `faithful`, but the first session is no longer listed, and a stop of it fails.
+// The other modes are the same as `faithful`, but for a check session, which has no prompt.
+// Modes `hookless` and `envless`: its hooks do not run, or get no env. With `resumed-`, at its resume only.
+// Mode `late`: its first listing has no pid.
+// Mode `copying`: its resume starts a copy.
+const RESUMED = 'resumed-';
+const CHECKED = [
+  'hookless',
+  'envless',
+  'resumed-hookless',
+  'resumed-envless',
+  'late',
+  'copying',
+];
 const UNMERGED = ['unmerged', 'dirty', 'lost', 'crashed', 'refused'];
 const recorded = (): readonly (readonly string[])[] =>
   readFileSync(record, 'utf8')
@@ -70,7 +84,14 @@ const isStopped = (id: string): boolean => {
 const isCleanup = (launch: readonly string[]): boolean =>
   !launch.at(-1)?.startsWith(CRAFT_COMMAND);
 
+const isCheck = (launch: readonly string[]): boolean =>
+  launch.at(-2) === '--settings';
+
+const listings = (): number =>
+  recorded().filter(([command]) => command === 'agents').length;
+
 const hasProcess = (launch: readonly string[], id: string): boolean => {
+  if (mode === 'late' && listings() === 1) return false;
   if (mode === 'crashed' && isCleanup(launch)) return false;
   return !isStopped(id);
 };
@@ -84,6 +105,21 @@ const report = (launch: readonly string[]): void => {
   });
 };
 
+const startCheck = (launch: readonly string[], moment = ''): void => {
+  if (mode === `${moment}hookless`) return;
+  const { env, hooks }: SessionSettings = JSON.parse(launch.at(-1) ?? '');
+  for (const { command } of hooks.SessionStart?.[0]?.hooks ?? [])
+    execFileSync('/bin/sh', ['-c', command], {
+      env: mode === `${moment}envless` ? {} : env,
+    });
+};
+
+const resumeCheck = (launch: readonly string[], id: string): void => {
+  const isCopy = mode === 'copying';
+  process.stdout.write(`backgrounded · ${isCopy ? COPY_ID : id} · resumed\n`);
+  if (!isCopy) startCheck(launch, RESUMED);
+};
+
 const sessionAt = (launch: readonly string[], index: number): object => ({
   kind: 'background',
   id: idAt(index),
@@ -96,8 +132,12 @@ const sessionAt = (launch: readonly string[], index: number): object => ({
 const endResumed = (launches: readonly (readonly string[])[]): void => {
   const [, , resumedId = ''] = args;
   const id = resumedId.slice(0, SHORT_ID_LENGTH);
-  process.stdout.write(`backgrounded · ${id} · resumed\n`);
   const launch = launches.find((_, index) => idAt(index) === id) ?? [];
+  if (isCheck(launch)) {
+    resumeCheck(launch, id);
+    return;
+  }
+  process.stdout.write(`backgrounded · ${id} · resumed\n`);
   endTurn(launch, resumedId);
   if (isCleanup(launch)) report(launch);
   else
@@ -106,6 +146,10 @@ const endResumed = (launches: readonly (readonly string[])[]): void => {
 
 const endRunAt = (index: number): void => {
   process.stdout.write(`backgrounded · ${idAt(index)} · ${args[2]}\n`);
+  if (isCheck(args)) {
+    startCheck(args);
+    return;
+  }
   if (mode === 'working' && index === 0) return;
   endTurn(args, fullIdAt(index));
   if (isCleanup(args)) {
@@ -144,7 +188,14 @@ const faithful = (): void => {
 };
 
 if (
-  ['faithful', 'working', 'blocked', 'forgotten', ...UNMERGED].includes(mode)
+  [
+    'faithful',
+    'working',
+    'blocked',
+    'forgotten',
+    ...UNMERGED,
+    ...CHECKED,
+  ].includes(mode)
 ) {
   faithful();
   process.exit(0);
diff --git a/test/claude.ts b/test/claude.ts
index 98943b7..08857db 100644
--- a/test/claude.ts
+++ b/test/claude.ts
@@ -5,6 +5,7 @@ const STUB = join(import.meta.dirname, 'claude-stub.ts');
 const RECORD_FILE = 'calls';
 // Over the highest pid of macOS and of Linux: no process can have it.
 const NO_PROCESS = 99_999_999;
+const TESTED_VERSION = '2.1.358';
 
 export type Call = {
   readonly args: readonly string[];
@@ -21,33 +22,56 @@ export const stubClaude = (
   mode: string,
   fullId: string,
   pid = NO_PROCESS,
+  version = TESTED_VERSION,
 ): string => {
   const claude = join(root, 'claude');
   const record = join(root, RECORD_FILE);
   writeFileSync(
     claude,
-    `#!/bin/sh\nexec '${process.execPath}' '${STUB}' '${record}' '${mode}' '${fullId}' '${pid}' "$@"\n`,
+    `#!/bin/sh\n[ "$1" = --version ] && echo '${version} (Claude Code)' && exit 0\nexec '${process.execPath}' '${STUB}' '${record}' '${mode}' '${fullId}' '${pid}' "$@"\n`,
     { mode: 0o755 },
   );
   return claude;
 };
 
+// The result of a check that passed on the version of the stub: nothing is checked then.
+export const keepCheck = (home: string): void =>
+  writeFileSync(
+    join(home, 'cli-check.json'),
+    JSON.stringify({ version: TESTED_VERSION }),
+  );
+
+const clausesOf = (root: string, answers: Answers): readonly string[] =>
+  Object.entries(answers).map(([command, { text, status = 0 }]) => {
+    const answer = join(root, `${command}.answer`);
+    writeFileSync(answer, text);
+    return `${command}) cat '${answer}'; exit ${status};;`;
+  });
+
+// The commands of the answers print their text, the others go on to the stub.
+export const answerBefore = (
+  claude: string,
+  root: string,
+  answers: Answers,
+): string => {
+  const stub = readFileSync(claude, 'utf8');
+  const clauses = ['case "$1" in', ...clausesOf(root, answers), 'esac', 'exec'];
+  writeFileSync(
+    claude,
+    stub.replace('exec', () => clauses.join('\n')),
+  );
+  return claude;
+};
+
 // Each command prints the text given for it. One with no text fails, as a command that the CLI does not know.
 export const answerClaude = (root: string, answers: Answers): string => {
   const claude = join(root, 'claude');
-  const clauses = Object.entries(answers).map(
-    ([command, { text, status = 0 }]) => {
-      const answer = join(root, `${command}.answer`);
-      writeFileSync(answer, text);
-      return `${command}) cat '${answer}'; exit ${status};;`;
-    },
-  );
   const script = [
     '#!/bin/sh',
     `args=$(printf '"%s",' "$@")`,
     `printf '{"args":[%s],"cwd":"%s"}\\n' "\${args%,}" "$PWD" >> '${join(root, RECORD_FILE)}'`,
     'case "$1" in',
-    ...clauses,
+    ...clausesOf(root, answers),
     'esac',
     `echo "error: unknown command '$1'" >&2`,
     'exit 1',
diff --git a/test/cli-check.test.ts b/test/cli-check.test.ts
new file mode 100644
index 0000000..a504c63
--- /dev/null
+++ b/test/cli-check.test.ts
@@ -0,0 +1,289 @@
+import {
+  existsSync,
+  mkdirSync,
+  mkdtempSync,
+  readdirSync,
+  readFileSync,
+  realpathSync,
+  rmSync,
+  writeFileSync,
+} from 'node:fs';
+import { tmpdir } from 'node:os';
+import { join } from 'node:path';
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import {
+  type Cli,
+  checkCli,
+  lastCheck,
+  untestedWarning,
+  versionOf,
+} from '../src/cli-check.ts';
+import { calls, stubClaude } from './claude.ts';
+import { endProcess, startProcess } from './process.ts';
+import { nextPolls, toEnd } from './scene.ts';
+
+const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
+// The ids that the stub gives to its first session.
+const SHORT_ID = 'aaaaaaa1';
+const SESSION_ID = `${SHORT_ID}${FULL_ID.slice(8)}`;
+const COPY_ID = 'c0b1c0b1';
+const VERSION = '2.1.358';
+const INSTALL =
+  'install a tested version: claude install 2.1.358, or npm install -g @anthropic-ai/claude-code@2.1.358 when npm installed it; DISABLE_AUTOUPDATER=1 in the env of ~/.claude/settings.json keeps it';
+const NO_HOOK = {
+  problem: 'no hook ran in a background session',
+  fix: `remove allowManagedHooksOnly and disableAllHooks from the managed settings of this machine, or ${INSTALL}`,
+};
+const NO_ENV = {
+  problem: 'the env of the inline settings does not reach a session',
+  fix: INSTALL,
+};
+const LOST = {
+  problem: 'the settings of a session do not survive its resume',
+  fix: INSTALL,
+};
+const UNLISTED =
+  'claude agents does not show the name, sessionId and pid of a session';
+
+describe('the check of a CLI', () => {
+  let root: string;
+  let home: string;
+  let path: string;
+
+  const cliOn = (mode: string, pid?: number): Cli => ({
+    claude: stubClaude(root, mode, FULL_ID, pid),
+    home,
+    project: {
+      name: 'toy',
+      path,
+      backlog: 'BACKLOG.md',
+      engine: 'craft',
+      channel: 'remote-control',
+      policy: {},
+    },
+  });
+  // Forty looks at the listing are forty processes: a shell answers them faster than the stub.
+  const listing = (text: string): Cli => {
+    const cli = cliOn('faithful');
+    const answer = join(root, 'listing');
+    writeFileSync(answer, text);
+    const stub = readFileSync(cli.claude, 'utf8');
+    writeFileSync(
+      cli.claude,
+      stub.replace(
+        'exec',
+        () => `[ "$1" = agents ] && cat '${answer}' && exit 0\nexec`,
+      ),
+    );
+    return cli;
+  };
+  const commands = () =>
+    calls(root)
+      .map(({ args }) => args)
+      .filter(([command]) => command !== 'agents');
+  const stops = () =>
+    commands()
+      .filter(([command]) => command === 'stop')
+      .map(([, id]) => id);
+
+  beforeEach(() => {
+    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
+    home = join(root, 'home');
+    path = join(root, 'toy');
+    mkdirSync(home);
+    mkdirSync(path);
+    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
+  });
+
+  afterEach(() => {
+    vi.useRealTimers();
+    rmSync(root, { recursive: true, force: true });
+  });
+
+  it.each(['faithful', 'late'])(
+    'Given a sound CLI in mode %s, When it is checked, Then one session with no prompt is launched, stopped, resumed with no message and stopped, and the pass is kept',
+    async (mode) => {
+      // Arrange
+      const sut = checkCli;
+
+      // Act
+      const end = await toEnd(sut(cliOn(mode)));
+
+      // Assert
+      expect(end).toBe('ended');
+      expect(lastCheck(home)).toEqual({ version: VERSION });
+      expect(commands()).toEqual([
+        ['--bg', '--name', 'toy-check', '--settings', expect.any(String)],
+        ['stop', SHORT_ID],
+        ['--bg', '--resume', SESSION_ID],
+        ['stop', SHORT_ID],
+      ]);
+      expect(
+        calls(root).every(
+          ({ args, cwd }) => args[0] === 'agents' || cwd === path,
+        ),
+      ).toBe(true);
+      expect(existsSync(join(home, 'journal'))).toBe(false);
+    },
+  );
+
+  it('Given an untrusted checkout, When the CLI is checked, Then the failure holds the text of claude and no session is stopped', async () => {
+    // Arrange
+    const sut = checkCli;
+    const cli = cliOn('untrusted');
+
+    // Act
+    const end = await toEnd(sut(cli));
+
+    // Assert
+    const command = [cli.claude, ...(commands()[0] ?? [])].join(' ');
+    expect(end).toBe('ended');
+    expect(lastCheck(home)).toEqual({
+      version: VERSION,
+      failure: {
+        problem: `claude starts no background session: Command failed: ${command} Workspace not trusted. Run \`claude\` in ${path} once and accept the trust prompt, then retry.`,
+        fix: `do what this text says, or ${INSTALL}`,
+      },
+    });
+    expect(stops()).toEqual([]);
+  });
+
+  it.each([
+    { fault: 'nothing', text: '', shown: 'none' },
+    { fault: 'no entry of the session', text: '[]', shown: 'none' },
+    ...['name', 'sessionId', 'pid'].map((field) => {
+      const entry = { id: SHORT_ID, name: 'n', sessionId: SESSION_ID, pid: 1 };
+      const shown = JSON.stringify({ ...entry, [field]: undefined });
+      return { fault: `no ${field}`, text: `[${shown}]`, shown };
+    }),
+  ])(
+    'Given a listing that shows $fault, When the CLI is checked, Then it is looked at for ten seconds, the failure shows what was listed and the session is stopped',
+    async ({ text, shown }) => {
+      // Arrange
+      const sut = checkCli;
+      const started = sut(listing(text));
+
+      // Act
+      await vi.advanceTimersByTimeAsync(9749);
+      const before = lastCheck(home);
+      await vi.advanceTimersByTimeAsync(1);
+      await started;
+
+      // Assert
+      expect(before).toBeUndefined();
+      expect(lastCheck(home)).toEqual({
+        version: VERSION,
+        failure: { problem: `${UNLISTED}: ${shown}`, fix: INSTALL },
+      });
+      expect(stops()).toEqual([SHORT_ID]);
+    },
+  );
+
+  it.each([
+    { mode: 'hookless', failure: NO_HOOK, stopped: [SHORT_ID] },
+    { mode: 'envless', failure: NO_ENV, stopped: [SHORT_ID] },
+    { mode: 'resumed-hookless', failure: LOST, stopped: [SHORT_ID, SHORT_ID] },
+    { mode: 'resumed-envless', failure: LOST, stopped: [SHORT_ID, SHORT_ID] },
+    { mode: 'copying', failure: LOST, stopped: [SHORT_ID, COPY_ID] },
+  ])(
+    'Given a CLI in mode $mode, When it is checked, Then its failure is kept and each session that it started is stopped',
+    async ({ mode, failure, stopped }) => {
+      // Arrange
+      const sut = checkCli;
+
+      // Act
+      const end = await toEnd(sut(cliOn(mode)));
+
+      // Assert
+      expect(end).toBe('ended');
+      expect(lastCheck(home)).toEqual({ version: VERSION, failure });
+      expect(stops()).toEqual(stopped);
+    },
+  );
+
+  it.each(['faithful', 'late'])(
+    'Given a session in mode %s whose process lives on after its stop, When the CLI is checked, Then the resume waits for the exit',
+    async (mode) => {
+      // Arrange
+      const sut = checkCli;
+      const attached = startProcess();
+      const resumes = () =>
+        commands().filter(([, option]) => option === '--resume').length;
+
+      // Act
+      const started = sut(cliOn(mode, attached.pid));
+      await nextPolls(5);
+      const whileItLives = [stops().length, resumes()];
+      await endProcess(attached);
+      const end = await toEnd(started);
+
+      // Assert
+      expect(whileItLives).toEqual([1, 0]);
+      expect(end).toBe('ended');
+      expect(resumes()).toBe(1);
+    },
+  );
+
+  it('Given a kept failure, When a sound CLI is checked, Then the pass replaces it and each check has its own directory', async () => {
+    // Arrange
+    const sut = checkCli;
+    await toEnd(sut(cliOn('hookless')));
+
+    // Act
+    await toEnd(sut(cliOn('faithful')));
+
+    // Assert
+    expect(lastCheck(home)).toEqual({ version: VERSION });
+    expect(readdirSync(join(root, 'home-runs'))).toHaveLength(2);
+  });
+
+  it('Given a home with no kept result, When the last check is read, Then there is none', () => {
+    // Arrange
+    const sut = lastCheck;
+
+    // Act
+    const result = sut(home);
+
+    // Assert
+    expect(result).toBeUndefined();
+  });
+
+  it.each([
+    { version: '2.1.356', warning: undefined },
+    { version: '2.1.358', warning: undefined },
+    {
+      version: '2.1.357',
+      warning:
+        'claude 2.1.357 is not a version craftory was tested on: 2.1.356, 2.1.358',
+    },
+    {
+      version: 'a CLI',
+      warning:
+        'claude unknown is not a version craftory was tested on: 2.1.356, 2.1.358',
+    },
+  ])(
+    'Given a CLI that answers the version $version, When it is compared with the tested ones, Then the warning is $warning',
+    ({ version, warning }) => {
+      // Arrange
+      const sut = untestedWarning;
+      const claude = stubClaude(root, 'faithful', FULL_ID, undefined, version);
+
+      // Act
+      const result = sut(claude);
+
+      // Assert
+      expect(result).toBe(warning);
+    },
+  );
+
+  it('Given a missing claude, When its version is read, Then it is unknown', () => {
+    // Arrange
+    const sut = versionOf;
+
+    // Act
+    const version = sut(join(root, 'missing'));
+
+    // Assert
+    expect(version).toBe('unknown');
+  });
+});
```

GREEN, cycle 1. Apply this diff, then run test/cli-check.test.ts again: all pass.

```diff
diff --git a/src/cli-check.ts b/src/cli-check.ts
new file mode 100644
index 0000000..8b49e60
--- /dev/null
+++ b/src/cli-check.ts
@@ -0,0 +1,195 @@
+import { spawnSync } from 'node:child_process';
+import { existsSync, readFileSync, writeFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { delay } from './delay.ts';
+import type { Failure } from './preflight.ts';
+import { printable } from './printable.ts';
+import { exited } from './processes.ts';
+import type { Project } from './registry.ts';
+import {
+  background,
+  endSession,
+  type ListedSession,
+  listedAs,
+} from './session-host.ts';
+import { probeSettings } from './session-settings.ts';
+import { newStateDir } from './state-dir.ts';
+
+export type Cli = {
+  readonly claude: string;
+  readonly home: string;
+  readonly project: Project;
+};
+
+export type CliCheck = { readonly version: string; readonly failure?: Failure };
+
+type Launched = { readonly fullId: string; readonly pid: number };
+
+const LAST_TESTED = '2.1.358';
+// On each one, a session was seen to launch, to be listed, to run its hooks with its settings, and to keep them over a resume.
+export const TESTED_VERSIONS: readonly string[] = ['2.1.356', LAST_TESTED];
+const VERSION = /^\d+\.\d+\.\d+/;
+const UNKNOWN_VERSION = 'unknown';
+const CHECK_FILE = 'cli-check.json';
+const SEEN_FILE = 'seen';
+const PURPOSE = 'check';
+const LINE_END = '\n';
+const LOOKS = 40;
+const LOOK_INTERVAL_MS = 250;
+const INSTALL = `install a tested version: claude install ${LAST_TESTED}, or npm install -g @anthropic-ai/claude-code@${LAST_TESTED} when npm installed it; DISABLE_AUTOUPDATER=1 in the env of ~/.claude/settings.json keeps it`;
+const NO_HOOK: Failure = {
+  problem: 'no hook ran in a background session',
+  fix: `remove allowManagedHooksOnly and disableAllHooks from the managed settings of this machine, or ${INSTALL}`,
+};
+const NO_ENV: Failure = {
+  problem: 'the env of the inline settings does not reach a session',
+  fix: INSTALL,
+};
+const LOST_BY_RESUME: Failure = {
+  problem: 'the settings of a session do not survive its resume',
+  fix: INSTALL,
+};
+
+export const versionOf = (claude: string): string => {
+  const { stdout } = spawnSync(claude, ['--version'], { encoding: 'utf8' });
+  return VERSION.exec(stdout ?? '')?.[0] ?? UNKNOWN_VERSION;
+};
+
+export const untestedWarning = (claude: string): string | undefined => {
+  const version = versionOf(claude);
+  if (TESTED_VERSIONS.includes(version)) return undefined;
+  return `claude ${version} is not a version craftory was tested on: ${TESTED_VERSIONS.join(', ')}`;
+};
+
+const checkPath = (home: string): string => join(home, CHECK_FILE);
+
+export const lastCheck = (home: string): CliCheck | undefined => {
+  const file = checkPath(home);
+  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
+};
+
+const lookUntil = async <Seen>(
+  look: () => Seen,
+  isEnough: (seen: Seen) => boolean,
+): Promise<Seen> => {
+  let seen = look();
+  for (let looks = 1; looks < LOOKS && !isEnough(seen); looks += 1) {
+    await delay(LOOK_INTERVAL_MS);
+    seen = look();
+  }
+  return seen;
+};
+
+// The hook of the session adds one line at each of its starts.
+const startsIn = (directory: string): readonly string[] => {
+  const file = join(directory, SEEN_FILE);
+  if (!existsSync(file)) return [];
+  return readFileSync(file, 'utf8').split(LINE_END).slice(0, -1);
+};
+
+const startsUpTo = (
+  count: number,
+  directory: string,
+): Promise<readonly string[]> =>
+  lookUntil(
+    () => startsIn(directory),
+    ({ length }) => length >= count,
+  );
+
+const launchedFrom = (
+  entry: ListedSession | undefined,
+): Launched | undefined => {
+  const { name, sessionId, pid } = entry ?? {};
+  if (!name || !sessionId || !pid) return undefined;
+  return { fullId: sessionId, pid };
+};
+
+const lookAtListing = async (
+  claude: string,
+  shortId: string,
+): Promise<Launched | Failure> => {
+  // Just after a launch, the entry has no pid yet.
+  const entry = await lookUntil(
+    () => listedAs(claude, shortId),
+    (seen) => launchedFrom(seen) !== undefined,
+  );
+  const shown = entry === undefined ? 'none' : JSON.stringify(entry);
+  const problem = `claude agents does not show the name, sessionId and pid of a session: ${printable(shown)}`;
+  return launchedFrom(entry) ?? { problem, fix: INSTALL };
+};
+
+const lookAtLaunch = async (
+  claude: string,
+  shortId: string,
+  directory: string,
+): Promise<Launched | Failure> => {
+  const listed = await lookAtListing(claude, shortId);
+  if ('problem' in listed) return listed;
+  const [first] = await startsUpTo(1, directory);
+  if (first === undefined) return NO_HOOK;
+  return first === directory ? listed : NO_ENV;
+};
+
+const lookAtResume = async (
+  directory: string,
+): Promise<Failure | undefined> => {
+  const [, second] = await startsUpTo(2, directory);
+  return second === directory ? undefined : LOST_BY_RESUME;
+};
+
+const launch = (
+  { claude, project }: Cli,
+  directory: string,
+): string | Failure => {
+  const settings = probeSettings(directory, join(directory, SEEN_FILE));
+  const name = `${project.name}-${PURPOSE}`;
+  // No prompt: the session waits for one, and never calls the model.
+  const args = ['--name', name, '--settings', JSON.stringify(settings)];
+  try {
+    return background(claude, project.path, args);
+  } catch (error) {
+    const { message } = error as Error;
+    const problem = `claude starts no background session: ${printable(message)}`;
+    return { problem, fix: `do what this text says, or ${INSTALL}` };
+  }
+};
+
+const thenStopped = async <Seen>(
+  { claude, project }: Cli,
+  shortId: string,
+  look: () => Promise<Seen>,
+): Promise<Seen> => {
+  try {
+    return await look();
+  } finally {
+    endSession(claude, project.path, shortId);
+  }
+};
+
+const probe = async (
+  cli: Cli,
+  directory: string,
+): Promise<Failure | undefined> => {
+  const { claude, project } = cli;
+  const shortId = launch(cli, directory);
+  if (typeof shortId !== 'string') return shortId;
+  const first = await thenStopped(cli, shortId, () =>
+    lookAtLaunch(claude, shortId, directory),
+  );
+  if ('problem' in first) return first;
+  // Resumed before its process has exited, the session would start a copy.
+  await exited(first.pid);
+  const resumed = background(claude, project.path, ['--resume', first.fullId]);
+  return thenStopped(cli, resumed, async () =>
+    resumed === shortId ? lookAtResume(directory) : LOST_BY_RESUME,
+  );
+};
+
+export const checkCli = async (cli: Cli): Promise<void> => {
+  const { claude, home } = cli;
+  // Read first: an update during the check is then seen at the next launch.
+  const version = versionOf(claude);
+  const failure = await probe(cli, newStateDir(home));
+  const check: CliCheck = { version, ...(failure && { failure }) };
+  writeFileSync(checkPath(home), JSON.stringify(check));
+};
```

RED, cycle 2, `preflight`. Apply this diff, then run `npx vitest run test/cli.test.ts -t preflight`. Three tests fail, because `runPreflight` starts no session and reads no version:

1. A sound project prints nothing, and `cli-check.json` is written: the file is missing.
2. Version 2.1.357 prints one line and exits 0: nothing is printed.
3. A kept pass, a refused push and `copying`: the count is 1 and not 2.

GUARD: the other tests of `preflight` in this diff only change their stub, and pass before and after.

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 62fdb8f..772983f 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -20,7 +20,13 @@ import { appendEvent, readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { readProjects, registerProject } from '../src/registry.ts';
 import { createStateDir } from '../src/state-dir.ts';
-import { type Answers, answerClaude, calls, stubClaude } from './claude.ts';
+import {
+  type Answers,
+  answerBefore,
+  calls,
+  keepCheck,
+  stubClaude,
+} from './claude.ts';
 import { refuseGh, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { APPROVALS, promptOf } from './scene.ts';
@@ -1996,13 +2002,26 @@ describe('craftory', () => {
       };
     };
 
-    const ready = (): Invocation => ({
+    const claudeOn = (mode: string, version?: string): string =>
+      answerBefore(
+        stubClaude(root, mode, FULL_ID, undefined, version),
+        root,
+        answers(),
+      );
+
+    const ready = (mode = 'faithful', version?: string): Invocation => ({
       ...invocation('preflight'),
-      claude: answerClaude(root, answers()),
+      claude: claudeOn(mode, version),
     });
 
     const preflight = (): Promise<void> => craftory(ready());
 
+    const contents = () =>
+      readdirSync(home, { recursive: true, encoding: 'utf8' })
+        .map((name) => join(home, name))
+        .filter((file) => statSync(file).isFile())
+        .map((file) => [file, readFileSync(file, 'utf8')]);
+
     const writeManifest = (...lines: readonly string[]): void => {
       mkdirSync(join(checkout, '.claude'));
       writeFileSync(join(checkout, '.claude/workflow.md'), lines.join('\n'));
@@ -2031,16 +2050,11 @@ describe('craftory', () => {
       ]);
     });
 
-    it('Given a sound project, When preflight runs, Then nothing is printed and nothing is written in the home', async () => {
+    it('Given a sound project, When preflight runs, Then nothing is printed and only the result of the CLI check is written in the home', async () => {
       // Arrange
       const sut = preflight;
       writeManifest(...DECLARATION.slice(1));
       await invoke(...INIT);
-      const contents = () =>
-        readdirSync(home, { recursive: true, encoding: 'utf8' })
-          .map((name) => join(home, name))
-          .filter((file) => statSync(file).isFile())
-          .map((file) => [file, readFileSync(file, 'utf8')]);
       const before = contents();
       print.mockClear();
 
@@ -2049,7 +2063,57 @@ describe('craftory', () => {
 
       // Assert
       expect(print).not.toHaveBeenCalled();
-      expect(contents()).toEqual(before);
+      expect(contents().sort()).toEqual(
+        [
+          ...before,
+          [join(home, 'cli-check.json'), '{"version":"2.1.358"}'],
+        ].sort(),
+      );
+    });
+
+    it('Given a CLI version that is not a tested one and a sound project, When preflight runs, Then one line says so', async () => {
+      // Arrange
+      const sut = craftory;
+      writeManifest(...DECLARATION.slice(1));
+      await invoke(...INIT);
+      print.mockClear();
+
+      // Act
+      await sut(ready('faithful', '2.1.357'));
+
+      // Assert
+      expect(print.mock.calls).toEqual([
+        [
+          'claude 2.1.357 is not a version craftory was tested on: 2.1.356, 2.1.358',
+        ],
+      ]);
+    });
+
+    it('Given a kept pass, a refused push and a CLI that loses the settings of a session, When preflight runs, Then the lost settings are one more row and the failure replaces the pass', async () => {
+      // Arrange
+      const sut = craftory;
+      writeManifest(...DECLARATION.slice(1));
+      await invoke(...INIT);
+      await invoke('policy', 'push=never');
+      keepCheck(home);
+      print.mockClear();
+      const problem = 'the settings of a session do not survive its resume';
+      const fix =
+        'install a tested version: claude install 2.1.358, or npm install -g @anthropic-ai/claude-code@2.1.358 when npm installed it; DISABLE_AUTOUPDATER=1 in the env of ~/.claude/settings.json keeps it';
+
+      // Act / Assert
+      await expect(sut(ready('copying'))).rejects.toThrow(
+        new Error('preflight: failed checks: 2'),
+      );
+      expect(print.mock.calls).toEqual([
+        ['craftory needs push approved, or no pull request can exist'],
+        ['  fix: craftory policy push=always, and answer yes at a terminal'],
+        [problem],
+        [`  fix: ${fix}`],
+      ]);
+      expect(
+        JSON.parse(readFileSync(join(home, 'cli-check.json'), 'utf8')),
+      ).toEqual({ version: '2.1.358', failure: { problem, fix } });
     });
 
     it('Given a refusal of gh that holds control characters, When preflight runs, Then the problem is printed on one line with none', async () => {
@@ -2083,7 +2147,7 @@ describe('craftory', () => {
         readFromFolder: `/${RAW}`,
       };
       const sound = ready();
-      const claude = answerClaude(root, {
+      const claude = answerBefore(stubClaude(root, 'faithful', FULL_ID), root, {
         ...answers(),
         plugin: { text: JSON.stringify([entry]) },
       });
@@ -2102,7 +2166,7 @@ describe('craftory', () => {
       const sut = runEntry;
       writeManifest(...DECLARATION.slice(1));
       sut(...INIT);
-      answerClaude(root, answers());
+      claudeOn('faithful');
       stubGh(root);
 
       // Act
```

GREEN, cycle 2:

```diff
diff --git a/src/cli.ts b/src/cli.ts
index bde688f..4dec5d4 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -22,6 +22,7 @@ import {
   tokensFrom,
   widenedCaps,
 } from './caps.ts';
+import { checkCli, lastCheck, untestedWarning } from './cli-check.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { pendingEstimate } from './estimate.ts';
 import {
@@ -241,14 +242,21 @@ const showFailure = ({ problem, fix, lines = [] }: Failure): void => {
   for (const line of lines) console.log(line);
 };
 
-const runPreflight = (
+const runPreflight = async (
   { claude, gh, node }: Invocation,
+  home: string,
   project: Project,
-): void => {
+): Promise<void> => {
+  const warning = untestedWarning(claude);
+  if (warning !== undefined) console.log(warning);
   const failures = failuresOf({ claude, gh, node, project });
   for (const failure of failures) showFailure(failure);
-  if (failures.length > 0)
-    throw new Error(`preflight: failed checks: ${failures.length}`);
+  // Last: it takes seconds, and an error there hides none of the rows above.
+  await checkCli({ claude, home, project });
+  const failure = lastCheck(home)?.failure;
+  if (failure !== undefined) showFailure(failure);
+  const count = failures.length + (failure === undefined ? 0 : 1);
+  if (count > 0) throw new Error(`preflight: failed checks: ${count}`);
 };
 
 const homeOf = ({ userHome }: Invocation): string =>
@@ -410,6 +418,6 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
   if (words.join(WORD_SEPARATOR) === BACKLOG_LINT)
     return lintBacklog(projectAt(home, directory));
   if (words.join(WORD_SEPARATOR) === PREFLIGHT)
-    return runPreflight(invocation, projectAt(home, directory));
+    return runPreflight(invocation, home, projectAt(home, directory));
   throw new Error(USAGE);
 };
```

REFACTOR. None.

### Gate

`npx vitest run test/cli-check.test.ts test/cli.test.ts test/preflight.test.ts & t=$!; npm run typecheck & c=$!; npm run lint & l=$!; s=0; for p in $t $c $l; do wait $p || s=1; done; [ $s = 0 ]`

### Commit

`feat: check in preflight that the CLI runs hooks and keeps their settings over a resume`

## Part 3 — Start checks its CLI before each item

### Context

- `src/cli-check.ts`: `hasPassed`.
- `src/start.ts`: `refuseFailingCli`, called first in each turn of the loop of `buildFrom`; `tellUntested`, called in `build` just before `launchCraft`.
- `test/cli-check.test.ts`: a `describe('a start that checks its CLI')`.
- `test/scene.ts`: `keepCheck` once the home is made; `answerAs` takes a version; `cleanups()` leaves out a check session.
- `test/cli.test.ts`: the home and a kept pass in `beforeEach`.
- `test/hand-off.test.ts`: `keepCheck`, and its two hand-written scripts answer `--version`.

Six more test files get one call of `keepCheck` and its import, nothing else: test/start.test.ts, test/loop.test.ts, test/parallel.test.ts, test/pause.test.ts, test/restart.test.ts, test/retry.test.ts.
That is over six files, on purpose: once `start` checks, each test that calls it needs a kept pass, so they land together or the tree is red.

```ts
// new, src/cli-check.ts
hasPassed(claude: string, home: string): boolean                 // a query: a kept pass on the installed version
// new, private in src/start.ts
refuseFailingCli(run: Start): Promise<void>                      // tells the halted state, then throws
tellUntested(run: Start): void
```

Facts:

- An unreadable version is `unknown` each time. `hasPassed` is then always false: a pass kept for `unknown` is not reused, and `start` warns and checks before each launch.
- The check takes seconds. After it, `offerOf` and `refuseToLaunch` read the journal again: `refuseToLaunch` calls `refuseBuilding`, which starts with `refuseReplaced`, then `refuseHeldBack`. That is why the check comes first in the turn, never between `refuseToLaunch` and `build`.
- `tell` prints and journals one `state` line. No `halted` event is written, and `heldState` does not read `state` lines: nothing locks the project.
- A live run is adopted before any check: `adopt` does not change here.
- With a kept pass, nothing is awaited but a resolved promise: the tests that advance the clock by 0 ms still see the launch.
- Three tests of `init` in test/cli.test.ts said that no `.craftory` exists after a refusal. The home is there now, so they say that it holds `cli-check.json` only.

### TDD steps

RED. Apply this diff, then run test/cli-check.test.ts. The new tests fail because `start` never checks and never warns:

1. Five rows, one fault for each check (`untrusted`, a listing with no entry, `hookless`, `envless`, `copying`): the items are built, and no failure is kept. Wanted: the throw, one `state` line `halted` with the fix, no `launch` line.
2. Version 2.1.359, sound: no check session runs. Wanted: one check, three warnings, three launches.
3. A tested version, two starts: no check session runs. Wanted: one check in all, no warning.
4. An unreadable version and a pass kept for `unknown`: no check session runs. Wanted: three, one before each launch.
5. A failed check, then a sound CLI: the first start ends well instead of throwing.
6. A CLI that updates itself while T-001 is built, then runs no hook: T-002 is launched. Wanted: T-001 done, then the throw.
7. Two rows, a newer start and a pause that come during the check: with no check they come during the stop of T-001, which is launched already.

GUARD: the other test files of this diff pass before and after. Before, the kept pass is a file that nothing reads.

```diff
diff --git a/test/cli-check.test.ts b/test/cli-check.test.ts
index a504c63..7c63a1e 100644
--- a/test/cli-check.test.ts
+++ b/test/cli-check.test.ts
@@ -18,9 +18,18 @@ import {
   untestedWarning,
   versionOf,
 } from '../src/cli-check.ts';
+import { start } from '../src/start.ts';
 import { calls, stubClaude } from './claude.ts';
 import { endProcess, startProcess } from './process.ts';
-import { nextPolls, toEnd } from './scene.ts';
+import {
+  nextPolls,
+  openScene,
+  PULL_REQUEST,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
+import { endTurn, writeStatus } from './session.ts';
 
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
 // The ids that the stub gives to its first session.
@@ -45,6 +54,20 @@ const LOST = {
 const UNLISTED =
   'claude agents does not show the name, sessionId and pid of a session';
 
+// Forty looks at the listing are forty processes: a shell answers them faster than the stub.
+const answerListing = (root: string, claude: string, text: string): void => {
+  const answer = join(root, 'listing');
+  writeFileSync(answer, text);
+  const stub = readFileSync(claude, 'utf8');
+  writeFileSync(
+    claude,
+    stub.replace(
+      'exec',
+      () => `[ "$1" = agents ] && cat '${answer}' && exit 0\nexec`,
+    ),
+  );
+};
+
 describe('the check of a CLI', () => {
   let root: string;
   let home: string;
@@ -62,19 +85,9 @@ describe('the check of a CLI', () => {
       policy: {},
     },
   });
-  // Forty looks at the listing are forty processes: a shell answers them faster than the stub.
   const listing = (text: string): Cli => {
     const cli = cliOn('faithful');
-    const answer = join(root, 'listing');
-    writeFileSync(answer, text);
-    const stub = readFileSync(cli.claude, 'utf8');
-    writeFileSync(
-      cli.claude,
-      stub.replace(
-        'exec',
-        () => `[ "$1" = agents ] && cat '${answer}' && exit 0\nexec`,
-      ),
-    );
+    answerListing(root, cli.claude, text);
     return cli;
   };
   const commands = () =>
@@ -287,3 +300,191 @@ describe('the check of a CLI', () => {
     expect(version).toBe('unknown');
   });
 });
+
+describe('a start that checks its CLI', () => {
+  const NEXT_VERSION = '2.1.359';
+  const UNTESTED =
+    'claude 2.1.359 is not a version craftory was tested on: 2.1.356, 2.1.358';
+  let scene: Scene;
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const openUnchecked = (mode: string): void => {
+    scene = openScene(mode);
+    rmSync(join(scene.home, 'cli-check.json'));
+  };
+  const checks = () =>
+    calls(scene.root).filter(({ args }) => args[2] === 'toy-check').length;
+  const launches = () =>
+    ['T-001', 'T-002', 'T-003'].map((item) => scene.launchesOf(item).length);
+  const warnings = () => scene.printed().filter((line) => line === UNTESTED);
+
+  it.each([
+    {
+      fault: 'launches no session',
+      mode: 'untrusted',
+      problem: 'claude starts no background session: Command failed: ',
+      fix: `do what this text says, or ${INSTALL}`,
+    },
+    {
+      fault: 'lists no session',
+      mode: 'faithful',
+      listed: '[]',
+      problem: `${UNLISTED}: none`,
+      fix: INSTALL,
+    },
+    { fault: 'runs no hook', mode: 'hookless', ...NO_HOOK },
+    { fault: 'gives no env to a hook', mode: 'envless', ...NO_ENV },
+    { fault: 'resumes a session as a copy', mode: 'copying', ...LOST },
+  ])(
+    'Given a CLI that $fault, When start is called, Then it throws the problem, tells the project as halted with the fix and launches no item',
+    async ({ mode, listed, problem, fix }) => {
+      // Arrange
+      const sut = start;
+      openUnchecked(mode);
+      if (listed) answerListing(scene.root, scene.run.claude, listed);
+
+      // Act
+      const end = await toEnd(sut(scene.run));
+
+      // Assert
+      const failure = lastCheck(scene.home)?.failure;
+      const reason = `claude 2.1.358: ${failure?.problem}`;
+      expect(failure?.problem).toContain(problem);
+      expect(end).toBe(`toy is halted: ${reason}`);
+      expect(scene.kinds().slice(3)).toEqual(['start', 'state']);
+      expect(scene.journal().at(-1)).toMatchObject({
+        state: 'halted',
+        reason,
+        endedBy: fix,
+      });
+      expect(scene.printed()).toEqual([
+        `toy is halted: ${reason}\n  ends with: ${fix}`,
+      ]);
+      expect(launches()).toEqual([0, 0, 0]);
+    },
+  );
+
+  it('Given a sound CLI whose version is not a tested one, When start builds three items, Then it is checked once, and a warning comes before each launch', async () => {
+    // Arrange
+    const sut = start;
+    openUnchecked('faithful');
+    scene.answerAs('faithful', NEXT_VERSION);
+
+    // Act
+    const end = await toEnd(sut(scene.run));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(launches()).toEqual([1, 1, 1]);
+    expect(checks()).toBe(1);
+    expect(warnings()).toHaveLength(3);
+  });
+
+  it('Given a sound CLI whose version is a tested one, When start is called twice, Then the second start checks nothing and no warning is printed', async () => {
+    // Arrange
+    const sut = start;
+    openUnchecked('faithful');
+    await toEnd(sut(scene.run));
+
+    // Act
+    const end = await toEnd(sut({ ...scene.run, item: 'T-001' }));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(launches()).toEqual([2, 1, 1]);
+    expect(checks()).toBe(1);
+    expect(scene.printed()).not.toContainEqual(
+      expect.stringContaining('is not a version'),
+    );
+  });
+
+  it('Given a CLI whose version cannot be read and a pass kept for such a CLI, When start builds three items, Then the CLI is checked again before each launch', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('faithful');
+    writeFileSync(
+      join(scene.home, 'cli-check.json'),
+      JSON.stringify({ version: 'unknown' }),
+    );
+    scene.answerAs('faithful', 'a CLI');
+
+    // Act
+    const end = await toEnd(sut(scene.run));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(launches()).toEqual([1, 1, 1]);
+    expect(checks()).toBe(3);
+  });
+
+  it('Given a start refused by a failed check, When the CLI is sound at the next start, Then it is checked again and the items are built', async () => {
+    // Arrange
+    const sut = start;
+    openUnchecked('hookless');
+    const refused = await toEnd(sut(scene.run));
+    scene.answerAs('faithful');
+
+    // Act
+    const end = await toEnd(sut(scene.run));
+
+    // Assert
+    expect(refused).toContain('toy is halted');
+    expect(end).toBe('ended');
+    expect(checks()).toBe(2);
+    expect(launches()).toEqual([1, 1, 1]);
+  });
+
+  it('Given a CLI that updates itself while an item is built and runs no hook any more, When the item ends, Then it is done and the next item is not launched', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('working');
+    const started = sut(scene.run);
+    started.catch(() => undefined);
+    await nextPolls(1);
+    const launch = scene.launchesOf('T-001')[0] ?? [];
+    scene.answerAs('hookless', NEXT_VERSION);
+
+    // Act
+    endTurn(launch, sessionIdOf(1));
+    writeStatus(launch, `FINISHED ${PULL_REQUEST}\n`);
+    const end = await toEnd(started);
+
+    // Assert
+    expect(end).toBe(
+      'toy is halted: claude 2.1.359: no hook ran in a background session',
+    );
+    expect(scene.kinds()).toContain('done');
+    expect(launches()).toEqual([1, 0, 0]);
+  });
+
+  it.each([
+    {
+      event: 'a newer start',
+      kind: 'start' as const,
+      end: 'a newer craftory start took over toy',
+    },
+    {
+      event: 'a pause',
+      kind: 'pause' as const,
+      end: 'craftory pause came before the launch of T-001: craftory start goes on',
+    },
+  ])(
+    'Given $event that comes during the check, When the check has passed, Then the item is not launched',
+    async ({ kind, end }) => {
+      // Arrange
+      const sut = start;
+      openUnchecked('faithful');
+      scene.meanwhile('stop', { kind, path: scene.path, origin: 'cli' });
+
+      // Act
+      const result = await toEnd(sut(scene.run));
+
+      // Assert
+      expect(result).toBe(end);
+      expect(launches()).toEqual([0, 0, 0]);
+    },
+  );
+});
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 772983f..c39a460 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -157,6 +157,8 @@ describe('craftory', () => {
     publish(author, 'BACKLOG.md', '- [x] **T-000** Ticked\n');
     git(root, 'clone', remoteIn(root), checkout);
     print = vi.spyOn(console, 'log').mockReturnValue(undefined);
+    mkdirSync(home);
+    keepCheck(home);
   });
 
   afterEach(() => {
@@ -262,7 +264,7 @@ describe('craftory', () => {
           sut({ ...invocation('init', ...flags), output }),
         ).rejects.toThrow(message);
         expect(output.read()).toBeNull();
-        expect(readdirSync(root)).not.toContain('.craftory');
+        expect(readdirSync(home)).toEqual(['cli-check.json']);
       },
     );
 
@@ -299,7 +301,7 @@ describe('craftory', () => {
       await expect(
         sut({ ...invocation('init'), input, output }),
       ).rejects.toThrow('not registered: craftory needs propose approved');
-      expect(readdirSync(root)).not.toContain('.craftory');
+      expect(readdirSync(home)).toEqual(['cli-check.json']);
     });
 
     it('Given a terminal and the two required approvals, When the owner cancels a question, Then it throws and registers nothing', async () => {
@@ -313,7 +315,7 @@ describe('craftory', () => {
       await expect(
         sut({ ...invocation(...INIT), input, output }),
       ).rejects.toThrow('Aborted');
-      expect(readdirSync(root)).not.toContain('.craftory');
+      expect(readdirSync(home)).toEqual(['cli-check.json']);
     });
 
     it.each(NOT_YES)(
@@ -2055,6 +2057,7 @@ describe('craftory', () => {
       const sut = preflight;
       writeManifest(...DECLARATION.slice(1));
       await invoke(...INIT);
+      rmSync(join(home, 'cli-check.json'));
       const before = contents();
       print.mockClear();
 
diff --git a/test/hand-off.test.ts b/test/hand-off.test.ts
index e8d8273..958a2d9 100644
--- a/test/hand-off.test.ts
+++ b/test/hand-off.test.ts
@@ -15,7 +15,7 @@ import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { type Start, start } from '../src/start.ts';
-import { calls, stubClaude } from './claude.ts';
+import { calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { startProcess } from './process.ts';
@@ -105,6 +105,9 @@ const CLOSINGS = [
   },
 ];
 
+// A script in the place of claude, sound for the version of the kept check.
+const VERSIONED = '#!/bin/sh\n[ "$1" = --version ] && echo 2.1.358 && exit 0\n';
+
 describe('a hand-off', () => {
   let root: string;
   let home: string;
@@ -159,7 +162,7 @@ describe('a hand-off', () => {
     );
     writeFileSync(
       command,
-      `#!/bin/sh\ncat '${lines}' >> '${join(home, 'journal')}'\n: > '${lines}'\necho '${answer}'\n`,
+      `${VERSIONED}cat '${lines}' >> '${join(home, 'journal')}'\n: > '${lines}'\necho '${answer}'\n`,
     );
   };
   // A kill can make `claude stop` run again: a stop right after the same stop counts once.
@@ -190,6 +193,7 @@ describe('a hand-off', () => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     home = join(root, 'home');
     mkdirSync(home);
+    keepCheck(home);
     publish(
       createAuthor(root, 'main'),
       'BACKLOG.md',
@@ -300,7 +304,7 @@ describe('a hand-off', () => {
     const list = (listing: string) =>
       writeFileSync(
         run.claude,
-        `#!/bin/sh\necho "$1" >> '${join(root, 'commands')}'\n[ "$1" = agents ] && cat <<'EOF'\n${listing}\nEOF\n`,
+        `${VERSIONED}echo "$1" >> '${join(root, 'commands')}'\n[ "$1" = agents ] && cat <<'EOF'\n${listing}\nEOF\n`,
       );
     const commands = () =>
       readFileSync(join(root, 'commands'), 'utf8').trimEnd().split('\n');
diff --git a/test/loop.test.ts b/test/loop.test.ts
index a99eb0e..2355085 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -11,7 +11,7 @@ import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { appendEvent, readJournal } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { type Start, start } from '../src/start.ts';
-import { calls, stubClaude } from './claude.ts';
+import { calls, keepCheck, stubClaude } from './claude.ts';
 import { breakGh, ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
@@ -116,6 +116,7 @@ describe('the loop', () => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     home = join(root, 'home');
     mkdirSync(home);
+    keepCheck(home);
     author = createAuthor(root, 'main');
     publishTicked();
     const path = join(root, 'toy');
diff --git a/test/parallel.test.ts b/test/parallel.test.ts
index 5f3fadf..afea19d 100644
--- a/test/parallel.test.ts
+++ b/test/parallel.test.ts
@@ -11,7 +11,7 @@ import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { appendEvent, readJournal } from '../src/journal.ts';
 import { type Start, start } from '../src/start.ts';
-import { calls, stubClaude } from './claude.ts';
+import { calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { APPROVALS, CAPS, promptOf } from './scene.ts';
@@ -103,6 +103,7 @@ describe('several projects in one home', () => {
   beforeEach(() => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     mkdirSync(join(root, 'home'));
+    keepCheck(join(root, 'home'));
     journal = join(root, 'home', 'journal');
     toy = createSite(root, 'toy', TOY_ID);
     other = createSite(root, 'other', OTHER_ID);
diff --git a/test/pause.test.ts b/test/pause.test.ts
index 22fa345..d590880 100644
--- a/test/pause.test.ts
+++ b/test/pause.test.ts
@@ -18,7 +18,7 @@ import { cutRun } from '../src/pause.ts';
 import type { Project } from '../src/registry.ts';
 import { start } from '../src/start.ts';
 import { createStateDir } from '../src/state-dir.ts';
-import { calls, stubClaude } from './claude.ts';
+import { calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
@@ -65,6 +65,7 @@ describe('cutRun', () => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     home = join(root, 'home');
     mkdirSync(home);
+    keepCheck(home);
     mkdirSync(runsPath(home));
     project = projectIn('toy');
     vi.spyOn(console, 'log').mockReturnValue();
diff --git a/test/restart.test.ts b/test/restart.test.ts
index a96c51a..41ecc9a 100644
--- a/test/restart.test.ts
+++ b/test/restart.test.ts
@@ -12,7 +12,7 @@ import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { type Start, start } from '../src/start.ts';
-import { calls, stubClaude } from './claude.ts';
+import { calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { APPROVALS, CAPS, promptOf } from './scene.ts';
@@ -96,6 +96,7 @@ describe('a restart', () => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     home = join(root, 'home');
     mkdirSync(home);
+    keepCheck(home);
     publish(
       createAuthor(root, 'main'),
       'BACKLOG.md',
diff --git a/test/retry.test.ts b/test/retry.test.ts
index 47024f7..222af6c 100644
--- a/test/retry.test.ts
+++ b/test/retry.test.ts
@@ -13,7 +13,7 @@ import type * as Journal from '../src/journal.ts';
 import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { type Start, start } from '../src/start.ts';
-import { calls, stubClaude } from './claude.ts';
+import { calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
@@ -165,6 +165,7 @@ describe('a retry', () => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
     home = join(root, 'home');
     mkdirSync(home);
+    keepCheck(home);
     publish(
       createAuthor(root, 'main'),
       'BACKLOG.md',
diff --git a/test/scene.ts b/test/scene.ts
index c76fc56..58539ec 100644
--- a/test/scene.ts
+++ b/test/scene.ts
@@ -13,7 +13,7 @@ import { vi } from 'vitest';
 import type * as Journal from '../src/journal.ts';
 import type { JournalEvent, Transition } from '../src/journal.ts';
 import type { Start } from '../src/start.ts';
-import { type Call, calls, stubClaude } from './claude.ts';
+import { type Call, calls, keepCheck, stubClaude } from './claude.ts';
 import { stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
@@ -90,7 +90,9 @@ export const withCuts = (real: typeof Journal): typeof Journal => ({
 });
 
 const isCleanup = ({ args }: Call): boolean =>
-  args[1] === '--name' && !args.at(-1)?.startsWith(CRAFT_COMMAND);
+  args[1] === '--name' &&
+  args.at(-2) !== '--settings' &&
+  !args.at(-1)?.startsWith(CRAFT_COMMAND);
 
 // Three accepted items, a checkout, and what the first run leaves: a worktree and a branch.
 export const openScene = (
@@ -103,6 +105,7 @@ export const openScene = (
   const path = join(root, 'toy');
   const journalFile = join(home, 'journal');
   mkdirSync(home);
+  keepCheck(home);
   publish(createAuthor(root, 'main'), 'BACKLOG.md', backlog);
   git(root, 'clone', remoteIn(root), path);
   git(path, 'worktree', 'add', `../toy-${RUN_ID}`, '-b', `feat/${RUN_ID}`);
@@ -190,7 +193,8 @@ export const openScene = (
     attach,
     kinds: () => journal().map(({ kind }) => kind),
     printed: () => vi.mocked(console.log).mock.calls.flat(),
-    answerAs: (next: string) => stubClaude(root, next, FULL_ID),
+    answerAs: (next: string, version?: string) =>
+      stubClaude(root, next, FULL_ID, undefined, version),
     decide: (next: string) => stubGh(root, { state: next, url: PULL_REQUEST }),
     cleanups: () =>
       calls(root)
diff --git a/test/start.test.ts b/test/start.test.ts
index 9453068..558b604 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -27,7 +27,7 @@ import { appendEvent, readJournal } from '../src/journal.ts';
 import { readEvents, recordEvent } from '../src/recorder.ts';
 import { type Start, start } from '../src/start.ts';
 import { createStateDir } from '../src/state-dir.ts';
-import { calls, stubClaude } from './claude.ts';
+import { calls, keepCheck, stubClaude } from './claude.ts';
 import { ghCalls, stubGh } from './gh.ts';
 import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
@@ -97,6 +97,7 @@ describe('start', () => {
     home = join(root, 'home');
     const checkout = join(root, 'checkout');
     mkdirSync(home);
+    keepCheck(home);
     cpSync(join(template, 'checkout'), checkout, { recursive: true });
     vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
     vi.spyOn(console, 'log').mockReturnValue();
```

GREEN. Apply this diff:

```diff
diff --git a/src/cli-check.ts b/src/cli-check.ts
index 8b49e60..fc19a43 100644
--- a/src/cli-check.ts
+++ b/src/cli-check.ts
@@ -68,6 +68,14 @@ export const lastCheck = (home: string): CliCheck | undefined => {
   return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
 };
 
+// An unreadable version names no CLI: a pass kept for it is no proof for the next launch.
+export const hasPassed = (claude: string, home: string): boolean => {
+  const version = versionOf(claude);
+  const kept = lastCheck(home);
+  if (version === UNKNOWN_VERSION || kept?.version !== version) return false;
+  return kept.failure === undefined;
+};
+
 const lookUntil = async <Seen>(
   look: () => Seen,
   isEnough: (seen: Seen) => boolean,
diff --git a/src/start.ts b/src/start.ts
index 64d0006..7744b40 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -13,6 +13,12 @@ import {
   tellKept,
   tellKeptByDiscard,
 } from './cleanup.ts';
+import {
+  checkCli,
+  hasPassed,
+  lastCheck,
+  untestedWarning,
+} from './cli-check.ts';
 import { launchCraft, recordRunId } from './craft.ts';
 import { GRACE_PERIOD_MS, resumeCrashed } from './crash.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
@@ -245,6 +251,27 @@ const refuseReplaced = (run: Ordered): void => {
     throw new Error(`a newer craftory start took over ${run.project.name}`);
 };
 
+// It takes seconds: each reading of the journal that a launch needs comes after it.
+const refuseFailingCli = async ({
+  claude,
+  home,
+  project,
+}: Start): Promise<void> => {
+  if (hasPassed(claude, home)) return;
+  await checkCli({ claude, home, project });
+  const checked = lastCheck(home);
+  if (checked?.failure === undefined) return;
+  const { problem, fix } = checked.failure;
+  const reason = `claude ${checked.version}: ${problem}`;
+  tell(home, project, { state: 'halted', reason, endedBy: fix });
+  throw new Error(`${project.name} is halted: ${reason}`);
+};
+
+const tellUntested = ({ claude }: Start): void => {
+  const warning = untestedWarning(claude);
+  if (warning !== undefined) console.log(warning);
+};
+
 const silentRun = (run: Ordered, stateDir: string): Run | undefined => {
   refuseReplaced(run);
   if (holdsStatus(stateDir)) return undefined;
@@ -417,6 +444,7 @@ const build = async (
   stateDir: string,
 ): Promise<void> => {
   tellKeptByDiscard(run.home, run.project.path, item);
+  tellUntested(run);
   launchCraft({ ...run, item, stateDir });
   await handedOff(run, stateDir);
   await recordEnd(run);
@@ -477,6 +505,7 @@ const buildFrom = async (
   let scope = fetched;
   let item = first;
   while (item !== undefined) {
+    await refuseFailingCli(run);
     const offer = offerOf(run.home, run.project, scope.items, item);
     refuseToLaunch(run, scope, item);
     if (offer !== undefined) recordOffer(run.home, run.project, offer);
```

REFACTOR. None.

### Gate

`npx vitest run test/cli-check.test.ts test/cli.test.ts test/start.test.ts test/loop.test.ts test/hand-off.test.ts test/parallel.test.ts test/pause.test.ts test/restart.test.ts test/retry.test.ts test/cleanup.test.ts test/cleanup-cap.test.ts test/discard.test.ts test/changed-hook-copy.test.ts test/estimate.test.ts test/item-cap.test.ts test/no-cap.test.ts test/raise.test.ts & t=$!; npm run typecheck & c=$!; npm run lint & l=$!; s=0; for p in $t $c $l; do wait $p || s=1; done; [ $s = 0 ]`

The files after test/retry.test.ts are not edited: they go through test/scene.ts. It takes about four minutes.

### Commit

`feat: refuse to start an item on a CLI that fails its check, and warn on an untested version`

## Part 4 — Start checks its CLI before a cleanup and a resume

### Context

- `src/start.ts`: `refuseFailingCli` at three more places.
- `test/cleanup.test.ts`, `test/discard.test.ts`, `test/restart.test.ts`, `test/retry.test.ts`: the new cases.

The four places, with what is read again after the check:

| Launch | Exact place | Read after the check, before the act |
|---|---|---|
| An item (Part 3) | `buildFrom`, first line of the `while` body | `refuseToLaunch` → `refuseBuilding` → `refuseReplaced`, then the orders, the budget and the open runs |
| A cleanup | `cleanUp`, first line, in the new `leftoversOnceChecked`: only when the leftovers have a run id | `leftoversIn` again, in the same function. The stop of the old session goes through `stopAndExit`, which calls `refuseReplaced`. The launch comes after `refuseBuilding`, which calls it too |
| The resume of a crash | `handedOff`, in the `if` of the grace period, just before `resumeRun` | `resumeRun` → `silentRun` → `refuseReplaced`, the status, `openRun` and the hook copy |
| A retry | `carryOutRetry`, first line, before `removeStatus` | `refuseReplaced`, then `openRun`: a cut run is left alone. `stopAndExit` and `resumeRun` look again |

Facts:

- `resumeRun` stays synchronous. `carryOutRetry` calls it after `exited`, on a CLI checked before the stop.
- In `cleanUp`, the discard branch stops the old session. A failed check must come before it, and an item parked during the check must keep its session. That is why the leftovers are read after the check, not before.
- With no run id, no cleanup is launched, so nothing is checked.
- `silentRun` cannot be the second reading in `carryOutRetry`: it answers `undefined` when the state directory holds a status, and a pending retry has one.
- After a failed check the run stays open, or the leftovers and the retry line stay in the journal: the next `start` goes on from there.
- In the scenes the installed version becomes 2.1.359, so the kept pass on 2.1.358 is not used.

### TDD steps

RED. Apply this diff, then run the four test files. Seven tests fail, since `start` checks the CLI before an item only:

1. test/cleanup.test.ts, a merged run and `hookless`: one cleanup is launched on the failing CLI.
2. test/discard.test.ts, a discard and `hookless`: the old session is stopped and a cleanup is launched.
3. test/discard.test.ts, an item parked during the check: with no check, the `park` comes too late and the old session has a `stop` line.
4. test/restart.test.ts, a dead session and a failing listing: the session is resumed, and `start` still waits.
5. test/retry.test.ts, a retry and `hookless`: the session is stopped and resumed.
6. and 7. test/retry.test.ts, a newer start, then a cut, during the check: the session already has the `stop` line of the retry.

GUARD in the same diff: test/restart.test.ts, a live session on a failing CLI is waited for until its status. It passes already, because `adopt` runs no check. It holds that no later change puts one there.

```diff
diff --git a/test/cleanup.test.ts b/test/cleanup.test.ts
index 8b02f4b..ffb6f4d 100644
--- a/test/cleanup.test.ts
+++ b/test/cleanup.test.ts
@@ -175,6 +175,33 @@ describe('the cleanup after a merge by the owner', () => {
     );
   });
 
+  it('Given a merged run and a CLI that runs no hook any more, When start goes on, Then no cleanup is launched before the CLI is sound', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('unmerged', 'OPEN');
+    const started = sut(scene.run);
+    started.catch(() => undefined);
+    await nextPolls(1);
+    scene.answerAs('hookless', '2.1.359');
+
+    // Act
+    scene.decide('MERGED');
+    const refused = await toEnd(started);
+    const onFailure = [scene.cleanups(), scene.launchesOf('T-002')];
+    scene.answerAs('faithful', '2.1.359');
+    const end = await toEnd(sut(scene.run));
+
+    // Assert
+    expect(refused).toBe(
+      'toy is halted: claude 2.1.359: no hook ran in a background session',
+    );
+    expect(onFailure).toEqual([[], []]);
+    expect(end).toBe('ended');
+    expect(scene.cleanups()).toHaveLength(1);
+    expect(scene.launchesOf('T-002')).toHaveLength(1);
+    expect(scene.earlyLaunches()).toEqual([]);
+  });
+
   it('Given a cleanup that dies, When the grace period is over, Then its own session is resumed once and the next item follows its end', async () => {
     // Arrange
     const sut = start;
diff --git a/test/discard.test.ts b/test/discard.test.ts
index c967822..de16db1 100644
--- a/test/discard.test.ts
+++ b/test/discard.test.ts
@@ -176,6 +176,49 @@ describe('the discard of a run', () => {
     },
   );
 
+  it('Given a CLI that runs no hook any more, When a run is discarded, Then its old session is not stopped and no cleanup is launched before the CLI is sound', async () => {
+    // Arrange
+    const sut = start;
+    await openDiscard('unmerged');
+    scene.answerAs('hookless', '2.1.359');
+
+    // Act
+    await toEnd(sut(scene.run));
+    const onFailure = kindsFromDiscard();
+    scene.answerAs('faithful', '2.1.359');
+    const end = await toEnd(sut(scene.run));
+
+    // Assert
+    expect(onFailure).toEqual(['discard', 'start', 'state']);
+    expect(end).toBe('ended');
+    expect(scene.cleanups()).toHaveLength(1);
+    expect(scene.launchesOf('T-001')).toHaveLength(2);
+  });
+
+  it('Given an item parked while the CLI is checked, When the check has passed, Then its old session is not stopped and nothing of it is cleaned', async () => {
+    // Arrange
+    const sut = start;
+    await openDiscard('unmerged');
+    scene.answerAs('faithful', '2.1.359');
+    const { path } = scene;
+    scene.meanwhile('stop', {
+      kind: 'park',
+      path,
+      item: 'T-001',
+      origin: 'cli',
+    });
+
+    // Act
+    const end = await toEnd(sut(scene.run));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(linesFromDiscard()).not.toContainEqual(
+      expect.objectContaining({ kind: 'stop', cause: 'discard' }),
+    );
+    expect(scene.cleanups()).toEqual([]);
+  });
+
   it('Given the item that halted its project, When its run is discarded, Then the halt ends and the item is built again', async () => {
     // Arrange
     const sut = start;
diff --git a/test/restart.test.ts b/test/restart.test.ts
index 41ecc9a..91c5a48 100644
--- a/test/restart.test.ts
+++ b/test/restart.test.ts
@@ -9,6 +9,7 @@ import {
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { openRun } from '../src/hand-off.ts';
 import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { type Start, start } from '../src/start.ts';
@@ -25,6 +26,7 @@ const POLL_MS = 1000;
 const LOOK_MS = 10 * POLL_MS;
 const PULL_REQUEST = 'https://example.test/toy/pull/1';
 const FINISHED = `FINISHED ${PULL_REQUEST}\n`;
+const NEXT_VERSION = '2.1.359';
 const ADOPTED = 'toy-T-001-1 is already building: start waits for its status';
 const TOOK_OVER = 'a newer craftory start took over toy';
 const LEFT_TO_ITSELF =
@@ -338,6 +340,55 @@ describe('a restart', () => {
     expect(printed().at(-1)).toBe(LEFT_TO_ITSELF);
   });
 
+  it('Given a live session and a CLI that runs no hook any more, When start comes, Then it waits for the end of that session, then launches nothing', async () => {
+    // Arrange
+    const sut = start;
+    await killedAtWork();
+    stubClaude(root, 'hookless', FULL_ID, undefined, NEXT_VERSION);
+
+    // Act
+    const restarted = follow(sut(run));
+    await pass(LOOK_MS);
+    const atWork = restarted.end;
+    endWork(FINISHED);
+    await pass(2 * LOOK_MS);
+
+    // Assert
+    expect(atWork).toBe('still waiting');
+    expect(restarted.end).toBe(
+      'toy is halted: claude 2.1.359: no hook ran in a background session',
+    );
+    expect(count('done')).toBe(1);
+    expect(builds()).toEqual([promptOf('T-001')]);
+  });
+
+  it('Given a dead session whose grace period is over and a CLI that fails its check, When it would be resumed, Then it is not, and the run stays open', async () => {
+    // Arrange
+    const sut = start;
+    const crashed = follow(sut(run));
+    await pass(0);
+    const claude = stubClaude(root, 'ok', FULL_ID, undefined, NEXT_VERSION);
+    const dead = `[{"id":"aaaaaaa1","sessionId":"${WORKING_ID}"}]`;
+    const stub = readFileSync(claude, 'utf8');
+    writeFileSync(
+      claude,
+      stub.replace(
+        'exec',
+        () => `[ "$1" = agents ] && echo '${dead}' && exit 0\nexec`,
+      ),
+    );
+
+    // Act
+    await pass(12 * LOOK_MS);
+
+    // Assert
+    expect(crashed.end).toContain(
+      'toy is halted: claude 2.1.359: claude agents does not show the name, sessionId and pid of a session',
+    );
+    expect([resumes(), count('resume')]).toEqual([0, 0]);
+    expect(openRun(home, run.project.path)?.item).toBe('T-001');
+  });
+
   it('Given two starts that wait on one live session, When it ends, Then the older one has ended, and the newer one handles that end once and goes on', async () => {
     // Arrange
     const sut = start;
diff --git a/test/retry.test.ts b/test/retry.test.ts
index 222af6c..bfc0f45 100644
--- a/test/retry.test.ts
+++ b/test/retry.test.ts
@@ -1,4 +1,5 @@
 import {
+  existsSync,
   mkdirSync,
   mkdtempSync,
   readFileSync,
@@ -27,6 +28,7 @@ const BLOCKED_ID = `aaaaaaa1${FULL_ID.slice(8)}`;
 const ITEMS = ['T-001', 'T-002', 'T-003'];
 const KILLED = 'craftory is killed';
 const NAME = 'toy-T-001-1';
+const NEXT_VERSION = '2.1.359';
 const POLL_MS = 1000;
 // A resume after a crash comes after more than 90 s.
 const MAX_POLLS = 150;
@@ -261,6 +263,74 @@ describe('a retry', () => {
     expect(launchesOf('T-002')).toHaveLength(1);
   });
 
+  it('Given a CLI that runs no hook any more, When a blocked item is retried, Then its session is not stopped and its status stays, until the CLI is sound', async () => {
+    // Arrange
+    const sut = start;
+    retry();
+    stubClaude(root, 'hookless', FULL_ID, undefined, NEXT_VERSION);
+
+    // Act
+    const refused = await toEnd(sut(run));
+    const kindsOnFailure = sinceRetry().map(({ kind }) => kind);
+    const statusOnFailure = existsSync(join(stateDir, 'status'));
+    stubClaude(root, 'faithful', FULL_ID, undefined, NEXT_VERSION);
+    const end = await toEnd(sut(run));
+
+    // Assert
+    expect(refused).toBe(
+      'toy is halted: claude 2.1.359: no hook ran in a background session',
+    );
+    expect(kindsOnFailure).toEqual(['retry', 'start', 'state']);
+    expect(statusOnFailure).toBe(true);
+    expect(end).toBe('ended');
+    expect(
+      resumeCalls().filter(([, , fullId]) => fullId === BLOCKED_ID),
+    ).toHaveLength(1);
+  });
+
+  it.each([
+    {
+      event: 'a newer start',
+      kind: 'start' as const,
+      end: 'a newer craftory start took over toy',
+    },
+    {
+      event: 'a cut of the run',
+      kind: 'blocked' as const,
+      end: 'ended',
+    },
+  ])(
+    'Given $event that comes while the CLI is checked, When the check has passed, Then the session of the retry is neither stopped nor resumed, and its status stays',
+    async ({ kind, end }) => {
+      // Arrange
+      const sut = start;
+      const { path } = run.project;
+      retry();
+      stubClaude(root, 'faithful', FULL_ID, undefined, NEXT_VERSION);
+      meanwhile(
+        'stop',
+        kind === 'start'
+          ? { kind, path, origin: 'cli' }
+          : { kind, path, item: 'T-001', reason: 'cut' },
+      );
+
+      // Act
+      const result = await toEnd(sut(run));
+
+      // Assert
+      expect(result).toBe(end);
+      expect(
+        sinceRetry().filter(
+          (event) => event.kind === 'stop' && event.cause === 'retry',
+        ),
+      ).toEqual([]);
+      expect(resumeCalls().map(([, , fullId]) => fullId)).not.toContain(
+        BLOCKED_ID,
+      );
+      expect(existsSync(join(stateDir, 'status'))).toBe(true);
+    },
+  );
+
   it('Given an old session that Claude Code no longer lists, When its item is retried, Then start says that the stop failed and resumes nothing', async () => {
     // Arrange
     const sut = start;
```

GREEN. Apply this diff:

```diff
diff --git a/src/start.ts b/src/start.ts
index 7744b40..c0cd1d6 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -335,6 +335,10 @@ const stopAndExit = async (
 
 // A retry cut before its resume is carried out from its first step.
 const carryOutRetry = async (run: Ordered, open: Run): Promise<void> => {
+  await refuseFailingCli(run);
+  refuseReplaced(run);
+  // `craftory pause --now` may have cut the run during the check.
+  if (openRun(run.home, open.path) === undefined) return;
   removeStatus(open.stateDir);
   await stopAndExit(run, open, 'retry');
   resumeRun(run, open, resumeRetried);
@@ -352,6 +356,7 @@ const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
     told = silence;
     deadLooks = liveness === 'dead' ? deadLooks + 1 : 0;
     if (deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS) {
+      await refuseFailingCli(run);
       resumeRun(run, open, resumeCrashed);
       deadLooks = 0;
     }
@@ -418,8 +423,16 @@ const leftoversIn = (run: Start): Leftovers | undefined =>
     ? leftoversOf(run.home, run.project.path)
     : undefined;
 
+// With no run id, nothing is launched: nothing is checked.
+const leftoversOnceChecked = async (
+  run: Start,
+): Promise<Leftovers | undefined> => {
+  if (leftoversIn(run)?.runId !== undefined) await refuseFailingCli(run);
+  return leftoversIn(run);
+};
+
 const cleanUp = async (run: Ordered): Promise<void> => {
-  const found = leftoversIn(run);
+  const found = await leftoversOnceChecked(run);
   // The owner may have the old session open in this worktree.
   if (found?.cause === 'discard' && !isUnlisted(run.claude, found.run.fullId))
     await stopAndExit(run, found.run, 'discard');
```

REFACTOR. None.

### Gate

`npx vitest run test/cleanup.test.ts test/discard.test.ts test/restart.test.ts test/retry.test.ts test/cli-check.test.ts test/cleanup-cap.test.ts test/loop.test.ts & t=$!; npm run typecheck & c=$!; npm run lint & l=$!; s=0; for p in $t $c $l; do wait $p || s=1; done; [ $s = 0 ]`

### Commit

`feat: refuse a cleanup, a resume and a retry on a CLI that fails its check`

## After the last part

- The session runs the full `npm run test:unit` once.
- Before the merge, `craftory preflight` runs twice for real in the toy checkout, with a throwaway home. The owner agreed to it. No part runs it.
- BACKLOG.md and the docs belong to the documentation phase.
