# Plan — start-one-craft-item

> Source: design doc `docs/design/start-one-craft-item.md` · Rulings `R-062, R-063, R-064, R-065, R-066, R-067, R-068, R-069, R-070, R-071, R-072, R-073`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, in order, in one working tree. The design suggests two. Its first part holds 14 files
and 8 cycles; the limit is 6 files and about 5 cycles, and the lint blocks above 6 files. So that
part is cut in three. Each part leaves `npm test` green.

```
Part 1  the launch line holds stateDir; readJournalSoFar          6 files   127 tests
Part 2  start: new run directory, launch, poll, journal, throw    6 files   134 tests
Part 3  start: run id, missed end, refusal while an item builds   4 files   141 tests
Part 4  the bin: src/cli.ts, craftory.ts, package.json            5 files   156 tests

~/toy $ craftory start T-001
  <home>/journal += {"kind":"launch",…,"stateDir":"<home>-runs/run-a1B2c3",…}     Part 1, 2
  <home>/journal += {"kind":"session","name":"toy-T-001-1",…}
  poll 1 s: no · no · no · yes                                                    Part 2
  <home>/journal += {"kind":"status","status":{"kind":"finished","url":…},…}      Part 2
  <home>/journal += {"kind":"run","runId":"reverse-text",…}                       Part 3
```

Every block below was applied step by step in a throwaway copy (macOS, Node 22), with 100 % line
and branch coverage after each part. Each RED reason is the one observed.

Rules for every part:

- Do the steps in order. Run the test command at each RED and see the stated failure before you
  write the GREEN.
- Copy the code as written. Each diff is against the tree as the previous step left it;
  `git apply` takes it as it is. A `ts` block is a whole new file.
- No test reaches the real `claude` or the real home. The tests run the stub, a script written in
  a temp directory, and pass its path. Never run `claude` yourself, nor `craftory.ts` outside the
  tests: it would use your real home.
- No backlog, ruling or probe number in new code, comments or test titles. The path
  docs/probes/PB7 in `test/session.ts` is a directory name and stays.
- Test titles are Given/When/Then, bodies are Arrange/Act/Assert, the subject is `sut`.
- No suppression comment. Biome formats: 2 spaces, single quotes, 80 columns.
- In git commands, write literal paths, never shell variables: a hook refuses them. Stage the
  part's files by name. The commit is one line, with no body and no trailer.

## Part 1 — The launch line holds the run's state directory

### Context

Six files:

- `src/journal.ts`: in the type `Transition`, the `launch` member gains its last field
  `stateDir: string`, and a fourth member `{ kind: 'status'; status: Status }` appears. New export
  `readJournalSoFar(journal: string): readonly JournalEvent[]`: empty when the journal is
  missing, else what `readJournal` gives. `readJournal` still throws `ENOENT` (a test holds it).
- `test/journal.test.ts`: the literals `CRAFT_LAUNCH`, `PLAIN_LAUNCH` and `CRAFT_LAUNCH_LINE` gain
  the field, after `approvals` and before `at`. New `describe('readJournalSoFar')`.
- `src/craft.ts`: `launchCraft(launch: CraftLaunch): void` journals `stateDir`, which it already
  takes out of `launch`. No signature changes.
- `test/craft.test.ts`: the `launch` literal of the `it.each(LAUNCHES)` gains the field.
- `src/session-host.ts`: the private `nextSequence(journal: string): number` drops its own
  missing-journal guard and uses `readJournalSoFar`. The `lstatSync` import leaves.
- `test/session-host.test.ts`: the literal `LAUNCH` gains the field, or the type check fails.

`appendEvent(journal: string, transition: Transition): void` writes the fields in the order given,
then `at`. So the place of `stateDir` in each literal matters: `CRAFT_LAUNCH_LINE` is compared as
bytes.

The `status` member is a type only, with no test here. Its writer is `start`, in Part 2. It is
added here since Part 2 is at its limit of files.

Surface: `readJournalSoFar` is internal. The package is private, with no barrel, no API report
and no README: no surface gate to pay. Nothing switches over `Transition`.

### TDD steps

**RED 1: `stateDir` on the launch line.** Edit the three tests:

```diff
diff --git a/test/craft.test.ts b/test/craft.test.ts
index c4e9d9e..ba30b79 100644
--- a/test/craft.test.ts
+++ b/test/craft.test.ts
@@ -142,6 +142,7 @@ describe('craft', () => {
             prompt,
             flags,
             approvals: settled.policy,
+            stateDir: launch.stateDir,
             at: INSTANT,
           },
           {
diff --git a/test/journal.test.ts b/test/journal.test.ts
index da6687c..7142d8c 100644
--- a/test/journal.test.ts
+++ b/test/journal.test.ts
@@ -10,6 +10,7 @@ const CRAFT_LAUNCH: Transition = {
   prompt: '/craft:run --policy push=always --policy integrate=never F-013',
   flags: ['--policy', 'push=always', '--policy', 'integrate=never'],
   approvals: { push: 'always', integrate: 'never' },
+  stateDir: '/runs/run-a1B2c3',
 };
 const SECOND_INSTANT = '2026-12-21T09:31:05.250Z';
 const PLAIN_LAUNCH: Transition = {
@@ -17,10 +18,11 @@ const PLAIN_LAUNCH: Transition = {
   prompt: 'Brief: é 😀\n\nProtocol:\n\treport when done\u2028',
   flags: [],
   approvals: {},
+  stateDir: '/runs/run-d4E5f6',
 };
 const EARLIER_BYTES = 'earlier bytes\n';
 const CRAFT_LAUNCH_LINE =
-  '{"kind":"launch","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"at":"2026-12-21T09:30:00.000Z"}\n';
+  '{"kind":"launch","prompt":"/craft:run --policy push=always --policy integrate=never F-013","flags":["--policy","push=always","--policy","integrate=never"],"approvals":{"push":"always","integrate":"never"},"stateDir":"/runs/run-a1B2c3","at":"2026-12-21T09:30:00.000Z"}\n';
 
 describe('journal', () => {
   let dir: string;
diff --git a/test/session-host.test.ts b/test/session-host.test.ts
index d308982..a589ac4 100644
--- a/test/session-host.test.ts
+++ b/test/session-host.test.ts
@@ -43,6 +43,7 @@ const LAUNCH: Transition = {
   prompt: '/craft:run F-004',
   flags: [],
   approvals: {},
+  stateDir: '/runs/run-a1B2c3',
 };
 const SESSION: Transition = {
   kind: 'session',
```

Run `npx vitest run test/craft.test.ts test/journal.test.ts test/session-host.test.ts`. Three
tests fail, 25 pass:

- "Given a project with …, When craft is launched, Then the prompt is … and the journal holds the
  launch, then the session" (its three rows): the journaled launch has no `stateDir`.

Run `npx tsc --noEmit`. Three errors `TS2353`, `'stateDir' does not exist in type`: two in
`test/journal.test.ts`, one in `test/session-host.test.ts`. At run time these literals pass, since
`appendEvent` writes any field. The type check is their RED.

**GREEN 1.** Same commands: 28 passed, no type error.

