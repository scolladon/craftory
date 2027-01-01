# Plan — cap-may-be-infinite

> Source: design doc `docs/design/cap-may-be-infinite.md` · Rulings `R-392 to R-399`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Four parts, one after the other, in one working tree and one PR.

```
 Part 1  the value: `infinite` is read, widens, and stops no session        E1 E6        R1 R3 R4 R5 R6 R8
 Part 2  the spend line, and the refusal of a raise                         E2 E7 E8     R3 R7 R8 R9
 Part 3  the words `no cap`: at a launch and in status                      E9           R9
 Part 4  --no-cap on policy and init, accept, the usage                     E3 E4 E5 E6  R1 R2 R4 R5 R6 R9 R10
```

The order is on purpose. An entry is read as `infinite` only in the part where the budget knows it. The flag comes last: it only adds entries
that parts 1 to 3 already serve. Two files come back, each with its test file: src/caps.ts in Parts 1, 3 and 4, src/budget.ts in Parts 1 and 2. In one part, parts 1
and 2 would hold 9 files, over the ceiling of 6.

All four were built in this order in a throwaway copy, from the diffs below. Each red was seen there. The type check, the lint and
the whole suite passed after each part: 3,001, then 3,011, then 3,017, then 3,042 tests. Thirteen mutants were set by hand in the changed lines of src/caps.ts and
src/budget.ts: test/caps.test.ts and test/budget.test.ts killed them all. Stryker was not run.

Read down to the words below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- Each diff has a name, in the comment above it. Take it out with the command below, and do not retype it.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does. Before the last GREEN of a part, the type check may fail.
- Slow test files: test/cli.test.ts takes about 100 s, test/estimate.test.ts, test/status-view.test.ts, test/raise.test.ts and test/item-cap.test.ts take 20 to 50 s. Give each command that runs one of them, and each gate, a timeout of 10 minutes.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no type escape, no suppression comment, no swallowed error. A command returns nothing, a query answers.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- `src` stays flat, one file per concept.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Never touch src/processes.ts.
- Never run `npm test` nor the mutation tests in a part. The full gate (`npm run typecheck`, `npm run lint`, `npm run test:unit`) runs once, after the last part.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer. Do not edit BACKLOG.md, the PRD, the lessons or the other docs: they come later.

```sh
# the diff named 1A, into a file outside the working tree, then applied from the root
name=1A; out="$(mktemp -d)/$name.diff"
awk -v m="<!-- diff $name -->" '$0==m{f=1;next} f&&/^```$/{exit} f&&!/^```diff$/' docs/plan/cap-may-be-infinite.md > "$out"
git apply "$out"
```

Public surface: the package is private, with no barrel, API report or README. Every new export is **internal**: `Cap`, `limitOf` (Part 1),
`shownCap` (Part 3), `withNoCap`, `INFINITE` (Part 4). What the owner types is public: the value `infinite` and the flag `--no-cap`. Its surfaces are
the usage and the refusal of an unknown entry, both in Part 4.

Words: a cap that is **not set** is missing from the record, and `start` refuses the project. An **infinite** cap is set. Existing titles say "a project
with no cap" for the first one, so the new titles say "an infinite cap".

Two choices that the design leaves open:

- The refusal of R-395 reads `--no-cap sets every cap to infinite: give the order without item-cap=5`.
- `INFINITE` is exported in Part 4 only, with its first reader outside src/caps.ts.

Where each clause and each unit lands:

| What | Part | Test file: what its title starts with |
|---|---|---|
| E1 | 1 | test/item-cap.test.ts: "Given an item with an infinite cap, When its session spends more" |
| E2 | 2 | test/cleanup-cap.test.ts: "Given an infinite cap on the item", and the contrary, "Given an infinite cap on a system session" |
| E3 | 4 | test/cli.test.ts: "Given a path that is not registered and a terminal, When it is initialised with infinite caps", "Given a project with both caps, When the policy is given --no-cap" |
| E4 | 4 | test/cli.test.ts: "When it is initialised again with infinite caps", "When the policy is given $order, Then it throws, says why" |
| E5 | 4 | test/cli.test.ts: "Given a project with infinite caps and no terminal, When the policy is shown, narrowed" |
| E6 | 1, 4 | test/item-cap.test.ts: "Given a session launched with an infinite cap". test/cli.test.ts: "When a number is set" |
| E7 | 2 | test/raise.test.ts: the two that start with "Given a capped item and an infinite cap since" |
| E8 | 2 | test/no-cap.test.ts: its three tests do not change, and "Given a record whose item-cap is null" |
| E9 | 3 | test/estimate.test.ts: the row `cap (now infinite)`. test/status-view.test.ts: "Given a run of a project with infinite caps", "an estimate to approve on an item with an infinite cap" |
| `capsFrom`, `capEntriesOf`, `tokensFrom`, `widenedCaps`, `capsOf`, `limitOf`, and the property | 1 | test/caps.test.ts |
| `shownCap` · `withNoCap` | 3 · 4 | test/caps.test.ts |
| `itemBudget`, `excessOf`, the transcript that cannot be read | 1 | test/budget.test.ts |
| `spendLine`, `refuseNoRaise` | 2 | test/budget.test.ts |
| `--no-cap` with a cap entry · the first `init` · `accept` · `infinite` and `--no-cap` refused elsewhere | 4 | test/cli.test.ts |

## Part 1 — Read an infinite cap, and stop no session for it

### Context

- `src/caps.ts`: the types `Cap` and `Caps`; `capsFrom` (line 19), `widenedCaps` (37), `capsOf` (49). `tokensFrom` (14) and `capEntriesOf` (29) do not change.
- `src/budget.ts`: the two places that read a cap, in `budgetOf` (72) and `runBudget` (121).
- `src/journal.ts`: the `cap` of the `estimate` event (105). `caps` of the `policy` event follows `Caps`. The `cap` of `retry` and `discard` stays a number.
- `test/caps.test.ts`: the blocks `tokensFrom`, `capsFrom`, `capEntriesOf`, `widenedCaps`, `capsOf`.
- `test/budget.test.ts`: the block `the budget of an item` (100). Helpers there: `openJournal(lines)`, `launch(item, name)`, `cleanup(item, name)`, `retry(name, cap?)`, `lastRun()`, `PROJECT`.
- `test/item-cap.test.ts`: the block `an item at its cap`. Helpers there: `run`, `firstLaunch()`, `stops()`, `countOf(kind)`, `CAPS` (`{ item: 10, system: 1_000_000 }`), `REASON`.

```ts
// today                                                                  // after
export type Caps = { readonly item: number; readonly system: number };    export type Caps = { readonly item: Cap; readonly system: Cap };
export const capsFrom = (entries: readonly string[]): Partial<Caps>;      // the same
export const widenedCaps = (before?: Partial<Caps>, after?: Partial<Caps>): readonly string[];   // the same
export const capsOf = ({ name, caps }: Project): Caps;                    // the same
// new
const INFINITE = 'infinite';
export type Cap = number | typeof INFINITE;
const capFrom = (text: string): Cap;
const isCap = (cap: Cap | undefined): cap is Cap;
export const limitOf = (cap: Cap | undefined): number;                    // infinite: Infinity. A number: itself. Else 0
```

Shared helpers, read only. `seeded(seed)` of test/seeded.ts gives `(below: number) => number`. test/spend.ts: `recordSpend(home, fullId, tokens)` and
`recordTranscript(home, fullId, content)` each give the path of the transcript. test/scene.ts: `nextPolls(polls)`, `toEnd(started)`, which never throws and
gives the message of the error or `ended`, and `cutAt(cut)`. test/session.ts: `writeStatus(launchArgs, status)`.

- **The word alone is a trap.** On the code of today, `Math.max('infinite')` is `NaN`, and `spent >= NaN` is false. A test with `caps: { item: 'infinite' }`
  written by hand passes today with no code. So `uncapped()` of test/item-cap.test.ts reads the entry with `capsFrom`, and test/budget.test.ts pins `Infinity`.
- **`null` and an unknown word do not fit `Cap`.** The tests build them with `JSON.parse`, as the registry reads them.
- `widenedCaps` writes the two entries itself: under `exactOptionalPropertyTypes`, an `item` that may be `undefined` does not fit `Partial<Caps>`.
- src/registry.ts, src/start.ts, src/retry.ts and src/cli.ts do not change. Until Part 3, the line of a launch reads `cap infinite tokens`.

### TDD steps

**RED 1.** Run test/caps.test.ts, test/budget.test.ts and test/item-cap.test.ts: 13 fail, 89 pass.

| Test | Why it fails |
|---|---|
| `capsFrom`: three rows with `infinite`, and the property | `not a number of tokens: infinite`: each text goes to `tokensFrom` |
| `limitOf`: five | `sut is not a function`: there is none |
| `itemBudget` with infinite caps: two | the cap is `NaN`, not `Infinity` |
| E1, and a number set after an infinite cap (E6) | `capsFrom` throws in `uncapped()` |

**GUARD**, in the same diff. They pass before and after.

| Test | Why it passes |
|---|---|
| `tokensFrom` of `infinite`; a cap of `Infinity`, `INFINITE`, `infinite ` with a space, or nothing | the pattern takes digits only |
| `capEntriesOf` of two infinite caps | it prints what it holds |
| `excessOf` with infinite caps, for an item and for a cleanup | `spent >= NaN` is false. It then holds for `Infinity` |
| `excessOf` with infinite caps and a broken transcript | the reason of the read comes first |

