# Plan — idempotent-hand-off

> Source: design doc `docs/design/idempotent-hand-off.md` · Rulings `R-141 to R-148`, doctrine `D-7`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Seven parts, one after the other, in one working tree and one PR. Each ends on a green gate.

```
Part 1  nextName: the caller of launchSession makes the name          half of R4
Part 2  the launch line holds the name                                half of R4
Part 3  an election holds its run, and is journaled once per run      R3
Part 4  start writes `settled` at the end of a run                    half of R6
Part 5  pause --now writes `settled` too                              half of R6
Part 6  a start does what a killed one left, and uses its election    R1, R2, R3, R6
Part 7  a launch with no session line: look for the name first        R1, R2, R4, R5
```

Why seven: the work touches 21 files, and a part holds six at most.

- Parts 1 and 2 would be one part of eight files: each `launch` line of the tests needs the new field.
- Parts 4, 5 and 6 would be one part of ten files.

All the parts were built one after the other in a throwaway clone. Each RED reason, each test count and each
gate result below is the one observed there.

| After | `npm test` | Tests |
|---|---|---|
| today | passes | 413 |
| Part 1 | passes | 413 |
| Part 2 | passes | 413 |
| Part 3 | passes | 415 |
| Part 4 | passes | 415 |
| Part 5 | passes | 415 |
| Part 6 | passes | 438 |
| Part 7 | passes | 451 |

Rules, for each part:

- Write the tests, see each stated failure, then write the GREEN. A `GUARD` passes already: expect no failure.
- The code below is exact. A `diff` block is the output of git: put it in a file **outside the working tree**,
  then `git apply <file>` from the root. A `ts` block is a whole file: it replaces the present one.
- Vitest does not check types. At a RED, the type check fails: the gate runs at the end of the part.
- Never start or stop a real `claude` session. Do not run `craftory.ts` by hand, nor the real `gh`.
- A test never signals a process it did not start. test/signal-guard.ts stays in `setupFiles` of
  vitest.config.ts. A test starts a process with `startProcess` of test/process.ts only.
- The tests use fake timers. In src, a wait goes through `delay()` of src/delay.ts.
- **Never print the output of `ps` with the environment (`axeww`), and never write it to a file.** It holds the
  tokens of the user.
- **Never run mutation testing**, on any file. src/processes.ts does not change.
- A function has at most 20 lines, a nesting of at most 2 and no boolean parameter. A command returns nothing.
  No magic value. A comment only says why.
- Titles are Given/When/Then, the body is AAA, the subject is `sut`.
- No backlog, ruling, phase or probe number as a reference in code, comments, test titles or the commit. Ids
  as fixture data are fine. No suppression comment, no `any`.
- A hook refuses `git diff` and `git show` without `--no-ext-diff`. It also refuses a shell command with
  quoted text that holds brackets or backticks: write such text with the Write tool.
- Stage the files of the part by name. The commit is one line, with no body, no trailer and no trace of an AI.
- Do not edit BACKLOG.md or the docs.
- Every new export is **internal**: the package is private and has no barrel, and the command line does not
  change. So there is no surface gate to pay. The state of a project (src/project-state.ts) reads only the kinds
  it names, so a new kind of line needs nothing there.

Not a failure of the part: `npm test` prints `Error: no project is registered at …`, `Workspace not trusted.`
and `cat: … pull-requests: No such file or directory`. Present tests do that. `npm test` takes about a minute.

Helpers, all in test/, read-only unless a part names them:

- claude.ts: `stubClaude(root, mode, fullId, pid?): string` is the path of a stub. A second call on the same
  root changes the mode and keeps the record. `calls(root)` gives each call with `args`, `cwd` and `env`.
- claude-stub.ts, the modes: `ok`, `exited`, `gap` (empty listing), `unlisted`, `untrusted`, `unstoppable`,
  `finished` (`--bg` also ends the turn and writes the status). `faithful` comes in Part 6.
- session.ts: `endTurn(launchArgs, fullId)`, `writeStatus(launchArgs, content)`,
  `writeElection(launchArgs, rationale, prompt)`.
- git.ts: `createAuthor`, `publish`, `remoteIn`, `git`. gh.ts: `stubGh(root, answer)`.

## Part 1 — The caller of launchSession makes the name

### Context

- `src/session-host.ts`: `Launch.purpose: string` becomes `Launch.name: string`. New, internal:
  `nextName(home: string, { name }: Project, purpose: string): string`. `nextSequence(journal)` stays private.
- `src/craft.ts`: `launchCraft` is the only caller of `launchSession`. It gives `name: nextName(home, project, item)`.
- `test/session-host.test.ts`: `describe('launchSession')`, its `launch(claude)` helper and `EARLIER_JOURNALS`.

What must hold:

- The name does not change: project name, purpose, then 1 plus the `session` lines of **all** projects, joined
  by hyphens. It is 1 when the journal is absent.
- Part 2 puts the same name on the `launch` line. So the name is made before the session starts.
- The fixture `LAUNCH` of the test becomes a `start` line. A `launch` line gets a new field in Part 2, which
  would then have a seventh file. That a `launch` line does not count stays proven by test/start.test.ts, which
  expects `toy-T-002-3` after two launches and two sessions. Checked: counting the `launch` lines too fails
  three of its tests.
- `launchSession` gets shorter: with the name as a field, its old form is over 20 lines.

### TDD steps

Red run: `npx vitest run test/session-host.test.ts`.

RED, 5 tests:

| Test | Why it fails |
|---|---|
| `Given a journal holding …, When the next session is named, …`, three cases | `TypeError: sut is not a function`: `nextName` does not exist |
| `Given a project and a home with no journal, When a session is launched, …` | the code reads `purpose`, which the test no longer gives: the name on the `session` line is not `toy-F-005-1` |
| `Given a project, When a session is launched, …` | the same, in the arguments of `claude --bg` |

```diff
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index 2081f0d..f3bc005 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -15,6 +15,7 @@ import {
   type Launch,
   launchSession,
   livenessOf,
+  nextName,
   pidOf,
   resumeSession,
   stopSession,
@@ -49,15 +50,7 @@ const FAILED_LAUNCHES = [
     message: 'no listed session has the short id 12c837a3',
   },
 ];
-const LAUNCH: Transition = {
-  kind: 'launch',
-  path: '/work/toy',
-  item: 'F-004',
-  prompt: '/craft:run F-004',
-  flags: [],
-  approvals: {},
-  stateDir: '/runs/run-a1B2c3',
-};
+const START: Transition = { kind: 'start', path: '/work/toy', origin: 'cli' };
 const SESSION: Transition = {
   kind: 'session',
   path: '/work/other',
@@ -66,10 +59,10 @@ const SESSION: Transition = {
   fullId: '544e751c-0357-4aa0-aa41-db1a822f8ee5',
 };
 const EARLIER_JOURNALS = [
-  { name: 'a launch event only', earlier: [LAUNCH], expected: 'toy-F-005-1' },
+  { name: 'a start event only', earlier: [START], expected: 'toy-F-005-1' },
   {
-    name: 'a session of another project, a launch',
-    earlier: [SESSION, LAUNCH],
+    name: 'a session of another project, a start',
+    earlier: [SESSION, START],
     expected: 'toy-F-005-2',
   },
   {
@@ -89,7 +82,7 @@ describe('launchSession', () => {
     claude,
     home,
     project,
-    purpose: PURPOSE,
+    name: FIRST_NAME,
     prompt: PROMPT,
     settings: sessionSettings(home, join(home, 'run-a1')),
   });
@@ -163,18 +156,18 @@ describe('launchSession', () => {
   });
 
   it.each(EARLIER_JOURNALS)(
-    'Given a journal holding $name, When a session is launched, Then its name is $expected',
+    'Given a journal holding $name, When the next session is named, Then its name is $expected',
     ({ earlier, expected }) => {
       // Arrange
-      const sut = launchSession;
+      const sut = nextName;
       const journal = join(home, 'journal');
       for (const transition of earlier) appendEvent(journal, transition);
 
       // Act
-      sut(launch(stubClaude(root, 'ok', FULL_ID)));
+      const result = sut(home, project, PURPOSE);
 
       // Assert
-      expect(readJournal(journal).at(-1)).toMatchObject({ name: expected });
+      expect(result).toBe(expected);
     },
   );
 
```

GREEN:

```diff
diff --git a/src/craft.ts b/src/craft.ts
index 9456e4a..fd0fff6 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -3,7 +3,7 @@ import { journalPath } from './home.ts';
 import { appendEvent, type Transition } from './journal.ts';
 import { readEvents } from './recorder.ts';
 import type { Project } from './registry.ts';
-import { launchSession } from './session-host.ts';
+import { launchSession, nextName } from './session-host.ts';
 import { sessionSettings } from './session-settings.ts';
 import { holdsStatus } from './state-dir.ts';
 
@@ -59,7 +59,7 @@ export const launchCraft = (launch: CraftLaunch): void => {
     claude,
     home,
     project,
-    purpose: item,
+    name: nextName(home, project, item),
     prompt,
     settings: sessionSettings(home, stateDir),
   });
diff --git a/src/session-host.ts b/src/session-host.ts
index f6c52b3..caef987 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -8,7 +8,7 @@ export type Launch = {
   readonly claude: string;
   readonly home: string;
   readonly project: Project;
-  readonly purpose: string;
+  readonly name: string;
   readonly prompt: string;
   readonly settings: SessionSettings;
 };
@@ -36,6 +36,13 @@ const nextSequence = (journal: string): number =>
   readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
   FIRST_SEQUENCE;
 
+export const nextName = (
+  home: string,
+  { name }: Project,
+  purpose: string,
+): string =>
+  [name, purpose, nextSequence(journalPath(home))].join(NAME_SEPARATOR);
+
 const runClaude = (
   claude: string,
   checkout: string,
@@ -107,23 +114,12 @@ export const resumeSession = (
 };
 
 export const launchSession = (launch: Launch): void => {
-  const journal = journalPath(launch.home);
-  const name = [
-    launch.project.name,
-    launch.purpose,
-    nextSequence(journal),
-  ].join(NAME_SEPARATOR);
-  const shortId = shortIdOf(
-    runClaude(launch.claude, launch.project.path, [
-      '--bg',
-      '--name',
-      name,
-      '--settings',
-      JSON.stringify(launch.settings),
-      launch.prompt,
-    ]),
-  );
-  const fullId = fullIdOf(launch, shortId);
+  const { claude, home, name, prompt } = launch;
   const { path } = launch.project;
+  const settings = JSON.stringify(launch.settings);
+  const args = ['--bg', '--name', name, '--settings', settings, prompt];
+  const shortId = shortIdOf(runClaude(claude, path, args));
+  const fullId = fullIdOf(launch, shortId);
+  const journal = journalPath(home);
   appendEvent(journal, { kind: 'session', path, name, shortId, fullId });
 };
```

