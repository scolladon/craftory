# Plan — id-may-hold-a-dot

> Source: design doc `docs/design/id-may-hold-a-dot.md` · Rulings `R-345 to R-348`
> The plan is the implementation script AND the knowledge handoff. Part agents start
> with zero context: whatever a part block omits is paid later as agent rediscovery.
> `plan-lint.sh` enforces the schema below — the plan phase cannot close without it.

Two parts, one after the other, in one working tree and one PR.

```
 Part 1  the backlog and the election read 31.12           R1, R3, R4, R6 (reader), R7, R8
 Part 2  the orders and the cut-mode entry take 31.12      R2, R5, R6 (orders, entry), R7
```

The reader and the election land together. With the reader alone, an election of `31.12` can build the item `31`.
Part 2 uses `ITEM_ID`, which Part 1 exports. Merged, the two parts would touch 10 files, over the ceiling of 6.

Both were built in this order in a throwaway copy, from the diffs below. Each red was seen there. The gate passed after
each part, and the whole suite passed at the end: 2,694 tests. The mutation tests were not run.

Read down to the end of the public surface below, then your own part only: `grep -n '^## Part'` on this file gives its lines.

Rules, for each part:

- Red test first. Apply the RED diff, run the test files it names, compare with the stated failures. Then apply the GREEN diff.
- To use a `diff` block, write it to a file **outside the working tree**, then `git apply` it from the root. The lines of a block are exact: do not retype them. `sed -n` on the lines of the block in this file gives them.
- When a diff does not apply, stop and report it. Do not adapt it by guess.
- Vitest does not check types: the gate does.
- Functions of 20 lines at most, nesting at most 2, no boolean parameter, named constants, immutable values, no `any`, no suppression comment, no swallowed error.
- A comment only says why. Titles are Given/When/Then, the body is `// Arrange`, `// Act`, `// Assert`, the subject is `sut`.
- Tests run on the stubs, in a temp home. Never start a live session, and never touch the real home or a sibling checkout.
- Never run the full `npm test` nor the mutation tests in a part: they come later.
- No backlog, ruling, requirement or phase number in code, comments, titles or the commit. An id such as T-001, F-052 or 31.12 as test data is fine.
- A `git diff` or a `git show` needs `--no-ext-diff` right after its verb.
- Stage the files of the part by name. The commit is one line: no body, no trailer.
- Do not tick an item of BACKLOG.md. Do not edit the PRD, nor the earlier designs that quote the old patterns.

Public surface: the package is private, with no barrel, API report or README. The one new export, `ITEM_ID`, is
**internal**. No command, usage text or message changes: `USAGE` in src/cli.ts stays as it is.

What is an id, for the reader, the orders and the entry alike:

| Text | An id |
|---|---|
| `31.12`, `1.2.3`, `v1.2-b`, `31.-1` | yes |
| `.31`, `31.`, `31..12`, `-31.12`, `31.12 x` | no |

## Part 1 — Read and elect an id that holds a dot

### Context

- `src/backlog.ts`, line 19: `ITEM`, private, used by `idOf` (line 35). `ITEM_ID` is new and exported, just above it. It has no anchor and no `g` flag: it is read through `.source` only. `readItems`, `findFaults` and the split of `deps` do not change.
- `src/scheduler.ts`, line 18: `WORD`, private, used by `idsNamed` (lines 20 to 27). It keeps its own pattern: it also takes a word that starts with a dash. Built from `ITEM_ID`, `--config` would give the word `config`, and an item of that name would be elected.
- `test/backlog.test.ts`:
  - `textOf` (line 8) joins lines.
  - `describe('readItems')`, line 10: the two new tests go after the `it.each` of the ticked titles (line 25). The table of `deps` (its last row is line 73) takes one row.
  - `describe('findFaults')`, line 130: its first test holds one big text. The new lines go at its end, so the line numbers of the present faults do not move.
  - The last test of the file lints the working `BACKLOG.md`.