```diff
diff --git a/src/craft.ts b/src/craft.ts
index ecab398..7c5e426 100644
--- a/src/craft.ts
+++ b/src/craft.ts
@@ -40,6 +40,7 @@ export const launchCraft = (launch: CraftLaunch): void => {
     prompt,
     flags,
     approvals: project.policy,
+    stateDir,
   });
   launchSession({
     claude,
diff --git a/src/journal.ts b/src/journal.ts
index ca4890a..bb5ff2d 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -1,4 +1,5 @@
 import { appendFileSync, readFileSync } from 'node:fs';
+import type { Status } from './status.ts';
 
 export type Transition =
   | {
@@ -6,6 +7,7 @@ export type Transition =
       readonly prompt: string;
       readonly flags: readonly string[];
       readonly approvals: Readonly<Record<string, string>>;
+      readonly stateDir: string;
     }
   | {
       readonly kind: 'session';
@@ -13,7 +15,8 @@ export type Transition =
       readonly shortId: string;
       readonly fullId: string;
     }
-  | { readonly kind: 'run'; readonly runId: string };
+  | { readonly kind: 'run'; readonly runId: string }
+  | { readonly kind: 'status'; readonly status: Status };
 
 export type JournalEvent = Transition & { readonly at: string };
 
```

**RED 2: `readJournalSoFar`.**

```diff
diff --git a/test/journal.test.ts b/test/journal.test.ts
index 7142d8c..0bc6807 100644
--- a/test/journal.test.ts
+++ b/test/journal.test.ts
@@ -2,7 +2,12 @@ import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
-import { appendEvent, readJournal, type Transition } from '../src/journal.ts';
+import {
+  appendEvent,
+  readJournal,
+  readJournalSoFar,
+  type Transition,
+} from '../src/journal.ts';
 
 const FIRST_INSTANT = '2026-12-21T09:30:00.000Z';
 const CRAFT_LAUNCH: Transition = {
@@ -115,4 +120,30 @@ describe('journal', () => {
       );
     });
   });
+
+  describe('readJournalSoFar', () => {
+    it('Given a missing journal, When it is read so far, Then it holds no event', () => {
+      // Arrange
+      const sut = readJournalSoFar;
+
+      // Act
+      const result = sut(journal);
+
+      // Assert
+      expect(result).toEqual([]);
+    });
+
+    it('Given a journal with a launch, When it is read so far, Then it holds that launch', () => {
+      // Arrange
+      const sut = readJournalSoFar;
+      vi.setSystemTime(FIRST_INSTANT);
+      appendEvent(journal, CRAFT_LAUNCH);
+
+      // Act
+      const result = sut(journal);
+
+      // Assert
+      expect(result).toEqual([{ ...CRAFT_LAUNCH, at: FIRST_INSTANT }]);
+    });
+  });
 });
```

Run `npx vitest run test/journal.test.ts`. Two tests fail with `TypeError: sut is not a function`
(the module has no such export), 6 pass:

- "Given a missing journal, When it is read so far, Then it holds no event"
- "Given a journal with a launch, When it is read so far, Then it holds that launch"

**GREEN 2.** Same command: 8 passed.

```diff
diff --git a/src/journal.ts b/src/journal.ts
index bb5ff2d..6b12cb4 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -1,4 +1,4 @@
-import { appendFileSync, readFileSync } from 'node:fs';
+import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
 import type { Status } from './status.ts';
 
 export type Transition =
@@ -32,3 +32,8 @@ export const readJournal = (journal: string): readonly JournalEvent[] =>
     .split(LINE_END)
     .filter((line) => line !== '')
     .map((line): JournalEvent => JSON.parse(line));
+
+export const readJournalSoFar = (journal: string): readonly JournalEvent[] => {
+  if (lstatSync(journal, { throwIfNoEntry: false }) === undefined) return [];
+  return readJournal(journal);
+};
```

**GUARD 3: the tests of `test/session-host.test.ts`.** They pass now, on a missing journal and on
earlier journals, and must pass after the refactor: the sequence does not change. No new test.

**REFACTOR 3: one guard for a missing journal.**

```diff
diff --git a/src/session-host.ts b/src/session-host.ts
index d1c0da8..985eb36 100644
--- a/src/session-host.ts
+++ b/src/session-host.ts
@@ -1,7 +1,6 @@
 import { execFileSync } from 'node:child_process';
-import { lstatSync } from 'node:fs';
 import { journalPath } from './home.ts';
-import { appendEvent, readJournal } from './journal.ts';
+import { appendEvent, readJournalSoFar } from './journal.ts';
 import type { Project } from './registry.ts';
 import type { SessionSettings } from './session-settings.ts';
 
@@ -21,14 +20,9 @@ const NAME_SEPARATOR = '-';
 const BACKGROUNDED = /backgrounded · (\S+)/;
 const LISTING = ['agents', '--json', '--all'];
 
-const nextSequence = (journal: string): number => {
-  if (lstatSync(journal, { throwIfNoEntry: false }) === undefined)
-    return FIRST_SEQUENCE;
-  return (
-    readJournal(journal).filter(({ kind }) => kind === 'session').length +
-    FIRST_SEQUENCE
-  );
-};
+const nextSequence = (journal: string): number =>
+  readJournalSoFar(journal).filter(({ kind }) => kind === 'session').length +
+  FIRST_SEQUENCE;
 
 const runClaude = (launch: Launch, args: readonly string[]): string =>
   execFileSync(launch.claude, args, {
```

### Gate

`npm test` (127 tests)

### Commit

`feat: journal the state directory of a craft launch`

## Part 2 — `start` launches an item, waits for its status and journals it

### Context

Six files:

- `src/home.ts`: new export `runsPath(home: string): string`, the home's path with the suffix
  `-runs`. A run's directory sits beside the home, never inside it.
- `test/home.test.ts`: new `describe('runsPath')`.
- `src/state-dir.ts`: new export `readStatus(stateDir: string): string`, the content as written.
- `test/state-dir.test.ts`: new `describe('readStatus')`, inside `describe('state dir')`.
- `src/start.ts` (new): `Start` = `{ claude, home, project, item }`, and
  `start(run: Start): Promise<void>`.
- `test/start.test.ts` (new): Part 3 extends it.

What `start` builds on, all present:

- src/craft.ts: `launchCraft(launch: CraftLaunch): void`, with `CraftLaunch` =
  `{ claude, home, project, item, stateDir }`. It journals `launch`, then `session`.
- src/state-dir.ts: `createStateDir(parent: string): string` makes `run-XXXXXX` in a parent that
  must exist; `holdsStatus(stateDir: string): boolean`.
- src/status.ts: `parseStatus(content: string): Status`. The kinds are finished, blocked,
  yielded, unknown, malformed.
- src/journal.ts: `appendEvent(journal, transition)`; the `status` member came in Part 1.
- test/claude.ts: `stubClaude(root: string, mode: string, fullId: string): string` writes the stub
  and returns its path. The mode `ok` launches and exits.

Traps:

- **The pause uses the global `setTimeout`.** vitest does not fake `node:timers/promises`: with it
  the test passes but waits for real. The assertion `vi.getTimerCount()` equal to 1 catches it.
  Keep it.
- Fake `Date` and `setTimeout` only. Move time with `vi.advanceTimersByTimeAsync`, never with the
  sync form: the loop awaits a promise between two looks.
- The loop looks first, then pauses. `launchCraft` is sync, so after `sut(run)` returns its
  promise the run directory exists and the first look is done.
- In the unfinished test, `expect(ended).rejects` is attached before time moves. Else Node reports
  an unhandled rejection.

At the end of this part a second `start` is not refused yet. Part 3 does it, and no command calls
`start` before Part 4.

Surface: `runsPath`, `readStatus`, `start` and `Start` are internal. No surface gate, as in
Part 1.

### TDD steps

**RED 1: `runsPath`.**