<!-- diff 1A -->
```diff
diff --git a/test/budget.test.ts b/test/budget.test.ts
index a1f615e..e30eec2 100644
--- a/test/budget.test.ts
+++ b/test/budget.test.ts
@@ -24,6 +24,10 @@ const PROJECT: Project = {
   policy: {},
   caps: { item: 100, system: 5 },
 };
+const UNCAPPED: Project = {
+  ...PROJECT,
+  caps: { item: 'infinite', system: 'infinite' },
+};
 
 const session = (name: string): Transition => ({
   kind: 'session',
@@ -154,6 +158,28 @@ describe('the budget of an item', () => {
     },
   );
 
+  it.each([
+    { given: 'no raise', raises: [] },
+    { given: 'a raise', raises: [retry('first', 300)] },
+  ])(
+    'Given a project with infinite caps and $given, When the budget of the item is read, Then its spend is there and its cap is infinite',
+    ({ raises }) => {
+      // Arrange
+      const sut = itemBudget;
+      openJournal([...launch('T-001', 'first'), ...raises]);
+      recordSpend(home, 'first', 45_114_903);
+
+      // Act
+      const result = sut(home, UNCAPPED, 'T-001');
+
+      // Assert
+      expect(result).toEqual({
+        spent: 45_114_903,
+        cap: Number.POSITIVE_INFINITY,
+      });
+    },
+  );
+
   it.each([{ tokens: 5 }, { tokens: 50_000_000 }])(
     'Given an item estimated at $tokens tokens, When its budget is read, Then its cap is the one of the project',
     ({ tokens }) => {
@@ -221,6 +247,43 @@ describe('the budget of an item', () => {
     expect(result).toBeUndefined();
   });
 
+  it.each([
+    { given: 'an item', lines: launch('T-001', 'first') },
+    {
+      given: 'a cleanup',
+      lines: [...launch('T-001', 'other'), ...cleanup('T-001', 'first')],
+    },
+  ])(
+    'Given a project with infinite caps and $given that spent 45114903 tokens, When its excess is read, Then there is none',
+    ({ lines }) => {
+      // Arrange
+      const sut = excessOf;
+      openJournal(lines);
+      recordSpend(home, 'first', 45_114_903);
+
+      // Act
+      const result = sut(home, UNCAPPED, lastRun());
+
+      // Assert
+      expect(result).toBeUndefined();
+    },
+  );
+
+  it('Given a project with infinite caps and a broken transcript, When the excess is read, Then its reason is given', () => {
+    // Arrange
+    const sut = excessOf;
+    openJournal(launch('T-001', 'first'));
+    const transcript = recordTranscript(home, 'first', 'broken\n');
+
+    // Act
+    const result = sut(home, UNCAPPED, lastRun());
+
+    // Assert
+    expect(result).toEqual({
+      reason: `the spend of first cannot be read: a line of ${transcript} is not JSON`,
+    });
+  });
+
   it('Given a broken transcript whose path holds an escape character, When the excess is read, Then the reason holds none', () => {
     // Arrange
     const sut = excessOf;
diff --git a/test/caps.test.ts b/test/caps.test.ts
index 7ae34b1..98e0cc9 100644
--- a/test/caps.test.ts
+++ b/test/caps.test.ts
@@ -1,14 +1,17 @@
 import { describe, expect, it } from 'vitest';
 import {
+  type Cap,
   type Caps,
   capEntriesOf,
   capsFrom,
   capsOf,
   isCapEntry,
+  limitOf,
   tokensFrom,
   widenedCaps,
 } from '../src/caps.ts';
 import type { Project } from '../src/registry.ts';
+import { seeded } from './seeded.ts';
 
 const PROJECT: Project = {
   name: 'toy',
@@ -20,6 +23,9 @@ const PROJECT: Project = {
 };
 const SET_THEM =
   'craftory policy item-cap=<tokens> system-cap=<tokens> sets them';
+const SEED = 52;
+const RUNS = 200;
+const MOST_TOKENS = 1_000_000_000;
 
 describe('isCapEntry', () => {
   it.each([
@@ -62,7 +68,18 @@ describe('tokensFrom', () => {
     },
   );
 
-  it.each(['', '0', '-1', '20M', '1.5', '1e6', ' 1', '01', '1000000000000000'])(
+  it.each([
+    '',
+    '0',
+    '-1',
+    '20M',
+    '1.5',
+    '1e6',
+    ' 1',
+    '01',
+    '1000000000000000',
+    'infinite',
+  ])(
     'Given the text "%s", When it is read, Then it throws and names it',
     (text) => {
       // Arrange
@@ -84,6 +101,15 @@ describe('capsFrom', () => {
       entries: ['item-cap=1', 'system-cap=5', 'item-cap=2'],
       expected: { item: 2, system: 5 },
     },
+    { entries: ['item-cap=infinite'], expected: { item: 'infinite' } },
+    {
+      entries: ['system-cap=5', 'system-cap=infinite'],
+      expected: { system: 'infinite' },
+    },
+    {
+      entries: ['item-cap=infinite', 'item-cap=2'],
+      expected: { item: 2 },
+    },
   ])(
     'Given the entries $entries, When they are read, Then the last one of each cap holds',
     ({ entries, expected }) => {
@@ -97,6 +123,75 @@ describe('capsFrom', () => {
       expect(result).toEqual(expected);
     },
   );
+
+  it.each(['Infinity', 'INFINITE', 'infinite ', ''])(
+    'Given a cap of "%s", When it is read, Then it throws and names it',
+    (text) => {
+      // Arrange
+      const sut = capsFrom;
+
+      // Act / Assert
+      expect(() => sut([`item-cap=${text}`])).toThrow(
+        new Error(`not a number of tokens: ${text}`),
+      );
+    },
+  );
+
+  it('Given any caps, When their entries are read, also once they went through JSON, Then the same caps are given', () => {
+    // Arrange
+    const sut = capsFrom;
+    const below = seeded(SEED);
+    const cap = (): Cap =>
+      below(2) === 0 ? 'infinite' : below(MOST_TOKENS) + 1;
+    const given = Array.from({ length: RUNS }, (): Partial<Caps> => {
+      const both = { item: cap(), system: cap() };
+      const { item, system } = both;
+      return [{}, { item }, { system }, both][below(4)] ?? {};
+    });
+
+    // Act
+    const result = given.map((caps) => sut(capEntriesOf(caps)));
+    const stored = given.map((caps) =>
+      sut(capEntriesOf(JSON.parse(JSON.stringify(caps)))),
+    );
+
+    // Assert
+    expect(new Set(given.map(({ item }) => typeof item)).size).toBe(3);
+    expect(result).toEqual(given);
+    expect(stored).toEqual(given);
+  });
+});
+
+describe('limitOf', () => {
+  it.each([
+    { stored: '10', expected: 10 },
+    { stored: '"infinite"', expected: Number.POSITIVE_INFINITY },
+    { stored: 'null', expected: 0 },
+    { stored: '"none"', expected: 0 },
+  ])(
+    'Given the cap $stored of a record, When its limit is asked, Then it is $expected',
+    ({ stored, expected }) => {
+      // Arrange
+      const sut = limitOf;
+
+      // Act
+      const result = sut(JSON.parse(stored));
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+
+  it('Given a cap that is not set, When its limit is asked, Then it is 0', () => {
+    // Arrange
+    const sut = limitOf;
+
+    // Act
+    const result = sut(undefined);
+
+    // Assert
+    expect(result).toBe(0);
+  });
 });
 
 describe('capEntriesOf', () => {
@@ -105,6 +200,10 @@ describe('capEntriesOf', () => {
     { caps: {}, expected: [] },
     { caps: { system: 5 }, expected: ['system-cap=5'] },
     { caps: { system: 5, item: 2 }, expected: ['item-cap=2', 'system-cap=5'] },
+    {
+      caps: { system: 'infinite', item: 'infinite' },
+      expected: ['item-cap=infinite', 'system-cap=infinite'],
+    },
   ])(
     'Given the caps $caps, When their entries are asked, Then each one set is there, the item first',
     ({ caps, expected }) => {
diff --git a/test/item-cap.test.ts b/test/item-cap.test.ts
index a414acc..04dc8d8 100644
--- a/test/item-cap.test.ts
+++ b/test/item-cap.test.ts
@@ -6,6 +6,7 @@ import {
 } from 'node:fs';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { capsFrom } from '../src/caps.ts';
 import type * as Journal from '../src/journal.ts';
 import type { Transition } from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
@@ -89,6 +90,48 @@ describe('an item at its cap', () => {
     },
   );
 
+  // As typed: the word itself compares as no number, which stops nothing either.
+  const uncapped = (): Start => {
+    const caps = { ...CAPS, ...capsFrom(['item-cap=infinite']) };
+    return { ...run, project: { ...run.project, caps } };
+  };
+
+  it('Given an item with an infinite cap, When its session spends more than the cap held before, Then it is not stopped and the item is not capped', async () => {
+    // Arrange
+    const sut = start;
+    const end = toEnd(sut(uncapped()));
+    await nextPolls(0);
+    recordSpend(scene.home, FIRST_ID, 20);
+
+    // Act
+    await nextPolls(3);
+
+    // Assert
+    expect(stops()).toEqual([]);
+    writeStatus(firstLaunch(), 'BLOCKED build: tests are red\n');
+    expect(await end).toBe('T-001 is blocked: BLOCKED build: tests are red');
+    expect(countOf('capped')).toBe(0);
+  });
+
+  it('Given a session launched with an infinite cap, When a cap under its spend is set and start comes again, Then the same session is stopped and the item is capped', async () => {
+    // Arrange
+    const sut = start;
+    cutAt({ when: 'after', line: 4, kind: 'session' });
+    const killed = await toEnd(sut(uncapped()));
+    cutAt(undefined);
+    recordSpend(scene.home, FIRST_ID, 20);
+
+    // Act
+    const end = await toEnd(sut(run));
+
+    // Assert
+    expect(killed).toBe('killed after session');
+    expect(end).toBe('ended');
+    expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
+    expect(countOf('capped')).toBe(1);
+    expect(countOf('launch')).toBe(1);
+  });
+
   it('Given a session over its cap, When start waits for it, Then the item is capped and settled, start says why, and no other item is launched', async () => {
     // Arrange
     const sut = start;
```

**GREEN 1.** The same three files: all 102 pass.

