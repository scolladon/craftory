# Plan — auto-accept-every-item

> Source: design doc `docs/design/auto-accept-every-item.md` · Rulings `R-338 to R-344`, doctrine `D-10`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR.

```
 Part 1  the setting, and the standing of an item with no order in a scope       R1, the rule of R4
 Part 2  status, the states and the election read that standing                  R4, R6, R8 in the view; R7 in the view
 Part 3  start puts the setting of the project in its scope                      R4, R5, R6, R8, R9
 Part 4  policy / init ─► accept=ask|always, a yes to widen, printed, journaled   R2, R3, R7 in the loop
```

The order is on purpose: no command can set `always` before Part 4, so no commit offers a setting that does nothing.
Until then only a record written by hand can hold it. Between Part 2 and Part 3, status shows such a record as open and
start does not build it yet. The change is about 100 lines in and 40 out in 10 files of src, and 10 test files: at 6 files
a part, four parts is the least.

Parts 1 to 3 share src/scheduler.ts, and Parts 1 and 2 share src/scope.ts and its tests. Merged, Parts 1 and 2 would be one
part of 9 files, over the ceiling of 6, and Part 3 would bring it to 14.

The field of `Scope` is optional in Parts 1 and 2, and required from Part 3 on. So the type check names each literal of
the tests in one part only, and the part that adds it to them is the one that needs it.

All four were built in this order in a throwaway copy. Each red below was seen there. The gate was at 0 after each part.
The whole suite then holds 2,625, 2,631, 2,647 and 2,665 tests. The mutation tests were not run.

Read down to the end of the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them. `awk` or `sed -n` on the lines of the block in this file gives them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Never run the full `npm test` nor the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the PRD or the other docs.

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**. The
commands are the public surface: `init` and `policy` change in Part 4, and `USAGE` in src/cli.ts is their only document.
The guard already denies `craftory policy` and `craftory init` in a session: src/guard.ts does not change.

Words: an **order** is an accept, park or skip line of the journal. The **standing** of an item comes from its last order
or outcome; with none, it is `proposed`. An item is **open** when it is not ticked and its standing is `accepted`.
Under `always`, an item with no order reads as `accepted`, and no line is written for it.

## Part 1 — Read an item with no order as accepted

### Context

- `src/auto-accept.ts`, new: the type `AutoAccept` and five functions, a copy of the shape of src/on-blocked.ts. All internal. Part 2 calls `autoAcceptOf`; Part 4 calls the four others.
- `src/registry.ts`: `autoAccept?` on `Project`. A record written before it has none.
- `src/scheduler.ts`: `autoAccept?` on the type `Scope`. Optional for now: Part 3 makes it required.
- `src/scope.ts`: `standingIn`, new, internal, before `openItems`. `standingOf` and `openItems` do not change here.
- `test/auto-accept.test.ts`, new, from test/on-blocked.test.ts.
- `test/scope.test.ts`: a `describe` for `standingIn`, before the one of `openItems`.

```ts
isAutoAcceptEntry(entry: string): boolean                    // starts with `accept=`
autoAcceptFrom(entries: readonly string[]): Setting          // the last one wins, {} with none, throws `not ask or always: accept=never`
autoAcceptOf(setting: Setting): AutoAccept                   // `always` for exactly `always`, else `ask`
autoAcceptEntryOf(setting: Setting): string                  // `accept=ask`
widenedAutoAccept(before: Setting, after: Setting): readonly string[]   // [`accept=always`] from ask to always, else []
standingIn(scope: Scope, id: string): Standing               // standingOf, with `proposed` read as `accepted` under always
```

- `Setting` is `Pick<Project, 'autoAccept'>`, private to the module.
- The record is read back from JSON with no check: `ALWAYS`, `true` or `["always"]` typed by hand is `ask`.
- src/scope.ts takes `Scope` by an `import type`, and src/scheduler.ts imports src/scope.ts: a cycle of types only, as src/on-blocked.ts and src/registry.ts have.
- `seeded` of test/seeded.ts gives the same draws at each run.
- What the tests kill: each of the eight other standings is read under both settings, so `&&` cannot become `||`; the pairs of `widenedAutoAccept` hold both sides, and `{}` on each.

### TDD steps

**1. RED** — the two test files. Run test/auto-accept.test.ts and test/scope.test.ts: 18 fail, 49 pass, and one file does not load.

| Tests | Why they fail |
|---|---|
| test/auto-accept.test.ts, the whole file | `Cannot find module '../src/auto-accept.ts'` |
| `standingIn`, 18 rows | `sut is not a function`: src/scope.ts does not export it |

```diff
diff --git a/test/auto-accept.test.ts b/test/auto-accept.test.ts
new file mode 100644
index 0000000..4bdb35f
--- /dev/null
+++ b/test/auto-accept.test.ts
@@ -0,0 +1,157 @@
+import { describe, expect, it } from 'vitest';
+import {
+  autoAcceptEntryOf,
+  autoAcceptFrom,
+  autoAcceptOf,
+  isAutoAcceptEntry,
+  widenedAutoAccept,
+} from '../src/auto-accept.ts';
+import type { Project } from '../src/registry.ts';
+import { seeded } from './seeded.ts';
+
+type Setting = Pick<Project, 'autoAccept'>;
+
+const ASK = { autoAccept: 'ask' } as const;
+const ALWAYS = { autoAccept: 'always' } as const;
+const SEED = 20_261_230;
+const RUNS = 2000;
+const PIECES = ['always', 'ask', 'ALWAYS', 'Ask', 'never', ' ', '\n', '=', ''];
+const OTHER_VALUES = [null, false, true, 0, 1, [], ['always'], { always: 1 }];
+
+// The record is read back from JSON as it is, so it can hold any value.
+const recorded = (value: unknown): Setting =>
+  JSON.parse(JSON.stringify({ autoAccept: value }));
+const UNKNOWN = [null, true, '', 'ASK', 'always ', 'ALWAYS', ['always']];
+
+describe('isAutoAcceptEntry', () => {
+  it.each([
+    { entry: 'accept=always', expected: true },
+    { entry: 'accept=never', expected: true },
+    { entry: 'accept', expected: false },
+    { entry: 'not-accept=always', expected: false },
+    { entry: 'push=always', expected: false },
+  ])(
+    'Given the entry $entry, When it is asked if it sets who accepts the items, Then the answer is $expected',
+    ({ entry, expected }) => {
+      // Arrange
+      const sut = isAutoAcceptEntry;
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
+describe('autoAcceptFrom', () => {
+  it.each([
+    { entries: [], expected: {} },
+    { entries: ['accept=ask'], expected: ASK },
+    { entries: ['accept=always'], expected: ALWAYS },
+    { entries: ['accept=always', 'accept=ask'], expected: ASK },
+  ])(
+    'Given the entries $entries, When they are read, Then the last one holds',
+    ({ entries, expected }) => {
+      // Arrange
+      const sut = autoAcceptFrom;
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
+    { entries: ['accept=never'], refused: 'accept=never' },
+    { entries: ['accept='], refused: 'accept=' },
+    { entries: ['accept=never', 'accept=always'], refused: 'accept=never' },
+  ])(
+    'Given the entries $entries, When they are read, Then it throws and names $refused',
+    ({ entries, refused }) => {
+      // Arrange
+      const sut = autoAcceptFrom;
+
+      // Act / Assert
+      expect(() => sut(entries)).toThrow(
+        new Error(`not ask or always: ${refused}`),
+      );
+    },
+  );
+});
+
+describe('autoAcceptEntryOf', () => {
+  it.each([
+    { setting: {}, expected: 'accept=ask' },
+    { setting: ASK, expected: 'accept=ask' },
+    { setting: ALWAYS, expected: 'accept=always' },
+  ])(
+    'Given the setting $setting, When its entry is asked, Then it is $expected',
+    ({ setting, expected }) => {
+      // Arrange
+      const sut = autoAcceptEntryOf;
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
+describe('widenedAutoAccept', () => {
+  it.each([
+    { before: ASK, after: ALWAYS, expected: ['accept=always'] },
+    { before: {}, after: ALWAYS, expected: ['accept=always'] },
+    { before: ASK, after: ASK, expected: [] },
+    { before: ALWAYS, after: ALWAYS, expected: [] },
+    { before: ALWAYS, after: ASK, expected: [] },
+    { before: ALWAYS, after: {}, expected: [] },
+    ...UNKNOWN.map((value) => ({
+      before: recorded(value),
+      after: ALWAYS,
+      expected: ['accept=always'],
+    })),
+  ])(
+    'Given $before then $after, When what widens is asked, Then it is $expected',
+    ({ before, after, expected }) => {
+      // Arrange
+      const sut = widenedAutoAccept;
+
+      // Act
+      const result = sut(before, after);
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+});
+
+describe('autoAcceptOf', () => {
+  it('Given any value in the record, When who accepts the items is read, Then it is always for exactly always, and ask for all the others', () => {
+    // Arrange
+    const sut = autoAcceptOf;
+    const below = seeded(SEED);
+    const pick = <Value>(values: readonly Value[]): Value =>
+      values[below(values.length)] as Value;
+    const values = Array.from({ length: RUNS }, () =>
+      below(4) === 0
+        ? pick(OTHER_VALUES)
+        : Array.from({ length: 1 + below(3) }, () => pick(PIECES)).join(''),
+    );
+    const expected = values.map((value) =>
+      value === 'always' ? 'always' : 'ask',
+    );
+
+    // Act
+    const result = values.map((value) => sut(recorded(value)));
+
+    // Assert
+    expect(new Set(expected).size).toBe(2);
+    expect(result).toEqual(expected);
+  });
+});
diff --git a/test/scope.test.ts b/test/scope.test.ts
index 2485ce8..0abf2d7 100644
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -6,6 +6,7 @@ import {
   haltedItem,
   isDoneAndHalted,
   openItems,
+  standingIn,
   standingOf,
 } from '../src/scope.ts';
 
@@ -147,6 +148,41 @@ describe('standingOf', () => {
   );
 });
 
+describe('standingIn', () => {
+  const STANDINGS = [
+    { events: [accept], standing: 'accepted' },
+    { events: [park], standing: 'parked' },
+    { events: [skip], standing: 'skipped' },
+    { events: [done], standing: 'done' },
+    { events: [awaitingMerge], standing: 'awaiting-merge' },
+    { events: [blocked], standing: 'blocked' },
+    { events: [capped], standing: 'capped' },
+    { events: [halted], standing: 'halted' },
+  ];
+
+  it.each([
+    ...STANDINGS.flatMap(({ events, standing }) => [
+      { autoAccept: 'ask' as const, events, standing },
+      { autoAccept: 'always' as const, events, standing },
+    ]),
+    { autoAccept: 'ask' as const, events: [], standing: 'proposed' },
+    { autoAccept: 'always' as const, events: [], standing: 'accepted' },
+  ])(
+    'Given accept=$autoAccept and the events $events, When the standing of the item is read in the scope, Then it is $standing',
+    ({ autoAccept, events, standing }) => {
+      // Arrange
+      const sut = standingIn;
+      const scope = { events, path: TOY, items: [], autoAccept };
+
+      // Act
+      const result = sut(scope, 'T-001');
+
+      // Assert
+      expect(result).toBe(standing);
+    },
+  );
+});
+
 describe('openItems', () => {
   it('Given items of every standing, When the open ones are asked, Then the accepted and unticked ones are given in the order of the file', () => {
     // Arrange
```

