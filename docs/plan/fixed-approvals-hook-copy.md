# Plan — fixed-approvals-hook-copy

> Source: design doc `docs/design/fixed-approvals-hook-copy.md` · Rulings `R-210 to R-219`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Five parts, one after the other, in one working tree and one PR.

```
 Part 1  the reason of a halt holds its whole cause                                R6
 Part 2  launchCraft: copy 7 files to <home>/hooks/run-a1/, hash on its line       R1, R2, R5
 Part 3  launchCleanup: the same. Then the hook commands name the copy             R1, R5, R7
 Part 4  each poll hashes the copy: changed ─► halted ─► claude stop ─► settled    R2, R3, R4, R8
 Part 5  retry, accept, skip, park after such a halt                               R4, R6
```

What each commit leaves, so that no launch is without a working guard:

| After | The hooks of a session run from | The copy is |
|---|---|---|
| Part 1 | the checkout, as today | not there |
| Part 2 | the checkout, as today | made and hashed by an item launch; **not used and not checked yet** |
| Part 3 | the copy, for each session | made and hashed by both launches, used; **not checked yet** |
| Part 4 | the copy | checked at each poll, before each resume, and at each end |

Why five parts: the files of two neighbours together are over the ceiling of six. Parts share `src/start.ts` and a few tests for that reason alone.
It is one PR: no release holds a state in between.

The five parts were built in this order in a throwaway copy, and each red below was seen there. `npm test` then runs 1555, 1580, 1581, 1600 and 1624 tests.

Rules, for each part:

- Red test first, one cycle at a time: write its tests, see the stated failure, then write its GREEN. A `GUARD` passes already.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. Apply the test diff first.
- Vitest does not check types: the gate does. After a test diff, `tsc` may name an export that its GREEN adds.
- Functions under 20 lines, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment. A comment only says why.
- Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- A test writes its reasons by hand. It never computes them with src.
- A test has a home of its own in a temp directory. Never run craftory.ts, `claude` or `gh` by hand, and never touch the real home.
- Only files are read-only (0444). A directory stays writable, or `rmSync` of the temp directory fails.
- CI's Node 24.2.0 prints a warning on stderr for a .ts entry: never expect an empty stderr.
- Never touch src/processes.ts, src/guard.ts, src/ai-trace.ts, src/shell-text.ts, src/recorder.ts, record-event.ts or guard-call.ts.
- Mutation testing comes later: **never run it yourself**.
- No backlog, ruling, probe or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb, and a shell call of its own: a hook refuses the others.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md or the docs.

`npm test` takes more than three minutes: run it in the background.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**: `hookCopyPath`, `copyHooks`,
`hookHash`, `isHookCopyChanged`, `RECORDER_ENTRY`, `GUARD_ENTRY` (src/hook-copy.ts) and `isDoneAndHalted` (src/scope.ts).

## Part 1 — The reason of a halt holds its cause

### Context

- `src/start.ts`. `endOf(start, run): End` reads the status of an ended run and gives its outcome. An unknown verb gives `halted`, any other
  status with no pull request gives `blocked`. Its last two lines go to a new function `undelivered(run, status, content)`.
- `src/project-state.ts`. `haltedState(events, path)` adds "ended with an unknown status" to each halt. It must add only the item.
- `test/start.test.ts`, the table of "Given a run that ends with $given": two rows with the outcome halted.
- `test/loop.test.ts`: the reason told again by the next start, and two `toThrow` texts.
- `test/project-state.test.ts`: the fixture `halted` and the constant `HALTED`. Any reason will do there: it is passed on as it is.

Texts, byte for byte. The journal holds the reason; `start` throws `T-001 is halted: ` and the reason; the state adds `T-001: `.

```
journal  ended with an unknown status: DONE
throw    T-001 is halted: ended with an unknown status: DONE
state    toy is halted: T-001: ended with an unknown status: DONE
```

A line written before holds `DONE` alone, and is told as `T-001: DONE`. Nothing converts it.

### TDD steps

**Cycle 1.** RED, 8 tests:

- test/start.test.ts, the two halted rows: the error is `T-001 is halted: DONE`, with no cause.
- test/project-state.test.ts, four rows that expect `HALTED`: the reason is `T-001 ended with an unknown status: its cause`.
- test/loop.test.ts, two rows of "a run that ended with an unknown verb": the state told is `T-001 ended with…`, with no colon.