<!-- diff 1B -->
```diff
diff --git a/src/budget.ts b/src/budget.ts
index d2405f2..8e690b9 100644
--- a/src/budget.ts
+++ b/src/budget.ts
@@ -1,4 +1,4 @@
-import { capsOf } from './caps.ts';
+import { capsOf, limitOf } from './caps.ts';
 import { pendingDiscard, type Refusal, refuse } from './cleanup.ts';
 import { type HandOff, linesOf, type Run } from './hand-off.ts';
 import type { JournalEvent, Transition } from './journal.ts';
@@ -78,7 +78,7 @@ const budgetOf = (
   const lines = linesOf(home, project.path);
   return {
     spent: Math.max(sumOf(rows), ...cappedTokensOf(lines, item)),
-    cap: Math.max(capsOf(project).item, ...raisesOf(lines, item)),
+    cap: Math.max(limitOf(capsOf(project).item), ...raisesOf(lines, item)),
   };
 };
 
@@ -126,7 +126,7 @@ const runBudget = (
 ): Budget =>
   cleans === undefined
     ? budgetOf(home, project, item, rows)
-    : { spent: sumOf(rows), cap: capsOf(project).system };
+    : { spent: sumOf(rows), cap: limitOf(capsOf(project).system) };
 
 export const spendLine = (
   home: string,
diff --git a/src/caps.ts b/src/caps.ts
index 59f24b6..3e50868 100644
--- a/src/caps.ts
+++ b/src/caps.ts
@@ -1,7 +1,11 @@
 import type { Project } from './registry.ts';
 
+// A word, not a number: JSON writes an infinite number as null.
+const INFINITE = 'infinite';
+
 // In tokens.
-export type Caps = { readonly item: number; readonly system: number };
+export type Cap = number | typeof INFINITE;
+export type Caps = { readonly item: Cap; readonly system: Cap };
 
 const ITEM_ENTRY = 'item-cap=';
 const SYSTEM_ENTRY = 'system-cap=';
@@ -16,15 +20,24 @@ export const tokensFrom = (text: string): number => {
   return Number(text);
 };
 
+const capFrom = (text: string): Cap =>
+  text === INFINITE ? text : tokensFrom(text);
+
 export const capsFrom = (entries: readonly string[]): Partial<Caps> =>
   Object.fromEntries(
     entries.map((entry) =>
       entry.startsWith(ITEM_ENTRY)
-        ? ['item', tokensFrom(entry.slice(ITEM_ENTRY.length))]
-        : ['system', tokensFrom(entry.slice(SYSTEM_ENTRY.length))],
+        ? ['item', capFrom(entry.slice(ITEM_ENTRY.length))]
+        : ['system', capFrom(entry.slice(SYSTEM_ENTRY.length))],
     ),
   );
 
+// For a comparison only. What is not a cap limits to nothing: it never reads as an infinite one.
+export const limitOf = (cap: Cap | undefined): number => {
+  if (cap === INFINITE) return Number.POSITIVE_INFINITY;
+  return typeof cap === 'number' ? cap : NOT_HELD;
+};
+
 // A project written before there were caps has none.
 export const capEntriesOf = ({
   item,
diff --git a/src/journal.ts b/src/journal.ts
index d39b898..554d76d 100644
--- a/src/journal.ts
+++ b/src/journal.ts
@@ -1,7 +1,7 @@
 import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
 import type { AskKind } from './asks.ts';
 import type { AutoAccept } from './auto-accept.ts';
-import type { Caps } from './caps.ts';
+import type { Cap, Caps } from './caps.ts';
 import type { CutModes } from './cut-mode.ts';
 import type { ItemCuts } from './cuts.ts';
 import type { EstimateSettings } from './estimate-settings.ts';
@@ -102,7 +102,7 @@ export type Transition =
       readonly item: string;
       // None when there is no estimate: that is not zero.
       readonly tokens?: number;
-      readonly cap: number;
+      readonly cap: Cap;
     }
   | {
       // The session waits for the owner. `since` is when the ask was raised: with the session, it names one ask.
```

**RED 2.** Run test/caps.test.ts: 3 fail, all in `widenedCaps`. From a number, from nothing and from an unknown word to `infinite`, the answer is `[]`: a
comparison with a word is false. **GUARD**, in the same diff: "still infinite" and "no longer infinite" pass, for the same reason.

<!-- diff 1C -->
```diff
diff --git a/test/caps.test.ts b/test/caps.test.ts
index 98e0cc9..b15cf47 100644
--- a/test/caps.test.ts
+++ b/test/caps.test.ts
@@ -221,6 +221,8 @@ describe('capEntriesOf', () => {
 
 describe('widenedCaps', () => {
   const HELD = { item: 10, system: 5 };
+  const NO_CAP: Caps = { item: 'infinite', system: 'infinite' };
+  const NO_CAP_ENTRIES = ['item-cap=infinite', 'system-cap=infinite'];
 
   it.each<{
     given: string;
@@ -261,6 +263,31 @@ describe('widenedCaps', () => {
       after: HELD,
       expected: ['item-cap=10', 'system-cap=5'],
     },
+    {
+      given: 'now infinite',
+      before: HELD,
+      after: NO_CAP,
+      expected: NO_CAP_ENTRIES,
+    },
+    {
+      given: 'infinite on a record of before',
+      before: undefined,
+      after: NO_CAP,
+      expected: NO_CAP_ENTRIES,
+    },
+    {
+      given: 'infinite in place of an unknown word',
+      before: JSON.parse('{"item":"none","system":null}'),
+      after: NO_CAP,
+      expected: NO_CAP_ENTRIES,
+    },
+    { given: 'still infinite', before: NO_CAP, after: NO_CAP, expected: [] },
+    {
+      given: 'no longer infinite',
+      before: NO_CAP,
+      after: HELD,
+      expected: [],
+    },
   ])(
     'Given caps that are $given, When what widens is asked, Then it is $expected',
     ({ before, after, expected }) => {
```

**GREEN 2.** Run test/caps.test.ts: all pass.

<!-- diff 1D -->
```diff
diff --git a/src/caps.ts b/src/caps.ts
index 3e50868..6602550 100644
--- a/src/caps.ts
+++ b/src/caps.ts
@@ -48,16 +48,14 @@ export const capEntriesOf = ({
 ];
 
 export const widenedCaps = (
-  {
-    item: heldItem = NOT_HELD,
-    system: heldSystem = NOT_HELD,
-  }: Partial<Caps> = {},
-  { item = NOT_HELD, system = NOT_HELD }: Partial<Caps> = {},
-): readonly string[] =>
-  capEntriesOf({
-    ...(item > heldItem ? { item } : {}),
-    ...(system > heldSystem ? { system } : {}),
-  });
+  held: Partial<Caps> = {},
+  { item, system }: Partial<Caps> = {},
+): readonly string[] => [
+  ...(limitOf(item) > limitOf(held.item) ? [`${ITEM_ENTRY}${item}`] : []),
+  ...(limitOf(system) > limitOf(held.system)
+    ? [`${SYSTEM_ENTRY}${system}`]
+    : []),
+];
 
 export const capsOf = ({ name, caps = {} }: Project): Caps => {
   const { item, system } = caps;
```

**RED 3.** Run test/caps.test.ts: 2 fail, both in `capsOf`. It throws nothing for `null` nor for an unknown word: only `undefined` counts as not set.
**GUARD**, in the same diff: the two rows where one cap is infinite pass, since a value that is there is given as it is.

<!-- diff 1E -->
```diff
diff --git a/test/caps.test.ts b/test/caps.test.ts
index b15cf47..dcb04cd 100644
--- a/test/caps.test.ts
+++ b/test/caps.test.ts
@@ -304,22 +304,36 @@ describe('widenedCaps', () => {
 });
 
 describe('capsOf', () => {
-  it('Given a project with both caps, When they are asked, Then they are given', () => {
-    // Arrange
-    const sut = capsOf;
-    const caps = { item: 10, system: 5 };
+  it.each<Caps>([
+    { item: 10, system: 5 },
+    { item: 'infinite', system: 5 },
+    { item: 10, system: 'infinite' },
+  ])(
+    'Given a project with the caps $item and $system, When they are asked, Then they are given',
+    (caps) => {
+      // Arrange
+      const sut = capsOf;
 
-    // Act
-    const result = sut({ ...PROJECT, caps });
+      // Act
+      const result = sut({ ...PROJECT, caps });
 
-    // Assert
-    expect(result).toEqual(caps);
-  });
+      // Assert
+      expect(result).toEqual(caps);
+    },
+  );
 
   it.each<{ record: Pick<Project, 'caps'>; missing: string }>([
     { record: {}, missing: 'no item-cap and no system-cap' },
     { record: { caps: { item: 10 } }, missing: 'no system-cap' },
     { record: { caps: { system: 5 } }, missing: 'no item-cap' },
+    {
+      record: JSON.parse('{"caps":{"item":null,"system":"infinite"}}'),
+      missing: 'no item-cap',
+    },
+    {
+      record: JSON.parse('{"caps":{"item":"INFINITE","system":"none"}}'),
+      missing: 'no item-cap and no system-cap',
+    },
   ])(
     'Given a project with $missing, When its caps are asked, Then it throws and names the order that sets them',
     ({ record, missing }) => {
```

**GREEN 3.** Run test/caps.test.ts: all pass.

<!-- diff 1F -->
```diff
diff --git a/src/caps.ts b/src/caps.ts
index 6602550..6bbf22c 100644
--- a/src/caps.ts
+++ b/src/caps.ts
@@ -32,10 +32,14 @@ export const capsFrom = (entries: readonly string[]): Partial<Caps> =>
     ),
   );
 
+// A record can hold a null or a word that craftory did not write: no cap is set there.
+const isCap = (cap: Cap | undefined): cap is Cap =>
+  cap === INFINITE || typeof cap === 'number';
+
 // For a comparison only. What is not a cap limits to nothing: it never reads as an infinite one.
 export const limitOf = (cap: Cap | undefined): number => {
   if (cap === INFINITE) return Number.POSITIVE_INFINITY;
-  return typeof cap === 'number' ? cap : NOT_HELD;
+  return isCap(cap) ? cap : NOT_HELD;
 };
 
 // A project written before there were caps has none.
@@ -59,10 +63,10 @@ export const widenedCaps = (
 
 export const capsOf = ({ name, caps = {} }: Project): Caps => {
   const { item, system } = caps;
-  if (item !== undefined && system !== undefined) return { item, system };
+  if (isCap(item) && isCap(system)) return { item, system };
   const missing = [
-    ...(item === undefined ? ['no item-cap'] : []),
-    ...(system === undefined ? ['no system-cap'] : []),
+    ...(isCap(item) ? [] : ['no item-cap']),
+    ...(isCap(system) ? [] : ['no system-cap']),
   ].join(' and ');
   throw new Error(
     `${name} has ${missing}: craftory policy ${ITEM_ENTRY}<tokens> ${SYSTEM_ENTRY}<tokens> sets them`,
```

