# Plan — on-blocked-ask-or-next

> Source: design doc `docs/design/on-blocked-ask-or-next.md` · Rulings `R-286 to R-294`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Three parts, one after the other, in one working tree and one PR.

```
 Part 1  a record with on-blocked `next` ─► start names a blocked item, builds the next ready one   R1, R4, R5, R6, R8
 Part 2  the end of start ─► throws when an item it built is still blocked                          R7
 Part 3  policy / init ─► on-blocked=ask|next, a yes to widen, printed, journaled                   R1, R2, R3
```

The order is on purpose: no command can set `next` before Part 3, so no commit offers a setting that does nothing.
Between Part 1 and Part 2, a record written by hand with `next` can exit 0 after a block. No command writes one.

Parts 1 and 2 both change src/start.ts and test/loop.test.ts. Merged, they would be one part of 8 files, over the ceiling of 6.

All three were built in this order in a throwaway copy. Each red below was seen there. The last tree passes the type
check, the lint and the whole suite: 2,286 tests.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or the sibling checkouts.
- The gate runs its three commands at the same time, in one Bash call, with a timeout of 600,000 ms. Send its output to a file, and read back what matters.
- Never run the full `npm test` nor the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the PRD or the other docs.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The
commands are the public surface: `init` and `policy` change in Part 3, and `USAGE` in src/cli.ts is their only document.
The guard already denies `craftory policy` in a session: src/guard.ts does not change.

Words: a **stop** is the last `blocked` or `capped` line of an item that is not ticked. An item is **ready** when it is
accepted and each of its `deps` is ticked on the default branch. So a dependent of a blocked item is never ready, with no new code.
A blocked item is **passed over** when the project is `next` and goes on without it.

## Part 1 — Go on past a blocked item

### Context

- `src/on-blocked.ts`, new: the type `OnBlocked` and `onBlockedOf`, whose default is `ask`. Part 3 adds the entry.
- `src/registry.ts`: `onBlocked?` on `Project`. A record written before it has none.
- `src/project-state.ts`: who holds the project, `isPassedOver`, `tellPassedOver`.
- `src/start.ts`: `itemToBuild`, `tellRest`, `endTurn`, and the two callers of `itemToBuild` (`buildFrom`, `buildNext`).
- `test/project-state.test.ts`, `test/loop.test.ts`.

```ts
// today                                                   // after
restingState(scope: Scope)                                 restingState(scope: Scope, onBlocked: OnBlocked)
blockedState(scope)                    // private          blockedState(scope, onBlocked)
itemToBuild(scope, prompt?)            // private          itemToBuild({ project }: Start, scope, prompt?)
                                                           onBlockedOf(setting): OnBlocked
                                                           isPassedOver(project, scope, item): boolean
                                                           tellPassedOver(project, scope): void
```

- `restingState` has two callers, both in src/start.ts. Its order does not change: halted, paused, a pull request to
  merge, stalled, then blocked. Only `blockedState` reads the setting.
- `Scope` (src/scheduler.ts) is `{ events, path, items }`. `nextItem(scope)` is the first ready item, or undefined.
- `standingOf(events, path, item)` (src/scope.ts) gives `'blocked'`, `'capped'`, `'halted'`, `'skipped'` and so on.
- A capped item holds the project under both settings. That is why `isHeldBy` asks `stops.some(isCapped)`.
- `tellPassedOver` prints and journals nothing. When no state holds the project, each stop left is a blocked item: under `ask` there is none, so it prints nothing.
- `endTurn` returns for a passed over item before the check of the status: a run whose spend cannot be read is blocked with no status.
- The line, one per blocked item, exact:

```
toy goes on without T-001, blocked: <reason>
  ends with: craftory skip or park T-001, or craftory retry T-001 once craftory start has ended
```

- Tests. test/project-state.test.ts has the builders `accept`, `park`, `blocked`, `capped`, `halted`, `pause`,
  `awaitingMerge`, and `blockedOn`, `stalledOn`. Its `project` constant moves to the top of the file as `PROJECT`.
  In test/loop.test.ts, T-003 depends on T-001. `endSession(n, content)` ends the session n with a status, `finish(n, state)` ends it `FINISHED` with a pull request in that state, `prompts()` gives what was launched.
- Existing tests that change: the three calls of `restingState` in test/project-state.test.ts take `'ask'`. No expectation changes.

### TDD steps

**1. RED** — test/project-state.test.ts. Run it: 9 fail, 44 pass.

| Tests | Why they fail |
|---|---|
| `restingState under next`, the 2 rows "an item can be built" | The second argument is ignored: the result is `waiting`, not undefined |
| `isPassedOver`, 6 rows; `tellPassedOver`, 1 test | `sut is not a function`: neither exists |

GUARD, in the same diff:

- `restingState under next`, the 7 rows that expect a state: today every stop holds the project, and `heldState` and `stalledState` come first. They fail if a capped item, or a block with nothing ready, stops holding it.
- The present cases of `restingState`, with `'ask'`: the argument is ignored.