- `test/scheduler.test.ts`:
  - `accept` (line 29) makes an accept line, `SCOPE` (line 46) is the scope of the present elections.
  - `ELECTIONS` (line 58) is read by two `it.each`: `nextItem` (line 149) and `recordElection` (line 210). Each row now carries its `scope`, and a second table `DOTTED_ELECTIONS` joins it in both.
  - The backlog of the second table is `31`, `12`, `31.12`, `F-052`, all open, in that order. The first ready item is `31`, so an ignored election does not look like an elected `31.12`.
- `BACKLOG.md`, line 34: the rule of an id takes one sentence.
- Read only: `seeded(seed)` of test/seeded.ts gives a function `(below) => number`, with the same draws at each run.

What kills the mutants of the patterns: an id with no dot, with one and with two; a second part of two characters; the
refused ids; the present cases `F 9` and `T-0033`. The property test splits its text on the dot, with no pattern of its own.

### TDD steps

**1. RED** — the reader. Run test/backlog.test.ts: 4 fail.

| Test | Why it fails |
|---|---|
| `Given an item whose id is 31.12`, and the same for `1.2.3` | `ITEM` takes no dot, so `readItems` gives `[]` |
| `Given any text of the characters of an id and dots` | A text such as `a.1` is not read as an id |
| `Given faulty lines among sound ones` | The two lines that hold `31.12` as an id or a dependency give two faults more: 27, not 25 |

GUARD, in the same diff:

| Test | Why it passes already |
|---|---|
| The dependencies `31.11, 31.12` | They are split on the comma only |
| The faults of `.31`, `31.` and `31..12`, in the big test | No dot is taken today. They stop a pattern that takes any dot |

```diff
diff --git a/test/backlog.test.ts b/test/backlog.test.ts
index 32ceb3c..1b5b145 100644
--- a/test/backlog.test.ts
+++ b/test/backlog.test.ts
@@ -2,8 +2,13 @@ import { readFileSync } from 'node:fs';
 import { join } from 'node:path';
 import { describe, expect, it } from 'vitest';
 import { findFaults, readItems } from '../src/backlog.ts';
+import { seeded } from './seeded.ts';
 
 const OWN_BACKLOG = join(import.meta.dirname, '..', 'BACKLOG.md');
+const SEED = 20_261_230;
+const RUNS = 2000;
+const ID_CHARACTERS = ['a', '1', '_', '-', '.'];
+const LONGEST_ID = 6;
 
 const textOf = (...lines: readonly string[]): string => lines.join('\n');
 
@@ -36,6 +41,45 @@ describe('readItems', () => {
     },
   );
 
+  it.each(['31.12', '1.2.3'])(
+    'Given an item whose id is %s, When the backlog is read, Then its id and title are whole',
+    (id) => {
+      // Arrange
+      const sut = readItems;
+
+      // Act
+      const items = sut(textOf(`- [ ] **${id}** Dotted`));
+
+      // Assert
+      expect(items).toMatchObject([{ id, title: 'Dotted' }]);
+    },
+  );
+
+  it('Given any text of the characters of an id and dots, When the backlog is read, Then it is an id if no dash is first and each dot is between two other characters', () => {
+    // Arrange
+    const sut = readItems;
+    const below = seeded(SEED);
+    const texts = Array.from({ length: RUNS }, () =>
+      Array.from(
+        { length: below(LONGEST_ID + 1) },
+        () => ID_CHARACTERS[below(ID_CHARACTERS.length)],
+      ).join(''),
+    );
+    const expected = texts.map(
+      (text) =>
+        !text.startsWith('-') && text.split('.').every((part) => part !== ''),
+    );
+
+    // Act
+    const result = texts.map((text) =>
+      sut(`- [ ] **${text}** Title`).some(({ id }) => id === text),
+    );
+
+    // Assert
+    expect(new Set(expected).size).toBe(2);
+    expect(result).toEqual(expected);
+  });
+
   it('Given an item with every field and one with none, When the backlog is read, Then each has its own', () => {
     // Arrange
     const sut = readItems;
@@ -71,6 +115,7 @@ describe('readItems', () => {
   it.each([
     ['none', []],
     ['F-2, F-3', ['F-2', 'F-3']],
+    ['31.11, 31.12', ['31.11', '31.12']],
   ])(
     'Given the dependencies %s, When the backlog is read, Then they are %j',
     (value, deps) => {
@@ -168,6 +213,13 @@ describe('findFaults', () => {
       '- [ ]**F-14** Glued id',
       '- size: XL',
       '  - deps: none, F-99',
+      '- [ ] **31.12** Dot in the id',
+      '  - deps: 31',
+      '- [ ] **F-22** Depends on a dotted id',
+      '  - deps: 31.12',
+      '- [ ] **.31** Dot first',
+      '- [ ] **31.** Dot last',
+      '- [ ] **31..12** Two dots in a row',
     );
 
     // Act
@@ -199,6 +251,13 @@ describe('findFaults', () => {
       { line: 34, reason: 'not an item line: - [ ]**F-14** Glued id' },
       { line: 36, reason: 'unknown dependency: none' },
       { line: 36, reason: 'unknown dependency: F-99' },
+      { line: 38, reason: 'unknown dependency: 31' },
+      { line: 41, reason: 'not an item line: - [ ] **.31** Dot first' },
+      { line: 42, reason: 'not an item line: - [ ] **31.** Dot last' },
+      {
+        line: 43,
+        reason: 'not an item line: - [ ] **31..12** Two dots in a row',
+      },
     ]);
   });
 
```