**REFACTOR.** None.

### Gate

Timeout: 10 minutes.

```sh
npm run typecheck && npx biome check src/caps.ts src/budget.ts src/journal.ts test/caps.test.ts test/budget.test.ts test/item-cap.test.ts && npx vitest run test/caps.test.ts test/budget.test.ts test/item-cap.test.ts test/no-cap.test.ts test/cleanup-cap.test.ts test/raise.test.ts test/estimate.test.ts test/status-view.test.ts test/cli.test.ts
```

### Commit

`feat: read an infinite cap and stop no session for its spend`

## Part 2 — Show a spend with no cap, and refuse a raise over it

### Context

- `src/budget.ts`: `spendLine` (131 before Part 1) and `refuseNoRaise` (162 before Part 1). Their signatures stay. New, not exported: `const shownSpend = ({ spent, cap }: Budget): string`.
- `test/budget.test.ts`: `spendLine` is told in the block `the budget of an item`, where `NOT_WHOLE` is. The block `refuseNoRaise` is the last one. `UNCAPPED`, the project with two infinite caps, came in Part 1.
- `test/raise.test.ts`: helpers `capItem()`, `retry(given?, asked = run)`, `resumedIds()`, `doneItems()`, `confirm`, `FIRST_ID`, `CAPS`, `RAISED`. The second argument of `retry` is the `Start` whose project is asked.
- `test/cleanup-cap.test.ts`: `runWith(caps: typeof OVER)` takes a `Caps` from now on. Others: `OVER` (`system: 87_598`, the spend of the recorded transcript), `REASON`, `kindsFromCleanup()`.
- `test/no-cap.test.ts`: the block `a project with no cap`, whose `run` has a project with no `caps`.

`Budget.cap` is a number, and `Infinity` for an infinite cap (Part 1). It is compared and shown, never written.

| Symbol | For an infinite cap |
|---|---|
| `spendLine` | `45114903 tokens, no cap`, or `at least 0 tokens, no cap: a session has no transcript` |
| `refuseNoRaise` | throws `T-001 has no cap to raise: give the order without --cap` |
| `isReached`, `excessOf`, `spentRefusal`, `retryOrder` | no change: `spent >= Infinity` is false |

- **src/retry.ts does not change.** `refuseOverCap` there calls `refuseSpent` with no `--cap`, which refuses nothing, else `refuseNoRaise`, before any question and any line.
- **A cleanup of the stub `lost` never ends by itself.** The test of an infinite system cap ends its `start` with a pause line, then `cutRun`, as the test of a pause in the same file does.

### TDD steps

**RED 1.** Run test/budget.test.ts: 3 fail. The lines read `10 of Infinity tokens` and `at least 0 of Infinity tokens: a session has no transcript`.

<!-- diff 2A -->
```diff
diff --git a/test/budget.test.ts b/test/budget.test.ts
index e30eec2..e78b89a 100644
--- a/test/budget.test.ts
+++ b/test/budget.test.ts
@@ -349,6 +349,40 @@ describe('the budget of an item', () => {
       expect(result).toBe(expected);
     },
   );
+
+  it.each([
+    {
+      given: 'an item',
+      lines: launch('T-001', 'first'),
+      expected: '10 tokens, no cap',
+    },
+    {
+      given: 'a launch with no session line',
+      lines: launch('T-001', 'other').slice(0, 1),
+      expected: `at least 0 tokens, no cap${NOT_WHOLE}`,
+    },
+    {
+      given: 'a cleanup',
+      lines: [...launch('T-001', 'other'), ...cleanup('T-001', 'first')],
+      expected: '10 tokens, no cap',
+    },
+  ])(
+    'Given a project with infinite caps and $given, When its spend is told, Then the line is "$expected"',
+    ({ lines, expected }) => {
+      // Arrange
+      const sut = spendLine;
+      openJournal(lines);
+      recordSpend(home, 'first', 10);
+      const run = lastHandOff(home, TOY);
+      if (run === undefined) throw new Error('no run');
+
+      // Act
+      const result = sut(home, UNCAPPED, run);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
 });
 
 describe('refuseSpent', () => {
```

**GREEN 1.** Run test/budget.test.ts: all pass.

<!-- diff 2B -->
```diff
diff --git a/src/budget.ts b/src/budget.ts
index 8e690b9..3db324d 100644
--- a/src/budget.ts
+++ b/src/budget.ts
@@ -128,6 +128,11 @@ const runBudget = (
     ? budgetOf(home, project, item, rows)
     : { spent: sumOf(rows), cap: limitOf(capsOf(project).system) };
 
+const shownSpend = ({ spent, cap }: Budget): string =>
+  cap === Number.POSITIVE_INFINITY
+    ? `${spent} tokens, no cap`
+    : `${spent} of ${cap} tokens`;
+
 export const spendLine = (
   home: string,
   project: Project,
@@ -135,8 +140,7 @@ export const spendLine = (
 ): string => {
   const rows = readOrReason(run.name, () => runRows(home, run));
   if ('reason' in rows) return rows.reason;
-  const { spent, cap } = runBudget(home, project, run, rows);
-  const shown = `${spent} of ${cap} tokens`;
+  const shown = shownSpend(runBudget(home, project, run, rows));
   const isWhole =
     run.session !== undefined &&
     rows.every(({ tokens }) => tokens !== undefined);
```

**RED 2.** Run test/budget.test.ts, test/raise.test.ts, test/cleanup-cap.test.ts and test/no-cap.test.ts: 3 fail, one in test/budget.test.ts and the two modes of
the refused raise in test/raise.test.ts. The message is `… is not a raise: T-001 spent 20 of Infinity tokens`, which names no order that works.

**GUARD**, in the same diff. Part 1 made them true, and they hold what it did through `start` and `retry`:

| Test | Why it passes |
|---|---|
| test/raise.test.ts, a capped item that is retried under an infinite cap | the budget is not reached, so the same session is resumed |
| test/cleanup-cap.test.ts, an infinite cap on the item alone | the cleanup is compared with the system cap, 87,598 |
| test/cleanup-cap.test.ts, an infinite cap on a system session | 87,598 is under `Infinity` |
| test/no-cap.test.ts, an `item-cap` that is `null` | `capsOf` reads it as not set |

<!-- diff 2C -->
```diff
diff --git a/test/budget.test.ts b/test/budget.test.ts
index e78b89a..90a2745 100644
--- a/test/budget.test.ts
+++ b/test/budget.test.ts
@@ -426,6 +426,17 @@ describe('refuseNoRaise', () => {
     },
   );
 
+  it('Given an item with an infinite cap, When a cap is asked for, Then it is refused and the order without the option is named', () => {
+    // Arrange
+    const sut = refuseNoRaise;
+    const budget = { spent: 20, cap: Number.POSITIVE_INFINITY };
+
+    // Act / Assert
+    expect(() => sut(budget, 'T-001', 500)).toThrow(
+      new Error('T-001 has no cap to raise: give the order without --cap'),
+    );
+  });
+
   it('Given 120 of 100 tokens spent, When a cap of 121 is asked for, Then it is not refused', () => {
     // Arrange
     const sut = refuseNoRaise;
diff --git a/test/cleanup-cap.test.ts b/test/cleanup-cap.test.ts
index ae48921..14a3800 100644
--- a/test/cleanup-cap.test.ts
+++ b/test/cleanup-cap.test.ts
@@ -1,6 +1,7 @@
 import { appendFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { afterEach, describe, expect, it, vi } from 'vitest';
+import type { Caps } from '../src/caps.ts';
 import type * as Journal from '../src/journal.ts';
 import { cutRun } from '../src/pause.ts';
 import { type Start, start } from '../src/start.ts';
@@ -35,7 +36,7 @@ describe('a cleanup at its cap', () => {
     scene.close();
   });
 
-  const runWith = (caps: typeof OVER): Start => ({
+  const runWith = (caps: Caps): Start => ({
     ...scene.run,
     project: { ...scene.run.project, caps },
   });
@@ -92,6 +93,39 @@ describe('a cleanup at its cap', () => {
     expect(blockedReasons()).toEqual([]);
   });
 
+  it('Given an infinite cap on the item, When a cleanup is at the cap of a system session, Then it is stopped and told, and the next items are built', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('lost');
+
+    // Act
+    const end = await toEnd(sut(runWith({ ...OVER, item: 'infinite' })));
+
+    // Assert
+    expect(end).toBe('ended');
+    expect(scene.printed()).toContain(`${NAME} stops: ${REASON}`);
+    expect(scene.cleanups()).toHaveLength(1);
+    expect(scene.launchesOf('T-003')).toHaveLength(1);
+    expect(scene.kinds()).not.toContain('capped');
+  });
+
+  it('Given an infinite cap on a system session, When a cleanup spends more than the cap held before, Then it is not stopped', async () => {
+    // Arrange
+    const sut = start;
+    scene = openScene('lost');
+    const run = runWith({ ...OVER, system: 'infinite' });
+    const started = toEnd(sut(run));
+
+    // Act
+    await nextPolls(3);
+
+    // Assert
+    expect(kindsFromCleanup()).toEqual(['cleanup', 'session']);
+    scene.append({ kind: 'pause', path: scene.path, origin: 'cli' });
+    await cutRun(run.claude, scene.home, run.project);
+    await started;
+  });
+
   it('Given a cleanup after a discard, When it is at its cap, Then its item is blocked with the reason and no later start launches it again', async () => {
     // Arrange
     const sut = start;
diff --git a/test/no-cap.test.ts b/test/no-cap.test.ts
index b850f97..01f937a 100644
--- a/test/no-cap.test.ts
+++ b/test/no-cap.test.ts
@@ -38,6 +38,19 @@ describe('a project with no cap', () => {
     expect(() => calls(scene.root)).toThrow('ENOENT');
   });
 
+  it('Given a record whose item-cap is null, When start is asked, Then it is refused with no line in the journal', async () => {
+    // Arrange
+    const sut = start;
+    const caps = JSON.parse('{"item":null,"system":"infinite"}');
+    const journaled = scene.journal();
+
+    // Act / Assert
+    await expect(
+      sut({ ...run, project: { ...run.project, caps } }),
+    ).rejects.toThrow('toy has no item-cap: ');
+    expect(scene.journal()).toEqual(journaled);
+  });
+
   it('Given a run launched before the caps, When start is asked, Then it is refused until they are set, then the run goes on', async () => {
     // Arrange
     const sut = start;
diff --git a/test/raise.test.ts b/test/raise.test.ts
index 09e1698..c2066b2 100644
--- a/test/raise.test.ts
+++ b/test/raise.test.ts
@@ -311,6 +311,44 @@ describe('the raise of a cap', () => {
     expect(resumedIds()).toEqual([FIRST_ID]);
   });
 
+  const uncapped = (): Start => {
+    const caps = { ...CAPS, item: 'infinite' as const };
+    return { ...run, project: { ...run.project, caps } };
+  };
+
+  it('Given a capped item and an infinite cap since, When it is retried, Then nothing is asked, the same session is resumed and the item is done', async () => {
+    // Arrange
+    const sut = retry;
+    await capItem();
+
+    // Act
+    await sut({}, uncapped());
+    await toEnd(start(uncapped()));
+
+    // Assert
+    expect(confirm).not.toHaveBeenCalled();
+    expect(resumedIds()).toEqual([FIRST_ID]);
+    expect(scene.launchesOf('T-001')).toHaveLength(1);
+    expect(doneItems()).toContain('T-001');
+  });
+
+  it.each(['continue', 'fresh'] as const)(
+    'Given a capped item and an infinite cap since, When its cap is raised by a retry of mode %s, Then it is refused, nothing is asked and nothing is journaled',
+    async (mode) => {
+      // Arrange
+      const sut = retry;
+      await capItem();
+      const journaled = scene.journal();
+
+      // Act / Assert
+      await expect(sut({ cap: RAISED, mode }, uncapped())).rejects.toThrow(
+        new Error('T-001 has no cap to raise: give the order without --cap'),
+      );
+      expect(confirm).not.toHaveBeenCalled();
+      expect(scene.journal()).toEqual(journaled);
+    },
+  );
+
   it('Given an item that builds, When its cap is raised, Then it is refused and nothing is asked', async () => {
     // Arrange
     const sut = retry;
```

