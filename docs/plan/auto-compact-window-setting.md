# Plan — auto-compact-window-setting

> Source: design doc `docs/design/auto-compact-window-setting.md` · Rulings `R-361 to R-370`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR.

```
 Part 1  the module of the setting, its field in the record and on the policy line        R4 (check), R6
 Part 2  sessionSettings takes the window; an item and a join pass the one of the project  R2 (item), R3 (item), R5
 Part 3  a cleanup passes it too; then policy and init set it                              R1, R2 and R3 (cleanup), R3 (command), R4, R5

 policy auto-compact-window=200000 ─► projects.json ─► next start ─► --settings {"autoCompactWindow":200000,…}
        Part 3                         Part 1                        Parts 2 and 3
```

The order is on purpose: no command offers the setting before each kind of session obeys it.

src/cleanup.ts comes in two parts. The fourth parameter of `sessionSettings` is required, so Part 2 must touch each caller:
with its tests that is 6 files, the ceiling. There the cleanup passes `{}`, "no window". Part 3 starts with the red test of the
cleanup and puts the window of the project there.

All three were built in this order in a throwaway copy, from the diffs below. Each red was seen there. The type check and the
lint passed after each part. The whole suite passed at the end: 2,829 tests, 39 of them new. Stryker ran
on src/auto-compact-window.ts alone: it listed 9 of its 30 mutants as alive, all at the top level of the module. Applied by hand, each of the 9 fails
the new tests. The other changed lines had no mutation run.

Out of the plan: the edit of the PRD (CUT-7) and the tick of BACKLOG.md. A later phase of this run owns them.

Read down to the end of this head, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them. Take them out of this file with a script.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does. Between a RED and its GREEN, the type check may fail.
- test/cli.test.ts takes 1 to 3 minutes: give the command a timeout of 10 minutes.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Run the gate of the part, not the whole suite nor the mutation tests: the session runs them later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Touch no page of docs and not BACKLOG.md.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The one public
change is the entry `auto-compact-window=<tokens>` of `init --policy` and `policy`, in Part 3. Its surfaces are `USAGE` in
src/cli.ts and the message of an unknown entry in src/approvals.ts, both changed there.

Where the build differs from the design:

- **The cleanup test.** It opens the scene `unmerged` and runs it to its end, as the case above it does, in place of `lost` with a merge decided by hand. The session is the same and the test is shorter.
- **The case with no window** is not repeated in test/session-settings.test.ts: the case "they hold craftory's additions only" now passes `{}` and compares the three keys.

Where each clause is proven:

| Clause | Test |
|---|---|
| The window is in the settings of an item, and of a join | Part 2, test/craft.test.ts, two cases |
| … and of a cleanup | Part 3, test/cleanup.test.ts |
| With none set, no such key | Part 2, item; Part 3, cleanup |
| No launch line and no cleanup line holds it | the same cases |
| The order: set, kept, changed, journaled, printed, at `init`, refused | Part 3, test/cli.test.ts |
| What is refused, and what a bad record gives | Part 1, test/auto-compact-window.test.ts |

## Part 1 — Hold the auto-compact window of a project

### Context

- `src/auto-compact-window.ts`, new: four functions and a type, on the model of src/stall-delay.ts. All internal. Part 2 calls `autoCompactWindowOf`, Part 3 calls the four.
- `src/registry.ts`: `autoCompactWindow?` on `Project`, after `stallDelay` (line 29).
- `src/journal.ts`: the same optional field on the kind `policy`, after `stallDelay` (line 177). Part 3 writes it.
- `test/auto-compact-window.test.ts`, new, on the model of test/stall-delay.test.ts.
- `test/session.ts`: `settingsIn` (line 19) is exported. One word: Parts 2 and 3 read the settings of a launch with it, and have no room for this file.

```ts
export type AutoCompactWindow = Pick<Project, 'autoCompactWindow'>;
export const isAutoCompactWindowEntry = (entry: string): boolean;                         // starts with the prefix
export const autoCompactWindowFrom = (entries: readonly string[]): AutoCompactWindow;     // {} with none; the last one wins, each is checked
export const autoCompactWindowOf = (setting: AutoCompactWindow): AutoCompactWindow;       // that key alone, or {} for none or an unknown value
export const autoCompactWindowEntriesOf = (setting: AutoCompactWindow): readonly string[]; // one entry, or []
```

| Value | Typed | In the record |
|---|---|---|
| `100000` up to 15 digits | taken | taken |
| `99999`, `0`, empty, `200k`, `1e6`, `200000.5`, `-200000`, `0200000`, `none`, 16 digits | `not a number of tokens of at least 100000: <entry>` | none |
| `null`, `true`, the text `"200000"`, a list | | none |