```diff
diff --git a/test/home.test.ts b/test/home.test.ts
index c69bee5..4265235 100644
--- a/test/home.test.ts
+++ b/test/home.test.ts
@@ -3,7 +3,7 @@ import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it } from 'vitest';
-import { openHome } from '../src/home.ts';
+import { openHome, runsPath } from '../src/home.ts';
 
 const OWNER_ONLY_MODE = 0o700;
 const PERMISSION_BITS = 0o777;
@@ -85,3 +85,16 @@ describe('openHome', () => {
     },
   );
 });
+
+describe('runsPath', () => {
+  it('Given a home, When the path of its runs is asked, Then it sits beside the home', () => {
+    // Arrange
+    const sut = runsPath;
+
+    // Act
+    const result = sut('/user/.craftory');
+
+    // Assert
+    expect(result).toBe('/user/.craftory-runs');
+  });
+});
```

Run `npx vitest run test/home.test.ts`. One test fails with `TypeError: sut is not a function`,
7 pass.

**GREEN 1.** Same command: 8 passed.

```diff
diff --git a/src/home.ts b/src/home.ts
index d645115..2b00ebe 100644
--- a/src/home.ts
+++ b/src/home.ts
@@ -4,9 +4,12 @@ import { dirname, join } from 'node:path';
 const GIT_ENTRY = '.git';
 const OWNER_ONLY_DIR = 0o700;
 const JOURNAL_FILE = 'journal';
+const RUNS_SUFFIX = '-runs';
 
 export const journalPath = (home: string): string => join(home, JOURNAL_FILE);
 
+export const runsPath = (home: string): string => `${home}${RUNS_SUFFIX}`;
+
 const holdsGitEntry = (dir: string): boolean =>
   lstatSync(join(dir, GIT_ENTRY), { throwIfNoEntry: false }) !== undefined;
 
```

**RED 2: `readStatus`.**

```diff
diff --git a/test/state-dir.test.ts b/test/state-dir.test.ts
index bff963d..be5dcfe 100644
--- a/test/state-dir.test.ts
+++ b/test/state-dir.test.ts
@@ -9,7 +9,7 @@ import {
 import { tmpdir } from 'node:os';
 import { basename, dirname, join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it } from 'vitest';
-import { createStateDir, holdsStatus } from '../src/state-dir.ts';
+import { createStateDir, holdsStatus, readStatus } from '../src/state-dir.ts';
 
 const OWNER_ONLY_MODE = 0o700;
 const PERMISSION_BITS = 0o777;
@@ -137,4 +137,19 @@ describe('state dir', () => {
       );
     });
   });
+
+  describe('readStatus', () => {
+    it('Given a state dir with a status file, When it is read, Then its content is returned as written', () => {
+      // Arrange
+      const sut = readStatus;
+      const stateDir = createStateDir(parent);
+      writeFileSync(join(stateDir, 'status'), 'BLOCKED build: é\n');
+
+      // Act
+      const result = sut(stateDir);
+
+      // Assert
+      expect(result).toBe('BLOCKED build: é\n');
+    });
+  });
 });
```

Run `npx vitest run test/state-dir.test.ts`. One test fails with `TypeError: sut is not a
function`, 9 pass.

**GREEN 2.** Same command: 10 passed.

```diff
diff --git a/src/state-dir.ts b/src/state-dir.ts
index 93165c3..4bbef5d 100644
--- a/src/state-dir.ts
+++ b/src/state-dir.ts
@@ -1,4 +1,4 @@
-import { lstatSync, mkdtempSync } from 'node:fs';
+import { lstatSync, mkdtempSync, readFileSync } from 'node:fs';
 import { join } from 'node:path';
 
 const RUN_DIR_PREFIX = 'run-';
@@ -10,3 +10,6 @@ export const createStateDir = (parent: string): string =>
 export const holdsStatus = (stateDir: string): boolean =>
   lstatSync(join(stateDir, STATUS_FILE), { throwIfNoEntry: false }) !==
   undefined;
+
+export const readStatus = (stateDir: string): string =>
+  readFileSync(join(stateDir, STATUS_FILE), 'utf8');
```

**RED 3: the wait.** Create `test/start.test.ts`:

```ts
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readJournal } from '../src/journal.ts';
import { type Start, start } from '../src/start.ts';
import { stubClaude } from './claude.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const URL = 'https://example.test/toy/pull/1';
const POLL_MS = 1000;

describe('start', () => {
  let root: string;
  let home: string;
  let run: Start;

  const journal = () => readJournal(join(home, 'journal'));
  const kinds = () => journal().map(({ kind }) => kind);
  const runs = () => readdirSync(join(root, 'home-runs'));
  const stateDir = () => join(root, 'home-runs', runs()[0] ?? '');
  const writeStatus = (content: string) =>
    writeFileSync(join(stateDir(), 'status'), content);
  const nextPoll = () => vi.advanceTimersByTimeAsync(POLL_MS);

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, 'home');
    const checkout = join(root, 'checkout');
    mkdirSync(home);
    mkdirSync(checkout);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    run = {
      claude: stubClaude(root, 'ok', FULL_ID),
      home,
      project: {
        name: 'toy',
        path: checkout,
        backlog: 'BACKLOG.md',
        engine: 'craft',
        channel: 'remote-control',
        policy: { push: 'always' },
      },
      item: 'T-001',
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('Given polls with no status, When the status is written at last, Then the run ends there and each transition is journaled', async () => {
    // Arrange
    const sut = start;

    // Act
    const ended = sut(run);
    for (const _poll of [1, 2, 3]) {
      await nextPoll();
      expect(kinds()).toEqual(['launch', 'session']);
      expect(vi.getTimerCount()).toBe(1);
    }
    writeStatus(`FINISHED ${URL}\n`);
    await vi.advanceTimersByTimeAsync(POLL_MS - 1);
    expect(kinds()).toEqual(['launch', 'session']);
    await vi.advanceTimersByTimeAsync(1);
    await ended;

    // Assert
    expect(journal()).toEqual([
      expect.objectContaining({ kind: 'launch', stateDir: stateDir() }),
      expect.objectContaining({ kind: 'session', name: 'toy-T-001-1' }),
      expect.objectContaining({
        kind: 'status',
        status: { kind: 'finished', url: URL },
      }),
    ]);
  });
});
```

Run `npx vitest run test/start.test.ts`. The file fails: `Cannot find module '../src/start.ts'`.

**GREEN 3.** Create `src/start.ts`. Same command: 1 passed.

```ts
import { mkdirSync } from 'node:fs';
import { launchCraft } from './craft.ts';
import { journalPath, runsPath } from './home.ts';
import { appendEvent } from './journal.ts';
import type { Project } from './registry.ts';
import { createStateDir, holdsStatus, readStatus } from './state-dir.ts';
import { parseStatus } from './status.ts';

export type Start = {
  readonly claude: string;
  readonly home: string;
  readonly project: Project;
  readonly item: string;
};

const POLL_INTERVAL_MS = 1000;

const nextPoll = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

const recordEnd = (home: string, stateDir: string): void => {
  const status = parseStatus(readStatus(stateDir));
  appendEvent(journalPath(home), { kind: 'status', status });
};

const newStateDir = (home: string): string => {
  const runs = runsPath(home);
  mkdirSync(runs, { recursive: true });
  return createStateDir(runs);
};

const statusWritten = async (stateDir: string): Promise<void> => {
  while (!holdsStatus(stateDir)) await nextPoll();
};

export const start = async (run: Start): Promise<void> => {
  const { home } = run;
  const stateDir = newStateDir(home);
  launchCraft({ ...run, stateDir });
  await statusWritten(stateDir);
  recordEnd(home, stateDir);
};
```

**RED 4: a status that is not `finished`.** Append one `it.each` to `test/start.test.ts`:

```diff
diff --git a/test/start.test.ts b/test/start.test.ts
index eb3a932..49ac37b 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -84,4 +84,40 @@ describe('start', () => {
       }),
     ]);
   });
+
+  it.each([
+    {
+      content: 'BLOCKED build: tests are red\n',
+      status: { kind: 'blocked', phase: 'build', reason: 'tests are red' },
+    },
+    {
+      content: 'YIELDED reverse-text build\n',
+      status: { kind: 'yielded', runId: 'reverse-text', phase: 'build' },
+    },
+    { content: 'DONE\n', status: { kind: 'unknown', line: 'DONE' } },
+    {
+      content: 'FINISHED\n',
+      status: { kind: 'malformed', content: 'FINISHED\n' },
+    },
+  ])(
+    'Given a run that ends with $content, When its status is read, Then it is journaled and start throws it',
+    async ({ content, status }) => {
+      // Arrange
+      const sut = start;
+
+      // Act
+      const ended = sut(run);
+      const refusal = expect(ended).rejects.toThrow(
+        `the run did not finish: ${content}`,
+      );
+      writeStatus(content);
+      await nextPoll();
+      await refusal;
+
+      // Assert
+      expect(journal()).toContainEqual(
+        expect.objectContaining({ kind: 'status', status }),
+      );
+    },
+  );
 });
```

Same command. The four rows (`BLOCKED`, `YIELDED`, `DONE`, `FINISHED` with no URL) fail with
`promise resolved "undefined" instead of rejecting`: the status is journaled, and `start` returns
as if the run had finished. vitest also reports 4 unhandled errors, the same ones.

**GREEN 4.** Same command: 5 passed.

```diff
diff --git a/src/start.ts b/src/start.ts
index 7d176c3..ad1ccda 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -33,10 +33,16 @@ const statusWritten = async (stateDir: string): Promise<void> => {
   while (!holdsStatus(stateDir)) await nextPoll();
 };
 
+const refuseUnfinished = (content: string): void => {
+  if (parseStatus(content).kind !== 'finished')
+    throw new Error(`the run did not finish: ${content}`);
+};
+
 export const start = async (run: Start): Promise<void> => {
   const { home } = run;
   const stateDir = newStateDir(home);
   launchCraft({ ...run, stateDir });
   await statusWritten(stateDir);
   recordEnd(home, stateDir);
+  refuseUnfinished(readStatus(stateDir));
 };
```

**REFACTOR.** None.

### Gate

`npm test` (134 tests)

### Commit

`feat: start craft on an item and wait for its status`

## Part 3 — `start` records the run id and a missed end, and refuses while an item builds

### Context

Four files:

- `src/start.ts`: `start(run: Start): Promise<void>` keeps its signature. The private
  `recordEnd(home: string, stateDir: string): void` becomes `recordEnd(home: string): void`. New
  private `openRun(home: string): OpenRun | undefined`.
- `test/start.test.ts`: `start` is played against a session, and gains seven tests.
- `test/session.ts` (new): `endTurn(launch: readonly string[], fullId: string): void` and
  `writeStatus(launch: readonly string[], content: string): void`, where `launch` is the argument
  list the stub received.
- `test/claude-stub.ts`: a new mode `finished`. During the `--bg` call it ends a turn, then writes
  a `FINISHED` status, so `start` finds it at its first look.

It shares two files with Part 2. They are apart because together they hold 8 files and 6 cycles.

How it works:

- **An item is building when the last journal line is a `session`.** `run` is written after
  `status`, so an ended run never ends on `session`. A refused launch leaves `launch` last, so it
  blocks nothing.
- The open run's state directory is on the last `launch` line: hence `findLast`, not `find`.
- One `recordEnd` serves both ends: the run this `start` waited for, and the one it finds. It
  reads the open run from the journal.
- `status` is journaled before `recordRunId`, which can throw. The end is then recorded and the
  error still shows. No catch.
- `launch === undefined` in `openRun` serves the type.

What it builds on:

- src/craft.ts: `recordRunId(home: string, fullId: string): void`. It journals `run`, or nothing
  while the run key is absent. It throws `ENOENT` when the home has no events file, and an `Error`
  when the session has no recorded event. So every test that ends a run needs one `endTurn` first.
- src/recorder.ts: `readEvents(home: string): readonly RecordedEvent[]`.
- src/session-settings.ts: `SessionSettings` = `{ env, hooks }`. `endTurn` runs the settings' own
  Stop command through the shell, so the real recorder writes the events file.
- The transcript fixture docs/probes/PB7/transcript-run-key.jsonl holds the run key
  `reverse-text`. Read it, never edit it.
- test/claude.ts: `stubClaude(root, mode, fullId)`, and `calls(root): readonly Call[]`, one entry
  per call. A launch makes two calls: `--bg`, then `agents`. Hence `calls(root)[0]` for the first
  launch and `calls(root).at(-2)` for the last one.

Traps:

- **`stubClaude` writes one file per directory.** A second call replaces the first stub, whatever
  path a test kept. Set the mode just before each launch.
- After an `await sut(...)` in the mode `ok`, nothing writes a status and the test hangs. Use
  `finished`, or keep the promise and move the time.
- The building test ends its first run before it returns, so no promise is left pending.

Surface: no new export in `src`. The test helpers are internal.

### TDD steps

**RED 1: turn ends, and the run id.** Create `test/session.ts`:

```ts
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SessionSettings } from '../src/session-settings.ts';

const TRANSCRIPT = join(
  import.meta.dirname,
  '..',
  'docs',
  'probes',
  'PB7',
  'transcript-run-key.jsonl',
);

const settingsIn = (launch: readonly string[]): SessionSettings =>
  JSON.parse(launch[launch.indexOf('--settings') + 1] ?? '');

export const endTurn = (launch: readonly string[], fullId: string): void => {
  const payload = {
    session_id: fullId,
    transcript_path: TRANSCRIPT,
    hook_event_name: 'Stop',
  };
  for (const { hooks } of settingsIn(launch).hooks.Stop ?? [])
    for (const { command } of hooks)
      execFileSync('/bin/sh', ['-c', command], {
        input: JSON.stringify(payload),
      });
};

export const writeStatus = (
  launch: readonly string[],
  content: string,
): void => {
  const stateDir = settingsIn(launch).env.CRAFT_DRIVER_STATE ?? '';
  writeFileSync(join(stateDir, 'status'), content);
};
```

Edit `test/start.test.ts`. The local `writeStatus` leaves for the one of `test/session.ts`:

```diff
diff --git a/test/start.test.ts b/test/start.test.ts
index 49ac37b..2609c8a 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -4,14 +4,15 @@ import {
   readdirSync,
   realpathSync,
   rmSync,
-  writeFileSync,
 } from 'node:fs';
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { readJournal } from '../src/journal.ts';
+import { readEvents } from '../src/recorder.ts';
 import { type Start, start } from '../src/start.ts';
-import { stubClaude } from './claude.ts';
+import { calls, stubClaude } from './claude.ts';
+import { endTurn, writeStatus } from './session.ts';
 
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
 const URL = 'https://example.test/toy/pull/1';
@@ -24,10 +25,8 @@ describe('start', () => {
 
   const journal = () => readJournal(join(home, 'journal'));
   const kinds = () => journal().map(({ kind }) => kind);
+  const launchArgs = () => calls(root)[0]?.args ?? [];
   const runs = () => readdirSync(join(root, 'home-runs'));
-  const stateDir = () => join(root, 'home-runs', runs()[0] ?? '');
-  const writeStatus = (content: string) =>
-    writeFileSync(join(stateDir(), 'status'), content);
   const nextPoll = () => vi.advanceTimersByTimeAsync(POLL_MS);
 
   beforeEach(() => {
@@ -57,18 +56,20 @@ describe('start', () => {
     rmSync(root, { recursive: true, force: true });
   });
 
-  it('Given polls with no status, When the status is written at last, Then the run ends there and each transition is journaled', async () => {
+  it('Given turn ends with no status, When the status is written at last, Then the run ends there and each transition is journaled', async () => {
     // Arrange
     const sut = start;
 
     // Act
     const ended = sut(run);
-    for (const _poll of [1, 2, 3]) {
+    for (const turn of [1, 2, 3]) {
+      endTurn(launchArgs(), FULL_ID);
       await nextPoll();
+      expect(readEvents(home)).toHaveLength(turn);
       expect(kinds()).toEqual(['launch', 'session']);
       expect(vi.getTimerCount()).toBe(1);
     }
-    writeStatus(`FINISHED ${URL}\n`);
+    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
     await vi.advanceTimersByTimeAsync(POLL_MS - 1);
     expect(kinds()).toEqual(['launch', 'session']);
     await vi.advanceTimersByTimeAsync(1);
@@ -76,12 +77,16 @@ describe('start', () => {
 
     // Assert
     expect(journal()).toEqual([
-      expect.objectContaining({ kind: 'launch', stateDir: stateDir() }),
+      expect.objectContaining({
+        kind: 'launch',
+        stateDir: join(root, 'home-runs', runs()[0] ?? ''),
+      }),
       expect.objectContaining({ kind: 'session', name: 'toy-T-001-1' }),
       expect.objectContaining({
         kind: 'status',
         status: { kind: 'finished', url: URL },
       }),
+      expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
     ]);
   });
 
@@ -110,7 +115,8 @@ describe('start', () => {
       const refusal = expect(ended).rejects.toThrow(
         `the run did not finish: ${content}`,
       );
-      writeStatus(content);
+      endTurn(launchArgs(), FULL_ID);
+      writeStatus(launchArgs(), content);
       await nextPoll();
       await refusal;
 
@@ -118,6 +124,7 @@ describe('start', () => {
       expect(journal()).toContainEqual(
         expect.objectContaining({ kind: 'status', status }),
       );
+      expect(kinds().at(-1)).toBe('run');
     },
   );
 });
```

Run `npx vitest run test/start.test.ts`. All five tests fail, since `start` never records the run
id:

- "Given turn ends with no status, …": the journal lacks its fourth event,
  `{ kind: 'run', runId: 'reverse-text' }`. The part on turn ends already holds: no hook event is
  read by the wait.
- "Given a run that ends with …" (four rows): `expected 'status' to be 'run'`.

**GREEN 1.** Same command: 5 passed.

```diff
diff --git a/src/start.ts b/src/start.ts
index ad1ccda..3fd391b 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,7 +1,7 @@
 import { mkdirSync } from 'node:fs';
-import { launchCraft } from './craft.ts';
+import { launchCraft, recordRunId } from './craft.ts';
 import { journalPath, runsPath } from './home.ts';
-import { appendEvent } from './journal.ts';
+import { appendEvent, readJournalSoFar } from './journal.ts';
 import type { Project } from './registry.ts';
 import { createStateDir, holdsStatus, readStatus } from './state-dir.ts';
 import { parseStatus } from './status.ts';
@@ -13,14 +13,31 @@ export type Start = {
   readonly item: string;
 };
 
+type OpenRun = {
+  readonly fullId: string;
+  readonly stateDir: string;
+};
+
 const POLL_INTERVAL_MS = 1000;
 
 const nextPoll = (): Promise<void> =>
   new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
 
-const recordEnd = (home: string, stateDir: string): void => {
+const openRun = (home: string): OpenRun | undefined => {
+  const events = readJournalSoFar(journalPath(home));
+  const last = events.at(-1);
+  const launch = events.findLast((event) => event.kind === 'launch');
+  if (last?.kind !== 'session' || launch === undefined) return undefined;
+  return { ...last, stateDir: launch.stateDir };
+};
+
+const recordEnd = (home: string): void => {
+  const run = openRun(home);
+  if (run === undefined) return;
+  const { fullId, stateDir } = run;
   const status = parseStatus(readStatus(stateDir));
   appendEvent(journalPath(home), { kind: 'status', status });
+  recordRunId(home, fullId);
 };
 
 const newStateDir = (home: string): string => {
@@ -43,6 +60,6 @@ export const start = async (run: Start): Promise<void> => {
   const stateDir = newStateDir(home);
   launchCraft({ ...run, stateDir });
   await statusWritten(stateDir);
-  recordEnd(home, stateDir);
+  recordEnd(home);
   refuseUnfinished(readStatus(stateDir));
 };
```

**RED 2: the run that is already there.** Add the stub's mode, then the tests:

```diff
diff --git a/test/claude-stub.ts b/test/claude-stub.ts
index 6278d8e..27e8e32 100644
--- a/test/claude-stub.ts
+++ b/test/claude-stub.ts
@@ -1,6 +1,8 @@
 import { appendFileSync } from 'node:fs';
+import { endTurn, writeStatus } from './session.ts';
 
 const [record = '', mode = '', fullId = '', ...args] = process.argv.slice(2);
+const FINISHED = 'FINISHED https://example.test/toy/pull/1\n';
 const SHORT_ID_LENGTH = 8;
 const shortId = fullId.slice(0, SHORT_ID_LENGTH);
 const INTERACTIVE_DECOY = {
@@ -61,3 +63,7 @@ if (mode === 'untrusted') {
 }
 if (args[0] === 'agents') process.stdout.write(listing());
 else if (mode !== 'silent') process.stdout.write(launched(args[2] ?? ''));
+if (mode === 'finished' && args[0] === '--bg') {
+  endTurn(args, fullId);
+  writeStatus(args, FINISHED);
+}
diff --git a/test/start.test.ts b/test/start.test.ts
index 2609c8a..59c2894 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -8,9 +8,11 @@ import {
 import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { launchCraft } from '../src/craft.ts';
 import { readJournal } from '../src/journal.ts';
 import { readEvents } from '../src/recorder.ts';
 import { type Start, start } from '../src/start.ts';
+import { createStateDir } from '../src/state-dir.ts';
 import { calls, stubClaude } from './claude.ts';
 import { endTurn, writeStatus } from './session.ts';
 
@@ -27,6 +29,7 @@ describe('start', () => {
   const kinds = () => journal().map(({ kind }) => kind);
   const launchArgs = () => calls(root)[0]?.args ?? [];
   const runs = () => readdirSync(join(root, 'home-runs'));
+  const sessions = () => kinds().filter((kind) => kind === 'session');
   const nextPoll = () => vi.advanceTimersByTimeAsync(POLL_MS);
 
   beforeEach(() => {
@@ -90,6 +93,128 @@ describe('start', () => {
     ]);
   });
 
+  it('Given an item that is building, When a second start is asked, Then it throws and nothing starts', async () => {
+    // Arrange
+    const sut = start;
+    const ended = sut(run);
+
+    // Act / Assert
+    await expect(sut({ ...run, item: 'T-002' })).rejects.toThrow(
+      `an item is building: toy-T-001-1, no status in ${join(root, 'home-runs', runs()[0] ?? '')}`,
+    );
+    expect(calls(root)).toHaveLength(2);
+    expect(kinds()).toEqual(['launch', 'session']);
+    expect(runs()).toHaveLength(1);
+
+    endTurn(launchArgs(), FULL_ID);
+    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
+    await nextPoll();
+    await ended;
+  });
+
+  it('Given a run that ended, When another item is started, Then it is launched', async () => {
+    // Arrange
+    const sut = start;
+    const claude = stubClaude(root, 'finished', FULL_ID);
+    await sut({ ...run, claude });
+
+    // Act
+    await sut({ ...run, claude, item: 'T-002' });
+
+    // Assert
+    expect(sessions()).toHaveLength(2);
+  });
+
+  describe('a run nobody waits for', () => {
+    let next: Start;
+    let missedArgs: readonly string[];
+
+    beforeEach(async () => {
+      stubClaude(root, 'finished', FULL_ID);
+      await start({ ...run, item: 'T-000' });
+      stubClaude(root, 'ok', FULL_ID);
+      const stateDir = createStateDir(join(root, 'home-runs'));
+      launchCraft({ ...run, stateDir });
+      missedArgs = calls(root).at(-2)?.args ?? [];
+      stubClaude(root, 'finished', FULL_ID);
+      next = { ...run, item: 'T-002' };
+    });
+
+    it.each([
+      {
+        content: `FINISHED ${URL}0\n`,
+        status: { kind: 'finished', url: `${URL}0` },
+      },
+      {
+        content: 'BLOCKED build: tests are red\n',
+        status: { kind: 'blocked', phase: 'build', reason: 'tests are red' },
+      },
+    ])(
+      'Given its status is $content, When another item is started, Then that end is journaled and the item is launched',
+      async ({ content, status }) => {
+        // Arrange
+        const sut = start;
+        writeStatus(missedArgs, content);
+
+        // Act
+        await sut(next);
+
+        // Assert
+        expect(journal().slice(-8)).toEqual([
+          expect.objectContaining({ kind: 'launch' }),
+          expect.objectContaining({ kind: 'session', name: 'toy-T-001-2' }),
+          expect.objectContaining({ kind: 'status', status }),
+          expect.objectContaining({ kind: 'run', runId: 'reverse-text' }),
+          expect.objectContaining({ kind: 'launch' }),
+          expect.objectContaining({ kind: 'session', name: 'toy-T-002-3' }),
+          expect.objectContaining({ kind: 'status' }),
+          expect.objectContaining({ kind: 'run' }),
+        ]);
+      },
+    );
+
+    it('Given it has no status, When another item is started, Then it throws and nothing starts', async () => {
+      // Arrange
+      const sut = start;
+
+      // Act / Assert
+      await expect(sut(next)).rejects.toThrow(
+        'an item is building: toy-T-001-2',
+      );
+      expect(sessions()).toHaveLength(2);
+      expect(runs()).toHaveLength(2);
+    });
+
+    it('Given its events are gone, When another item is started twice, Then the first throws after the status is journaled and the second launches', async () => {
+      // Arrange
+      const sut = start;
+      writeStatus(missedArgs, `FINISHED ${URL}\n`);
+      rmSync(join(home, 'events'));
+
+      // Act / Assert
+      await expect(sut(next)).rejects.toThrow('ENOENT');
+      expect(kinds().at(-1)).toBe('status');
+      expect(sessions()).toHaveLength(2);
+      await sut(next);
+      expect(sessions()).toHaveLength(3);
+    });
+  });
+
+  it('Given a launch that was refused, When the item is started again, Then it is launched', async () => {
+    // Arrange
+    const sut = start;
+    const refused = stubClaude(root, 'untrusted', FULL_ID);
+    await expect(sut({ ...run, claude: refused })).rejects.toThrow(
+      'Workspace not trusted.',
+    );
+
+    // Act
+    await sut({ ...run, claude: stubClaude(root, 'finished', FULL_ID) });
+
+    // Assert
+    expect(kinds()).toEqual(['launch', 'launch', 'session', 'status', 'run']);
+  });
+
   it.each([
     {
       content: 'BLOCKED build: tests are red\n',
```

Same command. Five tests fail, 7 pass; it takes 5 s, the timeout of the first:

- "Given an item that is building, When a second start is asked, Then it throws and nothing
  starts": `Test timed out in 5000ms`. The second `start` launches and waits.
- "Given its status is …, When another item is started, Then that end is journaled and the item is
  launched" (two rows, `FINISHED` and `BLOCKED`): the missed run has no `status` and no `run` line.
- "Given it has no status, When another item is started, Then it throws and nothing starts":
  `promise resolved "undefined" instead of rejecting`.
- "Given its events are gone, When another item is started twice, Then the first throws after the
  status is journaled and the second launches": the same message.

**GUARD 2.** Two of the new tests pass already, since nothing refuses a `start` yet. They must
still pass after GREEN 2, which adds the refusal:

- "Given a run that ended, When another item is started, Then it is launched"
- "Given a launch that was refused, When the item is started again, Then it is launched"

**GREEN 2.** Same command: 12 passed.

```diff
diff --git a/src/start.ts b/src/start.ts
index 3fd391b..6e1fafa 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -14,6 +14,7 @@ export type Start = {
 };
 
 type OpenRun = {
+  readonly name: string;
   readonly fullId: string;
   readonly stateDir: string;
 };
@@ -34,7 +35,9 @@ const openRun = (home: string): OpenRun | undefined => {
 const recordEnd = (home: string): void => {
   const run = openRun(home);
   if (run === undefined) return;
-  const { fullId, stateDir } = run;
+  const { name, fullId, stateDir } = run;
+  if (!holdsStatus(stateDir))
+    throw new Error(`an item is building: ${name}, no status in ${stateDir}`);
   const status = parseStatus(readStatus(stateDir));
   appendEvent(journalPath(home), { kind: 'status', status });
   recordRunId(home, fullId);
@@ -57,6 +60,7 @@ const refuseUnfinished = (content: string): void => {
 
 export const start = async (run: Start): Promise<void> => {
   const { home } = run;
+  recordEnd(home);
   const stateDir = newStateDir(home);
   launchCraft({ ...run, stateDir });
   await statusWritten(stateDir);
```

**REFACTOR.** None: `start` has 8 lines.

### Gate

`npm test` (141 tests)

### Commit

`feat: record a missed end and refuse a start while an item builds`

## Part 4 — The `craftory` bin, with `init` and `start`

### Context

Five files:

- `src/cli.ts` (new): `Invocation` = `{ args, claude, directory, userHome }`, all required, and
  `craftory(invocation: Invocation): Promise<void>`.
- `test/cli.test.ts` (new).
- `craftory.ts` (new, at the root, mode 755): a shebang and one call. No logic.
- `package.json`: the `bin` field.
- `test/package-manifest.test.ts`: one test on it.

What it builds on:

- src/init.ts: `init(home: string, project: Project): void` opens the home and registers;
  `linesToCommit(project: Project): readonly string[]`, empty when the checkout has its manifest.
- src/registry.ts: `readProjects(home: string): readonly Project[]`, empty when none. `Project` =
  `{ name, path, backlog, prd?, engine, config?, channel, policy }`.
- src/start.ts: `start(run: Start): Promise<void>`, with `Start` =
  `{ claude, home, project, item }`.
- test/claude.ts: `stubClaude` and `calls`. The mode `finished` (Part 3) ends the run at the first
  look, so these tests need no fake clock.

Behaviour to keep:

- The home is `.craftory` in `userHome`. Tests give the temp directory as `userHome`.
- `init` flags, all optional: name (the directory's name), path (the current directory, stored
  absolute), backlog (BACKLOG.md), prd, engine (craft), config, channel (remote-control), policy
  (repeated, action=verdict).
- `start` takes one item, and the project whose path equals the current directory. With two names
  there, the last registered: `findLast`.
- Errors are thrown, never caught: Node prints them and exits 1.