**2. GREEN** — the pattern of an id, and its rule in BACKLOG.md. Run test/backlog.test.ts: all pass.

```diff
diff --git a/BACKLOG.md b/BACKLOG.md
index 54a0a01..5730a16 100644
--- a/BACKLOG.md
+++ b/BACKLOG.md
@@ -31,7 +31,7 @@
 ## How to read this file
 
 - An item is one line: `- [ ] **<id>** <title>`. craft ticks that line and nothing else.
-- Every list line that opens with a checkbox is read as an item, M6 to M12 included. An id holds letters, digits, `_` and `-`, does not start with `-`, and is used once.
+- Every list line that opens with a checkbox is read as an item, M6 to M12 included. An id holds letters, digits, `_` and `-`, does not start with `-`, and is used once. It may hold dots, each between two of these characters, as in `31.12`.
 - Under it, one indented line each: `covers` (PRD requirement ids and hand-off rows), `size` (`S`, `M` or `L`), `deps` (`none`, or the ids of items of this file, separated by commas), `engine` (`craft` or `plain`), then the brief: what is delivered, the evidence that shows it done, and what is left to a later item.
 - `craftory backlog lint` reads the id, the checkbox, the title, `size`, `deps`, `engine` and `Evidence`, which is the done-check. Each field may be left out. Every other line is prose.
 - `F-nnn` is an item: one run, one PR. `PBn` is a probe of PRD §12: plain work, its record lands by PR. `Mn` is a parked milestone.
diff --git a/src/backlog.ts b/src/backlog.ts
index 71c8572..c659ade 100644
--- a/src/backlog.ts
+++ b/src/backlog.ts
@@ -16,7 +16,9 @@ export type Fault = { readonly line: number; readonly reason: string };
 const LINE_END = '\n';
 const TICKED = '- [x]';
 const CHECKBOX = /^\s*- \[.?\]/;
-const ITEM = /^- \[[ x]\] \*\*(\w[\w-]*)\*\* .+$/;
+// A dot stands inside an id, never at its end: there it ends a sentence.
+export const ITEM_ID = /\w[\w-]*(?:\.[\w-]+)*/;
+const ITEM = new RegExp(`^- \\[[ x]\\] \\*\\*(${ITEM_ID.source})\\*\\* .+$`);
 
 const fieldNamed = (name: string): RegExp =>
   new RegExp(`^\\s+- ${name}:\\s*(.*)`);
```

