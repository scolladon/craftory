# Plan — scope-ledger-accept-park

> Source: design doc `docs/design/scope-ledger-accept-park.md` · Rulings `R-081, R-082, R-083, R-084, R-085, R-086`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, in order, in one working tree. Each part leaves `npm test` green.

```
Part 1  the two order events; an order does not end a run   3 files   179 tests   R5
Part 2  standing, open items, craftory accept and park      4 files   195 tests   R1 to R4

~/toy $ craftory accept T-001
  src/cli.ts      project registered at ~/toy → path                               Part 2
  src/journal.ts  {"kind":"accept","path":"<toy>","item":"T-001","at":…}           Part 1
  src/scope.ts    events + path + items ──► T-001 accepted, open; M5 proposed      Part 2
```

Every block below was applied step by step in a throwaway copy. Each RED reason is the one observed.
Coverage is 100 % after each part.

Rules for both parts:

- Do the steps in order. Run the test command at each RED and see the stated failure before the GREEN.
- Copy the code as written. A `ts` block is a whole new file. A `diff` block is against the tree as
  the previous step left it.
- At a RED the type check can fail too. The gate runs only at the end of the part.
- No backlog, ruling or probe number as a reference in code, comments or test titles. Ids as fixture
  data are fine.
- No suppression comment. Tests are Given/When/Then, Arrange/Act/Assert, `sut`.
- Do not run `craftory.ts` by hand: it would use your real home.
- In git commands, write literal paths, never shell variables: a hook refuses them. Stage the part's
  files by name. The commit is one line, with no body and no trailer.
- The package is private, with no barrel, no API report and no README. Every new export is internal.
  The one surface is the usage text, in Part 2.
- Do not build a scheduler, a confirmation of `accept`, or a list command.

## Decision candidates

None. The rulings above settle C1 to C6 of the design.

## Part 1 — An order does not end a run

### Context

- `src/journal.ts`: the union `Transition` gains the member `accept` | `park`, with `path` and
  `item`. `appendEvent(journal: string, transition: Transition): void` does not change.
- `src/start.ts`: `openRun(home: string): OpenRun | undefined` (private). Today it takes
  `events.at(-1)` and says that an item builds only when that event is a `session`. An order appended
  after the `session` hides the run: `recordEnd` then journals no status and refuses no second
  `start`. It must take the last `session` or `status` event. TypeScript infers the narrowing from
  the predicate, so `{ ...last, stateDir }` still compiles; no cast, no type guard to write.
- `test/start.test.ts`: `describe('start')` has `run`, `kinds()`, `runs()`, `launchArgs()`,
  `nextPoll()`, and `endTurn` / `writeStatus` from test/session.ts. Timers are fake. `start` runs up
  to its first poll before it returns its promise, so the `session` event is there when the test
  appends the order. A test that leaves a `start` pending must end it.

`src/session-host.ts` and `src/craft.ts` need no change: neither reads the last line.

### TDD steps

Test command: `npx vitest run test/start.test.ts`.

**RED 1 — an order while an item builds.** Two tests and one helper.

```diff
diff --git a/test/start.test.ts b/test/start.test.ts
index 7aa4cd8..5cb9402 100644
--- a/test/start.test.ts
+++ b/test/start.test.ts
@@ -9,7 +9,7 @@ import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { launchCraft } from '../src/craft.ts';
-import { readJournal } from '../src/journal.ts';
+import { appendEvent, readJournal } from '../src/journal.ts';
 import { readEvents } from '../src/recorder.ts';
 import { type Start, start } from '../src/start.ts';
 import { createStateDir } from '../src/state-dir.ts';
@@ -31,6 +31,12 @@ describe('start', () => {
   const runs = () => readdirSync(join(root, 'home-runs'));
   const sessions = () => kinds().filter((kind) => kind === 'session');
   const nextPoll = () => vi.advanceTimersByTimeAsync(POLL_MS);
+  const acceptAnother = () =>
+    appendEvent(join(home, 'journal'), {
+      kind: 'accept',
+      path: run.project.path,
+      item: 'T-002',
+    });
 
   beforeEach(() => {
     root = realpathSync(mkdtempSync(join(tmpdir(), 'craftory-test-')));
@@ -120,6 +126,41 @@ describe('start', () => {
     },
   );
 
+  it('Given an item accepted while another builds, When the status is written, Then the end of the run is journaled', async () => {
+    // Arrange
+    const sut = start;
+
+    // Act
+    const ended = sut(run);
+    acceptAnother();
+    endTurn(launchArgs(), FULL_ID);
+    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
+    await nextPoll();
+    await ended;
+
+    // Assert
+    expect(kinds()).toEqual(['launch', 'session', 'accept', 'status', 'run']);
+  });
+
+  it('Given an item accepted while another builds, When it is started, Then it throws and nothing starts', async () => {
+    // Arrange
+    const sut = start;
+    const ended = sut(run);
+    acceptAnother();
+
+    // Act / Assert
+    await expect(sut({ ...run, item: 'T-002' })).rejects.toThrow(
+      'an item is building: toy-T-001-1',
+    );
+    expect(kinds()).toEqual(['launch', 'session', 'accept']);
+    expect(runs()).toHaveLength(1);
+
+    endTurn(launchArgs(), FULL_ID);
+    writeStatus(launchArgs(), `FINISHED ${URL}\n`);
+    await nextPoll();
+    await ended;
+  });
+
   it('Given a run that ended, When another item is started, Then it is launched', async () => {
     // Arrange
     const sut = start;
```