**2. GREEN** — the module, the two fields, `standingIn`. The two files: 96 pass.

```diff
diff --git a/src/auto-accept.ts b/src/auto-accept.ts
new file mode 100644
index 0000000..74a3848
--- /dev/null
+++ b/src/auto-accept.ts
@@ -0,0 +1,38 @@
+import type { Project } from './registry.ts';
+
+// Who accepts an item with no order: the owner, one item at a time, or the project, each of them.
+export type AutoAccept = 'ask' | 'always';
+
+type Setting = Pick<Project, 'autoAccept'>;
+
+const PREFIX = 'accept=';
+
+export const isAutoAcceptEntry = (entry: string): boolean =>
+  entry.startsWith(PREFIX);
+
+const valueFrom = (entry: string): AutoAccept => {
+  const value = entry.slice(PREFIX.length);
+  if (value === 'ask' || value === 'always') return value;
+  throw new Error(`not ask or always: ${entry}`);
+};
+
+// The last entry wins, and each one is checked.
+export const autoAcceptFrom = (entries: readonly string[]): Setting => {
+  const autoAccept = entries.map(valueFrom).at(-1);
+  return autoAccept === undefined ? {} : { autoAccept };
+};
+
+// The record is read back unchecked: a value that is not known must not open the backlog.
+export const autoAcceptOf = ({ autoAccept }: Setting): AutoAccept =>
+  autoAccept === 'always' ? 'always' : 'ask';
+
+export const autoAcceptEntryOf = (setting: Setting): string =>
+  `${PREFIX}${autoAcceptOf(setting)}`;
+
+export const widenedAutoAccept = (
+  before: Setting,
+  after: Setting,
+): readonly string[] =>
+  autoAcceptOf(before) === 'ask' && autoAcceptOf(after) === 'always'
+    ? [autoAcceptEntryOf(after)]
+    : [];
diff --git a/src/registry.ts b/src/registry.ts
index d5b3475..4e42f2a 100644
--- a/src/registry.ts
+++ b/src/registry.ts
@@ -1,5 +1,6 @@
 import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
+import type { AutoAccept } from './auto-accept.ts';
 import type { Caps } from './caps.ts';
 import type { CutModes } from './cut-mode.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
@@ -20,6 +21,8 @@ export type Project = {
   readonly estimates?: EstimateSettings;
   // The records written before there was a choice have none.
   readonly onBlocked?: OnBlocked;
+  // The records written before a project could accept its items have none.
+  readonly autoAccept?: AutoAccept;
   // The records written before there were cut modes have none.
   readonly cutModes?: CutModes;
 };
diff --git a/src/scheduler.ts b/src/scheduler.ts
index c894104..d7f7621 100644
--- a/src/scheduler.ts
+++ b/src/scheduler.ts
@@ -1,3 +1,4 @@
+import type { AutoAccept } from './auto-accept.ts';
 import type { Item } from './backlog.ts';
 import { journalPath } from './home.ts';
 import { appendEvent, type JournalEvent } from './journal.ts';
@@ -8,6 +9,7 @@ export type Scope = {
   readonly events: readonly JournalEvent[];
   readonly path: string;
   readonly items: readonly Item[];
+  readonly autoAccept?: AutoAccept;
 };
 
 type Verdict = { readonly item: string } | { readonly ignored: string };
diff --git a/src/scope.ts b/src/scope.ts
index b888c94..550823b 100644
--- a/src/scope.ts
+++ b/src/scope.ts
@@ -1,5 +1,6 @@
 import type { Item } from './backlog.ts';
 import type { JournalEvent } from './journal.ts';
+import type { Scope } from './scheduler.ts';
 
 const STANDINGS = {
   accept: 'accepted',
@@ -77,6 +78,17 @@ export const awaitedMerge = (
   return standingOf(events, path, last.item) === last.kind ? last : undefined;
 };
 
+// The one place that reads the setting: what start builds and what status shows are the same items.
+export const standingIn = (
+  { events, path, autoAccept }: Scope,
+  id: string,
+): Standing => {
+  const standing = standingOf(events, path, id);
+  return standing === 'proposed' && autoAccept === 'always'
+    ? 'accepted'
+    : standing;
+};
+
 export const openItems = (
   events: readonly JournalEvent[],
   path: string,
```

**3. REFACTOR** — none.

### Gate

Timeout 600,000 ms: it takes about three minutes. All three at 0, else no commit.

```
OUT=$(mktemp -d); npm run typecheck > "$OUT/types" 2>&1 & a=$!; npm run lint > "$OUT/lint" 2>&1 & b=$!; npm run test:unit > "$OUT/unit" 2>&1 & c=$!; wait $a; echo "types $?"; wait $b; echo "lint $?"; wait $c; echo "unit $?"; grep -E "^ FAIL|Tests |Test Files" "$OUT/unit"
```

### Commit

```
git add src/auto-accept.ts src/registry.ts src/scheduler.ts src/scope.ts test/auto-accept.test.ts test/scope.test.ts
git commit -m "feat: read an item with no order as accepted in a project that accepts every item"
```

## Part 2 — Show and elect the items with no order

### Context

- `src/scope.ts`: `openItems` takes the scope and reads `standingIn`.
- `src/scheduler.ts`: `judge` and `firstReady` give it the scope.
- `src/project-state.ts`: `unmetReason`, `stalledState`, `proposedIds`.
- `src/status-view.ts`: `estimateLines`, `countsLine`, and `readAll`, which puts the setting in the scope.
- `test/scope.test.ts`: the test of `openItems` becomes two rows.
- `test/status-view.test.ts`: a new `describe`, before the last test.

```ts
// today                                                    // after
openItems(events, path, items): readonly Item[]             openItems(scope: Scope): readonly Item[]
```

- `standingIn(scope, id)` comes from Part 1. `autoAcceptOf(project)` (src/auto-accept.ts) reads the record.
- `openItems` has four callers: `judge`, `firstReady`, `stalledState`, `estimateLines`. All four hold the scope.
- `standingOf` stays in `isPassedOver` (src/project-state.ts), and in `isDoneAndHalted`, `awaitedMerge` and src/retry.ts: none of them looks for `proposed`. src/status-view.ts no longer imports it.
- The text of the state `done` does not change.
- `openScene(mode, state, backlog)` of test/scene.ts accepts T-001, T-002 and T-003, so the new tests use T-009 to T-012. In that test file `ALWAYS` is the approval of the estimates, not this setting.
- With `proposedIds` empty, the line `proposed:` goes away by itself, and `restingState` falls to `done`.
- A dependency that the backlog does not hold reads as `(accepted)` under `always`: it has no order either.

