# Plan — split-cut-join

> Source: design doc `docs/design/split-cut-join.md` · Rulings `R-324 to R-337`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR.

```
 Part 1  the launch of a join: its line, its prompt, its run id; the files of a yield        R3, R5 (run id)
 Part 2  start goes on with the run of a session that yielded, and a kill never loses it      R2, R3, R4
 Part 3  a pause, a newer start, the cap, a changed copy, a failed check: no join             R5, R6
 Part 4  cut-mode=split and cut-mode-<item>=split are accepted                                R1
```

The order is on purpose: no command can ask for `split` before Part 4, so no commit offers a setting that does nothing or
does half. Until then, only the stub of the tests yields.

Parts 1 and 2 share src/hand-off.ts: Part 1 needs its types alone. Parts 2 and 3 share src/start.ts and the new test file:
merged, they would hold more than 40 new tests, and the kills must pass before what holds a join back is added.

All four were built in this order in a throwaway copy, from the diffs below. Each red was seen there, and the whole gate
passed after each part.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them. Take them out of this file with a script.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no suppression comment, no swallowed error. A command returns nothing, a query answers.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- `src` stays flat, one file per concept. src/processes.ts does not change: it cannot be mutated.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Never run the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the PRD, the lessons or the other docs: they come later.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The
commands are the public surface: `init` and `policy` change in Part 4, and `USAGE` in src/cli.ts is their only document.

Words: a session **yields** when it ends at a boundary with the status `YIELDED <run-id> <phase>`, and leaves a file
`resume.prompt`. A **join** is the launch of the next session of that run, in the same state directory. A join is **due**
from the yield to that launch.

```
 launch session status stop    launch{joins} session status stop    launch{joins} session status done stop settled run
 └──── toy-T-001-1 ───────┘    └──── toy-T-001-2 ────────────────┘  └──── toy-T-001-3 ─────────────────────────┘
```

Where the build differs from the design:

- **The second look of a join.** The design says that a slow look, with no comparison of the launch time, settles the second launch of a join. It cannot: `findLaunched` settles no join. What it does is write the line of a session that another start launched. The comparison stays, and the test in Part 3 is on that line.
- **An old retry line.** The change of `handOffOf` also stops a start that adopts a join from carrying out again a retry given before the yield. The test in Part 2 covers both.
- **The place of the tests.** Every test that needs a split run is in one new file, test/split.test.ts, in place of ten files. `split` in the rows of test/craft.test.ts gives way to `auto` in Part 1: those rows are on a value that is not known.
- **The kills.** 23 kills in place of 34 on the 17 lines, and one between the two files. A kill *before* a line is only tested where craftory acts between that line and the one above it: elsewhere it leaves the same state as the kill *after* the line above.

Where each clause of the evidence is proven:

| Clause | Test |
|---|---|
| Two sessions, one run; the estimate and the spend | Part 2, "yields twice then finishes" |
| Killed at each step | Part 2, "killed $when line $line", "between the removal of the two files" |
| The exit, with and without its pid in the listing | Part 2, "whose process lives on", "with no pid in the listing any more" |
| Between the launch line and the session line: alive, never started, listed late | Part 2, before line 8, after line 7, "listed late" |
| `resume.prompt` changes nothing; another run, no file | Part 2, "more flags and a line of text", the two rows after it. No `--join`: Part 1, `joinedRun` |
| The cap counts both sessions; the cap at the yield | Part 3, the two tests on the cap |
| A slow process beside session 2; a second look; an old retry | Part 2, "meanwhile", "retried before"; Part 3, "looked for" |
| A retry in the last session; a discard; the cleanup; the phase; the status view | Part 3, the GUARD tests |
| A pause, a newer start, a changed copy, a failed check, a changed policy | Part 3; the changed policy is in the test of the pause and in Part 1 |
| `start T-001` after a kill at the launch line of a join | Part 2, after line 7: each kill is followed by `start T-001`, but for a run that is settled |
| `split` is a mode | Part 4 |

## Part 1 — Launch a session that joins a run

### Context

- `src/journal.ts`: `joins?` on the kind `launch`.
- `src/state-dir.ts`: `readJoinPrompt` and `removeYield`, new, internal.
- `src/hand-off.ts`: `approvals?` and `joins?` on `HandOff`, and the type `Join`, internal. No code changes here before Part 2.
- `src/craft.ts`: `launchJoin` and `joinedRun`, new, internal. `launchRun`, private, takes the place of `launchEvent`. `findRunId` and `runIdIfAny` answer `joins` first.
- `test/craft.test.ts`: three new describe blocks before `recordSession`, and two rows of `CUT_MODES`.
- `test/state-dir.test.ts`: two new describe blocks before `readElection`.

```ts
export type Join = HandOff & { readonly approvals: Approvals; readonly runId: string };
export const launchCraft = (launch: CraftLaunch): void;              // unchanged for its callers
export const launchJoin = (host: Host, join: Join): void;            // Host = Pick<CraftLaunch, 'claude' | 'home' | 'project'>
export const joinedRun = (prompt: string): string | undefined;       // the first word after --join
export const readJoinPrompt = (stateDir: string): string | undefined;
export const removeYield = (stateDir: string): void;                 // status, then resume.prompt
```

```
/craft:run --policy push=always … --policy backlog-write=always --join swap-case-text        the whole prompt of a join
```

- No `--boundaries` and no `--config` in a join: craft reads both from the record of its run.
- The approvals, the hash of the hooks and the state directory come from the launch line, not from the project. `launchJoin` does not call `copyHooks`: the copy of the run is there, and its files are read-only.
- A session that joins prints the run key with the time of the first launch, before its own: its transcript gives no run id. Hence `joins`.
- `status` is removed before `resume.prompt`: the other order leaves a yield that names no run.
- docs/probes/PB8/state-1-resume.prompt.txt is a recorded file. The test reads it, and does not type it.
- `launchJoin`, `joinedRun`, `readJoinPrompt` and `removeYield` get their caller in Part 2.
- One mutant is equivalent: `hooks === undefined` always false, as JSON drops the key. A launch line older than the hook copies has none.

### TDD steps

**1. RED** — the two test files. Run test/craft.test.ts and test/state-dir.test.ts: 12 fail, 51 pass.

| Tests | Why they fail |
|---|---|
| `launchJoin` 2, `joinedRun` 3, `readJoinPrompt` 2, `removeYield` 3 | The function is not there: `sut is not a function` |
| the run of a session that joined one, `findRunId` | `joins` is not read: `no recorded transcript for the session` |
| the same, `runIdIfAny` | The same: undefined in place of `swap-case-text` |

GUARD, in the same diff: the two rows of `CUT_MODES` that move from `split` to `auto`. Both are unknown today, so `continue` or
the default holds. They must stay unknown once Part 4 accepts `split`.

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index a5bdb88..d05dd9f 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -14,9 +14,13 @@ import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import {
   type CraftLaunch,
   findRunId,
+  joinedRun,
   launchCraft,
+  launchJoin,
   recordRunId,
+  runIdIfAny,
 } from '../src/craft.ts';
+import type { Join } from '../src/hand-off.ts';
 import { isHookCopyChanged } from '../src/hook-copy.ts';
 import { readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
@@ -109,8 +113,8 @@ const CUT_MODES = [
   { given: 'compact', cutModes: { 'cut-mode': 'compact' }, mode: 'compact' },
   { given: 'continue', cutModes: { 'cut-mode': 'continue' }, mode: 'continue' },
   {
-    given: 'split, typed by hand',
-    cutModes: { 'cut-mode': 'split' },
+    given: 'auto, typed by hand',
+    cutModes: { 'cut-mode': 'auto' },
     mode: 'continue',
   },
   {
@@ -139,8 +143,8 @@ const CUT_MODES = [
     mode: 'continue',
   },
   {
-    given: 'compact, and split typed by hand for the item',
-    cutModes: { 'cut-mode': 'compact', 'cut-mode-T-001': 'split' },
+    given: 'compact, and auto typed by hand for the item',
+    cutModes: { 'cut-mode': 'compact', 'cut-mode-T-001': 'auto' },
     mode: 'compact',
   },
 ];
@@ -152,6 +156,27 @@ const randomFrom = (seed: number) => {
     return state % bound;
   };
 };
+// What the first session of a split run left.
+const JOIN_PROMPT = readFileSync(
+  join(
+    import.meta.dirname,
+    '..',
+    'docs',
+    'probes',
+    'PB8',
+    'state-1-resume.prompt.txt',
+  ),
+  'utf8',
+);
+const JOINED_ID = 'swap-case-text';
+const JOIN_ENTRIES = [
+  'push=always',
+  'propose=always',
+  'integrate=never',
+  'teardown=never',
+  'external-send=never',
+  'backlog-write=always',
+];
 const SESSION = { fullId: FULL_ID, at: INSTANT };
 const TRANSCRIPTS = [
   { name: 'the run key opening a stdout', transcript: FIXTURE },
@@ -372,6 +397,140 @@ describe('craft', () => {
     });
   });
 
+  describe('launchJoin', () => {
+    let host: Pick<CraftLaunch, 'claude' | 'home' | 'project'>;
+    let due: Join;
+
+    beforeEach(() => {
+      const checkout = join(root, 'checkout');
+      mkdirSync(checkout);
+      host = {
+        claude: stubClaude(root, 'ok', FULL_ID),
+        home,
+        project: {
+          name: 'toy',
+          path: checkout,
+          backlog: 'BACKLOG.md',
+          engine: 'craft',
+          channel: 'slack',
+          policy: { push: 'always', propose: 'always', integrate: 'always' },
+          config: 'toy',
+          cutModes: { 'cut-mode': 'compact' },
+        },
+      };
+      due = {
+        path: checkout,
+        item: ITEM,
+        name: 'toy-T-001-1',
+        prompt: '/craft:run T-001',
+        stateDir: join(home, 'run-a1'),
+        approvals: { push: 'always', propose: 'always' },
+        hooks: 'the hash of the first launch',
+        at: INSTANT,
+        session: undefined,
+        retry: undefined,
+        since: [],
+        runId: JOINED_ID,
+      };
+    });
+
+    it('Given a policy, a config name and a cut mode set since the first launch, When its run is joined, Then the prompt holds the approvals of that launch and the run id alone, in the same state directory, and the hooks are not copied again', () => {
+      // Arrange
+      const sut = launchJoin;
+      const flags = JOIN_ENTRIES.flatMap((entry) => ['--policy', entry]);
+      const prompt = `/craft:run ${flags.join(' ')} --join ${JOINED_ID}`;
+
+      // Act
+      sut(host, due);
+
+      // Assert
+      const args = calls(root)[0]?.args ?? [];
+      const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
+      expect(args.at(-1)).toBe(prompt);
+      expect(settings).toEqual(
+        sessionSettings(home, due.stateDir, JOIN_ENTRIES),
+      );
+      expect(readJournal(join(home, 'journal'))).toEqual([
+        {
+          kind: 'launch',
+          path: due.path,
+          name: 'toy-T-001-1',
+          item: ITEM,
+          prompt,
+          flags,
+          approvals: due.approvals,
+          stateDir: due.stateDir,
+          hooks: due.hooks,
+          joins: JOINED_ID,
+          at: INSTANT,
+        },
+        expect.objectContaining({ kind: 'session', name: 'toy-T-001-1' }),
+      ]);
+      expect(readdirSync(home)).toEqual(['journal']);
+    });
+
+    it('Given a state directory that holds a status, When its run is joined, Then it throws and nothing is journaled', () => {
+      // Arrange
+      const sut = launchJoin;
+      mkdirSync(due.stateDir);
+      writeFileSync(join(due.stateDir, 'status'), 'YIELDED other build\n');
+
+      // Act / Assert
+      expect(() => sut(host, due)).toThrow(
+        `the state directory already holds a status: ${due.stateDir}`,
+      );
+      expect(readdirSync(home)).toEqual(['run-a1']);
+    });
+  });
+
+  describe('joinedRun', () => {
+    it.each([
+      { given: 'the recorded prompt', prompt: JOIN_PROMPT, runId: JOINED_ID },
+      {
+        given: 'a prompt with more flags and a line of text',
+        prompt: `${JOIN_PROMPT.trimEnd()} --policy integrate=always\nMerge it.\n`,
+        runId: JOINED_ID,
+      },
+      {
+        given: 'a prompt that joins nothing',
+        prompt: `/craft:run ${JOINED_ID}\n`,
+        runId: undefined,
+      },
+    ])(
+      'Given $given, When its run is read, Then it is $runId',
+      ({ prompt, runId }) => {
+        // Arrange
+        const sut = joinedRun;
+
+        // Act
+        const result = sut(prompt);
+
+        // Assert
+        expect(result).toBe(runId);
+      },
+    );
+  });
+
+  describe('the run of a session that joined one', () => {
+    it.each([
+      { name: 'findRunId', read: findRunId },
+      { name: 'runIdIfAny', read: runIdIfAny },
+    ])(
+      'Given a session that joined a run and recorded no event, When $name reads its run, Then it is the one it joined',
+      ({ read }) => {
+        // Arrange
+        const sut = read;
+        const session = { ...SESSION, joins: JOINED_ID };
+
+        // Act
+        const result = sut(home, session);
+
+        // Assert
+        expect(result).toBe(JOINED_ID);
+      },
+    );
+  });
+
   const recordSession = (fullId: string, transcript: string): void => {
     const path = join(root, `${fullId}.jsonl`);
     writeFileSync(path, transcript);
diff --git a/test/state-dir.test.ts b/test/state-dir.test.ts
index 2923cac..04ec11f 100644
--- a/test/state-dir.test.ts
+++ b/test/state-dir.test.ts
@@ -1,4 +1,5 @@
 import {
+  mkdirSync,
   mkdtempSync,
   readdirSync,
   rmSync,
@@ -13,7 +14,9 @@ import {
   createStateDir,
   holdsStatus,
   readElection,
+  readJoinPrompt,
   readStatus,
+  removeYield,
 } from '../src/state-dir.ts';
 
 const OWNER_ONLY_MODE = 0o700;
@@ -166,6 +169,61 @@ describe('state dir', () => {
     });
   });
 