2 failed, 13 passed. `src/start.ts` reads the `accept` event as the end of the run:

- the status test: `expected [ 'launch', 'session', 'accept' ] to deeply equal [ 'launch', 'session',
  'accept', …(2) ]`, since no status is journaled;
- the second start: `Test timed out in 5000ms`, since a second session is launched and waited for,
  where it must throw.

**GREEN 1.** 15 passed.

```diff
diff --git a/src/journal.ts b/src/journal.ts
index 6b12cb4..3f7f9e2 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -16,7 +16,12 @@ export type Transition =
       readonly fullId: string;
     }
   | { readonly kind: 'run'; readonly runId: string }
-  | { readonly kind: 'status'; readonly status: Status };
+  | { readonly kind: 'status'; readonly status: Status }
+  | {
+      readonly kind: 'accept' | 'park';
+      readonly path: string;
+      readonly item: string;
+    };
 
 export type JournalEvent = Transition & { readonly at: string };
 
diff --git a/src/start.ts b/src/start.ts
index 6e1fafa..9a0d073 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -26,7 +26,9 @@ const nextPoll = (): Promise<void> =>
 
 const openRun = (home: string): OpenRun | undefined => {
   const events = readJournalSoFar(journalPath(home));
-  const last = events.at(-1);
+  const last = events.findLast(
+    (event) => event.kind === 'session' || event.kind === 'status',
+  );
   const launch = events.findLast((event) => event.kind === 'launch');
   if (last?.kind !== 'session' || launch === undefined) return undefined;
   return { ...last, stateDir: launch.stateDir };
```

**GUARD.** The existing tests of `test/start.test.ts` stay as they are and pass before and after:
`start` never wrote an event between a `session` and its `status`, so both reads agree there.

**REFACTOR.** None.

### Gate

```
npm test
npx stryker run --mutate src/start.ts,src/journal.ts
```

179 tests pass. One mutant survives, on a line this part does not change:
`launch === undefined` → `false` in `openRun`. None in the changed lines.

### Commit

`fix(start): keep an item building when an order is journaled`

## Part 2 — The scope ledger and its two commands

### Context

- `src/scope.ts` (new): the type `Standing` and two pure queries, `standingOf(events, path, id)` and
  `openItems(events, path, items)`. All internal. Only tests call `openItems` for now: the scheduler
  comes later. No tool here refuses an unused export.
- `test/scope.test.ts` (new).
- `src/cli.ts`: `craftory(invocation)` gains one branch, `USAGE` two lines above
  `craftory backlog lint`. It reuses `itemFrom(args)`, which throws the usage unless it gets exactly
  one item, and `projectAt(home, directory)`, which throws `no project is registered at <dir>`. Take
  the item first: the usage is thrown in any directory.
- `test/cli.test.ts`: has `invoke(...args)`, `home`, `checkout`, `root`, the spy `print` on
  `console.log`, and the usage table near the end.

Used as they are: `journalPath(home)` of src/home.ts, `appendEvent` and `JournalEvent` of
src/journal.ts (its `accept` | `park` member comes from Part 1), `Item` and `readItems(text)` of
src/backlog.ts.

What the code must hold:

- The last order on the item in that project decides. No order: `proposed`.
- `standingOf` does not know the checkbox. `openItems` keeps the accepted, unticked items, in the
  order of the file.
- An unknown or a ticked id is journaled as it is: no check, no fetch, no message.

### TDD steps

