# Plan — cut-mode-default-override

> Source: design doc `docs/design/cut-mode-default-override.md` · Rulings `R-315 to R-323`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR.

```
 Part 1  the default of the record ─► every launch holds --boundaries <mode>, continue with none   R1, R5, R8
 Part 2  the mode of one item in the record wins; a run keeps its mode, a new run takes the new     R3 (reading), R6, R8
 Part 3  policy / init ─► cut-mode=…, cut-mode-<item>=…, printed, journaled, split refused          R2, R3, R4, R7
```

The order is on purpose: no command can set a mode before Part 3, so no commit offers a setting that does nothing.
Until then, only a record written by hand can hold one, and it works.

Parts 1 and 2 share src/cut-mode.ts, src/craft.ts and test/craft.test.ts. Merged, they would be one part of 9 files,
over the ceiling of 6. Part 1 holds the wave: a launch with the new flag turns 211 present tests red, in 17 files.
One string in test/scene.ts repairs 207 of them. The 4 others are changed in the same part. (The design counts 249 and
42: its prototype had Part 3 too.)

All three were built in this order in a throwaway copy. Each red below was seen there, and the whole suite passed
after each part.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no suppression comment, no swallowed error. A command returns nothing, a query answers.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- `src` stays flat, one file per concept.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- The gate runs its three commands at the same time, in one Bash call, with a timeout of 600,000 ms. Send its output to a file, and read back what matters.
- Never run the full `npm test` nor the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the PRD or the other docs.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The
commands are the public surface: `init` and `policy` change in Part 3, and `USAGE` in src/cli.ts is their only document.
The guard already denies `craftory policy` in a session: src/guard.ts does not change.

Words: the **cut mode** says what a run does at a boundary between two phases: `continue` or `compact`. The **default**
is the mode of the project. An **override** is the mode of one item. `split` is a third mode of craft, which craftory refuses.

## Part 1 — Launch each run with its cut mode

### Context

- `src/cut-mode.ts`, new: the types `CutMode` and `CutModes`, and `cutModeOf`. All three are internal. Part 2 adds the override, Part 3 the entries.
- `src/registry.ts`: `cutModes?` on `Project`. A record written before it has none.
- `src/craft.ts`: `flagsOf` (line 34, private). Its two callers, `launchEvent` and `launchCraft`, do not change.
- `test/craft.test.ts`: the table `LAUNCHES`, its first test, and a new table `CUT_MODES`.
- `test/scene.ts`: `POLICY_FLAGS`, which `promptOf` uses.
- `test/scheduler.test.ts`: one prompt written whole.

```ts
// today                                       // after
flagsOf({ policy, config }: Project)           flagsOf(project: Project)
                                               cutModeOf(setting: Pick<Project, 'cutModes'>): CutMode
```

```
"cutModes": { "cut-mode": "compact" }   the record; the key is the name of the entry that Part 3 reads
/craft:run --policy … --policy backlog-write=always --boundaries compact --config toy T-001
```

- The flag comes after the `--policy` pairs and before `--config`.
- Only `continue` and `compact` reach the prompt. Any other text of the record gives `continue`: else it could add a flag to the prompt.
- The launch line gains no field: `flags` and `prompt` already hold the mode.
- A resume (`resumeSession`) and a cleanup do not call `flagsOf`: they hold no flag of craft.
- Present tests that change, 211 in 17 files:
  - 207 compare with `promptOf` of test/scene.ts: `POLICY_FLAGS` gains `--boundaries continue`, and no test file changes.
  - 3 in test/craft.test.ts, the rows of `LAUNCHES`: the expected flags gain the two words.
  - 1 in test/scheduler.test.ts, "Given a prompt with flags and free text": the prompt gains the two words.

### TDD steps

**1. RED** — the three test files. Run test/craft.test.ts and test/scheduler.test.ts: 8 fail, 60 pass.

| Tests | Why they fail |
|---|---|
| `LAUNCHES`, 3 rows; test/scheduler.test.ts, 1 test | The prompt goes from `backlog-write=…` to `--config` or to the item: it holds no `--boundaries` |
| `CUT_MODES`, 4 rows | The same: the prompt does not match `--boundaries <mode> --config toy T-001` |

The tests of the 15 other files that use `promptOf` are red too until the GREEN. Do not run them here.

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index 2c9460c..39f9a66 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -105,6 +105,20 @@ const LAUNCHES = [
     config: [],
   },
 ];