- Claude Code passes over a window under 100000 and says nothing: this is why a small one is refused.
- The pattern is the whole check: six digits with no leading zero is 100000 or more.
- `autoCompactWindowOf` answers an object: its callers spread it, so "none" needs no branch.

### TDD steps

**1. RED** — the setting. Run test/auto-compact-window.test.ts: the file fails to load, `Cannot find module '../src/auto-compact-window.ts'`.

```diff
diff --git a/test/auto-compact-window.test.ts b/test/auto-compact-window.test.ts
new file mode 100644
index 0000000..eba7bc9
--- /dev/null
+++ b/test/auto-compact-window.test.ts
@@ -0,0 +1,148 @@
+import { describe, expect, it } from 'vitest';
+import {
+  type AutoCompactWindow,
+  autoCompactWindowEntriesOf,
+  autoCompactWindowFrom,
+  autoCompactWindowOf,
+  isAutoCompactWindowEntry,
+} from '../src/auto-compact-window.ts';
+
+// The record is read back from JSON as it is, so it can hold any value.
+const recorded = (value: unknown): AutoCompactWindow =>
+  JSON.parse(JSON.stringify({ autoCompactWindow: value }));
+
+describe('isAutoCompactWindowEntry', () => {
+  it.each([
+    { entry: 'auto-compact-window=200000', expected: true },
+    { entry: 'auto-compact-window=', expected: true },
+    { entry: 'auto-compact-window', expected: false },
+    { entry: 'no-auto-compact-window=200000', expected: false },
+    { entry: 'stall-delay=5', expected: false },
+  ])(
+    'Given the entry $entry, When it is asked if it sets the window, Then the answer is $expected',
+    ({ entry, expected }) => {
+      // Arrange
+      const sut = isAutoCompactWindowEntry;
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
+describe('autoCompactWindowFrom', () => {
+  it.each([
+    { entries: [], expected: {} },
+    {
+      entries: ['auto-compact-window=100000'],
+      expected: { autoCompactWindow: 100_000 },
+    },
+    {
+      entries: ['auto-compact-window=999999999999999'],
+      expected: { autoCompactWindow: 999_999_999_999_999 },
+    },
+    {
+      entries: ['auto-compact-window=300000', 'auto-compact-window=200000'],
+      expected: { autoCompactWindow: 200_000 },
+    },
+  ])(
+    'Given the entries $entries, When they are read, Then the last one holds',
+    ({ entries, expected }) => {
+      // Arrange
+      const sut = autoCompactWindowFrom;
+
+      // Act
+      const result = sut(entries);
+
+      // Assert
+      expect(result).toStrictEqual(expected);
+    },
+  );
+
+  it.each([
+    '99999',
+    '0',
+    '',
+    '200k',
+    '1e6',
+    '200000.5',
+    '-200000',
+    '0200000',
+    'none',
+    '1000000000000000',
+  ])(
+    'Given the value "%s" before a sound one, When the entries are read, Then it throws and names it',
+    (value) => {
+      // Arrange
+      const sut = autoCompactWindowFrom;
+      const entry = `auto-compact-window=${value}`;
+
+      // Act / Assert
+      expect(() => sut([entry, 'auto-compact-window=200000'])).toThrow(
+        new Error(`not a number of tokens of at least 100000: ${entry}`),
+      );
+    },
+  );
+});
+
+describe('autoCompactWindowOf', () => {
+  it('Given a whole project that holds a window, When its window is read, Then the answer holds that key alone', () => {
+    // Arrange
+    const sut = autoCompactWindowOf;
+    const project = {
+      name: 'toy',
+      path: '/toy',
+      backlog: 'BACKLOG.md',
+      engine: 'craft',
+      channel: 'slack',
+      policy: {},
+      autoCompactWindow: 200_000,
+    };
+
+    // Act
+    const result = sut(project);
+
+    // Assert
+    expect(result).toStrictEqual({ autoCompactWindow: 200_000 });
+  });
+
+  it.each([undefined, null, 99_999, 200_000.5, '200000', [200_000], true])(
+    'Given a record that holds %j, When its window is read, Then there is none',
+    (value) => {
+      // Arrange
+      const sut = autoCompactWindowOf;
+
+      // Act
+      const result = sut(recorded(value));
+
+      // Assert
+      expect(result).toStrictEqual({});
+    },
+  );
+});
+
+describe('autoCompactWindowEntriesOf', () => {
+  it.each([
+    { setting: {}, expected: [] },
+    {
+      setting: { autoCompactWindow: 200_000 },
+      expected: ['auto-compact-window=200000'],
+    },
+    { setting: recorded(50_000), expected: [] },
+  ])(
+    'Given the setting $setting, When its entries are asked, Then they are $expected',
+    ({ setting, expected }) => {
+      // Arrange
+      const sut = autoCompactWindowEntriesOf;
+
+      // Act
+      const result = sut(setting);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
```