**RED 1 — the standing of an item.** New file `test/scope.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { JournalEvent } from '../src/journal.ts';
import { standingOf } from '../src/scope.ts';

const TOY = '/work/toy';

const order = (
  kind: 'accept' | 'park',
  item: string,
  path = TOY,
): JournalEvent => ({ kind, path, item, at: '2026-01-01T00:00:00.000Z' });

const accept = order('accept', 'T-001');
const park = order('park', 'T-001');

describe('standingOf', () => {
  it.each([
    { given: 'no order', events: [], standing: 'proposed' },
    { given: 'an accept', events: [accept], standing: 'accepted' },
    { given: 'a park', events: [park], standing: 'parked' },
    {
      given: 'an accept then a park',
      events: [accept, park],
      standing: 'parked',
    },
    {
      given: 'a park then an accept',
      events: [park, accept],
      standing: 'accepted',
    },
    { given: 'two accepts', events: [accept, accept], standing: 'accepted' },
    {
      given: 'an accept, then a park of another item',
      events: [accept, order('park', 'T-002')],
      standing: 'accepted',
    },
    {
      given: 'an accept, then a park in another project',
      events: [accept, order('park', 'T-001', '/work/other')],
      standing: 'accepted',
    },
  ])(
    'Given $given, When its standing is asked, Then the item is $standing',
    ({ events, standing }) => {
      // Arrange
      const sut = standingOf;

      // Act
      const result = sut(events, TOY, 'T-001');

      // Assert
      expect(result).toBe(standing);
    },
  );
});
```

Run `npx vitest run test/scope.test.ts`. The file fails to load: `Cannot find module '../src/scope.ts'`.

**GREEN 1.** New file `src/scope.ts`. 8 passed.

```ts
import type { JournalEvent } from './journal.ts';

export type Standing = 'accepted' | 'parked' | 'proposed';

export const standingOf = (
  events: readonly JournalEvent[],
  path: string,
  id: string,
): Standing => {
  const order = events.findLast(
    (event) =>
      (event.kind === 'accept' || event.kind === 'park') &&
      event.path === path &&
      event.item === id,
  );
  if (order?.kind === 'accept') return 'accepted';
  if (order?.kind === 'park') return 'parked';
  return 'proposed';
};
```

**RED 2 — the open items.**

```diff
diff --git a/test/scope.test.ts b/test/scope.test.ts
index ab65e48..6406487 100644
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -1,7 +1,11 @@
+import { readFileSync } from 'node:fs';
+import { join } from 'node:path';
 import { describe, expect, it } from 'vitest';
+import { readItems } from '../src/backlog.ts';
 import type { JournalEvent } from '../src/journal.ts';
-import { standingOf } from '../src/scope.ts';
+import { openItems, standingOf } from '../src/scope.ts';
 
+const OWN_BACKLOG = join(import.meta.dirname, '..', 'BACKLOG.md');
 const TOY = '/work/toy';
 
 const order = (
@@ -53,3 +57,45 @@ describe('standingOf', () => {
     },
   );
 });
+
+describe('openItems', () => {
+  it('Given items of every standing, When the open ones are asked, Then the accepted and unticked ones are given in the order of the file', () => {
+    // Arrange
+    const sut = openItems;
+    const items = readItems(
+      [
+        '- [x] **T-000** Accepted and ticked',
+        '- [ ] **T-001** Accepted last',
+        '- [ ] **T-002** Parked',
+        '- [ ] **T-003** Accepted first',
+        '- [ ] **T-004** In no order',
+      ].join('\n'),
+    );
+    const events = [
+      order('accept', 'T-003'),
+      order('accept', 'T-000'),
+      order('park', 'T-002'),
+      order('accept', 'T-999'),
+      accept,
+    ];
+
+    // Act
+    const open = sut(events, TOY, items);
+
+    // Assert
+    expect(open.map(({ id }) => id)).toEqual(['T-001', 'T-003']);
+  });
+
+  it('Given the backlog of this repository and no order, When the open ones are asked, Then none is open and M5 is proposed', () => {
+    // Arrange
+    const sut = openItems;
+    const items = readItems(readFileSync(OWN_BACKLOG, 'utf8'));
+
+    // Act
+    const open = sut([], TOY, items);
+
+    // Assert
+    expect(open).toEqual([]);
+    expect(standingOf([], TOY, 'M5')).toBe('proposed');
+  });
+});
```

2 failed, 8 passed: `TypeError: sut is not a function`, since `src/scope.ts` has no `openItems`.

**GREEN 2.** 10 passed.