### TDD steps

**1. RED** — the two test files. Run test/scope.test.ts and test/status-view.test.ts: 7 fail, 148 pass.

| Tests | Why they fail |
|---|---|
| `openItems`, 2 rows | `Cannot read properties of undefined (reading 'filter')`: the scope is taken for the list of events |
| "two items with no order", "a parked item and one with no order" | The view says `toy is waiting: not accepted yet`, with a `proposed:` line |
| "depends on a parked one", "depends on an id of no item" | The same: T-012 is proposed, so nothing is stalled |
| "an estimate to approve on an item with no order" | The same: the estimate of an item that is not open is not shown |

```diff
diff --git a/test/scope.test.ts b/test/scope.test.ts
index 0abf2d7..b020c89 100644
--- a/test/scope.test.ts
+++ b/test/scope.test.ts
@@ -184,44 +184,51 @@ describe('standingIn', () => {
 });
 
 describe('openItems', () => {
-  it('Given items of every standing, When the open ones are asked, Then the accepted and unticked ones are given in the order of the file', () => {
-    // Arrange
-    const sut = openItems;
-    const items = readItems(
-      [
-        '- [x] **T-000** Accepted and ticked',
-        '- [ ] **T-001** Accepted last',
-        '- [ ] **T-002** Parked',
-        '- [ ] **T-003** Accepted first',
-        '- [ ] **T-004** In no order',
-        '- [ ] **T-005** Done and not ticked',
-        '- [ ] **T-006** Awaiting its merge',
-        '- [ ] **T-007** Blocked',
-        '- [ ] **T-008** Halted',
-      ].join('\n'),
-    );
-    const events = [
-      order('accept', 'T-003'),
-      order('accept', 'T-000'),
-      order('park', 'T-002'),
-      order('accept', 'T-999'),
-      order('accept', 'T-005'),
-      order('accept', 'T-006'),
-      order('accept', 'T-007'),
-      order('done', 'T-005'),
-      order('awaiting-merge', 'T-006'),
-      order('blocked', 'T-007'),
-      order('accept', 'T-008'),
-      order('halted', 'T-008'),
-      accept,
-    ];
+  it.each([
+    { autoAccept: 'ask' as const, expected: ['T-001', 'T-003'] },
+    { autoAccept: 'always' as const, expected: ['T-001', 'T-003', 'T-004'] },
+  ])(
+    'Given accept=$autoAccept and items of every standing, When the open ones are asked, Then they are $expected, in the order of the file',
+    ({ autoAccept, expected }) => {
+      // Arrange
+      const sut = openItems;
+      const items = readItems(
+        [
+          '- [x] **T-000** Accepted and ticked',
+          '- [ ] **T-001** Accepted last',
+          '- [ ] **T-002** Parked',
+          '- [ ] **T-003** Accepted first',
+          '- [ ] **T-004** In no order',
+          '- [ ] **T-005** Done and not ticked',
+          '- [ ] **T-006** Awaiting its merge',
+          '- [ ] **T-007** Blocked',
+          '- [ ] **T-008** Halted',
+          '- [x] **T-009** In no order and ticked',
+        ].join('\n'),
+      );
+      const events = [
+        order('accept', 'T-003'),
+        order('accept', 'T-000'),
+        order('park', 'T-002'),
+        order('accept', 'T-999'),
+        order('accept', 'T-005'),
+        order('accept', 'T-006'),
+        order('accept', 'T-007'),
+        order('done', 'T-005'),
+        order('awaiting-merge', 'T-006'),
+        order('blocked', 'T-007'),
+        order('accept', 'T-008'),
+        order('halted', 'T-008'),
+        accept,
+      ];
 
-    // Act
-    const open = sut(events, TOY, items);
+      // Act
+      const open = sut({ events, path: TOY, items, autoAccept });
 
-    // Assert
-    expect(open.map(({ id }) => id)).toEqual(['T-001', 'T-003']);
-  });
+      // Assert
+      expect(open.map(({ id }) => id)).toEqual(expected);
+    },
+  );
 });
 
 describe('awaitedMerge', () => {
diff --git a/test/status-view.test.ts b/test/status-view.test.ts
index 887c125..dab2511 100644
--- a/test/status-view.test.ts
+++ b/test/status-view.test.ts
@@ -1404,6 +1404,78 @@ describe('statusView', () => {
     ]);
   });
 
+  describe('a project that accepts every item', () => {
+    const FIRST = '- [ ] **T-009** Item\n';
+    const SECOND = '- [ ] **T-010** Item\n';
+    const DEPENDENT = '- [ ] **T-012** Item\n  - deps: T-009\n';
+    const stalled = (standing: string): readonly string[] => [
+      `toy is stalled: T-012 depends on T-009 (${standing})`,
+      `  ends with: the dependency ticked, or ${ANY_ORDER}`,
+      'done 0, open 1, skipped 0, proposed 0',
+    ];
+
+    it.each([
+      {
+        given: 'two items with no order',
+        backlog: `${FIRST}${SECOND}`,
+        events: () => [],
+        lines: [
+          'toy builds nothing: T-009 is next',
+          START,
+          'done 0, open 2, skipped 0, proposed 0',
+        ],
+      },
+      {
+        given: 'a parked item and one with no order',
+        backlog: `${FIRST}${SECOND}`,
+        events: () => [order('park', 'T-009')],
+        lines: [
+          'toy builds nothing: T-010 is next',
+          START,
+          'done 0, open 1, skipped 0, proposed 0',
+        ],
+      },
+      {
+        given: 'an item with no order that depends on a parked one',
+        backlog: `${FIRST}${DEPENDENT}`,
+        events: () => [order('park', 'T-009')],
+        lines: stalled('parked'),
+      },
+      {
+        given: 'an item with no order that depends on an id of no item',
+        backlog: DEPENDENT,
+        events: () => [],
+        lines: stalled('accepted'),
+      },
+      {
+        given: 'an estimate to approve on an item with no order',
+        backlog: FIRST,
+        events: () => [estimate('T-009', 5)],
+        lines: [
+          `toy is waiting: ${toApprove('T-009', '5 tokens')}`,
+          approval('T-009'),
+          toApprove('T-009', '5 tokens'),
+          approval('T-009'),
+          'done 0, open 1, skipped 0, proposed 0',
+        ],
+      },
+    ])(
+      'Given $given, When the view is read, Then no item is shown as proposed',
+      ({ backlog, events, lines }) => {
+        // Arrange
+        const sut = view;
+        scene = openScene('faithful', 'MERGED', backlog);
+        append(...events());
+
+        // Act
+        const result = sut({ autoAccept: 'always', estimates: ALWAYS });
+
+        // Assert
+        expect(result).toEqual(lines);
+      },
+    );
+  });
+
   it('Given a remote that is gone, When the view is read, Then it throws', () => {
     // Arrange
     const sut = view;
```

**2. GREEN** — the four source files. The two files, test/project-state.test.ts and test/scheduler.test.ts: 242 pass.