**2. GREEN** — run it: 30 pass.

```diff
diff --git a/src/auto-compact-window.ts b/src/auto-compact-window.ts
new file mode 100644
index 0000000..ff631c9
--- /dev/null
+++ b/src/auto-compact-window.ts
@@ -0,0 +1,40 @@
+import type { Project } from './registry.ts';
+
+export type AutoCompactWindow = Pick<Project, 'autoCompactWindow'>;
+
+const PREFIX = 'auto-compact-window=';
+// Claude Code passes over a window under 100000 and says nothing.
+const TOKENS = /^[1-9]\d{5,14}$/;
+
+export const isAutoCompactWindowEntry = (entry: string): boolean =>
+  entry.startsWith(PREFIX);
+
+const windowFrom = (entry: string): number => {
+  const tokens = entry.slice(PREFIX.length);
+  if (TOKENS.test(tokens)) return Number(tokens);
+  throw new Error(`not a number of tokens of at least 100000: ${entry}`);
+};
+
+// The last entry wins, and each one is checked.
+export const autoCompactWindowFrom = (
+  entries: readonly string[],
+): AutoCompactWindow => {
+  const autoCompactWindow = entries.map(windowFrom).at(-1);
+  return autoCompactWindow === undefined ? {} : { autoCompactWindow };
+};
+
+// The record is read back unchecked: it can hold a value that no entry gives.
+export const autoCompactWindowOf = ({
+  autoCompactWindow,
+}: AutoCompactWindow): AutoCompactWindow =>
+  typeof autoCompactWindow === 'number' &&
+  TOKENS.test(String(autoCompactWindow))
+    ? { autoCompactWindow }
+    : {};
+
+export const autoCompactWindowEntriesOf = (
+  setting: AutoCompactWindow,
+): readonly string[] =>
+  Object.values(autoCompactWindowOf(setting)).map(
+    (tokens) => `${PREFIX}${tokens}`,
+  );
diff --git a/src/journal.ts b/src/journal.ts
index d242136..edc79fb 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -175,6 +175,8 @@ export type Transition =
       readonly cutModes: CutModes;
       // In minutes.
       readonly stallDelay: number;
+      // In tokens. Absent when the project has none.
+      readonly autoCompactWindow?: number;
       readonly origin: Origin;
     }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
diff --git a/src/registry.ts b/src/registry.ts
index b1ab48a..cf9e8bd 100644
--- a/src/registry.ts
+++ b/src/registry.ts
@@ -27,6 +27,8 @@ export type Project = {
   readonly cutModes?: CutModes;
   // In minutes. The records written before there was a stall delay have none.
   readonly stallDelay?: number;
+  // In tokens. A project with no window set has none.
+  readonly autoCompactWindow?: number;
 };
 
 type Registry = Readonly<Record<string, Project>>;
diff --git a/test/session.ts b/test/session.ts
index 7dbbd57..7f03ccd 100644
--- a/test/session.ts
+++ b/test/session.ts
@@ -16,7 +16,7 @@ const TRANSCRIPT = join(
 const KEY_TIME = /(reverse-text@)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/g;
 export const OPENED_AT = '9999-12-31T23:59:59Z';
 
-const settingsIn = (launch: readonly string[]): SessionSettings =>
+export const settingsIn = (launch: readonly string[]): SessionSettings =>
   JSON.parse(launch[launch.indexOf('--settings') + 1] ?? '');
 
 export const guardCommandIn = (launch: readonly string[]): string =>
```

**3. REFACTOR** — none.

### Gate

```
npm run typecheck && npx biome check src/auto-compact-window.ts src/registry.ts src/journal.ts test/auto-compact-window.test.ts test/session.ts && npx vitest run test/auto-compact-window.test.ts
```

### Commit

`feat: hold the auto-compact window of a project`

## Part 2 — Pass the window to an item and to a join

### Context

- `src/session-settings.ts`: the type `SessionSettings` (line 38) and `sessionSettings` (line 82), with a required fourth parameter. `probeSettings` does not change: the check of the CLI is not a session of a project.
- `src/craft.ts`: `launchRun` (line 61), at its call of line 72. `launchCraft` (76) and `launchJoin` (91) both go through it, so a join needs no code of its own.
- `src/cleanup.ts`: `launchCleanup` (line 255), at its call of line 275. It passes `{}` here. Part 3 replaces it.
- `test/session-settings.test.ts`: one new case; 5 calls take `{}` (91, 120, 173, 190, 215).
- `test/craft.test.ts`: three new cases, in `launchCraft` and `launchJoin`; 2 calls take `{}` (300, 451).
- `test/session-host.test.ts`: 1 call takes `{}` (88).