**GREEN 2.** The same four files: all 76 pass.

<!-- diff 2D -->
```diff
diff --git a/src/budget.ts b/src/budget.ts
index 3db324d..3341e22 100644
--- a/src/budget.ts
+++ b/src/budget.ts
@@ -168,6 +168,10 @@ export const refuseNoRaise = (
   item: string,
   cap: number,
 ): void => {
+  if (held === Number.POSITIVE_INFINITY)
+    throw new Error(
+      `${item} has no cap to raise: give the order without --cap`,
+    );
   if (cap > Math.max(held, spent)) return;
   throw new Error(
     `${cap} is not a raise: ${item} spent ${spent} of ${held} tokens`,
```

**REFACTOR.** None.

### Gate

Timeout: 10 minutes.

```sh
npm run typecheck && npx biome check src/budget.ts test/budget.test.ts test/raise.test.ts test/cleanup-cap.test.ts test/no-cap.test.ts && npx vitest run test/budget.test.ts test/raise.test.ts test/cleanup-cap.test.ts test/no-cap.test.ts test/item-cap.test.ts test/status-view.test.ts
```

### Commit

`feat: show a spend with no cap and refuse a raise over an infinite cap`

## Part 3 — Say no cap at a launch and in status

### Context

- `src/caps.ts`: new, `export const shownCap = (cap: Cap): string`, after `limitOf`. It gives `no cap` or `cap 10 tokens`.
- `src/estimate.ts`: `newOffer` (136), the `shown` of its answer. `isDue` there needs no change: `last.cap !== cap` also tells a number from the word.
- `src/status-view.ts`: `estimateState` (108), its last line.
- `test/caps.test.ts`: a new block, before `capEntriesOf`.
- `test/estimate.test.ts`: the table of "Given an estimate recorded and never launched, When the $changed changed" (371). It gains the column `shown`. Constants there: `CAP`, `CAPPED`.
- `test/status-view.test.ts`: the helpers `estimate(item, tokens?)` (122) and `toApprove(item, figure)` (816) each gain a last argument with a default, so no call of today changes. Others: `view(settings)`, `run(item, end)`, `capped(item)`, `stopped(reason, retry)`, `approval(item)`, `openRun()`, `FULL_ID`.

With a number, both texts stay the same to the letter.

### TDD steps

**RED.** Run test/caps.test.ts, test/estimate.test.ts and test/status-view.test.ts: 4 fail.

| Test | Why it fails |
|---|---|
| `shownCap`: two | `sut is not a function`: there is none |
| test/estimate.test.ts, the row `cap (now infinite)` | the line of the launch holds `; cap infinite tokens; ` |
| test/status-view.test.ts, an estimate to approve on an item with an infinite cap | it ends with `cap infinite tokens` |

**GUARD**, in the same diff, in test/status-view.test.ts. The spend of a run with infinite caps passes: `spendLine` shows it since Part 2. The capped item passes:
`retryOrder` names `craftory retry T-001` once the budget is not reached.

<!-- diff 3A -->
```diff
diff --git a/test/caps.test.ts b/test/caps.test.ts
index dcb04cd..c6cdf02 100644
--- a/test/caps.test.ts
+++ b/test/caps.test.ts
@@ -7,6 +7,7 @@ import {
   capsOf,
   isCapEntry,
   limitOf,
+  shownCap,
   tokensFrom,
   widenedCaps,
 } from '../src/caps.ts';
@@ -194,6 +195,25 @@ describe('limitOf', () => {
   });
 });
 
+describe('shownCap', () => {
+  it.each<{ cap: Cap; expected: string }>([
+    { cap: 10, expected: 'cap 10 tokens' },
+    { cap: 'infinite', expected: 'no cap' },
+  ])(
+    'Given the cap $cap, When it is shown, Then the words are "$expected"',
+    ({ cap, expected }) => {
+      // Arrange
+      const sut = shownCap;
+
+      // Act
+      const result = sut(cap);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+});
+
 describe('capEntriesOf', () => {
   it.each<{ caps: Partial<Caps> | undefined; expected: readonly string[] }>([
     { caps: undefined, expected: [] },
diff --git a/test/estimate.test.ts b/test/estimate.test.ts
index 13398ed..dd0cd4d 100644
--- a/test/estimate.test.ts
+++ b/test/estimate.test.ts
@@ -1,6 +1,7 @@
 import { rmSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import type { Cap } from '../src/caps.ts';
 import type { EstimateSettings } from '../src/estimate-settings.ts';
 import type * as Journal from '../src/journal.ts';
 import type { Transition } from '../src/journal.ts';
@@ -368,12 +369,37 @@ describe('the estimate of an item', () => {
     },
   );
 
-  it.each([
-    { changed: 'default', settings: { S: 6 }, cap: CAP, figures: [5, 6] },
-    { changed: 'cap', settings: { S: 5 }, cap: 21, figures: [5, 5] },
+  it.each<{
+    changed: string;
+    settings: EstimateSettings;
+    cap: Cap;
+    shown: string;
+    figures: readonly number[];
+  }>([
+    {
+      changed: 'default',
+      settings: { S: 6 },
+      cap: CAP,
+      shown: CAPPED,
+      figures: [5, 6],
+    },
+    {
+      changed: 'cap',
+      settings: { S: 5 },
+      cap: 21,
+      shown: 'cap 21 tokens',
+      figures: [5, 5],
+    },
+    {
+      changed: 'cap (now infinite)',
+      settings: { S: 5 },
+      cap: 'infinite',
+      shown: 'no cap',
+      figures: [5, 5],
+    },
   ])(
     'Given an estimate recorded and never launched, When the $changed changed and the item is started, Then a new line holds it and the cap is shown',
-    async ({ settings, cap, figures: expected }) => {
+    async ({ settings, cap, shown, figures: expected }) => {
       // Arrange
       const sut = start;
       cutAt({ when: 'after', line: 3, kind: 'estimate' });
@@ -394,7 +420,7 @@ describe('the estimate of an item', () => {
       expect(figures()).toEqual(expected);
       expect(estimates().at(-1)?.cap).toBe(cap);
       expect(scene.printed()).toContainEqual(
-        expect.stringContaining(`; cap ${cap} tokens; `),
+        expect.stringContaining(`; ${shown}; `),
       );
     },
   );
diff --git a/test/status-view.test.ts b/test/status-view.test.ts
index dab2511..07bc286 100644
--- a/test/status-view.test.ts
+++ b/test/status-view.test.ts
@@ -2,6 +2,7 @@ import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { afterEach, describe, expect, it, vi } from 'vitest';
 import type { AskKind } from '../src/asks.ts';
+import type { Cap, Caps } from '../src/caps.ts';
 import { fetchDefaultBranch } from '../src/default-branch.ts';
 import type { Transition } from '../src/journal.ts';
 import { printable } from '../src/printable.ts';
@@ -26,6 +27,7 @@ const MERGE_END = '  ends with: the pull request merged or closed';
 const ACCEPT_ALL = '  ends with: craftory accept or park <item>';
 const ALWAYS = { approval: 'always' } as const;
 const SMALL_CAPS = { item: 2, system: 2 };
+const NO_CAP: Caps = { item: 'infinite', system: 'infinite' };
 const THREE_OPEN = 'done 0, open 3, skipped 0, proposed 0';
 // T-003 depends on T-001. A `+` in front of an id ticks it.
 const backlogOf = (words: string): string =>
@@ -119,11 +121,15 @@ describe('statusView', () => {
     item,
     url: PULL_REQUEST,
   });
-  const estimate = (item: string, tokens?: number): Transition => ({
+  const estimate = (
+    item: string,
+    tokens?: number,
+    cap: Cap = 20,
+  ): Transition => ({
     kind: 'estimate',
     path: scene.path,
     item,
-    cap: 20,
+    cap,
     ...(tokens === undefined ? {} : { tokens }),
   });
   const halted = (item: string): Transition => ({
@@ -254,6 +260,12 @@ describe('statusView', () => {
       events: () => run('T-001', capped('T-001')),
       lines: stopped(`capped: ${SPENT}`, 'craftory retry T-001'),
     },
+    {
+      given: 'a capped item, and an infinite cap of the project since',
+      events: () => run('T-001', capped('T-001')),
+      settings: { caps: NO_CAP },
+      lines: stopped(`capped: ${SPENT}`, 'craftory retry T-001'),
+    },
     {
       given: 'a blocked item whose spend reached its cap',
       events: () => {
@@ -813,8 +825,11 @@ describe('statusView', () => {
     expect(result[0]).toBe('toy is halted: claude 9.9.9: no hook  ran');
   });
 
-  const toApprove = (item: string, figure: string): string =>
-    `${item} has an estimate to approve: ${figure}, cap 20 tokens`;
+  const toApprove = (
+    item: string,
+    figure: string,
+    cap = 'cap 20 tokens',
+  ): string => `${item} has an estimate to approve: ${figure}, ${cap}`;
   const approval = (item: string): string =>
     `  ends with: craftory accept ${item} then craftory start ${item}, or craftory skip or park ${item}`;
 
@@ -971,6 +986,12 @@ describe('statusView', () => {
       settings: ALWAYS,
       lines: [toApprove('T-002', '5 tokens'), approval('T-002')],
     },
+    {
+      given: 'an estimate to approve on an item with an infinite cap',
+      events: () => [estimate('T-002', 5, 'infinite')],
+      settings: ALWAYS,
+      lines: [toApprove('T-002', '5 tokens', 'no cap'), approval('T-002')],
+    },
     {
       given: 'an item with no figure to approve',
       events: () => [estimate('T-002')],
@@ -1294,6 +1315,19 @@ describe('statusView', () => {
       ]);
     });
 
+    it('Given a run of a project with infinite caps, When the view is read, Then its spend is shown and the view says that it has no cap', () => {
+      // Arrange
+      const sut = view;
+      openRun();
+      recordSpend(scene.home, FULL_ID, 45_114_903);
+
+      // Act
+      const result = sut({ caps: NO_CAP });
+
+      // Assert
+      expect(result).toContain('  spend: 45114903 tokens, no cap');
+    });
+
     it('Given a cleanup, When the view is read, Then it counts against the system cap and shows no phase', () => {
       // Arrange
       const sut = view;
```