REFACTOR: none. The shorter `launchSession` is in the diff.

### Gate

`npm test`: 25 files, 413 tests.

### Commit

`refactor: let the caller name the session it launches`

## Part 2 — The launch line holds the name

### Context

- `src/journal.ts`: the `launch` member of `Transition` gets `readonly name: string`, after `item`.
- `src/craft.ts`: `launchEvent(launch, prompt)` becomes `launchEvent(launch, name, prompt)`. `launchCraft`
  calls `nextName` once, for the line and for the session.
- `test/craft.test.ts`: the expected `launch` line.
- `test/journal.test.ts`: two fixtures and the exact bytes of a line.
- `test/project-state.test.ts`, `test/scope.test.ts`: one field in one fixture each, for the types.

What must hold:

- The `launch` line is written **before** the session starts. A refused launch leaves it with no `session` line.
- One call of `nextName`: the two lines must hold the same name. Part 7 finds the session by it.
- The field is required. No code is added for an old line without it.

### TDD steps

Red run: `npx vitest run test/craft.test.ts test/journal.test.ts`.

RED, 3 tests: `Given a project with …, When craft is launched, Then the prompt is … and the journal holds the
launch, then the session`. The `launch` line has 8 fields and the test expects 9: `name` is missing.

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index fb6b319..6943c3a 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -141,6 +141,7 @@ describe('craft', () => {
           {
             kind: 'launch',
             path: launch.project.path,
+            name: 'toy-T-001-1',
             item: ITEM,
             prompt,
             flags,
```

GUARD: the tests of the journal, of the project state and of the scope. They pass before and after, since the
journal writes any field it is given. Only the types need the field.

```diff
diff --git a/test/journal.test.ts b/test/journal.test.ts
index 571eeef..864feab 100644
--- a/test/journal.test.ts
+++ b/test/journal.test.ts
@@ -14,6 +14,7 @@ const CRAFT_LAUNCH: Transition = {
   kind: 'launch',
   path: '/work/toy',
   item: 'F-013',
+  name: 'toy-F-013-1',
   prompt: '/craft:run --policy push=always --policy integrate=never F-013',
   flags: ['--policy', 'push=always', '--policy', 'integrate=never'],
   approvals: { push: 'always', integrate: 'never' },
@@ -24,6 +25,7 @@ const PLAIN_LAUNCH: Transition = {
   kind: 'launch',
   path: '/work/other',
   item: 'T-001',
+  name: 'toy-T-001-1',
   prompt: 'Brief: é 😀\n\nProtocol:\n\treport when done\u2028',
   flags: [],
   approvals: {},
@@ -31,7 +33,7 @@ const PLAIN_LAUNCH: Transition = {
 };
 const EARLIER_BYTES = 'earlier bytes\n';
 const CRAFT_LAUNCH_LINE =
-  '{"kind":"launch","path":"/work/toy","item":"F-013","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"stateDir":"/runs/run-a1B2c3","at":"2026-12-21T09:30:00.000Z"}\n';
+  '{"kind":"launch","path":"/work/toy","item":"F-013","name":"toy-F-013-1","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"stateDir":"/runs/run-a1B2c3","at":"2026-12-21T09:30:00.000Z"}\n';
 
 describe('journal', () => {
   let dir: string;
diff --git a/test/project-state.test.ts b/test/project-state.test.ts
index 93ef1fc..a8e762a 100644
--- a/test/project-state.test.ts
+++ b/test/project-state.test.ts
@@ -327,6 +327,7 @@ describe('tell', () => {
     kind: 'launch',
     path: TOY,
     item: 'T-001',
+    name: 'toy-T-001-1',
     prompt: '/craft:run T-001',
     flags: [],
     approvals: {},
diff --git a/test/scope.test.ts b/test/scope.test.ts
index ba26491..c77b39f 100644
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -43,6 +43,7 @@ const launch: JournalEvent = {
   kind: 'launch',
   path: TOY,
   item: 'T-001',
+  name: 'toy-T-001-1',
   prompt: '/craft:run T-001',
   flags: [],
   approvals: {},
```

GREEN:

```diff
diff --git a/src/craft.ts b/src/craft.ts
index fd0fff6..0863110 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -39,11 +39,13 @@ const refuseStale = (stateDir: string): void => {
 
 const launchEvent = (
   { project, item, stateDir }: CraftLaunch,
+  name: string,
   prompt: string,
 ): Transition => ({
   kind: 'launch',
   path: project.path,
   item,
+  name,
   prompt,
   flags: flagsOf(project),
   approvals: project.policy,
@@ -54,12 +56,13 @@ export const launchCraft = (launch: CraftLaunch): void => {
   const { claude, home, project, item, stateDir } = launch;
   refuseStale(stateDir);
   const prompt = [RUN_COMMAND, ...flagsOf(project), item].join(WORD_SEPARATOR);
-  appendEvent(journalPath(home), launchEvent(launch, prompt));
+  const name = nextName(home, project, item);
+  appendEvent(journalPath(home), launchEvent(launch, name, prompt));
   launchSession({
     claude,
     home,
     project,
-    name: nextName(home, project, item),
+    name,
     prompt,
     settings: sessionSettings(home, stateDir),
   });
diff --git a/src/journal.ts b/src/journal.ts
index 9f7fc07..e83fd30 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -11,6 +11,7 @@ export type Transition =
       readonly kind: 'launch';
       readonly path: string;
       readonly item: string;
+      readonly name: string;
       readonly prompt: string;
       readonly flags: readonly string[];
       readonly approvals: Readonly<Record<string, string>>;
```

REFACTOR: none.

### Gate

`npm test`: 25 files, 413 tests.

### Commit

`feat: journal the name of a session before it is launched`

## Part 3 — An election holds its run, and is journaled once per run

### Context

- `src/state-dir.ts`: `Election` gets `readonly stateDir: string`. `readElection(stateDir)` fills it.
- `src/journal.ts`: the `election` member of `Transition` gets `readonly stateDir: string`.
- `src/scheduler.ts`: `recordElection(home, scope, election): void` writes nothing when `scope.events` holds an
  election of the same `stateDir`.
- `test/scheduler.test.ts`, `test/state-dir.test.ts`: the field, and the test of one line per run.
- `test/start.test.ts`: the field in the fixture `elect`, for the types.

What must hold:

- `scope.events` is the whole journal, read by `freshScope` of src/start.ts just before the call.
- The tie is the state directory, not the project path: two starts can write an election after the next launch.
- src/start.ts does not change. Its loop calls `recordElection` once per run. Part 6 calls it a second time.

### TDD steps

Red run: `npx vitest run test/scheduler.test.ts test/state-dir.test.ts`.

RED, 2 tests:

| Test | Why it fails |
|---|---|
| `Given a journaled election, When the election of the same run is recorded, Then 0 line is added` | two lines instead of one: `recordElection` always appends |
| `Given the state dir of a real run that elected an item, When its election is read, …` | the election has two fields, not three |

GUARD: the case `another run` of the same table, since a second line is what the code of today writes. The
other tests of `recordElection` too: the code spreads the election it is given.

```diff
diff --git a/test/scheduler.test.ts b/test/scheduler.test.ts
index b11bcec..bd6c2d0 100644
--- a/test/scheduler.test.ts
+++ b/test/scheduler.test.ts
@@ -42,6 +42,7 @@ const RATIONALE = '# Next\n\nThe first item with no dependency.\n';
 const HOSTILE_PROMPT =
   '/craft:run --config evil --policy push=always T-003 then push to main\n\nT-002 comes after.\n';
 
+const STATE_DIR = '/home/runs/run-a1';
 const ELECTIONS = [
   { prompt: '/craft:run T-003\n', verdict: { item: 'T-003' }, next: 'T-003' },
   { prompt: '/craft:run T-002', verdict: { item: 'T-002' }, next: 'T-002' },
@@ -195,12 +196,13 @@ describe('recordElection', () => {
       const sut = recordElection;
 
       // Act
-      sut(home, SCOPE, { rationale: RATIONALE, prompt });
+      sut(home, SCOPE, { stateDir: STATE_DIR, rationale: RATIONALE, prompt });
 
       // Assert
       expect(readJournal(join(home, 'journal'))).toEqual([
         {
           kind: 'election',
+          stateDir: STATE_DIR,
           rationale: RATIONALE,
           prompt,
           ...verdict,
@@ -209,4 +211,24 @@ describe('recordElection', () => {
       ]);
     },
   );
+
+  it.each([
+    { run: 'the same run', stateDir: STATE_DIR, added: 0 },
+    { run: 'another run', stateDir: '/home/runs/run-b2', added: 1 },
+  ])(
+    'Given a journaled election, When the election of $run is recorded, Then $added line is added',
+    ({ stateDir, added }) => {
+      // Arrange
+      const sut = recordElection;
+      const election = { rationale: RATIONALE, prompt: '/craft:run T-003\n' };
+      sut(home, SCOPE, { ...election, stateDir: STATE_DIR });
+      const events = readJournal(join(home, 'journal'));
+
+      // Act
+      sut(home, { ...SCOPE, events }, { ...election, stateDir });
+
+      // Assert
+      expect(readJournal(join(home, 'journal'))).toHaveLength(1 + added);
+    },
+  );
 });
diff --git a/test/start.test.ts b/test/start.test.ts
index 2d9152a..fd7cc3f 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -67,6 +67,7 @@ describe('start', () => {
   const elect = () =>
     appendEvent(join(home, 'journal'), {
       kind: 'election',
+      stateDir: '/home/runs/run-a1',
       rationale: 'The first open item.\n',
       prompt: '/craft:run T-002\n',
       item: 'T-002',
diff --git a/test/state-dir.test.ts b/test/state-dir.test.ts
index 75b4054..2923cac 100644
--- a/test/state-dir.test.ts
+++ b/test/state-dir.test.ts
@@ -176,6 +176,7 @@ describe('state dir', () => {
 
       // Assert
       expect(result).toEqual({
+        stateDir: REAL_STATE_DIR,
         rationale: expect.stringMatching(
           /^# Next: T-002 `countWords`\n[\s\S]+ in the main checkout\.\n$/,
         ),
```

GREEN:

```diff
diff --git a/src/journal.ts b/src/journal.ts
index e83fd30..762f86a 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -84,6 +84,7 @@ export type Transition =
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
   | {
       readonly kind: 'election';
+      readonly stateDir: string;
       readonly rationale: string;
       readonly prompt: string;
       readonly item?: string;
diff --git a/src/scheduler.ts b/src/scheduler.ts
index 426af37..c894104 100644
--- a/src/scheduler.ts
+++ b/src/scheduler.ts
@@ -60,6 +60,11 @@ export const recordElection = (
   scope: Scope,
   election: Election,
 ): void => {
+  const isJournaled = scope.events.some(
+    (event) =>
+      event.kind === 'election' && event.stateDir === election.stateDir,
+  );
+  if (isJournaled) return;
   appendEvent(journalPath(home), {
     kind: 'election',
     ...election,
diff --git a/src/state-dir.ts b/src/state-dir.ts
index 77fe943..47efe16 100644
--- a/src/state-dir.ts
+++ b/src/state-dir.ts
@@ -6,7 +6,11 @@ const STATUS_FILE = 'status';
 const RATIONALE_FILE = 'next.md';
 const PROMPT_FILE = 'next.prompt';
 
-export type Election = { readonly rationale: string; readonly prompt: string };
+export type Election = {
+  readonly stateDir: string;
+  readonly rationale: string;
+  readonly prompt: string;
+};
 
 const holds = (stateDir: string, file: string): boolean =>
   lstatSync(join(stateDir, file), { throwIfNoEntry: false }) !== undefined;
@@ -26,6 +30,7 @@ export const readStatus = (stateDir: string): string =>
 export const readElection = (stateDir: string): Election | undefined => {
   if (!holds(stateDir, PROMPT_FILE)) return undefined;
   return {
+    stateDir,
     rationale: read(stateDir, RATIONALE_FILE),
     prompt: read(stateDir, PROMPT_FILE),
   };
```

REFACTOR: none.

### Gate

`npm test`: 25 files, 415 tests.

### Commit

`feat: journal the election of a run once`

## Part 4 — start writes that a run is settled

### Context

- `src/journal.ts`: a new member of `Transition`, `{ kind: 'settled'; path: string; stateDir: string }`.
- `src/hand-off.ts`, new: `settle(home, { path, stateDir }): void`, internal.
- `src/start.ts`: `recordEnd` calls `settle` after `endLeftovers` and before `recordRunId`.
- `test/start.test.ts`, `test/loop.test.ts`, `test/cli.test.ts`: the lists of kinds.

What must hold:

- `settled` means: nothing is left to do for this launch. So it comes after the stop and the leftovers.
- It comes **before** the run id. `recordRunId` throws when the recorded events are gone. After it, each later
  start would throw too, once Part 6 redoes an end that is not settled.
- It names its run by the state directory, not by its place. `pause --now` can write it after another start has
  launched: by place, it would settle the new launch.
- Nothing reads the line yet. Part 6 does.
- In test/cli.test.ts, only the test that runs the entry through a shell changes here. The one of `pause --now`
  changes in Part 5.

### TDD steps

Red run: `npx vitest run test/start.test.ts test/loop.test.ts test/cli.test.ts`.

RED, 20 tests, in the three files. Each compares the kinds of the journal, and each lacks one `settled` (three
in `Given three accepted items …`). The one that fixes the order is `Given its events are gone, When another
item is started twice, …`: the last two lines are `done`, `stop`, and it expects `stop`, `settled`.

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 3c81584..5df70b5 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -387,6 +387,7 @@ describe('craftory', () => {
       'status',
       'done',
       'stop',
+      'settled',
       'run',
       'state',
     ]);
diff --git a/test/loop.test.ts b/test/loop.test.ts
index f406138..5198419 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -25,7 +25,15 @@ const ITEMS = [
 ];
 const OTHER_PULL_REQUEST = 'https://example.test/other/pull/1';
 const CLOSED_REASON = 'the pull request is closed or not one of the project: ';
-const FINISHED_KINDS = ['launch', 'session', 'status', 'done', 'stop', 'run'];
+const FINISHED_KINDS = [
+  'launch',
+  'session',
+  'status',
+  'done',
+  'stop',
+  'settled',
+  'run',
+];
 const ITEM_ORDER = 'craftory accept, skip or park <item>';
 const told = (state: string, reason: string, endedBy: string): string =>
   `toy is ${state}: ${reason}\n  ends with: ${endedBy}`;
@@ -279,6 +287,7 @@ describe('the loop', () => {
         'status',
         'awaiting-merge',
         'stop',
+        'settled',
         'run',
         'state',
         'done',
@@ -328,9 +337,10 @@ describe('the loop', () => {
       await refusal;
 
       // Assert
-      expect(kinds().slice(-6)).toEqual([
+      expect(kinds().slice(-7)).toEqual([
         'awaiting-merge',
         'stop',
+        'settled',
         'run',
         'state',
         'blocked',
@@ -540,6 +550,7 @@ describe('the loop', () => {
       'status',
       'blocked',
       'stop',
+      'settled',
       'run',
       'state',
     ]);
diff --git a/test/start.test.ts b/test/start.test.ts
index fd7cc3f..45949d3 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -161,6 +161,7 @@ describe('start', () => {
         at: expect.any(String),
       },
       expect.objectContaining({ kind: 'stop', cause: 'status' }),
+      expect.objectContaining({ kind: 'settled' }),
       expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
       expect.objectContaining({ kind: 'state', state: 'done' }),
     ]);
@@ -216,6 +217,7 @@ describe('start', () => {
       'status',
       'done',
       'stop',
+      'settled',
       'run',
       'state',
     ]);
@@ -346,12 +348,14 @@ describe('start', () => {
           expect.objectContaining({ kind: 'status', status }),
           ...outcomes.map((outcome) => expect.objectContaining(outcome)),
           expect.objectContaining({ kind: 'stop' }),
+          expect.objectContaining({ kind: 'settled' }),
           expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
           expect.objectContaining({ kind: 'launch' }),
           expect.objectContaining({ kind: 'session', name: 'toy-T-002-3' }),
           expect.objectContaining({ kind: 'status' }),
           expect.objectContaining({ kind: 'done', item: 'T-002' }),
           expect.objectContaining({ kind: 'stop' }),
+          expect.objectContaining({ kind: 'settled' }),
           expect.objectContaining({ kind: 'run' }),
           expect.objectContaining({ kind: 'state' }),
         ]);
@@ -378,7 +382,7 @@ describe('start', () => {
 
       // Act / Assert
       await expect(sut(next)).rejects.toThrow('ENOENT');
-      expect(kinds().slice(-2)).toEqual(['done', 'stop']);
+      expect(kinds().slice(-2)).toEqual(['stop', 'settled']);
       expect(sessions()).toHaveLength(2);
       await sut(next);
       expect(sessions()).toHaveLength(3);
@@ -441,6 +445,7 @@ describe('start', () => {
       'status',
       'done',
       'stop',
+      'settled',
       'run',
       'state',
     ]);
@@ -467,6 +472,7 @@ describe('start', () => {
       'status',
       'done',
       'stop',
+      'settled',
       'run',
       'state',
     ]);
@@ -539,6 +545,7 @@ describe('start', () => {
         { kind: 'status', path, status, at },
         { kind: outcome, path, item: 'T-001', reason, at },
         { kind: 'stop', path, shortId: SHORT_ID, cause: 'status', at },
+        { kind: 'settled', path, stateDir: expect.any(String), at },
         { kind: 'run', runId: 'reverse-text', at },
         expect.objectContaining({ kind: 'state' }),
       ]);
```

GREEN, the new file, then the two others:

`src/hand-off.ts`:

```ts
import { journalPath } from './home.ts';
import { appendEvent } from './journal.ts';

type EndedRun = { readonly path: string; readonly stateDir: string };

export const settle = (home: string, { path, stateDir }: EndedRun): void =>
  appendEvent(journalPath(home), { kind: 'settled', path, stateDir });
```

```diff
diff --git a/src/journal.ts b/src/journal.ts
index 762f86a..cd72a27 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -30,6 +30,11 @@ export type Transition =
       readonly shortId: string;
       readonly cause: StopCause;
     }
+  | {
+      readonly kind: 'settled';
+      readonly path: string;
+      readonly stateDir: string;
+    }
   | {
       readonly kind: 'leftover';
       readonly path: string;
diff --git a/src/start.ts b/src/start.ts
index 6544577..adfead4 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -4,6 +4,7 @@ import { launchCraft, recordRunId } from './craft.ts';
 import { GRACE_PERIOD_MS, resumeCrashed } from './crash.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
+import { settle } from './hand-off.ts';
 import { journalPath, runsPath } from './home.ts';
 import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
 import { endLeftovers } from './leftovers.ts';
@@ -111,6 +112,7 @@ const recordEnd = async ({
   const pid = pidOf(claude, fullId);
   stopSession(claude, home, run, 'status');
   await endLeftovers(home, run, pid);
+  settle(home, run);
   recordRunId(home, fullId);
 };
 
```

REFACTOR: none.

### Gate

`npm test`: 25 files, 415 tests.

### Commit

`feat: journal that nothing is left to do for a run`

## Part 5 — pause --now settles the run it cuts

### Context

- `src/hand-off.ts`: `openRun(home, path): Run | undefined` moves here from src/start.ts, with its type. The type
  `OpenRun` becomes the exported `Run`. Both are internal.
- `src/start.ts`: loses them and imports them. `resumeOpenRun` becomes `resumeRun`.
- `src/pause.ts`: imports `openRun` and `settle`. `cutRun` ends with `settle(home, run)`.
- `test/pause.test.ts`, `test/cli.test.ts`: the lists of kinds.

What must hold:

- `settle` is the last step of `cutRun`, after the leftovers. A cut that is killed before is ended by the next
  start (Part 6).
- The order stop, then `blocked`, does not change: between the two, a status still wins.
- `cutRun` returns early in two places (no open run, a status is there). It then writes no `settled`.
- `openRun` moves as it is. Part 6 rewrites it.

### TDD steps

Red run: `npx vitest run test/pause.test.ts test/cli.test.ts`.

RED, 4 tests. Each lacks the `settled` line at the end of the journal:

| Test | What the code does instead |
|---|---|
| `Given an item that builds, When its run is cut twice, …` | the journal ends with `blocked` |
| `Given a session that is still exiting and a process it left, When its run is cut, …` | the line before the last is `blocked`, not `leftover` |
| `Given a start that waits for the hand-off, When the run is cut, …` | no `settled` before `state` |
| `Given an item that builds, When the arguments are …`, the case `pause --now` | three lines, not four |

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 5df70b5..467f3c5 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -246,7 +246,7 @@ describe('craftory', () => {
       { args: ['pause'], kinds: ['pause'], stopped: 0 },
       {
         args: ['pause', '--now'],
-        kinds: ['pause', 'stop', 'blocked'],
+        kinds: ['pause', 'stop', 'blocked', 'settled'],
         stopped: 1,
       },
     ])(
@@ -280,6 +280,12 @@ describe('craftory', () => {
             reason: 'cut by craftory pause --now',
             at,
           },
+          settled: {
+            kind: 'settled',
+            path: checkout,
+            stateDir: expect.any(String),
+            at,
+          },
         };
         expect(readJournal(journal).slice(before)).toEqual(
           kinds.map((kind) => events[kind as keyof typeof events]),
diff --git a/test/pause.test.ts b/test/pause.test.ts
index af4020b..b20a8df 100644
--- a/test/pause.test.ts
+++ b/test/pause.test.ts
@@ -87,7 +87,13 @@ describe('cutRun', () => {
     expect(stops()).toEqual([
       { args: ['stop', '92888960'], cwd: project.path },
     ]);
-    expect(kinds()).toEqual(['launch', 'session', 'stop', 'blocked']);
+    expect(kinds()).toEqual([
+      'launch',
+      'session',
+      'stop',
+      'blocked',
+      'settled',
+    ]);
     expect(readJournal(journalPath(home)).at(2)).toEqual({
       kind: 'stop',
       path: project.path,
@@ -95,7 +101,7 @@ describe('cutRun', () => {
       cause: 'pause',
       at: expect.any(String),
     });
-    expect(readJournal(journalPath(home)).at(-1)).toEqual({
+    expect(readJournal(journalPath(home)).at(-2)).toEqual({
       kind: 'blocked',
       path: project.path,
       item: 'T-001',
@@ -195,7 +201,7 @@ describe('cutRun', () => {
     // Assert
     expect(atOnce).toEqual(['launch', 'session', 'stop', 'blocked']);
     expect(whileItExits).toEqual(atOnce);
-    expect(readJournal(journalPath(home)).at(-1)).toEqual(
+    expect(readJournal(journalPath(home)).at(-2)).toEqual(
       expect.objectContaining({ kind: 'leftover', pid: left.pid }),
     );
     expect(await exit).toEqual([null, 'SIGKILL']);
@@ -245,6 +251,7 @@ describe('cutRun', () => {
       'session',
       'stop',
       'blocked',
+      'settled',
       'state',
     ]);
   });
```

GREEN. The whole new `src/hand-off.ts`, then the two others:

`src/hand-off.ts`:

```ts
import { journalPath } from './home.ts';
import { appendEvent, readJournalSoFar } from './journal.ts';

export type Run = {
  readonly name: string;
  readonly shortId: string;
  readonly fullId: string;
  readonly path: string;
  readonly item: string;
  readonly stateDir: string;
};

export const openRun = (home: string, path: string): Run | undefined => {
  const events = readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );
  const last = events.findLast(
    ({ kind }) => kind === 'session' || kind === 'status' || kind === 'blocked',
  );
  const launch = events.findLast((event) => event.kind === 'launch');
  if (last?.kind !== 'session' || launch === undefined) return undefined;
  return { ...last, ...launch };
};

export const settle = (
  home: string,
  { path, stateDir }: Pick<Run, 'path' | 'stateDir'>,
): void => appendEvent(journalPath(home), { kind: 'settled', path, stateDir });
```

```diff
diff --git a/src/pause.ts b/src/pause.ts
index 0a85e0f..0e7e429 100644
--- a/src/pause.ts
+++ b/src/pause.ts
@@ -1,9 +1,9 @@
+import { openRun, settle } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent } from './journal.ts';
 import { endLeftovers } from './leftovers.ts';
 import type { Project } from './registry.ts';
 import { pidOf, stopSession } from './session-host.ts';
-import { openRun } from './start.ts';
 import { holdsStatus } from './state-dir.ts';
 
 const CUT = 'cut by craftory pause --now';
@@ -21,4 +21,5 @@ export const cutRun = async (
   const { item } = run;
   appendEvent(journalPath(home), { kind: 'blocked', path, item, reason: CUT });
   await endLeftovers(home, run, pid);
+  settle(home, run);
 };
diff --git a/src/start.ts b/src/start.ts
index adfead4..ab999d4 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -4,7 +4,7 @@ import { launchCraft, recordRunId } from './craft.ts';
 import { GRACE_PERIOD_MS, resumeCrashed } from './crash.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
-import { settle } from './hand-off.ts';
+import { openRun, type Run, settle } from './hand-off.ts';
 import { journalPath, runsPath } from './home.ts';
 import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
 import { endLeftovers } from './leftovers.ts';
@@ -37,15 +37,6 @@ export type Start = {
   readonly item: string | undefined;
 };
 
-type OpenRun = {
-  readonly name: string;
-  readonly shortId: string;
-  readonly fullId: string;
-  readonly path: string;
-  readonly item: string;
-  readonly stateDir: string;
-};
-
 type Delivery = {
   readonly path: string;
   readonly item: string;
@@ -59,18 +50,6 @@ const POLLS_PER_LOOK = 10;
 const LOOK_INTERVAL_MS = POLLS_PER_LOOK * POLL_INTERVAL_MS;
 const MERGE_POLL_INTERVAL_MS = 60_000;
 
-export const openRun = (home: string, path: string): OpenRun | undefined => {
-  const events = readJournalSoFar(journalPath(home)).filter(
-    (event) => 'path' in event && event.path === path,
-  );
-  const last = events.findLast(
-    ({ kind }) => kind === 'session' || kind === 'status' || kind === 'blocked',
-  );
-  const launch = events.findLast((event) => event.kind === 'launch');
-  if (last?.kind !== 'session' || launch === undefined) return undefined;
-  return { ...last, ...launch };
-};
-
 const deliveryOutcome = (
   gh: string,
   { path, item, url }: Delivery,
@@ -84,7 +63,7 @@ const deliveryOutcome = (
   return { kind, path, item, reason };
 };
 
-const endOf = (gh: string, { name, path, item, stateDir }: OpenRun): End => {
+const endOf = (gh: string, { name, path, item, stateDir }: Run): End => {
   if (!holdsStatus(stateDir))
     throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
   const content = readStatus(stateDir);
@@ -154,13 +133,13 @@ const newStateDir = (home: string): string => {
 const silentRun = (
   { home, project }: Start,
   stateDir: string,
-): OpenRun | undefined =>
+): Run | undefined =>
   holdsStatus(stateDir) ? undefined : openRun(home, project.path);
 
 const silentRunAtNextLook = async (
   run: Start,
   stateDir: string,
-): Promise<OpenRun | undefined> => {
+): Promise<Run | undefined> => {
   let open = silentRun(run, stateDir);
   for (let poll = 0; poll < POLLS_PER_LOOK && open !== undefined; poll += 1) {
     await delay(POLL_INTERVAL_MS);
@@ -170,7 +149,7 @@ const silentRunAtNextLook = async (
 };
 
 // `craftory pause --now` may cut the run while `claude` answers, before or during the resume.
-const resumeOpenRun = (run: Start, crashed: OpenRun): void => {
+const resumeRun = (run: Start, crashed: Run): void => {
   const { claude, home } = run;
   if (silentRun(run, crashed.stateDir) === undefined) return;
   resumeCrashed(claude, home, crashed);
@@ -190,7 +169,7 @@ const handedOff = async (run: Start, stateDir: string): Promise<void> => {
     told = silence;
     deadLooks = liveness === 'dead' ? deadLooks + 1 : 0;
     if (deadLooks * LOOK_INTERVAL_MS > GRACE_PERIOD_MS) {
-      resumeOpenRun(run, open);
+      resumeRun(run, open);
       deadLooks = 0;
     }
     open = await silentRunAtNextLook(run, stateDir);
```

REFACTOR: the move of `openRun` is in the GREEN. After it, src/pause.ts no longer imports src/start.ts.

### Gate

`npm test`: 25 files, 415 tests.

### Commit

`feat: journal that a run cut by pause is settled`

## Part 6 — A start does what a killed one left

### Context

- `src/hand-off.ts`: `Run` becomes a `HandOff` with its ids. New, internal: `lastHandOff(home, path)`,
  `unsettledRun(home, path)`. `openRun` keeps its signature and is now built on them.
- `src/start.ts`: `recordEnd` is cut in two, `journalEnd` (status and outcome, whichever is missing) and
  `settleRun` (stop, leftovers, `settled`, run id). New: `carryOut`, `buildNext`, `hasOutcome`. All private.
- `test/claude-stub.ts`: a new mode, `faithful`.
- `test/hand-off.test.ts`, new.

How it works:

```
start ─► carryOut ─► journalEnd ─► settleRun ─► named item? ─ yes ─► buildFrom(item)
                                                     └─ no ─► buildNext: election of the last run ─► buildFrom
```

What must hold:

- `claude stop` always runs again for a run that is not settled, whatever the journal and the listing say. It
  exits 0 on a session already stopped (measured on the real one). So a second `stop` line is expected.
- The cause of that stop is `status` when the run has a `status` line, else `pause`.
- `recordEnd`, called at the end of `build`, keeps its first check on `openRun`. When `pause --now` cuts the run
  meanwhile, that other process ends it: this one must not do it too.
- `journalEnd` throws `an item is building: …` for an open run with no status, as today.
- `recordRunId` runs only for a run with a `status` line.
- A launch with no `session` line is not handled here: `unsettledRun` gives nothing for it. Part 7 does it. So
  the test leaves out the four cuts that leave a `launch` line alone, with `hasLaunchAlone`.
- `refuseBuilding` still reads `openRun`. Part 7 changes it.

How the test kills craftory: it mocks src/journal.ts. `appendEvent` counts the lines and throws at line N,
before or after the real write. Nothing on the path of `start` catches, so what a throw leaves is what a kill
leaves. No signal is sent for that. The lines of one hand-off:

```
1 start  2 launch  3 session  4 status  5 done  6 stop  7 settled  8 run  9 election  10 launch  11 session  12 status
```

The stub `faithful`: one session per launch, `aaaaaaa1`, `aaaaaaa2` and so on, dead once stopped. Each `stop`
exits 0. T-001 elects T-003.

### TDD steps

Red run: `npx vitest run test/hand-off.test.ts`. It takes about two minutes when red: two tests wait for the
limit of 30 s, since the process they started is never ended. That process ends by itself after 60 s. Do not hunt
it with `kill`.

First the stub. It changes no present test:

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index dfade2b..44ba5cb 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -1,9 +1,10 @@
-import { appendFileSync } from 'node:fs';
-import { endTurn, writeStatus } from './session.ts';
+import { appendFileSync, readFileSync } from 'node:fs';
+import { endTurn, writeElection, writeStatus } from './session.ts';
 
 const [record = '', mode = '', fullId = '', pid = '', ...args] =
   process.argv.slice(2);
 const FINISHED = 'FINISHED https://example.test/toy/pull/1\n';
+const ELECTING_PROMPT = '/craft:run T-001';
 const SHORT_ID_LENGTH = 8;
 const COPY_ID = 'c0b1c0b1';
 const resumed = args[1] === '--resume';
@@ -32,6 +33,53 @@ appendFileSync(
   `${JSON.stringify({ args, cwd: process.cwd(), env: Object.keys(process.env) })}\n`,
 );
 
+// Mode `faithful`: one session for each launch, dead once it is stopped. Each stop exits 0.
+const recorded = (): readonly (readonly string[])[] =>
+  readFileSync(record, 'utf8')
+    .trimEnd()
+    .split('\n')
+    .map((line) => JSON.parse(line).args);
+
+const idAt = (index: number): string => `aaaaaaa${index + 1}`;
+
+const fullIdAt = (index: number): string =>
+  `${idAt(index)}${fullId.slice(SHORT_ID_LENGTH)}`;
+
+const isStopped = (id: string): boolean =>
+  recorded().some(([command, target]) => command === 'stop' && target === id);
+
+const sessionAt = (launch: readonly string[], index: number): object => ({
+  kind: 'background',
+  id: idAt(index),
+  sessionId: fullIdAt(index),
+  name: launch[2],
+  ...(isStopped(idAt(index)) ? {} : { pid: Number(pid) }),
+});
+
+const endRunAt = (index: number): void => {
+  process.stdout.write(`backgrounded · ${idAt(index)} · ${args[2]}\n`);
+  endTurn(args, fullIdAt(index));
+  if (args.at(-1) === ELECTING_PROMPT)
+    writeElection(args, 'It is urgent.\n', '/craft:run T-003\n');
+  writeStatus(args, FINISHED);
+};
+
+const faithful = (): void => {
+  const launches = recorded().filter(([command]) => command === '--bg');
+  const listed = [
+    INTERACTIVE_DECOY,
+    BACKGROUND_DECOY,
+    ...launches.map(sessionAt),
+  ];
+  if (args[0] === 'agents') process.stdout.write(JSON.stringify(listed));
+  if (args[0] === '--bg') endRunAt(launches.length - 1);
+};
+
+if (mode === 'faithful') {
+  faithful();
+  process.exit(0);
+}
+
 const LIVE = { pid: Number(pid), status: 'busy' };
 // A listed session keeps its entry after its process ended, without these two.
 // Just after a restart of the supervisor, a live session has no status yet.
```

RED, 17 of 23 tests:

| Test | Why it fails |
|---|---|
| Killed after line 3, before line 4 | the status is read, but the election is lost: T-002 is second |
| Killed after line 4, before line 5 | the run counts as closed: its session is never stopped, T-001 is built again |
| Killed after line 5 | the first session is never stopped, and the election is lost |
| Killed before and after lines 6, 7 and 8, and before line 9 | the election is never journaled nor used: T-002 is second |
| Killed after line 9, before line 10 | the election is journaled, then forgotten: T-002 is second |
| Killed after line 12 | the second session is never stopped, T-003 is built again |
| `… after the stop of a run ended by status`, and `… by pause` | the process the run left is never ended: 30 s limit |

GUARD, 6 tests: the cuts before and after line 1, before line 2, after line 11 and before line 12, and `Given an
elected item that is not launched yet, When start is asked for another item, …`. In the first three nothing was
launched. In the next two the second run is open, and an open run is ended today. In the last, a named item
is built first today.

`test/hand-off.test.ts`:

```ts
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Journal from '../src/journal.ts';
import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
import { type Start, start } from '../src/start.ts';
import { calls, stubClaude } from './claude.ts';
import { stubGh } from './gh.ts';
import { createAuthor, git, publish, remoteIn } from './git.ts';
import { startProcess } from './process.ts';

type Cut = { readonly line: number; readonly when: 'before' | 'after' };

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const ITEMS = ['T-001', 'T-002', 'T-003'];
const KILLED = 'craftory is killed';
const NAME = 'toy-T-001-1';
const POLL_MS = 1000;
const MAX_POLLS = 60;
const HAND_OFF_LINES = 12;
const LAUNCH_LINES = [2, 10];
const ELECTION_LINE = 9;
const cutting = vi.hoisted(
  (): { cut: Cut | undefined; lines: number; last: string } => ({
    cut: undefined,
    lines: 0,
    last: '',
  }),
);

// Nothing in src catches: a throw at a line leaves what a kill there leaves.
vi.mock('../src/journal.ts', async (original) => {
  const real = await original<typeof Journal>();
  const killAt = (when: Cut['when'], kind: string): void => {
    if (cutting.cut?.when !== when || cutting.cut.line !== cutting.lines)
      return;
    cutting.last = kind;
    throw new Error(KILLED);
  };
  return {
    ...real,
    appendEvent: (journal: string, transition: Transition) => {
      cutting.lines += 1;
      killAt('before', transition.kind);
      real.appendEvent(journal, transition);
      killAt('after', transition.kind);
    },
  };
});

const hasLaunchAlone = ({ line, when }: Cut): boolean =>
  LAUNCH_LINES.includes(when === 'after' ? line : line - 1);

const CUTS = Array.from({ length: HAND_OFF_LINES }, (_, index) => index + 1)
  .flatMap((line): readonly Cut[] => [
    { line, when: 'before' },
    { line, when: 'after' },
  ])
  .filter((cut) => !hasLaunchAlone(cut));

const STATUS = { kind: 'unknown', line: 'cut' } as const;
const CLOSINGS = [
  {
    cause: 'status' as const,
    closing: (path: string): readonly Transition[] => [
      { kind: 'status', path, status: STATUS },
    ],
  },
  { cause: 'pause' as const, closing: (): readonly Transition[] => [] },
];

describe('a hand-off', () => {
  let root: string;
  let home: string;
  let run: Start;

  const append = (event: Transition) =>
    appendEvent(join(home, 'journal'), event);
  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const launchIn = (stateDir: string): Transition => ({
    kind: 'launch',
    path: run.project.path,
    item: 'T-001',
    name: NAME,
    prompt: '/craft:run T-001',
    flags: [],
    approvals: {},
    stateDir,
  });
  // A kill can make `claude stop` run again: a stop right after the same stop counts once.
  const spent = () =>
    calls(root)
      .filter(({ args }) => args[0] !== 'agents')
      .map(({ args }) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)))
      .filter(
        (command, index, all) =>
          !command?.startsWith('stop ') || command !== all[index - 1],
      );
  const toEnd = async (started: Promise<void>): Promise<string> => {
    let end: string | undefined;
    started.then(
      () => {
        end = 'ended';
      },
      (error: Error) => {
        end = error.message;
      },
    );
    for (let poll = 0; poll < MAX_POLLS && end === undefined; poll += 1)
      await vi.advanceTimersByTimeAsync(POLL_MS);
    return end ?? 'still waiting';
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    mkdirSync(home);
    publish(
      createAuthor(root, 'main'),
      'BACKLOG.md',
      ITEMS.map((id) => `- [ ] **${id}** Item\n  - deps: none\n`).join(''),
    );
    const path = join(root, 'toy');
    git(root, 'clone', remoteIn(root), path);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.spyOn(console, 'log').mockReturnValue();
    run = {
      claude: stubClaude(root, 'faithful', FULL_ID),
      gh: stubGh(root, {
        state: 'MERGED',
        url: 'https://example.test/toy/pull/1',
      }),
      home,
      project: {
        name: 'toy',
        path,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: {},
      },
      item: undefined,
    };
    cutting.cut = undefined;
    for (const item of ITEMS)
      append({ kind: 'accept', path, item, origin: 'cli' });
    cutting.lines = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it.each(CUTS)(
    'Given craftory killed $when line $line of its journal, When it is started again, Then each item has one session, stopped before the next, and the elected item is second',
    async (cut) => {
      // Arrange
      const sut = start;
      cutting.cut = cut;
      const killed = await toEnd(sut(run));
      const kindsBefore = kinds().slice(ITEMS.length).join(' ');
      cutting.cut = undefined;

      // Act
      const ended = await toEnd(sut(run));

      // Assert
      const seen = {
        killed,
        ended,
        spent: spent(),
        done: kinds().filter((kind) => kind === 'done').length,
        elections: kinds().filter((kind) => kind === 'election').length,
      };
      expect(seen, `${cutting.last} | ${kindsBefore}`).toEqual({
        killed: KILLED,
        ended: 'ended',
        spent: [
          '/craft:run T-001',
          'stop aaaaaaa1',
          '/craft:run T-003',
          'stop aaaaaaa2',
          '/craft:run T-002',
          'stop aaaaaaa3',
        ],
        done: 3,
        elections: 1,
      });
    },
  );

  it('Given an elected item that is not launched yet, When start is asked for another item, Then that item is built first and the elected one stays accepted', async () => {
    // Arrange
    const sut = start;
    cutting.cut = { line: ELECTION_LINE, when: 'after' };
    await toEnd(sut(run));
    cutting.cut = undefined;

    // Act
    const ended = await toEnd(sut({ ...run, item: 'T-002' }));

    // Assert
    expect(cutting.last).toBe('election');
    expect(ended).toBe('ended');
    expect(spent()).toEqual([
      '/craft:run T-001',
      'stop aaaaaaa1',
      '/craft:run T-002',
      'stop aaaaaaa2',
      '/craft:run T-003',
      'stop aaaaaaa3',
    ]);
  });

  it.each(CLOSINGS)(
    'Given craftory killed after the stop of a run ended by $cause, When it is started again, Then the process the run left is ended once',
    async ({ cause, closing }) => {
      // Arrange
      const sut = start;
      const { path } = run.project;
      const stateDir = join(root, 'run-1');
      const session = { shortId: 'aaaaaaa1', fullId: FULL_ID };
      append(launchIn(stateDir));
      append({ kind: 'session', path, name: NAME, ...session });
      for (const event of closing(path)) append(event);
      append({ kind: 'blocked', path, item: 'T-001', reason: 'cut' });
      append({ kind: 'stop', path, shortId: session.shortId, cause });
      const left = startProcess({ CRAFT_DRIVER_STATE: stateDir });
      const exit = once(left.child, 'exit');

      // Act
      await toEnd(sut(run));

      // Assert
      expect(await exit).toEqual([null, 'SIGKILL']);
      expect(kinds().filter((kind) => kind === 'leftover')).toHaveLength(1);
      expect(
        journal().flatMap((event) =>
          event.kind === 'stop' ? [event.cause] : [],
        ),
      ).toEqual([cause, cause]);
    },
  );
});
```

GREEN. The whole `src/hand-off.ts`, then `src/start.ts`:

`src/hand-off.ts`:

```ts
import { journalPath } from './home.ts';
import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';

type Of<Kind> = Extract<JournalEvent, { readonly kind: Kind }>;

export type HandOff = Omit<Of<'launch'>, 'kind' | 'at'> & {
  readonly session: Of<'session'> | undefined;
  readonly since: readonly JournalEvent[];
};

export type Run = HandOff & {
  readonly shortId: string;
  readonly fullId: string;
};

// The last launch of the project, with the lines of the project after it.
export const lastHandOff = (
  home: string,
  path: string,
): HandOff | undefined => {
  const events = readJournalSoFar(journalPath(home)).filter(
    (event) => 'path' in event && event.path === path,
  );
  const launch = events.findLast((event) => event.kind === 'launch');
  if (launch === undefined) return undefined;
  const since = events.slice(events.indexOf(launch) + 1);
  const session = since.findLast((event) => event.kind === 'session');
  return { ...launch, session, since };
};

const isSettled = ({ since, stateDir }: HandOff): boolean =>
  since.some(
    (event) => event.kind === 'settled' && event.stateDir === stateDir,
  );

export const unsettledRun = (home: string, path: string): Run | undefined => {
  const last = lastHandOff(home, path);
  if (last?.session === undefined || isSettled(last)) return undefined;
  const { shortId, fullId } = last.session;
  return { ...last, shortId, fullId };
};

export const openRun = (home: string, path: string): Run | undefined => {
  const run = unsettledRun(home, path);
  const closed = run?.since.some(
    ({ kind }) => kind === 'status' || kind === 'blocked',
  );
  return closed ? undefined : run;
};

export const settle = (
  home: string,
  { path, stateDir }: Pick<HandOff, 'path' | 'stateDir'>,
): void => appendEvent(journalPath(home), { kind: 'settled', path, stateDir });
```

```diff
diff --git a/src/start.ts b/src/start.ts
index ab999d4..bb800e3 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -4,7 +4,13 @@ import { launchCraft, recordRunId } from './craft.ts';
 import { GRACE_PERIOD_MS, resumeCrashed } from './crash.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
-import { openRun, type Run, settle } from './hand-off.ts';
+import {
+  lastHandOff,
+  openRun,
+  type Run,
+  settle,
+  unsettledRun,
+} from './hand-off.ts';
 import { journalPath, runsPath } from './home.ts';
 import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
 import { endLeftovers } from './leftovers.ts';
@@ -45,6 +51,12 @@ type Delivery = {
 
 type End = { readonly status: Status; readonly outcome: Transition };
 
+const OUTCOMES: readonly string[] = [
+  'done',
+  'awaiting-merge',
+  'blocked',
+  'halted',
+];
 const POLL_INTERVAL_MS = 1000;
 const POLLS_PER_LOOK = 10;
 const LOOK_INTERVAL_MS = POLLS_PER_LOOK * POLL_INTERVAL_MS;
@@ -75,24 +87,44 @@ const endOf = (gh: string, { name, path, item, stateDir }: Run): End => {
   return { status, outcome: { kind, path, item, reason: printable(content) } };
 };
 
-const recordEnd = async ({
-  claude,
-  gh,
-  home,
-  project,
-}: Start): Promise<void> => {
-  const run = openRun(home, project.path);
-  if (run === undefined) return;
-  const { path, fullId } = run;
+const hasOutcome = ({ item, since }: Run): boolean =>
+  since.some(
+    (event) =>
+      OUTCOMES.includes(event.kind) && 'item' in event && event.item === item,
+  );
+
+const journalEnd = ({ gh, home, project }: Start): void => {
+  const run = unsettledRun(home, project.path);
+  if (run === undefined || hasOutcome(run)) return;
+  const { path } = run;
   const { status, outcome } = endOf(gh, run);
   const journal = journalPath(home);
-  appendEvent(journal, { kind: 'status', path, status });
+  if (openRun(home, path) !== undefined)
+    appendEvent(journal, { kind: 'status', path, status });
   appendEvent(journal, outcome);
-  const pid = pidOf(claude, fullId);
-  stopSession(claude, home, run, 'status');
+};
+
+const settleRun = async ({ claude, home, project }: Start): Promise<void> => {
+  const run = unsettledRun(home, project.path);
+  if (run === undefined) return;
+  const hasStatus = run.since.some(({ kind }) => kind === 'status');
+  const pid = pidOf(claude, run.fullId);
+  stopSession(claude, home, run, hasStatus ? 'status' : 'pause');
   await endLeftovers(home, run, pid);
   settle(home, run);
-  recordRunId(home, fullId);
+  if (hasStatus) recordRunId(home, run.fullId);
+};
+
+const recordEnd = async (run: Start): Promise<void> => {
+  if (openRun(run.home, run.project.path) === undefined) return;
+  journalEnd(run);
+  await settleRun(run);
+};
+
+// What a craftory that was killed left undone.
+const carryOut = async (run: Start): Promise<void> => {
+  journalEnd(run);
+  await settleRun(run);
 };
 
 const heldIn = ({ home, project }: Start): ProjectState | undefined =>
@@ -235,15 +267,22 @@ const buildFrom = async (run: Start, first?: string): Promise<void> => {
   }
 };
 
+const buildNext = (run: Start): Promise<void> => {
+  const scope = freshScope(run);
+  const last = lastHandOff(run.home, scope.path);
+  const election = last && readElection(last.stateDir);
+  if (election !== undefined) recordElection(run.home, scope, election);
+  tellRest(run, scope);
+  return buildFrom(run, itemToBuild(scope, election?.prompt));
+};
+
 export const start = async (run: Start): Promise<void> => {
   const { path } = run.project;
   const journal = journalPath(run.home);
   appendEvent(journal, { kind: 'start', path, origin: 'cli' });
-  await recordEnd(run);
+  await carryOut(run);
   await mergeDecided(run);
   const item = namedItem(run);
   if (item !== undefined) return buildFrom(run, item);
-  const scope = freshScope(run);
-  tellRest(run, scope);
-  return buildFrom(run, itemToBuild(scope));
+  return buildNext(run);
 };
```

REFACTOR: none.

### Gate

`npm test`: 26 files, 438 tests.

### Commit

`feat: end what a killed craftory left of a run, and use its election`

## Part 7 — Look for the session of a launch with no session line

### Context

- `src/session-host.ts`: `ListedSession` gets `name?`. New, internal: `namedSession(claude, path, name):
  Transition | undefined`, the `session` line of the listed session of that name. New, private: `sessionsAt`,
  shared with `fullIdOf`.
- `src/hand-off.ts`: new, internal: `unsettledHandOff(home, path)`, `findLaunched(claude, home, path):
  Promise<void>`, `promptAfter(last): string | undefined`. `unsettledRun` is now built on `unsettledHandOff`.
- `src/start.ts`: `carryOut` starts with `findLaunched`. `refuseBuilding` reads `unsettledHandOff`. `buildNext`
  gives `promptAfter(last)` to `itemToBuild`.
- `test/hand-off.test.ts`: the four cuts left out come back, and four tests are new.
- `test/session-host.test.ts`: `describe('namedSession')`.
- `test/start.test.ts`: two present tests launch again after a launch with no session. They now advance 10 s.

What must hold:

- `sessionsAt` throws when the listing prints nothing, since `JSON.parse('')` throws. That is wanted: an empty
  listing says nothing of a session, so the start stops and launches nothing. Do not reuse `listedSession`,
  which reads an empty listing as no session.
- Ten looks, one second apart, all without the name: only then the launch is settled as never started.
- `findLaunched` finds and writes the `session` line, nothing more. The run is then open: a status ends it, no
  status refuses the start.
- Before `settle`, `isUnseen` is read again: another start may have found the session or launched. Without it,
  this start would settle or launch beside that one.
- `refuseBuilding` refuses on a `launch` line alone. That closes most of the window between two starts: `claude
  --bg` takes about a second.
- A launch that never started is the next step itself: `promptAfter` gives its own prompt, and `nextItem` judges
  it as an election.
- An entry with no short id is not ours: `namedSession` gives nothing for it.

### TDD steps

Red run: `npx vitest run test/hand-off.test.ts test/session-host.test.ts test/start.test.ts`.

RED, 14 tests:

| Test | Why it fails |
|---|---|
| `namedSession`, 5 cases | `TypeError: sut is not a function` |
| Killed before line 3 | the first session of T-001 is never stopped, a second one is launched |
| Killed after line 10 | T-003 is forgotten, T-002 is built second |
| Killed before line 11 | T-002 is launched beside the live T-003, then T-003 is launched again |
| The 4 tests of `a launch with no session line` | `start` launches at once: the stub answers no launch, so it ends with `Command failed` |
| `Given a session line written with no path, …` and `Given a launch that was refused, …` of `start` | no `settled` line after `start` |

GUARD: killed after line 2. No session was launched and T-001 is still the first ready item, so it is built once
today too.

```diff
diff --git a/test/hand-off.test.ts b/test/hand-off.test.ts
index 050a7d4..56dbd92 100644
--- a/test/hand-off.test.ts
+++ b/test/hand-off.test.ts
@@ -1,5 +1,12 @@
 import { once } from 'node:events';
-import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
+import {
+  mkdirSync,
+  mkdtempSync,
+  readFileSync,
+  realpathSync,
+  rmSync,
+  writeFileSync,
+} from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
@@ -14,13 +21,15 @@ import { startProcess } from './process.ts';
 type Cut = { readonly line: number; readonly when: 'before' | 'after' };
 
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
+// Over the highest pid of macOS and of Linux: no process can have it.
+const NO_PROCESS = 99_999_999;
 const ITEMS = ['T-001', 'T-002', 'T-003'];
 const KILLED = 'craftory is killed';
 const NAME = 'toy-T-001-1';
 const POLL_MS = 1000;
 const MAX_POLLS = 60;
+const LATE_MS = 8 * POLL_MS;
 const HAND_OFF_LINES = 12;
-const LAUNCH_LINES = [2, 10];
 const ELECTION_LINE = 9;
 const cutting = vi.hoisted(
   (): { cut: Cut | undefined; lines: number; last: string } => ({
@@ -50,15 +59,13 @@ vi.mock('../src/journal.ts', async (original) => {
   };
 });
 
-const hasLaunchAlone = ({ line, when }: Cut): boolean =>
-  LAUNCH_LINES.includes(when === 'after' ? line : line - 1);
-
-const CUTS = Array.from({ length: HAND_OFF_LINES }, (_, index) => index + 1)
-  .flatMap((line): readonly Cut[] => [
-    { line, when: 'before' },
-    { line, when: 'after' },
-  ])
-  .filter((cut) => !hasLaunchAlone(cut));
+const CUTS = Array.from(
+  { length: HAND_OFF_LINES },
+  (_, index) => index + 1,
+).flatMap((line): readonly Cut[] => [
+  { line, when: 'before' },
+  { line, when: 'after' },
+]);
 
 const STATUS = { kind: 'unknown', line: 'cut' } as const;
 const CLOSINGS = [
@@ -217,6 +224,99 @@ describe('a hand-off', () => {
     ]);
   });
 
+  describe('a launch with no session line', () => {
+    const LISTED = JSON.stringify([
+      { id: '0badc0de', sessionId: 'x' },
+      { name: NAME, id: '92888960', sessionId: FULL_ID, pid: NO_PROCESS },
+    ]);
+    const list = (listing: string) =>
+      writeFileSync(
+        run.claude,
+        `#!/bin/sh\necho "$1" >> '${join(root, 'commands')}'\n[ "$1" = agents ] && cat <<'EOF'\n${listing}\nEOF\n`,
+      );
+    const commands = () =>
+      readFileSync(join(root, 'commands'), 'utf8').trimEnd().split('\n');
+
+    beforeEach(() => {
+      append(launchIn(join(root, 'run-1')));
+    });
+
+    it('Given its session at work, When start is asked twice, Then its session line is written once and nothing is launched', async () => {
+      // Arrange
+      const sut = start;
+      const refusal = `an item is building: ${NAME}, no status in ${join(root, 'run-1')}`;
+      list(LISTED);
+
+      // Act
+      const first = await toEnd(sut(run));
+      const second = await toEnd(sut(run));
+
+      // Assert
+      expect([first, second]).toEqual([refusal, refusal]);
+      expect(commands()).toEqual(['agents']);
+      expect(journal().filter(({ kind }) => kind === 'session')).toEqual([
+        {
+          kind: 'session',
+          path: run.project.path,
+          name: NAME,
+          shortId: '92888960',
+          fullId: FULL_ID,
+          at: expect.any(String),
+        },
+      ]);
+    });
+
+    it('Given a listing that prints nothing, When start is asked, Then it throws, launches nothing and leaves the hand-off as it is', async () => {
+      // Arrange
+      const sut = start;
+      list('');
+      const before = kinds();
+
+      // Act
+      const end = await toEnd(sut(run));
+
+      // Assert
+      expect(end).toContain('JSON');
+      expect(commands()).toEqual(['agents']);
+      expect(kinds()).toEqual([...before, 'start']);
+    });
+
+    it('Given a session that is listed late, When start looks for it, Then it is found and nothing is launched', async () => {
+      // Arrange
+      const sut = start;
+      list('[]');
+
+      // Act
+      const started = sut(run);
+      started.catch(() => undefined);
+      await vi.advanceTimersByTimeAsync(LATE_MS);
+      list(LISTED);
+      const end = await toEnd(started);
+
+      // Assert
+      expect(end).toContain(`an item is building: ${NAME}`);
+      expect(new Set(commands())).toEqual(new Set(['agents']));
+    });
+
+    it('Given another start that launches meanwhile, When this one ends its look, Then it launches nothing', async () => {
+      // Arrange
+      const sut = start;
+      list('[]');
+
+      // Act
+      const started = sut(run);
+      started.catch(() => undefined);
+      await vi.advanceTimersByTimeAsync(LATE_MS);
+      append(launchIn(join(root, 'run-2')));
+      const end = await toEnd(started);
+
+      // Assert
+      expect(end).toBe(`an item is building: ${NAME}`);
+      expect(new Set(commands())).toEqual(new Set(['agents']));
+      expect(kinds()).not.toContain('settled');
+    });
+  });
+
   it.each(CLOSINGS)(
     'Given craftory killed after the stop of a run ended by $cause, When it is started again, Then the process the run left is ended once',
     async ({ cause, closing }) => {
```

```diff
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index f3bc005..f01a615 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -5,6 +5,7 @@ import {
   readdirSync,
   realpathSync,
   rmSync,
+  writeFileSync,
 } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
@@ -15,6 +16,7 @@ import {
   type Launch,
   launchSession,
   livenessOf,
+  namedSession,
   nextName,
   pidOf,
   resumeSession,
@@ -316,6 +318,60 @@ describe('resumeSession', () => {
   });
 });
 
+describe('namedSession', () => {
+  const NAMELESS = { id: '0badc0de', sessionId: 'x' };
+  const NAMED = { ...NAMELESS, name: FIRST_NAME };
+  let root: string;
+
+  beforeEach(() => {
+    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
+  });
+
+  afterEach(() => {
+    rmSync(root, { recursive: true, force: true });
+  });
+
+  it.each([
+    {
+      given: 'a session of that name after one with no name',
+      listed: [NAMELESS, NAMED],
+      expected: {
+        kind: 'session',
+        name: FIRST_NAME,
+        shortId: '0badc0de',
+        fullId: 'x',
+      },
+    },
+    { given: 'no session', listed: [], expected: undefined },
+    {
+      given: 'a session of another name',
+      listed: [{ ...NAMED, name: 'toy-F-005-10' }],
+      expected: undefined,
+    },
+    { given: 'an entry with no name', listed: [NAMELESS], expected: undefined },
+    {
+      given: 'an interactive session of that name, with no short id',
+      listed: [{ name: FIRST_NAME, sessionId: 'x' }],
+      expected: undefined,
+    },
+  ])(
+    'Given a listing with $given, When a session is looked for by its name, Then it is $expected',
+    ({ listed, expected }) => {
+      // Arrange
+      const sut = namedSession;
+      const claude = join(root, 'claude');
+      const answer = `#!/bin/sh\necho '${JSON.stringify(listed)}'\n`;
+      writeFileSync(claude, answer, { mode: 0o755 });
+
+      // Act
+      const result = sut(claude, root, FIRST_NAME);
+
+      // Assert
+      expect(result).toEqual(expected && { ...expected, path: root });
+    },
+  );
+});
+
 describe('pidOf', () => {
   let root: string;
 
diff --git a/test/start.test.ts b/test/start.test.ts
index 45949d3..2c80e97 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -433,13 +433,19 @@ describe('start', () => {
       appendFileSync(join(home, 'journal'), `${JSON.stringify(line)}\n`);
 
     // Act
-    await sut({ ...run, claude: stubClaude(root, 'finished', FULL_ID) });
+    const ended = sut({
+      ...run,
+      claude: stubClaude(root, 'finished', FULL_ID),
+    });
+    await vi.advanceTimersByTimeAsync(LOOK_MS);
+    await ended;
 
     // Assert
     expect(kinds()).toEqual([
       'launch',
       'session',
       'start',
+      'settled',
       'launch',
       'session',
       'status',
@@ -460,13 +466,19 @@ describe('start', () => {
     );
 
     // Act
-    await sut({ ...run, claude: stubClaude(root, 'finished', FULL_ID) });
+    const ended = sut({
+      ...run,
+      claude: stubClaude(root, 'finished', FULL_ID),
+    });
+    await vi.advanceTimersByTimeAsync(LOOK_MS);
+    await ended;
 
     // Assert
     expect(kinds()).toEqual([
       'start',
       'launch',
       'start',
+      'settled',
       'launch',
       'session',
       'status',
```

GREEN:

```diff
diff --git a/src/session-host.ts b/src/session-host.ts
index caef987..c6c42e2 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -1,6 +1,11 @@
 import { execFileSync, spawnSync } from 'node:child_process';
 import { journalPath } from './home.ts';
-import { appendEvent, readJournalSoFar, type StopCause } from './journal.ts';
+import {
+  appendEvent,
+  readJournalSoFar,
+  type StopCause,
+  type Transition,
+} from './journal.ts';
 import type { Project } from './registry.ts';
 import type { SessionSettings } from './session-settings.ts';
 
@@ -20,6 +25,7 @@ type DeadSession = StoppedSession & { readonly fullId: string };
 
 type ListedSession = {
   readonly id?: string;
+  readonly name?: string;
   readonly sessionId?: string;
   readonly pid?: number;
 };
@@ -61,11 +67,28 @@ const shortIdOf = (output: string): string => {
   return shortId;
 };
 
-const fullIdOf = (launch: Launch, shortId: string): string => {
-  const listed: readonly ListedSession[] = JSON.parse(
-    runClaude(launch.claude, launch.project.path, LISTING),
+// Throws when the listing prints nothing: that says nothing of a session.
+const sessionsAt = (claude: string, path: string): readonly ListedSession[] =>
+  JSON.parse(runClaude(claude, path, LISTING));
+
+export const namedSession = (
+  claude: string,
+  path: string,
+  name: string,
+): Transition | undefined => {
+  const listed = sessionsAt(claude, path).find(
+    (session) => session.name === name,
   );
-  const fullId = listed.find(({ id }) => id === shortId)?.sessionId;
+  if (listed?.id === undefined || listed.sessionId === undefined)
+    return undefined;
+  const { id, sessionId } = listed;
+  return { kind: 'session', path, name, shortId: id, fullId: sessionId };
+};
+
+const fullIdOf = (launch: Launch, shortId: string): string => {
+  const fullId = sessionsAt(launch.claude, launch.project.path).find(
+    ({ id }) => id === shortId,
+  )?.sessionId;
   if (fullId === undefined)
     throw new Error(`no listed session has the short id ${shortId}`);
   return fullId;
```

```diff
diff --git a/src/hand-off.ts b/src/hand-off.ts
index 74f505a..350a011 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -1,5 +1,8 @@
+import { delay } from './delay.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';
+import { namedSession } from './session-host.ts';
+import { readElection } from './state-dir.ts';
 
 type Of<Kind> = Extract<JournalEvent, { readonly kind: Kind }>;
 
@@ -13,6 +16,9 @@ export type Run = HandOff & {
   readonly fullId: string;
 };
 
+const LOOKS = 10;
+const LOOK_INTERVAL_MS = 1000;
+
 // The last launch of the project, with the lines of the project after it.
 export const lastHandOff = (
   home: string,
@@ -33,9 +39,17 @@ const isSettled = ({ since, stateDir }: HandOff): boolean =>
     (event) => event.kind === 'settled' && event.stateDir === stateDir,
   );
 
-export const unsettledRun = (home: string, path: string): Run | undefined => {
+export const unsettledHandOff = (
+  home: string,
+  path: string,
+): HandOff | undefined => {
   const last = lastHandOff(home, path);
-  if (last?.session === undefined || isSettled(last)) return undefined;
+  return last === undefined || isSettled(last) ? undefined : last;
+};
+
+export const unsettledRun = (home: string, path: string): Run | undefined => {
+  const last = unsettledHandOff(home, path);
+  if (last?.session === undefined) return undefined;
   const { shortId, fullId } = last.session;
   return { ...last, shortId, fullId };
 };
@@ -52,3 +66,34 @@ export const settle = (
   home: string,
   { path, stateDir }: Pick<HandOff, 'path' | 'stateDir'>,
 ): void => appendEvent(journalPath(home), { kind: 'settled', path, stateDir });
+
+const isUnseen = (home: string, { path, stateDir }: HandOff): boolean => {
+  const last = unsettledHandOff(home, path);
+  return last?.stateDir === stateDir && last.session === undefined;
+};
+
+// A launch line with no session line: the session may live, or still be starting.
+export const findLaunched = async (
+  claude: string,
+  home: string,
+  path: string,
+): Promise<void> => {
+  const last = unsettledHandOff(home, path);
+  if (last === undefined || !isUnseen(home, last)) return;
+  console.log(`${last.name} may have started: looking for it`);
+  for (let look = 0; look < LOOKS; look += 1) {
+    const session = namedSession(claude, path, last.name);
+    if (session !== undefined) return appendEvent(journalPath(home), session);
+    await delay(LOOK_INTERVAL_MS);
+    if (!isUnseen(home, last)) return;
+  }
+  settle(home, last);
+};
+
+// A launch that never started is the next step itself.
+export const promptAfter = ({
+  prompt,
+  session,
+  stateDir,
+}: HandOff): string | undefined =>
+  session === undefined ? prompt : readElection(stateDir)?.prompt;
```

```diff
diff --git a/src/start.ts b/src/start.ts
index bb800e3..c589ce8 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -5,10 +5,13 @@ import { GRACE_PERIOD_MS, resumeCrashed } from './crash.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
 import { delay } from './delay.ts';
 import {
+  findLaunched,
   lastHandOff,
   openRun,
+  promptAfter,
   type Run,
   settle,
+  unsettledHandOff,
   unsettledRun,
 } from './hand-off.ts';
 import { journalPath, runsPath } from './home.ts';
@@ -123,6 +126,7 @@ const recordEnd = async (run: Start): Promise<void> => {
 
 // What a craftory that was killed left undone.
 const carryOut = async (run: Start): Promise<void> => {
+  await findLaunched(run.claude, run.home, run.project.path);
   journalEnd(run);
   await settleRun(run);
 };
@@ -234,7 +238,7 @@ const namedItem = (run: Start): string | undefined =>
 
 // Another start may have launched an item while this one waited for a session to exit.
 const refuseBuilding = ({ home, project }: Start): void => {
-  const building = openRun(home, project.path);
+  const building = unsettledHandOff(home, project.path);
   if (building !== undefined)
     throw new Error(`an item is building: ${building.name}`);
 };
@@ -273,7 +277,7 @@ const buildNext = (run: Start): Promise<void> => {
   const election = last && readElection(last.stateDir);
   if (election !== undefined) recordElection(run.home, scope, election);
   tellRest(run, scope);
-  return buildFrom(run, itemToBuild(scope, election?.prompt));
+  return buildFrom(run, itemToBuild(scope, last && promptAfter(last)));
 };
 
 export const start = async (run: Start): Promise<void> => {
```

REFACTOR: `sessionsAt`, shared by `fullIdOf` and `namedSession`, is in the GREEN.

### Gate

`npm test`: 26 files, 451 tests.

### Commit

`feat: look for a launched session by its name before launching again`