**3. RED** — the election. Run test/scheduler.test.ts: 7 fail.

| Prompt, after `/craft:run` | Tests that fail | Why |
|---|---|---|
| `31.12`, `31.12.` | both | `WORD` cuts at the dot: `31` and `12` are named, so the election is ignored and `31` is next |
| `docs/F-052.md` | both | `F-052` is a word of its own, so it is elected |
| `31.12 31` | `recordElection` | The ids named are `31, 12`, not `31, 31.12` |

GUARD, in the same diff:

| Prompt, after `/craft:run` | Why it passes already |
|---|---|
| `31` | One word with no dot |
| `Do F-052.` | The full stop is in no word. It stops a pattern that takes a dot at the end |
| `31.12 31`, by `nextItem` | Several ids are named before and after: `31` is the first ready item |

```diff
diff --git a/test/scheduler.test.ts b/test/scheduler.test.ts
index 0bcb234..adeba40 100644
--- a/test/scheduler.test.ts
+++ b/test/scheduler.test.ts
@@ -100,7 +100,35 @@ const ELECTIONS = [
     verdict: { ignored: 'no backlog id is named' },
     next: 'T-002',
   })),
-];
+].map((election) => ({ ...election, scope: SCOPE }));
+
+const DOTTED_IDS = ['31', '12', '31.12', 'F-052'];
+const DOTTED: Scope = {
+  events: DOTTED_IDS.map(accept),
+  path: TOY,
+  items: readItems(DOTTED_IDS.map((id) => `- [ ] **${id}** Item`).join('\n')),
+  autoAccept: 'ask',
+};
+const DOTTED_ELECTIONS = [
+  { prompt: '/craft:run 31.12', verdict: { item: '31.12' }, next: '31.12' },
+  { prompt: '/craft:run 31.12.', verdict: { item: '31.12' }, next: '31.12' },
+  { prompt: '/craft:run 31', verdict: { item: '31' }, next: '31' },
+  {
+    prompt: '/craft:run Do F-052.',
+    verdict: { item: 'F-052' },
+    next: 'F-052',
+  },
+  {
+    prompt: '/craft:run docs/F-052.md',
+    verdict: { ignored: 'no backlog id is named' },
+    next: '31',
+  },
+  {
+    prompt: '/craft:run 31.12 31',
+    verdict: { ignored: 'several ids are named: 31, 31.12' },
+    next: '31',
+  },
+].map((election) => ({ ...election, scope: DOTTED }));
 
 describe('nextItem', () => {
   it.each([
@@ -146,14 +174,14 @@ describe('nextItem after an election', () => {
     rmSync(root, { recursive: true, force: true });
   });
 
-  it.each(ELECTIONS)(
+  it.each([...ELECTIONS, ...DOTTED_ELECTIONS])(
     'Given the prompt $prompt, When the next item is asked, Then it is $next',
-    ({ prompt, next }) => {
+    ({ prompt, next, scope }) => {
       // Arrange
       const sut = nextItem;
 
       // Act
-      const result = sut(SCOPE, prompt);
+      const result = sut(scope, prompt);
 
       // Assert
       expect(result).toBe(next);
@@ -207,14 +235,14 @@ describe('recordElection', () => {
     rmSync(home, { recursive: true, force: true });
   });
 
-  it.each(ELECTIONS)(
+  it.each([...ELECTIONS, ...DOTTED_ELECTIONS])(
     'Given the prompt $prompt, When the election is recorded, Then the journal holds it whole with its verdict',
-    ({ prompt, verdict }) => {
+    ({ prompt, verdict, scope }) => {
       // Arrange
       const sut = recordElection;
 
       // Act
-      sut(home, SCOPE, { stateDir: STATE_DIR, rationale: RATIONALE, prompt });
+      sut(home, scope, { stateDir: STATE_DIR, rationale: RATIONALE, prompt });
 
       // Assert
       expect(readJournal(join(home, 'journal'))).toEqual([
```