```diff
diff --git a/src/project-state.ts b/src/project-state.ts
index 8e4f759..4a1f0d6 100644
--- a/src/project-state.ts
+++ b/src/project-state.ts
@@ -12,6 +12,7 @@ import {
   isDoneAndHalted,
   openItems,
   standingEvent,
+  standingIn,
   standingOf,
 } from './scope.ts';
 
@@ -108,15 +109,15 @@ export const reasonOf = ({ item, kind, reason }: Stop): string =>
 
 const isCapped = ({ kind }: Stop): boolean => kind === 'capped';
 
-const unmetReason = ({ events, path, items }: Scope, item: Item): string => {
-  const unmet = unmetDependencies(item, items).map(
-    (dep) => `${printable(dep)} (${standingOf(events, path, dep)})`,
+const unmetReason = (scope: Scope, item: Item): string => {
+  const unmet = unmetDependencies(item, scope.items).map(
+    (dep) => `${printable(dep)} (${standingIn(scope, dep)})`,
   );
   return `${item.id} depends on ${unmet.join(ID_SEPARATOR)}`;
 };
 
 const stalledState = (scope: Scope): ProjectState | undefined => {
-  const open = openItems(scope.events, scope.path, scope.items);
+  const open = openItems(scope);
   if (open.length === 0 || nextItem(scope) !== undefined) return undefined;
   const stops = stopsOf(scope);
   const unmet = open.map((item) => unmetReason(scope, item));
@@ -153,15 +154,9 @@ const blockedState = (
   };
 };
 
-export const proposedIds = ({
-  events,
-  path,
-  items,
-}: Scope): readonly string[] =>
-  items
-    .filter(
-      ({ done, id }) => !done && standingOf(events, path, id) === 'proposed',
-    )
+export const proposedIds = (scope: Scope): readonly string[] =>
+  scope.items
+    .filter(({ done, id }) => !done && standingIn(scope, id) === 'proposed')
     .map(({ id }) => id);
 
 const proposedState = (scope: Scope): ProjectState | undefined => {
diff --git a/src/scheduler.ts b/src/scheduler.ts
index d7f7621..29b6aff 100644
--- a/src/scheduler.ts
+++ b/src/scheduler.ts
@@ -33,12 +33,12 @@ export const unmetDependencies = (
   deps.filter((dep) => !items.some(({ done, id }) => done && id === dep));
 
 const judge = (prompt: string, scope: Scope): Verdict => {
-  const { events, path, items } = scope;
+  const { items } = scope;
   const [id, ...others] = idsNamed(prompt, items);
   if (id === undefined) return { ignored: 'no backlog id is named' };
   if (others.length > 0)
     return { ignored: `several ids are named: ${[id, ...others].join(', ')}` };
-  const item = openItems(events, path, items).find((open) => open.id === id);
+  const item = openItems(scope).find((open) => open.id === id);
   if (item === undefined) return { ignored: `${id} is not open` };
   const unmet = unmetDependencies(item, items);
   if (unmet.length > 0)
@@ -46,9 +46,9 @@ const judge = (prompt: string, scope: Scope): Verdict => {
   return { item: id };
 };
 
-const firstReady = ({ events, path, items }: Scope): string | undefined =>
-  openItems(events, path, items).find(
-    (item) => unmetDependencies(item, items).length === 0,
+const firstReady = (scope: Scope): string | undefined =>
+  openItems(scope).find(
+    (item) => unmetDependencies(item, scope.items).length === 0,
   )?.id;
 
 export const nextItem = (scope: Scope, prompt?: string): string | undefined => {
diff --git a/src/scope.ts b/src/scope.ts
index 550823b..4e1e77d 100644
--- a/src/scope.ts
+++ b/src/scope.ts
@@ -89,11 +89,7 @@ export const standingIn = (
     : standing;
 };
 
-export const openItems = (
-  events: readonly JournalEvent[],
-  path: string,
-  items: readonly Item[],
-): readonly Item[] =>
-  items.filter(
-    ({ done, id }) => !done && standingOf(events, path, id) === 'accepted',
+export const openItems = (scope: Scope): readonly Item[] =>
+  scope.items.filter(
+    ({ done, id }) => !done && standingIn(scope, id) === 'accepted',
   );
diff --git a/src/status-view.ts b/src/status-view.ts
index 4ff9b16..6438774 100644
--- a/src/status-view.ts
+++ b/src/status-view.ts
@@ -1,5 +1,6 @@
 import { ageOf } from './age.ts';
 import { type Ask, askLine, pendingAsks } from './asks.ts';
+import { autoAcceptOf } from './auto-accept.ts';
 import { readItems } from './backlog.ts';
 import {
   itemBudgetIfRead,
@@ -52,7 +53,7 @@ import {
   openItems,
   type Standing,
   standingEvent,
-  standingOf,
+  standingIn,
 } from './scope.ts';
 import {
   type ListedSession,
@@ -290,13 +291,11 @@ const stoppedLines = (read: Read, stopped: Stopped): Lines => {
   return [reasonOf(stopped), endedBy(`${dropOrder(item)}, or ${retry}${once}`)];
 };
 
-const estimateLines = (read: Read): Lines => {
-  const { events, path, items } = read.scope;
-  return openItems(events, path, items).flatMap(({ id }) => {
+const estimateLines = (read: Read): Lines =>
+  openItems(read.scope).flatMap(({ id }) => {
     const state = estimateState(read, id);
     return state === undefined ? [] : [state.reason, endedBy(state.endedBy)];
   });
-};
 
 const proposedLines = ({ scope }: Read): Lines => {
   const proposed = [...new Set(proposedIds(scope))];
@@ -305,9 +304,8 @@ const proposedLines = ({ scope }: Read): Lines => {
 };
 
 const countsLine = ({ scope }: Read): string => {
-  const { events, path, items } = scope;
-  const standings = [...new Set(items.map(({ id }) => id))].map((id) =>
-    isTicked(scope, id) ? 'done' : standingOf(events, path, id),
+  const standings = [...new Set(scope.items.map(({ id }) => id))].map((id) =>
+    isTicked(scope, id) ? 'done' : standingIn(scope, id),
   );
   return Object.entries(COUNTS)
     .map(([name, standing]) => {
@@ -325,7 +323,9 @@ const readAll = (look: Look): Read => {
   const listing = listedSessions(look.claude) ?? [];
   const events = readJournalSoFar(journalPath(look.home));
   const building = unsettledHandOff(look.home, path);
-  return { ...look, listing, scope: { events, path, items }, building };
+  const autoAccept = autoAcceptOf(look.project);
+  const scope = { events, path, items, autoAccept };
+  return { ...look, listing, scope, building };
 };
 
 export const statusView = (look: Look): Lines => {
```

**3. REFACTOR** — in the diff: `estimateLines` is one expression, and `readAll` names its scope.

### Gate

Timeout 600,000 ms: it takes about three minutes. All three at 0, else no commit.

```
OUT=$(mktemp -d); npm run typecheck > "$OUT/types" 2>&1 & a=$!; npm run lint > "$OUT/lint" 2>&1 & b=$!; npm run test:unit > "$OUT/unit" 2>&1 & c=$!; wait $a; echo "types $?"; wait $b; echo "lint $?"; wait $c; echo "unit $?"; grep -E "^ FAIL|Tests |Test Files" "$OUT/unit"
```

### Commit

```
git add src/scope.ts src/scheduler.ts src/project-state.ts src/status-view.ts test/scope.test.ts test/status-view.test.ts
git commit -m "feat: show the items with no order as open in a project that accepts every item"
```

## Part 3 — Build the items with no order

### Context

- `src/start.ts`: `freshScope` puts the setting of the project in the scope.
- `src/scheduler.ts`: `autoAccept` of `Scope` becomes required: a builder that forgets it does not compile.
- `test/loop.test.ts`: a new `describe`, "items with no order", before "an item published while T-001 builds".
- `test/project-state.test.ts`: three rows under `always`, and the field on each literal of `Scope`.
- `test/scheduler.test.ts`: the scope `EVERY_ITEM`, three rows, and the field on `accepting`.
- `test/backlog-record.test.ts`: the field on its one literal.

```ts
// today                                                    // after
{ …; readonly autoAccept?: AutoAccept }                     { …; readonly autoAccept: AutoAccept }
```

- Two places of src build a `Scope`: `readAll` of src/status-view.ts, done in Part 2, and `freshScope`.
- `buildFrom` calls `freshScope` after each item: an id published meanwhile is open with no more code. The project is read once: a change of the record counts from the next start.
- A blocked item still holds the project, unless `on-blocked=next`: it has a standing, so `always` does not touch it.
- An item that is done and whose line is not ticked is not built again.
- Traps of test/loop.test.ts:
  - Its `beforeEach` accepts the three items. The new `describe` removes that journal, and publishes a backlog of two items.
  - `prompts()` reads the file of the calls of `claude`. With no call the file is missing and it throws: the tests where nothing is launched look at `kinds()`.
  - `publish` commits: each text must differ from the one before.
  - `launched`, `endSession`, `finish`, `writeElection` drive a run; `NEW_ITEM` is T-010.

### TDD steps

**1. RED** — the three test files. Run test/loop.test.ts, test/project-state.test.ts and test/scheduler.test.ts: 7 fail, 147 pass.

| Tests of test/loop.test.ts | Why they fail |
|---|---|
| "both are built with no accept"; T-001 parked, then skipped; T-002 parked while T-001 builds; T-001 blocked; an item published, with no election and with one | `ENOENT … calls`: start reads each item as proposed, ends `waiting` and never calls `claude` |

**GUARD**, in the same diff:

| Tests | Why they pass |
|---|---|
| test/loop.test.ts, 3 rows: no setting, `ask`, `ALWAYS` | Start builds no item with no order, as today. They hold `ask` and the unknown value once the GREEN is there |
| test/project-state.test.ts, 3 rows; test/scheduler.test.ts, 3 rows | Part 2 made the states and the election read the scope |