Traps:

- **`craftory.ts` is committed with mode 755.** The diff below carries the mode; if you create the
  file another way, run `chmod 755 craftory.ts` before you stage it.
- `await` stays in the entry, and its test runs it with `HOME` and `PATH` both set to the temp
  directory and nothing else in the environment. Never add the real `PATH`: the entry would find
  the real `claude`. The stub file is named claude, so the `PATH` finds it.
- `exactOptionalPropertyTypes` is on. The rest `...settled` leaves an absent flag absent; do not
  write `prd: values.prd`.
- `console.log` is spied and silenced in `beforeEach`.
- The temp root goes through `realpathSync`: on macOS the temp directory is a symlink, and
  `process.cwd()` in the spawned entry is the physical path.

Surface: `craftory` and `Invocation` are internal exports. The public surface is the command. Its
one gate is `bin` in `package.json`, held by `test/package-manifest.test.ts`. There is no README.

### TDD steps

**RED 1: `init`.** Create `test/cli.test.ts`:

```ts
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftory } from '../src/cli.ts';
import { readProjects } from '../src/registry.ts';
import { stubClaude } from './claude.ts';

const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
const DECLARATION = [
  '.claude/workflow.md',
  '---',
  'backlog:',
  '  source: file',
  '  ref: BACKLOG.md',
  '---',
];

describe('craftory', () => {
  let root: string;
  let home: string;
  let checkout: string;
  let print: ReturnType<typeof vi.spyOn>;

  const invoke = (...args: readonly string[]): Promise<void> =>
    craftory({
      args,
      claude: stubClaude(root, 'finished', FULL_ID),
      directory: checkout,
      userHome: root,
    });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
    home = join(root, '.craftory');
    checkout = join(root, 'toy');
    mkdirSync(checkout);
    print = vi.spyOn(console, 'log').mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  describe('init', () => {
    it('Given a checkout and no flag, When it is initialised, Then it is registered with the defaults and the lines to commit are printed', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut('init');

      // Assert
      expect(readProjects(home)).toEqual([
        {
          name: 'toy',
          path: checkout,
          backlog: 'BACKLOG.md',
          engine: 'craft',
          channel: 'remote-control',
          policy: {},
        },
      ]);
      expect(print.mock.calls).toEqual(DECLARATION.map((line) => [line]));
    });

    it('Given every flag, When a project is initialised, Then the record holds them and its path is absolute', async () => {
      // Arrange
      const sut = invoke;

      // Act
      await sut(
        ...['init', '--name', 'other', '--path', '../elsewhere'],
        ...['--backlog', 'TODO.md', '--prd', 'PRD.md', '--engine', 'plain'],
        ...['--config', 'cheap', '--channel', 'slack'],
        ...['--policy', 'push=always', '--policy', 'external-send=never'],
      );

      // Assert
      expect(readProjects(home)).toEqual([
        {
          name: 'other',
          path: join(root, 'elsewhere'),
          backlog: 'TODO.md',
          prd: 'PRD.md',
          engine: 'plain',
          config: 'cheap',
          channel: 'slack',
          policy: { push: 'always', 'external-send': 'never' },
        },
      ]);
    });

    it.each(['push', 'push=', '=always', 'push=always=never'])(
      'Given the policy %s, When a project is initialised, Then it throws and registers nothing',
      async (policy) => {
        // Arrange
        const sut = invoke;

        // Act / Assert
        await expect(sut('init', '--policy', policy)).rejects.toThrow(
          `not an <action>=<verdict> policy: ${policy}`,
        );
        expect(readdirSync(root)).not.toContain('.craftory');
      },
    );
  });
});
```

Run `npx vitest run test/cli.test.ts`. The file fails: `Cannot find module '../src/cli.ts'`.

**GREEN 1.** Create `src/cli.ts`. Same command: 6 passed.

```ts
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { init, linesToCommit } from './init.ts';
import type { Project } from './registry.ts';

export type Invocation = {
  readonly args: readonly string[];
  readonly claude: string;
  readonly directory: string;
  readonly userHome: string;
};

const HOME_DIRECTORY = '.craftory';
const PROJECT_OPTIONS = {
  name: { type: 'string' },
  path: { type: 'string', default: '.' },
  backlog: { type: 'string', default: 'BACKLOG.md' },
  prd: { type: 'string' },
  engine: { type: 'string', default: 'craft' },
  config: { type: 'string' },
  channel: { type: 'string', default: 'remote-control' },
  policy: { type: 'string', multiple: true },
} as const;
const APPROVAL_SEPARATOR = '=';
const APPROVAL = /^[^=]+=[^=]+$/;

const approvalOf = (entry: string): readonly [string, string] => {
  if (!APPROVAL.test(entry))
    throw new Error(`not an <action>=<verdict> policy: ${entry}`);
  const index = entry.indexOf(APPROVAL_SEPARATOR);
  return [entry.slice(0, index), entry.slice(index + 1)];
};

const projectFrom = (args: readonly string[], directory: string): Project => {
  const { values } = parseArgs({ args: [...args], options: PROJECT_OPTIONS });
  const { name, path, policy = [], ...settled } = values;
  const checkout = resolve(directory, path);
  return {
    name: name ?? basename(checkout),
    path: checkout,
    ...settled,
    policy: Object.fromEntries(policy.map(approvalOf)),
  };
};

const runInit = (home: string, project: Project): void => {
  init(home, project);
  for (const line of linesToCommit(project)) console.log(line);
};

export const craftory = async (invocation: Invocation): Promise<void> => {
  const { directory, userHome } = invocation;
  const home = join(userHome, HOME_DIRECTORY);
  const [command, ...args] = invocation.args;
  if (command === 'init') return runInit(home, projectFrom(args, directory));
};
```

**RED 2: `start`.**

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index dccb166..71f69cb 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -10,7 +10,7 @@ import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { craftory } from '../src/cli.ts';
 import { readProjects } from '../src/registry.ts';
-import { stubClaude } from './claude.ts';
+import { calls, stubClaude } from './claude.ts';
 
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
 const DECLARATION = [
@@ -112,4 +112,45 @@ describe('craftory', () => {
       },
     );
   });
+
+  describe('start', () => {
+    it('Given two registered projects, When an item is started in the directory of one, Then craft is launched on it there', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut('init');
+      await sut('init', '--name', 'elsewhere', '--path', root);
+
+      // Act
+      await sut('start', 'T-001');
+
+      // Assert
+      const [launch] = calls(root);
+      expect(launch?.cwd).toBe(checkout);
+      expect(launch?.args.at(-1)).toBe('/craft:run T-001');
+    });
+
+    it('Given one directory registered under two names, When an item is started there, Then the name registered last is used', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut('init');
+      await sut('init', '--name', 'cheap', '--config', 'cheap');
+
+      // Act
+      await sut('start', 'T-001');
+
+      // Assert
+      expect(calls(root)[0]?.args).toContain('cheap-T-001-1');
+    });
+
+    it('Given only the parent directory is registered, When an item is started, Then it throws and names the directory', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut('init', '--path', root);
+
+      // Act / Assert
+      await expect(sut('start', 'T-001')).rejects.toThrow(
+        `no project is registered at ${checkout}`,
+      );
+    });
+  });
 });