**GREEN.** The same three files: all 220 pass.

<!-- diff 3B -->
```diff
diff --git a/src/caps.ts b/src/caps.ts
index 6bbf22c..f285d82 100644
--- a/src/caps.ts
+++ b/src/caps.ts
@@ -42,6 +42,9 @@ export const limitOf = (cap: Cap | undefined): number => {
   return isCap(cap) ? cap : NOT_HELD;
 };
 
+export const shownCap = (cap: Cap): string =>
+  cap === INFINITE ? 'no cap' : `cap ${cap} tokens`;
+
 // A project written before there were caps has none.
 export const capEntriesOf = ({
   item,
diff --git a/src/estimate.ts b/src/estimate.ts
index d8cbe5e..5714e70 100644
--- a/src/estimate.ts
+++ b/src/estimate.ts
@@ -1,5 +1,5 @@
 import { type Item, isSize, type Size } from './backlog.ts';
-import { capsOf } from './caps.ts';
+import { capsOf, shownCap } from './caps.ts';
 import { needsApproval } from './estimate-settings.ts';
 import { linesOf } from './hand-off.ts';
 import { journalPath } from './home.ts';
@@ -147,7 +147,7 @@ const newOffer = (
   const given = tokens === undefined ? {} : { tokens };
   return {
     line: { kind: 'estimate', path: project.path, item, ...given, cap },
-    shown: `${shownFigure(figure)}; cap ${cap} tokens; ${pastError(finished)}`,
+    shown: `${shownFigure(figure)}; ${shownCap(cap)}; ${pastError(finished)}`,
     needsApproval: needsApproval(project.estimates, tokens),
   };
 };
diff --git a/src/status-view.ts b/src/status-view.ts
index 6438774..d009608 100644
--- a/src/status-view.ts
+++ b/src/status-view.ts
@@ -8,6 +8,7 @@ import {
   spendLine,
   spentRefusal,
 } from './budget.ts';
+import { shownCap } from './caps.ts';
 import { itemOfDiscard, openRefusal, type Refusal } from './cleanup.ts';
 import { lastCheck } from './cli-check.ts';
 import {
@@ -114,7 +115,7 @@ const estimateState = (
   const { tokens, cap } = pending;
   if (!needsApproval(project.estimates, tokens)) return undefined;
   const figure = tokens === undefined ? 'no estimate' : `${tokens} tokens`;
-  return approvalState(item, `${figure}, cap ${cap} tokens`);
+  return approvalState(item, `${figure}, ${shownCap(cap)}`);
 };
 
 const readyItem = ({ home, scope }: Read): string | undefined => {
```

**REFACTOR.** None.

### Gate

Timeout: 10 minutes.

```sh
npm run typecheck && npx biome check src/caps.ts src/estimate.ts src/status-view.ts test/caps.test.ts test/estimate.test.ts test/status-view.test.ts && npx vitest run test/caps.test.ts test/estimate.test.ts test/status-view.test.ts
```

### Commit

`feat: say that an item has no cap at its launch and in status`

## Part 4 — Take --no-cap on policy and on init

### Context

- `src/caps.ts`: new, `export const withNoCap = (entries: readonly string[]): readonly string[]`, before `widenedCaps`. `INFINITE` is exported from now on.
- `src/cli.ts`: `USAGE` (103), `PROJECT_OPTIONS` (127), `projectFrom` (190), `positionalsOf` (215), `acceptanceOf` (388), `craftory` (510). New, not exported: `NO_CAP_OPTION` and `const policyEntriesFrom = (args: readonly string[]): readonly string[]`.
- `src/approvals.ts`: `approvalFrom` (31), the text of its refusal.
- `test/caps.test.ts`: a new block, before `capsOf`.
- `test/cli.test.ts`: the blocks `init` (175), `accept, park and skip` (717), `retry` (1003), `policy`, and the tests after it. The text of the usage is pinned by one pattern, in "Then it throws its usage".
- `test/approvals.test.ts`: the text of the refusal is pinned at line 60.

Helpers of test/cli.test.ts, all inside its first `describe`:

| Name | What it does |
|---|---|
| `invocation(...args)` | an `Invocation` with no terminal |
| `invoke(...args)` | runs it |
| `confirmed(...args)` | runs it at a terminal that answers `y` |
| `answered(answer, ...args)` | runs it at a terminal that gives this answer, or with no terminal for `undefined` |
| `terminal(...answers)` | gives `{ input, output, questions }` |
| `NOT_YES` | no terminal, a no, an empty answer |
| `REQUIRED`, `INIT` | the flags of the two approvals that `init` needs; `init` with them and two numeric caps |
| `AS_BEFORE` | answers every other question that `init` asks at a terminal |
| `recordOf(name)`, `journalFile()`, `SIX_LINES` | in the block `policy` only |

- **The flag becomes entries before anything reads them.** So `wideningOf`, `changesOf`, `settledBy` and `writePolicy` do not change, and the question, the record and the journal line follow.
- **`'no-cap'` must leave `values` in `projectFrom`.** The rest of that object goes into the record. The test compares the whole record.
- `parseArgs` takes the flag before or after the entries. Where it is not declared, as in `start` and `retry`, it throws `Unknown option '--no-cap'`.
- With a number, the question of `accept` keeps its words: `and a cap of 30`.

### TDD steps

**RED 1.** Run test/caps.test.ts: the 4 tests of `withNoCap` fail, there is no such function.

<!-- diff 4A -->
```diff
diff --git a/test/caps.test.ts b/test/caps.test.ts
index c6cdf02..13d8d12 100644
--- a/test/caps.test.ts
+++ b/test/caps.test.ts
@@ -10,6 +10,7 @@ import {
   shownCap,
   tokensFrom,
   widenedCaps,
+  withNoCap,
 } from '../src/caps.ts';
 import type { Project } from '../src/registry.ts';
 import { seeded } from './seeded.ts';
@@ -323,6 +324,38 @@ describe('widenedCaps', () => {
   );
 });
 
+describe('withNoCap', () => {
+  it('Given the entry of an approval, When no cap is asked, Then the entry is kept and both caps are infinite', () => {
+    // Arrange
+    const sut = withNoCap;
+
+    // Act
+    const result = sut(['push=never']);
+
+    // Assert
+    expect(result).toEqual([
+      'push=never',
+      'item-cap=infinite',
+      'system-cap=infinite',
+    ]);
+  });
+
+  it.each(['item-cap=5', 'system-cap=5', 'item-cap=infinite'])(
+    'Given the entry %s after another one, When no cap is asked, Then it throws and names it',
+    (entry) => {
+      // Arrange
+      const sut = withNoCap;
+
+      // Act / Assert
+      expect(() => sut(['push=never', entry])).toThrow(
+        new Error(
+          `--no-cap sets every cap to infinite: give the order without ${entry}`,
+        ),
+      );
+    },
+  );
+});
+
 describe('capsOf', () => {
   it.each<Caps>([
     { item: 10, system: 5 },
```

**GREEN 1.** Run test/caps.test.ts: all pass.

<!-- diff 4B -->
```diff
diff --git a/src/caps.ts b/src/caps.ts
index f285d82..95e8240 100644
--- a/src/caps.ts
+++ b/src/caps.ts
@@ -7,6 +7,8 @@ const INFINITE = 'infinite';
 export type Cap = number | typeof INFINITE;
 export type Caps = { readonly item: Cap; readonly system: Cap };
 
+const NO_CAP: Caps = { item: INFINITE, system: INFINITE };
+
 const ITEM_ENTRY = 'item-cap=';
 const SYSTEM_ENTRY = 'system-cap=';
 const TOKENS = /^[1-9]\d{0,14}$/;
@@ -54,6 +56,16 @@ export const capEntriesOf = ({
   ...(system === undefined ? [] : [`${SYSTEM_ENTRY}${system}`]),
 ];
 
+// As if each cap had been typed: what reads the entries sees no flag.
+export const withNoCap = (entries: readonly string[]): readonly string[] => {
+  const limit = entries.find(isCapEntry);
+  if (limit !== undefined)
+    throw new Error(
+      `--no-cap sets every cap to infinite: give the order without ${limit}`,
+    );
+  return [...entries, ...capEntriesOf(NO_CAP)];
+};
+
 export const widenedCaps = (
   held: Partial<Caps> = {},
   { item, system }: Partial<Caps> = {},
```