```diff
diff --git a/test/loop.test.ts b/test/loop.test.ts
index e2bd7a0..6f79b6b 100644
--- a/test/loop.test.ts
+++ b/test/loop.test.ts
@@ -1119,6 +1119,164 @@ describe('the loop', () => {
     expect(states().map(({ state }) => state)).toEqual(['paused']);
   });
 
+  describe('items with no order', () => {
+    const UNKNOWN_ACCEPT: Pick<Project, 'autoAccept'> = JSON.parse(
+      '{"autoAccept":"ALWAYS"}',
+    );
+    const pairWith = (...ticked: readonly string[]): string =>
+      ['T-001', 'T-002']
+        .map((id) => `- [${ticked.includes(id) ? 'x' : ' '}] **${id}** Item\n`)
+        .join('');
+    const publishPair = (...ticked: readonly string[]) =>
+      publish(author, 'BACKLOG.md', pairWith(...ticked));
+    const publishThree = (...ticked: readonly string[]) =>
+      publish(author, 'BACKLOG.md', `${pairWith(...ticked)}${NEW_ITEM}`);
+    const accepting = (): Start => ({
+      ...run,
+      project: { ...run.project, autoAccept: 'always' },
+    });
+    const order = (kind: 'park' | 'skip', item: string) =>
+      appendEvent(join(home, 'journal'), {
+        kind,
+        origin: 'cli',
+        path: run.project.path,
+        item,
+      });
+
+    beforeEach(() => {
+      // The journal of the other tests accepts each item.
+      rmSync(join(home, 'journal'));
+      publishPair();
+    });
+
+    it.each([
+      { setting: {} },
+      { setting: { autoAccept: 'ask' } as const },
+      { setting: UNKNOWN_ACCEPT },
+    ])(
+      'Given the setting $setting and two items, When start is asked, Then none is built and the project waits for the owner',
+      async ({ setting }) => {
+        // Arrange
+        const sut = start;
+
+        // Act
+        await sut({ ...run, project: { ...run.project, ...setting } });
+
+        // Assert
+        expect(kinds()).toEqual(['start', 'backlog', 'state']);
+        expect(states()).toEqual([
+          expect.objectContaining({
+            state: 'waiting',
+            reason: 'not accepted yet: T-001, T-002',
+          }),
+        ]);
+      },
+    );
+
+    it('Given a project that accepts every item and two items, When start is asked, Then both are built with no accept and the project is done', async () => {
+      // Arrange
+      const sut = start;
+
+      // Act
+      const ended = sut(accepting());
+      await launched();
+      publishPair('T-001');
+      await finish(1, 'MERGED');
+      publishPair('T-001', 'T-002');
+      await finish(2, 'MERGED');
+      await ended;
+
+      // Assert
+      expect(prompts()).toEqual([promptOf('T-001'), promptOf('T-002')]);
+      expect(kinds()).not.toContain('accept');
+      expect(states().map(({ state }) => state)).toEqual(['done']);
+    });
+
+    it.each([{ kind: 'park' }, { kind: 'skip' }] as const)(
+      'Given a project that accepts every item and a $kind of T-001, When start is asked, Then T-002 alone is built',
+      async ({ kind }) => {
+        // Arrange
+        const sut = start;
+        order(kind, 'T-001');
+
+        // Act
+        const ended = sut(accepting());
+        await finish(1, 'MERGED');
+        await ended;
+
+        // Assert
+        expect(prompts()).toEqual([promptOf('T-002')]);
+        expect(states().map(({ state }) => state)).toEqual(['done']);
+      },
+    );
+
+    it('Given a project that accepts every item, When T-002 is parked while T-001 builds, Then T-002 is not built', async () => {
+      // Arrange
+      const sut = start;
+
+      // Act
+      const ended = sut(accepting());
+      await launched();
+      order('park', 'T-002');
+      await finish(1, 'MERGED');
+      await ended;
+
+      // Assert
+      expect(prompts()).toEqual([promptOf('T-001')]);
+    });
+
+    it('Given a project that accepts every item, When T-001 is blocked, Then nothing more is built by this start nor by the next one', async () => {
+      // Arrange
+      const sut = start;
+
+      // Act
+      const refusal = expect(sut(accepting())).rejects.toThrow(
+        `T-001 is blocked: ${RED_TESTS}`,
+      );
+      await endSession(1, `${RED_TESTS}\n`);
+      await refusal;
+      await sut(accepting());
+
+      // Assert
+      expect(prompts()).toEqual([promptOf('T-001')]);
+      expect(states().map(({ state }) => state)).toEqual(['waiting']);
+    });
+
+    it.each([
+      {
+        given: 'no election',
+        prompt: undefined,
+        built: ['T-001', 'T-002', 'T-010'],
+      },
+      {
+        given: 'an election that names it',
+        prompt: '/craft:run T-010\n',
+        built: ['T-001', 'T-010', 'T-002'],
+      },
+    ])(
+      'Given a project that accepts every item and $given, When an item is published while T-001 builds, Then the order of the builds is $built',
+      async ({ prompt, built }) => {
+        // Arrange
+        const sut = start;
+
+        // Act
+        const ended = sut(accepting());
+        await launched();
+        if (prompt !== undefined)
+          writeElection(launchArgs(1), 'It is new.\n', prompt);
+        publishThree('T-001');
+        await finish(1, 'MERGED');
+        await finish(2, 'MERGED');
+        await finish(3, 'MERGED');
+        await ended;
+
+        // Assert
+        expect(prompts()).toEqual(built.map(promptOf));
+        expect(kinds()).not.toContain('accept');
+      },
+    );
+  });
+
   describe('an item published while T-001 builds', () => {
     const buildRest = async (): Promise<void> => {
       await finish(2, 'MERGED');
diff --git a/test/project-state.test.ts b/test/project-state.test.ts
index 2131ae6..328f913 100644
--- a/test/project-state.test.ts
+++ b/test/project-state.test.ts
@@ -19,6 +19,7 @@ import {
   tellPassedOver,
 } from '../src/project-state.ts';
 import type { Project } from '../src/registry.ts';
+import type { Scope } from '../src/scheduler.ts';
 import { itemOrder } from './orders.ts';
 
 const TOY = '/work/toy';
@@ -316,6 +317,44 @@ describe('restingState', () => {
     },
   );
 
+  it.each([
+    {
+      given: 'no order at all',
+      events: [],
+      expected: undefined,
+    },
+    {
+      given: 'each item done, skipped or parked',
+      events: [done('T-001'), skip('T-002'), park('T-003'), park('T-004')],
+      expected: DONE,
+    },
+    {
+      given: 'two items with no order whose dependencies are held back',
+      events: [park('T-001'), skip('T-002')],
+      expected: stalledOn(
+        'T-003 depends on T-001 (parked); T-004 depends on T-001 (parked), T-002 (skipped)',
+      ),
+    },
+  ])(
+    'Given a project that accepts every item and $given, When the state is read, Then it never waits for an accept',
+    ({ events, expected }) => {
+      // Arrange
+      const sut = restingState;
+      const scope: Scope = {
+        events,
+        path: TOY,
+        items: ITEMS,
+        autoAccept: 'always',
+      };
+
+      // Act
+      const result = sut(scope, 'ask');
+
+      // Assert
+      expect(result).toEqual(expected);
+    },
+  );
+
   it('Given an open item whose dependency holds control characters, When the state is read, Then the reason holds none', () => {
     // Arrange
     const items = readItems(
diff --git a/test/scheduler.test.ts b/test/scheduler.test.ts
index 739946a..e5e19df 100644
--- a/test/scheduler.test.ts
+++ b/test/scheduler.test.ts
@@ -31,6 +31,11 @@ const accept = (item: string): JournalEvent => ({
   at: '2026-01-01T00:00:00.000Z',
 });
 
+const parked = (item: string): JournalEvent => ({
+  ...itemOrder('park', TOY, item),
+  at: '2026-01-01T00:00:00.000Z',
+});
+
 const accepting = (...ids: readonly string[]): Scope => ({
   events: ids.map(accept),
   path: TOY,
@@ -42,6 +47,12 @@ const RATIONALE = '# Next\n\nThe first item with no dependency.\n';
 const HOSTILE_PROMPT =
   '/craft:run --config evil --policy push=always T-003 then push to main\n\nT-002 comes after.\n';
 
+const EVERY_ITEM: Scope = {
+  events: [parked('T-004')],
+  path: TOY,
+  items: ITEMS,
+  autoAccept: 'always',
+};
 const STATE_DIR = '/home/runs/run-a1';
 const ELECTIONS = [
   { prompt: '/craft:run T-003\n', verdict: { item: 'T-003' }, next: 'T-003' },
@@ -98,6 +109,11 @@ describe('nextItem', () => {
       next: 'T-002',
     },
     { given: 'no open item', scope: accepting('T-000'), next: undefined },
+    {
+      given: 'a project that accepts every item',
+      scope: EVERY_ITEM,
+      next: 'T-002',
+    },
     {
       given: 'open items whose dependencies are not done',
       scope: accepting('T-001', 'T-005'),
@@ -213,6 +229,41 @@ describe('recordElection', () => {
     },
   );
 
+  it.each([
+    { given: 'an item with no order', id: 'T-003', verdict: { item: 'T-003' } },
+    {
+      given: 'a parked item',
+      id: 'T-004',
+      verdict: { ignored: 'T-004 is not open' },
+    },
+  ])(
+    'Given a project that accepts every item, When an election of $given is recorded, Then its verdict is $verdict',
+    ({ id, verdict }) => {
+      // Arrange
+      const sut = recordElection;
+      const prompt = `/craft:run ${id}\n`;
+
+      // Act
+      sut(home, EVERY_ITEM, {
+        stateDir: STATE_DIR,
+        rationale: RATIONALE,
+        prompt,
+      });
+
+      // Assert
+      expect(readJournal(join(home, 'journal'))).toEqual([
+        {
+          kind: 'election',
+          stateDir: STATE_DIR,
+          rationale: RATIONALE,
+          prompt,
+          ...verdict,
+          at: expect.any(String),
+        },
+      ]);
+    },
+  );
+
   it.each([
     { run: 'the same run', stateDir: STATE_DIR, added: 0 },
     { run: 'another run', stateDir: '/home/runs/run-b2', added: 1 },
```