````diff
diff --git a/test/start.test.ts b/test/start.test.ts
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -505,7 +505,7 @@ describe('start', () => {
       content: 'DONE\n',
       status: { kind: 'unknown', line: 'DONE' },
       outcome: 'halted',
-      reason: 'DONE',
+      reason: 'ended with an unknown status: DONE',
     },
     {
       given: 'the bare verb of a cleanup',
@@ -519,7 +519,7 @@ describe('start', () => {
       content: '\u001b[31mDONE\u009b0m\n',
       status: { kind: 'unknown', line: '\u001b[31mDONE\u009b0m' },
       outcome: 'halted',
-      reason: '[31mDONE 0m',
+      reason: 'ended with an unknown status: [31mDONE 0m',
     },
     {
       given: 'a malformed status of two lines',
diff --git a/test/project-state.test.ts b/test/project-state.test.ts
--- a/test/project-state.test.ts
+++ b/test/project-state.test.ts
@@ -48,7 +48,7 @@ const skip = (item: string) =>
 const blocked = (item: string) =>
   at({ kind: 'blocked', path: TOY, item, reason: 'tests are red' });
 const halted = (item: string, path = TOY) =>
-  at({ kind: 'halted', path, item, reason: 'DONE' });
+  at({ kind: 'halted', path, item, reason: 'its cause' });
 const awaitingMerge = (item: string) =>
   at({ kind: 'awaiting-merge', path: TOY, item, url: URL });
 const pause = (path = TOY) => at({ kind: 'pause', path, origin: 'cli' });
@@ -57,7 +57,7 @@ const resume = (path = TOY) => at({ kind: 'start', path, origin: 'cli' });
 const ITEM_ORDER = 'craftory retry, accept, skip or park <item>';
 const HALTED: ProjectState = {
   state: 'halted',
-  reason: 'T-001 ended with an unknown status: DONE',
+  reason: 'T-001: its cause',
   endedBy: ITEM_ORDER,
 };
 const PAUSED: ProjectState = {
diff --git a/test/loop.test.ts b/test/loop.test.ts
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -588,7 +588,7 @@ describe('the loop', () => {
     async ({ item }) => {
       // Arrange
       const sut = start;
-      const refusal = expect(sut(run)).rejects.toThrow('T-001 is halted: DONE');
+      const refusal = expect(sut(run)).rejects.toThrow('T-001 is halted');
       await endSession(1, 'DONE\n');
       await refusal;
       vi.mocked(console.log).mockClear();
@@ -597,7 +597,7 @@ describe('the loop', () => {
       await sut({ ...run, item });
 
       // Assert
-      const reason = 'T-001 ended with an unknown status: DONE';
+      const reason = 'T-001: ended with an unknown status: DONE';
       expect(prompts()).toEqual([promptOf('T-001')]);
       expect(callsOf('stop')).toHaveLength(1);
       expect(console.log).toHaveBeenCalledExactlyOnceWith(
@@ -629,7 +629,7 @@ describe('the loop', () => {
     {
       state: 'halted then accepted',
       status: 'DONE\n',
-      ended: 'T-001 is halted: DONE',
+      ended: 'T-001 is halted',
       item: undefined,
       accepted: ['T-001'],
     },
````

GREEN:

````diff
diff --git a/src/project-state.ts b/src/project-state.ts
--- a/src/project-state.ts
+++ b/src/project-state.ts
@@ -35,7 +35,7 @@ const haltedState = (
   if (halted === undefined) return undefined;
   return {
     state: 'halted',
-    reason: `${halted.item} ended with an unknown status: ${halted.reason}`,
+    reason: `${halted.item}: ${halted.reason}`,
     endedBy: ITEM_ORDER,
   };
 };
diff --git a/src/start.ts b/src/start.ts
--- a/src/start.ts
+++ b/src/start.ts
@@ -101,6 +101,18 @@ const deliveryOutcome = (
   return { kind, path, item, reason };
 };
 
+const undelivered = (
+  { path, item }: Run,
+  status: Status,
+  content: string,
+): Transition => {
+  const said = printable(content);
+  if (status.kind !== 'unknown')
+    return { kind: 'blocked', path, item, reason: said };
+  const reason = `ended with an unknown status: ${said}`;
+  return { kind: 'halted', path, item, reason };
+};
+
 const endOf = ({ gh, home }: Start, run: Run): End => {
   const { name, path, item, stateDir, cleans } = run;
   if (!holdsStatus(stateDir))
@@ -112,8 +124,7 @@ const endOf = ({ gh, home }: Start, run: Run): End => {
   const url = deliveryOf(status);
   if (url !== undefined)
     return { status, outcome: deliveryOutcome(gh, { path, item, url }) };
-  const kind = status.kind === 'unknown' ? 'halted' : 'blocked';
-  return { status, outcome: { kind, path, item, reason: printable(content) } };
+  return { status, outcome: undelivered(run, status, content) };
 };
 
 const hasOutcome = ({ item, since }: Run): boolean =>
````

REFACTOR: none is left.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/start.test.ts test/loop.test.ts test/project-state.test.ts`, then `npm test`.

### Commit

`feat: say the whole cause in the reason of a halt`

## Part 2 — An item launch copies the hooks and journals their hash

### Context

- `src/hook-copy.ts`, new. The copy, its hash and the check.
- `src/journal.ts`. `hooks?: string` on the `launch` and the `cleanup` of `Transition`. The cleanup writes it in Part 3.
- `src/craft.ts`. `launchCraft(launch)` copies just before its line. `launchEvent` takes `home` from the launch and adds the hash.
- `test/hook-copy.test.ts`, new.
- `test/craft.test.ts`. The table "Given a project with $name" compares whole lines: it gets the new key. One new test.

```
<home>/hooks/<basename of the state directory>/
  package.json  record-event.ts  guard-call.ts  src/recorder.ts  src/guard.ts  src/ai-trace.ts  src/shell-text.ts
```

After this part the copy is made and hashed, but **no hook runs from it and nothing checks it**: the settings still name the checkout.
`isHookCopyChanged` has no caller in src until Part 4.

Traps:

- The hash reads the files that are there, never the list of craftory: an older copy may hold another set.
- A link is a change, even to the same content. Node imports from the real path of a link: a guard-call.ts that is a link runs the guard that lies
  beside its target. So a link is in the hash by its name with `null`, and is never followed or read. The filter drops directories only:
  `isFile()` there would leave an added link out of the hash.
- The key `hooks` is left out of old lines, and `exactOptionalPropertyTypes` is on: do not pass `hooks: undefined`.
- `refuseStale` stays first in `launchCraft`: a refused launch makes no copy. A test already checks that the home holds nothing more.

### TDD steps

**Cycle 1 — the copy, its hash, the check.** RED: the whole file fails, since src/hook-copy.ts does not exist. Write it one `it` at a time, in the order of the file:
the files and their mode, then `hookHash`, then `isHookCopyChanged`. `test/hook-copy.test.ts`:

````ts
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  copyHooks,
  hookCopyPath,
  hookHash,
  isHookCopyChanged,
} from '../src/hook-copy.ts';

const CHECKOUT = join(import.meta.dirname, '..');
const FILES = [
  'guard-call.ts',
  'package.json',
  'record-event.ts',
  'src/ai-trace.ts',
  'src/guard.ts',
  'src/recorder.ts',
  'src/shell-text.ts',
];
const GUARD = 'src/guard.ts';
const PERMISSIONS = 0o777;
const READ_ONLY = 0o444;
const WRITABLE = 0o644;
const UNREADABLE = 0o000;

describe('the hook copy', () => {
  let root: string;
  let home: string;
  let stateDir: string;
  let copy: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'craftory-test-'));
    home = join(root, 'home');
    stateDir = join(root, 'home-runs', 'run-a1');
    copy = join(home, 'hooks', 'run-a1');
    mkdirSync(home);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const filesOf = (directory: string): readonly string[] =>
    readdirSync(directory, { recursive: true, encoding: 'utf8' })
      .filter((file) => statSync(join(directory, file)).isFile())
      .sort();

  const edit = (file: string): void => {
    chmodSync(join(copy, file), WRITABLE);
    appendFileSync(join(copy, file), ' ');
  };

  const replaceByLink = (name: string): void => {
    const moved = join(root, 'moved');
    renameSync(join(copy, name), moved);
    symlinkSync(moved, join(copy, name));
  };

  const CHANGES = [
    { change: 'a byte is added to a file', make: () => edit(GUARD) },
    {
      change: 'a file is renamed',
      make: () => renameSync(join(copy, GUARD), join(copy, 'src/other.ts')),
    },
    {
      change: 'a file is added',
      make: () => writeFileSync(join(copy, 'src', 'package.json'), '{}'),
    },
    {
      change: 'a file is removed',
      make: () => rmSync(join(copy, GUARD)),
    },
    {
      change: 'a link to a file is added',
      make: () => symlinkSync(join(copy, GUARD), join(copy, 'src/linked.ts')),
    },
    {
      change: 'a link to a directory is added',
      make: () => symlinkSync(root, join(copy, 'src', 'linked')),
    },
    {
      change: 'an entry is replaced by a link to the same content',
      make: () => replaceByLink('guard-call.ts'),
    },
    {
      change: 'src is replaced by a link to the same files',
      make: () => replaceByLink('src'),
    },
  ];

  it('Given a home and a state directory, When the hooks are copied, Then the copy is in the home under the name of the state directory and holds each file of the hooks, read-only', () => {
    // Arrange
    const sut = copyHooks;

    // Act
    sut(home, stateDir);

    // Assert
    expect(hookCopyPath(home, stateDir)).toBe(copy);
    expect(filesOf(copy)).toEqual(FILES);
    for (const file of FILES) {
      expect(readFileSync(join(copy, file))).toEqual(
        readFileSync(join(CHECKOUT, file)),
      );
      expect(statSync(join(copy, file)).mode & PERMISSIONS).toBe(READ_ONLY);
    }
  });

  it('Given two copies of the same files, When they are hashed, Then the hash is the same', () => {
    // Arrange
    const sut = hookHash;
    const other = join(root, 'home-runs', 'run-b2');
    copyHooks(home, stateDir);
    copyHooks(home, other);

    // Act
    const hashes = [sut(home, stateDir), sut(home, other)];

    // Assert
    expect(hashes[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(hashes[1]).toBe(hashes[0]);
  });

  it.each(CHANGES)(
    'Given a copy, When $change, Then its hash is another one',
    ({ make }) => {
      // Arrange
      const sut = hookHash;
      copyHooks(home, stateDir);
      const before = sut(home, stateDir);

      // Act
      make();

      // Assert
      expect(sut(home, stateDir)).not.toBe(before);
    },
  );

  it.each([
    ...CHANGES,
    {
      change: 'the whole copy is removed',
      make: () => rmSync(copy, { recursive: true }),
    },
    {
      change: 'a file can no longer be read',
      make: () => chmodSync(join(copy, GUARD), UNREADABLE),
    },
  ])(
    'Given the hash of a launch, When $change, Then the copy is changed',
    ({ make }) => {
      // Arrange
      const sut = isHookCopyChanged;
      copyHooks(home, stateDir);
      const hooks = hookHash(home, stateDir);

      // Act
      make();

      // Assert
      expect(sut(home, { stateDir, hooks })).toBe(true);
    },
  );

  it.each([
    { change: 'nothing changes', make: () => undefined },
    {
      change: 'only the mode of a file changes',
      make: () => chmodSync(join(copy, GUARD), WRITABLE),
    },
  ])(
    'Given the hash of a launch, When $change, Then the copy is not changed',
    ({ make }) => {
      // Arrange
      const sut = isHookCopyChanged;
      copyHooks(home, stateDir);
      const hooks = hookHash(home, stateDir);

      // Act
      make();

      // Assert
      expect(sut(home, { stateDir, hooks })).toBe(false);
    },
  );

  it('Given a copy that an older craftory made with one more file, When it is checked, Then it is not changed', () => {
    // Arrange
    const sut = isHookCopyChanged;
    copyHooks(home, stateDir);
    writeFileSync(join(copy, 'src', 'older.ts'), '');
    const hooks = hookHash(home, stateDir);

    // Act
    const isChanged = sut(home, { stateDir, hooks });

    // Assert
    expect(isChanged).toBe(false);
  });

  it('Given a run launched with no hash and no copy, When it is checked, Then it is not changed', () => {
    // Arrange
    const sut = isHookCopyChanged;

    // Act
    const isChanged = sut(home, { stateDir });

    // Assert
    expect(isChanged).toBe(false);
  });
});
````

GREEN, `src/hook-copy.ts`:

````ts
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  type Dirent,
  mkdirSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

type HookedRun = { readonly stateDir: string; readonly hooks?: string };

export const RECORDER_ENTRY = 'record-event.ts';
export const GUARD_ENTRY = 'guard-call.ts';
// The two entries, each file they import, and the manifest that makes them ES modules.
const HOOK_FILES = [
  'package.json',
  RECORDER_ENTRY,
  GUARD_ENTRY,
  'src/recorder.ts',
  'src/guard.ts',
  'src/ai-trace.ts',
  'src/shell-text.ts',
];
const CHECKOUT = join(import.meta.dirname, '..');
const COPIES = 'hooks';
const READ_ONLY = 0o444;
const DIGEST = 'sha256';
const LINE_END = '\n';

export const hookCopyPath = (home: string, stateDir: string): string =>
  join(home, COPIES, basename(stateDir));

export const copyHooks = (home: string, stateDir: string): void => {
  for (const file of HOOK_FILES) {
    const copied = join(hookCopyPath(home, stateDir), file);
    mkdirSync(dirname(copied), { recursive: true });
    copyFileSync(join(CHECKOUT, file), copied);
    chmodSync(copied, READ_ONLY);
  }
};

// Node runs a linked file from its real path, with what it imports there: a link has no content of its own.
const heldAs = (
  copy: string,
  entry: Dirent,
): readonly [string, string | null] => {
  const path = join(entry.parentPath, entry.name);
  return [
    relative(copy, path),
    entry.isFile() ? readFileSync(path, 'latin1') : null,
  ];
};

// The files that are there, not the ones craftory copies today: an older copy may hold others.
export const hookHash = (home: string, stateDir: string): string => {
  const copy = hookCopyPath(home, stateDir);
  const files = readdirSync(copy, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => JSON.stringify(heldAs(copy, entry)))
    .sort();
  return createHash(DIGEST).update(files.join(LINE_END)).digest('hex');
};

const holdsHash = (home: string, stateDir: string, hash: string): boolean => {
  try {
    return hookHash(home, stateDir) === hash;
  } catch {
    // A copy that is gone or cannot be read is not the one of the launch.
    return false;
  }
};

// A run launched before the hooks were copied has no hash: nothing tells a change.
export const isHookCopyChanged = (
  home: string,
  { stateDir, hooks }: HookedRun,
): boolean => hooks !== undefined && !holdsHash(home, stateDir, hooks);
````

**Cycle 2 — the launch line.** RED, 4 tests of test/craft.test.ts: the three rows of "Given a project with $name… the prompt holds" lack the key `hooks`.
In "Given an item, When craft is launched", `ls` finds no copy, so `seen` is empty.

````diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -17,6 +17,7 @@ import {
   launchCraft,
   recordRunId,
 } from '../src/craft.ts';
+import { isHookCopyChanged } from '../src/hook-copy.ts';
 import { readJournal } from '../src/journal.ts';
 import { recordEvent } from '../src/recorder.ts';
 import { sessionSettings } from '../src/session-settings.ts';
@@ -197,6 +198,7 @@ describe('craft', () => {
               entries.map((entry) => entry.split('=')),
             ),
             stateDir: launch.stateDir,
+            hooks: expect.stringMatching(/^[0-9a-f]{64}$/),
             at: INSTANT,
           },
           {
@@ -230,6 +232,31 @@ describe('craft', () => {
       },
     );
 
+    it('Given an item, When craft is launched, Then the copy of its hooks is there before claude is called, and the launch line holds its hash', () => {
+      // Arrange
+      const sut = launchCraft;
+      const seen = join(root, 'seen');
+      const stub = readFileSync(launch.claude, 'utf8');
+      writeFileSync(
+        launch.claude,
+        stub.replace(
+          'exec',
+          () => `ls '${join(home, 'hooks', 'run-a1')}' > '${seen}'\nexec`,
+        ),
+      );
+
+      // Act
+      sut(launch);
+
+      // Assert
+      const line = readJournal(join(home, 'journal')).find(
+        (event) => event.kind === 'launch',
+      );
+      if (line === undefined) throw new Error('no launch in the journal');
+      expect(readFileSync(seen, 'utf8')).toContain('guard-call.ts');
+      expect(isHookCopyChanged(home, line)).toBe(false);
+    });
+
     it('Given an untrusted checkout, When craft is launched, Then it throws and the journal holds the launch only', () => {
       // Arrange
       const sut = launchCraft;
````

GREEN:

````diff
diff --git a/src/journal.ts b/src/journal.ts
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -18,6 +18,8 @@ export type Transition =
       readonly flags: readonly string[];
       readonly approvals: Readonly<Record<string, string>>;
       readonly stateDir: string;
+      // The hash of the hook copy of the session. The lines written before there was one have none.
+      readonly hooks?: string;
     }
   | {
       readonly kind: 'session';
@@ -75,6 +77,7 @@ export type Transition =
       readonly prompt: string;
       readonly stateDir: string;
       readonly cleans: string;
+      readonly hooks?: string;
     }
   | { readonly kind: 'run'; readonly runId: string }
   | {
diff --git a/src/craft.ts b/src/craft.ts
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -2,6 +2,7 @@ import { readFileSync, statSync } from 'node:fs';
 import { approvalsOf, entriesOf } from './approvals.ts';
 import type { Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
+import { copyHooks, hookHash } from './hook-copy.ts';
 import { appendEvent, type Transition } from './journal.ts';
 import { readEvents } from './recorder.ts';
 import type { Project } from './registry.ts';
@@ -41,7 +42,7 @@ const refuseStale = (stateDir: string): void => {
 };
 
 const launchEvent = (
-  { project, item, stateDir }: CraftLaunch,
+  { home, project, item, stateDir }: CraftLaunch,
   name: string,
   prompt: string,
 ): Transition => ({
@@ -53,6 +54,7 @@ const launchEvent = (
   flags: flagsOf(project),
   approvals: approvalsOf(project.policy),
   stateDir,
+  hooks: hookHash(home, stateDir),
 });
 
 export const launchCraft = (launch: CraftLaunch): void => {
@@ -60,6 +62,7 @@ export const launchCraft = (launch: CraftLaunch): void => {
   refuseStale(stateDir);
   const prompt = [RUN_COMMAND, ...flagsOf(project), item].join(WORD_SEPARATOR);
   const name = nextName(home, project, item);
+  copyHooks(home, stateDir);
   appendEvent(journalPath(home), launchEvent(launch, name, prompt));
   launchSession({
     claude,
````

REFACTOR: none is left.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/hook-copy.test.ts test/craft.test.ts`, then `npm test`.

### Commit

`feat: copy the hooks at each launch and journal their hash`

## Part 3 — Each session runs its hooks from its copy

### Context

- `src/cleanup.ts`. `launchCleanup(launch, leftovers)` copies just before its line, and puts the hash on it.
- `src/session-settings.ts`. `sessionSettings(home, stateDir, approvals)` keeps its signature. Its two checkout paths go: the entries come from
  `hookCopyPath(home, stateDir)`, `RECORDER_ENTRY` and `GUARD_ENTRY` of src/hook-copy.ts. `guardGroup(entry, args)` changes its parameters.
- `test/cleanup.test.ts`. One test compares the whole cleanup line.
- `test/session-settings.test.ts`. Its tests run the hook commands for real, so their Arrange makes the copy first.
- `test/start.test.ts`. The test on a token in the environment.

**Order matters: the cleanup copies first (cycle 1), the settings change after (cycle 2).** The other way round, a cleanup would have no guard file.
After this part the copy is used by each session, but **nothing checks it yet**: Part 4 does.

From Part 2: `copyHooks(home, stateDir): void`, `hookHash(home, stateDir): string`.

A hook entry finds its imports beside itself, so a file missing from the copy makes the hook exit 1. The tests that run both hooks from the copy
prove the list of files. The stub of `claude` runs the Stop hook of a session too (`endTurn` of test/session.ts), so test/start.test.ts,
test/loop.test.ts, test/retry.test.ts and others fail on a launch that makes no copy.

### TDD steps

**Cycle 1 — the cleanup.** RED: "Given a run to clean, When its system session is launched" of test/cleanup.test.ts: the line lacks the key `hooks`.

````diff
diff --git a/test/cleanup.test.ts b/test/cleanup.test.ts
--- a/test/cleanup.test.ts
+++ b/test/cleanup.test.ts
@@ -127,6 +127,7 @@ describe('the cleanup after a merge by the owner', () => {
       prompt: PROMPT,
       stateDir: expect.any(String),
       cleans: launch?.stateDir,
+      hooks: expect.stringMatching(/^[0-9a-f]{64}$/),
       at: expect.any(String),
     });
     expect(cleanup?.stateDir).not.toBe(launch?.stateDir);
````

GREEN:

````diff
diff --git a/src/cleanup.ts b/src/cleanup.ts
--- a/src/cleanup.ts
+++ b/src/cleanup.ts
@@ -3,6 +3,7 @@ import { entriesOf } from './approvals.ts';
 import { findRunId } from './craft.ts';
 import { lastItemRun, lastRunOf, linesOf, type Run } from './hand-off.ts';
 import { journalPath } from './home.ts';
+import { copyHooks, hookHash } from './hook-copy.ts';
 import { appendEvent, type JournalEvent, type Transition } from './journal.ts';
 import { printable } from './printable.ts';
 import type { Project } from './registry.ts';
@@ -178,6 +179,7 @@ export const launchCleanup = (
   const { path } = project;
   const prompt = promptFor(leftovers);
   const name = nextName(home, project, [PURPOSE, item].join(NAME_SEPARATOR));
+  copyHooks(home, stateDir);
   appendEvent(journalPath(home), {
     kind: 'cleanup',
     path,
@@ -186,6 +188,7 @@ export const launchCleanup = (
     prompt,
     stateDir,
     cleans,
+    hooks: hookHash(home, stateDir),
   });
   const approvals = approvalsFor(leftovers.cause, project);
   const settings = sessionSettings(home, stateDir, approvals);
````

**Cycle 2 — the commands name the copy.** RED, 3 tests of `describe('sessionSettings')`: "Given a home and a state directory… they register the recorder" and the two rows of
"Given $name… both commands hold each word in single quotes". The commands name record-event.ts and guard-call.ts of the checkout.

GUARD: the tests that run the commands. They pass before, from the checkout. They still pass after, only because `copiedSettings` made the copy:
without it, 7 of them fail with a module that is not found.

````diff
diff --git a/test/session-settings.test.ts b/test/session-settings.test.ts
--- a/test/session-settings.test.ts
+++ b/test/session-settings.test.ts
@@ -9,6 +9,7 @@ import {
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { copyHooks } from '../src/hook-copy.ts';
 import { readEvents } from '../src/recorder.ts';
 import {
   type SessionSettings,
@@ -31,11 +32,10 @@ const EVENTS: readonly string[] = [
   'SubagentStop',
   'SessionEnd',
 ];
-const GUARD_ENTRY = join(import.meta.dirname, '..', 'guard-call.ts');
 const APPROVALS = ['push=always', 'propose=never'];
 const PUSH_REFUSED = ['push=never'];
 const HOME = '/h';
-const STATE_DIR = '/h/run-a1';
+const STATE_DIR = '/h-runs/run-a1';
 const STATE_DIR_NAME = 'run-a1';
 const DECOY_DIR = 'my';
 const SESSION_START_LINE = 4;
@@ -79,6 +79,16 @@ const contestedPushes = (): readonly unknown[] =>
       ),
   );
 
+// The hooks run from the copy alone: a file that is not in it fails them.
+const copiedSettings = (
+  home: string,
+  stateDir: string,
+  approvals: readonly string[],
+): SessionSettings => {
+  copyHooks(home, stateDir);
+  return sessionSettings(home, stateDir, approvals);
+};
+
 const runCommand = (
   command: string,
   input: string,
@@ -105,7 +115,7 @@ describe('sessionSettings', () => {
       hooks: [
         {
           type: 'command',
-          command: `'${process.execPath}' '${ENTRY}' '/h'`,
+          command: `'${process.execPath}' '/h/hooks/run-a1/record-event.ts' '/h'`,
           timeout: 10,
         },
       ],
@@ -115,7 +125,7 @@ describe('sessionSettings', () => {
       hooks: [
         {
           type: 'command',
-          command: `'${process.execPath}' '${GUARD_ENTRY}' '/h' 'push=always' 'propose=never'`,
+          command: `'${process.execPath}' '/h/hooks/run-a1/guard-call.ts' '/h' 'push=always' 'propose=never'`,
           timeout: 10,
           onFailure: 'block',
         },
@@ -136,15 +146,17 @@ describe('sessionSettings', () => {
       name: 'a home with shell metacharacters',
       home: '/a;$b`c`',
       word: "'/a;$b`c`'",
+      copied: '/a;$b`c`/hooks/run-a1',
     },
     {
       name: 'a home with a single quote',
       home: "/it's h",
       word: "'/it'\\''s h'",
+      copied: "/it'\\''s h/hooks/run-a1",
     },
   ])(
     'Given $name, When the settings are built, Then both commands hold each word in single quotes',
-    ({ home, word }) => {
+    ({ home, word, copied }) => {
       // Arrange
       const sut = sessionSettings;
 
@@ -153,10 +165,10 @@ describe('sessionSettings', () => {
 
       // Assert
       expect(result.hooks.Stop?.[0]?.hooks[0]?.command).toBe(
-        `'${process.execPath}' '${ENTRY}' ${word}`,
+        `'${process.execPath}' '${copied}/record-event.ts' ${word}`,
       );
       expect(guardCommand(result)).toBe(
-        `'${process.execPath}' '${GUARD_ENTRY}' ${word} 'push=always' 'propose=never'`,
+        `'${process.execPath}' '${copied}/guard-call.ts' ${word} 'push=always' 'propose=never'`,
       );
     },
   );
@@ -214,7 +226,7 @@ describe('the recorder command', () => {
     'Given the $name payload on stdin, When the recorder command runs, Then it exits 0, prints nothing and the payload is recorded',
     ({ line }) => {
       // Arrange
-      const settings = sessionSettings(
+      const settings = copiedSettings(
         root,
         join(root, STATE_DIR_NAME),
         APPROVALS,
@@ -247,7 +259,7 @@ describe('the recorder command', () => {
       const decoy = join(root, DECOY_DIR);
       mkdirSync(home);
       mkdirSync(decoy);
-      const settings = sessionSettings(
+      const settings = copiedSettings(
         home,
         join(home, STATE_DIR_NAME),
         APPROVALS,
@@ -309,7 +321,7 @@ describe('the guard command', () => {
   });
 
   const settingsWith = (home: string, approvals: readonly string[]) =>
-    sessionSettings(home, join(root, STATE_DIR_NAME), approvals);
+    copiedSettings(home, join(root, STATE_DIR_NAME), approvals);
 
   it('Given each recorded push that a hook of the repository allowed, When the guard command runs without the approval, Then it answers the deny that won over that allow', () => {
     // Arrange
````

GREEN:

````diff
diff --git a/src/session-settings.ts b/src/session-settings.ts
--- a/src/session-settings.ts
+++ b/src/session-settings.ts
@@ -1,8 +1,7 @@
 import { join } from 'node:path';
+import { GUARD_ENTRY, hookCopyPath, RECORDER_ENTRY } from './hook-copy.ts';
 
 const STATE_DIR_VARIABLE = 'CRAFT_DRIVER_STATE';
-const RECORDER_ENTRY = join(import.meta.dirname, '..', 'record-event.ts');
-const GUARD_ENTRY = join(import.meta.dirname, '..', 'guard-call.ts');
 const GUARDED_TOOLS = 'Bash|Write|Edit|NotebookEdit';
 const HOOK_TIMEOUT_SECONDS = 10;
 const RECORDED_EVENTS: readonly string[] = [
@@ -54,9 +53,9 @@ const hookOf = (entry: string, args: readonly string[]): CommandHook => ({
 });
 
 // Without `onFailure`, Claude Code lets the call go on when the guard crashes or times out.
-const guardGroup = (home: string, approvals: readonly string[]): HookGroup => ({
+const guardGroup = (entry: string, args: readonly string[]): HookGroup => ({
   matcher: GUARDED_TOOLS,
-  hooks: [{ ...hookOf(GUARD_ENTRY, [home, ...approvals]), onFailure: 'block' }],
+  hooks: [{ ...hookOf(entry, args), onFailure: 'block' }],
 });
 
 export const sessionSettings = (
@@ -64,7 +63,11 @@ export const sessionSettings = (
   stateDir: string,
   approvals: readonly string[],
 ): SessionSettings => {
-  const recorder: HookGroup = { hooks: [hookOf(RECORDER_ENTRY, [home])] };
+  const copy = hookCopyPath(home, stateDir);
+  const recorder: HookGroup = {
+    hooks: [hookOf(join(copy, RECORDER_ENTRY), [home])],
+  };
+  const guard = guardGroup(join(copy, GUARD_ENTRY), [home, ...approvals]);
   const recorded = Object.fromEntries(
     RECORDED_EVENTS.map((event) => [event, [recorder]]),
   );
@@ -72,6 +75,6 @@ export const sessionSettings = (
     env: { [STATE_DIR_VARIABLE]: stateDir },
     // A settings file of the owner or of the repository can turn every hook off: this ranks above it.
     disableAllHooks: false,
-    hooks: { ...recorded, PreToolUse: [recorder, guardGroup(home, approvals)] },
+    hooks: { ...recorded, PreToolUse: [recorder, guard] },
   };
 };
````

**Cycle 3 — no credential is kept.** GUARD: "Given a token in the environment". It passes at once: craftory writes no variable of its environment, and the
settings hold the state directory alone. It fails the day one of them is written. Its first two assertions prove that the token was there and that files were read.

````diff
diff --git a/test/start.test.ts b/test/start.test.ts
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -33,6 +33,7 @@ import { createAuthor, git, publish, remoteIn } from './git.ts';
 import { endProcess, startProcess } from './process.ts';
 import { endTurn, writeStatus } from './session.ts';
 
+const TOKEN = 'a-token-of-the-owner';
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
 const SHORT_ID = '92888960';
 const URL = 'https://example.test/toy/pull/1';
@@ -117,6 +118,7 @@ describe('start', () => {
   });
 
   afterEach(() => {
+    vi.unstubAllEnvs();
     vi.useRealTimers();
     vi.restoreAllMocks();
     rmSync(root, { recursive: true, force: true });
@@ -168,6 +170,32 @@ describe('start', () => {
     ]);
   });
 
+  it('Given a token in the environment, When an item is built to its end, Then no file that craftory keeps and no argument of claude holds it', async () => {
+    // Arrange
+    const sut = start;
+    vi.stubEnv('GH_TOKEN', TOKEN);
+    stubClaude(root, 'finished', FULL_ID);
+
+    // Act
+    const ended = sut(run);
+    await nextPoll();
+    await ended;
+
+    // Assert
+    const kept = [home, join(root, 'home-runs')].flatMap((directory) =>
+      readdirSync(directory, { recursive: true, withFileTypes: true })
+        .filter((entry) => entry.isFile())
+        .map(({ name, parentPath }) => join(parentPath, name)),
+    );
+    const holders = kept.filter((file) =>
+      readFileSync(file, 'utf8').includes(TOKEN),
+    );
+    expect(kept).toContain(join(home, 'events'));
+    expect(calls(root)[0]?.env).toContain('GH_TOKEN');
+    expect(holders).toEqual([]);
+    expect(JSON.stringify(calls(root))).not.toContain(TOKEN);
+  });
+
   it.each(['toy', 'other'])(
     'Given an item of toy that is building, When a second start is asked on the same path under the name %s, Then the first one throws, the second one waits and nothing starts',
     async (name) => {
````

REFACTOR: none is left.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/session-settings.test.ts test/cleanup.test.ts test/start.test.ts test/craft.test.ts`, then `npm test`:
each test that ends a session runs a hook from the copy.

### Commit

`feat: run the hooks of each session from its own copy`

## Part 4 — A changed copy halts the project

### Context

- `src/start.ts`. Three places check the copy with `isHookCopyChanged(home, run)` of src/hook-copy.ts:
  - `silentRun(run, stateDir)` answers nothing on a change. It is called at each poll, by `resumeRun` before each resume, and by `adopt`.
  - `endOf` halts first, before it reads the status. What it did until now goes to `reportedEnd`.
  - `journalEnd` then has no status to write, and no cleanup to tell. `stopCauseOf(run)` gives `settleRun` its cause.
- `src/hand-off.ts`. `hooks` in the `Pick` of `HandOff`. `openRun` counts `halted` as closed.
- `src/journal.ts`. `'halt'` in `StopCause`.
- `src/cli.ts`. `runInit` and `runPolicy` print the limit.
- `test/changed-hook-copy.test.ts`, new, on `openScene` of test/scene.ts.
- `test/cli.test.ts`. Four tests compare all that is printed.

The order of the lines: `halted`, then `claude stop` and `stop` with the cause `halt`, then `settled`, then `state`.
The reason: `the hook copy of toy-T-001-1 changed`.

Why the limit comes here: it speaks of "two looks", and this part makes the looks.

```
limit: a session runs as your user. It can change the hooks of craftory between two looks, or write in its home. Only a sandbox of the system prevents it.
```

`init` prints it before the lines to commit. `policy` prints it after the approvals, before the line on the next start.

Helpers of test/scene.ts: `openScene(mode, state?)`; `nextPolls(n)` moves the clock by n seconds; `toEnd(started)` gives the message of the error, else `ended`,
else `still waiting` after 150 polls; `cutAt(cut)` kills craftory at a line counted from the call. Modes of the stub: `working`, the first item never ends;
`lost`, not merged, then a cleanup that writes nothing; `blocked`, the first item ends blocked.

Traps:

- A start that built the item itself throws `T-001 is halted: …` after the halt, also when the halt comes from the cleanup after its merge. A start that
  adopted the run, or that cleans for a discard, tells the state and ends.
- An `async` helper that returns the promise of `start` waits for its end. The helpers return `{ end }` for that reason.
- A run that already has its `status` line keeps the cause `status`.
- A line with no `hooks` is not checked.

### TDD steps

**Cycle 1 — the halt.** RED, 17 of the 19 tests below. The reasons:

- "Given an item that builds" (4): nothing looks at the copy. No line is added, and start is `still waiting`.
- "When a status comes in the same second": start ends with `ended`, the status is used.
- "Given a cleanup that works" (2) and "while craftory was dead and the session works": `still waiting`.
- "and the session ended with a status": the lines are `start`, `status`, `done`…
- "Given craftory killed $when the line" (6): `still waiting`, since no line is written to be killed at.
- "When the copy is put back": `still waiting`. **It stays red until cycle 2.**
- "Given a retry of a blocked item": one resume is seen.

GUARD, 2 tests: "Given $given, When start polls". Nothing halts yet. They keep an old line and a mode out of the check.

`test/changed-hook-copy.test.ts`:

````ts
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Journal from '../src/journal.ts';
import { orderRetry } from '../src/retry.ts';
import { start } from '../src/start.ts';
import { calls } from './claude.ts';
import {
  type Cut,
  cutAt,
  nextPolls,
  openScene,
  PULL_REQUEST,
  type Scene,
  toEnd,
} from './scene.ts';
import { endTurn, writeStatus } from './session.ts';

vi.mock('../src/journal.ts', async (original) => {
  const { withCuts } = await import('./scene.ts');
  return withCuts(await original<typeof Journal>());
});

const FIRST_ID = 'aaaaaaa1-5d0c-4b7e-9f43-0c7a3f1f5b11';
const GUARD = 'src/guard.ts';
const GUARD_SOURCE = join(import.meta.dirname, '..', GUARD);
const WRITABLE = 0o644;
const UNREADABLE = 0o000;
const MAX_POLLS = 20;
const ITEM_CHANGED = 'the hook copy of toy-T-001-1 changed';
const CLEANUP_CHANGED = 'the hook copy of toy-cleanup-T-001-2 changed';
const HALTED = `T-001 is halted: ${ITEM_CHANGED}`;

describe('a hook copy that changed', () => {
  let scene: Scene;

  afterEach(() => {
    scene.close();
  });

  const openings = () =>
    scene
      .journal()
      .filter((line) => line.kind === 'launch' || line.kind === 'cleanup');

  const guardFile = (): string =>
    join(
      scene.home,
      'hooks',
      basename(openings().at(-1)?.stateDir ?? ''),
      GUARD,
    );

  const changeCopy = (): void => {
    chmodSync(guardFile(), WRITABLE);
    appendFileSync(guardFile(), ' ');
  };

  const kindsAfter = (count: number) => scene.kinds().slice(count);

  const resumes = () =>
    calls(scene.root).filter(({ args }) => args[1] === '--resume');

  const order = (mode: 'continue' | 'fresh'): void =>
    orderRetry(
      { claude: scene.run.claude, home: scene.home },
      scene.run.project,
      { item: 'T-001', message: undefined, mode },
    );

  const firstLaunch = () => calls(scene.root)[0]?.args ?? [];

  // A promise returned as it is would be awaited with the set-up.
  type Working = { readonly end: Promise<string> };

  // The session of T-001 works, and one turn of it has ended.
  const openWorking = async (): Promise<Working> => {
    scene = openScene('working');
    const end = toEnd(start(scene.run));
    await nextPolls(1);
    endTurn(firstLaunch(), FIRST_ID);
    return { end };
  };

  // craftory is dead while the session of T-001 works.
  const openKilled = async (): Promise<void> => {
    scene = openScene('working');
    cutAt({ when: 'after', line: 3, kind: 'session' });
    await toEnd(start(scene.run));
    cutAt(undefined);
    endTurn(firstLaunch(), FIRST_ID);
  };

  // The cleanup of T-001 works, after a merge or for a discard.
  const openCleaning = async (cause: 'merge' | 'discard'): Promise<Working> => {
    scene = openScene(cause === 'merge' ? 'lost' : 'blocked');
    if (cause === 'discard') {
      await toEnd(start(scene.run));
      scene.answerAs('lost');
      order('fresh');
    }
    const end = toEnd(start(scene.run));
    for (let poll = 0; poll < MAX_POLLS && openings().length < 2; poll += 1)
      await nextPolls(1);
    await nextPolls(1);
    return { end };
  };

  it('Given an item that builds, When its copy changes, Then at the next poll the project is halted and the session is stopped', async () => {
    // Arrange
    const { end } = await openWorking();
    const before = scene.kinds().length;

    // Act
    changeCopy();
    await nextPolls(1);

    // Assert
    const { path } = scene;
    const at = expect.any(String);
    expect(scene.journal().slice(before, before + 3)).toEqual([
      { kind: 'halted', path, item: 'T-001', reason: ITEM_CHANGED, at },
      { kind: 'stop', path, shortId: 'aaaaaaa1', cause: 'halt', at },
      { kind: 'settled', path, stateDir: openings()[0]?.stateDir, at },
    ]);
    expect(await end).toBe(HALTED);
    expect(scene.printed()).toContain(
      `toy is halted: T-001: ${ITEM_CHANGED}\n  ends with: craftory retry, accept, skip or park <item>`,
    );
    expect(openings()).toHaveLength(1);
  });

  it.each([
    { how: 'is gone', change: () => rmSync(guardFile()) },
    {
      how: 'can no longer be read',
      change: () => chmodSync(guardFile(), UNREADABLE),
    },
    {
      how: 'holds one more file',
      change: () => writeFileSync(`${guardFile()}.js`, ''),
    },
  ])(
    'Given an item that builds, When its copy $how, Then the project is halted',
    async ({ change }) => {
      // Arrange
      const { end } = await openWorking();

      // Act
      change();

      // Assert
      expect(await end).toBe(HALTED);
    },
  );

  it.each([
    {
      given: 'a launch line with no hash and a copy that changed',
      change: () => {
        const journal = join(scene.home, 'journal');
        const lines = readFileSync(journal, 'utf8');
        writeFileSync(journal, lines.replaceAll(/,"hooks":"[0-9a-f]+"/g, ''));
        changeCopy();
      },
    },
    {
      given: 'a copy whose mode only changed',
      change: () => chmodSync(guardFile(), WRITABLE),
    },
  ])(
    'Given $given, When start polls, Then the session goes on to its end',
    async ({ change }) => {
      // Arrange
      const { end } = await openWorking();

      // Act
      change();
      await nextPolls(2);
      const whileItWorks = scene.kinds().at(-1);
      writeStatus(firstLaunch(), `FINISHED ${PULL_REQUEST}\n`);

      // Assert
      expect(whileItWorks).toBe('session');
      expect(await end).toBe('ended');
      expect(scene.kinds()).not.toContain('halted');
    },
  );

  it('Given a copy that changed, When a status comes in the same second, Then the project is halted and the status is not used', async () => {
    // Arrange
    const { end } = await openWorking();

    // Act
    changeCopy();
    writeStatus(firstLaunch(), `FINISHED ${PULL_REQUEST}\n`);

    // Assert
    expect(await end).toBe(HALTED);
    expect(scene.kinds()).not.toContain('status');
    expect(scene.kinds()).not.toContain('done');
  });

  it.each([
    { cause: 'merge', told: `T-001 is halted: ${CLEANUP_CHANGED}` },
    // This start did not build the item: it tells the state, then ends.
    { cause: 'discard', told: 'ended' },
  ] as const)(
    'Given a cleanup that works for a $cause, When its copy changes, Then the project is halted, the cleanup is stopped and nothing else is launched',
    async ({ cause, told }) => {
      // Arrange
      const { end } = await openCleaning(cause);
      const before = scene.kinds().length;

      // Act
      changeCopy();
      const ended = await end;

      // Assert
      expect(ended).toBe(told);
      expect(kindsAfter(before)).toEqual([
        'halted',
        'stop',
        'settled',
        'state',
      ]);
      expect(scene.printed()).toContainEqual(
        expect.stringContaining(`toy is halted: T-001: ${CLEANUP_CHANGED}`),
      );
    },
  );

  it.each([
    { given: 'the session works', leave: () => undefined },
    {
      given: 'the session ended with a status',
      leave: () => writeStatus(firstLaunch(), `FINISHED ${PULL_REQUEST}\n`),
    },
  ])(
    'Given a copy that changed while craftory was dead and $given, When it is started again, Then the project is halted and no session is resumed',
    async ({ leave }) => {
      // Arrange
      const sut = start;
      await openKilled();
      leave();
      changeCopy();

      // Act
      const end = await toEnd(sut(scene.run));

      // Assert
      expect(end).toBe('ended');
      expect(kindsAfter(6)).toEqual([
        'start',
        'halted',
        'stop',
        'settled',
        'state',
      ]);
      expect(resumes()).toEqual([]);
    },
  );

  it.each<Cut>([
    { when: 'before', line: 1, kind: 'halted' },
    { when: 'after', line: 1, kind: 'halted' },
    { when: 'before', line: 2, kind: 'stop' },
    { when: 'after', line: 2, kind: 'stop' },
    { when: 'before', line: 3, kind: 'settled' },
    { when: 'after', line: 3, kind: 'settled' },
  ])(
    'Given craftory killed $when the line $kind of a halt, When it is started again, Then the run is halted once and settled once',
    async (cut) => {
      // Arrange
      const sut = start;
      const { end } = await openWorking();
      cutAt(cut);
      changeCopy();
      const killed = await end;
      cutAt(undefined);

      // Act
      const again = await toEnd(sut(scene.run));

      // Assert
      const kinds = scene.kinds();
      expect(killed).toBe(`killed ${cut.when} ${cut.kind}`);
      expect(again).toBe('ended');
      expect(kinds.filter((kind) => kind === 'halted')).toHaveLength(1);
      expect(kinds.filter((kind) => kind === 'settled')).toHaveLength(1);
      expect(kinds.at(-1)).toBe('state');
      expect(openings()).toHaveLength(1);
    },
  );

  it('Given craftory killed after the line of a halt, When the copy is put back and it is started again, Then the session is stopped, not adopted', async () => {
    // Arrange
    const sut = start;
    const { end } = await openWorking();
    cutAt({ when: 'after', line: 1, kind: 'halted' });
    changeCopy();
    await end;
    cutAt(undefined);
    copyFileSync(GUARD_SOURCE, guardFile());
    const before = scene.kinds().length;

    // Act
    const again = await toEnd(sut(scene.run));

    // Assert
    expect(again).toBe('ended');
    expect(kindsAfter(before)).toEqual(['start', 'stop', 'settled', 'state']);
  });

  it('Given a retry of a blocked item, When its copy changes before the resume, Then no session is resumed and the project is halted', async () => {
    // Arrange
    const sut = start;
    scene = openScene('blocked');
    await toEnd(sut(scene.run));
    order('continue');
    changeCopy();

    // Act
    const end = await toEnd(sut(scene.run));

    // Assert
    expect(end).toBe('ended');
    expect(resumes()).toEqual([]);
    expect(scene.kinds().slice(-4)).toEqual([
      'halted',
      'stop',
      'settled',
      'state',
    ]);
  });
});
````

GREEN, with the `Pick` of src/hand-off.ts but **not** its `openRun`:

````diff
diff --git a/src/journal.ts b/src/journal.ts
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -4,7 +4,8 @@ import type { Status } from './status.ts';
 
 export type Origin = 'cli';
 
-export type StopCause = 'status' | 'pause' | 'copy' | 'retry' | 'discard';
+export type StopCause =
+  'status' | 'pause' | 'copy' | 'retry' | 'discard' | 'halt';
 
 export type ResumeCause = 'crash' | 'retry';
 
diff --git a/src/start.ts b/src/start.ts
--- a/src/start.ts
+++ b/src/start.ts
@@ -29,7 +29,13 @@ import {
   unsettledRun,
 } from './hand-off.ts';
 import { journalPath, runsPath } from './home.ts';
-import { appendEvent, readJournalSoFar, type Transition } from './journal.ts';
+import { isHookCopyChanged } from './hook-copy.ts';
+import {
+  appendEvent,
+  readJournalSoFar,
+  type StopCause,
+  type Transition,
+} from './journal.ts';
 import { settleAfterExit } from './leftovers.ts';
 import { printable } from './printable.ts';
 import { exited } from './processes.ts';
@@ -72,8 +78,9 @@ type Delivery = {
   readonly url: string;
 };
 
+// A run whose hook copy changed has no status, even when the session wrote one.
 type End = {
-  readonly status: Status;
+  readonly status?: Status;
   readonly outcome: Transition | undefined;
 };
 
@@ -113,7 +120,7 @@ const undelivered = (
   return { kind: 'halted', path, item, reason };
 };
 
-const endOf = ({ gh, home }: Start, run: Run): End => {
+const reportedEnd = ({ gh, home }: Start, run: Run): End => {
   const { name, path, item, stateDir, cleans } = run;
   if (!holdsStatus(stateDir))
     throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
@@ -127,6 +134,13 @@ const endOf = ({ gh, home }: Start, run: Run): End => {
   return { status, outcome: undelivered(run, status, content) };
 };
 
+const endOf = (start: Start, run: Run): End => {
+  if (!isHookCopyChanged(start.home, run)) return reportedEnd(start, run);
+  const { name, path, item } = run;
+  const reason = `the hook copy of ${name} changed`;
+  return { outcome: { kind: 'halted', path, item, reason } };
+};
+
 const hasOutcome = ({ item, since }: Run): boolean =>
   since.some(
     (event) =>
@@ -141,10 +155,15 @@ const journalEnd = (start: Start, run: Run): void => {
   const last = stillUnsettled(home, run);
   if (last === undefined || hasOutcome(last)) return;
   const journal = journalPath(home);
-  if (openRun(home, path) !== undefined)
+  if (status !== undefined && openRun(home, path) !== undefined)
     appendEvent(journal, { kind: 'status', path, status });
   if (outcome !== undefined) appendEvent(journal, outcome);
-  if (run.cleans !== undefined) tellCleanup(run);
+  if (status !== undefined && run.cleans !== undefined) tellCleanup(run);
+};
+
+const stopCauseOf = ({ since }: Run): StopCause => {
+  if (since.some(({ kind }) => kind === 'status')) return 'status';
+  return since.some(({ kind }) => kind === 'halted') ? 'halt' : 'pause';
 };
 
 const settleRun = async (
@@ -153,13 +172,13 @@ const settleRun = async (
 ): Promise<void> => {
   const run = stillUnsettled(home, ended);
   if (run === undefined) return;
-  const hasStatus = run.since.some(({ kind }) => kind === 'status');
+  const cause = stopCauseOf(run);
   const pid = pidOf(claude, run.fullId);
   // A retry may have resumed the session while `claude` answered.
   if (stillUnsettled(home, run) === undefined) return;
-  stopSession(claude, home, run, hasStatus ? 'status' : 'pause');
+  stopSession(claude, home, run, cause);
   await settleAfterExit(home, run, pid);
-  if (hasStatus && run.cleans === undefined) recordRunId(home, run);
+  if (cause === 'status' && run.cleans === undefined) recordRunId(home, run);
 };
 
 const endRun = async (start: Start, run: Run | undefined): Promise<void> => {
@@ -221,9 +240,10 @@ const refuseReplaced = (run: Ordered): void => {
 
 const silentRun = (run: Ordered, stateDir: string): Run | undefined => {
   refuseReplaced(run);
-  return holdsStatus(stateDir)
-    ? undefined
-    : openRun(run.home, run.project.path);
+  if (holdsStatus(stateDir)) return undefined;
+  const open = openRun(run.home, run.project.path);
+  if (open === undefined || isHookCopyChanged(run.home, open)) return undefined;
+  return open;
 };
 
 const silentRunAtNextLook = async (
````

**Cycle 2 — a halted run is closed.** RED: "Given craftory killed after the line of a halt, When the copy is put back". The run is open, its copy is good again, so start
adopts it and is `still waiting`. GREEN, the second hunk of:

````diff
diff --git a/src/hand-off.ts b/src/hand-off.ts
--- a/src/hand-off.ts
+++ b/src/hand-off.ts
@@ -11,7 +11,7 @@ type Opening = Of<'launch'> | Of<'cleanup'>;
 
 export type HandOff = Pick<
   Opening,
-  'path' | 'item' | 'name' | 'prompt' | 'stateDir' | 'at'
+  'path' | 'item' | 'name' | 'prompt' | 'stateDir' | 'hooks' | 'at'
 > & {
   // Set on a cleanup: the state directory of the run it cleans.
   readonly cleans?: string;
@@ -134,7 +134,7 @@ export const openRun = (home: string, path: string): Run | undefined => {
   const run = unsettledRun(home, path);
   if (run === undefined || isCutCleanup(run)) return undefined;
   const closed = run.since.some(
-    ({ kind }) => kind === 'status' || kind === 'blocked',
+    ({ kind }) => kind === 'status' || kind === 'blocked' || kind === 'halted',
   );
   return closed ? undefined : run;
 };
````

**Cycle 3 — the limit.** RED, 4 tests of test/cli.test.ts that compare what `init` (2, one through the entry) and `policy` (2) print: the line is not there.

````diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -37,6 +37,8 @@ const DECLARATION = [
   '  ref: BACKLOG.md',
   '---',
 ];
+const LIMIT =
+  'limit: a session runs as your user. It can change the hooks of craftory between two looks, or write in its home. Only a sandbox of the system prevents it.';
 const REQUIRED = ['--policy', 'push=always', '--policy', 'propose=always'];
 const INIT = ['init', ...REQUIRED];
 const CTRL_C = '\u0003';
@@ -131,7 +133,9 @@ describe('craftory', () => {
           policy: APPROVALS,
         },
       ]);
-      expect(print.mock.calls).toEqual(DECLARATION.map((line) => [line]));
+      expect(print.mock.calls).toEqual(
+        [LIMIT, ...DECLARATION].map((line) => [line]),
+      );
     });
 
     it('Given every flag, When a project is initialised, Then the record holds them and its path is absolute', async () => {
@@ -993,7 +997,7 @@ describe('craftory', () => {
       await sut('policy');
 
       // Assert
-      expect(print.mock.calls).toEqual(SIX_LINES);
+      expect(print.mock.calls).toEqual([...SIX_LINES, [LIMIT]]);
       expect(readdirSync(home)).not.toContain('journal');
     });
 
@@ -1034,6 +1038,7 @@ describe('craftory', () => {
         ['teardown=always'],
         ['external-send=always'],
         ['backlog-write=always'],
+        [LIMIT],
         ['applies from the next craftory start'],
       ]);
     });
@@ -1151,7 +1156,7 @@ describe('craftory', () => {
     sut('start', 'T-001');
 
     // Assert
-    expect(printed).toBe(`${DECLARATION.join('\n')}\n`);
+    expect(printed).toBe(`${[LIMIT, ...DECLARATION].join('\n')}\n`);
     expect(readJournal(join(home, 'journal')).map(({ kind }) => kind)).toEqual([
       'start',
       'launch',
````

GREEN:

````diff
diff --git a/src/cli.ts b/src/cli.ts
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -58,6 +58,8 @@ const PROJECT_OPTIONS = {
   policy: { type: 'string', multiple: true },
 } as const;
 const RETRY_OPTIONS = { fresh: { type: 'boolean' } } as const;
+const LIMIT =
+  'limit: a session runs as your user. It can change the hooks of craftory between two looks, or write in its home. Only a sandbox of the system prevents it.';
 const NEXT_START = 'applies from the next craftory start';
 // The item and the config name are parts of the launched prompt: a space in one would add a flag.
 const PROMPT_WORD = /^\w[\w-]*$/;
@@ -114,6 +116,7 @@ const runInit = async (
   const policy = await askAtTerminal(invocation, asked.policy);
   const project = { ...asked, policy: approvalsOf(policy) };
   init(homeOf(invocation), project);
+  console.log(LIMIT);
   for (const line of linesToCommit(project)) console.log(line);
 };
 
@@ -208,6 +211,7 @@ const runPolicy = (
   if (entries.length > 0) setPolicy(home, projectAt(home, directory), entries);
   for (const entry of entriesOf(projectAt(home, directory).policy))
     console.log(entry);
+  console.log(LIMIT);
   if (entries.length > 0) console.log(NEXT_START);
 };
 
````

REFACTOR: none is left.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/changed-hook-copy.test.ts test/cli.test.ts test/start.test.ts test/hand-off.test.ts`, then `npm test`.

### Commit

`feat: halt the project when the hooks of a session change`

## Part 5 — The orders that end such a halt

### Context

- `src/scope.ts`. New `isDoneAndHalted(events, path, id): boolean`: the last standing is `halted`, and the one right before it is `done`.
- `src/project-state.ts`. `haltedState` then names `craftory skip T-001` alone.
- `src/retry.ts`. Two refusals, each before any line is written. `runToRetry` refuses both kinds of retry on such an item. `orderContinued` refuses a run
  whose copy changed: this check and the one on the listing go to `refuseLost(host, run)`, which keeps the function under 20 lines.
- `test/scope.test.ts`, `test/project-state.test.ts`: new rows.
- `test/changed-hook-copy.test.ts`: one test for each cell of the table below.

| Order | The session built the item | It cleaned after a merge | It cleaned for a discard |
|---|---|---|---|
| retry | refused, names retry --fresh | refused, names skip | discards again, then builds |
| retry --fresh | discards, then builds | refused, names skip | discards again, then builds |
| accept | start refuses, names retry | cleans, builds again (not ticked) | start refuses, names retry |
| skip, park | the next item | cleans, then the next item | the next item |

The texts, byte for byte:

```
the hook copy of toy-T-001-1 changed: craftory retry --fresh T-001 discards its run
T-001 is done: craftory skip T-001 ends its halt
```

Traps:

- After a merge the halt stands over `done`. Without the refusal, a retry discards a merged run and builds it again.
- `orderRetry` already takes a plain retry as a fresh one when the run was discarded, so the third column needs no code.
- The check of the copy comes before the listing: it calls no `claude`.

### TDD steps

**Cycle 1 — a halt over a done item.** RED: the 8 rows of `describe('isDoneAndHalted')`: `sut is not a function`. RED too: "Given an item halted after it was done" of
test/project-state.test.ts: `endedBy` is `craftory retry, accept, skip or park <item>`.

````diff
diff --git a/test/scope.test.ts b/test/scope.test.ts
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -4,6 +4,7 @@ import type { JournalEvent } from '../src/journal.ts';
 import {
   awaitedMerge,
   haltedItem,
+  isDoneAndHalted,
   openItems,
   standingOf,
 } from '../src/scope.ts';
@@ -238,6 +239,47 @@ describe('awaitedMerge', () => {
   );
 });
 
+describe('isDoneAndHalted', () => {
+  it.each([
+    { given: 'no event', events: [], expected: false },
+    { given: 'a done', events: [done], expected: false },
+    { given: 'a halted', events: [accept, halted], expected: false },
+    { given: 'a done then a halted', events: [done, halted], expected: true },
+    {
+      given: 'a done, an accept, then a halted',
+      events: [done, accept, halted],
+      expected: false,
+    },
+    {
+      given: 'a done, a halted, then a skip',
+      events: [done, halted, skip],
+      expected: false,
+    },
+    {
+      given: 'a done of another item, then a halted',
+      events: [order('done', 'T-002'), halted],
+      expected: false,
+    },
+    {
+      given: 'a done in another project, then a halted',
+      events: [order('done', 'T-001', '/work/other'), halted],
+      expected: false,
+    },
+  ])(
+    'Given $given, When it is asked if the item was done before its halt, Then the answer is $expected',
+    ({ events, expected }) => {
+      // Arrange
+      const sut = isDoneAndHalted;
+
+      // Act
+      const result = sut(events, TOY, 'T-001');
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
 describe('haltedItem', () => {
   it.each([
     { given: 'no event', events: [] },
diff --git a/test/project-state.test.ts b/test/project-state.test.ts
--- a/test/project-state.test.ts
+++ b/test/project-state.test.ts
@@ -118,6 +118,11 @@ describe('heldState', () => {
 
   it.each([
     { given: 'a halted item', events: [halted('T-001')], expected: HALTED },
+    {
+      given: 'an item halted after it was done',
+      events: [done('T-001'), halted('T-001')],
+      expected: { ...HALTED, endedBy: 'craftory skip T-001' },
+    },
     {
       given: 'a halted item and an open pull request',
       events: [awaitingMerge('T-002'), halted('T-001')],
````

GREEN:

````diff
diff --git a/src/scope.ts b/src/scope.ts
--- a/src/scope.ts
+++ b/src/scope.ts
@@ -52,6 +52,18 @@ export const haltedItem = (
     .filter((event) => event.kind === 'halted')
     .findLast((event) => standingEvent(events, path, event.item) === event);
 
+// The halt of a cleanup after a merge: its item was done before it.
+export const isDoneAndHalted = (
+  events: readonly JournalEvent[],
+  path: string,
+  id: string,
+): boolean => {
+  const last = standingEvent(events, path, id);
+  if (last?.kind !== 'halted') return false;
+  const before = events.slice(0, events.indexOf(last));
+  return standingOf(before, path, id) === 'done';
+};
+
 export const awaitedMerge = (
   events: readonly JournalEvent[],
   path: string,
diff --git a/src/project-state.ts b/src/project-state.ts
--- a/src/project-state.ts
+++ b/src/project-state.ts
@@ -7,6 +7,7 @@ import { nextItem, type Scope, unmetDependencies } from './scheduler.ts';
 import {
   awaitedMerge,
   haltedItem,
+  isDoneAndHalted,
   openItems,
   standingEvent,
   standingOf,
@@ -33,10 +34,13 @@ const haltedState = (
 ): ProjectState | undefined => {
   const halted = haltedItem(events, path);
   if (halted === undefined) return undefined;
+  const { item, reason } = halted;
   return {
     state: 'halted',
-    reason: `${halted.item}: ${halted.reason}`,
-    endedBy: ITEM_ORDER,
+    reason: `${item}: ${reason}`,
+    endedBy: isDoneAndHalted(events, path, item)
+      ? `craftory skip ${item}`
+      : ITEM_ORDER,
   };
 };
 
````

**Cycle 2 — the refusals.** RED, the 3 rows of "Given an item halted $halted, When a $mode retry is ordered": the order is accepted, nothing is thrown.

GUARD, the 12 rows of "When the owner orders $given": the parts before give them already. They fix the rest of the table.

````diff
diff --git a/test/changed-hook-copy.test.ts b/test/changed-hook-copy.test.ts
--- a/test/changed-hook-copy.test.ts
+++ b/test/changed-hook-copy.test.ts
@@ -340,4 +340,155 @@ describe('a hook copy that changed', () => {
       'state',
     ]);
   });
+
+  type Order = 'continue' | 'fresh' | 'accept' | 'park' | 'skip';
+
+  // What the owner types, then the start that follows.
+  const obey = async (given: Order): Promise<string> => {
+    if (given === 'continue' || given === 'fresh') order(given);
+    else
+      scene.append({
+        kind: given,
+        path: scene.path,
+        item: 'T-001',
+        origin: 'cli',
+      });
+    return toEnd(start(scene.run));
+  };
+
+  const steps = (): readonly string[] =>
+    openings().map(({ kind, item }) => `${kind} ${item}`);
+
+  const haltItem = async (): Promise<void> => {
+    const { end } = await openWorking();
+    changeCopy();
+    await end;
+  };
+
+  const haltCleaning = async (cause: 'merge' | 'discard'): Promise<void> => {
+    const { end } = await openCleaning(cause);
+    changeCopy();
+    await end;
+    scene.answerAs('faithful');
+  };
+
+  // The run of T-001 elects T-003.
+  const AGAIN = [
+    'cleanup T-001',
+    'launch T-001',
+    'launch T-003',
+    'launch T-002',
+  ];
+  const REST = ['launch T-002', 'launch T-003'];
+  const OPEN =
+    'the run of T-001 is still open: craftory retry T-001 continues it';
+  const NOT_REMOVED =
+    'what the run of T-001 left is not removed: craftory retry T-001 discards it again';
+
+  it.each<{ given: Order; end: string; next: readonly string[] }>([
+    {
+      given: 'fresh',
+      end: 'ended',
+      next: AGAIN,
+    },
+    { given: 'accept', end: OPEN, next: [] },
+    { given: 'skip', end: 'ended', next: REST },
+    { given: 'park', end: 'ended', next: REST },
+  ])(
+    'Given an item halted while it was built, When the owner orders $given, Then start ends with "$end" after $next',
+    async ({ given, end, next }) => {
+      // Arrange
+      const sut = obey;
+      await haltItem();
+
+      // Act
+      const ended = await sut(given);
+
+      // Assert
+      expect(ended).toBe(end);
+      expect(steps()).toEqual(['launch T-001', ...next]);
+    },
+  );
+
+  it.each<{ given: Order; end: string; next: readonly string[] }>([
+    { given: 'accept', end: 'ended', next: AGAIN },
+    { given: 'skip', end: 'ended', next: ['cleanup T-001', ...REST] },
+    { given: 'park', end: 'ended', next: ['cleanup T-001', ...REST] },
+  ])(
+    'Given an item halted in the cleanup after its merge, When the owner orders $given, Then start ends with "$end" after $next',
+    async ({ given, end, next }) => {
+      // Arrange
+      const sut = obey;
+      await haltCleaning('merge');
+
+      // Act
+      const ended = await sut(given);
+
+      // Assert
+      expect(ended).toBe(end);
+      expect(steps()).toEqual(['launch T-001', 'cleanup T-001', ...next]);
+    },
+  );
+
+  it.each<{ given: Order; end: string; next: readonly string[] }>([
+    { given: 'continue', end: 'ended', next: AGAIN },
+    { given: 'fresh', end: 'ended', next: AGAIN },
+    { given: 'accept', end: NOT_REMOVED, next: [] },
+    { given: 'skip', end: 'ended', next: REST },
+    { given: 'park', end: 'ended', next: REST },
+  ])(
+    'Given an item halted in the cleanup of its discard, When the owner orders $given, Then start ends with "$end" after $next',
+    async ({ given, end, next }) => {
+      // Arrange
+      const sut = obey;
+      await haltCleaning('discard');
+
+      // Act
+      const ended = await sut(given);
+
+      // Assert
+      expect(ended).toBe(end);
+      expect(steps()).toEqual(['launch T-001', 'cleanup T-001', ...next]);
+    },
+  );
+
+  const DONE = 'T-001 is done: craftory skip T-001 ends its halt';
+
+  it.each<{
+    halted: string;
+    halt: () => Promise<void>;
+    mode: 'continue' | 'fresh';
+    message: string;
+  }>([
+    {
+      halted: 'while it was built',
+      halt: haltItem,
+      mode: 'continue',
+      message: `${ITEM_CHANGED}: craftory retry --fresh T-001 discards its run`,
+    },
+    {
+      halted: 'in the cleanup after its merge',
+      halt: () => haltCleaning('merge'),
+      mode: 'continue',
+      message: DONE,
+    },
+    {
+      halted: 'in the cleanup after its merge',
+      halt: () => haltCleaning('merge'),
+      mode: 'fresh',
+      message: DONE,
+    },
+  ])(
+    'Given an item halted $halted, When a $mode retry is ordered, Then it is refused before its line',
+    async ({ halt, mode, message }) => {
+      // Arrange
+      const sut = order;
+      await halt();
+      const journaled = scene.journal();
+
+      // Act / Assert
+      expect(() => sut(mode)).toThrow(new Error(message));
+      expect(scene.journal()).toEqual(journaled);
+    },
+  );
 });
````

GREEN:

````diff
diff --git a/src/retry.ts b/src/retry.ts
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -2,9 +2,10 @@ import { discardOf, pendingDiscard } from './cleanup.ts';
 import { runIdOf } from './craft.ts';
 import { isOver, lastRunOf, type Run, unsettledHandOff } from './hand-off.ts';
 import { journalPath } from './home.ts';
+import { isHookCopyChanged } from './hook-copy.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
 import type { Project } from './registry.ts';
-import { awaitedMerge, standingOf } from './scope.ts';
+import { awaitedMerge, isDoneAndHalted, standingOf } from './scope.ts';
 import { isUnlisted, resumeSession } from './session-host.ts';
 
 export type RetryOrder = {
@@ -36,6 +37,8 @@ const runToRetry = (home: string, path: string, item: string): Run => {
   const events = readJournalSoFar(journalPath(home));
   if (isOver(run.stateDir) && standingOf(events, path, item) === 'done')
     throw new Error(`${item} is done`);
+  if (isDoneAndHalted(events, path, item))
+    throw new Error(`${item} is done: craftory skip ${item} ends its halt`);
   return run;
 };
 
@@ -69,15 +72,23 @@ const orderFresh = (
   });
 };
 
+const refuseLost = ({ claude, home }: Host, run: Run): void => {
+  const { name, item, fullId } = run;
+  const discard = `craftory retry --fresh ${item} discards its run`;
+  if (isHookCopyChanged(home, run))
+    throw new Error(`the hook copy of ${name} changed: ${discard}`);
+  if (isUnlisted(claude, fullId))
+    throw new Error(`the session of ${item} is no longer listed: ${discard}`);
+};
+
 const orderContinued = (
-  { claude, home }: Host,
-  { path, item, stateDir, fullId }: Run,
+  host: Host,
+  run: Run,
   message: string | undefined,
 ): void => {
-  if (isUnlisted(claude, fullId))
-    throw new Error(
-      `the session of ${item} is no longer listed: craftory retry --fresh ${item} discards its run`,
-    );
+  const { home } = host;
+  const { path, stateDir } = run;
+  refuseLost(host, run);
   // Another start may have gone on while `claude` answered.
   refuseBusy(home, path);
   const words = message === undefined ? {} : { message };
````

REFACTOR: none is left.

### Gate

`npm run typecheck && npm run lint && npx vitest run test/changed-hook-copy.test.ts test/scope.test.ts test/project-state.test.ts test/retry.test.ts test/cli.test.ts`, then `npm test`.

### Commit

`feat: refuse a retry on changed hooks, or on a merged item that is halted`