**RED 2.** Run test/cli.test.ts: 13 fail, each on `Unknown option '--no-cap'`: no command declares it.

| Test | How many |
|---|---|
| A first `init` with the flag: nothing is asked, and the whole record | 1 |
| An `init` with the flag on a registered path, without a yes | 3 |
| `policy --no-cap` without a yes | 3 |
| `policy --no-cap push=never` with a yes: one question, the record, the journal, the printed entries | 1 |
| Infinite caps that are shown, kept and given again; a number set after them | 2 |
| The flag with a cap entry, twice for `policy` and once for `init`: refused, no question | 3 |

**GUARD**, in the same diff:

| Test | Why it passes |
|---|---|
| A first `init` with the two entries; `policy item-cap=infinite` without a yes | Part 1 reads the entries and sees them widen |
| `retry --cap=infinite` | `tokensFrom` takes digits only |
| `start --no-cap` and `retry --no-cap` | neither declares the option |

<!-- diff 4C -->
```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 4b02f46..5289969 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -58,6 +58,8 @@ const CAPS = { item: 20_000_000, system: 1_000_000 };
 const CAP_ENTRIES = ['item-cap=20000000', 'system-cap=1000000'];
 const CAP_FLAGS = CAP_ENTRIES.flatMap((entry) => ['--policy', entry]);
 const INIT = ['init', ...REQUIRED, ...CAP_FLAGS];
+const NO_CAP = { item: 'infinite', system: 'infinite' };
+const NO_CAP_ENTRIES = ['item-cap=infinite', 'system-cap=infinite'];
 // With REQUIRED, no question is left but the one of a wider approval.
 const UNCHANGED = [
   '--policy',
@@ -199,6 +201,60 @@ describe('craftory', () => {
       );
     });
 
+    it.each([
+      { given: 'the flag', flags: ['--no-cap'] },
+      {
+        given: 'the two entries',
+        flags: NO_CAP_ENTRIES.flatMap((entry) => ['--policy', entry]),
+      },
+    ])(
+      'Given a path that is not registered and a terminal, When it is initialised with infinite caps by $given, Then nothing is asked about it and the record holds both as infinite, and nothing more',
+      async ({ flags }) => {
+        // Arrange
+        const sut = craftory;
+        const { input, output, questions } = terminal();
+        const order = invocation('init', ...REQUIRED, ...AS_BEFORE, ...flags);
+
+        // Act
+        await sut({ ...order, input, output });
+
+        // Assert
+        expect(questions).toEqual([]);
+        expect(readProjects(home)).toEqual([
+          {
+            name: 'toy',
+            path: checkout,
+            backlog: 'BACKLOG.md',
+            engine: 'craft',
+            channel: 'remote-control',
+            policy: APPROVALS,
+            caps: NO_CAP,
+            estimates: {},
+            cutModes: {},
+          },
+        ]);
+      },
+    );
+
+    it.each(NOT_YES)(
+      'Given a registered path and $given, When it is initialised again with infinite caps, Then it throws and the record is as before',
+      async ({ answer }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT);
+        const before = readProjects(home);
+        const order = ['init', ...REQUIRED, ...AS_BEFORE, '--no-cap'];
+
+        // Act / Assert
+        await expect(sut(answer, ...order)).rejects.toThrow(
+          new Error(
+            'nothing changed: approve item-cap=infinite and system-cap=infinite in toy needs your yes at a terminal',
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+      },
+    );
+
     it('Given every flag, When a project is initialised, Then the record holds them and its path is absolute', async () => {
       // Arrange
       const sut = invoke;
@@ -1400,7 +1456,7 @@ describe('craftory', () => {
       },
     );
 
-    it.each(['20M', '0', '-1'])(
+    it.each(['20M', '0', '-1', 'infinite'])(
       'Given the cap %s, When a retry is ordered, Then it throws and names it',
       async (cap) => {
         // Arrange
@@ -1931,6 +1987,96 @@ describe('craftory', () => {
       ]);
     });
 
+    it.each(
+      NOT_YES.flatMap((refusal) => [
+        {
+          ...refusal,
+          order: 'item-cap=infinite',
+          change: 'item-cap=infinite',
+        },
+        {
+          ...refusal,
+          order: '--no-cap',
+          change: 'item-cap=infinite and system-cap=infinite',
+        },
+      ]),
+    )(
+      'Given a project with both caps and $given, When the policy is given $order, Then it throws, says why and nothing changes',
+      async ({ answer, order, change }) => {
+        // Arrange
+        const sut = answered;
+        await invoke(...INIT);
+        const before = readProjects(home);
+
+        // Act / Assert
+        await expect(sut(answer, 'policy', order)).rejects.toThrow(
+          new Error(
+            `nothing changed: approve ${change} in toy needs your yes at a terminal`,
+          ),
+        );
+        expect(readProjects(home)).toEqual(before);
+        expect(readdirSync(home)).not.toContain('journal');
+      },
+    );
+
+    it('Given a project with both caps, When the policy is given --no-cap and a narrower approval, Then one yes is asked, and both infinite caps are registered, journaled and printed', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const { input, output, questions } = terminal('y');
+      const order = invocation('policy', '--no-cap', 'push=never');
+      print.mockClear();
+
+      // Act
+      await sut({ ...order, input, output });
+
+      // Assert
+      const policy = { ...APPROVALS, push: 'never' };
+      expect(questions).toEqual([
+        'approve item-cap=infinite and system-cap=infinite in toy? [y/N] ',
+      ]);
+      expect(recordOf('toy')).toMatchObject({ policy, caps: NO_CAP });
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', approvals: policy, caps: NO_CAP },
+      ]);
+      expect(print.mock.calls.flat().slice(SIX_LINES.length, -7)).toEqual(
+        NO_CAP_ENTRIES,
+      );
+    });
+
+    it('Given a project with infinite caps and no terminal, When the policy is shown, narrowed, and given --no-cap again, Then nothing is asked and both caps stay infinite', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut('init', ...REQUIRED, '--no-cap');
+      print.mockClear();
+
+      // Act
+      await sut('policy');
+      const shown = print.mock.calls.flat();
+      await sut('policy', 'push=never');
+      await sut('policy', '--no-cap');
+
+      // Assert
+      expect(shown).toEqual(expect.arrayContaining(NO_CAP_ENTRIES));
+      expect(recordOf('toy')?.caps).toEqual(NO_CAP);
+      expect(readJournal(journalFile())).toMatchObject([
+        { kind: 'policy', caps: NO_CAP },
+        { kind: 'policy', caps: NO_CAP },
+      ]);
+    });
+
+    it('Given a project with infinite caps and no terminal, When a number is set, Then it is the cap and the other one stays infinite', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut('init', ...REQUIRED, '--no-cap');
+
+      // Act
+      await sut('policy', 'item-cap=5000000');
+
+      // Assert
+      expect(recordOf('toy')?.caps).toEqual({ ...NO_CAP, item: 5_000_000 });
+    });
+
     it('Given a project with no cap, When policy is given nothing, Then no cap is printed', async () => {
       // Arrange
       const sut = invoke;
@@ -3021,6 +3167,46 @@ describe('craftory', () => {
     },
   );
 
+  it.each([
+    { entry: 'item-cap=5', args: ['policy', '--no-cap', 'item-cap=5'] },
+    { entry: 'system-cap=5', args: ['policy', 'system-cap=5', '--no-cap'] },
+    { entry: 'item-cap=20000000', args: [...INIT, '--no-cap'] },
+  ])(
+    'Given a registered path and a terminal, When craftory runs on $args, Then it throws, names $entry, asks nothing and nothing changes',
+    async ({ entry, args }) => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      const before = readProjects(home);
+      const { input, output, questions } = terminal('y');
+
+      // Act / Assert
+      await expect(
+        sut({ ...invocation(...args), input, output }),
+      ).rejects.toThrow(
+        new Error(
+          `--no-cap sets every cap to infinite: give the order without ${entry}`,
+        ),
+      );
+      expect(questions).toEqual([]);
+      expect(readProjects(home)).toEqual(before);
+      expect(readdirSync(home)).not.toContain('journal');
+    },
+  );
+
+  it.each([['start'], ['retry', 'T-001']])(
+    'Given the command %s with --no-cap, When craftory runs, Then the option is refused',
+    async (...args) => {
+      // Arrange
+      const sut = invoke;
+
+      // Act / Assert
+      await expect(sut(...args, '--no-cap')).rejects.toThrow(
+        "Unknown option '--no-cap'",
+      );
+    },
+  );
+
   it.each([
     [[]],
     [['begin', 'T-001']],
```

**GREEN 2.** Run test/cli.test.ts: all 237 pass.