+const CUT_MODES = [
+  { given: 'compact', cutModes: { 'cut-mode': 'compact' }, mode: 'compact' },
+  { given: 'continue', cutModes: { 'cut-mode': 'continue' }, mode: 'continue' },
+  {
+    given: 'split, typed by hand',
+    cutModes: { 'cut-mode': 'split' },
+    mode: 'continue',
+  },
+  {
+    given: 'compact with one more flag, typed by hand',
+    cutModes: { 'cut-mode': 'compact --policy integrate=always' },
+    mode: 'continue',
+  },
+];
 // A repeatable draw: the same seed gives the same mixes.
 const randomFrom = (seed: number) => {
   let state = seed;
@@ -176,12 +190,14 @@ describe('craft', () => {
     });
 
     it.each(LAUNCHES)(
-      'Given a project with $name, When craft is launched, Then the prompt holds one flag for each action, in order, and the journal holds the launch with the same six approvals, then the session',
+      'Given a project with $name, When craft is launched, Then the prompt holds one flag for each action, in order, then the cut mode, and the journal holds the launch with the same six approvals, then the session',
       ({ settled, entries, config }) => {
         // Arrange
         const sut = launchCraft;
         const flags = [
           ...entries.flatMap((entry) => ['--policy', entry]),
+          '--boundaries',
+          'continue',
           ...config,
         ];
         const prompt = `/craft:run ${flags.join(' ')} T-001`;
@@ -240,6 +256,29 @@ describe('craft', () => {
       },
     );
 
+    it.each(CUT_MODES)(
+      'Given a project whose cut mode is $given, When craft is launched, Then the prompt and the flags of the launch hold $mode, before the config name',
+      ({ cutModes, mode }) => {
+        // Arrange
+        const sut = launchCraft;
+        const project = { ...launch.project, config: 'toy', cutModes };
+
+        // Act
+        sut({ ...launch, project });
+
+        // Assert
+        const ending = ['--boundaries', mode, '--config', 'toy'];
+        const [line] = readJournal(join(home, 'journal'));
+        if (line?.kind !== 'launch')
+          throw new Error('no launch in the journal');
+        expect(calls(root)[0]?.args.at(-1)).toBe(line.prompt);
+        expect(line.prompt).toMatch(
+          new RegExp(` backlog-write=always ${ending.join(' ')} T-001$`),
+        );
+        expect(line.flags.slice(-ending.length)).toEqual(ending);
+      },
+    );
+
     it('Given an item, When craft is launched, Then the copy of its hooks is there before claude is called, and the launch line holds its hash', () => {
       // Arrange
       const sut = launchCraft;
diff --git a/test/scene.ts b/test/scene.ts
index 58539ec..7d0d7eb 100644
--- a/test/scene.ts
+++ b/test/scene.ts
@@ -38,7 +38,7 @@ const BACKLOG = ITEMS.map(
 ).join('');
 // Written by hand: a test must not repeat what src computes.
 const POLICY_FLAGS =
-  '--policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always';
+  '--policy push=always --policy propose=always --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always --boundaries continue';
 
 export const APPROVALS = {
   push: 'always',
@@ -52,7 +52,7 @@ export const APPROVALS = {
 // One turn of the recorded transcript has 87,598 tokens.
 export const CAPS = { item: 20_000_000, system: 1_000_000 };
 
-// The prompt of an item of a project that holds APPROVALS.
+// The prompt of an item of a project that holds APPROVALS and no cut mode.
 export const promptOf = (item: string): string =>
   `${CRAFT_COMMAND} ${POLICY_FLAGS} ${item}`;
 
diff --git a/test/scheduler.test.ts b/test/scheduler.test.ts
index 63140da..739946a 100644
--- a/test/scheduler.test.ts
+++ b/test/scheduler.test.ts
@@ -170,7 +170,7 @@ describe('nextItem after an election', () => {
 
     // Assert
     const prompt =
-      '/craft:run --policy push=never --policy propose=never --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always T-003';
+      '/craft:run --policy push=never --policy propose=never --policy integrate=never --policy teardown=never --policy external-send=never --policy backlog-write=always --boundaries continue T-003';
     expect(calls(root)[0]?.args.at(-1)).toBe(prompt);
     expect(readJournal(join(home, 'journal'))[0]).toMatchObject({
       kind: 'launch',
```

**2. GREEN**

```diff
diff --git a/src/craft.ts b/src/craft.ts
index 090bd8d..42cc4c2 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -1,5 +1,6 @@
 import { statSync } from 'node:fs';
 import { approvalsOf, entriesOf } from './approvals.ts';
+import { cutModeOf } from './cut-mode.ts';
 import type { Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
 import { copyHooks, hookHash } from './hook-copy.ts';
@@ -31,9 +32,11 @@ const WORD_SEPARATOR = ' ';
 const RUN_KEY =
   /^([a-z0-9][a-z0-9-]{0,251})@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})Z .*\/craft-runs\/\1\.md$/gm;
 
-const flagsOf = ({ policy, config }: Project): readonly string[] => [
-  ...entriesOf(policy).flatMap((entry) => ['--policy', entry]),
-  ...(config === undefined ? [] : ['--config', config]),
+const flagsOf = (project: Project): readonly string[] => [
+  ...entriesOf(project.policy).flatMap((entry) => ['--policy', entry]),
+  '--boundaries',
+  cutModeOf(project),
+  ...(project.config === undefined ? [] : ['--config', project.config]),
 ];
 
 const refuseStale = (stateDir: string): void => {
diff --git a/src/cut-mode.ts b/src/cut-mode.ts
new file mode 100644
index 0000000..2612712
--- /dev/null
+++ b/src/cut-mode.ts
@@ -0,0 +1,21 @@
+import type { Project } from './registry.ts';
+
+// What a run does when its engine reaches a boundary between two phases.
+export type CutMode = 'continue' | 'compact';
+
+// The mode of each entry of the policy, by the name of the entry.
+export type CutModes = Readonly<Record<string, string>>;
+
+type Setting = Pick<Project, 'cutModes'>;
+
+const PROJECT_ENTRY = 'cut-mode';
+const DEFAULT: CutMode = 'continue';
+
+const isCutMode = (mode: string | undefined): mode is CutMode =>
+  mode === 'continue' || mode === 'compact';
+
+// The record is read back unchecked: a value that is not known must not reach the prompt.
+export const cutModeOf = ({ cutModes = {} }: Setting): CutMode => {
+  const mode = cutModes[PROJECT_ENTRY];
+  return isCutMode(mode) ? mode : DEFAULT;
+};
diff --git a/src/registry.ts b/src/registry.ts
index 828aaf0..d5b3475 100644
--- a/src/registry.ts
+++ b/src/registry.ts
@@ -1,6 +1,7 @@
 import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import type { Caps } from './caps.ts';
+import type { CutModes } from './cut-mode.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
 import type { OnBlocked } from './on-blocked.ts';
 
@@ -19,6 +20,8 @@ export type Project = {
   readonly estimates?: EstimateSettings;
   // The records written before there was a choice have none.
   readonly onBlocked?: OnBlocked;
+  // The records written before there were cut modes have none.
+  readonly cutModes?: CutModes;
 };
 
 type Registry = Readonly<Record<string, Project>>;
```

Then run the two files again: 68 pass.

REFACTOR: none.

### Gate

The files are the 17 that the flag can turn red.

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/craft.test.ts test/scheduler.test.ts test/cleanup-cap.test.ts test/cleanup.test.ts test/cli-check.test.ts test/cli.test.ts test/discard.test.ts test/estimate.test.ts test/hand-off.test.ts test/item-cap.test.ts test/loop.test.ts test/no-cap.test.ts test/parallel.test.ts test/raise.test.ts test/restart.test.ts test/retry.test.ts test/status-view.test.ts & c=$!; wait $a && wait $b && wait $c
```

723 tests pass, in about 3 minutes.

### Commit

`feat: launch each run with its cut mode, continue by default`

## Part 2 — Let an item have its own cut mode

### Context

- `src/cut-mode.ts`: `cutModeOf` takes the item, and looks for its override first.
- `src/craft.ts`: `flagsOf` takes the project and the item. `launchEvent` and `launchCraft` pass both.
- `test/craft.test.ts`: 5 rows more in `CUT_MODES`. The launch of its test is for T-001.
- `test/retry.test.ts`, `test/restart.test.ts`, `test/discard.test.ts`: one test more in each.

```ts
// today                                       // after
cutModeOf(setting)                             cutModeOf(setting, item: string)
flagsOf(project: Project)                      flagsOf({ project, item }: LaunchedItem)     // Pick<CraftLaunch, 'project' | 'item'>
```

```
"cutModes": { "cut-mode": "compact", "cut-mode-T-001": "continue" }
mode of an item = its override ──none or unknown──► the default ──none or unknown──► continue
```

- Why a run keeps its mode: craft writes it in its run record at the launch. A resume passes the id of the session and a message, no flag. So no code of the resume changes.
- `retry --fresh` discards the run and launches the item again: a new run, with the mode of that start.
- test/retry.test.ts: `beforeEach` has T-001 launched and blocked. `retry()` orders the retry, `toEnd(start(run))` runs to the end, `resumeCalls()` gives the arguments of the resumes.
- test/restart.test.ts: `killedAtWork()` leaves T-001 at work with no start. `stubClaude(root, 'exited', WORKING_ID)` makes its session dead, and a start resumes it after `GRACE_LOOKS + 1` looks. `endWork(FINISHED)` ends it, and its election asks for T-003 next: hence the order T-001, T-003, T-002.
- test/discard.test.ts: `openDiscard('unmerged')` leaves a run of T-001 to discard.
- The mode of a launch is read as the last of its `flags`: these projects have no config name. `promptOf` gives the prompt of `continue` only.
- No present test changes.

### TDD steps

**1. RED** — the four test files. Run them: 6 fail, 128 pass.

| Tests | Why they fail |
|---|---|
| `CUT_MODES`: "not set, and compact for the item", "continue, and compact for the item", "compact, and continue for the item" | `cutModeOf` reads the default only: the prompt holds the other mode |
| test/retry.test.ts and test/restart.test.ts, 1 test each | T-003 is launched with `compact`, the default, in place of its own `continue` |
| test/discard.test.ts, 1 test | The second launch of T-001 holds `continue` in place of `compact` |

GUARD, in the same diff:

- `CUT_MODES`: "not set, and compact for another item", "compact, and split typed by hand for the item". Overrides are not read today, so the default holds. They fail if the look-up takes the override of another item, or an unknown one.
- In the retry and the restart tests, the lines on the resume and on the one launch of T-001: a resume holds no flag today. They fail if a change of the mode reaches a run already launched.

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index 39f9a66..a5bdb88 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -118,6 +118,31 @@ const CUT_MODES = [
     cutModes: { 'cut-mode': 'compact --policy integrate=always' },
     mode: 'continue',
   },
+  {
+    given: 'not set, and compact for the item',
+    cutModes: { 'cut-mode-T-001': 'compact' },
+    mode: 'compact',
+  },
+  {
+    given: 'continue, and compact for the item',
+    cutModes: { 'cut-mode': 'continue', 'cut-mode-T-001': 'compact' },
+    mode: 'compact',
+  },
+  {
+    given: 'compact, and continue for the item',
+    cutModes: { 'cut-mode': 'compact', 'cut-mode-T-001': 'continue' },
+    mode: 'continue',
+  },
+  {
+    given: 'not set, and compact for another item',
+    cutModes: { 'cut-mode-T-002': 'compact' },
+    mode: 'continue',
+  },
+  {
+    given: 'compact, and split typed by hand for the item',
+    cutModes: { 'cut-mode': 'compact', 'cut-mode-T-001': 'split' },
+    mode: 'compact',
+  },
 ];
 // A repeatable draw: the same seed gives the same mixes.
 const randomFrom = (seed: number) => {
diff --git a/test/discard.test.ts b/test/discard.test.ts
index de16db1..87396d9 100644
--- a/test/discard.test.ts
+++ b/test/discard.test.ts
@@ -241,6 +241,28 @@ describe('the discard of a run', () => {
     expect(scene.launchesOf('T-001')).toHaveLength(2);
   });
 
+  it('Given an item whose cut mode changed since its launch, When its run is discarded, Then its new run takes the new mode', async () => {
+    // Arrange
+    const sut = start;
+    await openDiscard('unmerged');
+    const cutModes = { 'cut-mode-T-001': 'compact' };
+    const project = { ...scene.run.project, cutModes };
+
+    // Act
+    const end = await toEnd(sut({ ...scene.run, project }));
+
+    // Assert
+    const modes = scene
+      .journal()
+      .flatMap((line) =>
+        line.kind === 'launch' && line.item === 'T-001'
+          ? [line.flags.at(-1)]
+          : [],
+      );
+    expect(end).toBe('ended');
+    expect(modes).toEqual(['continue', 'compact']);
+  });
+
   it('Given a run to discard, When its system session is launched, Then its prompt keeps the commits under another name and holds no text of the status', async () => {
     // Arrange
     const sut = start;
diff --git a/test/restart.test.ts b/test/restart.test.ts
index f9dae6c..b5877d0 100644
--- a/test/restart.test.ts
+++ b/test/restart.test.ts
@@ -342,6 +342,40 @@ describe('a restart', () => {
     expect(printed().at(-1)).toBe(LEFT_TO_ITSELF);
   });
 
+  it('Given a dead session and cut modes changed since its launch, When a new start resumes it, Then the resume holds no cut mode, and each item launched after it takes its own', async () => {
+    // Arrange
+    const sut = start;
+    const cutModes = {
+      'cut-mode': 'compact',
+      'cut-mode-T-001': 'compact',
+      'cut-mode-T-003': 'continue',
+    };
+    await killedAtWork();
+    stubClaude(root, 'exited', WORKING_ID);
+
+    // Act
+    const seen = follow(sut({ ...run, project: { ...run.project, cutModes } }));
+    await pass((GRACE_LOOKS + 1) * LOOK_MS);
+    const resumed = commands().filter(([, option]) => option === '--resume');
+    stubClaude(root, 'faithful', FULL_ID);
+    endWork(FINISHED);
+    await pass(4 * LOOK_MS);
+
+    // Assert
+    const launched = readJournal(join(home, 'journal')).flatMap((line) =>
+      line.kind === 'launch' ? [[line.item, line.flags.at(-1)]] : [],
+    );
+    expect(seen.end).toBe('ended');
+    expect(resumed).toEqual([
+      ['--bg', '--resume', WORKING_ID, expect.not.stringContaining('--')],
+    ]);
+    expect(launched).toEqual([
+      ['T-001', 'continue'],
+      ['T-003', 'continue'],
+      ['T-002', 'compact'],
+    ]);
+  });
+
   it('Given a live session and a CLI that runs no hook any more, When start comes, Then it waits for the end of that session, then launches nothing', async () => {
     // Arrange
     const sut = start;
diff --git a/test/retry.test.ts b/test/retry.test.ts
index 12caa08..22fd4a3 100644
--- a/test/retry.test.ts
+++ b/test/retry.test.ts
@@ -247,6 +247,36 @@ describe('a retry', () => {
     expect(console.log).toHaveBeenCalledWith(`${NAME} is resumed by a retry`);
   });
 
+  it('Given a blocked item and cut modes changed since its launch, When it is retried, Then its session is resumed with no cut mode, and each item launched after it takes its own', async () => {
+    // Arrange
+    const sut = start;
+    const cutModes = {
+      'cut-mode': 'compact',
+      'cut-mode-T-001': 'compact',
+      'cut-mode-T-003': 'continue',
+    };
+    retry();
+
+    // Act
+    const result = await toEnd(
+      sut({ ...run, project: { ...run.project, cutModes } }),
+    );
+
+    // Assert
+    const launched = journal().flatMap((line) =>
+      line.kind === 'launch' ? [[line.item, line.flags.at(-1)]] : [],
+    );
+    expect(result).toBe('ended');
+    expect(resumeCalls()).toEqual([
+      ['--bg', '--resume', BLOCKED_ID, RETRY_TEXT],
+    ]);
+    expect(launched).toEqual([
+      ['T-001', 'continue'],
+      ['T-002', 'compact'],
+      ['T-003', 'continue'],
+    ]);
+  });
+
   it('Given an item that halted its project, When it is retried, Then the halt ends and the next item is launched', async () => {
     // Arrange
     const sut = start;
```

**2. GREEN**

```diff
diff --git a/src/craft.ts b/src/craft.ts
index 42cc4c2..66633f3 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -19,6 +19,8 @@ export type CraftLaunch = {
   readonly stateDir: string;
 };
 
+type LaunchedItem = Pick<CraftLaunch, 'project' | 'item'>;
+
 type LaunchedSession = Pick<Run, 'fullId' | 'at'>;
 
 type TranscriptEntry = {
@@ -32,10 +34,10 @@ const WORD_SEPARATOR = ' ';
 const RUN_KEY =
   /^([a-z0-9][a-z0-9-]{0,251})@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})Z .*\/craft-runs\/\1\.md$/gm;
 
-const flagsOf = (project: Project): readonly string[] => [
+const flagsOf = ({ project, item }: LaunchedItem): readonly string[] => [
   ...entriesOf(project.policy).flatMap((entry) => ['--policy', entry]),
   '--boundaries',
-  cutModeOf(project),
+  cutModeOf(project, item),
   ...(project.config === undefined ? [] : ['--config', project.config]),
 ];
 
@@ -54,7 +56,7 @@ const launchEvent = (
   item,
   name,
   prompt,
-  flags: flagsOf(project),
+  flags: flagsOf({ project, item }),
   approvals: approvalsOf(project.policy),
   stateDir,
   hooks: hookHash(home, stateDir),
@@ -63,7 +65,7 @@ const launchEvent = (
 export const launchCraft = (launch: CraftLaunch): void => {
   const { claude, home, project, item, stateDir } = launch;
   refuseStale(stateDir);
-  const prompt = [RUN_COMMAND, ...flagsOf(project), item].join(WORD_SEPARATOR);
+  const prompt = [RUN_COMMAND, ...flagsOf(launch), item].join(WORD_SEPARATOR);
   const name = nextName(home, project, item);
   copyHooks(home, stateDir);
   appendEvent(journalPath(home), launchEvent(launch, name, prompt));
diff --git a/src/cut-mode.ts b/src/cut-mode.ts
index 2612712..d49da7f 100644
--- a/src/cut-mode.ts
+++ b/src/cut-mode.ts
@@ -15,7 +15,7 @@ const isCutMode = (mode: string | undefined): mode is CutMode =>
   mode === 'continue' || mode === 'compact';
 
 // The record is read back unchecked: a value that is not known must not reach the prompt.
-export const cutModeOf = ({ cutModes = {} }: Setting): CutMode => {
-  const mode = cutModes[PROJECT_ENTRY];
-  return isCutMode(mode) ? mode : DEFAULT;
-};
+export const cutModeOf = ({ cutModes = {} }: Setting, item: string): CutMode =>
+  [cutModes[`${PROJECT_ENTRY}-${item}`], cutModes[PROJECT_ENTRY]].find(
+    isCutMode,
+  ) ?? DEFAULT;
```

Then run the four files again: 134 pass.

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/craft.test.ts test/retry.test.ts test/restart.test.ts test/discard.test.ts test/scheduler.test.ts & c=$!; wait $a && wait $b && wait $c
```

168 tests pass, in about 2 minutes. With no override in the record, each launch is as before: no other test file can turn red.

### Commit

`feat: let an item have its own cut mode`

## Part 3 — Set the cut modes with policy and init

### Context

- `src/cut-mode.ts`: the entries, their reading, their refusals, their printing. It follows src/on-blocked.ts and src/estimate-settings.ts.
- `src/cli.ts`: `USAGE`, `Settings`, `SettledProject`, `isApprovalEntry`, `settingsFrom`, `writePolicy`, `settledBy`, `runPolicy`.
- `src/journal.ts`: `cutModes` on the `policy` line, always written.
- `src/approvals.ts`: the message of an unknown entry, in `approvalFrom`. One string.
- `test/cut-mode.test.ts`, new.
- `test/cli.test.ts`.
- One more file has one string changed, and is not counted above: test/approvals.test.ts, the same message. **Stage it too.**

```ts
isCutModeEntry(entry: string): boolean                        // starts with cut-mode
cutModesFrom(entries: readonly string[]): CutModes            // {} with none, the last of each name wins; throws on a bad one
cutModeEntriesOf(setting: Setting): readonly string[]         // the default in force first, always, then each override
```

The surfaces that follow a new entry, all in this part: `USAGE`, the message of `approvalFrom`, the `policy` line of
the journal, the printed policy. The record already has its field, from Part 1.

The two refusals, exact:

```
split is refused: craftory does not start the next session of a split run, so its item would end blocked: cut-mode-T-001=split
not a cut mode: cut-mode-T-001=default; give cut-mode=continue or compact, or cut-mode-<item>=continue or compact
```

- `default` is no word of the setting, and an override has no removal: the owner sets the other mode. Do not add one.
- A bad entry throws in `settingsFrom`, before any question and any line.
- No yes is asked, in either direction: `wideningOf` does not change. So `cut-mode` works with no terminal.
- `settledBy` merges as it does for the caps: the entries that an order does not name are kept.
- An `init` with no such entry writes `"cutModes": {}`, as for the caps. An `init` again on a path writes the whole record again.
- A value that is not known, typed by hand in the record, is not printed: `policy` prints the mode in force.
- The id is not looked for in the backlog.
- Tests. In test/cli.test.ts: `invoke` has no terminal, `terminal('y')` gives streams that answer and `questions`, `recordOf('toy')` the record, `journalFile()` the journal, `INIT` the arguments of a sound init. `seeded` (test/seeded.ts) gives the same numbers on each run.
- Present tests that change, 38 in all:
  - 20 in test/cli.test.ts, "Given the arguments %j, When craftory runs, Then it throws its usage": one regular expression.
  - 2 in test/cli.test.ts, `init`: "Given a checkout and the two required approvals", "Given every flag". The record gains `cutModes: {}`.
  - 6 in test/cli.test.ts, `policy`: "policy is given nothing, Then the six approvals", "the policy of one is changed twice", "its caps are set, Then one yes is asked", "no cap is printed", "whose record has no estimates", "goes on after a blocked item, Then one yes is asked". Each gains the printed `cut-mode=continue`, or `cutModes: {}` on the line.
  - 10 in test/approvals.test.ts, the rows of "Then it throws and names it": one message.

### TDD steps

**1. RED** — the three test files. Run them: 72 fail.

| Tests | Why they fail |
|---|---|
| test/cut-mode.test.ts, 29: `isCutModeEntry`, `cutModesFrom`, `cutModeEntriesOf` | `sut is not a function`: none exists. A test that expects an error gets that one in place of its own |
| test/cli.test.ts, 5 new | `not an approval: cut-mode=…`: an entry that no other setting takes goes to the approvals |
| test/cli.test.ts, 28 present | The usage, the record, the line and the printed policy do not hold the cut mode |
| test/approvals.test.ts, 10 present | The message does not name the two entries |

GUARD, in the same diff: `cutModeOf`, the property on 2,000 pairs of values. Part 2 already passes over what it does
not know. It fails if the GREEN, which rewrites that look-up, lets another text through.

```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index 83a16bf..2a3f89b 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, or on-blocked=ask or next; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, cut-mode=continue or compact, or cut-mode-<item>=continue or compact; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index a519e54..11e9c61 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -190,6 +190,7 @@ describe('craftory', () => {
           policy: APPROVALS,
           caps: CAPS,
           estimates: {},
+          cutModes: {},
         },
       ]);
       expect(print.mock.calls).toEqual(
@@ -228,6 +229,7 @@ describe('craftory', () => {
           },
           caps: {},
           estimates: {},
+          cutModes: {},
         },
       ]);
     });
@@ -1689,6 +1691,7 @@ describe('craftory', () => {
         ...SIX_LINES,
         ...CAP_ENTRIES.map((entry) => [entry]),
         ['on-blocked=ask'],
+        ['cut-mode=continue'],
         [LIMIT],
         [CAP_LIMIT],
       ]);
@@ -1724,6 +1727,7 @@ describe('craftory', () => {
           caps: CAPS,
           estimates: {},
           onBlocked: 'ask',
+          cutModes: {},
           origin: 'cli',
           at,
         })),
@@ -1737,6 +1741,7 @@ describe('craftory', () => {
         ['backlog-write=always'],
         ...CAP_ENTRIES.map((entry) => [entry]),
         ['on-blocked=ask'],
+        ['cut-mode=continue'],
         [LIMIT],
         [CAP_LIMIT],
         ['applies from the next craftory start'],
@@ -1807,6 +1812,7 @@ describe('craftory', () => {
           caps: CAPS,
           estimates: {},
           onBlocked: 'ask',
+          cutModes: {},
           origin: 'cli',
           at,
         },
@@ -1826,6 +1832,7 @@ describe('craftory', () => {
       expect(print.mock.calls).toEqual([
         ...SIX_LINES,
         ['on-blocked=ask'],
+        ['cut-mode=continue'],
         [LIMIT],
         [CAP_LIMIT],
       ]);
@@ -1871,6 +1878,7 @@ describe('craftory', () => {
         'estimate-M=12000000',
         'estimate-approval=always',
         'on-blocked=ask',
+        'cut-mode=continue',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2023,6 +2031,7 @@ describe('craftory', () => {
       expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
         ...CAP_ENTRIES,
         'on-blocked=next',
+        'cut-mode=continue',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -2076,6 +2085,79 @@ describe('craftory', () => {
       expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
     });
 
+    it('Given a project with no cut mode and no terminal, When two orders set them, Then the modes that the second one does not name are kept, and all are journaled and printed', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      await sut('policy', 'cut-mode=compact', 'cut-mode-T-001=continue');
+      print.mockClear();
+
+      // Act
+      await sut('policy', 'cut-mode-T-002=compact');
+
+      // Assert
+      const first = { 'cut-mode': 'compact', 'cut-mode-T-001': 'continue' };
+      const second = { ...first, 'cut-mode-T-002': 'compact' };
+      expect(recordOf('toy')).toMatchObject({
+        policy: APPROVALS,
+        cutModes: second,
+      });
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', cutModes: first },
+        { kind: 'policy', cutModes: second },
+      ]);
+      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
+        ...CAP_ENTRIES,
+        'on-blocked=ask',
+        'cut-mode=compact',
+        'cut-mode-T-001=continue',
+        'cut-mode-T-002=compact',
+        LIMIT,
+        CAP_LIMIT,
+        'applies from the next craftory start',
+      ]);
+    });
+
+    it.each(['cut-mode=split', 'cut-mode-T-001=split'])(
+      'Given a terminal and a wider entry then %s, When the policy is changed, Then it throws, asks nothing and nothing changes',
+      async (entry) => {
+        // Arrange
+        const sut = craftory;
+        await invoke(...INIT);
+        const before = readProjects(home);
+        const { input, output, questions } = terminal('y');
+        const order = invocation('policy', 'integrate=always', entry);
+
+        // Act / Assert
+        await expect(sut({ ...order, input, output })).rejects.toThrow(
+          `split is refused: craftory does not start the next session of a split run, so its item would end blocked: ${entry}`,
+        );
+        expect(questions).toEqual([]);
+        expect(readProjects(home)).toEqual(before);
+        expect(readdirSync(home)).not.toContain('journal');
+      },
+    );
+
+    it.each([
+      { given: 'compact for all', entry: 'cut-mode=compact' },
+      { given: 'compact for T-001', entry: 'cut-mode-T-001=compact' },
+    ])(
+      'Given a project initialised with the cut mode $given, When T-001 is started, Then its prompt holds compact',
+      async ({ entry }) => {
+        // Arrange
+        const sut = invoke;
+        await sut(...INIT, '--policy', entry);
+
+        // Act
+        await sut('start', 'T-001');
+
+        // Assert
+        expect(calls(root)[0]?.args.at(-1)).toMatch(
+          / --boundaries compact T-001$/,
+        );
+      },
+    );
+
     it('Given a directory that is not registered, When its policy is changed, Then it throws and nothing is journaled', async () => {
       // Arrange
       const sut = invoke;
@@ -2550,7 +2632,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|cut-mode=continue\|compact\|\n {31}cut-mode-<item>=continue\|compact\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|cut-mode=continue\|compact\|\n {24}cut-mode-<item>=continue\|compact\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
       );
     },
   );
diff --git a/test/cut-mode.test.ts b/test/cut-mode.test.ts
new file mode 100644
index 0000000..cda52a5
--- /dev/null
+++ b/test/cut-mode.test.ts
@@ -0,0 +1,188 @@
+import { describe, expect, it } from 'vitest';
+import {
+  cutModeEntriesOf,
+  cutModeOf,
+  cutModesFrom,
+  isCutModeEntry,
+} from '../src/cut-mode.ts';
+import { seeded } from './seeded.ts';
+
+const SEED = 20_261_230;
+const RUNS = 2000;
+const VALUES = [
+  'continue',
+  'compact',
+  'split',
+  'auto',
+  'default',
+  'COMPACT',
+  'compact ',
+  'compact --policy integrate=always',
+  '',
+  undefined,
+];
+
+describe('isCutModeEntry', () => {
+  it.each([
+    { entry: 'cut-mode=compact', expected: true },
+    { entry: 'cut-mode-T-001=compact', expected: true },
+    { entry: 'cut-mode', expected: true },
+    { entry: 'not-cut-mode=compact', expected: false },
+    { entry: 'push=always', expected: false },
+  ])(
+    'Given the entry $entry, When it is asked if it sets a cut mode, Then the answer is $expected',
+    ({ entry, expected }) => {
+      // Arrange
+      const sut = isCutModeEntry;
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
+describe('cutModesFrom', () => {
+  it.each([
+    { entries: [], expected: {} },
+    { entries: ['cut-mode=continue'], expected: { 'cut-mode': 'continue' } },
+    { entries: ['cut-mode=compact'], expected: { 'cut-mode': 'compact' } },
+    {
+      entries: ['cut-mode=compact', 'cut-mode=continue'],
+      expected: { 'cut-mode': 'continue' },
+    },
+    {
+      entries: ['cut-mode-T-001=compact', 'cut-mode-F_2=continue'],
+      expected: { 'cut-mode-T-001': 'compact', 'cut-mode-F_2': 'continue' },
+    },
+  ])(
+    'Given the entries $entries, When they are read, Then the last one of each name holds',
+    ({ entries, expected }) => {
+      // Arrange
+      const sut = cutModesFrom;
+
+      // Act
+      const result = sut(entries);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+
+  it.each(['cut-mode=split', 'cut-mode-T-001=split'])(
+    'Given the entry %s after a good one, When the entries are read, Then it throws and says why split is refused',
+    (entry) => {
+      // Arrange
+      const sut = cutModesFrom;
+
+      // Act / Assert
+      expect(() => sut(['cut-mode=compact', entry])).toThrow(
+        new Error(
+          `split is refused: craftory does not start the next session of a split run, so its item would end blocked: ${entry}`,
+        ),
+      );
+    },
+  );
+
+  it.each([
+    'cut-mode',
+    'cut-mode=',
+    'cut-mode=auto',
+    'cut-mode=default',
+    'cut-mode=compacted',
+    'cut-mode=compact --policy integrate=always',
+    'cut-mode-T-001=auto',
+    'cut-mode-T-001=default',
+    'cut-mode-T-001=',
+    'cut-mode-=compact',
+    'cut-mode--T-001=compact',
+    'cut-mode-T-001 --policy integrate=compact',
+    'cut-mode-T 1=split',
+    'cut-modes=compact',
+  ])(
+    'Given the entry %s before a good one, When the entries are read, Then it throws and names it',
+    (entry) => {
+      // Arrange
+      const sut = cutModesFrom;
+
+      // Act / Assert
+      expect(() => sut([entry, 'cut-mode=compact'])).toThrow(
+        new Error(
+          `not a cut mode: ${entry}; give cut-mode=continue or compact, or cut-mode-<item>=continue or compact`,
+        ),
+      );
+    },
+  );
+});
+
+describe('cutModeEntriesOf', () => {
+  it.each([
+    { given: 'none', setting: {}, expected: ['cut-mode=continue'] },
+    {
+      given: 'the default of the project after the mode of two items',
+      setting: {
+        cutModes: {
+          'cut-mode-T-002': 'compact',
+          'cut-mode-T-001': 'continue',
+          'cut-mode': 'compact',
+        },
+      },
+      expected: [
+        'cut-mode=compact',
+        'cut-mode-T-002=compact',
+        'cut-mode-T-001=continue',
+      ],
+    },
+    {
+      given: 'split, typed by hand for the project and for an item',
+      setting: { cutModes: { 'cut-mode': 'split', 'cut-mode-T-001': 'split' } },
+      expected: ['cut-mode=continue'],
+    },
+  ])(
+    'Given a record that holds $given, When its entries are asked, Then they are $expected',
+    ({ setting, expected }) => {
+      // Arrange
+      const sut = cutModeEntriesOf;
+
+      // Act
+      const result = sut(setting);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
+
+describe('cutModeOf', () => {
+  it('Given any two values in the record, When the mode of an item is read, Then it is the first known one of the item then of the project, else continue', () => {
+    // Arrange
+    const sut = cutModeOf;
+    const below = seeded(SEED);
+    const pick = () => VALUES[below(VALUES.length)];
+    const pairs = Array.from({ length: RUNS }, () => [pick(), pick()] as const);
+    const expected = pairs.map(
+      (pair) =>
+        pair.find((value) => value === 'continue' || value === 'compact') ??
+        'continue',
+    );
+
+    // Act
+    const result = pairs.map(([own, shared]) =>
+      sut(
+        // The record is read back from JSON, which holds no undefined.
+        JSON.parse(
+          JSON.stringify({
+            cutModes: { 'cut-mode-T-001': own, 'cut-mode': shared },
+          }),
+        ),
+        'T-001',
+      ),
+    );
+
+    // Assert
+    expect(new Set(expected).size).toBe(2);
+    expect(result).toEqual(expected);
+  });
+});
```

**2. GREEN**

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 2aea9fc..693392b 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, or on-blocked=ask or next; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, cut-mode=continue or compact, or cut-mode-<item>=continue or compact; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/cli.ts b/src/cli.ts
index ada2097..a14e770 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -23,6 +23,12 @@ import {
   widenedCaps,
 } from './caps.ts';
 import { checkCli, lastCheck, untestedWarning } from './cli-check.ts';
+import {
+  type CutModes,
+  cutModeEntriesOf,
+  cutModesFrom,
+  isCutModeEntry,
+} from './cut-mode.ts';
 import {
   fetchDefaultBranch,
   LOOK_BRANCH,
@@ -77,7 +83,8 @@ const USAGE = [
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
   '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
-  '                               on-blocked=ask|next]...',
+  '                               on-blocked=ask|next|cut-mode=continue|compact|',
+  '                               cut-mode-<item>=continue|compact]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
@@ -86,7 +93,8 @@ const USAGE = [
   '       craftory pause [--now]',
   '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
-  '                        on-blocked=ask|next]...',
+  '                        on-blocked=ask|next|cut-mode=continue|compact|',
+  '                        cut-mode-<item>=continue|compact]...',
   '       craftory backlog lint',
   '       craftory preflight',
   '       craftory status',
@@ -113,21 +121,29 @@ const NEXT_START = 'applies from the next craftory start';
 // The item and the config name are parts of the launched prompt: a space in one would add a flag.
 const PROMPT_WORD = /^\w[\w-]*$/;
 
-type Settings = Pick<Project, 'policy' | 'caps' | 'estimates' | 'onBlocked'>;
+type Settings = Pick<
+  Project,
+  'policy' | 'caps' | 'estimates' | 'onBlocked' | 'cutModes'
+>;
 type SettledProject = Project & {
   readonly caps: Partial<Caps>;
   readonly estimates: EstimateSettings;
   readonly onBlocked: OnBlocked;
+  readonly cutModes: CutModes;
 };
 
 const isApprovalEntry = (entry: string): boolean =>
-  !isCapEntry(entry) && !isEstimateEntry(entry) && !isOnBlockedEntry(entry);
+  !isCapEntry(entry) &&
+  !isEstimateEntry(entry) &&
+  !isOnBlockedEntry(entry) &&
+  !isCutModeEntry(entry);
 
 const settingsFrom = (entries: readonly string[]): Settings => ({
   policy: approvalsFrom(entries.filter(isApprovalEntry)),
   caps: capsFrom(entries.filter(isCapEntry)),
   estimates: estimatesFrom(entries.filter(isEstimateEntry)),
   ...onBlockedFrom(entries.filter(isOnBlockedEntry)),
+  cutModes: cutModesFrom(entries.filter(isCutModeEntry)),
 });
 
 const projectFrom = (args: readonly string[], directory: string): Project => {
@@ -375,7 +391,7 @@ const orderPause = async (
 };
 
 const writePolicy = (home: string, project: SettledProject): void => {
-  const { path, policy, caps, estimates, onBlocked } = project;
+  const { path, policy, caps, estimates, onBlocked, cutModes } = project;
   registerProject(home, project);
   appendEvent(journalPath(home), {
     kind: 'policy',
@@ -384,6 +400,7 @@ const writePolicy = (home: string, project: SettledProject): void => {
     caps,
     estimates,
     onBlocked,
+    cutModes,
     origin: 'cli',
   });
 };
@@ -394,6 +411,7 @@ const settledBy = (project: Project, given: Settings): SettledProject => ({
   caps: { ...project.caps, ...given.caps },
   estimates: { ...project.estimates, ...given.estimates },
   onBlocked: given.onBlocked ?? onBlockedOf(project),
+  cutModes: { ...project.cutModes, ...given.cutModes },
 });
 
 const setPolicy = async (
@@ -422,6 +440,7 @@ const runPolicy = async (
     ...capEntriesOf(caps),
     ...estimateEntriesOf(estimates),
     onBlockedEntryOf(project),
+    ...cutModeEntriesOf(project),
   ];
   for (const entry of shown) console.log(entry);
   console.log(LIMIT);
diff --git a/src/cut-mode.ts b/src/cut-mode.ts
index d49da7f..4fbefb0 100644
--- a/src/cut-mode.ts
+++ b/src/cut-mode.ts
@@ -10,12 +10,45 @@ type Setting = Pick<Project, 'cutModes'>;
 
 const PROJECT_ENTRY = 'cut-mode';
 const DEFAULT: CutMode = 'continue';
+const SPLIT = 'split';
+const ENTRY = /^(cut-mode(?:-\w[\w-]*)?)=(\w+)$/;
 
 const isCutMode = (mode: string | undefined): mode is CutMode =>
   mode === 'continue' || mode === 'compact';
 
+export const isCutModeEntry = (entry: string): boolean =>
+  entry.startsWith(PROJECT_ENTRY);
+
+const refusalOf = (entry: string, mode: string | undefined): string =>
+  mode === SPLIT
+    ? `split is refused: craftory does not start the next session of a split run, so its item would end blocked: ${entry}`
+    : `not a cut mode: ${entry}; give cut-mode=continue or compact, or cut-mode-<item>=continue or compact`;
+
+const cutModeFrom = (entry: string): readonly [string, CutMode] => {
+  const [, name, mode] = ENTRY.exec(entry) ?? [];
+  if (name === undefined || !isCutMode(mode))
+    throw new Error(refusalOf(entry, mode));
+  return [name, mode];
+};
+
+export const cutModesFrom = (entries: readonly string[]): CutModes =>
+  Object.fromEntries(entries.map(cutModeFrom));
+
 // The record is read back unchecked: a value that is not known must not reach the prompt.
+const firstKnown = (...modes: readonly (string | undefined)[]): CutMode =>
+  modes.find(isCutMode) ?? DEFAULT;
+
 export const cutModeOf = ({ cutModes = {} }: Setting, item: string): CutMode =>
-  [cutModes[`${PROJECT_ENTRY}-${item}`], cutModes[PROJECT_ENTRY]].find(
-    isCutMode,
-  ) ?? DEFAULT;
+  firstKnown(cutModes[`${PROJECT_ENTRY}-${item}`], cutModes[PROJECT_ENTRY]);
+
+export const cutModeEntriesOf = ({
+  cutModes = {},
+}: Setting): readonly string[] => {
+  const { [PROJECT_ENTRY]: shared, ...own } = cutModes;
+  return [
+    `${PROJECT_ENTRY}=${firstKnown(shared)}`,
+    ...Object.entries(own)
+      .filter(([, mode]) => isCutMode(mode))
+      .map((entry) => entry.join('=')),
+  ];
+};
diff --git a/src/journal.ts b/src/journal.ts
index f1410b8..47de3c7 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -1,6 +1,7 @@
 import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
 import type { AskKind } from './asks.ts';
 import type { Caps } from './caps.ts';
+import type { CutModes } from './cut-mode.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
 import type { OnBlocked } from './on-blocked.ts';
 import type { ProjectState } from './project-state.ts';
@@ -165,6 +166,7 @@ export type Transition =
       readonly caps: Partial<Caps>;
       readonly estimates: EstimateSettings;
       readonly onBlocked: OnBlocked;
+      readonly cutModes: CutModes;
       readonly origin: Origin;
     }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
```

Then run the three files again: all pass.

REFACTOR: in the GREEN diff, the look-up of the first known mode is taken out of `cutModeOf`, since the printed default needs it too.

### Gate

test/craft.test.ts, test/retry.test.ts, test/restart.test.ts and test/discard.test.ts are there for the look-up that moved.

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/cut-mode.test.ts test/cli.test.ts test/approvals.test.ts test/craft.test.ts test/retry.test.ts test/restart.test.ts test/discard.test.ts & c=$!; wait $a && wait $b && wait $c
```

377 tests pass, in about 2 minutes.

### Commit

`feat: set the cut modes with the policy`