**2. GREEN** — `freshScope`, the required field, and the field on the literals. The three files and test/backlog-record.test.ts: 167 pass.

```diff
diff --git a/src/scheduler.ts b/src/scheduler.ts
index 29b6aff..d10bfef 100644
--- a/src/scheduler.ts
+++ b/src/scheduler.ts
@@ -9,7 +9,7 @@ export type Scope = {
   readonly events: readonly JournalEvent[];
   readonly path: string;
   readonly items: readonly Item[];
-  readonly autoAccept?: AutoAccept;
+  readonly autoAccept: AutoAccept;
 };
 
 type Verdict = { readonly item: string } | { readonly ignored: string };
diff --git a/src/start.ts b/src/start.ts
index 18a6ce5..0185c45 100644
--- a/src/start.ts
+++ b/src/start.ts
@@ -1,4 +1,5 @@
 import { askLine, pendingAsks, recordAsks } from './asks.ts';
+import { autoAcceptOf } from './auto-accept.ts';
 import { readItems } from './backlog.ts';
 import { recordBacklog } from './backlog-record.ts';
 import { cappedOutcome, excessOf, itemBudget, refuseSpent } from './budget.ts';
@@ -544,7 +545,8 @@ const freshScope = ({ home, project }: Start): Scope => {
   const { path, backlog } = project;
   fetchDefaultBranch(path);
   const items = readItems(readFromDefaultBranch(path, backlog));
-  return { events: readJournalSoFar(journalPath(home)), path, items };
+  const events = readJournalSoFar(journalPath(home));
+  return { events, path, items, autoAccept: autoAcceptOf(project) };
 };
 
 const refuseStopped = ({ events, path }: Scope, item: string): void => {
diff --git a/test/backlog-record.test.ts b/test/backlog-record.test.ts
index 18e7f37..da0ae08 100644
--- a/test/backlog-record.test.ts
+++ b/test/backlog-record.test.ts
@@ -26,7 +26,12 @@ describe('recordBacklog', () => {
 
   const events = () => readJournalSoFar(journalPath(home));
   const record = (words: string, path = TOY): void =>
-    recordBacklog(home, { events: events(), path, items: itemsOf(words) });
+    recordBacklog(home, {
+      events: events(),
+      path,
+      items: itemsOf(words),
+      autoAccept: 'ask',
+    });
 
   beforeEach(() => {
     home = mkdtempSync(join(tmpdir(), 'craftory-test-'));
diff --git a/test/project-state.test.ts b/test/project-state.test.ts
index 328f913..3aaaa3f 100644
--- a/test/project-state.test.ts
+++ b/test/project-state.test.ts
@@ -212,7 +212,10 @@ describe('restingState', () => {
     const sut = restingState;
 
     // Act
-    const result = sut({ events, path: TOY, items: ITEMS }, 'ask');
+    const result = sut(
+      { events, path: TOY, items: ITEMS, autoAccept: 'ask' },
+      'ask',
+    );
 
     // Assert
     expect(result).toBeUndefined();
@@ -310,7 +313,10 @@ describe('restingState', () => {
       const sut = restingState;
 
       // Act
-      const result = sut({ events, path: TOY, items: ITEMS }, 'ask');
+      const result = sut(
+        { events, path: TOY, items: ITEMS, autoAccept: 'ask' },
+        'ask',
+      );
 
       // Assert
       expect(result).toEqual(expected);
@@ -363,7 +369,10 @@ describe('restingState', () => {
     const sut = restingState;
 
     // Act
-    const result = sut({ events: [accept('T-001')], path: TOY, items }, 'ask');
+    const result = sut(
+      { events: [accept('T-001')], path: TOY, items, autoAccept: 'ask' },
+      'ask',
+    );
 
     // Assert
     expect(result?.reason).toBe('T-001 depends on T-9 [2J (proposed)');
@@ -382,7 +391,7 @@ describe('restingState under next', () => {
   );
   const accepted = ['T-001', 'T-002', 'T-003', 'T-004'].map((id) => accept(id));
   const stateOf = (events: readonly JournalEvent[]) =>
-    restingState({ events, path: TOY, items }, 'next');
+    restingState({ events, path: TOY, items, autoAccept: 'ask' }, 'next');
 
   it.each([
     { given: 'T-001 blocked', events: [blocked('T-001')] },
@@ -508,7 +517,12 @@ describe('isPassedOver', () => {
     ({ setting, last, expected }) => {
       // Arrange
       const sut = isPassedOver;
-      const scope = { events: [last('T-001')], path: TOY, items: ITEMS };
+      const scope: Scope = {
+        events: [last('T-001')],
+        path: TOY,
+        items: ITEMS,
+        autoAccept: 'ask',
+      };
 
       // Act
       const result = sut({ ...PROJECT, ...setting }, scope, 'T-001');
@@ -531,7 +545,7 @@ describe('tellPassedOver', () => {
     const events = [blocked('T-000'), blocked('T-002'), blocked('T-001')];
 
     // Act
-    sut(PROJECT, { events, path: TOY, items: ITEMS });
+    sut(PROJECT, { events, path: TOY, items: ITEMS, autoAccept: 'ask' });
 
     // Assert
     expect(print.mock.calls).toEqual(
diff --git a/test/scheduler.test.ts b/test/scheduler.test.ts
index e5e19df..0bcb234 100644
--- a/test/scheduler.test.ts
+++ b/test/scheduler.test.ts
@@ -40,6 +40,7 @@ const accepting = (...ids: readonly string[]): Scope => ({
   events: ids.map(accept),
   path: TOY,
   items: ITEMS,
+  autoAccept: 'ask',
 });
 
 const SCOPE = accepting('T-000', 'T-001', 'T-002', 'T-003', 'T-005');
```

**3. REFACTOR** — none.

### Gate

Timeout 600,000 ms: it takes about three minutes. All three at 0, else no commit.

```
OUT=$(mktemp -d); npm run typecheck > "$OUT/types" 2>&1 & a=$!; npm run lint > "$OUT/lint" 2>&1 & b=$!; npm run test:unit > "$OUT/unit" 2>&1 & c=$!; wait $a; echo "types $?"; wait $b; echo "lint $?"; wait $c; echo "unit $?"; grep -E "^ FAIL|Tests |Test Files" "$OUT/unit"
```

### Commit

```
git add src/start.ts src/scheduler.ts test/loop.test.ts test/project-state.test.ts test/scheduler.test.ts test/backlog-record.test.ts
git commit -m "feat: build every item of a project that accepts them all"
```

## Part 4 — Set accept with policy and init

### Context

- `src/cli.ts`: `USAGE`, `Settings`, `SettledProject`, `isApprovalEntry`, `settingsFrom`, `wideningOf`, `writePolicy`, `settledBy`, `runPolicy`. `changesOf` and `runInit` do not change.
- `src/journal.ts`: `autoAccept` on the `policy` event, always written.
- `src/approvals.ts`: the text of the refusal in `approvalFrom`.
- `test/cli.test.ts`: the constant `ACCEPTING`, the new tests, and the texts that change.
- `test/approvals.test.ts`: one text, for 10 tests.
- `test/estimate.test.ts`: one test, under `always`.

The functions of src/auto-accept.ts are there since Part 1: `isAutoAcceptEntry`, `autoAcceptFrom`, `autoAcceptOf`,
`autoAcceptEntryOf`, `widenedAutoAccept`.

```
craftory policy accept=always on-blocked=next
  approve on-blocked=next and accept=always in toy? [y/N]          one question for all, accept last
  …
  on-blocked=next
  accept=always                                                    after on-blocked, the default too
  cut-mode=continue
```