**4. GREEN** — the word of an election. Run test/scheduler.test.ts: all pass.

```diff
diff --git a/src/scheduler.ts b/src/scheduler.ts
index d10bfef..ed7e9c9 100644
--- a/src/scheduler.ts
+++ b/src/scheduler.ts
@@ -15,7 +15,7 @@ export type Scope = {
 type Verdict = { readonly item: string } | { readonly ignored: string };
 
 const LINE_END = '\n';
-const WORD = /[\w-]+/g;
+const WORD = /[\w-]+(?:\.[\w-]+)*/g;
 
 const idsNamed = (
   prompt: string,
```

**5. REFACTOR** — none.

### Gate

```
npx tsc --noEmit
npx biome check src/backlog.ts src/scheduler.ts test/backlog.test.ts test/scheduler.test.ts
npx vitest run test/backlog.test.ts test/scheduler.test.ts
```

Biome does not read `.md` files: the last test of test/backlog.test.ts checks BACKLOG.md.

### Commit

`feat: read and elect a backlog id that holds a dot`

## Part 2 — Take an id that holds a dot in the orders and the cut mode

### Context

- `src/cli.ts`: `PROMPT_WORD` (line 130, private) has two uses, and becomes two constants under the same comment.
  - `ITEM_WORD`, built from `ITEM_ID.source`, for `itemFrom` (line 188). `start`, `accept`, `park` and `skip` call it.
  - `CONFIG_NAME`, the pattern of today, for `projectFrom` (line 159). craft refuses a config name that holds a dot, so the two do not share a pattern.
  - `ITEM_ID` joins the import of `findFaults` (line 24).
- `src/cut-mode.ts`, line 13: `ENTRY`, private, used by `cutModeFrom`. The file now imports src/backlog.ts, which imports nothing: no cycle.
- `test/cli.test.ts`:
  - `describe('init')`: the table of the refused flags (line 238) takes one row, after the one of `toy --policy integrate=always`.
  - `describe('start')`, line 627: one new test after its first one.
  - `describe('accept, park and skip')`, line 701: its first test becomes an `it.each` on the item.
  - The table of the usage (line 2811) takes four rows.
  - `invoke` runs an order with no terminal, `confirmed` with a `y` at one. `calls(root)` gives the calls of the stub of claude. All are in the file already, with `promptOf(item)` of test/scene.ts, which gives the launched prompt.
- `test/cut-mode.test.ts`: `describe('cutModesFrom')`, line 47, takes one row in its table of the entries read and three in its table of the refused ones. `describe('cutModeOf')`, line 145, takes a table of two rows before its property test.
- `docs/lessons/003-one-word-in-a-launched-prompt.md`: it names `PROMPT_WORD` twice, and lines of src/cli.ts.
- Read only: `ITEM_ID` of src/backlog.ts, `/\w[\w-]*(?:\.[\w-]+)*/`, with no anchor and no flag.

`retry` needs no change: it has no pattern, and looks for a run of the item.

### TDD steps

**1. RED** — the two test files. Run test/cut-mode.test.ts and test/cli.test.ts: 5 fail. The second one starts real
processes: run them in one call, with a timeout of 600,000 ms.

| Test | Why it fails |
|---|---|
| `When 31.12 is accepted, parked then skipped` | `PROMPT_WORD` takes no dot: `accept` throws the usage |
| `Given an item whose id holds a dot, When it is started` | The same, by `start` |
| `Given the entries [ 'cut-mode-31.12=split' ]` | `ENTRY` takes no dot: `not a cut mode: cut-mode-31.12=split` |
| `When the mode of 31.12 is read`, and the same for `31` | The same throw, from `cutModesFrom` in the Arrange |