```diff
diff --git a/test/project-state.test.ts b/test/project-state.test.ts
index 8280bd2..2131ae6 100644
--- a/test/project-state.test.ts
+++ b/test/project-state.test.ts
@@ -12,9 +12,11 @@ import {
 } from '../src/journal.ts';
 import {
   heldState,
+  isPassedOver,
   type ProjectState,
   restingState,
   tell,
+  tellPassedOver,
 } from '../src/project-state.ts';
 import type { Project } from '../src/registry.ts';
 import { itemOrder } from './orders.ts';
@@ -35,6 +37,15 @@ const ITEMS = readItems(
   ].join('\n'),
 );
 
+const PROJECT: Project = {
+  name: 'toy',
+  path: TOY,
+  backlog: 'BACKLOG.md',
+  engine: 'craft',
+  channel: 'cli',
+  policy: {},
+};
+
 const at = (transition: Transition): JournalEvent => ({
   ...transition,
   at: AT,
@@ -200,7 +211,7 @@ describe('restingState', () => {
     const sut = restingState;
 
     // Act
-    const result = sut({ events, path: TOY, items: ITEMS });
+    const result = sut({ events, path: TOY, items: ITEMS }, 'ask');
 
     // Assert
     expect(result).toBeUndefined();
@@ -298,7 +309,7 @@ describe('restingState', () => {
       const sut = restingState;
 
       // Act
-      const result = sut({ events, path: TOY, items: ITEMS });
+      const result = sut({ events, path: TOY, items: ITEMS }, 'ask');
 
       // Assert
       expect(result).toEqual(expected);
@@ -313,22 +324,186 @@ describe('restingState', () => {
     const sut = restingState;
 
     // Act
-    const result = sut({ events: [accept('T-001')], path: TOY, items });
+    const result = sut({ events: [accept('T-001')], path: TOY, items }, 'ask');
 
     // Assert
     expect(result?.reason).toBe('T-001 depends on T-9 [2J (proposed)');
   });
 });
 
+describe('restingState under next', () => {
+  const items = readItems(
+    [
+      '- [ ] **T-001** First',
+      '- [ ] **T-002** Second',
+      '- [ ] **T-003** Third',
+      '- [ ] **T-004** Depends on the first',
+      '  - deps: T-001',
+    ].join('\n'),
+  );
+  const accepted = ['T-001', 'T-002', 'T-003', 'T-004'].map((id) => accept(id));
+  const stateOf = (events: readonly JournalEvent[]) =>
+    restingState({ events, path: TOY, items }, 'next');
+
+  it.each([
+    { given: 'T-001 blocked', events: [blocked('T-001')] },
+    {
+      given: 'T-001 and T-002 blocked',
+      events: [blocked('T-001'), blocked('T-002')],
+    },
+  ])(
+    'Given $given and T-003 ready, When read, Then an item can be built',
+    ({ events }) => {
+      // Arrange
+      const sut = stateOf;
+
+      // Act
+      const result = sut([...accepted, ...events]);
+
+      // Assert
+      expect(result).toBeUndefined();
+    },
+  );
+
+  it.each([
+    {
+      given: 'T-001 capped and T-002 ready',
+      events: [capped('T-001')],
+      expected: blockedOn(
+        'T-001 is capped: 20 of 10 tokens spent',
+        CAPPED_ORDER,
+      ),
+    },
+    {
+      given: 'T-001 blocked, T-002 capped and T-003 ready',
+      events: [blocked('T-001'), capped('T-002')],
+      expected: blockedOn(
+        'T-001 is blocked: tests are red; T-002 is capped: 20 of 10 tokens spent',
+        MIXED_ORDER,
+      ),
+    },
+    {
+      given: 'T-001 blocked and the others parked',
+      events: [blocked('T-001'), park('T-002'), park('T-003'), park('T-004')],
+      expected: blockedOn('T-001 is blocked: tests are red'),
+    },
+    {
+      given: 'T-001 blocked and only its dependent open',
+      events: [blocked('T-001'), park('T-002'), park('T-003')],
+      expected: stalledOn(
+        'T-001 is blocked: tests are red; T-004 depends on T-001 (blocked)',
+      ),
+    },
+    {
+      given: 'T-002 blocked, T-001 halted and T-003 ready',
+      events: [blocked('T-002'), halted('T-001')],
+      expected: HALTED,
+    },
+    {
+      given: 'T-001 blocked, a pause and T-002 ready',
+      events: [blocked('T-001'), pause()],
+      expected: PAUSED,
+    },
+    {
+      given: 'T-002 blocked, an open pull request and T-003 ready',
+      events: [blocked('T-002'), awaitingMerge('T-001')],
+      expected: MERGE,
+    },
+  ])(
+    'Given $given, When read, Then the project is $expected.state',
+    ({ events, expected }) => {
+      // Arrange
+      const sut = stateOf;
+
+      // Act
+      const result = sut([...accepted, ...events]);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
+
+describe('isPassedOver', () => {
+  const next: Pick<Project, 'onBlocked'> = { onBlocked: 'next' };
+
+  it.each([
+    {
+      given: 'next and a blocked item',
+      setting: next,
+      last: blocked,
+      expected: true,
+    },
+    {
+      given: 'ask and a blocked item',
+      setting: { onBlocked: 'ask' } as const,
+      last: blocked,
+      expected: false,
+    },
+    {
+      given: 'no setting and a blocked item',
+      setting: {},
+      last: blocked,
+      expected: false,
+    },
+    {
+      given: 'next and a capped item',
+      setting: next,
+      last: capped,
+      expected: false,
+    },
+    {
+      given: 'next and a halted item',
+      setting: next,
+      last: halted,
+      expected: false,
+    },
+    {
+      given: 'next and a skipped item',
+      setting: next,
+      last: skip,
+      expected: false,
+    },
+  ])(
+    'Given $given, When asked, Then the answer is $expected',
+    ({ setting, last, expected }) => {
+      // Arrange
+      const sut = isPassedOver;
+      const scope = { events: [last('T-001')], path: TOY, items: ITEMS };
+
+      // Act
+      const result = sut({ ...PROJECT, ...setting }, scope, 'T-001');
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
+describe('tellPassedOver', () => {
+  afterEach(() => {
+    vi.restoreAllMocks();
+  });
+
+  it('Given two blocked items and a ticked one, When told, Then each open one has its line with the orders that work', () => {
+    // Arrange
+    const sut = tellPassedOver;
+    const print = vi.spyOn(console, 'log').mockReturnValue();
+    const events = [blocked('T-000'), blocked('T-002'), blocked('T-001')];
+
+    // Act
+    sut(PROJECT, { events, path: TOY, items: ITEMS });
+
+    // Assert
+    expect(print.mock.calls).toEqual(
+      ['T-001', 'T-002'].map((id) => [
+        `toy goes on without ${id}, blocked: tests are red\n  ends with: craftory skip or park ${id}, or craftory retry ${id} once craftory start has ended`,
+      ]),
+    );
+  });
+});
+
 describe('tell', () => {
-  const project: Project = {
-    name: 'toy',
-    path: TOY,
-    backlog: 'BACKLOG.md',
-    engine: 'craft',
-    channel: 'cli',
-    policy: {},
-  };
   let home: string;
 
   const states = (path: string) =>
@@ -352,8 +527,8 @@ describe('tell', () => {
     const message = `toy is halted: ${HALTED.reason}\n  ends with: ${ITEM_ORDER}`;
 
     // Act
-    sut(home, project, HALTED);
-    sut(home, project, HALTED);
+    sut(home, PROJECT, HALTED);
+    sut(home, PROJECT, HALTED);
 
     // Assert
     expect(vi.mocked(console.log).mock.calls).toEqual([[message], [message]]);
@@ -405,11 +580,11 @@ describe('tell', () => {
     ({ between, second, count }) => {
       // Arrange
       const sut = tell;
-      sut(home, project, HALTED);
+      sut(home, PROJECT, HALTED);
       appendEvent(journalPath(home), between);
 
       // Act
-      sut(home, project, second);
+      sut(home, PROJECT, second);
 
       // Assert
       expect(states(TOY)).toHaveLength(count);
```

**1. GREEN** — the setting, the rule, and the new argument at the callers. Run test/project-state.test.ts: 53 pass.