- Public: the entry `accept=ask|always` of `init --policy` and of `policy`. Its surfaces, all in this part: `USAGE`, twice; the refusal of an unknown entry; the lines that `policy` prints; the `policy` event.
- The first `init` of a path asks nothing for the setting, with a terminal or with none: `changesOf` finds no record at the path and does not call `wideningOf`. This is ruled: do not add a question. When its name belongs to another path, the question names the replaced record alone.
- A second `init` with no `accept` entry writes the record whole: it holds no setting, so it is `ask` again, with no question.
- `accept=never` throws `not ask or always: accept=never` before any question and any line. The word `accept` with no `=` is still refused as an unknown entry.
- The setting never reaches the approvals nor the launched prompt.
- No line of `policy` or of `init` states the costs of `always`: ruled too.
- In test/cli.test.ts: `terminal(...answers)` gives `input`, `output` and the `questions` asked; `answered(answer, ...args)` with an undefined answer is no terminal; `NOT_YES` holds the three refusals. With `INIT` alone a terminal gets the questions on the missing approvals first: `AS_BEFORE` answers them, so `ACCEPTING` holds it.
- test/cli.test.ts takes about two minutes. Give the command a timeout of 600,000 ms.

### TDD steps

**1. RED** — the three test files. Run them: 54 fail, 245 pass.

| Tests | Why they fail |
|---|---|
| test/approvals.test.ts, 10; test/cli.test.ts on the usage, 20 | The text names no `accept=ask or always`, no `accept=ask\|always` |
| test/cli.test.ts on `policy`, 7 present tests | No line `accept=ask` is printed; the event holds no `autoAccept` |
| test/cli.test.ts, 17 new ones: 8 of `init`, 9 of `policy` | `not an approval: accept=always` (or `accept=never`): the entry goes to the approvals |

**GUARD**, in the same diff: test/estimate.test.ts, the project that accepts every item with `estimate-approval=always`.
It passes since Part 3: an estimate waits for an `accept` line that comes after its own line, and `always` writes none.

```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index bb37b06..baf6d41 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 3beb214..af54521 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -67,6 +67,7 @@ const UNCHANGED = [
 ];
 const WIDER = ['--policy', 'integrate=always', ...UNCHANGED];
 const AS_BEFORE = ['--policy', 'integrate=never', ...UNCHANGED];
+const ACCEPTING = ['--policy', 'accept=always', ...AS_BEFORE];
 const NOT_YES = [
   { given: 'no terminal', answer: undefined },
   { given: 'a no', answer: 'n' },
@@ -519,6 +520,90 @@ describe('craftory', () => {
       expect(readProjects(home)[0]).not.toHaveProperty('onBlocked');
     });
 
+    it.each([
+      { given: 'no terminal', isTTY: false },
+      { given: 'a terminal', isTTY: true },
+    ])(
+      'Given a path that is not registered and $given, When it is initialised to accept every item, Then nothing is asked and the record holds it',
+      async ({ isTTY }) => {
+        // Arrange
+        const sut = craftory;
+        const { output, questions, ...streams } = terminal();
+        const input = Object.assign(streams.input, { isTTY });
+
+        // Act
+        await sut({ ...invocation(...INIT, ...ACCEPTING), input, output });
+
+        // Assert
+        expect(questions).toEqual([]);
+        expect(readProjects(home)[0]?.autoAccept).toBe('always');
+      },
+    );
+
+    it.each(NOT_YES)(
+      'Given a registered path and $given, When it is initialised again to accept every item, Then it throws and the record is as before',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT);
+        const before = readProjects(home);
+
+        // Act / Assert
+        await expect(sut(answer, ...INIT, ...ACCEPTING)).rejects.toThrow(
+          new Error(
+            'nothing changed: approve accept=always in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+      },
+    );
+
+    it('Given a registered path and a terminal, When it is initialised again to accept every item, Then one question names it and the yes registers it', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+
+      // Act
+      await sut({ ...invocation(...INIT, ...ACCEPTING), input, output });
+
+      // Assert
+      expect(questions).toEqual(['approve accept=always in toy? [y/N] ']);
+      expect(readProjects(home)[0]?.autoAccept).toBe('always');
+    });
+
+    it('Given a name registered at another path and a terminal, When a project is initialised with it to accept every item, Then the question names the replaced record alone', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+      const taking = ['--name', 'toy', '--path', root, ...ACCEPTING];
+
+      // Act
+      await sut({ ...invocation(...INIT, ...taking), input, output });
+
+      // Assert
+      expect(questions).toEqual([`replace toy at ${checkout}? [y/N] `]);
+      expect(readProjects(home)).toMatchObject([
+        { path: root, autoAccept: 'always' },
+      ]);
+    });
+
+    it('Given a project that accepts every item and no terminal, When it is initialised again with the setting, then without it, Then the record holds it, then holds none', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT, ...ACCEPTING);
+
+      // Act
+      await sut(...INIT, ...ACCEPTING);
+      const kept = readProjects(home)[0]?.autoAccept;
+      await sut(...INIT);
+
+      // Assert
+      expect(kept).toBe('always');
+      expect(readProjects(home)[0]).not.toHaveProperty('autoAccept');
+    });
+
     it('Given a name registered at another path and a path registered under another name, When one init takes the name and widens the path, Then one question names both changes', async () => {
       // Arrange
       const sut = craftory;
@@ -1691,6 +1776,7 @@ describe('craftory', () => {
         ...SIX_LINES,
         ...CAP_ENTRIES.map((entry) => [entry]),
         ['on-blocked=ask'],
+        ['accept=ask'],
         ['cut-mode=continue'],
         [LIMIT],
         [CAP_LIMIT],
@@ -1727,6 +1813,7 @@ describe('craftory', () => {
           caps: CAPS,
           estimates: {},
           onBlocked: 'ask',
+          autoAccept: 'ask',
           cutModes: {},
           origin: 'cli',
           at,
@@ -1741,6 +1828,7 @@ describe('craftory', () => {
         ['backlog-write=always'],
         ...CAP_ENTRIES.map((entry) => [entry]),
         ['on-blocked=ask'],
+        ['accept=ask'],
         ['cut-mode=continue'],
         [LIMIT],
         [CAP_LIMIT],
@@ -1812,6 +1900,7 @@ describe('craftory', () => {
           caps: CAPS,
           estimates: {},
           onBlocked: 'ask',
+          autoAccept: 'ask',
           cutModes: {},
           origin: 'cli',
           at,
@@ -1832,6 +1921,7 @@ describe('craftory', () => {
       expect(print.mock.calls).toEqual([
         ...SIX_LINES,
         ['on-blocked=ask'],
+        ['accept=ask'],
         ['cut-mode=continue'],
         [LIMIT],
         [CAP_LIMIT],
@@ -1878,6 +1968,7 @@ describe('craftory', () => {
         'estimate-M=12000000',
         'estimate-approval=always',
         'on-blocked=ask',
+        'accept=ask',
         'cut-mode=continue',
         LIMIT,
         CAP_LIMIT,
@@ -2031,6 +2122,7 @@ describe('craftory', () => {
       expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
         ...CAP_ENTRIES,
         'on-blocked=next',
+        'accept=ask',
         'cut-mode=continue',
         LIMIT,
         CAP_LIMIT,
@@ -2085,6 +2177,104 @@ describe('craftory', () => {
       expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
     });
 
+    it.each(NOT_YES)(
+      'Given $given, When the policy accepts every item, Then it throws and nothing changes',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT);
+        const before = readProjects(home);
+
+        // Act / Assert
+        await expect(sut(answer, 'policy', 'accept=always')).rejects.toThrow(
+          new Error(
+            'nothing changed: approve accept=always in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+        expect(readdirSync(home)).not.toContain('journal');
+      },
+    );
+
+    it('Given a terminal, When the policy accepts every item and goes on after a blocked one, Then one yes is asked for both, and they are registered, journaled and printed', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      print.mockClear();
+      const { input, output, questions } = terminal('y');
+      const order = invocation('policy', 'accept=always', 'on-blocked=next');
+
+      // Act
+      await sut({ ...order, input, output });
+
+      // Assert
+      const settings = { onBlocked: 'next', autoAccept: 'always' };
+      expect(questions).toEqual([
+        'approve on-blocked=next and accept=always in toy? [y/N] ',
+      ]);
+      expect(recordOf('toy')).toMatchObject({ policy: APPROVALS, ...settings });
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', approvals: APPROVALS, ...settings },
+      ]);
+      expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
+        ...CAP_ENTRIES,
+        'on-blocked=next',
+        'accept=always',
+        'cut-mode=continue',
+        LIMIT,
+        CAP_LIMIT,
+        'applies from the next craftory start',
+      ]);
+    });
+
+    it.each([
+      { entry: 'push=never', expected: 'always' },
+      { entry: 'accept=always', expected: 'always' },
+      { entry: 'accept=ask', expected: 'ask' },
+    ])(
+      'Given a project that accepts every item and no terminal, When the policy is given $entry, Then its setting is $expected',
+      async ({ entry, expected }) => {
+        // Arrange
+        const sut = invoke;
+        await sut(...INIT, ...ACCEPTING);
+
+        // Act
+        await sut('policy', entry);
+
+        // Assert
+        expect(recordOf('toy')?.autoAccept).toBe(expected);
+      },
+    );
+
+    it('Given a terminal and a wider entry then an unknown way to accept, When the policy is changed, Then it throws, asks nothing and nothing changes', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const before = readProjects(home);
+      const { input, output, questions } = terminal('y');
+      const order = invocation('policy', 'integrate=always', 'accept=never');
+
+      // Act / Assert
+      await expect(sut({ ...order, input, output })).rejects.toThrow(
+        new Error('not ask or always: accept=never'),
+      );
+      expect(questions).toEqual([]);
+      expect(readProjects(home)).toEqual(before);
+      expect(readdirSync(home)).not.toContain('journal');
+    });
+
+    it('Given a project that accepts every item, When an item is started, Then its prompt does not hold the setting', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT, ...ACCEPTING);
+
+      // Act
+      await sut('start', 'T-001');
+
+      // Assert
+      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('T-001'));
+    });
+
     it('Given a project with two cut modes set and no terminal, When an order changes one and adds one, Then the mode it does not name is kept, and all are journaled and printed', async () => {
       // Arrange
       const sut = invoke;
@@ -2113,6 +2303,7 @@ describe('craftory', () => {
       expect(print.mock.calls.flat().slice(SIX_LINES.length)).toEqual([
         ...CAP_ENTRIES,
         'on-blocked=ask',
+        'accept=ask',
         'cut-mode=compact',
         'cut-mode-T-001=compact',
         'cut-mode-T-002=compact',
@@ -2646,7 +2837,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status$/,
       );
     },
   );
diff --git a/test/estimate.test.ts b/test/estimate.test.ts
index 53f8fde..7c84737 100644
--- a/test/estimate.test.ts
+++ b/test/estimate.test.ts
@@ -443,6 +443,34 @@ describe('the estimate of an item', () => {
     },
   );
 
+  it('Given a project that accepts every item and estimates that are always approved, When start is asked twice, Then nothing is launched until an item is accepted, and that one alone is', async () => {
+    // Arrange
+    const sut = start;
+    const backlog = sized({ 'T-008': 'S', 'T-009': 'S' });
+    publish(join(scene.root, 'author'), 'BACKLOG.md', backlog);
+    const estimates = { S: 5, approval: 'always' } as const;
+    const project = {
+      ...scene.run.project,
+      estimates,
+      autoAccept: 'always',
+    } as const;
+    const before = scene.kinds().length;
+
+    // Act
+    await toEnd(sut({ ...scene.run, project }));
+    await toEnd(sut({ ...scene.run, project }));
+    const kinds = scene.kinds().slice(before);
+    accept('T-008');
+    await toEnd(sut({ ...scene.run, project }));
+
+    // Assert
+    expect(kinds).toEqual(['start', 'backlog', 'estimate', 'state', 'start']);
+    expect(scene.printed()).toContain(
+      toldToApprove('T-008', 'estimate 5 tokens (default of size S)'),
+    );
+    expect(launched()).toEqual(['T-008']);
+  });
+
   it.each([
     { given: 'one token under it', settings: { M: 9 }, items: ['T-002'] },
     { given: 'at it', settings: { M: 10 }, items: [] },
```