```diff
diff --git a/src/scope.ts b/src/scope.ts
index b9c8f77..1ea48b4 100644
--- a/src/scope.ts
+++ b/src/scope.ts
@@ -1,3 +1,4 @@
+import type { Item } from './backlog.ts';
 import type { JournalEvent } from './journal.ts';
 
 export type Standing = 'accepted' | 'parked' | 'proposed';
@@ -17,3 +18,12 @@ export const standingOf = (
   if (order?.kind === 'park') return 'parked';
   return 'proposed';
 };
+
+export const openItems = (
+  events: readonly JournalEvent[],
+  path: string,
+  items: readonly Item[],
+): readonly Item[] =>
+  items.filter(
+    ({ done, id }) => !done && standingOf(events, path, id) === 'accepted',
+  );
```

**RED 3 — the two commands.**

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 93d0ccc..425e24b 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -168,6 +168,39 @@ describe('craftory', () => {
     });
   });
 
+  describe('accept and park', () => {
+    it('Given a registered project, When an item is accepted then parked, Then the journal holds both orders with the path of the project', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut('init');
+      print.mockClear();
+
+      // Act
+      await sut('accept', 'T-001');
+      await sut('park', 'T-001');
+
+      // Assert
+      const at = expect.any(String);
+      expect(readJournal(join(home, 'journal'))).toEqual([
+        { kind: 'accept', path: checkout, item: 'T-001', at },
+        { kind: 'park', path: checkout, item: 'T-001', at },
+      ]);
+      expect(print).not.toHaveBeenCalled();
+    });
+
+    it('Given a directory that is not registered, When an item is accepted, Then it throws and nothing is journaled', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut('init', '--path', root);
+
+      // Act / Assert
+      await expect(sut('accept', 'T-001')).rejects.toThrow(
+        `no project is registered at ${checkout}`,
+      );
+      expect(readdirSync(home)).not.toContain('journal');
+    });
+  });
+
   describe('backlog lint', () => {
     const publishBacklog = (file: string, text: string): void => {
       publish(createAuthor(root, 'main'), file, text);
@@ -216,6 +249,10 @@ describe('craftory', () => {
     [['begin', 'T-001']],
     [['start']],
     [['start', 'toy', 'T-001']],
+    [['accept']],
+    [['accept', 'T-001', 'T-002']],
+    [['park']],
+    [['park', 'T-001', 'T-002']],
     [['backlog']],
     [['backlog', 'show']],
     [['backlog', 'lint', 'extra']],
@@ -227,7 +264,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [\s\S]+\n {7}craftory backlog lint$/,
+        /^usage: craftory init [\s\S]+\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory backlog lint$/,
       );
     },
   );
```

Run `npx vitest run test/cli.test.ts`. 13 failed, 13 passed, since `craftory` knows neither command:

- accepted then parked: `accept` throws the usage;
- not registered: the usage is thrown where `no project is registered at` is expected;
- the 11 rows of the usage table: the usage has no `craftory accept <item>` line.

**GREEN 3.** 26 passed.

```diff
diff --git a/src/cli.ts b/src/cli.ts
index b666014..c4c4032 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -2,7 +2,9 @@ import { basename, join, resolve } from 'node:path';
 import { parseArgs } from 'node:util';
 import { findFaults } from './backlog.ts';
 import { fetchDefaultBranch, readFromDefaultBranch } from './default-branch.ts';
+import { journalPath } from './home.ts';
 import { init, linesToCommit } from './init.ts';
+import { appendEvent } from './journal.ts';
 import { type Project, readProjects } from './registry.ts';
 import { start } from './start.ts';
 
@@ -22,6 +24,8 @@ const USAGE = [
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
   '                     [--policy <action>=<verdict>]...',
   '       craftory start <item>',
+  '       craftory accept <item>',
+  '       craftory park <item>',
   '       craftory backlog lint',
 ].join(LINE_END);
 const PROJECT_OPTIONS = {
@@ -95,6 +99,11 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
     const item = itemFrom(args);
     return start({ claude, home, project: projectAt(home, directory), item });
   }
+  if (command === 'accept' || command === 'park') {
+    const item = itemFrom(args);
+    const { path } = projectAt(home, directory);
+    return appendEvent(journalPath(home), { kind: command, path, item });
+  }
   if (invocation.args.join(WORD_SEPARATOR) === BACKLOG_LINT)
     return lintBacklog(projectAt(home, directory));
   throw new Error(USAGE);
```

**REFACTOR.** None.

### Gate

```
npm test
npx stryker run --mutate src/scope.ts,src/cli.ts
```

195 tests pass. Four mutants survive:

- three on old lines of `USAGE` in `src/cli.ts`, not changed here;
- one in `src/scope.ts`: `(event.kind === 'accept' || event.kind === 'park')` → `true`. It is
  equivalent: no other event has a `path`, so the next condition refuses it. The type check needs
  the condition. Add no test for it.

### Commit

`feat: accept and park backlog items in a scope ledger`