```diff
diff --git a/src/on-blocked.ts b/src/on-blocked.ts
new file mode 100644
index 0000000..af138b4
--- /dev/null
+++ b/src/on-blocked.ts
@@ -0,0 +1,9 @@
+import type { Project } from './registry.ts';
+
+// What a project does after a blocked item: wait for the owner, or go on with the next ready item.
+export type OnBlocked = 'ask' | 'next';
+
+type Setting = Pick<Project, 'onBlocked'>;
+
+export const onBlockedOf = ({ onBlocked = 'ask' }: Setting): OnBlocked =>
+  onBlocked;
diff --git a/src/project-state.ts b/src/project-state.ts
index f8b16a8..fab58e1 100644
--- a/src/project-state.ts
+++ b/src/project-state.ts
@@ -1,6 +1,7 @@
 import type { Item } from './backlog.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, type JournalEvent, readJournalSoFar } from './journal.ts';
+import { type OnBlocked, onBlockedOf } from './on-blocked.ts';
 import { printable } from './printable.ts';
 import type { Project } from './registry.ts';
 import { nextItem, type Scope, unmetDependencies } from './scheduler.ts';
@@ -119,9 +120,23 @@ const stalledState = (scope: Scope): ProjectState | undefined => {
   };
 };
 
-const blockedState = (scope: Scope): ProjectState | undefined => {
+// A capped item waits for the owner whatever the setting.
+const isHeldBy = (
+  scope: Scope,
+  stops: readonly Stop[],
+  onBlocked: OnBlocked,
+): boolean =>
+  stops.length > 0 &&
+  (onBlocked === 'ask' ||
+    stops.some(isCapped) ||
+    nextItem(scope) === undefined);
+
+const blockedState = (
+  scope: Scope,
+  onBlocked: OnBlocked,
+): ProjectState | undefined => {
   const stops = stopsOf(scope);
-  if (stops.length === 0) return undefined;
+  if (!isHeldBy(scope, stops, onBlocked)) return undefined;
   const mixed = stops.some(isCapped) ? MIXED_ORDER : ITEM_ORDER;
   return {
     state: 'waiting',
@@ -149,15 +164,34 @@ const proposedState = ({
 };
 
 // Undefined when an item can be built.
-export const restingState = (scope: Scope): ProjectState | undefined => {
+export const restingState = (
+  scope: Scope,
+  onBlocked: OnBlocked,
+): ProjectState | undefined => {
   const resting =
     heldState(scope.events, scope.path) ??
     stalledState(scope) ??
-    blockedState(scope);
+    blockedState(scope, onBlocked);
   if (resting !== undefined || nextItem(scope) !== undefined) return resting;
   return proposedState(scope) ?? DONE;
 };
 
+export const isPassedOver = (
+  project: Project,
+  { events, path }: Scope,
+  item: string,
+): boolean =>
+  onBlockedOf(project) === 'next' &&
+  standingOf(events, path, item) === 'blocked';
+
+// No accept: it does not help while the run of the item is open.
+export const tellPassedOver = ({ name }: Project, scope: Scope): void => {
+  for (const { item, reason } of stopsOf(scope))
+    console.log(
+      `${name} goes on without ${item}, blocked: ${reason}\n  ends with: craftory skip or park ${item}, or craftory retry ${item} once craftory start has ended`,
+    );
+};
+
 const isTold = (
   events: readonly JournalEvent[],
   path: string,
diff --git a/src/registry.ts b/src/registry.ts
index 760b578..828aaf0 100644
--- a/src/registry.ts
+++ b/src/registry.ts
@@ -2,6 +2,7 @@ import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import type { Caps } from './caps.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
+import type { OnBlocked } from './on-blocked.ts';
 
 export type Project = {
   readonly name: string;
@@ -16,6 +17,8 @@ export type Project = {
   readonly caps?: Partial<Caps>;
   // The records written before there were estimates have none.
   readonly estimates?: EstimateSettings;
+  // The records written before there was a choice have none.
+  readonly onBlocked?: OnBlocked;
 };
 
 type Registry = Readonly<Record<string, Project>>;
diff --git a/src/start.ts b/src/start.ts
index 01c8be9..25648df 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -53,6 +53,7 @@ import {
   type Transition,
 } from './journal.ts';
 import { settleAfterExit } from './leftovers.ts';
+import { onBlockedOf } from './on-blocked.ts';
 import { cutOpenRun } from './pause.ts';
 import { printable } from './printable.ts';
 import { exited } from './processes.ts';
@@ -481,11 +482,17 @@ const refuseStopped = ({ events, path }: Scope, item: string): void => {
     throw new Error(`${item} is ${last.kind}: ${last.reason}`);
 };
 
-const itemToBuild = (scope: Scope, prompt?: string): string | undefined =>
-  restingState(scope) === undefined ? nextItem(scope, prompt) : undefined;
+const itemToBuild = (
+  { project }: Start,
+  scope: Scope,
+  prompt?: string,
+): string | undefined =>
+  restingState(scope, onBlockedOf(project)) === undefined
+    ? nextItem(scope, prompt)
+    : undefined;
 
 const tellRest = ({ home, project }: Start, scope: Scope): void => {
-  const state = restingState(scope);
+  const state = restingState(scope, onBlockedOf(project));
   if (state !== undefined) tell(home, project, state);
 };
 
@@ -613,7 +620,7 @@ const buildFrom = async (
     scope = freshScope(run);
     const election = readElection(stateDir);
     endTurn(run, scope, { item, stateDir, election });
-    item = itemToBuild(scope, election?.prompt);
+    item = itemToBuild(run, scope, election?.prompt);
   }
 };
 
@@ -621,7 +628,11 @@ const buildNext = (run: Ordered, scope: Scope): Promise<void> => {
   const last = lastHandOff(run.home, scope.path);
   const election = last && readElection(last.stateDir);
   tellElected(run, scope, election);
-  return buildFrom(run, scope, itemToBuild(scope, last && promptAfter(last)));
+  return buildFrom(
+    run,
+    scope,
+    itemToBuild(run, scope, last && promptAfter(last)),
+  );
 };
 
 export const start = async (asked: Start): Promise<void> => {
```

**2. RED** — test/loop.test.ts. Run it: 3 fail, 39 pass.

| Test | Why it fails |
|---|---|
| T-001 blocked, then skipped while T-002 builds | `endTurn` throws `T-001 is blocked: BLOCKED build: tests are red`, and T-002 is never launched |
| The pull request of T-001 closed, then T-002 with an unknown verb | The same throw, where `T-002 is halted` is expected |
| A bare `start` on a blocked T-001 | T-002 is launched, but no line names T-001: `expected [] to deeply equal [ Array(1) ]` |

GUARD: the 2 rows of "Given the setting $setting and the blocked item T-001": with no setting and with `ask`, a blocked item still holds the project.

A failed row can also log an unhandled rejection or `Unexpected end of JSON input`: that is the test cut before its end.