**2. GREEN** — the three source files. The three test files: 299 pass.

```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 766a9c3..79f2c39 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, or cut-mode-<item>=continue, compact or split; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/cli.ts b/src/cli.ts
index 042d02e..89f8800 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -13,6 +13,14 @@ import {
   refuseUnpublishable,
   widenedBy,
 } from './approvals.ts';
+import {
+  type AutoAccept,
+  autoAcceptEntryOf,
+  autoAcceptFrom,
+  autoAcceptOf,
+  isAutoAcceptEntry,
+  widenedAutoAccept,
+} from './auto-accept.ts';
 import { findFaults } from './backlog.ts';
 import {
   type Caps,
@@ -83,7 +91,7 @@ const USAGE = [
   '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
   '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
-  '                               on-blocked=ask|next|cut-mode=continue|compact|split|',
+  '                               on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
   '                               cut-mode-<item>=continue|compact|split]...',
   '       craftory start [<item>]',
   '       craftory accept <item>',
@@ -93,7 +101,7 @@ const USAGE = [
   '       craftory pause [--now]',
   '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
   '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
-  '                        on-blocked=ask|next|cut-mode=continue|compact|split|',
+  '                        on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
   '                        cut-mode-<item>=continue|compact|split]...',
   '       craftory backlog lint',
   '       craftory preflight',
@@ -123,12 +131,13 @@ const PROMPT_WORD = /^\w[\w-]*$/;
 
 type Settings = Pick<
   Project,
-  'policy' | 'caps' | 'estimates' | 'onBlocked' | 'cutModes'
+  'policy' | 'caps' | 'estimates' | 'onBlocked' | 'autoAccept' | 'cutModes'
 >;
 type SettledProject = Project & {
   readonly caps: Partial<Caps>;
   readonly estimates: EstimateSettings;
   readonly onBlocked: OnBlocked;
+  readonly autoAccept: AutoAccept;
   readonly cutModes: CutModes;
 };
 
@@ -136,6 +145,7 @@ const isApprovalEntry = (entry: string): boolean =>
   !isCapEntry(entry) &&
   !isEstimateEntry(entry) &&
   !isOnBlockedEntry(entry) &&
+  !isAutoAcceptEntry(entry) &&
   !isCutModeEntry(entry);
 
 const settingsFrom = (entries: readonly string[]): Settings => ({
@@ -143,6 +153,7 @@ const settingsFrom = (entries: readonly string[]): Settings => ({
   caps: capsFrom(entries.filter(isCapEntry)),
   estimates: estimatesFrom(entries.filter(isEstimateEntry)),
   ...onBlockedFrom(entries.filter(isOnBlockedEntry)),
+  ...autoAcceptFrom(entries.filter(isAutoAcceptEntry)),
   cutModes: cutModesFrom(entries.filter(isCutModeEntry)),
 });
 
@@ -224,6 +235,7 @@ const wideningOf = (before: Project, after: Settings): readonly string[] => {
     ...widenedCaps(before.caps, after.caps),
     ...widenedEstimates(before.estimates, after.estimates),
     ...widenedOnBlocked(before, after),
+    ...widenedAutoAccept(before, after),
   ];
   if (widened.length === 0) return [];
   return [`approve ${widened.join(LIST_SEPARATOR)} in ${before.name}`];
@@ -391,7 +403,8 @@ const orderPause = async (
 };
 
 const writePolicy = (home: string, project: SettledProject): void => {
-  const { path, policy, caps, estimates, onBlocked, cutModes } = project;
+  const { path, policy, caps, estimates, onBlocked, autoAccept, cutModes } =
+    project;
   registerProject(home, project);
   appendEvent(journalPath(home), {
     kind: 'policy',
@@ -400,6 +413,7 @@ const writePolicy = (home: string, project: SettledProject): void => {
     caps,
     estimates,
     onBlocked,
+    autoAccept,
     cutModes,
     origin: 'cli',
   });
@@ -411,6 +425,7 @@ const settledBy = (project: Project, given: Settings): SettledProject => ({
   caps: { ...project.caps, ...given.caps },
   estimates: { ...project.estimates, ...given.estimates },
   onBlocked: given.onBlocked ?? onBlockedOf(project),
+  autoAccept: given.autoAccept ?? autoAcceptOf(project),
   cutModes: { ...project.cutModes, ...given.cutModes },
 });
 
@@ -440,6 +455,7 @@ const runPolicy = async (
     ...capEntriesOf(caps),
     ...estimateEntriesOf(estimates),
     onBlockedEntryOf(project),
+    autoAcceptEntryOf(project),
     ...cutModeEntriesOf(project),
   ];
   for (const entry of shown) console.log(entry);
diff --git a/src/journal.ts b/src/journal.ts
index 3e8d96e..2499f29 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -1,5 +1,6 @@
 import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
 import type { AskKind } from './asks.ts';
+import type { AutoAccept } from './auto-accept.ts';
 import type { Caps } from './caps.ts';
 import type { CutModes } from './cut-mode.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
@@ -168,6 +169,7 @@ export type Transition =
       readonly caps: Partial<Caps>;
       readonly estimates: EstimateSettings;
       readonly onBlocked: OnBlocked;
+      readonly autoAccept: AutoAccept;
       readonly cutModes: CutModes;
       readonly origin: Origin;
     }
```

**3. REFACTOR** — none.

### Gate

Timeout 600,000 ms: it takes about three minutes. All three at 0, else no commit.

```
OUT=$(mktemp -d); npm run typecheck > "$OUT/types" 2>&1 & a=$!; npm run lint > "$OUT/lint" 2>&1 & b=$!; npm run test:unit > "$OUT/unit" 2>&1 & c=$!; wait $a; echo "types $?"; wait $b; echo "lint $?"; wait $c; echo "unit $?"; grep -E "^ FAIL|Tests |Test Files" "$OUT/unit"
```

### Commit

```
git add src/cli.ts src/journal.ts src/approvals.ts test/cli.test.ts test/approvals.test.ts test/estimate.test.ts
git commit -m "feat: let a project accept every item with policy and init"
```