GUARD, in the same diff:

| Test | Why it passes already |
|---|---|
| `accept` of `.31`, `31.`, `31..12` and `31.12 --policy integrate=always` | No dot is taken today. They stop a pattern that takes any dot, or that has lost an anchor |
| `cut-mode-.31=split`, `cut-mode-31.=split`, `cut-mode-31..12=split` | The same |
| `--config toy.v2` | The pattern of the config name does not change. It stops a pattern shared with the item |
| `When T-001 is accepted, parked then skipped` | The present test, now a row |

```diff
diff --git a/test/cli.test.ts b/test/cli.test.ts
index af54521..a75cc32 100644
--- a/test/cli.test.ts
+++ b/test/cli.test.ts
@@ -252,6 +252,10 @@ describe('craftory', () => {
         flags: [...REQUIRED, '--config', 'toy --policy integrate=always'],
         message: 'not a config name: toy --policy integrate=always',
       },
+      {
+        flags: [...REQUIRED, '--config', 'toy.v2'],
+        message: 'not a config name: toy.v2',
+      },
       {
         flags: ['--policy', 'propose=always'],
         message: 'not registered: craftory needs push approved',
@@ -640,6 +644,18 @@ describe('craftory', () => {
       expect(launch?.args.at(-1)).toBe(promptOf('T-001'));
     });
 
+    it('Given an item whose id holds a dot, When it is started, Then craft is launched on it', async () => {
+      // Arrange
+      const sut = invoke;
+      await sut(...INIT);
+
+      // Act
+      await sut('start', '31.12');
+
+      // Assert
+      expect(calls(root)[0]?.args.at(-1)).toBe(promptOf('31.12'));
+    });
+
     it('Given one directory registered under two names, When an item is started there, Then the name registered last is used', async () => {
       // Arrange
       const sut = invoke;
@@ -699,26 +715,29 @@ describe('craftory', () => {
   });
 
   describe('accept, park and skip', () => {
-    it('Given a registered project, When an item is accepted, parked then skipped, Then the journal holds the three orders with the path of the project', async () => {
-      // Arrange
-      const sut = confirmed;
-      await invoke(...INIT);
-      print.mockClear();
+    it.each(['T-001', '31.12'])(
+      'Given a registered project, When %s is accepted, parked then skipped, Then the journal holds the three orders with the path of the project',
+      async (item) => {
+        // Arrange
+        const sut = confirmed;
+        await invoke(...INIT);
+        print.mockClear();
 
-      // Act
-      await sut('accept', 'T-001');
-      await sut('park', 'T-001');
-      await sut('skip', 'T-001');
+        // Act
+        await sut('accept', item);
+        await sut('park', item);
+        await sut('skip', item);
 
-      // Assert
-      const at = expect.any(String);
-      expect(readJournal(join(home, 'journal'))).toEqual([
-        { kind: 'accept', path: checkout, item: 'T-001', origin: 'cli', at },
-        { kind: 'park', path: checkout, item: 'T-001', origin: 'cli', at },
-        { kind: 'skip', path: checkout, item: 'T-001', origin: 'cli', at },
-      ]);
-      expect(print).not.toHaveBeenCalled();
-    });
+        // Assert
+        const at = expect.any(String);
+        expect(readJournal(join(home, 'journal'))).toEqual([
+          { kind: 'accept', path: checkout, item, origin: 'cli', at },
+          { kind: 'park', path: checkout, item, origin: 'cli', at },
+          { kind: 'skip', path: checkout, item, origin: 'cli', at },
+        ]);
+        expect(print).not.toHaveBeenCalled();
+      },
+    );
 
     it('Given a terminal, When an item is accepted, Then one question names the item and the project', async () => {
       // Arrange
@@ -2817,6 +2836,10 @@ describe('craftory', () => {
     [['start', '/T-001']],
     [['accept']],
     [['accept', 'T-001', 'T-002']],
+    [['accept', '.31']],
+    [['accept', '31.']],
+    [['accept', '31..12']],
+    [['accept', '31.12 --policy integrate=always']],
     [['park']],
     [['park', 'T-001', 'T-002']],
     [['skip']],
diff --git a/test/cut-mode.test.ts b/test/cut-mode.test.ts
index 5b4b766..7f18064 100644
--- a/test/cut-mode.test.ts
+++ b/test/cut-mode.test.ts
@@ -58,6 +58,10 @@ describe('cutModesFrom', () => {
       entries: ['cut-mode-T-001=split', 'cut-mode-F_2=continue'],
       expected: { 'cut-mode-T-001': 'split', 'cut-mode-F_2': 'continue' },
     },
+    {
+      entries: ['cut-mode-31.12=split'],
+      expected: { 'cut-mode-31.12': 'split' },
+    },
   ])(
     'Given the entries $entries, When they are read, Then the last one of each name holds',
     ({ entries, expected }) => {
@@ -86,6 +90,9 @@ describe('cutModesFrom', () => {
     'cut-mode--T-001=compact',
     'cut-mode-T-001 --policy integrate=compact',
     'cut-mode-T 1=split',
+    'cut-mode-.31=split',
+    'cut-mode-31.=split',
+    'cut-mode-31..12=split',
     'cut-modes=compact',
     'cut-mode x cut-mode=compact',
   ])(
@@ -143,6 +150,24 @@ describe('cutModeEntriesOf', () => {
 });
 
 describe('cutModeOf', () => {
+  it.each([
+    { item: '31.12', expected: 'split' },
+    { item: '31', expected: 'continue' },
+  ])(
+    'Given the entry cut-mode-31.12=split, When the mode of $item is read, Then it is $expected',
+    ({ item, expected }) => {
+      // Arrange
+      const sut = cutModeOf;
+      const cutModes = cutModesFrom(['cut-mode-31.12=split']);
+
+      // Act
+      const result = sut({ cutModes }, item);
+
+      // Assert
+      expect(result).toBe(expected);
+    },
+  );
+
   it('Given any two values in the record, When the mode of an item is read, Then it is the first known one of the item then of the project, else continue', () => {
     // Arrange
     const sut = cutModeOf;
```