```diff
diff --git a/test/loop.test.ts b/test/loop.test.ts
index 2355085..88751e0 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -37,6 +37,9 @@ const FINISHED_KINDS = [
   'run',
 ];
 const ITEM_ORDER = 'craftory retry, accept, skip or park <item>';
+const RED_TESTS = 'BLOCKED build: tests are red';
+const passedOver = (item: string, reason: string): string =>
+  `toy goes on without ${item}, blocked: ${reason}\n  ends with: craftory skip or park ${item}, or craftory retry ${item} once craftory start has ended`;
 const told = (state: string, reason: string, endedBy: string): string =>
   `toy is ${state}: ${reason}\n  ends with: ${endedBy}`;
 
@@ -104,6 +107,23 @@ describe('the loop', () => {
     await vi.advanceTimersByTimeAsync(MERGE_POLL_MS);
   };
 
+  const goingOn = (): Start => ({
+    ...run,
+    project: { ...run.project, onBlocked: 'next' },
+  });
+  const skip = (item: string) =>
+    appendEvent(join(home, 'journal'), {
+      kind: 'skip',
+      origin: 'cli',
+      path: run.project.path,
+      item,
+    });
+  const passedOverLines = () =>
+    vi
+      .mocked(console.log)
+      .mock.calls.flat()
+      .filter((line) => String(line).includes('goes on without'));
+
   const cutByGh = async (): Promise<void> => {
     const cut = expect(start(run)).rejects.toThrow('Command failed');
     await finish(1, 'OPEN');
@@ -906,4 +926,92 @@ describe('the loop', () => {
     // Assert
     expect(states().at(-1)?.state).toBe('waiting');
   });
+
+  it.each([{ setting: {} }, { setting: { onBlocked: 'ask' } as const }])(
+    'Given the setting $setting and the blocked item T-001, When start is asked for no item, Then T-002 is built only once T-001 is skipped',
+    async ({ setting }) => {
+      // Arrange
+      const sut = start;
+      const asking = { ...run, project: { ...run.project, ...setting } };
+      const refusal = expect(sut(asking)).rejects.toThrow(
+        `T-001 is blocked: ${RED_TESTS}`,
+      );
+      await endSession(1, `${RED_TESTS}\n`);
+      await refusal;
+
+      // Act
+      await sut(asking);
+      const promptsBefore = prompts();
+      skip('T-001');
+      const ended = sut(asking);
+      await finish(2, 'MERGED');
+      await ended;
+
+      // Assert
+      expect(promptsBefore).toEqual([promptOf('T-001')]);
+      expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
+      expect(passedOverLines()).toEqual([]);
+    },
+  );
+
+  it('Given a project that goes on after a block, When T-001 is blocked, then skipped while T-002 builds, Then T-002 is built, the item that depends on T-001 is not, and start ends', async () => {
+    // Arrange
+    const sut = start;
+
+    // Act
+    const ended = sut(goingOn());
+    await endSession(1, `${RED_TESTS}\n`);
+    const statesBefore = states();
+    skip('T-001');
+    await finish(2, 'MERGED');
+    await ended;
+
+    // Assert
+    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
+    expect(statesBefore).toEqual([]);
+    expect(passedOverLines()).toEqual([passedOver('T-001', RED_TESTS)]);
+    expect(states()).toEqual([
+      expect.objectContaining({
+        state: 'stalled',
+        reason: 'T-003 depends on T-001 (skipped)',
+      }),
+    ]);
+  });
+
+  it('Given a project that goes on after a block, When the pull request of T-001 is closed and T-002 ends with an unknown verb, Then T-002 was built and start throws that it is halted', async () => {
+    // Arrange
+    const sut = start;
+
+    // Act
+    const refusal = expect(sut(goingOn())).rejects.toThrow('T-002 is halted');
+    await finish(1, 'CLOSED');
+    await endSession(2, 'DONE\n');
+    await refusal;
+
+    // Assert
+    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
+    expect(passedOverLines()).toEqual([
+      passedOver('T-001', `${CLOSED_REASON}${pullRequest(1)}`),
+    ]);
+    expect(states().map(({ state }) => state)).toEqual(['halted']);
+  });
+
+  it('Given T-001 blocked by a start that asks, When a start that goes on is asked for no item, Then T-001 is named before T-002 is launched', async () => {
+    // Arrange
+    const sut = start;
+    const refusal = expect(sut(run)).rejects.toThrow('T-001 is blocked');
+    await endSession(1, `${RED_TESTS}\n`);
+    await refusal;
+
+    // Act
+    const halt = expect(sut(goingOn())).rejects.toThrow('T-002 is halted');
+    await launched();
+    const linesAtLaunch = passedOverLines();
+    await endSession(2, 'DONE\n');
+    await halt;
+
+    // Assert
+    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
+    expect(linesAtLaunch).toEqual([passedOver('T-001', RED_TESTS)]);
+  });
 });
```

**2. GREEN** — src/start.ts tells the items passed over, and goes on. Run both test files: 95 pass.

```diff
diff --git a/src/start.ts b/src/start.ts
index 25648df..7249630 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -59,9 +59,11 @@ import { printable } from './printable.ts';
 import { exited } from './processes.ts';
 import {
   heldState,
+  isPassedOver,
   type ProjectState,
   restingState,
   tell,
+  tellPassedOver,
 } from './project-state.ts';
 import type { Project } from './registry.ts';
 import { isRetryPending, resumeRetried } from './retry.ts';
@@ -493,7 +495,8 @@ const itemToBuild = (
 
 const tellRest = ({ home, project }: Start, scope: Scope): void => {
   const state = restingState(scope, onBlockedOf(project));
-  if (state !== undefined) tell(home, project, state);
+  if (state === undefined) tellPassedOver(project, scope);
+  else tell(home, project, state);
 };
 
 const namedItem = (run: Start, item?: string): string | undefined =>
@@ -588,6 +591,7 @@ const endTurn = (
   { item, stateDir, election }: Turn,
 ): void => {
   tellElected(run, scope, election);
+  if (isPassedOver(run.project, scope, item)) return;
   refuseStopped(scope, item);
   // A cut run leaves no status, even when its item was accepted again since.
   if (!holdsStatus(stateDir)) throw new Error(`the run of ${item} was cut`);
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/project-state.test.ts test/loop.test.ts & c=$!; wait $a && wait $b && wait $c
```

95 tests pass, in about 1 minute.

### Commit

`feat: let a project go on with the next ready item after a blocked one`

## Part 2 — Throw at the end for an item that is still blocked

### Context

- `src/start.ts`: `offerToLaunch` and `buildFrom`.
- `test/loop.test.ts`, `test/item-cap.test.ts`, `test/estimate.test.ts`.

```ts
// today                                                          // after
offerToLaunch(run, scope, item): Offer | undefined                offerToLaunch(run, scope, item): Promise<Offer | undefined>
buildFrom: returns when an estimate waits for an approval         buildFrom: breaks out of its loop, then throws for a blocked item
```

- `buildFrom` keeps the ids that it built. After the loop, `refuseStopped(scope, id)` runs for each, in order: the first one still stopped is thrown as `T-001 is blocked: <reason>`, and the command exits 1.
- `scope` is then the last one fetched, after the last item: a `skip`, a `park` or an `accept` given meanwhile is in it, and nothing is thrown for that item.
- Under `ask` nothing changes: `endTurn` already throws for a stopped item, right after its turn.
- With the new lines, `buildFrom` would pass 20 lines. So the call of `refuseFailingCli` moves to the top of `offerToLaunch`, its one caller. The order of the checks does not change.
- Tests. In test/loop.test.ts, `goingOn()` is the `Start` of a project with `next`, and `passedOverLines()` the lines printed for the items passed over: both come from Part 1.
  test/item-cap.test.ts and test/estimate.test.ts use `openScene` of test/scene.ts, with three independent items. `scene.answerAs('faithful')` makes the next sessions end as finished. `toEnd(promise)` gives the message of the error, else `ended`.

### TDD steps

**1. RED** — the three test files. Run them: 4 fail, 128 pass.