+  describe('readJoinPrompt', () => {
+    it.each([
+      { given: 'a prompt', content: '/craft:run --join é\n' },
+      { given: 'no prompt', content: undefined },
+    ])(
+      'Given a state dir with $given to join, When it is read, Then its content is returned as written, if any',
+      ({ content }) => {
+        // Arrange
+        const sut = readJoinPrompt;
+        const stateDir = createStateDir(parent);
+        if (content !== undefined)
+          writeFileSync(join(stateDir, 'resume.prompt'), content);
+
+        // Act
+        const result = sut(stateDir);
+
+        // Assert
+        expect(result).toBe(content);
+      },
+    );
+  });
+
+  describe('removeYield', () => {
+    it.each([
+      { given: 'the two files of a yield', files: ['status', 'resume.prompt'] },
+      { given: 'nothing', files: [] },
+    ])(
+      'Given a state dir with $given, When the yield is removed, Then the directory is empty',
+      ({ files }) => {
+        // Arrange
+        const sut = removeYield;
+        const stateDir = createStateDir(parent);
+        for (const file of files) writeFileSync(join(stateDir, file), '');
+
+        // Act
+        sut(stateDir);
+
+        // Assert
+        expect(readdirSync(stateDir)).toEqual([]);
+      },
+    );
+
+    it('Given a status that cannot be removed, When the yield is removed, Then it throws and the prompt is still there', () => {
+      // Arrange
+      const sut = removeYield;
+      const stateDir = createStateDir(parent);
+      mkdirSync(join(stateDir, 'status'));
+      writeFileSync(join(stateDir, 'resume.prompt'), '');
+
+      // Act / Assert
+      expect(() => sut(stateDir)).toThrow('status');
+      expect(readdirSync(stateDir)).toContain('resume.prompt');
+    });
+  });
+
   describe('readElection', () => {
     it('Given the state dir of a real run that elected an item, When its election is read, Then the rationale and the prompt are returned as written', () => {
       // Arrange
```

**2. GREEN**

```diff
diff --git a/src/craft.ts b/src/craft.ts
index 66633f3..a4a0289 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -1,7 +1,7 @@
 import { statSync } from 'node:fs';
-import { approvalsOf, entriesOf } from './approvals.ts';
+import { type Approvals, approvalsOf, entriesOf } from './approvals.ts';
 import { cutModeOf } from './cut-mode.ts';
-import type { Run } from './hand-off.ts';
+import type { Join, Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { copyHooks, hookHash } from './hook-copy.ts';
 import { appendEvent, type Transition } from './journal.ts';
@@ -21,21 +21,33 @@ export type CraftLaunch = {
 
 type LaunchedItem = Pick<CraftLaunch, 'project' | 'item'>;
 
-type LaunchedSession = Pick<Run, 'fullId' | 'at'>;
+type Host = Pick<CraftLaunch, 'claude' | 'home' | 'project'>;
+
+type Opening = Pick<
+  Extract<Transition, { readonly kind: 'launch' }>,
+  'item' | 'stateDir' | 'flags' | 'approvals' | 'hooks' | 'joins'
+>;
+
+type LaunchedSession = Pick<Run, 'fullId' | 'at' | 'joins'>;
 
 type TranscriptEntry = {
   readonly toolUseResult?: { readonly stdout?: string };
 };
 
 const RUN_COMMAND = '/craft:run';
+const JOIN_FLAG = '--join';
+const JOINED = /--join (\S+)/;
 const WORD_SEPARATOR = ' ';
 // What craft prints when it opens a run: its id, the time to the second, the path of its ledger.
 // The name of a file holds 255 bytes, `.md` included: a longer id names no ledger.
 const RUN_KEY =
   /^([a-z0-9][a-z0-9-]{0,251})@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})Z .*\/craft-runs\/\1\.md$/gm;
 
+const policyFlags = (policy: Approvals): readonly string[] =>
+  entriesOf(policy).flatMap((entry) => ['--policy', entry]);
+
 const flagsOf = ({ project, item }: LaunchedItem): readonly string[] => [
-  ...entriesOf(project.policy).flatMap((entry) => ['--policy', entry]),
+  ...policyFlags(project.policy),
   '--boundaries',
   cutModeOf(project, item),
   ...(project.config === undefined ? [] : ['--config', project.config]),
@@ -46,39 +58,53 @@ const refuseStale = (stateDir: string): void => {
     throw new Error(`the state directory already holds a status: ${stateDir}`);
 };
 
-const launchEvent = (
-  { home, project, item, stateDir }: CraftLaunch,
-  name: string,
-  prompt: string,
-): Transition => ({
-  kind: 'launch',
-  path: project.path,
-  item,
-  name,
-  prompt,
-  flags: flagsOf({ project, item }),
-  approvals: approvalsOf(project.policy),
-  stateDir,
-  hooks: hookHash(home, stateDir),
-});
+const launchRun = (
+  { claude, home, project }: Host,
+  opening: Opening,
+  ending: readonly string[],
+): void => {
+  const { item, stateDir, flags, approvals } = opening;
+  const { path } = project;
+  const prompt = [RUN_COMMAND, ...flags, ...ending].join(WORD_SEPARATOR);
+  const name = nextName(home, project, item);
+  const line = { kind: 'launch', path, name, prompt, ...opening } as const;
+  appendEvent(journalPath(home), line);
+  const settings = sessionSettings(home, stateDir, entriesOf(approvals));
+  launchSession({ claude, home, project, name, prompt, settings });
+};
 
 export const launchCraft = (launch: CraftLaunch): void => {
-  const { claude, home, project, item, stateDir } = launch;
+  const { home, project, item, stateDir } = launch;
   refuseStale(stateDir);
-  const prompt = [RUN_COMMAND, ...flagsOf(launch), item].join(WORD_SEPARATOR);
-  const name = nextName(home, project, item);
   copyHooks(home, stateDir);
-  appendEvent(journalPath(home), launchEvent(launch, name, prompt));
-  launchSession({
-    claude,
-    home,
-    project,
-    name,
-    prompt,
-    settings: sessionSettings(home, stateDir, entriesOf(project.policy)),
-  });
+  const opening = {
+    item,
+    stateDir,
+    flags: flagsOf(launch),
+    approvals: approvalsOf(project.policy),
+    hooks: hookHash(home, stateDir),
+  };
+  launchRun(launch, opening, [item]);
 };
 
+// craft takes no other flag than the policy beside the join: its record holds the rest.
+export const launchJoin = (host: Host, join: Join): void => {
+  const { item, stateDir, approvals, hooks, runId: joins } = join;
+  refuseStale(stateDir);
+  const opening = {
+    item,
+    stateDir,
+    flags: policyFlags(approvals),
+    approvals,
+    ...(hooks === undefined ? {} : { hooks }),
+    joins,
+  };
+  launchRun(host, opening, [JOIN_FLAG, joins]);
+};
+
+export const joinedRun = (prompt: string): string | undefined =>
+  JOINED.exec(prompt)?.[1];
+
 const stdoutOf = ({ toolUseResult }: TranscriptEntry): string =>
   toolUseResult?.stdout ?? '';
 
@@ -100,10 +126,12 @@ const runIdIn = (
     .find((runId) => runId !== undefined);
 };
 
+// A session that joins a run prints a key older than its own launch.
 export const findRunId = (
   home: string,
-  { fullId, at }: LaunchedSession,
+  { fullId, at, joins }: LaunchedSession,
 ): string | undefined => {
+  if (joins !== undefined) return joins;
   const transcript = transcriptOf(home, fullId);
   if (transcript === undefined)
     throw new Error(`no recorded transcript for the session ${fullId}`);
@@ -115,9 +143,10 @@ export const runIdIfAny = (
   home: string,
   session: LaunchedSession,
 ): string | undefined =>
-  transcriptOf(home, session.fullId) === undefined
+  session.joins ??
+  (transcriptOf(home, session.fullId) === undefined
     ? undefined
-    : findRunId(home, session);
+    : findRunId(home, session));
 
 export const recordRunId = (home: string, session: LaunchedSession): void => {
   const runId = findRunId(home, session);
diff --git a/src/hand-off.ts b/src/hand-off.ts
index f3c6874..4033ded 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -1,3 +1,4 @@
+import type { Approvals } from './approvals.ts';
 import { delay } from './delay.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';
@@ -15,11 +16,20 @@ export type HandOff = Pick<
 > & {
   // Set on a cleanup: the state directory of the run it cleans.
   readonly cleans?: string;
+  // These two come from the launch of an item: a cleanup has none.
+  readonly approvals?: Approvals;
+  readonly joins?: string;
   readonly session: Of<'session'> | undefined;
   readonly retry: Of<'retry'> | undefined;
   readonly since: readonly JournalEvent[];
 };
 
+// The hand-off of a session that yielded, with the run that the next session joins.
+export type Join = HandOff & {
+  readonly approvals: Approvals;
+  readonly runId: string;
+};
+
 export type Run = HandOff & {
   readonly shortId: string;
   readonly fullId: string;
diff --git a/src/journal.ts b/src/journal.ts
index 47de3c7..3e8d96e 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -26,6 +26,8 @@ export type Transition =
       readonly stateDir: string;
       // The hash of the hook copy of the session. The lines written before there was one have none.
       readonly hooks?: string;
+      // The run that this session goes on with. None on the launch that opens a run.
+      readonly joins?: string;
     }
   | {
       readonly kind: 'session';
diff --git a/src/state-dir.ts b/src/state-dir.ts
index 2a7b367..126420d 100644
--- a/src/state-dir.ts
+++ b/src/state-dir.ts
@@ -10,6 +10,7 @@ import { runsPath } from './home.ts';
 
 const RUN_DIR_PREFIX = 'run-';
 const STATUS_FILE = 'status';
+const JOIN_FILE = 'resume.prompt';
 const RATIONALE_FILE = 'next.md';
 const PROMPT_FILE = 'next.prompt';
 
@@ -43,6 +44,16 @@ export const readStatus = (stateDir: string): string =>
 export const removeStatus = (stateDir: string): void =>
   rmSync(join(stateDir, STATUS_FILE), { force: true });
 
+// What a session that yielded leaves for the one after it.
+export const readJoinPrompt = (stateDir: string): string | undefined =>
+  holds(stateDir, JOIN_FILE) ? read(stateDir, JOIN_FILE) : undefined;
+
+// The status goes first: left alone, it would read as a yield that names no run.
+export const removeYield = (stateDir: string): void => {
+  removeStatus(stateDir);
+  rmSync(join(stateDir, JOIN_FILE), { force: true });
+};
+
 export const readElection = (stateDir: string): Election | undefined => {
   if (!holds(stateDir, PROMPT_FILE)) return undefined;
   return {
```

Then run the two files again: 63 pass.

REFACTOR: none. `launchRun` is in the GREEN: two launches share it.

### Gate

The three at the same time, in one Bash call, with a timeout of 600,000 ms. Put the output in files outside the working tree.

```sh
OUT=$(mktemp -d); npm run typecheck > "$OUT/types" 2>&1 & a=$!; npm run lint > "$OUT/lint" 2>&1 & b=$!; npm run test:unit > "$OUT/unit" 2>&1 & c=$!; wait $a; echo "types $?"; wait $b; echo "lint $?"; wait $c; echo "unit $?"; grep -E "^ FAIL|Tests |Test Files" "$OUT/unit"
```

2,532 tests pass, in 2 to 4 minutes. Each of the three exit codes is 0. When the call goes to the background, wait for its end.

### Commit

`feat: launch a session that joins the run of another one`

## Part 2 — Go on with the run of a session that yielded

### Context

- `src/hand-off.ts`: `joinAfter`, new, internal; `isSame`, private, shared by `stillUnsettled` and `isUnseen`; `handOffOf` and `findLaunched`.
- `src/leftovers.ts`: `settleAfterExit` writes no `settled` line while a join is due.
- `src/start.ts`: `yieldOutcome`, `isJoining`, `dueJoin` and `joinYielded`, new and private; `reportedEnd`, `endOf`, `settleRun`, `build` and `start`.
- `test/claude-stub.ts`: the modes `split` and `joining`.
- `test/split.test.ts`: new. It uses `openScene`, `cutAt`, `withCuts`, `attach`, `nextPolls`, `toEnd` of test/scene.ts, which does not change.
- `test/start.test.ts`: the yielded row of the table of statuses.

```ts
export const joinAfter = (last: HandOff): Join | undefined;   // a query on the journal lines alone
```

| The last hand-off | A join is due |
|---|---|
| Its last closing line (`status`, `blocked`, `capped`, `halted`) is a yielded status | yes |
| It is a join with no `session` line and no closing line | yes, with its own `joins` |
| An outcome follows the yield, or it is a cleanup | no |

```
 status line ─► read the pid ─► claude stop ─► stop line ─► wait for the exit ─► end the leftovers ─► no settled line
 remove status, then resume.prompt ─► launch line ─► claude --bg ─► session line ─► the wait and the end of any run
```

- **Why the journal goes first.** The files are removed after the `status` line. A start that finds the files gone reads the yield in the journal: `isJoining`.
- **The wait for the exit.** With a pid listed, `settleAfterExit` waits for its exit. With none, the session may still be exiting: `settleRun` waits `EXIT_LIMIT_MS`, 5 s. Only when a join is due: any other end waits no more than today.
- **`ended` in `start`.** A join that is launched and not seen has no `Run`: `unsettledRun` is undefined, and `start T-001` would build T-001 again. `unsettledHandOff` sees it.
- **`at`.** The sessions of a run share one state directory. Without the time of the launch line, a process that ends session 1 takes session 2 for it, and kills its processes.
- `resume.prompt` is compared, never launched. A text in it changes nothing.
- The stub: `split` yields at the launches 1 and 2 with the recorded files of docs/probes/PB8/, then finishes. `joining` yields at launch 1, and the session of launch 2 works until the test writes a status. A retry of a session finishes it.
- The recorded transcript of the stub names the run `reverse-text`, and the recorded yields name `swap-case-text`. So a `run` line with `swap-case-text` proves that `joins` was read.
- The stub yields before it answers, and its pid does not exist: a whole split run passes with no poll. To change a file of a yield, a test kills craftory after the `session` line, changes the file, then starts again.
- `toEnd` moves the clock. A test that moves it by itself starts with `go`, and calls `toEnd` last.
- The 17 lines of the split run, by number: 1 start, 2 backlog, 3 launch, 4 session, 5 status, 6 stop, 7 to 10 the same four, 11 launch, 12 session, 13 status, 14 done, 15 stop, 16 settled, 17 run.
- One mutant is equivalent: `event.status.kind === 'yielded'` always true, as only that status has a `runId`.

### TDD steps

**1. RED** — the three test files. Run test/split.test.ts and test/start.test.ts: 34 fail, 49 pass. In each, a yielded status blocks the item today.

| Tests | What the code does instead |
|---|---|
| "yields twice then finishes" and "whose process lives on after its stop" | start ends with `T-001 is blocked: YIELDED swap-case-text implementation` |
| "killed $when line $line": after 3 to 10, before 4, 6, 7, 8, 10 | After the kill the item is blocked or stays blocked: one or two commands in place of six |
| the same: after 11 to 17, before 11, 12, 15 | There is no such line: the first start ends blocked, and nothing kills it |
| "between the removal of the two files", "more flags and a line of text" | One launch in place of three |
| "with no pid in the listing any more" | No second launch after five seconds |
| "listed late" | There is no join: the last line is `state`, not `session` |
| "another one joins the run meanwhile" | The first start kills the process of the second session: `SIGKILL` |
| "retried before its session yielded" | `openRun` takes the old retry: its lines hold the yield, so the run reads as closed |
| "left a prompt that joins another run", "left no prompt" and the row of test/start.test.ts | The item is blocked with the status as its reason, not with the reason of the prompt |

GUARD, in the same diff: "a cleanup that ends with a yield". A cleanup is told and settled today. It fails if `joinAfter` forgets
that a cleanup has no approvals.

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index 29f22a2..efb7358 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -1,5 +1,11 @@
 import { execFileSync } from 'node:child_process';
-import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
+import {
+  appendFileSync,
+  constants,
+  copyFileSync,
+  readFileSync,
+  writeFileSync,
+} from 'node:fs';
 import { join } from 'node:path';
 import type { SessionSettings } from '../src/session-settings.ts';
 import { endTurn, stateDirIn, writeElection, writeStatus } from './session.ts';
@@ -47,6 +53,8 @@ appendFileSync(
 // Modes `dirty`, `lost` and `crashed`: the same as `unmerged`, but a cleanup ends blocked, writes nothing, or dies.
 // Mode `refused`: the same as `unmerged`, for each session of an item.
 // Mode `forgotten`: the same as `faithful`, but the first session is no longer listed, and a stop of it fails.
+// Mode `split`: the same as `faithful`, but the first two sessions yield, as the ones that were recorded.
+// Mode `joining`: the first session yields, and the second has no status until the test writes it.
 // The other modes are the same as `faithful`, but for a check session, which has no prompt.
 // Modes `hookless` and `envless`: its hooks do not run, or get no env. With `resumed-`, at its resume only.
 // Mode `late`: its first listing has no pid.
@@ -61,6 +69,22 @@ const CHECKED = [
   'copying',
 ];
 const UNMERGED = ['unmerged', 'dirty', 'lost', 'crashed', 'refused'];
+// The launch whose session has no status until the test writes it.
+const WORKING_BY_MODE: Readonly<Record<string, number>> = {
+  working: 0,
+  joining: 1,
+};
+const YIELDS_BY_MODE: Readonly<Record<string, number>> = {
+  split: 2,
+  joining: 1,
+};
+const RECORDED_YIELDS = join(
+  import.meta.dirname,
+  '..',
+  'docs',
+  'probes',
+  'PB8',
+);
 const recorded = (): readonly (readonly string[])[] =>
   readFileSync(record, 'utf8')
     .trimEnd()
@@ -144,13 +168,28 @@ const endResumed = (launches: readonly (readonly string[])[]): void => {
     writeFileSync(join(stateDirIn(launch), 'status'), FINISHED, { flag: 'wx' });
 };
 
+const yieldAt = (launch: readonly string[], index: number): void => {
+  const recordedAs = join(RECORDED_YIELDS, `state-${index + 1}-`);
+  const stateDir = stateDirIn(launch);
+  copyFileSync(
+    `${recordedAs}resume.prompt.txt`,
+    join(stateDir, 'resume.prompt'),
+  );
+  // craft refuses to write a status over another one.
+  copyFileSync(
+    `${recordedAs}status.txt`,
+    join(stateDir, 'status'),
+    constants.COPYFILE_EXCL,
+  );
+};
+
 const endRunAt = (index: number): void => {
   process.stdout.write(`backgrounded · ${idAt(index)} · ${args[2]}\n`);
   if (isCheck(args)) {
     startCheck(args);
     return;
   }
-  if (mode === 'working' && index === 0) return;
+  if (WORKING_BY_MODE[mode] === index) return;
   endTurn(args, fullIdAt(index));
   if (isCleanup(args)) {
     if (mode !== 'lost' && mode !== 'crashed') report(args);
@@ -164,6 +203,10 @@ const endRunAt = (index: number): void => {
     writeStatus(args, BLOCKED);
     return;
   }
+  if (index < (YIELDS_BY_MODE[mode] ?? 0)) {
+    yieldAt(args, index);
+    return;
+  }
   if (args.at(-1)?.endsWith(ELECTING_ITEM))
     writeElection(args, 'It is urgent.\n', '/craft:run T-003\n');
   writeStatus(args, FINISHED);
@@ -193,6 +236,8 @@ if (
     'working',
     'blocked',
     'forgotten',
+    'split',
+    'joining',
     ...UNMERGED,
     ...CHECKED,
   ].includes(mode)
diff --git a/test/split.test.ts b/test/split.test.ts
new file mode 100644
index 0000000..e859608
--- /dev/null
+++ b/test/split.test.ts
@@ -0,0 +1,401 @@
+import { once } from 'node:events';
+import { readFileSync, rmSync, writeFileSync } from 'node:fs';
+import { join } from 'node:path';
+import { afterEach, describe, expect, it, vi } from 'vitest';
+import { offerOf } from '../src/estimate.ts';
+import { openRun } from '../src/hand-off.ts';
+import type * as Journal from '../src/journal.ts';
+import type { Transition } from '../src/journal.ts';
+import { start } from '../src/start.ts';
+import { answerBefore, calls } from './claude.ts';
+import { startProcess } from './process.ts';
+import {
+  type Cut,
+  cutAt,
+  nextPolls,
+  openScene,
+  promptOf,
+  type Scene,
+  sessionIdOf,
+  toEnd,
+} from './scene.ts';
+import { stateDirIn, writeStatus } from './session.ts';
+
+vi.mock('../src/journal.ts', async (original) => {
+  const { withCuts } = await import('./scene.ts');
+  return withCuts(await original<typeof Journal>());
+});
+
+// The run that the recorded sessions yielded.
+const RUN_ID = 'swap-case-text';
+const ITEM = 'T-001';
+const BACKLOG = `- [ ] **${ITEM}** Item\n  - deps: none\n`;
+const JOIN_PROMPT = `/craft:run --policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always --join ${RUN_ID}`;
+const YIELD_KINDS = ['launch', 'session', 'status', 'stop'];
+const TURN_TOKENS = 87_598;
+const EXIT_LIMIT_POLLS = 5;
+const LATE_POLLS = 8;
+const SESSION_LINE = 4;
+const STATUS_LINE = 5;
+const STOP_LINE = 6;
+const LAUNCH_LINE = 7;
+const LINES = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
+// craftory calls `claude` or removes files right before these lines. Before another one, a kill leaves what the line above it left.
+const LINES_AFTER_AN_EFFECT = [4, 6, 7, 8, 10, 11, 12, 15];
+const CUTS = [
+  ...LINES.map((line) => ({ when: 'after' as const, line })),
+  ...LINES_AFTER_AN_EFFECT.map((line) => ({ when: 'before' as const, line })),
+];
+
+describe('a split run', () => {
+  let scene: Scene;
+
+  afterEach(() => {
+    scene.close();
+  });
+
+  const open = (mode: 'split' | 'joining'): void => {
+    scene = openScene(mode, 'MERGED', BACKLOG);
+  };
+  const countOf = (kind: string): number =>
+    scene.kinds().filter((other) => other === kind).length;
+  const bgCalls = () =>
+    calls(scene.root)
+      .map(({ args }) => args)
+      .filter(([command]) => command === '--bg');
+  const launches = () => bgCalls().filter(([, option]) => option === '--name');
+  const prompts = () => launches().map((args) => args.at(-1));
+  const stateDir = (): string => stateDirIn(launches()[0] ?? []);
+  // A kill can make `claude stop` run again: a stop right after the same stop counts once.
+  const spent = () =>
+    calls(scene.root)
+      .filter(({ args }) => args[0] !== 'agents')
+      .map(({ args }) => (args[0] === 'stop' ? args.join(' ') : args.at(-1)))
+      .filter(
+        (command, index, all) =>
+          !command?.startsWith('stop ') || command !== all[index - 1],
+      );
+  const killAt = async (when: Cut['when'], line: number): Promise<string> => {
+    cutAt({ when, line, kind: '' });
+    const end = await toEnd(start(scene.run));
+    cutAt(undefined);
+    return end;
+  };
+  // The test moves the clock: `toEnd` would move it too.
+  const go = (started: Promise<void>): Promise<void> => {
+    started.catch(() => undefined);
+    return started;
+  };
+  const joinLine = (at = 'toy-T-001-2'): Transition => {
+    const first = scene.journal().find(({ kind }) => kind === 'launch');
+    if (first?.kind !== 'launch') throw new Error('no launch in the journal');
+    return { ...first, name: at, prompt: JOIN_PROMPT, joins: RUN_ID };
+  };
+  const sessionLine = (session: number): Transition => ({
+    kind: 'session',
+    path: scene.path,
+    name: `toy-T-001-${session}`,
+    shortId: `aaaaaaa${session}`,
+    fullId: sessionIdOf(session),
+  });
+
+  it('Given an item in split that yields twice then finishes, When it is started, Then it is done in three sessions of one run, whose spend is one figure', async () => {
+    // Arrange
+    const sut = start;
+    open('split');
+
+    // Act
+    const started = go(sut(scene.run));
+    await nextPolls(0);
+    const atOnce = launches().length;
+    const end = await toEnd(started);
+
+    // Assert
+    const runs = scene
+      .journal()
+      .flatMap((line) => (line.kind === 'run' ? [line.runId] : []));
+    const alike = { title: 'Item', size: 'S', done: false, deps: [] };
+    const items = [
+      { ...alike, id: ITEM },
+      { ...alike, id: 'T-002' },
+    ];
+    const offer = offerOf(scene.home, scene.run.project, items, 'T-002');
+    expect(end).toBe('ended');
+    // Each pid was listed and had exited: nothing waits.
+    expect(atOnce).toBe(3);
+    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
+    expect(new Set(launches().map(stateDirIn)).size).toBe(1);
+    expect(scene.kinds().slice(3)).toEqual([
+      'start',
+      'backlog',
+      ...YIELD_KINDS,
+      ...YIELD_KINDS,
+      'launch',
+      'session',
+      'status',
+      'done',
+      'stop',
+      'settled',
+      'run',
+      'state',
+    ]);
+    expect(runs).toEqual([RUN_ID]);
+    expect(offer?.line.tokens).toBe(3 * TURN_TOKENS);
+    expect(
+      scene.printed().filter((line) => line.startsWith('the run ')),
+    ).toEqual([
+      `the run ${RUN_ID} of ${ITEM} goes on in a new session`,
+      `the run ${RUN_ID} of ${ITEM} goes on in a new session`,
+    ]);
+  });
+
+  it.each(CUTS)(
+    'Given craftory killed $when line $line of a split run, When it is started again, Then no two sessions live at once and each join is launched once',
+    async ({ when, line }) => {
+      // Arrange
+      const sut = start;
+      open('split');
+      const killed = await killAt(when, line);
+      // An item whose run is settled is built again when it is named.
+      const item = scene.kinds().includes('settled') ? undefined : ITEM;
+
+      // Act
+      const end = await toEnd(sut({ ...scene.run, item }));
+
+      // Assert
+      expect(killed).toContain(`killed ${when}`);
+      expect(end).toBe('ended');
+      expect(spent()).toEqual([
+        promptOf(ITEM),
+        'stop aaaaaaa1',
+        JOIN_PROMPT,
+        'stop aaaaaaa2',
+        JOIN_PROMPT,
+        'stop aaaaaaa3',
+      ]);
+      expect([countOf('status'), countOf('done')]).toEqual([3, 1]);
+    },
+  );
+
+  it('Given craftory killed between the removal of the two files of a yield, When it is started again, Then the run is joined once', async () => {
+    // Arrange
+    const sut = start;
+    open('split');
+    await killAt('before', LAUNCH_LINE);
+    writeFileSync(join(stateDir(), 'resume.prompt'), '');
+
+    // Act
+    const end = await toEnd(sut({ ...scene.run, item: ITEM }));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
+  });
+
+  it('Given a session that yielded and whose process lives on after its stop, When start goes on, Then its run is joined only after the exit', async () => {
+    // Arrange
+    const sut = start;
+    open('split');
+    const exit = scene.attach(1);
+    const started = go(sut(scene.run));
+
+    // Act
+    await nextPolls(EXIT_LIMIT_POLLS + 2);
+    const whileAlive = launches().length;
+    await exit();
+
+    // Assert
+    expect(await toEnd(started)).toBe('ended');
+    expect(whileAlive).toBe(1);
+    expect(launches()).toHaveLength(3);
+  });
+
+  it('Given craftory killed while a session that yielded exits, with no pid in the listing any more, When it is started again, Then its run is joined after five seconds', async () => {
+    // Arrange
+    const sut = start;
+    open('joining');
+    await killAt('after', STOP_LINE);
+
+    // Act
+    const started = go(sut(scene.run));
+    await nextPolls(EXIT_LIMIT_POLLS - 1);
+    const before = launches().length;
+    await nextPolls(1);
+
+    // Assert
+    expect([before, launches().length]).toEqual([1, 2]);
+    writeFileSync(join(stateDir(), 'status'), 'DONE\n');
+    await toEnd(started);
+  });
+
+  it('Given a join whose session is listed late, When craftory is started again, Then it is found and nothing is launched', async () => {
+    // Arrange
+    const sut = start;
+    open('joining');
+    await killAt('before', LAUNCH_LINE + 1);
+    const stub = readFileSync(scene.run.claude, 'utf8');
+    answerBefore(scene.run.claude, scene.root, { agents: { text: '[]' } });
+
+    // Act
+    const started = go(sut(scene.run));
+    await nextPolls(LATE_POLLS);
+    writeFileSync(scene.run.claude, stub);
+    await nextPolls(2);
+
+    // Assert
+    expect(scene.kinds().at(-1)).toBe('session');
+    expect(launches()).toHaveLength(2);
+    writeFileSync(join(stateDir(), 'status'), 'DONE\n');
+    await toEnd(started);
+  });
+
+  it('Given a start that waits for the exit of the session that yielded, When another one joins the run meanwhile, Then the first one ends no process, settles nothing and joins nothing', async () => {
+    // Arrange
+    const sut = start;
+    open('joining');
+    const exit = scene.attach(1);
+    const started = go(sut(scene.run));
+    await nextPolls(2);
+
+    // Act
+    scene.append(joinLine());
+    scene.append(sessionLine(2));
+    const { child } = startProcess({ CRAFT_DRIVER_STATE: stateDir() });
+    await exit();
+    await nextPolls(1);
+
+    // Assert
+    expect(child.signalCode).toBeNull();
+    expect(scene.kinds().at(-1)).toBe('session');
+    expect(launches()).toHaveLength(1);
+    const ended = once(child, 'exit');
+    child.kill('SIGKILL');
+    await ended;
+    await toEnd(started);
+  });
+
+  it('Given a run retried before its session yielded, When its join is at work, Then the run is open and that retry is not carried out again', () => {
+    // Arrange
+    const sut = openRun;
+    open('joining');
+    const { append, path, home } = scene;
+    const dir = join(home, 'run-1');
+    const opening = {
+      kind: 'launch',
+      path,
+      item: ITEM,
+      stateDir: dir,
+    } as const;
+    const plain = { name: 'toy-T-001-1', prompt: '', flags: [], approvals: {} };
+    append({ ...opening, ...plain });
+    append(sessionLine(1));
+    append({ kind: 'blocked', path, item: ITEM, reason: 'cut' });
+    append({ kind: 'settled', path, stateDir: dir });
+    append({ kind: 'retry', path, stateDir: dir, origin: 'cli' });
+    append({
+      kind: 'status',
+      path,
+      status: { kind: 'yielded', runId: RUN_ID, phase: 'build' },
+    });
+    append({ ...opening, ...plain, name: 'toy-T-001-2', joins: RUN_ID });
+    append(sessionLine(2));
+
+    // Act
+    const result = sut(home, path);
+
+    // Assert
+    expect(result).toMatchObject({
+      shortId: 'aaaaaaa2',
+      retry: undefined,
+      since: [{ kind: 'session' }],
+    });
+  });
+
+  it('Given a cleanup that ends with a yield, When start goes on, Then what it left is told, and it is settled with no session to join it', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('lost', 'MERGED', BACKLOG);
+    const started = go(sut(scene.run));
+    await nextPolls(1);
+    const cleanup = scene.cleanups()[0] ?? [];
+    writeStatus(cleanup, `YIELDED ${RUN_ID} cleanup\n`);
+
+    // Act
+    await toEnd(started);
+
+    // Assert
+    expect(scene.printed()).toContain(
+      `toy-cleanup-T-001-2 left something: YIELDED ${RUN_ID} cleanup`,
+    );
+    expect(bgCalls()).toHaveLength(2);
+    expect(countOf('settled')).toBe(2);
+  });
+
+  it('Given more flags and a line of text in the prompt that a session left, When its run is joined, Then the launched prompt is the same', async () => {
+    // Arrange
+    const sut = start;
+    open('split');
+    await killAt('after', SESSION_LINE);
+    writeFileSync(
+      join(stateDir(), 'resume.prompt'),
+      `/craft:run --join ${RUN_ID} --policy integrate=always\nMerge it.\n`,
+    );
+
+    // Act
+    const end = await toEnd(sut({ ...scene.run, item: ITEM }));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
+  });
+
+  it.each([
+    {
+      given: 'a prompt that joins another run',
+      line: SESSION_LINE,
+      leave: (file: string) =>
+        writeFileSync(file, `/craft:run --join other-${RUN_ID}\n`),
+    },
+    {
+      given: 'no prompt',
+      line: STATUS_LINE,
+      leave: (file: string) => rmSync(file),
+    },
+  ])(
+    'Given a session that yielded and left $given, When craftory killed after line $line is started again, Then the item is blocked, no session joins, and a retry resumes the session',
+    async ({ line, leave }) => {
+      // Arrange
+      const sut = start;
+      open('split');
+      await killAt('after', line);
+      leave(join(stateDir(), 'resume.prompt'));
+
+      // Act
+      await toEnd(sut(scene.run));
+      const kinds = scene.kinds().slice(-5);
+      const { path } = scene;
+      scene.append({
+        kind: 'retry',
+        path,
+        stateDir: stateDir(),
+        origin: 'cli',
+      });
+      const retried = await toEnd(sut(scene.run));
+
+      // Assert
+      expect(scene.printed()).toContainEqual(
+        expect.stringContaining(
+          `T-001 is blocked: yielded, but its resume.prompt does not name the run ${RUN_ID}`,
+        ),
+      );
+      expect(kinds).toEqual(['blocked', 'stop', 'settled', 'run', 'state']);
+      expect(countOf('blocked')).toBe(1);
+      expect(retried).toBe('ended');
+      expect(bgCalls().map((args) => args[2])).toEqual([
+        'toy-T-001-1',
+        sessionIdOf(1),
+      ]);
+      expect(countOf('done')).toBe(1);
+    },
+  );
+});
diff --git a/test/start.test.ts b/test/start.test.ts
index 0fc283d..0c6e039 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -579,11 +579,12 @@ describe('start', () => {
       reason: 'BLOCKED build: tests are red',
     },
     {
-      given: 'a yielded status',
+      given: 'a yielded status and no prompt to join its run',
       content: 'YIELDED reverse-text build\n',
       status: { kind: 'yielded', runId: 'reverse-text', phase: 'build' },
       outcome: 'blocked',
-      reason: 'YIELDED reverse-text build',
+      reason:
+        'yielded, but its resume.prompt does not name the run reverse-text',
     },
     {
       given: 'an unknown verb',
```

**2. GREEN**

```diff
diff --git a/src/hand-off.ts b/src/hand-off.ts
index 4033ded..1503ebf 100644
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -54,17 +54,19 @@ export const linesOf = (home: string, path: string): readonly JournalEvent[] =>
   );
 
 // A retry opens its launch again: the lines of the attempts before it are out of `since`.
+// One given before this launch opened the session before it, in the same state directory.
 const handOffOf = (
   events: readonly JournalEvent[],
   launch: Opening,
 ): HandOff => {
-  const retry = events
+  const later = events.slice(events.indexOf(launch) + 1);
+  const retry = later
     .filter((event) => event.kind === 'retry')
     .findLast(({ stateDir }) => stateDir === launch.stateDir);
   const session = events
     .filter((event) => event.kind === 'session')
     .findLast(({ name }) => name === launch.name);
-  const since = events.slice(events.indexOf(retry ?? launch) + 1);
+  const since = retry ? later.slice(later.indexOf(retry) + 1) : later;
   return { ...launch, session, retry, since };
 };
 
@@ -125,14 +127,31 @@ export const unsettledRun = (home: string, path: string): Run | undefined => {
   return last && runOf(last);
 };
 
+const yieldedId = (event: JournalEvent): string | undefined =>
+  event.kind === 'status' && event.status.kind === 'yielded'
+    ? event.status.runId
+    : undefined;
+
+// The next session of its run is to launch: this one yielded, or it is a join that nobody saw start.
+export const joinAfter = (last: HandOff): Join | undefined => {
+  const { approvals, joins, session, since } = last;
+  if (approvals === undefined) return undefined;
+  const closing = since.findLast(({ kind }) => CLOSINGS.includes(kind));
+  const unseen = session === undefined ? joins : undefined;
+  const runId = closing === undefined ? unseen : yieldedId(closing);
+  return runId === undefined ? undefined : { ...last, approvals, runId };
+};
+
+// The sessions of a run share its state directory: the time of the launch line tells them apart.
+const isSame = (last: HandOff | undefined, read: HandOff): boolean =>
+  last?.stateDir === read.stateDir &&
+  last.at === read.at &&
+  last.retry?.at === read.retry?.at;
+
 // Since it was read, the run may be settled, then followed by a launch or opened again by a retry.
-export const stillUnsettled = (
-  home: string,
-  { path, stateDir, retry }: Run,
-): Run | undefined => {
-  const last = unsettledRun(home, path);
-  const isSame = last?.stateDir === stateDir && last.retry?.at === retry?.at;
-  return isSame ? last : undefined;
+export const stillUnsettled = (home: string, read: Run): Run | undefined => {
+  const last = unsettledRun(home, read.path);
+  return isSame(last, read) ? last : undefined;
 };
 
 const isCut = (event: JournalEvent): boolean =>
@@ -154,9 +173,9 @@ export const settle = (
   { path, stateDir }: Pick<HandOff, 'path' | 'stateDir'>,
 ): void => appendEvent(journalPath(home), { kind: 'settled', path, stateDir });
 
-const isUnseen = (home: string, { path, stateDir }: HandOff): boolean => {
-  const last = unsettledHandOff(home, path);
-  return last?.stateDir === stateDir && last.session === undefined;
+const isUnseen = (home: string, read: HandOff): boolean => {
+  const last = unsettledHandOff(home, read.path);
+  return isSame(last, read) && last?.session === undefined;
 };
 
 // A launch line with no session line: the session may live, or still be starting.
@@ -175,7 +194,7 @@ export const findLaunched = async (
     await delay(LOOK_INTERVAL_MS);
     if (!isUnseen(home, last)) return;
   }
-  settle(home, last);
+  if (joinAfter(last) === undefined) settle(home, last);
 };
 
 // A launch that never started is the next step itself.
diff --git a/src/leftovers.ts b/src/leftovers.ts
index a33dd9f..6d9ddcc 100644
--- a/src/leftovers.ts
+++ b/src/leftovers.ts
@@ -1,4 +1,4 @@
-import { type Run, settle, stillUnsettled } from './hand-off.ts';
+import { joinAfter, type Run, settle, stillUnsettled } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { appendEvent } from './journal.ts';
 import { endProcess, exited, processesOf } from './processes.ts';
@@ -10,11 +10,13 @@ export const settleAfterExit = async (
   sessionPid: number | undefined,
 ): Promise<void> => {
   await exited(sessionPid);
-  if (stillUnsettled(home, run) === undefined) return;
+  const last = stillUnsettled(home, run);
+  if (last === undefined) return;
   const { path, stateDir } = run;
   for (const { pid, command } of processesOf(stateDir)) {
     endProcess(pid);
     appendEvent(journalPath(home), { kind: 'leftover', path, pid, command });
   }
-  settle(home, run);
+  // The launch line of the next session closes the one that yielded.
+  if (joinAfter(last) === undefined) settle(home, run);
 };
diff --git a/src/start.ts b/src/start.ts
index 2b53f3a..ba210bd 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -21,7 +21,7 @@ import {
   lastCheck,
   untestedWarning,
 } from './cli-check.ts';
-import { launchCraft, recordRunId } from './craft.ts';
+import { joinedRun, launchCraft, launchJoin, recordRunId } from './craft.ts';
 import {
   GRACE_PERIOD_MS,
   RESUME_LIMIT,
@@ -34,6 +34,8 @@ import { type Offer, offerOf, recordOffer } from './estimate.ts';
 import {
   findLaunched,
   isCutCleanup,
+  type Join,
+  joinAfter,
   lastHandOff,
   openRun,
   promptAfter,
@@ -82,8 +84,10 @@ import {
   holdsStatus,
   newStateDir,
   readElection,
+  readJoinPrompt,
   readStatus,
   removeStatus,
+  removeYield,
 } from './state-dir.ts';
 import { deliveryOf, parseStatus, type Status } from './status.ts';
 import { outcomeOf } from './vcs-host.ts';
@@ -133,6 +137,8 @@ const OUTCOMES: readonly string[] = [
 const POLL_INTERVAL_MS = 1000;
 const POLLS_PER_LOOK = 5;
 const LOOK_INTERVAL_MS = POLLS_PER_LOOK * POLL_INTERVAL_MS;
+// The longest exit that was measured is 2.4 s.
+const EXIT_LIMIT_MS = 5000;
 const MERGE_POLL_INTERVAL_MS = 60_000;
 
 const deliveryOutcome = (
@@ -160,6 +166,15 @@ const undelivered = (
   return { kind: 'halted', path, item, reason };
 };
 
+const yieldOutcome = (
+  { path, item, stateDir }: Run,
+  runId: string,
+): Transition | undefined => {
+  if (joinedRun(readJoinPrompt(stateDir) ?? '') === runId) return undefined;
+  const reason = `yielded, but its resume.prompt does not name the run ${runId}`;
+  return { kind: 'blocked', path, item, reason };
+};
+
 const reportedEnd = ({ gh, home }: Start, run: Run): End => {
   const { name, path, item, stateDir, cleans } = run;
   if (!holdsStatus(stateDir))
@@ -168,16 +183,24 @@ const reportedEnd = ({ gh, home }: Start, run: Run): End => {
   const status = parseStatus(content);
   if (cleans !== undefined)
     return { status, outcome: cleanupOutcome(home, run) };
+  if (status.kind === 'yielded')
+    return { status, outcome: yieldOutcome(run, status.runId) };
   const url = deliveryOf(status);
   if (url !== undefined)
     return { status, outcome: deliveryOutcome(gh, { path, item, url }) };
   return { status, outcome: undelivered(run, status, content) };
 };
 
+// The files of a yield are removed right before the launch of the next session.
+const isJoining = (run: Run): boolean =>
+  joinAfter(run) !== undefined && !holdsStatus(run.stateDir);
+
 const endOf = (start: Start, run: Run): End => {
   const halt = changedCopyHalt(start.home, run);
   if (halt !== undefined) return { outcome: halt };
-  return isCutCleanup(run) ? { outcome: undefined } : reportedEnd(start, run);
+  return isCutCleanup(run) || isJoining(run)
+    ? { outcome: undefined }
+    : reportedEnd(start, run);
 };
 
 const hasOutcome = ({ item, since }: Run): boolean =>
@@ -213,12 +236,16 @@ const settleRun = async (
   const run = stillUnsettled(home, ended);
   if (run === undefined) return;
   const cause = stopCauseOf(run);
+  const isDue = joinAfter(run) !== undefined;
   const pid = pidOf(claude, run.fullId);
   // A retry may have resumed the session while `claude` answered.
   if (stillUnsettled(home, run) === undefined) return;
   stopSession(claude, home, run, cause);
+  // The listing can drop the pid before the exit: a time stands for it then.
+  if (isDue && pid === undefined) await delay(EXIT_LIMIT_MS);
   await settleAfterExit(home, run, pid);
-  if (cause === 'status' && run.cleans === undefined) recordRunId(home, run);
+  if (cause === 'status' && run.cleans === undefined && !isDue)
+    recordRunId(home, run);
 };
 
 const endRun = async (start: Start, run: Run | undefined): Promise<void> => {
@@ -450,6 +477,24 @@ const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
   }
 };
 
+const dueJoin = ({ home, project }: Start): Join | undefined => {
+  const last = unsettledHandOff(home, project.path);
+  return last && joinAfter(last);
+};
+
+const joinYielded = async (run: Ordered): Promise<void> => {
+  let join = dueJoin(run);
+  while (join !== undefined) {
+    const { item, runId, stateDir } = join;
+    console.log(`the run ${runId} of ${item} goes on in a new session`);
+    removeYield(stateDir);
+    launchJoin(run, join);
+    await handedOff(run, stateDir);
+    await recordEnd(run);
+    join = dueJoin(run);
+  }
+};
+
 const adopt = async (run: Ordered, last: Run): Promise<void> => {
   const { name, stateDir } = last;
   if (isRetryPending(last)) await carryOutRetry(run, last);
@@ -541,6 +586,7 @@ const build = async (
   launchCraft({ ...run, item, stateDir });
   await handedOff(run, stateDir);
   await recordEnd(run);
+  await joinYielded(run);
   await mergeDecided(run);
   await cleanUp(run);
 };
@@ -633,9 +679,10 @@ export const start = async (asked: Start): Promise<void> => {
   const run = { ...asked, order: startsOf(asked) };
   await findLaunched(claude, home, path);
   const last = unsettledRun(home, path);
-  const ended = last ?? awaitedIn(run);
+  const ended = unsettledHandOff(home, path) ?? awaitedIn(run);
   if (last !== undefined) await adopt(run, last);
   await endRun(run, unsettledRun(home, path));
+  await joinYielded(run);
   await mergeDecided(run);
   await cleanUp(run);
   const scope = freshScope(run);
```

Then run the two files again: 83 pass, in about a minute.

REFACTOR: none. `isSame` is in the GREEN: two readers share it.

### Gate

The three at the same time, in one Bash call, with a timeout of 600,000 ms. Put the output in files outside the working tree.

```sh
OUT=$(mktemp -d); npm run typecheck > "$OUT/types" 2>&1 & a=$!; npm run lint > "$OUT/lint" 2>&1 & b=$!; npm run test:unit > "$OUT/unit" 2>&1 & c=$!; wait $a; echo "types $?"; wait $b; echo "lint $?"; wait $c; echo "unit $?"; grep -E "^ FAIL|Tests |Test Files" "$OUT/unit"
```

2,566 tests pass, in 2 to 4 minutes. Each of the three exit codes is 0. When the call goes to the background, wait for its end.

### Commit

`feat: go on in a new session with the run of a session that yielded`

## Part 3 — Hold the join back when an order, a cap or a change comes

### Context

- `src/start.ts`: `yieldOutcome`, `reportedEnd`, `dueJoin` and `joinYielded` of Part 2; `haltJoin`, new and private.
- `test/split.test.ts`: 14 more tests, at the end of its describe block, and the helpers `order`, `withCap`, `openJoined` and `during`.

```ts
// before                                            // after
yieldOutcome(run, runId)                             yieldOutcome(start, run, runId)     // then the cap: excessOf, cappedOutcome
dueJoin(start: Start)                                dueJoin(run: Ordered)               // throws for an older start, none for a held project
```

```
 dueJoin ─► claude checked ─► dueJoin again ─► hook copy changed? ─yes─► halted, settled
                                  │                    │ no
                       paused or replaced: no join     └─► remove the files, launch line
```

| What comes | Result |
|---|---|
| The cap is reached at the yield | `capped` before the stop, no join. A raise resumes the session that yielded |
| `craftory pause`, before or during the check | start prints `toy is paused` and ends. The next start joins |
| A newer `craftory start` | The older one throws `a newer craftory start took over toy`. The newer one joins |
| The CLI fails its check | start throws. The next start joins |
| The hook copy changes after the end of the session | `halted`, then `settled`. No join |

- `dueJoin` is called twice on purpose. The check of the CLI takes seconds: an order can come in between. From the second call to the launch line there is no wait.
- `status` is still there while a join is held: `endTurn` in src/start.ts then does not say that the run was cut.
- `heldIn`, `refuseReplaced`, `refuseFailingCli`, `excessOf`, `cappedOutcome`, `changedCopyHalt` and `settle` exist. Only `settle` is a new import.
- The check runs again only when the version of the CLI changed: `scene.answerAs(mode, NEXT_VERSION)`. It launches a session of its own, so `launches()` counts the sessions of craft only.
- One recorded turn has 87,598 tokens. Each session of the stub that ends spends one.
- docs/probes/PB8/ledger-2.txt is the record of craft at the second yield. Its last phase that started is `implementation`.

### TDD steps

**1. RED** — test/split.test.ts. Run it: 7 fail, 41 pass.

| Tests | What the code does instead |
|---|---|
| "a pause that comes at the hand-off" | The run is joined to its end: the retry is refused with `T-001 is done` |
| "a pause that comes while `claude --bg` answers" | Nothing is checked, so the pause comes in the launch of the join: two launches |
| "a start that comes while `claude stop` answers" | The older start joins the run beside the newer one |
| "a CLI that fails its check" | Nothing is checked: start ends |
| "a hook copy that changes while the session that yielded is stopped" | A second session is launched, then halted at its first poll |
| "whose cap is reached when its session yields" | The run is joined and finishes: `T-001 is done` |
| "whose session is looked for" | The older start does not give way: it launches the join once more |

GUARD, in the same diff. They pass on Parts 1 and 2, and hold the readers of a joined run:

- "a cap that falls in the session that joined the run": the spend is summed by item. Fails if a join hides the spend of the first session, or if a retry opens the first one.
- "is discarded" and "the owner merged": fail if `runIdIfAny` or `findRunId` reads the transcript, which names another run.
- the three rows on the status view, and "the recorded record of a joined run".

```diff
diff --git a/test/split.test.ts b/test/split.test.ts
index e859608..6cad0f2 100644
--- a/test/split.test.ts
+++ b/test/split.test.ts
@@ -1,12 +1,14 @@
 import { once } from 'node:events';
-import { readFileSync, rmSync, writeFileSync } from 'node:fs';
-import { join } from 'node:path';
+import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
+import { basename, join } from 'node:path';
 import { afterEach, describe, expect, it, vi } from 'vitest';
 import { offerOf } from '../src/estimate.ts';
 import { openRun } from '../src/hand-off.ts';
 import type * as Journal from '../src/journal.ts';
 import type { Transition } from '../src/journal.ts';
+import { orderRetry } from '../src/retry.ts';
 import { start } from '../src/start.ts';
+import { statusView } from '../src/status-view.ts';
 import { answerBefore, calls } from './claude.ts';
 import { startProcess } from './process.ts';
 import {
@@ -14,12 +16,14 @@ import {
   cutAt,
   nextPolls,
   openScene,
+  PULL_REQUEST,
   promptOf,
   type Scene,
   sessionIdOf,
   toEnd,
 } from './scene.ts';
 import { stateDirIn, writeStatus } from './session.ts';
+import { recordSpend } from './spend.ts';
 
 vi.mock('../src/journal.ts', async (original) => {
   const { withCuts } = await import('./scene.ts');
@@ -35,6 +39,13 @@ const YIELD_KINDS = ['launch', 'session', 'status', 'stop'];
 const TURN_TOKENS = 87_598;
 const EXIT_LIMIT_POLLS = 5;
 const LATE_POLLS = 8;
+const NEXT_VERSION = '2.1.359';
+const TOOK_OVER = 'a newer craftory start took over toy';
+// The record of the run at its second yield.
+const RUN_RECORD = readFileSync(
+  join(import.meta.dirname, '..', 'docs', 'probes', 'PB8', 'ledger-2.txt'),
+  'utf8',
+);
 const SESSION_LINE = 4;
 const STATUS_LINE = 5;
 const STOP_LINE = 6;
@@ -63,7 +74,8 @@ describe('a split run', () => {
     calls(scene.root)
       .map(({ args }) => args)
       .filter(([command]) => command === '--bg');
-  const launches = () => bgCalls().filter(([, option]) => option === '--name');
+  const launches = () =>
+    bgCalls().filter((args) => args.at(-1)?.startsWith('/craft:run'));
   const prompts = () => launches().map((args) => args.at(-1));
   const stateDir = (): string => stateDirIn(launches()[0] ?? []);
   // A kill can make `claude stop` run again: a stop right after the same stop counts once.
@@ -86,10 +98,48 @@ describe('a split run', () => {
     started.catch(() => undefined);
     return started;
   };
-  const joinLine = (at = 'toy-T-001-2'): Transition => {
+  const joinLine = (): Transition => {
     const first = scene.journal().find(({ kind }) => kind === 'launch');
     if (first?.kind !== 'launch') throw new Error('no launch in the journal');
-    return { ...first, name: at, prompt: JOIN_PROMPT, joins: RUN_ID };
+    return {
+      ...first,
+      name: 'toy-T-001-2',
+      prompt: JOIN_PROMPT,
+      joins: RUN_ID,
+    };
+  };
+  const order = (
+    mode: 'continue' | 'fresh',
+    project = scene.run.project,
+    cap: number | undefined = undefined,
+  ): Promise<void> =>
+    orderRetry(
+      {
+        claude: scene.run.claude,
+        home: scene.home,
+        confirm: async () => undefined,
+      },
+      project,
+      { item: ITEM, message: undefined, mode, cap },
+    );
+  const withCap = (item: number) => ({
+    ...scene.run,
+    project: { ...scene.run.project, caps: { item, system: 1_000_000 } },
+  });
+  // The session that joined the run is at work, and its start is gone.
+  const openJoined = async (): Promise<void> => {
+    open('joining');
+    await killAt('after', LAUNCH_LINE + 1);
+  };
+  const during = (command: string, effect: string): void => {
+    const stub = readFileSync(scene.run.claude, 'utf8');
+    writeFileSync(
+      scene.run.claude,
+      stub.replace(
+        'exec',
+        () => `[ "$1" = ${command} ] && { ${effect}; }\nexec`,
+      ),
+    );
   };
   const sessionLine = (session: number): Transition => ({
     kind: 'session',
@@ -398,4 +448,249 @@ describe('a split run', () => {
       expect(countOf('done')).toBe(1);
     },
   );
+
+  it('Given a pause that comes at the hand-off of a split run, When start goes on, Then the project is paused, a retry is refused, and the next start joins the run with the approvals of its launch', async () => {
+    // Arrange
+    const sut = start;
+    open('split');
+    const { path, run } = scene;
+    scene.meanwhile('stop', { kind: 'pause', path, origin: 'cli' });
+    const project = {
+      ...run.project,
+      policy: { ...run.project.policy, integrate: 'always' },
+    };
+
+    // Act
+    const paused = await toEnd(sut(run));
+    const whilePaused = launches().length;
+    const refused = await order('continue').catch(({ message }) => message);
+    const joined = await toEnd(sut({ ...run, project }));
+
+    // Assert
+    expect(refused).toBe(
+      'toy-T-001-1 has not ended: craftory start goes on with it',
+    );
+    expect(paused).toBe('ended');
+    expect(whilePaused).toBe(1);
+    expect(scene.printed()).toContainEqual(
+      expect.stringContaining('toy is paused'),
+    );
+    expect(joined).toBe('ended');
+    expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT, JOIN_PROMPT]);
+  });
+
+  it.each([
+    // The check of the CLI launches a session of its own.
+    { kind: 'pause' as const, command: '--bg', end: 'ended' },
+    { kind: 'start' as const, command: 'stop', end: TOOK_OVER },
+  ])(
+    'Given a $kind that comes while `claude $command` answers, before a join, When start goes on, Then the run is not joined, and a later start joins it',
+    async ({ kind, command, end }) => {
+      // Arrange
+      const sut = start;
+      open('split');
+      await killAt('after', STOP_LINE);
+      scene.answerAs('faithful', NEXT_VERSION);
+      const { path } = scene;
+      scene.meanwhile(command, { kind, path, origin: 'cli' });
+
+      // Act
+      const ended = await toEnd(sut(scene.run));
+      const before = launches().length;
+      const later = await toEnd(sut({ ...scene.run, item: ITEM }));
+
+      // Assert
+      expect([ended, before]).toEqual([end, 1]);
+      expect(later).toBe('ended');
+      expect(prompts()).toEqual([promptOf(ITEM), JOIN_PROMPT]);
+    },
+  );
+
+  it('Given a CLI that fails its check at the hand-off, When start goes on, Then it throws and launches nothing, and the next start joins the run', async () => {
+    // Arrange
+    const sut = start;
+    open('split');
+    await killAt('after', STOP_LINE);
+    scene.answerAs('hookless', NEXT_VERSION);
+
+    // Act
+    const failed = await toEnd(sut(scene.run));
+    const before = launches().length;
+    scene.answerAs('faithful');
+    const later = await toEnd(sut({ ...scene.run, item: ITEM }));
+
+    // Assert
+    expect(failed).toContain('toy is halted: claude 2.1.359');
+    expect([before, launches().length]).toEqual([1, 2]);
+    expect(later).toBe('ended');
+  });
+
+  it('Given a hook copy that changes while the session that yielded is stopped, When start goes on, Then the project is halted, the run is settled and no session joins it', async () => {
+    // Arrange
+    const sut = start;
+    open('split');
+    await killAt('after', SESSION_LINE);
+    const copy = join(
+      scene.home,
+      'hooks',
+      basename(stateDir()),
+      'src/guard.ts',
+    );
+    during('stop', `chmod 644 '${copy}'; echo >> '${copy}'`);
+
+    // Act
+    await toEnd(sut(scene.run));
+
+    // Assert
+    expect(scene.kinds().slice(-5)).toEqual([
+      'status',
+      'stop',
+      'halted',
+      'settled',
+      'state',
+    ]);
+    expect(scene.printed().at(-1)).toContain(
+      'toy is halted: T-001: the hook copy of toy-T-001-1 changed',
+    );
+    expect(launches()).toHaveLength(1);
+  });
+
+  it('Given an item whose cap is reached when its session yields, When its status is read, Then the item is capped and no session joins, and a raise resumes the session', async () => {
+    // Arrange
+    const sut = start;
+    open('split');
+
+    // Act
+    const run = withCap(TURN_TOKENS);
+    const capped = await toEnd(sut(run));
+    const kinds = scene.kinds().slice(-6);
+    await order('continue', run.project, 10 * TURN_TOKENS);
+    const raised = await toEnd(sut(run));
+
+    // Assert
+    expect(capped).toBe(
+      `T-001 is capped: ${TURN_TOKENS} of ${TURN_TOKENS} tokens spent: craftory retry --cap <tokens> T-001 raises its cap`,
+    );
+    expect(kinds).toEqual([
+      'status',
+      'capped',
+      'stop',
+      'settled',
+      'run',
+      'state',
+    ]);
+    expect(raised).toBe('ended');
+    expect(bgCalls().map((args) => args[2])).toEqual([
+      'toy-T-001-1',
+      sessionIdOf(1),
+    ]);
+  });
+
+  it('Given a cap that falls in the session that joined the run, When it is reached, Then both sessions count, and a raise resumes the second one to its end', async () => {
+    // Arrange
+    const sut = start;
+    await openJoined();
+    recordSpend(scene.home, sessionIdOf(2), 20);
+
+    // Act
+    const run = withCap(TURN_TOKENS + 20);
+    await toEnd(sut(run));
+    const capped = scene.journal().find((line) => line.kind === 'capped');
+    await order('continue', run.project, 10 * TURN_TOKENS);
+    const raised = await toEnd(sut(run));
+
+    // Assert
+    expect(capped).toMatchObject({ tokens: TURN_TOKENS + 20 });
+    expect(raised).toBe('ended');
+    expect(bgCalls().at(-1)?.[2]).toBe(sessionIdOf(2));
+    expect(countOf('done')).toBe(1);
+  });
+
+  it('Given a joined run that ended blocked, When it is discarded, Then the order names the run', async () => {
+    // Arrange
+    const sut = order;
+    await openJoined();
+    writeFileSync(join(stateDir(), 'status'), 'BLOCKED build: red\n');
+    await toEnd(start(scene.run));
+
+    // Act
+    await sut('fresh');
+
+    // Assert
+    expect(scene.journal().at(-1)).toMatchObject({
+      kind: 'discard',
+      runId: RUN_ID,
+    });
+  });
+
+  it('Given a joined run whose pull request the owner merged, When start goes on, Then its cleanup names the run', async () => {
+    // Arrange
+    const sut = start;
+    await openJoined();
+    const status = `BLOCKED integrate: not merged ${PULL_REQUEST}\n`;
+    writeFileSync(join(stateDir(), 'status'), status);
+
+    // Act
+    await toEnd(sut(scene.run));
+
+    // Assert
+    expect(scene.cleanups().map((args) => args.at(-1))).toEqual([
+      expect.stringContaining(`of the craft run ${RUN_ID}.`),
+    ]);
+  });
+
+  it.each([
+    { line: STOP_LINE, session: 'toy-T-001-1, dead' },
+    { line: LAUNCH_LINE, session: 'toy-T-001-2, not seen yet' },
+    { line: LAUNCH_LINE + 1, session: 'toy-T-001-2, alive' },
+  ])(
+    'Given craftory killed after line $line of a split run, When its status is asked, Then the item is building, in the session $session',
+    async ({ line, session }) => {
+      // Arrange
+      const sut = statusView;
+      open('joining');
+      await killAt('after', line);
+
+      // Act
+      const result = sut(scene.run);
+
+      // Assert
+      expect(result[0]).toBe(`toy is building ${ITEM}`);
+      expect(result[2]).toContain(`  session: ${session}`);
+    },
+  );
+
+  it('Given the recorded record of a joined run, When its status is asked, Then its phase is told', async () => {
+    // Arrange
+    const sut = statusView;
+    await openJoined();
+    const records = join(scene.path, '.git', 'craft-runs');
+    mkdirSync(records);
+    writeFileSync(join(records, `${RUN_ID}.md`), RUN_RECORD);
+
+    // Act
+    const result = sut(scene.run);
+
+    // Assert
+    expect(result).toContain('  phase: implementation');
+  });
+
+  it('Given a join whose session is looked for, When another start launches it again meanwhile, Then the first one writes no line for the session of the other', async () => {
+    // Arrange
+    const sut = start;
+    open('joining');
+    await killAt('before', LAUNCH_LINE + 1);
+    const { path } = scene;
+    const newer = { kind: 'start', path, origin: 'cli' } as const;
+    scene.meanwhile('agents', newer, joinLine());
+    vi.setSystemTime(Date.now() + 1);
+
+    // Act
+    const started = go(sut(scene.run));
+    await nextPolls(1);
+
+    // Assert
+    expect(scene.kinds().at(-1)).toBe('launch');
+    await toEnd(started);
+  });
 });
```

**2. GREEN**

```diff
diff --git a/src/start.ts b/src/start.ts
index ba210bd..530d08b 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -40,6 +40,7 @@ import {
   openRun,
   promptAfter,
   type Run,
+  settle,
   stillUnsettled,
   unsettledHandOff,
   unsettledRun,
@@ -166,16 +167,23 @@ const undelivered = (
   return { kind: 'halted', path, item, reason };
 };
 
+// None when its run goes on in a new session.
 const yieldOutcome = (
-  { path, item, stateDir }: Run,
+  { home, project }: Start,
+  run: Run,
   runId: string,
 ): Transition | undefined => {
-  if (joinedRun(readJoinPrompt(stateDir) ?? '') === runId) return undefined;
-  const reason = `yielded, but its resume.prompt does not name the run ${runId}`;
-  return { kind: 'blocked', path, item, reason };
+  const { path, item, stateDir } = run;
+  if (joinedRun(readJoinPrompt(stateDir) ?? '') !== runId) {
+    const reason = `yielded, but its resume.prompt does not name the run ${runId}`;
+    return { kind: 'blocked', path, item, reason };
+  }
+  const excess = excessOf(home, project, run);
+  return excess && cappedOutcome(home, run, excess);
 };
 
-const reportedEnd = ({ gh, home }: Start, run: Run): End => {
+const reportedEnd = (start: Start, run: Run): End => {
+  const { gh, home } = start;
   const { name, path, item, stateDir, cleans } = run;
   if (!holdsStatus(stateDir))
     throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
@@ -184,7 +192,7 @@ const reportedEnd = ({ gh, home }: Start, run: Run): End => {
   if (cleans !== undefined)
     return { status, outcome: cleanupOutcome(home, run) };
   if (status.kind === 'yielded')
-    return { status, outcome: yieldOutcome(run, status.runId) };
+    return { status, outcome: yieldOutcome(start, run, status.runId) };
   const url = deliveryOf(status);
   if (url !== undefined)
     return { status, outcome: deliveryOutcome(gh, { path, item, url }) };
@@ -477,21 +485,32 @@ const handedOff = async (run: Ordered, stateDir: string): Promise<void> => {
   }
 };
 
-const dueJoin = ({ home, project }: Start): Join | undefined => {
-  const last = unsettledHandOff(home, project.path);
+// A pause takes effect at the end of a session, and the next start joins the run.
+const dueJoin = (run: Ordered): Join | undefined => {
+  refuseReplaced(run);
+  if (heldIn(run) !== undefined) return undefined;
+  const last = unsettledHandOff(run.home, run.project.path);
   return last && joinAfter(last);
 };
 
+const haltJoin = (home: string, join: Join, halt: Transition): void => {
+  appendEvent(journalPath(home), halt);
+  settle(home, join);
+};
+
 const joinYielded = async (run: Ordered): Promise<void> => {
-  let join = dueJoin(run);
-  while (join !== undefined) {
+  while (dueJoin(run) !== undefined) {
+    await refuseFailingCli(run);
+    const join = dueJoin(run);
+    if (join === undefined) return;
+    const halt = changedCopyHalt(run.home, join);
+    if (halt !== undefined) return haltJoin(run.home, join, halt);
     const { item, runId, stateDir } = join;
     console.log(`the run ${runId} of ${item} goes on in a new session`);
     removeYield(stateDir);
     launchJoin(run, join);
     await handedOff(run, stateDir);
     await recordEnd(run);
-    join = dueJoin(run);
   }
 };
 
```

Then run the file again: 48 pass, in about 90 seconds.

REFACTOR: none.

### Gate

The three at the same time, in one Bash call, with a timeout of 600,000 ms. Put the output in files outside the working tree.

```sh
OUT=$(mktemp -d); npm run typecheck > "$OUT/types" 2>&1 & a=$!; npm run lint > "$OUT/lint" 2>&1 & b=$!; npm run test:unit > "$OUT/unit" 2>&1 & c=$!; wait $a; echo "types $?"; wait $b; echo "lint $?"; wait $c; echo "unit $?"; grep -E "^ FAIL|Tests |Test Files" "$OUT/unit"
```

2,580 tests pass, in 2 to 4 minutes. Each of the three exit codes is 0. When the call goes to the background, wait for its end.

### Commit

`feat: start no session of a split run past a pause, a cap or a changed hook copy`

## Part 4 — Accept the cut mode split

### Context

- `src/cut-mode.ts`: `CutMode`, `isCutMode`, `refusalOf`, and the constant `SPLIT`, which goes.
- `src/approvals.ts`: the message of `approvalFrom`.
- `src/cli.ts`: four lines of `USAGE`.
- `test/cut-mode.test.ts`: the test of the refusal goes, `split` is read, and the property takes three modes.
- `test/approvals.test.ts`: the same words in its message.
- `test/cli.test.ts`: the refusal of `split` becomes one of `auto`; two rows on the prompt; the pattern of the usage.

```
not a cut mode: <entry>; give cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split
```

- src/craft.ts does not change: `flagsOf` passes what `cutModeOf` answers, so the launch holds `--boundaries split`.
- `split` typed by hand in the record was passed over. It holds from now on.
- The public surface: the usage and the two messages. There is no other document in this part.

### TDD steps

**1. RED** — the three test files. Run them: 52 fail, 193 pass.

| Tests | Why they fail |
|---|---|
| test/cut-mode.test.ts: `cut-mode=split`, `cut-mode-T-001=split` | They throw `split is refused: …` |
| the same: 15 entries that are not a mode; test/approvals.test.ts, 10; test/cli.test.ts, 2 on `auto` | The message names two modes |
| the same: the property of `cutModeOf` | `split` is passed over |
| test/cli.test.ts, 2 rows on the prompt | `init` throws `split is refused: …` |
| the same, 20 on the usage | It names two modes |

```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index 2a3f89b..bb37b06 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, cut-mode=continue or compact, or cut-mode-<item>=continue or compact; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 7df8114..3beb214 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -2122,7 +2122,7 @@ describe('craftory', () => {
       ]);
     });
 
-    it.each(['cut-mode=split', 'cut-mode-T-001=split'])(
+    it.each(['cut-mode=auto', 'cut-mode-T-001=auto'])(
       'Given a terminal and a wider entry then %s, When the policy is changed, Then it throws, asks nothing and nothing changes',
       async (entry) => {
         // Arrange
@@ -2134,7 +2134,7 @@ describe('craftory', () => {
 
         // Act / Assert
         await expect(sut({ ...order, input, output })).rejects.toThrow(
-          `split is refused: craftory does not start the next session of a split run, so its item would end blocked: ${entry}`,
+          `not a cut mode: ${entry}; give cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split`,
         );
         expect(questions).toEqual([]);
         expect(readProjects(home)).toEqual(before);
@@ -2143,11 +2143,21 @@ describe('craftory', () => {
     );
 
     it.each([
-      { given: 'compact for all', entry: 'cut-mode=compact' },
-      { given: 'compact for T-001', entry: 'cut-mode-T-001=compact' },
+      { given: 'compact for all', entry: 'cut-mode=compact', mode: 'compact' },
+      {
+        given: 'compact for T-001',
+        entry: 'cut-mode-T-001=compact',
+        mode: 'compact',
+      },
+      { given: 'split for all', entry: 'cut-mode=split', mode: 'split' },
+      {
+        given: 'split for T-001',
+        entry: 'cut-mode-T-001=split',
+        mode: 'split',
+      },
     ])(
-      'Given a project initialised with the cut mode $given, When T-001 is started, Then its prompt holds compact',
-      async ({ entry }) => {
+      'Given a project initialised with the cut mode $given, When T-001 is started, Then its prompt holds $mode',
+      async ({ entry, mode }) => {
         // Arrange
         const sut = invoke;
         await sut(...INIT, '--policy', entry);
@@ -2157,7 +2167,7 @@ describe('craftory', () => {
 
         // Assert
         expect(calls(root)[0]?.args.at(-1)).toMatch(
-          / --boundaries compact T-001$/,
+          new RegExp(` --boundaries ${mode} T-001$`),
         );
       },
     );
@@ -2636,7 +2646,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|cut-mode=continue\|compact\|\n {31}cut-mode-<item>=continue\|compact\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|cut-mode=continue\|compact\|\n {24}cut-mode-<item>=continue\|compact\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
       );
     },
   );
diff --git a/test/cut-mode.test.ts b/test/cut-mode.test.ts
index fa64b70..5b4b766 100644
--- a/test/cut-mode.test.ts
+++ b/test/cut-mode.test.ts
@@ -49,13 +49,14 @@ describe('cutModesFrom', () => {
     { entries: [], expected: {} },
     { entries: ['cut-mode=continue'], expected: { 'cut-mode': 'continue' } },
     { entries: ['cut-mode=compact'], expected: { 'cut-mode': 'compact' } },
+    { entries: ['cut-mode=split'], expected: { 'cut-mode': 'split' } },
     {
       entries: ['cut-mode=compact', 'cut-mode=continue'],
       expected: { 'cut-mode': 'continue' },
     },
     {
-      entries: ['cut-mode-T-001=compact', 'cut-mode-F_2=continue'],
-      expected: { 'cut-mode-T-001': 'compact', 'cut-mode-F_2': 'continue' },
+      entries: ['cut-mode-T-001=split', 'cut-mode-F_2=continue'],
+      expected: { 'cut-mode-T-001': 'split', 'cut-mode-F_2': 'continue' },
     },
   ])(
     'Given the entries $entries, When they are read, Then the last one of each name holds',
@@ -71,21 +72,6 @@ describe('cutModesFrom', () => {
     },
   );
 
-  it.each(['cut-mode=split', 'cut-mode-T-001=split'])(
-    'Given the entry %s after a good one, When the entries are read, Then it throws and says why split is refused',
-    (entry) => {
-      // Arrange
-      const sut = cutModesFrom;
-
-      // Act / Assert
-      expect(() => sut(['cut-mode=compact', entry])).toThrow(
-        new Error(
-          `split is refused: craftory does not start the next session of a split run, so its item would end blocked: ${entry}`,
-        ),
-      );
-    },
-  );
-
   it.each([
     'cut-mode',
     'cut-mode=',
@@ -111,7 +97,7 @@ describe('cutModesFrom', () => {
       // Act / Assert
       expect(() => sut([entry, 'cut-mode=compact'])).toThrow(
         new Error(
-          `not a cut mode: ${entry}; give cut-mode=continue or compact, or cut-mode-<item>=continue or compact`,
+          `not a cut mode: ${entry}; give cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split`,
         ),
       );
     },
@@ -137,8 +123,8 @@ describe('cutModeEntriesOf', () => {
       ],
     },
     {
-      given: 'split, typed by hand for the project and for an item',
-      setting: { cutModes: { 'cut-mode': 'split', 'cut-mode-T-001': 'split' } },
+      given: 'auto, typed by hand for the project and for an item',
+      setting: { cutModes: { 'cut-mode': 'auto', 'cut-mode-T-001': 'auto' } },
       expected: ['cut-mode=continue'],
     },
   ])(
@@ -165,8 +151,10 @@ describe('cutModeOf', () => {
     const pairs = Array.from({ length: RUNS }, () => [pick(), pick()] as const);
     const expected = pairs.map(
       (pair) =>
-        pair.find((value) => value === 'continue' || value === 'compact') ??
-        'continue',
+        pair.find(
+          (value) =>
+            value === 'continue' || value === 'compact' || value === 'split',
+        ) ?? 'continue',
     );
 
     // Act
@@ -183,7 +171,7 @@ describe('cutModeOf', () => {
     );
 
     // Assert
-    expect(new Set(expected).size).toBe(2);
+    expect(new Set(expected).size).toBe(3);
     expect(result).toEqual(expected);
   });
 });
```

**2. GREEN**

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 693392b..766a9c3 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, cut-mode=continue or compact, or cut-mode-<item>=continue or compact; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/cli.ts b/src/cli.ts
index a14e770..042d02e 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -83,8 +83,8 @@ const USAGE = [
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
   '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
-  '                               on-blocked=ask|next|cut-mode=continue|compact|',
-  '                               cut-mode-<item>=continue|compact]...',
+  '                               on-blocked=ask|next|cut-mode=continue|compact|split|',
+  '                               cut-mode-<item>=continue|compact|split]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
@@ -93,8 +93,8 @@ const USAGE = [
   '       craftory pause [--now]',
   '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
-  '                        on-blocked=ask|next|cut-mode=continue|compact|',
-  '                        cut-mode-<item>=continue|compact]...',
+  '                        on-blocked=ask|next|cut-mode=continue|compact|split|',
+  '                        cut-mode-<item>=continue|compact|split]...',
   '       craftory backlog lint',
   '       craftory preflight',
   '       craftory status',
diff --git a/src/cut-mode.ts b/src/cut-mode.ts
index 4fbefb0..ffb2abb 100644
--- a/src/cut-mode.ts
+++ b/src/cut-mode.ts
@@ -1,7 +1,7 @@
 import type { Project } from './registry.ts';
 
 // What a run does when its engine reaches a boundary between two phases.
-export type CutMode = 'continue' | 'compact';
+export type CutMode = 'continue' | 'compact' | 'split';
 
 // The mode of each entry of the policy, by the name of the entry.
 export type CutModes = Readonly<Record<string, string>>;
@@ -10,24 +10,20 @@ type Setting = Pick<Project, 'cutModes'>;
 
 const PROJECT_ENTRY = 'cut-mode';
 const DEFAULT: CutMode = 'continue';
-const SPLIT = 'split';
 const ENTRY = /^(cut-mode(?:-\w[\w-]*)?)=(\w+)$/;
 
 const isCutMode = (mode: string | undefined): mode is CutMode =>
-  mode === 'continue' || mode === 'compact';
+  mode === 'continue' || mode === 'compact' || mode === 'split';
 
 export const isCutModeEntry = (entry: string): boolean =>
   entry.startsWith(PROJECT_ENTRY);
 
-const refusalOf = (entry: string, mode: string | undefined): string =>
-  mode === SPLIT
-    ? `split is refused: craftory does not start the next session of a split run, so its item would end blocked: ${entry}`
-    : `not a cut mode: ${entry}; give cut-mode=continue or compact, or cut-mode-<item>=continue or compact`;
+const refusalOf = (entry: string): string =>
+  `not a cut mode: ${entry}; give cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split`;
 
 const cutModeFrom = (entry: string): readonly [string, CutMode] => {
   const [, name, mode] = ENTRY.exec(entry) ?? [];
-  if (name === undefined || !isCutMode(mode))
-    throw new Error(refusalOf(entry, mode));
+  if (name === undefined || !isCutMode(mode)) throw new Error(refusalOf(entry));
   return [name, mode];
 };
 
```

Then run the three files again: 245 pass.

REFACTOR: none.

### Gate

The three at the same time, in one Bash call, with a timeout of 600,000 ms. Put the output in files outside the working tree.

```sh
OUT=$(mktemp -d); npm run typecheck > "$OUT/types" 2>&1 & a=$!; npm run lint > "$OUT/lint" 2>&1 & b=$!; npm run test:unit > "$OUT/unit" 2>&1 & c=$!; wait $a; echo "types $?"; wait $b; echo "lint $?"; wait $c; echo "unit $?"; grep -E "^ FAIL|Tests |Test Files" "$OUT/unit"
```

2,581 tests pass, in 2 to 4 minutes. Each of the three exit codes is 0. When the call goes to the background, wait for its end.

### Commit

`feat: accept the cut mode split`