```ts
// today
sessionSettings(home: string, stateDir: string, approvals: readonly string[]): SessionSettings
// after
sessionSettings(home: string, stateDir: string, approvals: readonly string[], window: AutoCompactWindow): SessionSettings
```

- From Part 1: `autoCompactWindowOf` and the type `AutoCompactWindow` in src/auto-compact-window.ts, `autoCompactWindow?` on `Project`, `settingsIn(launch: readonly string[]): SessionSettings` in test/session.ts.
- The parameter has no default: the type check names each caller that forgets it.
- `project` is the record that `start` read, once, at its launch. A join takes it from its host. So the join can have another window than the first launch of its run: this is ruled, do not carry the first one.
- The launch line holds no window: do not add it to `Opening` nor to src/journal.ts.

### TDD steps

**1. RED** — the window in the settings. Run the three test files: 3 fail out of 102.

| Test | Why it fails |
|---|---|
| "Given an auto-compact window, When the settings are built" | `expected undefined to be 200000`: `sessionSettings` drops its fourth argument |
| `launchCraft`, "Given a project with an auto-compact window" | the same: `launchRun` passes no window |
| `launchJoin`, "Given a project with an auto-compact window" | the same |

**GUARD**, in the same diff — `launchCraft`, "Given a project with no auto-compact window": it passes today, since no code writes the key. It holds R3
once the GREEN is there. The 8 calls that take `{}` pass too: a fourth argument is ignored at run time. Only the type check fails on them, until the GREEN.

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index d05dd9f..052e249 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -26,6 +26,7 @@ import { readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { sessionSettings } from '../src/session-settings.ts';
 import { calls, stubClaude } from './claude.ts';
+import { settingsIn } from './session.ts';
 
 const INSTANT = '2026-12-21T09:30:00.000Z';
 const SHORT_ID = '92888960';
@@ -297,7 +298,7 @@ describe('craft', () => {
         const args = calls(root)[0]?.args ?? [];
         const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
         expect(settings).toEqual(
-          sessionSettings(home, launch.stateDir, entries),
+          sessionSettings(home, launch.stateDir, entries, {}),
         );
         expect(settings.env).toEqual({
           CRAFT_DRIVER_STATE: launch.stateDir,
@@ -306,6 +307,34 @@ describe('craft', () => {
       },
     );
 
+    it('Given a project with an auto-compact window, When craft is launched, Then the settings hold it and the launch line does not', () => {
+      // Arrange
+      const sut = launchCraft;
+      const project = { ...launch.project, autoCompactWindow: 200_000 };
+
+      // Act
+      sut({ ...launch, project });
+
+      // Assert
+      const settings = settingsIn(calls(root)[0]?.args ?? []);
+      const [line] = readJournal(join(home, 'journal'));
+      expect(settings.autoCompactWindow).toBe(200_000);
+      expect(line?.kind).toBe('launch');
+      expect(line).not.toHaveProperty('autoCompactWindow');
+    });
+
+    it('Given a project with no auto-compact window, When craft is launched, Then the settings hold no such key', () => {
+      // Arrange
+      const sut = launchCraft;
+
+      // Act
+      sut(launch);
+
+      // Assert
+      const settings = settingsIn(calls(root)[0]?.args ?? []);
+      expect(settings).not.toHaveProperty('autoCompactWindow');
+    });
+
     it.each(CUT_MODES)(
       'Given a project whose cut mode is $given, When craft is launched, Then the prompt and the flags of the launch hold $mode, before the config name',
       ({ cutModes, mode }) => {
@@ -448,7 +477,7 @@ describe('craft', () => {
       const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '');
       expect(args.at(-1)).toBe(prompt);
       expect(settings).toEqual(
-        sessionSettings(home, due.stateDir, JOIN_ENTRIES),
+        sessionSettings(home, due.stateDir, JOIN_ENTRIES, {}),
       );
       expect(readJournal(join(home, 'journal'))).toEqual([
         {
@@ -469,6 +498,22 @@ describe('craft', () => {
       expect(readdirSync(home)).toEqual(['journal']);
     });
 
+    it('Given a project with an auto-compact window, When its run is joined, Then the settings hold it and the launch line does not', () => {
+      // Arrange
+      const sut = launchJoin;
+      const project = { ...host.project, autoCompactWindow: 200_000 };
+
+      // Act
+      sut({ ...host, project }, due);
+
+      // Assert
+      const settings = settingsIn(calls(root)[0]?.args ?? []);
+      const [line] = readJournal(join(home, 'journal'));
+      expect(settings.autoCompactWindow).toBe(200_000);
+      expect(line?.kind).toBe('launch');
+      expect(line).not.toHaveProperty('autoCompactWindow');
+    });
+
     it('Given a state directory that holds a status, When its run is joined, Then it throws and nothing is journaled', () => {
       // Arrange
       const sut = launchJoin;
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index 9a39f8e..8e276c3 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -85,7 +85,7 @@ describe('launchSession', () => {
     project,
     name: FIRST_NAME,
     prompt: PROMPT,
-    settings: sessionSettings(home, join(home, 'run-a1'), ['push=always']),
+    settings: sessionSettings(home, join(home, 'run-a1'), ['push=always'], {}),
   });
 
   beforeEach(() => {
diff --git a/test/session-settings.test.ts b/test/session-settings.test.ts
index eadf20a..84dbedf 100644
--- a/test/session-settings.test.ts
+++ b/test/session-settings.test.ts
@@ -88,7 +88,7 @@ const copiedSettings = (
   approvals: readonly string[],
 ): SessionSettings => {
   copyHooks(home, stateDir);
-  return sessionSettings(home, stateDir, approvals);
+  return sessionSettings(home, stateDir, approvals, {});
 };
 
 // The env block of the repository's settings reaches the hooks too.
@@ -117,7 +117,7 @@ describe('sessionSettings', () => {
     const sut = sessionSettings;
 
     // Act
-    const result = sut(HOME, STATE_DIR, APPROVALS);
+    const result = sut(HOME, STATE_DIR, APPROVALS, {});
 
     // Assert
     const recorder = {
@@ -170,7 +170,7 @@ describe('sessionSettings', () => {
       const sut = sessionSettings;
 
       // Act
-      const result = sut(home, STATE_DIR, APPROVALS);
+      const result = sut(home, STATE_DIR, APPROVALS, {});
 
       // Assert
       expect(result.hooks.Stop?.[0]?.hooks[0]?.command).toBe(
@@ -187,7 +187,7 @@ describe('sessionSettings', () => {
     const sut = sessionSettings;
 
     // Act
-    const result = sut(HOME, STATE_DIR, APPROVALS);
+    const result = sut(HOME, STATE_DIR, APPROVALS, {});
 
     // Assert
     expect(Object.keys(result).sort()).toEqual([
@@ -207,12 +207,30 @@ describe('sessionSettings', () => {
     );
   });
 
+  it('Given an auto-compact window, When the settings are built, Then they hold it beside the additions of craftory', () => {
+    // Arrange
+    const sut = sessionSettings;
+    const window = { autoCompactWindow: 200_000 };
+
+    // Act
+    const result = sut(HOME, STATE_DIR, APPROVALS, window);
+
+    // Assert
+    expect(result.autoCompactWindow).toBe(200_000);
+    expect(Object.keys(result).sort()).toEqual([
+      'autoCompactWindow',
+      'disableAllHooks',
+      'env',
+      'hooks',
+    ]);
+  });
+
   it('Given the settings, When the worktree events are looked up, Then neither is registered', () => {
     // Arrange
     const sut = sessionSettings;
 
     // Act
-    const result = sut(HOME, STATE_DIR, APPROVALS);
+    const result = sut(HOME, STATE_DIR, APPROVALS, {});
 
     // Assert
     expect(Object.keys(result.hooks)).not.toContain('WorktreeCreate');
```

**2. GREEN** — run them: 102 pass.

```diff
diff --git a/src/cleanup.ts b/src/cleanup.ts
index 5a03d7c..37ca5c9 100644
--- a/src/cleanup.ts
+++ b/src/cleanup.ts
@@ -272,6 +272,6 @@ export const launchCleanup = (
     hooks: hookHash(home, stateDir),
   });
   const approvals = approvalsFor(leftovers.cause, project);
-  const settings = sessionSettings(home, stateDir, approvals);
+  const settings = sessionSettings(home, stateDir, approvals, {});
   launchSession({ claude, home, project, name, prompt, settings });
 };
diff --git a/src/craft.ts b/src/craft.ts
index a4a0289..3df62b0 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -1,5 +1,6 @@
 import { statSync } from 'node:fs';
 import { type Approvals, approvalsOf, entriesOf } from './approvals.ts';
+import { autoCompactWindowOf } from './auto-compact-window.ts';
 import { cutModeOf } from './cut-mode.ts';
 import type { Join, Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
@@ -69,7 +70,12 @@ const launchRun = (
   const name = nextName(home, project, item);
   const line = { kind: 'launch', path, name, prompt, ...opening } as const;
   appendEvent(journalPath(home), line);
-  const settings = sessionSettings(home, stateDir, entriesOf(approvals));
+  const settings = sessionSettings(
+    home,
+    stateDir,
+    entriesOf(approvals),
+    autoCompactWindowOf(project),
+  );
   launchSession({ claude, home, project, name, prompt, settings });
 };
 
diff --git a/src/session-settings.ts b/src/session-settings.ts
index c4c30e1..189664b 100644
--- a/src/session-settings.ts
+++ b/src/session-settings.ts
@@ -1,4 +1,5 @@
 import { join } from 'node:path';
+import type { AutoCompactWindow } from './auto-compact-window.ts';
 import { GUARD_ENTRY, hookCopyPath, RECORDER_ENTRY } from './hook-copy.ts';
 
 const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
@@ -35,7 +36,7 @@ type HookGroup = {
   readonly matcher?: string;
   readonly hooks: readonly CommandHook[];
 };
-export type SessionSettings = {
+export type SessionSettings = AutoCompactWindow & {
   readonly env: Readonly<Record<string, string>>;
   readonly disableAllHooks: false;
   readonly hooks: Readonly<Record<string, readonly HookGroup[]>>;
@@ -83,6 +84,7 @@ export const sessionSettings = (
   home: string,
   stateDir: string,
   approvals: readonly string[],
+  window: AutoCompactWindow,
 ): SessionSettings => {
   const copy = hookCopyPath(home, stateDir);
   const recorder: HookGroup = {
@@ -93,6 +95,7 @@ export const sessionSettings = (
     RECORDED_EVENTS.map((event) => [event, [recorder]]),
   );
   return {
+    ...window,
     env: { [STATE_DIR_VARIABLE]: stateDir, ...NO_API_KEY },
     // A settings file of the owner or of the repository can turn every hook off: this ranks above it.
     disableAllHooks: false,
```

**3. REFACTOR** — none.

### Gate

```
npm run typecheck && npx biome check src/session-settings.ts src/craft.ts src/cleanup.ts test/session-settings.test.ts test/craft.test.ts test/session-host.test.ts && npx vitest run test/session-settings.test.ts test/craft.test.ts test/session-host.test.ts
```

### Commit

`feat: pass the auto-compact window to an item and to a join`

## Part 3 — Pass it to a cleanup, and set it with policy and init

### Context

- `src/cleanup.ts`: `launchCleanup`. The `{}` of Part 2 becomes the window of the project.
- `src/cli.ts`: `USAGE` (95), `Settings` (139), `isApprovalEntry` (158), `settingsFrom` (166), `writePolicy` (421), `settledBy` (439), `shownEntriesOf` (464). Each as for `stallDelay`.
- `src/approvals.ts`: the message of an unknown entry, in `approvalFrom` (31). One string.
- `test/cleanup.test.ts`: two new cases, after "Given a run to clean" (110).
- `test/cli.test.ts`: three new cases after those of the stall delay (2394, 2426, 2437), and the pattern of the usage (2932), for 24 tests.
- `test/approvals.test.ts`: the same words in its message (60), for 10 tests.

```
$ craftory policy auto-compact-window=200000
…
stall-delay=5
auto-compact-window=200000
limit: …
applies from the next craftory start
```

- From Part 1, in src/auto-compact-window.ts: `isAutoCompactWindowEntry`, `autoCompactWindowFrom`, `autoCompactWindowOf`, `autoCompactWindowEntriesOf`; `autoCompactWindow?` on `Project` and on the kind `policy` of the journal; `settingsIn` in test/session.ts.
- There is no default, unlike the stall delay. With none set: no line printed, no field on the `policy` event, none in the record. So `SettledProject` (149) does not change, and the existing cases of `policy` stay as they are.
- `settledBy` starts from `...project`: the window that was set is kept when the order names none.
- `wideningOf` (248) does not change: no yes is asked, in either direction.
- The cleanup line holds no window: do not add it to the event.
- Public: this entry is the only one of the plan. Its surfaces are `USAGE` and the message of `approvalFrom`, both in this part.

### TDD steps

**1. RED** — the cleanup. Run test/cleanup.test.ts: 1 fails out of 27.

| Test | Why it fails |
|---|---|
| "Given a project with an auto-compact window, When its cleanup is launched" | `expected undefined to be 200000`: `launchCleanup` passes `{}` |

**GUARD**, in the same diff — "Given a project with no auto-compact window, When its cleanup is launched": it passes today, since `{}` holds no key.

```diff
diff --git a/test/cleanup.test.ts b/test/cleanup.test.ts
index 85f6590..4057751 100644
--- a/test/cleanup.test.ts
+++ b/test/cleanup.test.ts
@@ -15,7 +15,7 @@ import {
   type Scene,
   toEnd,
 } from './scene.ts';
-import { guardCommandIn, writeStatus } from './session.ts';
+import { guardCommandIn, settingsIn, writeStatus } from './session.ts';
 
 vi.mock('../src/journal.ts', async (original) => {
   const { withCuts } = await import('./scene.ts');
@@ -138,6 +138,36 @@ describe('the cleanup after a merge by the owner', () => {
     );
   });
 
+  it('Given a project with an auto-compact window, When its cleanup is launched, Then the settings hold it and the cleanup line does not', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('unmerged');
+    const project = { ...scene.run.project, autoCompactWindow: 200_000 };
+
+    // Act
+    await toEnd(sut({ ...scene.run, project }));
+
+    // Assert
+    const settings = settingsIn(scene.cleanups()[0] ?? []);
+    const cleanup = scene.journal().find((line) => line.kind === 'cleanup');
+    expect(settings.autoCompactWindow).toBe(200_000);
+    expect(cleanup?.kind).toBe('cleanup');
+    expect(cleanup).not.toHaveProperty('autoCompactWindow');
+  });
+
+  it('Given a project with no auto-compact window, When its cleanup is launched, Then the settings hold no such key', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('unmerged');
+
+    // Act
+    await toEnd(sut(scene.run));
+
+    // Assert
+    const settings = settingsIn(scene.cleanups()[0] ?? []);
+    expect(settings).not.toHaveProperty('autoCompactWindow');
+  });
+
   it('Given a cleanup that ends blocked, When start goes on, Then it is told, the next items are built and no cleanup is tried again', async () => {
     // Arrange
     const sut = start;
```

**2. GREEN** — run it: 27 pass.

```diff
diff --git a/src/cleanup.ts b/src/cleanup.ts
index 37ca5c9..6cefa46 100644
--- a/src/cleanup.ts
+++ b/src/cleanup.ts
@@ -1,5 +1,6 @@
 import { basename } from 'node:path';
 import { entriesOf } from './approvals.ts';
+import { autoCompactWindowOf } from './auto-compact-window.ts';
 import { findRunId } from './craft.ts';
 import {
   isOver,
@@ -272,6 +273,7 @@ export const launchCleanup = (
     hooks: hookHash(home, stateDir),
   });
   const approvals = approvalsFor(leftovers.cause, project);
-  const settings = sessionSettings(home, stateDir, approvals, {});
+  const window = autoCompactWindowOf(project);
+  const settings = sessionSettings(home, stateDir, approvals, window);
   launchSession({ claude, home, project, name, prompt, settings });
 };
```

**3. RED** — the entry. Run test/cli.test.ts and test/approvals.test.ts: 37 fail out of 245.

| Tests | Why they fail |
|---|---|
| 10 of test/approvals.test.ts | The message does not name `auto-compact-window=<tokens>` |
| 24 "craftory runs, Then it throws its usage" | The usage does not name it |
| "its auto-compact window is set", "typed at init" | `not an approval: auto-compact-window=200000`: the entry goes to `approvalsFrom` |
| "an auto-compact window under 100000 tokens" | The same refusal, in place of the one on the tokens |

```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index bd51a3d..3f80a60 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, or stall-delay=<minutes>; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 3aadd1b..7d84166 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -2451,6 +2451,70 @@ describe('craftory', () => {
       expect(readdirSync(home)).not.toContain('journal');
     });
 
+    it('Given a project and no terminal, When its auto-compact window is set, another entry is set, then it is raised, Then no yes is asked, it is kept by the other order, and each one is journaled and printed', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+      await sut('policy', 'auto-compact-window=200000');
+      await sut('policy', 'push=never');
+      const kept = recordOf('toy')?.autoCompactWindow;
+      print.mockClear();
+
+      // Act
+      await sut('policy', 'auto-compact-window=300000');
+
+      // Assert
+      expect(kept).toBe(200_000);
+      expect(recordOf('toy')?.autoCompactWindow).toBe(300_000);
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', autoCompactWindow: 200_000 },
+        { kind: 'policy', autoCompactWindow: 200_000 },
+        { kind: 'policy', autoCompactWindow: 300_000 },
+      ]);
+      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
+        ...CAP_ENTRIES,
+        'on-blocked=ask',
+        'accept=ask',
+        'cut-mode=continue',
+        'stall-delay=5',
+        'auto-compact-window=300000',
+        LIMIT,
+        CAP_LIMIT,
+        'applies from the next craftory start',
+      ]);
+    });
+
+    it('Given an auto-compact window typed at init, When the project is registered, Then its record holds it', async () => {
+      // Arrange
+      const sut = invoke;
+
+      // Act
+      await sut(...INIT, '--policy', 'auto-compact-window=200000');
+
+      // Assert
+      expect(recordOf('toy')?.autoCompactWindow).toBe(200_000);
+    });
+
+    it('Given a terminal and a wider entry then an auto-compact window under 100000 tokens, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const before = readProjects(home);
+      const { input, output, questions } = terminal('y');
+      const entries = ['integrate=always', 'auto-compact-window=99999'];
+      const order = invocation('policy', ...entries);
+
+      // Act / Assert
+      await expect(sut({ ...order, input, output })).rejects.toThrow(
+        new Error(
+          'not a number of tokens of at least 100000: auto-compact-window=99999',
+        ),
+      );
+      expect(questions).toEqual([]);
+      expect(readProjects(home)).toEqual(before);
+      expect(readdirSync(home)).not.toContain('journal');
+    });
+
     it('Given a directory that is not registered, When its policy is changed, Then it throws and nothing is journaled', async () => {
       // Arrange
       const sut = invoke;
@@ -2929,7 +2993,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {31}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {24}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
       );
     },
   );
```

**4. GREEN** — run both files: 245 pass.

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index c3eb94f..6672ff4 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, or stall-delay=<minutes>; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/cli.ts b/src/cli.ts
index 74a9473..98cbffb 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -21,6 +21,12 @@ import {
   isAutoAcceptEntry,
   widenedAutoAccept,
 } from './auto-accept.ts';
+import {
+  autoCompactWindowEntriesOf,
+  autoCompactWindowFrom,
+  autoCompactWindowOf,
+  isAutoCompactWindowEntry,
+} from './auto-compact-window.ts';
 import { findFaults, ITEM_ID } from './backlog.ts';
 import {
   type Caps,
@@ -98,7 +104,8 @@ const USAGE = [
   '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
   '                               on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
-  '                               cut-mode-<item>=continue|compact|split|stall-delay=<minutes>]...',
+  '                               cut-mode-<item>=continue|compact|split|stall-delay=<minutes>|',
+  '                               auto-compact-window=<tokens>]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
@@ -108,7 +115,8 @@ const USAGE = [
   '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
   '                        on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
-  '                        cut-mode-<item>=continue|compact|split|stall-delay=<minutes>]...',
+  '                        cut-mode-<item>=continue|compact|split|stall-delay=<minutes>|',
+  '                        auto-compact-window=<tokens>]...',
   '       craftory backlog lint',
   '       craftory preflight',
   '       craftory status',
@@ -145,6 +153,7 @@ type Settings = Pick<
   | 'autoAccept'
   | 'cutModes'
   | 'stallDelay'
+  | 'autoCompactWindow'
 >;
 type SettledProject = Project & {
   readonly caps: Partial<Caps>;
@@ -161,7 +170,8 @@ const isApprovalEntry = (entry: string): boolean =>
   !isOnBlockedEntry(entry) &&
   !isAutoAcceptEntry(entry) &&
   !isCutModeEntry(entry) &&
-  !isStallDelayEntry(entry);
+  !isStallDelayEntry(entry) &&
+  !isAutoCompactWindowEntry(entry);
 
 const settingsFrom = (entries: readonly string[]): Settings => ({
   policy: approvalsFrom(entries.filter(isApprovalEntry)),
@@ -171,6 +181,7 @@ const settingsFrom = (entries: readonly string[]): Settings => ({
   ...autoAcceptFrom(entries.filter(isAutoAcceptEntry)),
   cutModes: cutModesFrom(entries.filter(isCutModeEntry)),
   ...stallDelayFrom(entries.filter(isStallDelayEntry)),
+  ...autoCompactWindowFrom(entries.filter(isAutoCompactWindowEntry)),
 });
 
 const projectFrom = (args: readonly string[], directory: string): Project => {
@@ -432,6 +443,7 @@ const writePolicy = (home: string, project: SettledProject): void => {
     autoAccept,
     cutModes,
     stallDelay,
+    ...autoCompactWindowOf(project),
     origin: 'cli',
   });
 };
@@ -445,6 +457,7 @@ const settledBy = (project: Project, given: Settings): SettledProject => ({
   autoAccept: given.autoAccept ?? autoAcceptOf(project),
   cutModes: { ...project.cutModes, ...given.cutModes },
   stallDelay: given.stallDelay ?? stallDelayOf(project),
+  ...autoCompactWindowOf(given),
 });
 
 const setPolicy = async (
@@ -471,6 +484,7 @@ const shownEntriesOf = (project: Project): readonly string[] => {
     autoAcceptEntryOf(project),
     ...cutModeEntriesOf(project),
     stallDelayEntryOf(project),
+    ...autoCompactWindowEntriesOf(project),
   ];
 };
 
```

**5. REFACTOR** — none.

### Gate

```
npm run typecheck && npx biome check src/cleanup.ts src/cli.ts src/approvals.ts test/cleanup.test.ts test/cli.test.ts test/approvals.test.ts && npx vitest run test/cleanup.test.ts test/cli.test.ts test/approvals.test.ts
```

### Commit

`feat: set the auto-compact window with policy and init`