| Test | Why it fails |
|---|---|
| loop: T-001 blocked and T-002 merged | `start` resolves: the block of T-001 is lost once `endTurn` passes over it |
| loop: a pause while T-002 builds | The same |
| item-cap: the spend of T-001 cannot be read | The same: `ended`, after T-002 and T-003 are built |
| estimate: the item after the blocked one has an estimate to approve | The same: `buildFrom` returns on the estimate, and gives `ended` |

GUARD: item-cap, "When a session is over its cap, Then no other item is launched": a capped item holds the project, and `endTurn` throws its reason.

```diff
diff --git a/test/estimate.test.ts b/test/estimate.test.ts
index c59f9ac..8b25588 100644
--- a/test/estimate.test.ts
+++ b/test/estimate.test.ts
@@ -764,6 +764,25 @@ describe('the estimate of an item', () => {
     expect(estimates().map(({ item }) => item)).toEqual(['T-001', 'T-003']);
   });
 
+  it('Given a project that goes on after a block, When the item after the blocked one has an estimate to approve, Then the project waits and start throws that the first one is blocked', async () => {
+    // Arrange
+    const sut = start;
+    const estimates = { S: 5, M: 20, approval: 10 };
+    const project = {
+      ...scene.run.project,
+      estimates,
+      onBlocked: 'next',
+    } as const;
+
+    // Act
+    const end = await toEnd(sut({ ...scene.run, project }));
+
+    // Assert
+    expect(end).toContain('T-001 is blocked');
+    expect(launched()).toEqual(['T-001']);
+    expect(scene.printed().at(-1)).toContain('toy is waiting: T-002');
+  });
+
   it('Given a size published while an item builds, When the next item of the loop comes, Then its estimate follows that size', async () => {
     // Arrange
     const sut = startWith;
diff --git a/test/item-cap.test.ts b/test/item-cap.test.ts
index 8697e32..f2d08d9 100644
--- a/test/item-cap.test.ts
+++ b/test/item-cap.test.ts
@@ -1,4 +1,9 @@
-import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
+import {
+  appendFileSync,
+  existsSync,
+  readFileSync,
+  writeFileSync,
+} from 'node:fs';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import type * as Journal from '../src/journal.ts';
@@ -231,6 +236,51 @@ describe('an item at its cap', () => {
     },
   );
 
+  const goingOn = (): Start => ({
+    ...run,
+    project: { ...run.project, onBlocked: 'next' },
+  });
+
+  it('Given a project that goes on after a block, When a session is over its cap, Then no other item is launched', async () => {
+    // Arrange
+    const sut = start;
+    recordSpend(scene.home, FIRST_ID, 20);
+
+    // Act
+    const end = await toEnd(sut(goingOn()));
+
+    // Assert
+    expect(end).toBe(`T-001 is capped: ${REASON}`);
+    expect(countOf('launch')).toBe(1);
+    expect(scene.printed()).toContainEqual(
+      expect.stringContaining(`toy is waiting: T-001 is capped: ${REASON}`),
+    );
+  });
+
+  it('Given a project that goes on after a block, When the spend of T-001 cannot be read, Then T-001 is blocked with no status, the next items are built, and start throws that T-001 is blocked', async () => {
+    // Arrange
+    const sut = start;
+    recordTranscript(scene.home, FIRST_ID, BROKEN_LINE);
+    const end = toEnd(sut(goingOn()));
+    await nextPolls(0);
+    const launch = firstLaunch();
+    scene.answerAs('faithful');
+
+    // Act
+    const ended = await end;
+
+    // Assert
+    expect(ended).toContain(
+      `T-001 is blocked: the spend of ${NAME} cannot be read`,
+    );
+    expect(existsSync(join(stateDirIn(launch), 'status'))).toBe(false);
+    expect(
+      scene
+        .journal()
+        .flatMap((line) => (line.kind === 'launch' ? [line.item] : [])),
+    ).toEqual(['T-001', 'T-002', 'T-003']);
+  });
+
   // Another process ended the run, then the owner raised its cap.
   const raisedMeanwhile = (): readonly Transition[] => {
     const { path } = scene;
diff --git a/test/loop.test.ts b/test/loop.test.ts
index 88751e0..4822133 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -1014,4 +1014,48 @@ describe('the loop', () => {
     expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
     expect(linesAtLaunch).toEqual([passedOver('T-001', RED_TESTS)]);
   });
+
+  it('Given a project that goes on after a block, When T-001 is blocked and T-002 is merged, Then the project is stalled and start throws that T-001 is blocked', async () => {
+    // Arrange
+    const sut = start;
+
+    // Act
+    const refusal = expect(sut(goingOn())).rejects.toThrow(
+      new Error(`T-001 is blocked: ${RED_TESTS}`),
+    );
+    await endSession(1, `${RED_TESTS}\n`);
+    await finish(2, 'MERGED');
+    await refusal;
+
+    // Assert
+    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
+    expect(passedOverLines()).toEqual([passedOver('T-001', RED_TESTS)]);
+    expect(states()).toEqual([
+      expect.objectContaining({
+        state: 'stalled',
+        reason: `T-001 is blocked: ${RED_TESTS}; T-003 depends on T-001 (blocked)`,
+      }),
+    ]);
+  });
+
+  it('Given a project that goes on after a block and three independent items, When it is paused while T-002 builds, Then T-003 is not launched and start throws that T-001 is blocked', async () => {
+    // Arrange
+    const sut = start;
+    publish(
+      author,
+      'BACKLOG.md',
+      ITEMS.map(({ id }) => `- [ ] **${id}** Item\n`).join(''),
+    );
+
+    // Act
+    const refusal = expect(sut(goingOn())).rejects.toThrow('T-001 is blocked');
+    await endSession(1, `${RED_TESTS}\n`);
+    pause();
+    await finish(2, 'MERGED');
+    await refusal;
+
+    // Assert
+    expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
+    expect(states().map(({ state }) => state)).toEqual(['paused']);
+  });
 });
```

**1. GREEN** — Run the three files: 132 pass.

```diff
diff --git a/src/start.ts b/src/start.ts
index 7249630..ada9225 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -598,17 +598,19 @@ const endTurn = (
 };
 
 // Answers the offer that it recorded, if any.
-const offerToLaunch = (
+const offerToLaunch = async (
   run: Ordered,
   scope: Scope,
   item: string,
-): Offer | undefined => {
+): Promise<Offer | undefined> => {
+  await refuseFailingCli(run);
   const offer = offerOf(run.home, run.project, scope.items, item);
   refuseToLaunch(run, scope, item);
   if (offer !== undefined) recordOffer(run.home, run.project, offer);
   return offer;
 };
 
+// An item that was passed over is blocked still at the end, unless the owner gave an order.
 const buildFrom = async (
   run: Ordered,
   fetched: Scope,
@@ -616,16 +618,18 @@ const buildFrom = async (
 ): Promise<void> => {
   let scope = fetched;
   let item = first;
+  let built: readonly string[] = [];
   while (item !== undefined) {
-    await refuseFailingCli(run);
-    if (offerToLaunch(run, scope, item)?.needsApproval) return;
+    if ((await offerToLaunch(run, scope, item))?.needsApproval) break;
     const stateDir = newStateDir(run.home);
     await build(run, item, stateDir);
+    built = [...built, item];
     scope = freshScope(run);
     const election = readElection(stateDir);
     endTurn(run, scope, { item, stateDir, election });
     item = itemToBuild(run, scope, election?.prompt);
   }
+  for (const id of built) refuseStopped(scope, id);
 };
 
 const buildNext = (run: Ordered, scope: Scope): Promise<void> => {
```