```

Same command. Three tests fail, 6 pass:

- "Given two registered projects, …" and "Given one directory registered under two names, …":
  `ENOENT` on the stub's record file, `calls`. Nothing was launched.
- "Given only the parent directory is registered, …": `promise resolved "undefined" instead of
  rejecting`.

**GREEN 2.** Same command: 9 passed.

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 9314125..ca8e801 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -1,7 +1,8 @@
 import { basename, join, resolve } from 'node:path';
 import { parseArgs } from 'node:util';
 import { init, linesToCommit } from './init.ts';
-import type { Project } from './registry.ts';
+import { type Project, readProjects } from './registry.ts';
+import { start } from './start.ts';
 
 export type Invocation = {
   readonly args: readonly string[];
@@ -43,14 +44,25 @@ const projectFrom = (args: readonly string[], directory: string): Project => {
   };
 };
 
+const projectAt = (home: string, directory: string): Project => {
+  const project = readProjects(home).findLast(({ path }) => path === directory);
+  if (project === undefined)
+    throw new Error(`no project is registered at ${directory}`);
+  return project;
+};
+
 const runInit = (home: string, project: Project): void => {
   init(home, project);
   for (const line of linesToCommit(project)) console.log(line);
 };
 
 export const craftory = async (invocation: Invocation): Promise<void> => {
-  const { directory, userHome } = invocation;
+  const { claude, directory, userHome } = invocation;
   const home = join(userHome, HOME_DIRECTORY);
   const [command, ...args] = invocation.args;
   if (command === 'init') return runInit(home, projectFrom(args, directory));
+  if (command === 'start') {
+    const [item = ''] = args;
+    return start({ claude, home, project: projectAt(home, directory), item });
+  }
 };
```

**RED 3: the usage.**

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 71f69cb..54b33f6 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -153,4 +153,20 @@ describe('craftory', () => {
       );
     });
   });
+
+  it.each([
+    [[]],
+    [['begin', 'T-001']],
+    [['start']],
+    [['start', 'toy', 'T-001']],
+  ])(
+    'Given the arguments %j, When craftory runs, Then it throws its usage',
+    async (args) => {
+      // Arrange
+      const sut = invoke;
+
+      // Act / Assert
+      await expect(sut(...args)).rejects.toThrow('usage: craftory init');
+    },
+  );
 });
```

Same command. The four rows fail, 9 pass:

- `[]` and `["begin","T-001"]`: `promise resolved "undefined" instead of rejecting`.
- `["start"]` and `["start","toy","T-001"]`: the error is `no project is registered at …`, not the
  usage. The arguments are not checked.

**GREEN 3.** Same command: 13 passed.

```diff
diff --git a/src/cli.ts b/src/cli.ts
index ca8e801..7bb01ef 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -12,6 +12,13 @@ export type Invocation = {
 };
 
 const HOME_DIRECTORY = '.craftory';
+const LINE_END = '\n';
+const USAGE = [
+  'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
+  '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
+  '                     [--policy <action>=<verdict>]...',
+  '       craftory start <item>',
+].join(LINE_END);
 const PROJECT_OPTIONS = {
   name: { type: 'string' },
   path: { type: 'string', default: '.' },
@@ -51,6 +58,16 @@ const projectAt = (home: string, directory: string): Project => {
   return project;
 };
 
+const itemFrom = (args: readonly string[]): string => {
+  const { positionals } = parseArgs({
+    args: [...args],
+    allowPositionals: true,
+  });
+  const [item, ...others] = positionals;
+  if (!item || others.length > 0) throw new Error(USAGE);
+  return item;
+};
+
 const runInit = (home: string, project: Project): void => {
   init(home, project);
   for (const line of linesToCommit(project)) console.log(line);
@@ -62,7 +79,8 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
   const [command, ...args] = invocation.args;
   if (command === 'init') return runInit(home, projectFrom(args, directory));
   if (command === 'start') {
-    const [item = ''] = args;
+    const item = itemFrom(args);
     return start({ claude, home, project: projectAt(home, directory), item });
   }
+  throw new Error(USAGE);
 };
```

**RED 4: the entry and the `bin` field.**

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 54b33f6..4213152 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -1,3 +1,4 @@
+import { execFileSync } from 'node:child_process';
 import {
   mkdirSync,
   mkdtempSync,
@@ -9,9 +10,11 @@ import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { craftory } from '../src/cli.ts';
+import { readJournal } from '../src/journal.ts';
 import { readProjects } from '../src/registry.ts';
 import { calls, stubClaude } from './claude.ts';
 
+const ENTRY = join(import.meta.dirname, '..', 'craftory.ts');
 const FULL_ID = '92888960-5d0c-4b7e-9f43-0c7a3f1f5b11';
 const DECLARATION = [
   '.claude/workflow.md',
@@ -169,4 +172,28 @@ describe('craftory', () => {
       await expect(sut(...args)).rejects.toThrow('usage: craftory init');
     },
   );
+
+  it('Given a shell, When the entry initialises a project then starts an item, Then the run is journaled to its end', () => {
+    // Arrange
+    const sut = (...args: readonly string[]): string =>
+      execFileSync(process.execPath, [ENTRY, ...args], {
+        cwd: checkout,
+        encoding: 'utf8',
+        env: { HOME: root, PATH: root },
+      });
+    stubClaude(root, 'finished', FULL_ID);
+
+    // Act
+    const printed = sut('init');
+    sut('start', 'T-001');
+
+    // Assert
+    expect(printed).toBe(`${DECLARATION.join('\n')}\n`);
+    expect(readJournal(join(home, 'journal')).map(({ kind }) => kind)).toEqual([
+      'launch',
+      'session',
+      'status',
+      'run',
+    ]);
+  });
 });
diff --git a/test/package-manifest.test.ts b/test/package-manifest.test.ts
index 59f78fe..2c39aa2 100644
--- a/test/package-manifest.test.ts
+++ b/test/package-manifest.test.ts
@@ -11,4 +11,12 @@ describe('package manifest', () => {
 
     expect(nodeRange).toBe(CRAFT_NODE_RANGE);
   });
+
+  it('Given the package manifest, When its bin is read, Then craftory is the entry at the root', () => {
+    const sut = manifest;
+
+    const bin = sut.bin;
+
+    expect(bin).toEqual({ craftory: 'craftory.ts' });
+  });
 });
```

Run `npx vitest run test/cli.test.ts test/package-manifest.test.ts`. Two tests fail, 14 pass:

- "Given a shell, When the entry initialises a project then starts an item, Then the run is
  journaled to its end": `Cannot find module` on `craftory.ts`.
- "Given the package manifest, When its bin is read, Then craftory is the entry at the root":
  `expected undefined to deeply equal { craftory: 'craftory.ts' }`.

**GREEN 4.** Same command: 16 passed.

```diff
diff --git a/craftory.ts b/craftory.ts
new file mode 100755
index 0000000..96366e5
--- /dev/null
+++ b/craftory.ts
@@ -0,0 +1,12 @@
+#!/usr/bin/env node
+import { homedir } from 'node:os';
+import { craftory } from './src/cli.ts';
+
+const FIRST_ARGUMENT = 2;
+
+await craftory({
+  args: process.argv.slice(FIRST_ARGUMENT),
+  claude: 'claude',
+  directory: process.cwd(),
+  userHome: homedir(),
+});
diff --git a/package.json b/package.json
index b8b30c8..cc7e8e6 100644
--- a/package.json
+++ b/package.json
@@ -4,6 +4,9 @@
   "description": "Keeps a project's build going until its backlog is done.",
   "private": true,
   "type": "module",
+  "bin": {
+    "craftory": "craftory.ts"
+  },
   "engines": {
     "node": "^22.18 || >=24.2"
   },
```

**REFACTOR.** None.

### Gate

`npm test` (156 tests). After the commit, `git ls-files -s craftory.ts` starts with `100755`.

### Commit

`feat: add the craftory bin with init and start`