**2. GREEN** — the three patterns, then the lesson. Run the two test files: all pass.

```diff
diff --git a/src/cli.ts b/src/cli.ts
index 89f8800..f017b3c 100644
--- a/src/cli.ts
+++ b/src/cli.ts
@@ -21,7 +21,7 @@ import {
   isAutoAcceptEntry,
   widenedAutoAccept,
 } from './auto-accept.ts';
-import { findFaults } from './backlog.ts';
+import { findFaults, ITEM_ID } from './backlog.ts';
 import {
   type Caps,
   capEntriesOf,
@@ -127,7 +127,8 @@ const CAP_LIMIT =
   'limit: a cap and an estimate count what the transcripts hold: 1.8 % under the bill on 21 sessions, 20.8 % on the worst one. The turn in flight is not seen, nor a session with no transcript.';
 const NEXT_START = 'applies from the next craftory start';
 // The item and the config name are parts of the launched prompt: a space in one would add a flag.
-const PROMPT_WORD = /^\w[\w-]*$/;
+const ITEM_WORD = new RegExp(`^${ITEM_ID.source}$`);
+const CONFIG_NAME = /^\w[\w-]*$/;
 
 type Settings = Pick<
   Project,
@@ -161,7 +162,7 @@ const projectFrom = (args: readonly string[], directory: string): Project => {
   const { values } = parseArgs({ args: [...args], options: PROJECT_OPTIONS });
   const { name, path, policy = [], ...settled } = values;
   const { config } = settled;
-  if (config !== undefined && !PROMPT_WORD.test(config))
+  if (config !== undefined && !CONFIG_NAME.test(config))
     throw new Error(`not a config name: ${config}`);
   const checkout = resolve(directory, path);
   return {
@@ -187,7 +188,7 @@ const positionalsOf = (args: readonly string[]): readonly string[] =>
 
 const itemFrom = (args: readonly string[]): string => {
   const [item = '', ...others] = positionalsOf(args);
-  if (!PROMPT_WORD.test(item) || others.length > 0) throw new Error(USAGE);
+  if (!ITEM_WORD.test(item) || others.length > 0) throw new Error(USAGE);
   return item;
 };
 
diff --git a/src/cut-mode.ts b/src/cut-mode.ts
index ffb2abb..50f69e4 100644
--- a/src/cut-mode.ts
+++ b/src/cut-mode.ts
@@ -1,3 +1,4 @@
+import { ITEM_ID } from './backlog.ts';
 import type { Project } from './registry.ts';
 
 // What a run does when its engine reaches a boundary between two phases.
@@ -10,7 +11,7 @@ type Setting = Pick<Project, 'cutModes'>;
 
 const PROJECT_ENTRY = 'cut-mode';
 const DEFAULT: CutMode = 'continue';
-const ENTRY = /^(cut-mode(?:-\w[\w-]*)?)=(\w+)$/;
+const ENTRY = new RegExp(`^(cut-mode(?:-${ITEM_ID.source})?)=(\\w+)$`);
 
 const isCutMode = (mode: string | undefined): mode is CutMode =>
   mode === 'continue' || mode === 'compact' || mode === 'split';
diff --git a/docs/lessons/003-one-word-in-a-launched-prompt.md b/docs/lessons/003-one-word-in-a-launched-prompt.md
index bea1d62..9cd4827 100644
--- a/docs/lessons/003-one-word-in-a-launched-prompt.md
+++ b/docs/lessons/003-one-word-in-a-launched-prompt.md
@@ -8,7 +8,9 @@ kind: trap
 trigger: a value typed by a person or read from a file becomes a part of a launched prompt
 evidence:
   - src/cli.ts:130
-  - src/cli.ts:164
+  - src/cli.ts:131
+  - src/cli.ts:165
+  - src/cli.ts:191
   - test/cli.test.ts:253
 source: { run: approvals-as-data, phase: review, date: 2026-12-25 }
 status: active
@@ -31,11 +33,11 @@ not only the one that was reported.
 ## How to apply
 
 - List every value that `flagsOf` and the prompt builders put in the prompt, and check each one where it is typed.
-- Accept one word that does not start with a dash (`PROMPT_WORD`). Do not try to escape or quote.
+- Accept one word that does not start with a dash (`ITEM_WORD`, `CONFIG_NAME`). Do not try to escape or quote.
 - Test it with a value that holds ` --policy integrate=always`: it is refused, and nothing is registered or launched.
 
 ## Evidence
 
-- `PROMPT_WORD` in `src/cli.ts` checks the item in `itemFrom` and the config name in `projectFrom`.
+- In `src/cli.ts`, `ITEM_WORD` checks the item in `itemFrom` and `CONFIG_NAME` the config name in `projectFrom`.
 - `test/cli.test.ts`: the case with the message "not a config name: toy --policy integrate=always" fails without
   the check of the config name.
```

**3. REFACTOR** — none. `grep -rn PROMPT_WORD src test docs/lessons` gives nothing.

### Gate

```
npx tsc --noEmit
npx biome check src/cli.ts src/cut-mode.ts test/cli.test.ts test/cut-mode.test.ts
npx vitest run test/cli.test.ts test/cut-mode.test.ts
```

### Commit

`feat: take an id that holds a dot in the orders and the cut mode`