<!-- diff 4D -->
```diff
diff --git a/src/cli.ts b/src/cli.ts
index 84a9378..c6873b8 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -35,6 +35,7 @@ import {
   isCapEntry,
   tokensFrom,
   widenedCaps,
+  withNoCap,
 } from './caps.ts';
 import { checkCli, lastCheck, untestedWarning } from './cli-check.ts';
 import {
@@ -124,6 +125,7 @@ const USAGE = [
   '       craftory status',
   '       craftory cuts',
 ].join(LINE_END);
+const NO_CAP_OPTION = { 'no-cap': { type: 'boolean' } } as const;
 const PROJECT_OPTIONS = {
   name: { type: 'string' },
   path: { type: 'string', default: '.' },
@@ -133,6 +135,7 @@ const PROJECT_OPTIONS = {
   config: { type: 'string' },
   channel: { type: 'string', default: 'remote-control' },
   policy: { type: 'string', multiple: true },
+  ...NO_CAP_OPTION,
 } as const;
 const RETRY_OPTIONS = {
   fresh: { type: 'boolean' },
@@ -189,7 +192,7 @@ const settingsFrom = (entries: readonly string[]): Settings => ({
 
 const projectFrom = (args: readonly string[], directory: string): Project => {
   const { values } = parseArgs({ args: [...args], options: PROJECT_OPTIONS });
-  const { name, path, policy = [], ...settled } = values;
+  const { name, path, policy = [], 'no-cap': noCap, ...settled } = values;
   const { config } = settled;
   if (config !== undefined && !CONFIG_NAME.test(config))
     throw new Error(`not a config name: ${config}`);
@@ -198,7 +201,7 @@ const projectFrom = (args: readonly string[], directory: string): Project => {
     name: name ?? basename(checkout),
     path: checkout,
     ...settled,
-    ...settingsFrom(policy),
+    ...settingsFrom(noCap ? withNoCap(policy) : policy),
   };
 };
 
@@ -215,6 +218,15 @@ const projectAt = (home: string, directory: string): Project => {
 const positionalsOf = (args: readonly string[]): readonly string[] =>
   parseArgs({ args: [...args], allowPositionals: true }).positionals;
 
+const policyEntriesFrom = (args: readonly string[]): readonly string[] => {
+  const { values, positionals } = parseArgs({
+    args: [...args],
+    allowPositionals: true,
+    options: NO_CAP_OPTION,
+  });
+  return values['no-cap'] ? withNoCap(positionals) : positionals;
+};
+
 const itemFrom = (args: readonly string[]): string => {
   const [item = '', ...others] = positionalsOf(args);
   if (!ITEM_WORD.test(item) || others.length > 0) throw new Error(USAGE);
@@ -512,7 +524,8 @@ export const craftory = async (invocation: Invocation): Promise<void> => {
   const home = homeOf(invocation);
   const [command, ...args] = words;
   if (command === 'init') return runInit(invocation, args);
-  if (command === 'policy') return runPolicy(invocation, positionalsOf(args));
+  if (command === 'policy')
+    return runPolicy(invocation, policyEntriesFrom(args));
   if (command === 'start') return runStart(invocation, args);
   if (command === 'accept') return acceptItem(invocation, itemFrom(args));
   if (command === 'park' || command === 'skip')
```

**RED 3.** Run test/cli.test.ts: 1 fails. The question of `accept` ends with `and a cap of infinite`.

<!-- diff 4E -->
```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index 5289969..c077b78 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -14,6 +14,7 @@ import { tmpdir } from 'node:os';
 import { join } from 'node:path';
 import { PassThrough } from 'node:stream';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import type { Cap } from '../src/caps.ts';
 import { craftory, type Invocation } from '../src/cli.ts';
 import { launchCraft } from '../src/craft.ts';
 import {
@@ -808,13 +809,17 @@ describe('craftory', () => {
       expect(questions).toEqual(['accept T-001 in toy? [y/N] ']);
     });
 
-    const estimateLine = (tokens: number | undefined, path = checkout): void =>
+    const estimateLine = (
+      tokens: number | undefined,
+      path = checkout,
+      cap: Cap = 30,
+    ): void =>
       appendEvent(join(home, 'journal'), {
         kind: 'estimate',
         path,
         item: 'T-001',
         ...(tokens === undefined ? {} : { tokens }),
-        cap: 30,
+        cap,
       });
 
     it.each([
@@ -883,6 +888,22 @@ describe('craftory', () => {
       },
     );
 
+    it('Given an estimate of an item with an infinite cap to approve, When the item is accepted, Then the question says that it has no cap', async () => {
+      // Arrange
+      const sut = craftory;
+      await invoke(...INIT);
+      estimateLine(7, checkout, 'infinite');
+      const { input, output, questions } = terminal('y');
+
+      // Act
+      await sut({ ...invocation('accept', 'T-001'), input, output });
+
+      // Assert
+      expect(questions).toEqual([
+        'accept T-001 in toy with an estimate of 7 tokens and no cap? [y/N] ',
+      ]);
+    });
+
     it('Given an estimate to approve and a park of its item, When the item is accepted, Then the question still names the estimate', async () => {
       // Arrange
       const sut = craftory;
```

**GREEN 3.** Run test/cli.test.ts: all 238 pass.

<!-- diff 4F -->
```diff
diff --git a/src/caps.ts b/src/caps.ts
index 95e8240..603492a 100644
--- a/src/caps.ts
+++ b/src/caps.ts
@@ -1,7 +1,7 @@
 import type { Project } from './registry.ts';
 
 // A word, not a number: JSON writes an infinite number as null.
-const INFINITE = 'infinite';
+export const INFINITE = 'infinite';
 
 // In tokens.
 export type Cap = number | typeof INFINITE;
diff --git a/src/cli.ts b/src/cli.ts
index c6873b8..4829e00 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -32,7 +32,9 @@ import {
   type Caps,
   capEntriesOf,
   capsFrom,
+  INFINITE,
   isCapEntry,
+  shownCap,
   tokensFrom,
   widenedCaps,
   withNoCap,
@@ -411,7 +413,8 @@ const acceptanceOf = (
   const { tokens, cap } = pending;
   const figure =
     tokens === undefined ? 'no estimate' : `an estimate of ${tokens} tokens`;
-  return `${change} with ${figure} and a cap of ${cap}`;
+  const limit = cap === INFINITE ? shownCap(cap) : `a cap of ${cap}`;
+  return `${change} with ${figure} and ${limit}`;
 };
 
 const acceptItem = async (
```

**RED 4.** Run test/cli.test.ts and test/approvals.test.ts: 35 fail, the 25 of the usage and the 10 of an unknown entry. The texts of today name neither `infinite` nor `--no-cap`.

<!-- diff 4G -->
```diff
diff --git a/test/approvals.test.ts b/test/approvals.test.ts
index 3f80a60..9e85535 100644
--- a/test/approvals.test.ts
+++ b/test/approvals.test.ts
@@ -57,7 +57,7 @@ describe('approvalsFrom', () => {
       // Assert
       expect(result).toThrow(
         new Error(
-          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate`,
+          `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or infinite, system-cap=<tokens> or infinite, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate`,
         ),
       );
     },
diff --git a/test/cli.test.ts b/test/cli.test.ts
index c077b78..54efa8c 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -3262,7 +3262,7 @@ describe('craftory', () => {
 
       // Act / Assert
       await expect(sut(...args)).rejects.toThrow(
-        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {31}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[<action>=<verdict>\|item-cap=<tokens>\|system-cap=<tokens>\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {24}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status\n {7}craftory cuts$/,
+        /^usage: craftory init [^\n]+\n {21}\[--engine <engine>\] \[--config <name>\] \[--channel <channel>\] \[--no-cap\]\n {21}\[--policy <action>=<verdict>\|item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite\|\n {31}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {31}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {31}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {31}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory start \[<item>\]\n {7}craftory accept <item>\n {7}craftory park <item>\n {7}craftory skip <item>\n {7}craftory retry \[--fresh\] \[--cap <tokens>\] <item> \[<message>\]\n {7}craftory pause \[--now\]\n {7}craftory policy \[--no-cap\] \[<action>=<verdict>\|item-cap=<tokens>\|infinite\|system-cap=<tokens>\|infinite\|\n {24}estimate-<size>=<tokens>\|estimate-approval=always\|never\|<tokens>\|\n {24}on-blocked=ask\|next\|accept=ask\|always\|cut-mode=continue\|compact\|split\|\n {24}cut-mode-<item>=continue\|compact\|split\|stall-delay=<minutes>\|\n {24}auto-compact-window=<tokens>\]\.\.\.\n {7}craftory backlog lint\n {7}craftory preflight\n {7}craftory status\n {7}craftory cuts$/,
       );
     },
   );
```

**GREEN 4.** The same two files: all 270 pass.

<!-- diff 4H -->
```diff
diff --git a/src/approvals.ts b/src/approvals.ts
index 6672ff4..06bb39e 100644
--- a/src/approvals.ts
+++ b/src/approvals.ts
@@ -32,7 +32,7 @@ const approvalFrom = (entry: string): readonly [string, string] => {
   const [, action, verdict] = ENTRY.exec(entry) ?? [];
   if (action === undefined || verdict === undefined)
     throw new Error(
-      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens>, system-cap=<tokens>, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate`,
+      `not an approval: ${entry}; give push, propose, integrate, external-send or backlog-write, =always or =never, item-cap=<tokens> or infinite, system-cap=<tokens> or infinite, estimate-<size>=<tokens>, estimate-approval=always, never or <tokens>, on-blocked=ask or next, accept=ask or always, cut-mode=continue, compact or split, cut-mode-<item>=continue, compact or split, stall-delay=<minutes>, or auto-compact-window=<tokens>; teardown follows integrate`,
     );
   return [action, verdict];
 };
diff --git a/src/cli.ts b/src/cli.ts
index 4829e00..904152d 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -105,8 +105,8 @@ const WORD_SEPARATOR = ' ';
 const LINE_END = '\n';
 const USAGE = [
   'usage: craftory init [--name <name>] [--path <dir>] [--backlog <file>] [--prd <file>]',
-  '                     [--engine <engine>] [--config <name>] [--channel <channel>]',
-  '                     [--policy <action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
+  '                     [--engine <engine>] [--config <name>] [--channel <channel>] [--no-cap]',
+  '                     [--policy <action>=<verdict>|item-cap=<tokens>|infinite|system-cap=<tokens>|infinite|',
   '                               estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
   '                               on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
   '                               cut-mode-<item>=continue|compact|split|stall-delay=<minutes>|',
@@ -117,7 +117,7 @@ const USAGE = [
   '       craftory skip <item>',
   '       craftory retry [--fresh] [--cap <tokens>] <item> [<message>]',
   '       craftory pause [--now]',
-  '       craftory policy [<action>=<verdict>|item-cap=<tokens>|system-cap=<tokens>|',
+  '       craftory policy [--no-cap] [<action>=<verdict>|item-cap=<tokens>|infinite|system-cap=<tokens>|infinite|',
   '                        estimate-<size>=<tokens>|estimate-approval=always|never|<tokens>|',
   '                        on-blocked=ask|next|accept=ask|always|cut-mode=continue|compact|split|',
   '                        cut-mode-<item>=continue|compact|split|stall-delay=<minutes>|',
```

**REFACTOR.** None.

### Gate

Timeout: 10 minutes.

```sh
npm run typecheck && npx biome check src/caps.ts src/cli.ts src/approvals.ts test/caps.test.ts test/cli.test.ts test/approvals.test.ts && npx vitest run test/caps.test.ts test/cli.test.ts test/approvals.test.ts
```

### Commit

`feat: set both caps to infinite with --no-cap on policy and init`