REFACTOR: none left. The move of `refuseFailingCli` is in the GREEN diff.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/loop.test.ts test/item-cap.test.ts test/estimate.test.ts & c=$!; wait $a && wait $b && wait $c
```

132 tests pass, in about 2 minutes.

### Commit

`feat: end start with an error when an item it built is still blocked`

## Part 3 — Set on-blocked with policy and init

### Context

- `src/on-blocked.ts`: the entry, its reading, its printing, its widening. It follows src/caps.ts.
- `src/journal.ts`: `onBlocked` on the `policy` line, always written.
- `src/cli.ts`: `USAGE`, `Settings`, `SettledProject`, `isApprovalEntry`, `settingsFrom`, `wideningOf`, `writePolicy`, `settledBy`, `runPolicy`.
- `test/on-blocked.test.ts`, new.
- `test/cli.test.ts`.
- Two more files have one string changed each, and are not counted above: src/approvals.ts and test/approvals.test.ts. The refusal of an unknown entry names the new one. **Stage them too.**

```ts
isOnBlockedEntry(entry: string): boolean                    // starts with on-blocked=
onBlockedFrom(entries: readonly string[]): Setting          // the last one wins, {} with none; throws `not ask or next: on-blocked=wait`
onBlockedEntryOf(setting: Setting): string                  // on-blocked=ask with no setting
widenedOnBlocked(before: Setting, after: Setting): readonly string[]   // ['on-blocked=next'] from ask to next, else []
```

- `ask` to `next` widens: it takes the path of the approvals and the caps, `wideningOf` then `confirmChanges`. The question is `approve on-blocked=next in toy? [y/N] `. With no terminal, or with no yes: `nothing changed: approve on-blocked=next in toy needs your yes at a terminal`.
- `next` to `ask` asks nothing. An `init` on a registered path writes the whole record again: with no `on-blocked` entry the record holds none, which is `ask`.
- `settledBy` keeps the held value when the order does not give one. `policy` prints the entry after the estimates, the default too.
- A bad value throws in `settingsFrom`, before any question and any line.
- The launched prompt does not hold the setting: src/craft.ts does not change.
- Tests. In test/cli.test.ts: `invoke` has no terminal, `terminal('y')` gives streams that answer and `questions`, `answered(answer, ...args)` runs an order with one answer, `NOT_YES` holds the three refusals, `recordOf('toy')` the record.
- Existing tests that change, 34 in all:
  - 19 in test/cli.test.ts, "Given the arguments %j, When craftory runs, Then it throws its usage": one regular expression.
  - 5 in test/cli.test.ts, `policy`: "policy is given nothing, Then the six approvals are printed", "the policy of one is changed twice", "its caps are set, Then one yes is asked", "no cap is printed", "whose record has no estimates". Each expects the printed entry or the field of the line.
  - 10 in test/approvals.test.ts, the rows of "Then it throws and names it": one message.

### TDD steps

**1. RED** — test/on-blocked.test.ts. Run it: 21 fail. The four functions do not exist: `sut is not a function`, or that error in place of the one expected.

```diff
diff --git a/test/on-blocked.test.ts b/test/on-blocked.test.ts
new file mode 100644
index 0000000..4d5ae5f
--- /dev/null
+++ b/test/on-blocked.test.ts
@@ -0,0 +1,116 @@
+import { describe, expect, it } from 'vitest';
+import {
+  isOnBlockedEntry,
+  onBlockedEntryOf,
+  onBlockedFrom,
+  widenedOnBlocked,
+} from '../src/on-blocked.ts';
+
+const ASK = { onBlocked: 'ask' } as const;
+const NEXT = { onBlocked: 'next' } as const;
+
+describe('isOnBlockedEntry', () => {
+  it.each([
+    { entry: 'on-blocked=next', expected: true },
+    { entry: 'on-blocked=wait', expected: true },
+    { entry: 'on-blocked', expected: false },
+    { entry: 'not-on-blocked=next', expected: false },
+    { entry: 'push=always', expected: false },
+  ])(
+    'Given the entry $entry, When it is asked if it sets what follows a block, Then the answer is $expected',
+    ({ entry, expected }) => {
+      // Arrange
+      const sut = isOnBlockedEntry;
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
+describe('onBlockedFrom', () => {
+  it.each([
+    { entries: [], expected: {} },
+    { entries: ['on-blocked=ask'], expected: ASK },
+    { entries: ['on-blocked=next'], expected: NEXT },
+    { entries: ['on-blocked=next', 'on-blocked=ask'], expected: ASK },
+  ])(
+    'Given the entries $entries, When they are read, Then the last one holds',
+    ({ entries, expected }) => {
+      // Arrange
+      const sut = onBlockedFrom;
+
+      // Act
+      const result = sut(entries);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+
+  it.each([
+    { entries: ['on-blocked=wait'], refused: 'on-blocked=wait' },
+    { entries: ['on-blocked='], refused: 'on-blocked=' },
+    {
+      entries: ['on-blocked=wait', 'on-blocked=next'],
+      refused: 'on-blocked=wait',
+    },
+  ])(
+    'Given the entries $entries, When they are read, Then it throws and names $refused',
+    ({ entries, refused }) => {
+      // Arrange
+      const sut = onBlockedFrom;
+
+      // Act / Assert
+      expect(() => sut(entries)).toThrow(
+        new Error(`not ask or next: ${refused}`),
+      );
+    },
+  );
+});
+
+describe('onBlockedEntryOf', () => {
+  it.each([
+    { setting: {}, expected: 'on-blocked=ask' },
+    { setting: ASK, expected: 'on-blocked=ask' },
+    { setting: NEXT, expected: 'on-blocked=next' },
+  ])(
+    'Given the setting $setting, When its entry is asked, Then it is $expected',
+    ({ setting, expected }) => {
+      // Arrange
+      const sut = onBlockedEntryOf;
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
+describe('widenedOnBlocked', () => {
+  it.each([
+    { before: ASK, after: NEXT, expected: ['on-blocked=next'] },
+    { before: {}, after: NEXT, expected: ['on-blocked=next'] },
+    { before: ASK, after: ASK, expected: [] },
+    { before: NEXT, after: NEXT, expected: [] },
+    { before: NEXT, after: ASK, expected: [] },
+    { before: NEXT, after: {}, expected: [] },
+  ])(
+    'Given $before then $after, When what widens is asked, Then it is $expected',
+    ({ before, after, expected }) => {
+      // Arrange
+      const sut = widenedOnBlocked;
+
+      // Act
+      const result = sut(before, after);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
```

**1. GREEN** — src/on-blocked.ts. Run the file: 21 pass.

```diff
diff --git a/src/on-blocked.ts b/src/on-blocked.ts
index af138b4..cb4ef19 100644
--- a/src/on-blocked.ts
+++ b/src/on-blocked.ts
@@ -5,5 +5,33 @@ export type OnBlocked = 'ask' | 'next';
 
 type Setting = Pick<Project, 'onBlocked'>;
 
+const PREFIX = 'on-blocked=';
+
+export const isOnBlockedEntry = (entry: string): boolean =>
+  entry.startsWith(PREFIX);
+
+const valueFrom = (entry: string): OnBlocked => {
+  const value = entry.slice(PREFIX.length);
+  if (value === 'ask' || value === 'next') return value;
+  throw new Error(`not ask or next: ${entry}`);
+};
+
+// The last entry wins, and each one is checked.
+export const onBlockedFrom = (entries: readonly string[]): Setting => {
+  const onBlocked = entries.map(valueFrom).at(-1);
+  return onBlocked === undefined ? {} : { onBlocked };
+};
+
 export const onBlockedOf = ({ onBlocked = 'ask' }: Setting): OnBlocked =>
   onBlocked;
+
+export const onBlockedEntryOf = (setting: Setting): string =>
+  `${PREFIX}${onBlockedOf(setting)}`;
+
+export const widenedOnBlocked = (
+  before: Setting,
+  after: Setting,
+): readonly string[] =>
+  onBlockedOf(before) === 'ask' && onBlockedOf(after) === 'next'
+    ? [onBlockedEntryOf(after)]
+    : [];
```

**2. RED** — test/cli.test.ts and test/approvals.test.ts. Run them: 44 fail, 159 pass.

| Tests | Why they fail |
|---|---|
| The 34 existing ones above | The usage and the refusal do not name the entry, `policy` does not print it, the line does not hold it |
| The 10 new ones: 8 in `policy`, 2 in `init` | `not an approval: on-blocked=…`: the entry is taken for an approval |

```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index a5d7d16..83a16bf 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens> or estimate-approval=always, never or <tokens>; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, or on-blocked=ask or next; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index c723d8e..c54ab4a 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -484,6 +484,35 @@ describe('craftory', () => {
       expect(readProjects(home)[0]?.estimates).toEqual({});
     });
 
+    it('Given a registered path and a terminal, When it is initialised again to go on after a blocked item, Then one question names it and the yes registers it', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+      const goingOn = ['--policy', 'on-blocked=next', ...AS_BEFORE];
+
+      // Act
+      await sut({ ...invocation(...INIT, ...goingOn), input, output });
+
+      // Assert
+      expect(questions).toEqual(['approve on-blocked=next in toy? [y/N] ']);
+      expect(readProjects(home)[0]?.onBlocked).toBe('next');
+    });
+
+    it('Given a project that goes on after a blocked item and no terminal, When it is initialised again without the choice, Then the record holds none', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT, '--policy', 'on-blocked=next');
+      const before = readProjects(home)[0]?.onBlocked;
+
+      // Act
+      await sut(...INIT);
+
+      // Assert
+      expect(before).toBe('next');
+      expect(readProjects(home)[0]).not.toHaveProperty('onBlocked');
+    });
+
     it('Given a name registered at another path and a path registered under another name, When one init takes the name and widens the path, Then one question names both changes', async () => {
       // Arrange
       const sut = craftory;
@@ -1655,6 +1684,7 @@ describe('craftory', () => {
       expect(print.mock.calls).toEqual([
         ...SIX_LINES,
         ...CAP_ENTRIES.map((entry) => [entry]),
+        ['on-blocked=ask'],
         [LIMIT],
         [CAP_LIMIT],
       ]);
@@ -1689,6 +1719,7 @@ describe('craftory', () => {
           approvals,
           caps: CAPS,
           estimates: {},
+          onBlocked: 'ask',
           origin: 'cli',
           at,
         })),
@@ -1701,6 +1732,7 @@ describe('craftory', () => {
         ['external-send=always'],
         ['backlog-write=always'],
         ...CAP_ENTRIES.map((entry) => [entry]),
+        ['on-blocked=ask'],
         [LIMIT],
         [CAP_LIMIT],
         ['applies from the next craftory start'],
@@ -1770,6 +1802,7 @@ describe('craftory', () => {
           approvals: APPROVALS,
           caps: CAPS,
           estimates: {},
+          onBlocked: 'ask',
           origin: 'cli',
           at,
         },
@@ -1786,7 +1819,12 @@ describe('craftory', () => {
       await sut('policy');
 
       // Assert
-      expect(print.mock.calls).toEqual([...SIX_LINES, [LIMIT], [CAP_LIMIT]]);
+      expect(print.mock.calls).toEqual([
+        ...SIX_LINES,
+        ['on-blocked=ask'],
+        [LIMIT],
+        [CAP_LIMIT],
+      ]);
     });
 
     it('Given a project with both caps and no terminal, When one is lowered, Then it is set and the other one is kept', async () => {
@@ -1828,6 +1866,7 @@ describe('craftory', () => {
         'estimate-S=8000000',
         'estimate-M=12000000',
         'estimate-approval=always',
+        'on-blocked=ask',
         LIMIT,
         CAP_LIMIT,
         'applies from the next craftory start',
@@ -1938,6 +1977,101 @@ describe('craftory', () => {
       },
     );
 
+    it.each(NOT_YES)(
+      'Given $given, When the policy goes on after a blocked item, Then it throws and nothing changes',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT);
+        const before = readProjects(home);
+
+        // Act / Assert
+        await expect(sut(answer, 'policy', 'on-blocked=next')).rejects.toThrow(
+          new Error(
+            'nothing changed: approve on-blocked=next in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+        expect(readdirSync(home)).not.toContain('journal');
+      },
+    );
+
+    it('Given a terminal, When the policy goes on after a blocked item, Then one yes is asked, and the choice is registered, journaled and printed', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      print.mockClear();
+      const { input, output, questions } = terminal('y');
+
+      // Act
+      await sut({ ...invocation('policy', 'on-blocked=next'), input, output });
+
+      // Assert
+      expect(questions).toEqual(['approve on-blocked=next in toy? [y/N] ']);
+      expect(recordOf('toy')).toMatchObject({
+        policy: APPROVALS,
+        caps: CAPS,
+        onBlocked: 'next',
+      });
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', approvals: APPROVALS, onBlocked: 'next' },
+      ]);
+      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
+        ...CAP_ENTRIES,
+        'on-blocked=next',
+        LIMIT,
+        CAP_LIMIT,
+        'applies from the next craftory start',
+      ]);
+    });
+
+    it.each([
+      { entry: 'push=never', expected: 'next' },
+      { entry: 'on-blocked=ask', expected: 'ask' },
+    ])(
+      'Given a project that goes on after a blocked item and no terminal, When the policy is given $entry, Then its choice is $expected',
+      async ({ entry, expected }) => {
+        // Arrange
+        const sut = invoke;
+        await sut(...INIT, '--policy', 'on-blocked=next');
+
+        // Act
+        await sut('policy', entry);
+
+        // Assert
+        expect(recordOf('toy')?.onBlocked).toBe(expected);
+      },
+    );
+
+    it('Given a terminal and a wider entry then an unknown choice, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const before = readProjects(home);
+      const { input, output, questions } = terminal('y');
+      const order = invocation('policy', 'integrate=always', 'on-blocked=wait');
+
+      // Act / Assert
+      await expect(sut({ ...order, input, output })).rejects.toThrow(
+        new Error('not ask or next: on-blocked=wait'),
+      );
+      expect(questions).toEqual([]);
+      expect(readProjects(home)).toEqual(before);
+      expect(readdirSync(home)).not.toContain('journal');
+    });
+
+    it('Given a project that goes on after a blocked item, When an item is started, Then its prompt does not hold the choice', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT, '--policy', 'on-blocked=next');
+
+      // Act
+      await sut('start', 'T-001');
+
+      // Assert
+      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
+    });
+
     it('Given a directory that is not registered, When its policy is changed, Then it throws and nothing is journaled', async () => {
       // Arrange
       const sut = invoke;
@@ -2343,7 +2477,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight$/,
       );
     },
   );
```

**2. GREEN** — src/cli.ts, src/journal.ts, src/approvals.ts. Run the two files: 203 pass.

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index a9821af..2aea9fc 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens> or estimate-approval=always, never or <tokens>; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, or on-blocked=ask or next; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/cli.ts b/src/cli.ts
index fddea0e..2f647ac 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -35,6 +35,14 @@ import {
 import { journalPath } from './home.ts';
 import { init, linesToCommit } from './init.ts';
 import { appendEvent, readJournalSoFar } from './journal.ts';
+import {
+  isOnBlockedEntry,
+  type OnBlocked,
+  onBlockedEntryOf,
+  onBlockedFrom,
+  onBlockedOf,
+  widenedOnBlocked,
+} from './on-blocked.ts';
 import { cutRun } from './pause.ts';
 import { type Failure, failuresOf } from './preflight.ts';
 import { printable } from './printable.ts';
@@ -62,7 +70,8 @@ const USAGE = [
   'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
   '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
-  '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>]...',
+  '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
+  '                               on-blocked=ask|next]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
   '       craftory park <item>',
@@ -70,7 +79,8 @@ const USAGE = [
   '       craftory retry [--fresh] [--cap <tokens>] <item> [<message>]',
   '       craftory pause [--now]',
   '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
-  '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>]...',
+  '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
+  '                        on-blocked=ask|next]...',
   '       craftory backlog lint',
   '       craftory preflight',
 ].join(LINE_END);
@@ -96,19 +106,21 @@ const NEXT_START = 'applies from the next craftory start';
 // The item and the config name are parts of the launched prompt: a space in one would add a flag.
 const PROMPT_WORD = /^\w[\w-]*$/;
 
-type Settings = Pick<Project, 'policy' | 'caps' | 'estimates'>;
+type Settings = Pick<Project, 'policy' | 'caps' | 'estimates' | 'onBlocked'>;
 type SettledProject = Project & {
   readonly caps: Partial<Caps>;
   readonly estimates: EstimateSettings;
+  readonly onBlocked: OnBlocked;
 };
 
 const isApprovalEntry = (entry: string): boolean =>
-  !isCapEntry(entry) && !isEstimateEntry(entry);
+  !isCapEntry(entry) && !isEstimateEntry(entry) && !isOnBlockedEntry(entry);
 
 const settingsFrom = (entries: readonly string[]): Settings => ({
   policy: approvalsFrom(entries.filter(isApprovalEntry)),
   caps: capsFrom(entries.filter(isCapEntry)),
   estimates: estimatesFrom(entries.filter(isEstimateEntry)),
+  ...onBlockedFrom(entries.filter(isOnBlockedEntry)),
 });
 
 const projectFrom = (args: readonly string[], directory: string): Project => {
@@ -183,17 +195,15 @@ const confirmChanges = async (
     );
 };
 
-const wideningOf = (
-  { name, policy, caps, estimates }: Project,
-  after: Settings,
-): readonly string[] => {
+const wideningOf = (before: Project, after: Settings): readonly string[] => {
   const widened = [
-    ...widenedBy(policy, after.policy),
-    ...widenedCaps(caps, after.caps),
-    ...widenedEstimates(estimates, after.estimates),
+    ...widenedBy(before.policy, after.policy),
+    ...widenedCaps(before.caps, after.caps),
+    ...widenedEstimates(before.estimates, after.estimates),
+    ...widenedOnBlocked(before, after),
   ];
   if (widened.length === 0) return [];
-  return [`approve ${widened.join(LIST_SEPARATOR)} in ${name}`];
+  return [`approve ${widened.join(LIST_SEPARATOR)} in ${before.name}`];
 };
 
 // A record lost to its name would make the next init of its path a first one, which asks nothing.
@@ -352,7 +362,7 @@ const orderPause = async (
 };
 
 const writePolicy = (home: string, project: SettledProject): void => {
-  const { path, policy, caps, estimates } = project;
+  const { path, policy, caps, estimates, onBlocked } = project;
   registerProject(home, project);
   appendEvent(journalPath(home), {
     kind: 'policy',
@@ -360,6 +370,7 @@ const writePolicy = (home: string, project: SettledProject): void => {
     approvals: policy,
     caps,
     estimates,
+    onBlocked,
     origin: 'cli',
   });
 };
@@ -369,6 +380,7 @@ const settledBy = (project: Project, given: Settings): SettledProject => ({
   policy: approvalsOf({ ...project.policy, ...given.policy }),
   caps: { ...project.caps, ...given.caps },
   estimates: { ...project.estimates, ...given.estimates },
+  onBlocked: given.onBlocked ?? onBlockedOf(project),
 });
 
 const setPolicy = async (
@@ -396,6 +408,7 @@ const runPolicy = async (
     ...entriesOf(policy),
     ...capEntriesOf(caps),
     ...estimateEntriesOf(estimates),
+    onBlockedEntryOf(project),
   ];
   for (const entry of shown) console.log(entry);
   console.log(LIMIT);
diff --git a/src/journal.ts b/src/journal.ts
index ac5f285..ee91097 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -2,6 +2,7 @@ import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
 import type { AskKind } from './asks.ts';
 import type { Caps } from './caps.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
+import type { OnBlocked } from './on-blocked.ts';
 import type { ProjectState } from './project-state.ts';
 import type { Status } from './status.ts';
 
@@ -163,6 +164,7 @@ export type Transition =
       readonly approvals: Readonly<Record<string, string>>;
       readonly caps: Partial<Caps>;
       readonly estimates: EstimateSettings;
+      readonly onBlocked: OnBlocked;
       readonly origin: Origin;
     }
   | ({ readonly kind: 'state'; readonly path: string } & ProjectState)
```

REFACTOR: none.

### Gate

```sh
npm run typecheck & a=$!; npm run lint & b=$!; npx vitest run test/on-blocked.test.ts test/cli.test.ts test/approvals.test.ts & c=$!; wait $a && wait $b && wait $c
```

224 tests pass, in about 2 minutes.

### Commit

`feat: choose with the policy whether a project goes on after a blocked item`
